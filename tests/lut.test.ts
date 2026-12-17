import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyLutPixels, lookup, parseCube, type Lut } from '../src/lib/lut';

/** A .cube for any function f: [0,1]^3 -> [0,1]^3, red fastest. */
function cube(n: number, f: (r: number, g: number, b: number) => number[], extra = '') {
  const rows: string[] = [];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) rows.push(f(r / (n - 1), g / (n - 1), b / (n - 1)).map((v) => v.toFixed(6)).join(' '));
  return `TITLE "t"\n# comment\n${extra}LUT_3D_SIZE ${n}\n${rows.join('\n')}\n`;
}
const near = (a: number[], b: number[], eps = 1e-5) => a.every((v, i) => Math.abs(v - b[i]) < eps);

describe('.cube parsing', () => {
  it('reads size, title and data in red-fastest order', () => {
    const l = parseCube(cube(2, (r, g, b) => [r, g, b]));
    expect(l.size).toBe(2); expect(l.title).toBe('t');
    expect(Array.from(l.data.slice(3, 6))).toEqual([1, 0, 0]); // second entry: red = 1
  });
  it('refuses 1D LUTs, missing sizes and short data', () => {
    expect(() => parseCube('LUT_1D_SIZE 4\n0 0 0\n')).toThrow(/1D/);
    expect(() => parseCube('0 0 0\n1 1 1\n')).toThrow(/3D/);
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n')).toThrow(/8 colours/);
  });
  it('honours DOMAIN_MIN / DOMAIN_MAX', () => {
    const l = parseCube(cube(2, (r, g, b) => [r, g, b], 'DOMAIN_MIN 0 0 0\nDOMAIN_MAX 0.5 0.5 0.5\n'));
    expect(near(lookup(l, 0.25, 0.25, 0.25), [0.5, 0.5, 0.5])).toBe(true);
    expect(near(lookup(l, 0.9, 0.9, 0.9), [1, 1, 1])).toBe(true); // clamped to the domain
  });
});

describe('tetrahedral interpolation', () => {
  it('identity LUT returns the input', () => {
    const l = parseCube(cube(17, (r, g, b) => [r, g, b]));
    for (const c of [[0.1, 0.7, 0.33], [0.99, 0.01, 0.5], [0.5, 0.5, 0.5], [0, 1, 0]]) expect(near(lookup(l, c[0], c[1], c[2]), c)).toBe(true);
  });
  it('reproduces any affine colour transform exactly, in all six tetrahedra', () => {
    const f = (r: number, g: number, b: number) => [0.2 + 0.5 * r - 0.1 * g + 0.3 * b, 0.6 * g + 0.2 * b, 0.9 - 0.4 * r + 0.1 * g].map((v) => v);
    const l = parseCube(cube(5, f));
    for (const c of [[0.13, 0.31, 0.77], [0.77, 0.31, 0.13], [0.31, 0.77, 0.13], [0.31, 0.13, 0.77], [0.77, 0.13, 0.31], [0.13, 0.77, 0.31]])
      expect(near(lookup(l, c[0], c[1], c[2]), f(c[0], c[1], c[2]))).toBe(true);
  });
  it('keeps greys grey when the LUT keeps the grey axis', () => {
    const l = parseCube(cube(9, (r, g, b) => { const m = (r + g + b) / 3; return [m + (r - m) * 1.5, m + (g - m) * 1.5, m + (b - m) * 1.5].map((v) => Math.min(1, Math.max(0, v))); }));
    const [r, g, b] = lookup(l, 0.42, 0.42, 0.42);
    expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(1e-6);
  });
  it('amount mixes original and graded pixels', () => {
    const l: Lut = parseCube(cube(2, () => [1, 1, 1]));
    const px = new Uint8ClampedArray([0, 100, 200, 255]);
    applyLutPixels(px, l, 0.5);
    expect(Array.from(px)).toEqual([128, 178, 228, 255]);
  });
});

describe('bundled looks', () => {
  const load = (id: string) => parseCube(readFileSync(`public/luts/${id}.cube`, 'utf8'), id);
  const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const sat = (c: number[]) => Math.max(...c) - Math.min(...c);
  it('are 33-point 3D LUTs', () => { for (const id of ['lowlight', 'vivid', 'pastel', 'storybook']) expect(load(id).size).toBe(33); });
  it('Low light darkens and keeps greys neutral', () => {
    const o = lookup(load('lowlight'), 0.6, 0.6, 0.6);
    expect(lum(o)).toBeLessThan(0.5); expect(sat(o)).toBeLessThan(0.01);
  });
  it('Vivid adds saturation and never takes it from a pure colour', () => {
    const v = load('vivid');
    expect(sat(lookup(v, 0.6, 0.45, 0.4))).toBeGreaterThan(sat([0.6, 0.45, 0.4]) * 1.3);
    expect(sat(lookup(v, 0, 1, 0))).toBeGreaterThan(0.95);
  });
  it('Pastel lifts blacks and softens colour', () => {
    const p = load('pastel');
    expect(lum(lookup(p, 0, 0, 0))).toBeGreaterThan(0.12);
    expect(sat(lookup(p, 1, 0, 0))).toBeLessThan(0.6);
  });
  it('Storybook pulls blue toward teal and warms greys', () => {
    const s = load('storybook');
    const blue = lookup(s, 0.1, 0.2, 0.8);
    expect(blue[1]).toBeGreaterThan(blue[0]); // more green than red: teal side
    const grey = lookup(s, 0.5, 0.5, 0.5);
    expect(grey[0]).toBeGreaterThan(grey[2]); // warm
  });
});
