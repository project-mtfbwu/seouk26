/**
 * 3D LUTs for the share card, the way a colour grading app applies them.
 *
 * - Reads Adobe/Resolve `.cube` files (LUT_3D_SIZE, DOMAIN_MIN/MAX; red changes fastest).
 * - Applies them per pixel with tetrahedral interpolation (each lattice cube split into six
 *   tetrahedra; Kasson, Nin, Plouffe & Hafner, "Performing color space conversions with
 *   three-dimensional linear interpolation", J. Electronic Imaging 4(3), 1995), which keeps the
 *   neutral axis neutral and follows hue better than trilinear.
 * - On the GPU (WebGL2: the LUT as a float 3D texture, read with texelFetch) at the card's full size,
 *   every frame of a video; on the CPU, with the same maths, where WebGL2 is not available.
 * - `amount` mixes original and graded (0..1), like a node's key output gain.
 * Values are taken as they are stored (display-referred sRGB / Rec.709 gamma), which is what the
 * bundled looks are built for (scripts/make_luts.py) and what most creative .cube files expect.
 */

export interface Lut { title: string; size: number; min: [number, number, number]; max: [number, number, number]; data: Float32Array }

export function parseCube(text: string, fallbackTitle = 'LUT'): Lut {
  let size = 0, title = fallbackTitle;
  let min: [number, number, number] = [0, 0, 0], max: [number, number, number] = [1, 1, 1];
  const vals: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) { const m = /"(.*)"/.exec(line); if (m) title = m[1].trim() || title; continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('This is a 1D LUT. Choose a 3D .cube LUT.');
    if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('DOMAIN_MIN')) { min = line.split(/\s+/).slice(1, 4).map(Number) as typeof min; continue; }
    if (up.startsWith('DOMAIN_MAX')) { max = line.split(/\s+/).slice(1, 4).map(Number) as typeof max; continue; }
    if (/^[A-Z_]/.test(up)) continue; // other keywords (LUT_3D_INPUT_RANGE etc.)
    const p = line.split(/\s+/);
    if (p.length >= 3) vals.push(+p[0], +p[1], +p[2]);
  }
  if (!(size >= 2 && size <= 129)) throw new Error('Not a 3D .cube LUT (no LUT_3D_SIZE).');
  if (vals.length !== size ** 3 * 3 || vals.some((v) => !Number.isFinite(v))) throw new Error(`This LUT should have ${size ** 3} colours and doesn't.`);
  if (min.some((v, i) => !(max[i] > v))) throw new Error('This LUT has a broken DOMAIN_MIN/MAX.');
  return { title, size, min, max, data: Float32Array.from(vals) };
}

/** Tetrahedral lookup of one colour (0..1 in, 0..1 out). Shared by the CPU path and the tests. */
export function lookup(l: Lut, r: number, g: number, b: number): [number, number, number] {
  const n = l.size - 1, d = l.data;
  const t = (v: number, k: number) => Math.min(1, Math.max(0, (v - l.min[k]) / (l.max[k] - l.min[k]))) * n;
  const x = t(r, 0), y = t(g, 1), z = t(b, 2);
  const x0 = Math.min(n - 1, Math.floor(x)), y0 = Math.min(n - 1, Math.floor(y)), z0 = Math.min(n - 1, Math.floor(z));
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const at = (i: number, j: number, k: number) => ((z0 + k) * l.size * l.size + (y0 + j) * l.size + (x0 + i)) * 3;
  const c000 = at(0, 0, 0), c111 = at(1, 1, 1);
  let a: number, bb: number, w0: number, w1: number, w2: number, w3: number;
  // the six tetrahedra of the unit cube, chosen by the order of the fractions
  if (fx >= fy) {
    if (fy >= fz) { a = at(1, 0, 0); bb = at(1, 1, 0); w0 = 1 - fx; w1 = fx - fy; w2 = fy - fz; w3 = fz; }
    else if (fx >= fz) { a = at(1, 0, 0); bb = at(1, 0, 1); w0 = 1 - fx; w1 = fx - fz; w2 = fz - fy; w3 = fy; }
    else { a = at(0, 0, 1); bb = at(1, 0, 1); w0 = 1 - fz; w1 = fz - fx; w2 = fx - fy; w3 = fy; }
  } else {
    if (fz >= fy) { a = at(0, 0, 1); bb = at(0, 1, 1); w0 = 1 - fz; w1 = fz - fy; w2 = fy - fx; w3 = fx; }
    else if (fz >= fx) { a = at(0, 1, 0); bb = at(0, 1, 1); w0 = 1 - fy; w1 = fy - fz; w2 = fz - fx; w3 = fx; }
    else { a = at(0, 1, 0); bb = at(1, 1, 0); w0 = 1 - fy; w1 = fy - fx; w2 = fx - fz; w3 = fz; }
  }
  return [0, 1, 2].map((c) => w0 * d[c000 + c] + w1 * d[a + c] + w2 * d[bb + c] + w3 * d[c111 + c]) as [number, number, number];
}

/** CPU path: grades RGBA pixels in place. */
export function applyLutPixels(px: Uint8ClampedArray, l: Lut, amount = 1) {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const o = lookup(l, r, g, b);
    px[i] = (r + (o[0] - r) * amount) * 255 + 0.5;
    px[i + 1] = (g + (o[1] - g) * amount) * 255 + 0.5;
    px[i + 2] = (b + (o[2] - b) * amount) * 255 + 0.5;
  }
}

/* ---------- GPU path ---------- */

const VS = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 crop;
void main() { uv = crop.xy + (p * 0.5 + 0.5) * crop.zw; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D src; uniform sampler3D lut; uniform float n; uniform vec3 dmin; uniform vec3 dmax; uniform float amount;
vec3 L(ivec3 c) { return texelFetch(lut, c, 0).rgb; }
void main() {
  vec3 s = texture(src, uv).rgb;
  vec3 t = clamp((s - dmin) / (dmax - dmin), 0.0, 1.0) * (n - 1.0);
  vec3 b0 = min(floor(t), vec3(n - 2.0)); vec3 f = t - b0; ivec3 i = ivec3(b0);
  vec3 c000 = L(i), c111 = L(i + ivec3(1));
  vec3 r;
  if (f.r >= f.g) {
    if (f.g >= f.b)      r = (1.0-f.r)*c000 + (f.r-f.g)*L(i+ivec3(1,0,0)) + (f.g-f.b)*L(i+ivec3(1,1,0)) + f.b*c111;
    else if (f.r >= f.b) r = (1.0-f.r)*c000 + (f.r-f.b)*L(i+ivec3(1,0,0)) + (f.b-f.g)*L(i+ivec3(1,0,1)) + f.g*c111;
    else                 r = (1.0-f.b)*c000 + (f.b-f.r)*L(i+ivec3(0,0,1)) + (f.r-f.g)*L(i+ivec3(1,0,1)) + f.g*c111;
  } else {
    if (f.b >= f.g)      r = (1.0-f.b)*c000 + (f.b-f.g)*L(i+ivec3(0,0,1)) + (f.g-f.r)*L(i+ivec3(0,1,1)) + f.r*c111;
    else if (f.b >= f.r) r = (1.0-f.g)*c000 + (f.g-f.b)*L(i+ivec3(0,1,0)) + (f.b-f.r)*L(i+ivec3(0,1,1)) + f.r*c111;
    else                 r = (1.0-f.g)*c000 + (f.g-f.r)*L(i+ivec3(0,1,0)) + (f.r-f.b)*L(i+ivec3(1,1,0)) + f.b*c111;
  }
  o = vec4(mix(s, clamp(r, 0.0, 1.0), amount), 1.0);
}`;

type GL = { gl: WebGL2RenderingContext; prog: WebGLProgram; src: WebGLTexture; lut: WebGLTexture; loaded?: Lut; u: Record<string, WebGLUniformLocation | null> };
let gpu: GL | null | undefined;
let glCanvas: HTMLCanvasElement | undefined;

function initGpu(): GL | null {
  try {
    glCanvas = document.createElement('canvas');
    const gl = glCanvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return null;
    const sh = (type: number, code: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = (unit: number, target: number) => { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, target === gl.TEXTURE_3D ? gl.NEAREST : gl.LINEAR); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, target === gl.TEXTURE_3D ? gl.NEAREST : gl.LINEAR); gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    const src = tex(0, gl.TEXTURE_2D), lut = tex(1, gl.TEXTURE_3D);
    const u = Object.fromEntries(['src', 'lut', 'n', 'dmin', 'dmax', 'amount', 'crop'].map((k) => [k, gl.getUniformLocation(prog, k)]));
    gl.uniform1i(u.src, 0); gl.uniform1i(u.lut, 1);
    return { gl, prog, src, lut, u };
  } catch (e) { console.warn('LUT: GPU path unavailable', e); return null; }
}

/** Whether grading runs on the GPU here (true) or on the CPU (false). */
export function lutOnGpu() { if (gpu === undefined) gpu = initGpu(); return !!gpu; }

/**
 * Grades the `crop` rectangle of `src` (in source pixels) into a canvas of w×h and returns it,
 * or null when there is no GPU path (the caller then uses applyLutPixels).
 */
export function gradeOnGpu(src: TexImageSource, srcW: number, srcH: number, crop: { x: number; y: number; w: number; h: number }, w: number, h: number, l: Lut, amount: number): HTMLCanvasElement | null {
  if (gpu === undefined) gpu = initGpu();
  if (!gpu || !glCanvas) return null;
  const { gl, u } = gpu;
  try {
    if (gpu.loaded !== l) {
      const rgba = new Float32Array(l.size ** 3 * 4);
      for (let i = 0, j = 0; i < l.data.length; i += 3, j += 4) { rgba[j] = l.data[i]; rgba[j + 1] = l.data[i + 1]; rgba[j + 2] = l.data[i + 2]; rgba[j + 3] = 1; }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, gpu.lut);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, l.size, l.size, l.size, 0, gl.RGBA, gl.FLOAT, rgba);
      gpu.loaded = l;
    }
    if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, gpu.src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    // flipped upload: v runs bottom-up, so the crop's top edge is at 1 - (y + h) / srcH
    gl.uniform4f(u.crop, crop.x / srcW, 1 - (crop.y + crop.h) / srcH, crop.w / srcW, crop.h / srcH);
    gl.uniform1f(u.n, l.size); gl.uniform3f(u.dmin, ...l.min); gl.uniform3f(u.dmax, ...l.max); gl.uniform1f(u.amount, amount);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('gl error');
    return glCanvas;
  } catch (e) { console.warn('LUT: falling back to CPU', e); gpu = null; return null; }
}

const cache = new Map<string, Promise<Lut>>();
/** Loads a bundled look from /luts/<id>.cube (cached). */
export function loadLut(id: string): Promise<Lut> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`/luts/${id}.cube`).then((r) => { if (!r.ok) throw new Error('LUT ' + r.status); return r.text(); }).then((t) => parseCube(t, id));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
