/**
 * Strava-style share card for the day or week: highlight counts on a retro-futurist dithered
 * landscape, your own photo, or a clip from your own videos (up to 15 s, trimmed WhatsApp-Status
 * style, shared as a video). Only numbers go on the card, never what you wrote or said, and the photo or video you
 * pick never leaves the device: the video card is drawn and recorded right here, in the browser.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Download, Film, Flame, ImagePlus, Mountain, RotateCcw, Share2, Shuffle, Volume2, VolumeX, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { applyLutPixels, gradeOnGpu, loadLut, parseCube, type Lut } from '../lib/lut';
import { VideoTrim, videoDuration } from './VideoTrim';
import { useHabitData } from '../lib/habitStore';
import { LOOKS, ditherPixels, lines, type Look, shareStats, type SharePeriod, type ShareStats, type Tile } from '../lib/share';
import { today as todayYmd } from '../lib/calendar';
import { toast } from '../lib/ui';
import { back } from '../lib/router';
import { Header } from './Header';
import { ADV, LINE, drawPixels, pixelSafe, pixelWidth, wrapChars } from '../lib/pixelFont';

const FORMATS = { story: { w: 1080, h: 1920, label: 'Story' }, post: { w: 1080, h: 1350, label: 'Post' }, square: { w: 1080, h: 1080, label: 'Square' } } as const;
type Format = keyof typeof FORMATS;
export const BACKGROUNDS = [
  { id: 'neon-valley', label: 'Neon valley' }, { id: 'desert-monorail', label: 'Desert monorail' }, { id: 'dome-sea', label: 'Dome city by the sea' },
  { id: 'two-moons', label: 'Two moons' }, { id: 'launch-coast', label: 'Launch coast' }, { id: 'floating-isles', label: 'Floating isles' },
  { id: 'aurora-observatory', label: 'Aurora observatory' }, { id: 'jungle-domes', label: 'Jungle domes' },
];
const IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const BRAND = 'SEOUK26', TAG = 'A.JOURNAL.LOOP', MARK = `${BRAND} · ${TAG}`;
const PX = 4; // one dither pixel = 4×4 card pixels
/** Reused offscreen canvases: a video card redraws every frame, so don't make new ones each time. */
const scratchCv = new Map<string, HTMLCanvasElement>();
function scratch(id: string, w: number, h: number) {
  let c = scratchCv.get(id);
  if (!c) { c = document.createElement('canvas'); scratchCv.set(id, c); }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImg(src: string) {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
    imgCache.set(src, p);
  }
  return p;
}
type Source = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | OffscreenCanvas;
const sizeOf = (img: Source) => (img instanceof HTMLVideoElement ? { w: img.videoWidth || 1, h: img.videoHeight || 1 } : { w: img.width, h: img.height });
function cover(ctx: CanvasRenderingContext2D, img: Source, w: number, h: number) {
  const { w: iw, h: ih } = sizeOf(img);
  const s = Math.max(w / iw, h / ih), dw = iw * s, dh = ih * s;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines = 2): string[] {
  const words = text.split(/\s+/), out: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width <= max || !cur) cur = t; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) { const keep = out.slice(0, lines); keep[lines - 1] = keep[lines - 1].replace(/\s*\S*$/, '') + '…'; return keep; }
  return out;
}

export const STYLES = [
  { id: 'frame', label: 'Frame', accent: 'yellow' }, { id: 'handset', label: 'Handset', accent: 'lime' },
  { id: 'signal', label: 'Signal', accent: 'red' }, { id: 'poster', label: 'Poster', accent: 'yellow' },
  { id: 'classic', label: 'Classic', accent: 'cream' }, { id: 'orbit', label: 'Orbit', accent: 'cream' },
] as const;
export type Style = (typeof STYLES)[number]['id'];
export const ACCENTS = [
  { id: 'yellow', label: 'Yellow', c: '#ffdd1f' }, { id: 'lime', label: 'Lime', c: '#d3dc3f' }, { id: 'red', label: 'Red', c: '#ff2b3b' },
  { id: 'blue', label: 'Blue', c: '#2a45ff' }, { id: 'cream', label: 'Cream', c: '#fff4dc' },
] as const;
export type Accent = (typeof ACCENTS)[number]['id'];

interface Opts { /** which look, so video can use the quick version */ look?: Look; /** 'overlay': draw everything but the picture */ layer?: 'all' | 'overlay'; /** seconds into the clip, for moving parts */ time?: number; /** every text in the app's mono font */ mono?: boolean; fmt: Format; style?: Style; accent?: string; lut?: Lut; amount?: number; img: Source; dither: boolean; stats: ShareStats; tiles: Tile[]; line: string; icon?: HTMLImageElement; now?: Date }
interface Ctx { ctx: CanvasRenderingContext2D; W: number; H: number; o: Opts; acc: string; ink: string; sans: string; heavy: string; serif: string; mono: string }

const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const isLight = (hex: string) => lum(hex) > 0.3;
const SHORT: Record<string, string> = { video: 'VIDEO', voice: 'VOICE', text: 'ENTRIES', notes: 'NOTES', tasks: 'TASKS', habits: 'HABITS', minutes: 'MIN' };
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function seeded(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }
/** "15 DEC" or "9-15 DEC" / "29 NOV-5 DEC". */
function shortWhen(st: ShareStats) {
  const f = (ymd: string, m = true) => { const d = new Date(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)); return `${d.getDate()}${m ? ' ' + d.toLocaleDateString('en-GB', { month: 'short' }).toUpperCase() : ''}`; };
  if (st.range.from === st.range.to) return f(st.range.from);
  return st.range.from.slice(5, 7) === st.range.to.slice(5, 7) ? `${f(st.range.from, false)}-${f(st.range.to)}` : `${f(st.range.from)}-${f(st.range.to)}`;
}
const tileText = (t: Tile) => `${t.n} ${t.label}`;

/** The part of the source that fills a w×h card (like CSS object-fit: cover), in source pixels. */
function coverCrop(img: Source, w: number, h: number) {
  const { w: iw, h: ih } = sizeOf(img);
  const s = Math.max(w / iw, h / ih), cw = w / s, ch = h / s;
  return { x: (iw - cw) / 2, y: (ih - ch) / 2, w: cw, h: ch, iw, ih };
}
/** Draws the graded picture into a w×h canvas context: the LUT on the GPU at full size, else on the CPU. */
function graded(ctx: CanvasRenderingContext2D, img: Source, w: number, h: number, lut: Lut | undefined, amount: number) {
  if (!lut || amount <= 0) { cover(ctx, img, w, h); return; }
  const cr = coverCrop(img, w, h);
  // a moving picture is graded at 2/3 size (about 2.25× fewer pixels) and scaled up: same look, far less work
  const g = img instanceof HTMLImageElement ? 1 : 1.5;
  const out = gradeOnGpu(img, cr.iw, cr.ih, cr, Math.round(w / g), Math.round(h / g), lut, amount);
  if (out) { ctx.drawImage(out, 0, 0, w, h); return; }
  // CPU: a video regrades every frame, so it is graded at half size there
  const k = img instanceof HTMLImageElement ? 1 : 2;
  const sm = scratch('grade', Math.round(w / k), Math.round(h / k));
  const sx = sm.getContext('2d', { willReadFrequently: true })!;
  cover(sx, img, sm.width, sm.height);
  const d = sx.getImageData(0, 0, sm.width, sm.height); applyLutPixels(d.data, lut, amount); sx.putImageData(d, 0, 0);
  ctx.drawImage(sm, 0, 0, w, h);
}
function paintBg(c: Ctx) {
  const { ctx, W, H, o } = c, amount = o.amount ?? 1;
  if (o.layer === 'overlay') return; // the card's text and shapes only, on a clear canvas
  if (o.dither) {
    // grade first, then dither, like grading before the film stock
    const sm = scratch('bg', W / PX, H / PX);
    const sx = sm.getContext('2d', { willReadFrequently: true })!;
    graded(sx, o.img, sm.width, sm.height, o.lut, amount);
    const d = sx.getImageData(0, 0, sm.width, sm.height); ditherPixels(d.data, sm.width, sm.height, 4); sx.putImageData(d, 0, 0);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(sm, 0, 0, W, H); ctx.imageSmoothingEnabled = true;
  } else graded(ctx, o.img, W, H, o.lut, amount);
}
/** Grain, so flat colour reads as printed paper. */
function grain(c: Ctx, x: number, y: number, w: number, h: number, alpha: number, n: number) {
  const r = seeded('grain' + w + h), { ctx } = c;
  for (let i = 0; i < n; i++) { ctx.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`; ctx.fillRect(x + r() * w, y + r() * h, 2, 2); }
}

/* ---------- Frame: a thick rounded colour frame, tabs top and bottom, dot-matrix centre ---------- */
function drawFrame(c: Ctx) {
  const { ctx, W, H, o, acc, ink } = c;
  paintBg(c);
  const m = 54, sw = 26, r = 34, sq = o.fmt === 'square';
  ctx.strokeStyle = acc; ctx.lineWidth = sw; rr(ctx, m + sw / 2, m + sw / 2, W - 2 * m - sw, H - 2 * m - sw, r); ctx.stroke();
  const head = o.stats.title.toUpperCase();
  let fs = sq ? 86 : 104;
  ctx.font = `900 ${fs}px ${c.heavy}`;
  while (fs > 40 && ctx.measureText(head).width * 0.88 + 88 > W - 2 * m - 40) { fs -= 4; ctx.font = `900 ${fs}px ${c.heavy}`; }
  const tw = ctx.measureText(head).width * 0.88, tabH = fs * 1.36, tabW = tw + 88;
  ctx.fillStyle = acc; rr(ctx, m, m, tabW, tabH, r); ctx.fill();
  ctx.save(); ctx.translate(m + 44, m + tabH * 0.75); ctx.scale(0.88, 1); ctx.fillStyle = ink; ctx.fillText(head, 0, 0); ctx.restore();
  ctx.font = `700 ${sq ? 44 : 52}px ${c.sans}`;
  const date = shortWhen(o.stats), dw = ctx.measureText(date).width + 72, dh = sq ? 92 : 104;
  ctx.fillStyle = acc; rr(ctx, W - m - dw, H - m - dh, dw, dh, r); ctx.fill();
  ctx.fillStyle = ink; ctx.fillText(date, W - m - dw + 36, H - m - dh / 2 + (sq ? 16 : 18));
  ctx.fillStyle = acc; drawPixels(ctx, MARK, m + sw + 30, H - m - sw - 30 - 7 * 4, 4, 'dot');
  // centre: the line in big dots, a dash, the numbers in smaller dots
  const L = m + sw + 44, R = W - m - sw - 44, top = m + tabH + 40, bottom = H - m - dh - 30, areaH = bottom - top, maxW = R - L;
  const safe = pixelSafe(o.line);
  const stat = o.tiles.slice(0, 6).map(tileText);
  let cl = 13, rowsL: string[] = [], rowsS: string[] = [], cs = 8, total = 0;
  for (; cl >= 5; cl--) {
    cs = Math.max(4, Math.round(cl * 0.62));
    rowsL = safe && o.line ? wrapChars(o.line, Math.floor((maxW + cl) / (ADV * cl)), 4) : [];
    rowsS = stat.flatMap((s) => wrapChars(s, Math.floor((maxW + cs) / (ADV * cs)), 2));
    total = rowsL.length * LINE * cl + (rowsL.length && rowsS.length ? LINE * cl : 0) + rowsS.length * LINE * cs + (!safe && o.line ? 150 : 0);
    if (total <= areaH) break;
  }
  let y = top + Math.max(0, (areaH - total) / 2);
  ctx.fillStyle = acc; ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 10;
  if (!safe && o.line) { ctx.font = `800 54px ${c.sans}`; ctx.textAlign = 'center'; wrap(ctx, o.line, maxW, 2).forEach((l, k) => ctx.fillText(l, W / 2, y + 54 + k * 64)); ctx.textAlign = 'left'; y += 150; }
  for (const l of rowsL) { drawPixels(ctx, l, W / 2, y, cl, 'dot', 'center'); y += LINE * cl; }
  if (rowsL.length && rowsS.length) { drawPixels(ctx, '-', W / 2, y, cl, 'dot', 'center'); y += LINE * cl; }
  for (const l of rowsS) { drawPixels(ctx, l, W / 2, y, cs, 'dot', 'center'); y += LINE * cs; }
  ctx.shadowColor = 'transparent';
}

/* ---------- Handset: an old phone's LCD screen floating on a duotone photo ---------- */
function oneBit(c: Ctx, x: number, y: number, w: number, h: number, cell: number, color: string) {
  const { ctx, o } = c, sw = Math.max(1, Math.round(w / cell)), sh = Math.max(1, Math.round(h / cell));
  const sm = scratch('onebit', sw, sh);
  const sx = sm.getContext('2d', { willReadFrequently: true })!; cover(sx, o.img, sw, sh);
  const d = sx.getImageData(0, 0, sw, sh).data;
  const B = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  // stretch contrast so any photo gives a readable picture
  let lo = 255, hi = 0; const gray = new Float32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) { const v = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]; gray[i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  ctx.fillStyle = color; ctx.beginPath();
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
    const v = (gray[j * sw + i] - lo) / Math.max(1, hi - lo);
    if (v < (B[(j % 8) * 8 + (i % 8)] + 0.5) / 64) ctx.rect(x + i * cell, y + j * cell, cell + 0.3, cell + 0.3);
  }
  ctx.fill();
}
/** Handset's blue duotone over the picture (a colour blend, so it must sit right on the picture). */
function duotone(ctx: CanvasRenderingContext2D, W: number, H: number, acc: string) {
  ctx.globalCompositeOperation = 'color'; ctx.fillStyle = isLight(acc) ? '#2c45e0' : '#202020'; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = 'rgba(10,14,60,.28)'; ctx.fillRect(0, 0, W, H);
}
function drawHandset(c: Ctx) {
  const { ctx, W, H, o, acc, ink } = c, sq = o.fmt === 'square', story = o.fmt === 'story';
  paintBg(c);
  if (o.layer !== 'overlay') duotone(ctx, W, H, acc);
  grain(c, 0, 0, W, H, 0.07, 9000);
  const pw = Math.round(W * 0.84), ph = story ? 1300 : sq ? 860 : 1080, px = (W - pw) / 2, py = (H - ph) / 2 - (story ? 30 : 10);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14; ctx.fillStyle = acc; rr(ctx, px, py, pw, ph, 96); ctx.fill(); ctx.restore();
  ctx.save(); rr(ctx, px, py, pw, ph, 96); ctx.clip(); grain(c, px, py, pw, ph, 0.05, 5000); ctx.restore();
  const pad = 64, L = px + pad, R = px + pw - pad;
  ctx.fillStyle = ink;
  // status bar: signal, envelope ... time, battery
  const sy = py + 58;
  ctx.fillRect(L + 12, sy, 6, 44); ctx.fillRect(L, sy, 30, 6); ctx.fillRect(L + 4, sy + 8, 6, 6); ctx.fillRect(L + 20, sy + 8, 6, 6);
  for (let i = 0; i < 4; i++) ctx.fillRect(L + 30 + i * 12, sy + 34 - i * 10, 8, 10 + i * 10);
  ctx.lineWidth = 5; ctx.strokeStyle = ink; ctx.strokeRect(L + 100, sy + 6, 62, 38);
  ctx.beginPath(); ctx.moveTo(L + 100, sy + 6); ctx.lineTo(L + 131, sy + 28); ctx.lineTo(L + 162, sy + 6); ctx.stroke();
  ctx.lineWidth = 5; rr(ctx, R - 72, sy + 6, 64, 36, 6); ctx.stroke(); ctx.fillRect(R - 8, sy + 16, 8, 16); ctx.fillRect(R - 64, sy + 13, 40, 22);
  const now = o.now ?? new Date(), hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  drawPixels(ctx, hhmm, R - 96, sy + 4, 6, 'block', 'right');
  // soft keys
  ctx.font = `800 ${sq ? 46 : 54}px ${c.sans}`; ctx.fillText('Journal', L, py + ph - 56);
  ctx.textAlign = 'right'; ctx.fillText('Share', R, py + ph - 56); ctx.textAlign = 'left';
  let y = sy + 90;
  const bottom = py + ph - 56 - (sq ? 46 : 54) - 36;
  if (!sq) { const bh = story ? 360 : 220; oneBit(c, L, y, R - L, bh, 7, ink); y += bh + 34; }
  let ct = sq ? 12 : 13;
  while (ct > 5 && pixelWidth(o.stats.title, ct) > R - L) ct--;
  drawPixels(ctx, o.stats.title, L, y, ct); y += 7 * ct + 22;
  drawPixels(ctx, o.stats.period === 'today' ? `${new Date(+o.stats.range.from.slice(0, 4), +o.stats.range.from.slice(5, 7) - 1, +o.stats.range.from.slice(8)).toLocaleDateString('en-GB', { weekday: 'short' })} ${shortWhen(o.stats)}` : shortWhen(o.stats), L, y, 5); y += LINE * 5 + 22;
  const safe = pixelSafe(o.line), stat = o.tiles.slice(0, 6);
  let cs = 7, rowsL: string[] = [];
  for (; cs >= 4; cs--) {
    const max = Math.floor((R - L + cs) / (ADV * cs));
    rowsL = safe ? wrapChars(o.line, max, 2) : [];
    const need = stat.length * LINE * cs + (rowsL.length ? 16 + rowsL.length * LINE * Math.max(4, cs - 1) : safe ? 0 : 70);
    if (y + need <= bottom) break;
  }
  for (const t of stat) { drawPixels(ctx, `${t.n}`.padStart(2, ' ') + ' ' + t.label, L, y, cs); y += LINE * cs; }
  y += 16;
  if (safe) for (const l of rowsL) { drawPixels(ctx, l, L, y, Math.max(4, cs - 1)); y += LINE * Math.max(4, cs - 1); }
  else if (o.line) { ctx.font = `700 36px ${c.sans}`; ctx.fillText(wrap(ctx, o.line, R - L, 1)[0], L, y + 36); }
  // print marks under the screen
  const fy = H - (story ? 120 : 64);
  ['#22b8f0', '#ff3ea5', '#ffe600', '#111'].forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(64 + i * 30, fy, 26, 14); });
  ctx.fillStyle = '#fff'; drawPixels(ctx, MARK, W - 64, fy - 6, 4, 'block', 'right');
}

/* ---------- Signal: big serif headline, crosshairs and glitch blocks over the photo ---------- */
function drawSignal(c: Ctx) {
  const { ctx, W, H, o, acc } = c, sq = o.fmt === 'square', story = o.fmt === 'story';
  paintBg(c);
  const rnd = seeded(o.stats.range.from + o.fmt), P = 66;
  ctx.fillStyle = acc; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 8;
  const plus = (x: number, y: number) => { ctx.fillRect(x - 18, y - 3, 36, 6); ctx.fillRect(x - 3, y - 18, 6, 36); };
  [[P, P + 10], [W * 0.46, P + 10], [W - P, P + 40], [P, H * 0.52], [W - P, H * 0.64], [P, H * 0.78]].forEach(([x, y]) => plus(x, y));
  ctx.fillRect(W - P - 9, P - 9, 18, 18); ctx.fillRect(W - P - 9, H * 0.5, 18, 18); ctx.fillRect(W * 0.14, H * 0.69, 12, 12);
  const bar = (x: number, y: number, w: number) => { let cx = x; while (cx < x + w) { const bw = 14 + rnd() * 70, bh = 8 + Math.round(rnd() * 3) * 8; ctx.fillRect(cx, y + (24 - bh) / 2 + (rnd() < 0.3 ? 6 : 0), bw, bh); cx += bw + (rnd() < 0.25 ? 10 + rnd() * 30 : 0); } };
  bar(W * 0.58, P + 60, W * 0.3);
  // headline
  let fs = story ? 196 : sq ? 150 : 172;
  ctx.font = `700 ${fs}px ${c.serif}`;
  while (fs > 60 && ctx.measureText(o.stats.title.toUpperCase()).width * 0.95 > W - 2 * P) { fs -= 6; ctx.font = `700 ${fs}px ${c.serif}`; }
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${-fs * 0.05}px`;
  let y = story ? 300 : sq ? 210 : 250;
  ctx.fillText(o.stats.title.toUpperCase(), P - 6, y); y += fs * 0.84;
  ctx.fillText(shortWhen(o.stats), P - 6, y);
  (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px';
  y += 66;
  ctx.font = `600 ${sq ? 44 : 52}px ${c.serif}`;
  const parts = o.tiles.map((t) => `${SHORT[t.id] ?? t.id.toUpperCase()}.${t.n}`);
  const rows: string[] = []; let cur = '';
  for (const p of parts) { const t = cur ? `${cur} / ${p}` : p; if (ctx.measureText(t).width > W - 2 * P && cur) { rows.push(cur); cur = `[${p}`; } else cur = t; }
  if (cur) rows.push(rows.length ? cur + ']' : cur);
  rows.slice(0, 3).forEach((r) => { ctx.fillText(r, P, y); y += sq ? 54 : 62; });
  y += sq ? 30 : 60;
  // middle captions
  ctx.font = `600 ${sq ? 38 : 44}px ${c.serif}`;
  ctx.fillText(`[${o.stats.range.from.slice(0, 4)}]`, P, y);
  ctx.font = `700 ${sq ? 38 : 44}px ${c.serif}`; ctx.fillText(`${BRAND} — ${TAG}`, P, y + (sq ? 50 : 58));
  ctx.font = `600 ${sq ? 38 : 44}px ${c.serif}`;
  if (o.stats.streak > 1) { ctx.textAlign = 'right'; ctx.fillText(`(${o.stats.streak} DAYS IN A ROW)`, W - P, y); ctx.textAlign = 'left'; }
  // the line in big pixel blocks at the bottom
  const safe = pixelSafe(o.line);
  if (safe && o.line) {
    let cl = sq ? 12 : 16, rowsL: string[] = [];
    for (; cl >= 6; cl--) { rowsL = wrapChars(o.line, Math.floor((W - 2 * P + cl) / (ADV * cl)), 3); if (rowsL.length * LINE * cl <= H * 0.2) break; }
    let ly = H - P - rowsL.length * LINE * cl + 2 * cl;
    bar(W * 0.16, ly - 70, W * 0.24); bar(W * 0.52, ly - 70, W * 0.34); plus(W - P, ly - 120);
    for (const l of rowsL) { drawPixels(ctx, l, P, ly, cl); ly += LINE * cl; }
  } else if (o.line) { ctx.font = `700 ${sq ? 56 : 66}px ${c.serif}`; const ls = wrap(ctx, o.line, W - 2 * P, 2); ls.forEach((l, k) => ctx.fillText(l, P, H - P - (ls.length - 1 - k) * 74)); }
}

/* ---------- Poster: thin frame, a solid colour block with a giant hashtag headline ---------- */
function drawPoster(c: Ctx) {
  const { ctx, W, H, o, acc, ink } = c, sq = o.fmt === 'square';
  paintBg(c);
  const m = 44, sw = 22, inner = W - 2 * m;
  ctx.strokeStyle = acc; ctx.lineWidth = sw; ctx.strokeRect(m + sw / 2, m + sw / 2, inner - sw, H - 2 * m - sw);
  const head = '#' + o.stats.title.toUpperCase().replace(/\s+/g, '');
  let fs = 260; ctx.font = `900 ${fs}px ${c.heavy}`;
  const sx = 0.86, fitW = inner - 64;
  fs = Math.min(sq ? 200 : 280, Math.floor(fs * fitW / (ctx.measureText(head).width * sx)));
  // lay out bottom-up
  const tiles = o.tiles.slice(0, 6), cols = 2, rowsN = Math.ceil(tiles.length / cols), sh = sq ? 48 : 56;
  const footY = H - m - 40;
  const statsTop = footY - 50 - rowsN * sh;
  ctx.font = `800 ${sq ? 44 : 52}px ${c.sans}`;
  const ls = o.line ? wrap(ctx, o.line.toUpperCase(), inner - 64, 2) : [];
  const lineTop = statsTop - 40 - ls.length * (sq ? 52 : 60);
  const base = lineTop - 26;
  const blockTop = base - fs * 0.5;
  ctx.fillStyle = acc; ctx.fillRect(m, blockTop, inner, H - m - blockTop);
  grain(c, m, blockTop, inner, H - m - blockTop, 0.04, 3000);
  ctx.save(); ctx.translate(m + 30, base); ctx.scale(sx, 1); ctx.font = `900 ${fs}px ${c.heavy}`; ctx.fillStyle = ink; ctx.fillText(head, 0, 0); ctx.restore();
  ctx.fillStyle = ink; ctx.font = `800 ${sq ? 44 : 52}px ${c.sans}`;
  ls.forEach((l, k) => ctx.fillText(l, m + 32, lineTop + (k + 1) * (sq ? 52 : 60) - 10));
  ctx.fillRect(m + 32, statsTop - 22, inner - 64, 4);
  ctx.font = `800 ${sq ? 28 : 33}px ${c.sans}`;
  const colW = (inner - 64) / cols;
  tiles.forEach((t, i) => {
    const x = m + 32 + (i % cols) * colW, y = statsTop + Math.floor(i / cols) * sh + 26;
    ctx.beginPath(); ctx.arc(x + 14, y - 10, 14, 0, Math.PI * 2); ctx.fillStyle = ink; ctx.fill();
    ctx.strokeStyle = acc; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 7, y - 10); ctx.lineTo(x + 12, y - 4); ctx.lineTo(x + 21, y - 16); ctx.stroke();
    ctx.fillStyle = ink; ctx.fillText(wrap(ctx, tileText(t).toUpperCase(), colW - 56, 1)[0], x + 40, y);
  });
  ctx.font = `600 ${sq ? 24 : 28}px ${c.sans}`; ctx.fillText(c.o.stats.when.toUpperCase(), m + 32, footY);
  ctx.font = `900 ${sq ? 24 : 28}px ${c.heavy}`; ctx.textAlign = 'right'; ctx.fillText(MARK, W - m - 32, footY); ctx.textAlign = 'left';
}

/* ---------- Classic: full-bleed picture, shaded, big numbers ---------- */
function drawClassic(c: Ctx) {
  const { ctx, W, H, o } = c;
  paintBg(c);
  const { sans, mono } = c, P = 72, cream = c.acc;
  ctx.textBaseline = 'alphabetic'; ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 2;
  if (o.icon) ctx.drawImage(o.icon, P, P, 56, 56);
  ctx.fillStyle = cream; ctx.font = `700 34px ${mono}`; ctx.fillText(BRAND, P + (o.icon ? 76 : 0), P + 42); ctx.font = `500 26px ${mono}`; ctx.fillText(TAG.toLowerCase(), P + (o.icon ? 76 : 0) + ctx.measureText(BRAND).width * 34 / 26 + 18, P + 42); ctx.font = `700 34px ${mono}`;
  const y = P + 56 + 120;
  let tf = 120; ctx.font = `800 ${tf}px ${sans}`;
  while (tf > 56 && ctx.measureText(o.stats.title).width > W - 2 * P) { tf -= 6; ctx.font = `800 ${tf}px ${sans}`; }
  ctx.fillStyle = '#fff'; ctx.fillText(o.stats.title, P, y);
  ctx.font = `600 40px ${sans}`; ctx.fillStyle = cream; ctx.fillText(o.stats.when, P, y + 64);
  const tiles = o.tiles.slice(0, 6);
  const cols = tiles.length <= 2 ? Math.max(1, tiles.length) : tiles.length === 4 ? 2 : 3;
  const rows = Math.ceil(tiles.length / cols);
  const cellW = (W - P * 2) / cols, cellH = o.fmt === 'square' ? 168 : 196;
  const gridTop = H - P - 70 - rows * cellH;
  tiles.forEach((t, i) => {
    const cx = P + (i % cols) * cellW, cy = gridTop + Math.floor(i / cols) * cellH;
    ctx.fillStyle = '#fff'; ctx.font = `800 ${o.fmt === 'square' ? 96 : 112}px ${sans}`; ctx.fillText(String(t.n), cx, cy + (o.fmt === 'square' ? 92 : 108));
    ctx.fillStyle = cream; ctx.font = `600 28px ${mono}`;
    wrap(ctx, t.label.toUpperCase(), cellW - 24, 2).forEach((l, k) => ctx.fillText(l, cx, cy + (o.fmt === 'square' ? 132 : 150) + k * 34));
  });
  ctx.font = `800 ${o.fmt === 'square' ? 54 : 62}px ${sans}`; ctx.fillStyle = '#fff';
  const ls = wrap(ctx, o.line, W - P * 2, 3), lh = o.fmt === 'square' ? 64 : 74;
  ls.forEach((l, k) => ctx.fillText(l, P, gridTop - 36 - (ls.length - 1 - k) * lh));
  ctx.shadowColor = 'transparent';
}

/* ---------- Orbit: full-bleed picture, one huge number with a ring of words turning around it ---------- */
function drawOrbit(c: Ctx) {
  const { ctx, W, H, o, acc } = c, st = o.stats, sq = o.fmt === 'square', story = o.fmt === 'story';
  paintBg(c);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 2; ctx.fillStyle = '#fff';
  // corners: brand and date, low enough to clear the Stories progress bar and name
  const P = 64, top = story ? Math.round(H * 0.2) : sq ? 96 : 110;
  ctx.font = `800 ${sq ? 30 : 34}px ${c.sans}`; ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.fillText(BRAND, P, top);
  ctx.textAlign = 'right'; ctx.fillText(shortWhen(st), W - P, top);
  // the number: the streak when there is one, else everything logged
  const streak = st.streak >= 2, n = String(streak ? st.streak : st.total);
  const cx = W / 2, cy = story ? H * 0.47 : H * 0.46;
  let fs = sq ? 300 : 360; ctx.font = `900 ${fs}px ${c.heavy}`;
  while (fs > 120 && ctx.measureText(n).width > W * 0.5) { fs -= 10; ctx.font = `900 ${fs}px ${c.heavy}`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(n), capH = m.actualBoundingBoxAscent || fs * 0.72;
  ctx.fillText(n, cx, cy + capH / 2);
  // the ring: words around the number, turning slowly in a video (one turn every 12 s)
  const word = streak ? `DAY STREAK · ${st.period === 'today' ? 'ON A ROLL' : 'KEEP GOING'}` : st.period === 'today' ? 'LOGGED TODAY' : 'LOGGED THIS WEEK';
  const r = Math.max(Math.max(m.width, capH) / 2 + (sq ? 70 : 84), W * (sq ? 0.2 : 0.23));
  const rf = sq ? 36 : 42; ctx.font = `700 ${rf}px ${c.sans}`;
  const unit = `${word} · `, uw = ctx.measureText(unit).width, circ = 2 * Math.PI * r;
  const ring = unit.repeat(Math.max(1, Math.floor(circ / uw)));
  const spread = circ / ctx.measureText(ring).width; // stretch so the ring closes evenly
  const t = o.time ?? (o.img instanceof HTMLVideoElement ? o.img.currentTime : 0);
  let a = -Math.PI / 2 + (t / 12) * Math.PI * 2;
  ctx.fillStyle = acc; ctx.textBaseline = 'middle';
  for (const ch of ring) {
    const w = ctx.measureText(ch).width * spread;
    a += w / 2 / r;
    ctx.save(); ctx.translate(cx + r * Math.cos(a), cy + r * Math.sin(a)); ctx.rotate(a + Math.PI / 2); ctx.fillText(ch, 0, 0); ctx.restore();
    a += w / 2 / r;
  }
  // two lines at the bottom: the counts, then the motivation line
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
  const foot = story ? H * 0.8 : H - (sq ? 120 : 150), lf = sq ? 30 : 34;
  ctx.font = `800 ${lf}px ${c.sans}`;
  ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
  // wrap whole items, never inside one ("3 MINUTES RECORDED" stays together)
  const counts: string[] = [];
  for (const item of o.tiles.slice(0, 4).map((x) => tileText(x).toUpperCase())) {
    const last = counts[counts.length - 1];
    if (last && ctx.measureText(`${last} • ${item}`).width <= W - 2 * P) counts[counts.length - 1] = `${last} • ${item}`;
    else if (counts.length < 2) counts.push(item); else break;
  }
  counts.forEach((l, k) => ctx.fillText(l, cx, foot + k * (lf + 14)));
  ctx.font = `600 ${lf - 4}px ${c.sans}`; ctx.globalAlpha = 0.92;
  const tail = wrap(ctx, `${(o.line || TAG).toUpperCase()} • ${TAG}`, W - 2 * P, 1)[0];
  ctx.fillText(tail, cx, foot + counts.length * (lf + 14) + 10);
  ctx.restore();
}

/**
 * Looks for video, made from the browser's own blend modes: a few colour layers over the frame,
 * which the phone's compositor does almost for free. Photos keep the full 3D LUT grade
 * (drawn once); these are close to it, not identical. `a` scales with Strength.
 */
type Layer = [GlobalCompositeOperation, string, number]; // blend, colour, opacity at 100%
const QUICK: Record<'lowlight' | 'vivid' | 'pastel' | 'storybook', { contrast: number; layers: Layer[] }> = {
  // a stop under, slightly cool, highlights held
  lowlight: { contrast: 0, layers: [['multiply', '#4a5068', 0.38], ['soft-light', '#000000', 0.2]] },
  // more colour and more contrast
  vivid: { contrast: 0.4, layers: [['saturation', 'hsl(0 100% 50%)', 0.3]] },
  // lifted blacks, less contrast, candy tint
  pastel: { contrast: 0, layers: [['saturation', 'hsl(0 0% 50%)', 0.3], ['screen', '#ffd6e8', 0.32], ['soft-light', '#b8f2ff', 0.2]] },
  // warm pinks and mustard, flat blacks
  storybook: { contrast: 0, layers: [['soft-light', '#1fb39a', 0.55], ['soft-light', '#ffb36b', 0.45], ['screen', '#3a2a40', 0.3]] },
};
function quickLook(ctx: CanvasRenderingContext2D, img: Source, W: number, H: number, look: keyof typeof QUICK, amount: number) {
  const q = QUICK[look];
  cover(ctx, img, W, H);
  if (q.contrast) { ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = q.contrast * amount; cover(ctx, img, W, H); }
  for (const [op, colour, a] of q.layers) { ctx.globalCompositeOperation = op; ctx.globalAlpha = a * amount; ctx.fillStyle = colour; ctx.fillRect(0, 0, W, H); }
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
}

/**
 * A video frame: the picture (and its look) changes every frame, the card on top does not.
 * The card is drawn once into a kept canvas and laid over each frame, instead of redrawing
 * thousands of grain specks, dots and letters 30 times a second.
 */
const overlay = { key: '', canvas: undefined as HTMLCanvasElement | undefined };
export function drawCardFrame(canvas: HTMLCanvasElement, o: Opts) {
  if (o.dither) { drawCard(canvas, o); return; } // dithering needs the picture under the card
  const { w: W, h: H } = FORMATS[o.fmt];
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const t = o.time ?? (o.img instanceof HTMLVideoElement ? o.img.currentTime : 0);
  // Orbit's ring turns, so its card is redrawn 15 times a second; the others never change while playing
  const key = JSON.stringify([o.fmt, o.style, o.accent, o.mono, o.stats, o.tiles, o.line, !!o.icon, o.style === 'orbit' ? Math.floor(t * 15) : 0]);
  if (overlay.key !== key || !overlay.canvas) {
    overlay.canvas ??= document.createElement('canvas');
    drawCard(overlay.canvas, { ...o, layer: 'overlay', time: t });
    overlay.key = key;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (o.look && o.look in QUICK && o.lut) quickLook(ctx, o.img, W, H, o.look as keyof typeof QUICK, o.amount ?? 1);
  else graded(ctx, o.img, W, H, o.lut, o.amount ?? 1);
  if (o.style === 'handset') duotone(ctx, W, H, o.accent ?? '#fff4dc');
  ctx.drawImage(overlay.canvas, 0, 0);
}

const MONO = '"JetBrains Mono Variable", ui-monospace, "SF Mono", Menlo, monospace';
export function drawCard(canvas: HTMLCanvasElement, o: Opts) {
  const { w: W, h: H } = FORMATS[o.fmt];
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowColor = 'transparent'; ctx.clearRect(0, 0, W, H);
  const acc = o.accent ?? '#fff4dc';
  const sans = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const c: Ctx = {
    ctx, W, H, o, acc, ink: isLight(acc) ? '#141414' : '#ffffff', sans,
    heavy: `"Arial Black", "Helvetica Neue", Inter, Roboto, ${sans}`,
    serif: 'Didot, "Bodoni 72", "Times New Roman", "Noto Serif", Georgia, serif',
    mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  };
  if (o.mono) c.sans = c.heavy = c.serif = c.mono = MONO;
  ctx.textBaseline = 'alphabetic';
  ({ frame: drawFrame, handset: drawHandset, signal: drawSignal, poster: drawPoster, classic: drawClassic, orbit: drawOrbit } as const)[o.style ?? 'frame'](c);
}

/* ---------- Video card: the same card drawn over a video, recorded on the device ---------- */
const MAX_S = 15;
function videoMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  return '';
}
export const canMakeVideo = () => typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && !!videoMime();
function hiddenVideo(src: string, muted: boolean) {
  const v = document.createElement('video');
  v.src = src; v.muted = muted; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
  // iPhone only decodes frames for a video that is in the page, so keep it there, invisible.
  Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
  document.body.appendChild(v);
  return v;
}
const dropVideo = (v: HTMLVideoElement) => { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); };
const waitFor = (v: HTMLVideoElement, ev: string) => new Promise<void>((res, rej) => {
  v.addEventListener(ev, () => res(), { once: true }); v.addEventListener('error', () => rej(new Error('video')), { once: true });
});

/** Records the card over `src` from `start` to `end` seconds, returning an MP4 where the browser can make one. */
async function recordCard(canvas: HTMLCanvasElement, src: string, start: number, end: number, sound: boolean, draw: (v: HTMLVideoElement) => void,
  onProgress: (t: number) => void, signal: { cancelled: boolean }): Promise<Blob> {
  const mimeType = videoMime();
  const v = hiddenVideo(src, !sound);
  let ac: AudioContext | undefined;
  try {
    if (v.readyState < 2) await waitFor(v, 'loadeddata');
    v.currentTime = start;
    await waitFor(v, 'seeked');
    draw(v);
    const stream = canvas.captureStream(30);
    if (sound) {
      ac = new AudioContext();
      const dest = ac.createMediaStreamDestination();
      ac.createMediaElementSource(v).connect(dest); // routed only into the recording, not the speaker
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise<void>((res) => { rec.onstop = () => res(); });
    await v.play();
    rec.start(250);
    await new Promise<void>((res) => {
      const step = () => {
        if (signal.cancelled || v.ended || v.currentTime >= end) { res(); return; }
        draw(v); onProgress(Math.max(0, Math.min(end - start, v.currentTime - start)));
        if ('requestVideoFrameCallback' in v) (v as HTMLVideoElement & { requestVideoFrameCallback(cb: () => void): number }).requestVideoFrameCallback(step);
        else requestAnimationFrame(step);
      };
      step();
      v.addEventListener('ended', () => res(), { once: true });
    });
    rec.stop(); await done;
    stream.getTracks().forEach((t) => t.stop());
    if (signal.cancelled) throw new DOMException('cancelled', 'AbortError');
    return new Blob(chunks, { type: (rec.mimeType || mimeType).split(';')[0] });
  } finally { dropVideo(v); void ac?.close(); }
}

export function ShareCardView({ period: initial = 'today' }: { period?: SharePeriod }) {
  const notes = useStore((s) => s.notes);
  const { habits, marksOf } = useHabitData();
  const [period, setPeriod] = useState<SharePeriod>(initial);
  const [fmt, setFmt] = useState<Format>('story');
  const [style, setStyle] = useState<Style>('frame');
  const [accent, setAccent] = useState<Accent>('yellow');
  // Font: each style's own type, or everything in mono (remembered)
  const [mono, setMonoState] = useState(() => localStorage.getItem('sk:share-mono') === '1');
  const [fontsReady, setFontsReady] = useState(0);
  const setMono = (on: boolean) => {
    localStorage.setItem('sk:share-mono', on ? '1' : '0'); setMonoState(on);
    // the canvas can only draw a font the page has loaded
    if (on) void Promise.all(['400', '600', '700', '800'].map((w) => document.fonts.load(`${w} 40px "JetBrains Mono Variable"`))).then(() => setFontsReady((n) => n + 1));
  };
  useEffect(() => { if (mono) setMono(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // look = a 3D LUT applied to the picture (bundled .cube files, or one you import), with a strength
  const [look, setLook] = useState<Look>('lowlight');
  const [strength, setStrength] = useState(100);
  const [custom, setCustom] = useState<Lut>();
  const [bundled, setBundled] = useState<Lut>();
  useEffect(() => {
    if (look === 'none' || look === 'custom') return;
    let live = true;
    setBundled(undefined);
    void loadLut(look).then((l) => { if (live) setBundled(l); }).catch(() => toast("Couldn't load that look. Check your connection."));
    return () => { live = false; };
  }, [look]);
  const lut = look === 'none' ? undefined : look === 'custom' ? custom : bundled;
  async function importLut(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    if (f.size > 12_000_000) { toast('That LUT is too big (over 12 MB).'); return; }
    try { setCustom(parseCube(await f.text(), f.name.replace(/\.cube$/i, ''))); setLook('custom'); }
    catch (err) { toast(err instanceof Error ? err.message : "Couldn't read that LUT."); }
  }
  const accentHex = ACCENTS.find((a) => a.id === accent)!.c;
  const [bg, setBg] = useState(() => BACKGROUNDS[Math.floor(Math.random() * BACKGROUNDS.length)].id);
  const [photo, setPhoto] = useState<string>();
  const [ditherPhoto, setDitherPhoto] = useState(false);
  const [srcTab, setSrcTab] = useState<'land' | 'photo' | 'video'>('land');
  // video background: a clip from a video you pick (at most MAX_S seconds); it never leaves the device
  const [vid, setVid] = useState<{ url: string; key: string; duration: number; file: Blob }>();
  const [clip, setClip] = useState<[number, number]>([0, MAX_S]);
  const clipRef = useRef(clip); clipRef.current = clip;
  const [playhead, setPlayhead] = useState<number>();
  const [sound, setSound] = useState(false);
  const [rec, setRec] = useState<{ t: number; total: number }>();
  const recSignal = useRef<{ cancelled: boolean } | undefined>(undefined);
  const made = useRef<{ sig: string; blob: Blob } | undefined>(undefined);
  const preview = useRef<HTMLVideoElement | null>(null);
  const isVideo = bg === 'video' && !!vid;
  const videoOk = useMemo(canMakeVideo, []);
  async function pickVideo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    const url = URL.createObjectURL(f);
    const duration = await videoDuration(url).catch(() => 0);
    if (!duration) { URL.revokeObjectURL(url); toast("Couldn't open that video. Try another one."); return; }
    setVid((old) => { if (old) URL.revokeObjectURL(old.url); return { url, key: `${f.name}:${f.size}:${f.lastModified}`, duration, file: f }; });
    setClip([0, Math.round(Math.min(duration, MAX_S) * 10) / 10]); // longer videos start as their first 15 s
    setBg('video'); setSrcTab('video');
  }
  useEffect(() => () => { if (vid) URL.revokeObjectURL(vid.url); }, [vid]);
  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    if (photo) URL.revokeObjectURL(photo);
    setPhoto(URL.createObjectURL(f)); setBg('photo'); setSrcTab('photo'); e.target.value = '';
  }
  // the streak ("4 days in a row") is shown only if you want it; the choice is remembered
  const [showStreak, setShowStreakState] = useState(() => localStorage.getItem('sk:share-streak') !== '0');
  const stats = useMemo(() => {
    const st = shareStats(notes, habits, marksOf, period, todayYmd());
    return showStreak ? st : { ...st, streak: 0 };
  }, [notes, habits, marksOf, period, showStreak]);
  const suggestions = useMemo(() => lines(stats), [stats]);
  const [line, setLine] = useState('');
  const [edited, setEdited] = useState(false);
  const setShowStreak = (on: boolean) => {
    localStorage.setItem('sk:share-streak', on ? '1' : '0');
    setShowStreakState(on);
    if (!on && /in a row|straight/i.test(line)) setEdited(false); // drop a streak line you picked
  };
  useEffect(() => { if (!edited) setLine(suggestions[0]); }, [suggestions, edited]);
  const [title, setTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  useEffect(() => { if (!titleEdited) setTitle(stats.title); }, [stats.title, titleEdited]);
  const shown = useMemo(() => ({ ...stats, title: title.trim() || stats.title }), [stats, title]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const tiles = stats.tiles.filter((t) => !hidden.has(t.id));
  const canvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [hold, setHold] = useState<string>();

  const [icon, setIcon] = useState<HTMLImageElement>();
  useEffect(() => { void loadImg('/icons/icon-512.png').then(setIcon).catch(() => undefined); }, []);
  const optsRef = useRef<Omit<Opts, 'img'> | undefined>(undefined);
  optsRef.current = { look, mono, fmt, style, accent: accentHex, lut, amount: strength / 100, icon, dither: ditherPhoto, stats: shown, tiles, line };
  const drawVideo = (v: HTMLVideoElement) => { if (canvas.current && optsRef.current && v.readyState >= 2) drawCardFrame(canvas.current, { ...optsRef.current, img: v }); };
  // live preview: the video loops, muted, and the card redraws over it (~30 fps)
  useEffect(() => {
    if (!isVideo || !vid) return;
    const v = hiddenVideo(vid.url, true); preview.current = v;
    v.currentTime = clipRef.current[0];
    void v.play().catch(() => undefined);
    let raf = 0, last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (recSignal.current || t - last < 32) return; last = t;
      const [a, b] = clipRef.current; // loop the chosen part only
      if (v.currentTime >= b || v.currentTime < a - 0.25 || v.ended) { v.currentTime = a; if (v.paused) void v.play().catch(() => undefined); }
      drawVideo(v); setPlayhead(v.currentTime);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); dropVideo(v); preview.current = null; };
  }, [isVideo, vid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = preview.current; if (v && !recSignal.current) v.currentTime = clip[0]; }, [clip[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (isVideo) return;
    let live = true;
    const src = bg === 'photo' && photo ? photo : `/share/${bg === 'photo' || bg === 'video' ? BACKGROUNDS[0].id : bg}.jpg`;
    void Promise.all([loadImg(src), loadImg('/icons/icon-512.png').catch(() => undefined)]).then(([img, icon]) => {
      if (!live || !canvas.current) return;
      requestAnimationFrame(() => canvas.current && drawCard(canvas.current, { mono, fmt, style, accent: accentHex, lut, amount: strength / 100, img, icon, dither: bg !== 'photo' || ditherPhoto, stats: shown, tiles, line }));
    }).catch(() => toast('Could not load that picture'));
    return () => { live = false; };
  }, [fmt, style, accentHex, lut, strength, bg, photo, ditherPhoto, shown, line, hidden, isVideo, mono, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const imageBlob = () => new Promise<Blob>((res, rej) => canvas.current!.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), bg === 'photo' && !ditherPhoto ? 'image/jpeg' : 'image/png', 0.92));
  /** The video is made once per look: Save then Share reuses it. */
  async function videoBlob() {
    const sig = JSON.stringify([vid!.key, clip, sound, { ...optsRef.current, lut: lut && `${lut.title}:${lut.size}:${lut.data.length}:${lut.data[lut.data.length >> 1]}` }, icon ? 1 : 0]);
    if (made.current?.sig === sig) return made.current.blob;
    const total = Math.round((clip[1] - clip[0]) * 10) / 10;
    const signal = { cancelled: false }; recSignal.current = signal;
    preview.current?.pause();
    setRec({ t: 0, total });
    try {
      const b = await recordCard(canvas.current!, vid!.url, clip[0], clip[1], sound, drawVideo, (t) => setRec({ t, total }), signal);
      made.current = { sig, blob: b };
      return b;
    } finally { recSignal.current = undefined; setRec(undefined); void preview.current?.play().catch(() => undefined); }
  }
  const blob = () => (isVideo ? videoBlob() : imageBlob());
  const ext = (b: Blob) => (b.type.includes('mp4') ? 'mp4' : b.type.includes('webm') ? 'webm' : b.type.includes('jpeg') ? 'jpg' : 'png');
  const fileName = (b: Blob) => `seouk26-${stats.period === 'today' ? stats.range.from : `week-${stats.range.from}`}.${ext(b)}`;
  /** iPhone/iPad Safari saves downloads to Files, not Photos. There, Save goes through the share
   *  sheet (its "Save Image" puts the card in Photos), or shows the image to press and hold. */
  async function save() {
    setBusy(true);
    let b: Blob;
    try { b = await blob(); }
    catch (e) { if ((e as Error).name !== 'AbortError') toast('Could not make the video. Try another one.'); setBusy(false); return; }
    setBusy(false);
    if (IOS) {
      const file = new File([b], fileName(b), { type: b.type });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; }
        catch (e) { if ((e as Error).name === 'AbortError') return; }
      }
      if (!isVideo) { setHold(URL.createObjectURL(b)); return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fileName(b); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function share() {
    setBusy(true);
    try {
      const b = await blob();
      const file = new File([b], fileName(b), { type: b.type });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `${stats.title} with seouk26`, url: location.origin });
      else { setBusy(false); await save(); toast(isVideo ? 'Video saved. Share it from your files.' : 'Image saved. Share it from your photos.'); }
    } catch (e) { if ((e as Error).name !== 'AbortError') toast(isVideo ? 'Could not share. Try Save video.' : 'Could not share. Try Save image.'); }
    finally { setBusy(false); }
  }

  return (
    <section className="view share">
      <Header title="Share" onBack={() => back({ name: 'journal' })} />
      <div className="sh-body">
        <div className={`sh-preview ${fmt}`}>
          {!rec && (srcTab === 'video'
            ? <label className="sh-quick-photo"><Film aria-hidden /> <span>{vid ? 'Change video' : 'Use my video'}</span>
              <input type="file" accept="video/*" className="sr-only" onChange={(e) => void pickVideo(e)} /></label>
            : <label className="sh-quick-photo"><Camera aria-hidden /> <span>{photo ? 'Change photo' : 'Use my photo'}</span>
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => { pick(e); setSrcTab('photo'); }} /></label>)}
          <canvas ref={canvas} role="img" aria-label={`Share card preview: ${shown.title}, ${stats.when}. ${line}. ${tiles.map((t) => `${t.n} ${t.label}`).join(', ') || 'No activity yet'}.`} />
        </div>
        <div className="sh-controls">
          <div className="sh-row">
            <div className="seg" role="group" aria-label="Period">
              {(['today', 'week'] as const).map((p) => <button key={p} className={period === p ? 'on' : ''} aria-pressed={period === p} onClick={() => setPeriod(p)}>{p === 'today' ? 'Today' : 'This week'}</button>)}
            </div>
            <div className="seg" role="group" aria-label="Size">
              {(Object.keys(FORMATS) as Format[]).map((f) => <button key={f} className={fmt === f ? 'on' : ''} aria-pressed={fmt === f} onClick={() => setFmt(f)}>{FORMATS[f].label}</button>)}
            </div>
          </div>

          <div className={`sh-src${videoOk ? ' three' : ''}`} role="tablist" aria-label="Background">
            <button role="tab" aria-selected={srcTab === 'land'} className={srcTab === 'land' ? 'on' : ''} onClick={() => setSrcTab('land')}><Mountain aria-hidden /> {videoOk ? 'Scenes' : 'Landscapes'}</button>
            <button role="tab" aria-selected={srcTab === 'photo'} className={srcTab === 'photo' ? 'on' : ''} onClick={() => setSrcTab('photo')}><ImagePlus aria-hidden /> {videoOk ? 'Photo' : 'My photo'}</button>
            {videoOk && <button role="tab" aria-selected={srcTab === 'video'} className={srcTab === 'video' ? 'on' : ''} onClick={() => setSrcTab('video')}><Film aria-hidden /> Video</button>}
          </div>
          {srcTab === 'video' ? <>
            <div className="sh-photo-pick">
              {vid && !isVideo && <button className="btn-ghost" onClick={() => setBg('video')}><Film aria-hidden /> Use my video</button>}
              <label className="sh-photo btn-ghost"><Film aria-hidden /> {vid ? 'Change video' : 'Choose a video'}
                <input type="file" accept="video/*" className="sr-only" onChange={(e) => void pickVideo(e)} /></label>
            </div>
            {vid && <>
              <VideoTrim url={vid.url} duration={vid.duration} start={clip[0]} end={clip[1]} max={MAX_S} playhead={playhead}
                onChange={(a, b) => setClip([a, b])} />
              <label className="switch-row"><input type="checkbox" checked={ditherPhoto} onChange={(e) => setDitherPhoto(e.target.checked)} /> Retro dither the video</label>
              <label className="switch-row"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> {sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />} Include sound</label>
            </>}
            <p className="muted small">{vid ? `${sound ? 'Your voice will be in the video. ' : ''}Drag the frame to choose the part you want, or drag its edges to make it shorter (up to ${MAX_S} s).` : `Pick a video from your phone. Up to ${MAX_S} seconds of it go on the card; longer videos are trimmed, and you choose which part.`} Made on this device; nothing is uploaded.</p>
          </> : srcTab === 'land' ? <>
            <div className="sh-bgs" role="radiogroup" aria-label="Landscape">
              {BACKGROUNDS.map((b) => (
                <button key={b.id} role="radio" aria-checked={bg === b.id} aria-label={b.label} className={bg === b.id ? 'on' : ''} onClick={() => setBg(b.id)}>
                  <img src={`/share/${b.id}.jpg`} alt="" loading="lazy" />
                </button>
              ))}
            </div>
            <p className="muted small">Retro-futurist landscapes made with AI (FLUX.1 schnell on Cloudflare).</p>
          </> : <>
            <div className="sh-photo-pick">
              {photo && <button className={`sh-photo-thumb${bg === 'photo' ? ' on' : ''}`} aria-label="Use my photo" aria-pressed={bg === 'photo'} onClick={() => setBg('photo')}><img src={photo} alt="" /></button>}
              <label className="sh-photo btn-ghost"><ImagePlus aria-hidden /> {photo ? 'Change photo' : 'Choose a photo'}
                <input type="file" accept="image/*" className="sr-only" onChange={pick} /></label>
              <label className="btn-ghost"><Camera aria-hidden /> Take a photo
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick} /></label>
            </div>
            {photo && <label className="switch-row"><input type="checkbox" checked={ditherPhoto} onChange={(e) => setDitherPhoto(e.target.checked)} /> Retro dither my photo</label>}
            <p className="muted small">Your photo stays on this device. It is never uploaded.</p>
          </>}

          <h3 className="sh-h" id="sh-style-h">Style</h3>
          <div className="chips sh-styles" role="radiogroup" aria-labelledby="sh-style-h">
            {STYLES.map((st) => (
              <button key={st.id} role="radio" aria-checked={style === st.id} className={`chip${style === st.id ? ' on' : ''}`}
                onClick={() => { setStyle(st.id); setAccent(st.accent); }}>{st.label}</button>
            ))}
          </div>
          <h3 className="sh-h" id="sh-font-h">Font</h3>
          <div className="chips" role="radiogroup" aria-labelledby="sh-font-h">
            <button role="radio" aria-checked={!mono} className={`chip${!mono ? ' on' : ''}`} onClick={() => setMono(false)}>Style’s own</button>
            <button role="radio" aria-checked={mono} className={`chip sh-mono-chip${mono ? ' on' : ''}`} onClick={() => setMono(true)}>Mono</button>
          </div>
          <h3 className="sh-h" id="sh-acc-h">Colour</h3>
          <div className="sh-accents" role="radiogroup" aria-labelledby="sh-acc-h">
            {ACCENTS.map((a) => (
              <button key={a.id} role="radio" aria-checked={accent === a.id} aria-label={a.label} className={accent === a.id ? 'on' : ''}
                style={{ '--sw': a.c } as React.CSSProperties} onClick={() => setAccent(a.id)} />
            ))}
          </div>


          <h3 className="sh-h" id="sh-look-h">Look</h3>
          <div className="sh-looks" role="radiogroup" aria-labelledby="sh-look-h">
            {LOOKS.map((l) => (
              <button key={l.id} role="radio" aria-checked={look === l.id} className={look === l.id ? 'on' : ''} title={l.hint} onClick={() => setLook(l.id)}>
                <img className="sh-look-sw" src={`/luts/${l.id}.jpg`} alt="" />{l.label}
              </button>
            ))}
            {custom && (
              <button role="radio" aria-checked={look === 'custom'} className={look === 'custom' ? 'on' : ''} title={custom.title} onClick={() => setLook('custom')}>
                <span className="sh-look-sw sh-look-own" aria-hidden>.cube</span><span className="sh-look-name">{custom.title}</span>
              </button>
            )}
            <label className="sh-look-add" title="Import a 3D LUT (.cube), e.g. one exported from DaVinci Resolve">
              <span className="sh-look-sw sh-look-own" aria-hidden>+</span>Import LUT
              <input type="file" accept=".cube,text/plain" className="sr-only" onChange={(e) => void importLut(e)} />
            </label>
          </div>
          {look !== 'none' && (
            <div className="sh-strength">
              <label htmlFor="sh-strength">Strength</label>
              <input id="sh-strength" type="range" min={0} max={100} step={5} value={strength} onChange={(e) => setStrength(+e.target.value)} />
              <output htmlFor="sh-strength">{strength}%</output>
            </div>
          )}
          <p className="muted small">
            {look === 'custom' && custom ? `Your LUT “${custom.title}” (${custom.size}-point 3D .cube). ` : `${LOOKS.find((l) => l.id === look)?.hint ?? ''}. `}
            Each look is a real 3D LUT applied to every pixel, like a grade in DaVinci Resolve; you can import your own .cube. Done on this device.
          </p>

          <h3 className="sh-h"><label htmlFor="sh-title">Title</label></h3>
          <div className="sh-line">
            <input id="sh-title" value={title} maxLength={24} onChange={(e) => { setTitle(e.target.value); setTitleEdited(true); }} />
            {titleEdited && <button className="icon-btn" aria-label="Reset title" onClick={() => setTitleEdited(false)}><RotateCcw /></button>}
          </div>
          <label className="switch-row sh-streak"><input type="checkbox" checked={showStreak} onChange={(e) => setShowStreak(e.target.checked)} /> <Flame aria-hidden /> Show my streak</label>
          <h3 className="sh-h"><label htmlFor="sh-line">Line</label></h3>
          <div className="sh-line">
            <input id="sh-line" value={line} maxLength={90} onChange={(e) => { setLine(e.target.value); setEdited(true); }} />
            <button className="icon-btn" aria-label="Another line" onClick={() => { const i = suggestions.indexOf(line); setLine(suggestions[(i + 1) % suggestions.length]); setEdited(true); }}><Shuffle /></button>
          </div>
          <div className="chips">
            {suggestions.slice(0, 4).map((s) => <button key={s} className={`chip${s === line ? ' on' : ''}`} aria-pressed={s === line} onClick={() => { setLine(s); setEdited(true); }}>{s}</button>)}
          </div>

          {stats.tiles.length > 0 && <>
            <h3 className="sh-h">Show</h3>
            <div className="chips">
              {stats.tiles.map((t) => (
                <button key={t.id} className={`chip${hidden.has(t.id) ? '' : ' on'}`} aria-pressed={!hidden.has(t.id)}
                  onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}>{t.n} {t.label}</button>
              ))}
            </div>
          </>}
          <p className="muted small">Only these numbers go on the card. Nothing you wrote or said is shown{isVideo && sound ? ', apart from the video\'s own sound' : ''}.</p>
        </div>
      </div>
      {hold && (
        <div className="sh-hold" role="dialog" aria-modal="true" aria-label="Save to Photos">
          <img src={hold} alt="Your share card" />
          <p>Press and hold the picture, then tap <b>Save to Photos</b>.</p>
          <button className="btn-primary" onClick={() => { URL.revokeObjectURL(hold); setHold(undefined); }}>Done</button>
        </div>
      )}
      {rec ? (
        <div className="sh-bar sh-rec" role="status">
          <span className="sh-rec-t"><Film aria-hidden /> Making your video… {Math.floor(rec.t)} / {Math.round(rec.total)} s</span>
          <button className="btn-ghost" onClick={() => { if (recSignal.current) recSignal.current.cancelled = true; }}><X aria-hidden /> Cancel</button>
          <progress max={rec.total} value={rec.t} aria-label="Video progress" />
        </div>
      ) : <div className="sh-bar">
        <button className="btn-ghost" disabled={busy} onClick={() => void save()}><Download aria-hidden /> {isVideo ? 'Save video' : IOS ? 'Save to Photos' : 'Save image'}</button>
        <button className="btn-primary" disabled={busy} onClick={() => void share()}><Share2 aria-hidden /> Share</button>
      </div>}
    </section>
  );
}
