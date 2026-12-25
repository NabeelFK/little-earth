import type { BufferGeometry } from 'three';
import { hash01 } from '../shared/rng';
import { Ch, Kit, type Opt } from './kit';

/** Original procedural architecture. Every generator works in local space with its door on +z. */

const GLASS = '#33506b', GLASS2 = '#46698a', FRAME = '#f3efe6', STONE = '#b9b4a8', DARKSTONE = '#8d897f', WOOD = '#8a5f3c', DARKWOOD = '#5b3d29', PLANK = '#b98a56';
const LEAVES = ['#63964b', '#75a956', '#528645', '#82b560'];
const WALL: Opt = { ch: Ch.Wall, ao: 0.16 };
const ROOF: Opt = { ch: Ch.Roof };

export interface Model { geo: BufferGeometry; height: number; smoke: [number, number, number][] }

/* ------------------------------------------------------------------ parts */

function plinth(k: Kit, w: number, d: number, c = STONE) { k.box(0, -1.15, 0, w, 1.2, d, c, { ao: 0.35 }); }
function lawn(k: Kit, w: number, d: number, c = '#83b062') { k.box(0, -1.15, 0, w, 1.18, d, c, { ao: 0.5 }); }

interface Win { gap?: number; w?: number; h?: number; sill?: string | null; shutters?: string | null; glass?: string; lift?: number; sides?: number[]; frame?: string | null }
/** A grid of windows over the four walls of a block. */
function windows(k: Kit, cx: number, cz: number, w: number, d: number, y: number, floors: number, fh: number, o: Win = {}) {
  const gw = o.w ?? 0.17, gh = o.h ?? fh * 0.5, gap = o.gap ?? 0.42;
  for (const s of o.sides ?? [0, 1, 2, 3]) {
    const L = s & 1 ? d : w, D = (s & 1 ? w : d) / 2, n = Math.max(1, Math.floor((L - 0.12) / gap));
    for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n - 0.5) * (L - 0.08), yy = y + f * fh + (o.lift ?? fh * 0.28);
      if (o.frame !== null) k.quad(s, cx, cz, D + 0.006, u, yy - 0.025, gw + 0.05, gh + 0.05, o.frame ?? FRAME);
      k.quad(s, cx, cz, D + 0.012, u, yy, gw, gh, o.glass ?? GLASS, { glow: k.nextGlow() });
      if (o.sill) k.out(s, cx, cz, D, u, yy - 0.05, gw + 0.09, 0.035, 0.04, o.sill);
      if (o.shutters) { k.out(s, cx, cz, D, u - gw / 2 - 0.05, yy - 0.02, 0.06, gh + 0.04, 0.02, o.shutters); k.out(s, cx, cz, D, u + gw / 2 + 0.05, yy - 0.02, 0.06, gh + 0.04, 0.02, o.shutters); }
    }
  }
}
function door(k: Kit, side: number, cx: number, cz: number, D: number, u: number, y: number, c: string, w = 0.24, h = 0.44, step = true) {
  k.out(side, cx, cz, D, u, y, w + 0.09, h + 0.06, 0.025, FRAME).out(side, cx, cz, D + 0.02, u, y, w, h, 0.02, c);
  if (step) k.out(side, cx, cz, D, u, y - 0.02, w + 0.16, 0.05, 0.14, STONE);
}
/** Pitched roof built from courses, so it reads as tiles in this blocky world. Ridge runs along x unless turned. */
function gable(k: Kit, cx: number, cz: number, w: number, d: number, y: number, h: number, c: string, n = 5, turn = false, o: Opt = ROOF, over = 0.12, fill?: string) {
  const span = (turn ? w : d) + over * 2, len = (turn ? d : w) + over * 2;
  for (let i = 0; i < n; i++) {
    const t = span * (1 - i / n), sh = 1 - 0.09 * (i % 2);
    k.box(cx, y + (h * i) / n, cz, turn ? t : len, h / n, turn ? len : t, c, { ...o, shade: (o.shade ?? 1) * sh, bottom: i === 0 });
    if (fill) for (const e of [-1, 1]) { const q = len / 2 - over * 0.55; k.box(turn ? cx : cx + e * q, y + (h * i) / n, turn ? cz + e * q : cz, turn ? t - span / n * 1.1 : over, h / n, turn ? over : t - span / n * 1.1, fill, { ch: Ch.Wall }); }
  }
}
function hip(k: Kit, cx: number, cz: number, w: number, d: number, y: number, h: number, c: string, n = 5, o: Opt = ROOF, over = 0.12, to = 0.12) {
  for (let i = 0; i < n; i++) { const t = 1 - (i / n) * (1 - to); k.box(cx, y + (h * i) / n, cz, (w + over * 2) * t, h / n, (d + over * 2) * t, c, { ...o, shade: 1 - 0.09 * (i % 2), bottom: i === 0 }); }
}
function chimney(k: Kit, x: number, y: number, z: number, h: number, c = '#a4573f', smoke = true, r = 0.17) {
  k.box(x, y, z, r, h, r, c).box(x, y + h, z, r + 0.06, 0.05, r + 0.06, DARKSTONE).box(x, y + h + 0.05, z, r * 0.6, 0.05, r * 0.6, '#4a4038');
  if (smoke) k.smoke.push([x, y + h + 0.1, z]);
}
function tree(k: Kit, x: number, z: number, s = 1, y = 0.03) {
  const c = k.pick(LEAVES);
  k.box(x, y, z, 0.08 * s, 0.34 * s, 0.08 * s, '#6d4c33');
  k.box(x, y + 0.26 * s, z, 0.46 * s, 0.34 * s, 0.42 * s, c, { ch: Ch.Leaf, ao: 0.25 }).box(x + 0.05 * s, y + 0.5 * s, z - 0.03 * s, 0.32 * s, 0.26 * s, 0.32 * s, c, { ch: Ch.Leaf, shade: 1.12 });
}
function bush(k: Kit, x: number, z: number, s = 1, y = 0.03) { k.box(x, y, z, 0.24 * s, 0.17 * s, 0.22 * s, k.pick(LEAVES), { ch: Ch.Leaf, ao: 0.25 }); }
function hedge(k: Kit, x: number, z: number, w: number, d: number, h = 0.16) { k.box(x, 0.03, z, w, h, d, '#568646', { ao: 0.3 }); }
function flowers(k: Kit, x: number, z: number, w: number, d: number, n = 5) {
  k.box(x, 0.02, z, w, 0.05, d, '#6b4a33');
  for (let i = 0; i < n; i++) k.box(x + (k.rnd() - 0.5) * (w - 0.08), 0.06, z + (k.rnd() - 0.5) * (d - 0.08), 0.07, 0.08, 0.07, k.pick(['#e8607a', '#f4c84b', '#f2f0ea', '#a76bc4', '#ef8a3c']), { ch: Ch.Bare });
}
function fence(k: Kit, w: number, d: number, c = '#d9cfbd', gate = 0.5) {
  const h = 0.17;
  for (const [x, z, a, b] of [[0, -d / 2, w, 0.03], [-w / 2, 0, 0.03, d], [w / 2, 0, 0.03, d], [-(w + gate) / 4, d / 2, (w - gate) / 2, 0.03], [(w + gate) / 4, d / 2, (w - gate) / 2, 0.03]]) {
    k.box(x, 0.1, z, a, 0.03, b, c);
    const n = Math.max(2, Math.round(Math.max(a, b) / 0.24));
    for (let i = 0; i <= n; i++) k.box(x + (a > b ? (i / n - 0.5) * a : 0), 0.02, z + (b >= a ? (i / n - 0.5) * b : 0), 0.045, h, 0.045, c);
  }
}
function bench(k: Kit, x: number, z: number, turn = false) { k.box(x, 0.1, z, turn ? 0.13 : 0.42, 0.04, turn ? 0.42 : 0.13, PLANK).box(turn ? x : x - 0.15, 0.03, turn ? z - 0.15 : z, 0.05, 0.08, 0.05, '#4a4a4a').box(turn ? x : x + 0.15, 0.03, turn ? z + 0.15 : z, 0.05, 0.08, 0.05, '#4a4a4a'); }
export function lampPost(k: Kit, x: number, z: number, y = 0.03) { k.box(x, y, z, 0.05, 0.72, 0.05, '#2f3b46').box(x, y + 0.7, z, 0.14, 0.03, 0.14, '#2f3b46').box(x, y + 0.6, z, 0.1, 0.1, 0.1, '#fff1c4', { glow: -1 }); }
function awning(k: Kit, u: number, y: number, z: number, w: number, a: string, b = '#f5f1e6') { const n = Math.max(3, Math.round(w / 0.13)); for (let i = 0; i < n; i++) k.box(u + ((i + 0.5) / n - 0.5) * w, y, z, w / n, 0.045, 0.3, i & 1 ? b : a, { bottom: true }).box(u + ((i + 0.5) / n - 0.5) * w, y - 0.07, z + 0.14, w / n, 0.08, 0.02, i & 1 ? b : a); }
/** Flat roof with parapet and the small clutter that makes a skyline. */
function flatRoof(k: Kit, cx: number, cz: number, w: number, d: number, y: number, c = '#a9a9a4', rim: Opt = WALL, rimC = '#ffffff', clutter = 1) {
  k.box(cx, y, cz, w, 0.05, d, c);
  const t = 0.07, h = 0.15;
  k.box(cx, y, cz + d / 2 - t / 2, w + 0.04, h, t, rimC, rim).box(cx, y, cz - d / 2 + t / 2, w + 0.04, h, t, rimC, rim).box(cx + w / 2 - t / 2, y, cz, t, h, d, rimC, rim).box(cx - w / 2 + t / 2, y, cz, t, h, d, rimC, rim);
  if (!clutter) return;
  k.box(cx + (k.rnd() - 0.5) * w * 0.3, y + 0.05, cz + (k.rnd() - 0.5) * d * 0.3, w * 0.3, 0.32, d * 0.26, rimC, { ...rim, ao: 0 });
  for (let i = 0; i < clutter * 3; i++) k.box(cx + (k.rnd() - 0.5) * w * 0.7, y + 0.05, cz + (k.rnd() - 0.5) * d * 0.7, 0.15, 0.11, 0.2, k.pick(['#d6d6d2', '#8f979c', '#c3c5c2']));
}
function balcony(k: Kit, side: number, cx: number, cz: number, D: number, u: number, y: number, w: number, c: string, o: Opt = { ch: Ch.Wall }) {
  k.out(side, cx, cz, D, u, y, w, 0.04, 0.2, '#d9d6cf').out(side, cx, cz, D + 0.17, u, y + 0.04, w, 0.15, 0.03, c, o);
}
/* ------------------------------------------------------------------ homes */

type Gen = (k: Kit, w: number, d: number, era: number, v: number) => void;
const G: Record<string, Gen> = {
  tent(k, w, d, _e, v) {
    lawn(k, w, d, '#a9a064');
    const hide = ['#d8b98a', '#c9a071', '#e0c9a0'][v % 3];
    gable(k, -0.1, -0.1, 1.15, 1.05, 0.03, 0.95, hide, 7, true, { ao: 0.1 }, 0);
    k.box(-0.1, 0.03, 0.43, 0.26, 0.5, 0.04, '#4d3828').box(-0.1, 0.9, 0.45, 0.04, 0.2, 0.04, DARKWOOD).box(-0.1, 0.9, -0.62, 0.04, 0.2, 0.04, DARKWOOD);
    k.box(0.72, 0.03, 0.55, 0.24, 0.05, 0.24, '#6e6a63').box(0.72, 0.08, 0.55, 0.12, 0.09, 0.12, '#ff9a3c', { glow: -1 });
    k.smoke.push([0.72, 0.2, 0.55]);
    k.box(-0.8, 0.03, 0.65, 0.16, 0.2, 0.16, PLANK);
  },
  hut(k, w, d, _e, v) {
    lawn(k, w, d, '#96a366');
    k.box(-0.05, 0.03, -0.1, 1.3, 0.55, 1.2, '#cdb48c', { ao: 0.25 });
    for (const x of [-0.7, 0.6]) for (const z of [-0.7, 0.5]) k.box(x, 0.03, z, 0.09, 0.62, 0.09, DARKWOOD);
    hip(k, -0.05, -0.1, 1.35, 1.25, 0.58, 0.85, '#c2a05c', 6, { ao: 0.05 }, 0.2, 0.14);
    door(k, 0, -0.05, -0.1, 0.6, 0, 0.03, DARKWOOD, 0.26, 0.42, false);
    k.quad(1, -0.05, -0.1, 0.66, 0, 0.26, 0.17, 0.17, GLASS, { glow: k.nextGlow() });
    k.smoke.push([-0.05, 1.42, -0.1]);
    if (v & 1) fence(k, w - 0.12, d - 0.12, WOOD); k.box(0.76, 0.03, 0.6, 0.2, 0.24, 0.2, PLANK);
  },
  cottage(k, w, d, _e, v) {
    lawn(k, w, d);
    const bw = 1.35, bd = 1.1, z = -0.2;
    k.box(0, 0.03, z, bw + 0.05, 0.12, bd + 0.05, DARKSTONE).box(0, 0.03, z, bw, 0.68, bd, '#ffffff', WALL);
    windows(k, 0, z, bw, bd, 0.08, 1, 0.62, { gap: 0.5, w: 0.2, h: 0.22, sill: WOOD, shutters: v % 2 ? '#5c7f63' : '#8b4a3a', sides: [1, 2, 3] });
    for (const u of [-0.42, 0.42]) { k.quad(0, 0, z, bd / 2 + 0.006, u, 0.24, 0.25, 0.27, FRAME).quad(0, 0, z, bd / 2 + 0.012, u, 0.265, 0.2, 0.22, GLASS, { glow: k.nextGlow() }); k.out(0, 0, z, bd / 2, u, 0.2, 0.3, 0.05, 0.08, WOOD); k.out(0, 0, z, bd / 2 + 0.01, u, 0.25, 0.26, 0.06, 0.06, k.pick(['#e8607a', '#f4c84b', '#ef8a3c']), { ch: Ch.Bare }); }
    door(k, 0, 0, z, bd / 2, 0, 0.03, v % 2 ? '#3f6d8c' : '#7a3b2e');
    const thatch = v < 2;
    gable(k, 0, z, bw, bd, 0.7, 0.72, thatch ? '#c9a55f' : '#ffffff', 6, false, thatch ? {} : ROOF, 0.15, '#ffffff');
    chimney(k, 0.45, 0.95, z - 0.12, 0.6, '#9a8f82');
    fence(k, w - 0.1, d - 0.1); flowers(k, -0.6, 0.62, 0.55, 0.22); flowers(k, 0.6, 0.62, 0.5, 0.22);
    if (v % 3 === 0) tree(k, 0.8, -0.75, 0.7); bush(k, -0.82, -0.7, 0.9);
  },
  farmhouse(k, w, d, _e, v) {
    lawn(k, w, d, '#8faf64');
    k.box(-0.35, 0.03, -0.1, 1.7, 1.1, 1.15, '#ffffff', WALL).box(0.85, 0.03, -0.05, 0.85, 0.62, 1.0, '#ffffff', { ...WALL, shade: 0.94 });
    windows(k, -0.35, -0.1, 1.7, 1.15, 0.03, 2, 0.54, { gap: 0.52, w: 0.18, h: 0.24, sill: FRAME, shutters: '#4c6b58' });
    windows(k, 0.85, -0.05, 0.85, 1.0, 0.03, 1, 0.6, { gap: 0.5, w: 0.18, h: 0.22, sides: [1, 2] });
    door(k, 0, -0.35, -0.1, 0.575, 0, 0.03, '#4c6b58');
    k.out(0, -0.35, -0.1, 0.575, 0, 0.6, 0.6, 0.05, 0.34, '#ffffff', ROOF).box(-0.62, 0.03, 0.78, 0.04, 0.58, 0.04, FRAME).box(-0.08, 0.03, 0.78, 0.04, 0.58, 0.04, FRAME);
    gable(k, -0.35, -0.1, 1.7, 1.15, 1.13, 0.66, '#ffffff', 5, false, ROOF, 0.13, '#ffffff'); gable(k, 0.85, -0.05, 0.85, 1.0, 0.65, 0.5, '#ffffff', 4, false, ROOF, 0.1);
    chimney(k, -0.9, 1.4, -0.1, 0.55);
    k.box(1.1, 0.03, 0.75, 0.3, 0.2, 0.2, '#d8b64f').box(0.78, 0.03, 0.8, 0.26, 0.2, 0.2, '#cfab45'); if (v & 1) tree(k, -1.25, 0.72, 0.8); else bush(k, -1.2, 0.75);
  },
  townhouse(k, w, d, _e, v) {
    plinth(k, w, d, '#a59f92');
    const bw = w - 0.28, bd = d - 0.4, z = -0.08, fl = 2 + (v % 2), fh = 0.58;
    k.box(0, 0.05, z, bw, fh, bd, '#c9c2b3', { ao: 0.2 });
    k.box(0, 0.05 + fh, z, bw + 0.14, fh * (fl - 1), bd + 0.14, '#ffffff', { ch: Ch.Wall });
    const W = bw + 0.14, D = bd + 0.14;
    // Exposed timbers.
    for (const s of [0, 1, 2, 3]) {
      const L = s & 1 ? D : W, E = (s & 1 ? W : D) / 2, n = Math.round(L / 0.46);
      for (let f = 1; f <= fl; f++) k.out(s, 0, z, E - 0.01, 0, 0.02 + f * fh, L + 0.03, 0.06, 0.035, DARKWOOD);
      for (let i = 0; i <= n; i++) k.out(s, 0, z, E - 0.01, (i / n - 0.5) * (L - 0.05), 0.05 + fh, 0.05, fh * (fl - 1), 0.03, DARKWOOD);
    }
    windows(k, 0, z, W, D, 0.05 + fh, fl - 1, fh, { gap: 0.46, w: 0.17, h: 0.27, frame: DARKWOOD });
    windows(k, 0, z, bw, bd, 0.05, 1, fh, { gap: 0.6, w: 0.2, h: 0.22, sides: [1, 2, 3] });
    door(k, 0, 0, z, bd / 2, -0.35, 0.05, '#6b3d2b'); k.quad(0, 0, z, bd / 2 + 0.012, 0.3, 0.24, 0.42, 0.24, GLASS, { glow: k.nextGlow() }); k.out(0, 0, z, bd / 2, 0.3, 0.18, 0.5, 0.05, 0.07, DARKWOOD);
    const y = 0.05 + fh * fl, turn = v % 3 !== 2;
    gable(k, 0, z, W, D, y, 0.95, '#ffffff', 7, turn, ROOF, 0.1, '#ffffff');
    if (turn) { k.quad(0, 0, z, D / 2 + 0.06, 0, y + 0.22, 0.16, 0.22, GLASS, { glow: k.nextGlow() }); } else for (const x of [-0.35, 0.35]) { k.box(x, y + 0.12, z + D * 0.28, 0.3, 0.36, 0.4, '#ffffff', WALL).box(x, y + 0.48, z + D * 0.28, 0.38, 0.07, 0.48, '#ffffff', ROOF); k.quad(0, x, z + D * 0.28, 0.206, 0, y + 0.2, 0.16, 0.2, GLASS, { glow: k.nextGlow() }); }
    chimney(k, 0.42, y + 0.35, z - 0.2, 0.7, '#8f7a6a');
    if (v % 2) k.box(-0.75, 0.05, z + bd / 2 + 0.12, 0.2, 0.22, 0.2, WOOD);
  },
  stonehouse(k, w, d, _e, v) {
    plinth(k, w, d);
    const bw = w - 0.4, bd = d - 0.5, z = -0.12, fh = 0.6, fl = 2 + (v % 2);
    k.box(0, 0.05, z, bw, fh * fl, bd, '#ffffff', WALL).box(0, 0.05 + fh, z, bw + 0.05, 0.05, bd + 0.05, STONE);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < fl * 2; i++) k.box((sx * bw) / 2, 0.05 + i * fh * 0.5, z + (sz * bd) / 2, 0.16 - (i % 2) * 0.05, 0.24, 0.16 - (i % 2) * 0.05, '#cfc8b8');
    windows(k, 0, z, bw, bd, 0.05, fl, fh, { gap: 0.52, w: 0.2, h: 0.3, sill: '#cfc8b8', frame: '#cfc8b8' });
    k.out(0, 0, z, bd / 2, 0, 0.05, 0.7, 0.62, 0.1, '#cfc8b8'); door(k, 0, 0, z, bd / 2 + 0.09, 0, 0.05, '#4a3426', 0.3, 0.46);
    const y = 0.05 + fh * fl; k.box(0, y, z, bw + 0.12, 0.06, bd + 0.12, '#cfc8b8');
    hip(k, 0, z, bw, bd, y + 0.06, 0.8, '#ffffff', 6, ROOF, 0.1, 0.2);
    chimney(k, bw * 0.3, y + 0.3, z, 0.75, '#a9a294'); chimney(k, -bw * 0.32, y + 0.3, z, 0.65, '#a9a294', false);
    hedge(k, -w / 2 + 0.12, 0.3, 0.12, d * 0.6); hedge(k, w / 2 - 0.12, 0.3, 0.12, d * 0.6);
  },
  terrace(k, w, d, _e, v) {
    plinth(k, w, d, '#a7a49c');
    const bw = w - 0.06, bd = d - 0.55, z = -0.1, fl = 2 + (v % 2), fh = 0.56, n = Math.round(w), uw = bw / n;
    k.box(0, 0.05, z, bw, fh * fl, bd, '#ffffff', WALL);
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * uw - bw / 2;
      door(k, 0, x, z, bd / 2, -0.22, 0.05, ['#2f5d7c', '#7d2f35', '#2f6b52', '#c08a2e'][(i + v) % 4], 0.2, 0.42);
      k.out(0, x, z, bd / 2, 0.2, 0.05, 0.36, 0.52, 0.12, '#ffffff', WALL).quad(0, x, z, bd / 2 + 0.13, 0.2, 0.2, 0.27, 0.27, GLASS, { glow: k.nextGlow() }).out(0, x, z, bd / 2, 0.2, 0.57, 0.4, 0.05, 0.15, FRAME);
      for (let f = 1; f < fl; f++) for (const u of [-0.22, 0.2]) { const y = 0.05 + f * fh + 0.13; k.quad(0, x, z, bd / 2 + 0.006, u, y - 0.03, 0.23, 0.35, FRAME).quad(0, x, z, bd / 2 + 0.012, u, y, 0.17, 0.29, GLASS, { glow: k.nextGlow() }).out(0, x, z, bd / 2, u, y - 0.06, 0.26, 0.04, 0.05, FRAME); }
      chimney(k, x + uw / 2 - 0.12, 0.05 + fh * fl + 0.25, z, 0.55, '#9c5a45', i % 2 === 0);
      hedge(k, x + 0.2, d / 2 - 0.12, 0.42, 0.1, 0.13);
    }
    windows(k, 0, z, bw, bd, 0.05, fl, fh, { gap: 0.5, w: 0.17, h: 0.28, sides: [1, 2, 3] });
    k.box(0, 0.05 + fh * fl, z, bw + 0.05, 0.05, bd + 0.1, FRAME);
    gable(k, 0, z, bw, bd, 0.1 + fh * fl, 0.6, '#ffffff', 5, false, ROOF, 0.05, '#ffffff');
  },
  tenement(k, w, d, _e, v) {
    plinth(k, w, d, '#a7a49c');
    const bw = w - 0.18, bd = d - 0.22, fl = 4 + (v % 3), fh = 0.54, y = 0.05 + fh * fl;
    k.box(0, 0.05, 0, bw, fh * fl, bd, '#ffffff', WALL).box(0, 0.05, 0, bw + 0.05, fh, bd + 0.05, '#ffffff', { ch: Ch.Wall, shade: 0.8, ao: 0.2 });
    windows(k, 0, 0, bw, bd, 0.05 + fh, fl - 1, fh, { gap: 0.4, w: 0.17, h: 0.31, sill: FRAME });
    windows(k, 0, 0, bw + 0.05, bd + 0.05, 0.05, 1, fh, { gap: 0.55, w: 0.3, h: 0.3, sides: [1, 2, 3], frame: null });
    door(k, 0, 0, 0, bd / 2 + 0.03, 0, 0.05, '#5a3a2a', 0.32, 0.44); for (const u of [-bw * 0.3, bw * 0.3]) k.quad(0, 0, 0, bd / 2 + 0.035, u, 0.16, bw * 0.24, 0.32, GLASS2, { glow: k.nextGlow() });
    k.box(0, 0.05 + fh, 0, bw + 0.1, 0.05, bd + 0.1, FRAME).box(0, y, 0, bw + 0.16, 0.08, bd + 0.16, FRAME);
    if (v % 2) for (let f = 2; f < fl; f++) balcony(k, 0, 0, 0, bd / 2, 0, 0.05 + f * fh, 0.7, '#3c4248', {});
    if (v % 3 === 0) flatRoof(k, 0, 0, bw, bd, y + 0.08, '#9fae9b', ROOF); else { hip(k, 0, 0, bw, bd, y + 0.08, 0.55, '#ffffff', 5, ROOF, 0.06, 0.55); for (const x of [-0.6, 0.6]) { k.box(x * bw * 0.4, y + 0.08, bd * 0.42, 0.34, 0.36, 0.3, '#ffffff', WALL).box(x * bw * 0.4, y + 0.44, bd * 0.42, 0.42, 0.06, 0.38, '#ffffff', ROOF); k.quad(0, x * bw * 0.4, bd * 0.42, 0.156, 0, y + 0.16, 0.18, 0.2, GLASS, { glow: k.nextGlow() }); } }
    chimney(k, bw * 0.32, y + 0.2, -bd * 0.25, 0.75, '#8f5644'); chimney(k, -bw * 0.32, y + 0.2, -bd * 0.2, 0.65, '#8f5644', false);
  },
  villa(k, w, d, era, v) {
    lawn(k, w, d, '#86b564');
    if (era < 4 || v % 2) {
      k.box(-0.2, 0.03, -0.35, 1.7, 1.15, 1.3, '#ffffff', WALL).box(0.85, 0.03, 0.05, 0.75, 0.62, 1.1, '#ffffff', { ...WALL, shade: 0.95 });
      windows(k, -0.2, -0.35, 1.7, 1.3, 0.03, 2, 0.56, { gap: 0.48, w: 0.2, h: 0.28, sill: FRAME }); windows(k, 0.85, 0.05, 0.75, 1.1, 0.03, 1, 0.58, { gap: 0.42, w: 0.22, h: 0.28, sides: [0, 1] });
      hip(k, -0.2, -0.35, 1.7, 1.3, 1.18, 0.6, '#ffffff', 5, ROOF, 0.14, 0.25); hip(k, 0.85, 0.05, 0.75, 1.1, 0.65, 0.32, '#ffffff', 3, ROOF, 0.1, 0.4);
      door(k, 0, -0.2, -0.35, 0.65, 0.1, 0.03, '#35576b', 0.28, 0.46); chimney(k, -0.8, 1.4, -0.4, 0.5);
    } else {
      k.box(-0.15, 0.03, -0.3, 1.9, 0.62, 1.4, '#f3f1ec', { ao: 0.15 }).box(0.15, 0.65, -0.45, 1.5, 0.58, 1.1, '#ffffff', WALL);
      windows(k, -0.15, -0.3, 1.9, 1.4, 0.03, 1, 0.6, { gap: 0.62, w: 0.46, h: 0.36, frame: null, lift: 0.12 }); windows(k, 0.15, -0.45, 1.5, 1.1, 0.65, 1, 0.56, { gap: 0.7, w: 0.44, h: 0.32, frame: null, lift: 0.12 });
      k.box(-0.15, 0.65, -0.3, 2.0, 0.06, 1.5, '#d8d5cd').box(0.15, 1.23, -0.45, 1.62, 0.07, 1.22, '#d8d5cd');
    }
    k.box(0.75, 0.02, 1.0, 0.95, 0.04, 0.5, '#e7e2d6').flat(0.75, 0.065, 1.0, 0.8, 0.36, '#58b9d6');
    hedge(k, 0, -d / 2 + 0.1, w - 0.1, 0.12, 0.2); hedge(k, -w / 2 + 0.1, 0, 0.12, d - 0.2, 0.2); hedge(k, w / 2 - 0.1, 0, 0.12, d - 0.2, 0.2);
    k.box(-0.2, 0.0, 0.95, 0.3, 0.04, 0.95, '#cfc8ba'); tree(k, -1.05, 0.95, 0.95); flowers(k, -0.62, 0.6, 0.3, 0.3);
  },
  walkup(k, w, d, _e, v) {
    plinth(k, w, d, '#b4b2ab');
    const bw = w - 0.2, bd = d - 0.34, z = -0.05, fl = 3 + (v % 4), fh = 0.52, y = 0.05 + fl * fh;
    const shop = v % 2 === 0;
    k.box(0, 0.05, z, bw, fh * fl, bd, '#ffffff', WALL);
    if (shop) { k.box(0, 0.05, z, bw + 0.04, fh, bd + 0.04, '#e8e4da', { ao: 0.15 }); k.quad(0, 0, z, bd / 2 + 0.03, 0.12, 0.12, bw * 0.6, 0.32, GLASS2, { glow: k.nextGlow() }); awning(k, 0.1, 0.05 + fh, z + bd / 2 + 0.13, bw * 0.72, k.pick(['#c94f45', '#3f7f8c', '#d99a33', '#54865c'])); door(k, 0, 0, z, bd / 2 + 0.02, -bw * 0.38, 0.05, '#3e5160', 0.22, 0.4); }
    else { door(k, 0, 0, z, bd / 2, 0, 0.05, '#5d4636', 0.28, 0.42); windows(k, 0, z, bw, bd, 0.05, 1, fh, { gap: 0.6, w: 0.24, h: 0.26, sides: [1, 2, 3] }); }
    windows(k, 0, z, bw, bd, 0.05 + fh, fl - 1, fh, { gap: 0.43, w: 0.21, h: 0.29, sill: '#e9e5db', frame: '#e9e5db' });
    const cols = Math.max(1, Math.round(bw / 1.1));
    for (let f = 1; f < fl; f++) { if (v % 3 !== 1) for (let i = 0; i < cols; i++) balcony(k, 0, 0, z, bd / 2, ((i + 0.5) / cols - 0.5) * bw, 0.05 + f * fh, 0.72, '#ffffff', { ch: Ch.Wall, shade: 0.86 }); if (v % 3 === 2) balcony(k, 1, 0, z, bw / 2, 0, 0.05 + f * fh, 0.7, '#ffffff', { ch: Ch.Wall, shade: 0.86 }); }
    if (v % 5 === 4 || v % 5 === 1) { gable(k, 0, z, bw, bd, y, 0.42, '#ffffff', 4, false, ROOF, 0.08, '#ffffff'); chimney(k, 0.4, y + 0.2, z, 0.35, '#b7a595', false); }
    else flatRoof(k, 0, z, bw, bd, y, '#a8aaa6');
  },
  slab(k, w, d, _e, v) {
    lawn(k, w, d, '#89b26c');
    const bw = w - 0.36, bd = Math.min(d - 0.6, 1.75), z = -(d - bd) / 2 + 0.18, fl = 5 + (v % 4), fh = 0.5, y = 0.05 + fl * fh;
    k.box(0, 0.02, z, bw + 0.1, 0.06, bd + 0.1, STONE).box(0, 0.05, z, bw, fh * fl, bd, '#ffffff', WALL);
    windows(k, 0, z, bw, bd, 0.05, fl, fh, { gap: 0.42, w: 0.24, h: 0.27, frame: '#eceae4' });
    const n = Math.max(2, Math.round(bw / 0.9));
    for (let i = 0; i < n; i++) { const u = ((i + 0.5) / n - 0.5) * bw; if (i % 2 === 0) { k.out(0, 0, z, bd / 2, u, 0.05, 0.42, fh * fl + 0.12, 0.09, '#ffffff', { ch: Ch.Wall, shade: 0.82, ao: 0.1 }); for (let f = 1; f < fl; f++) k.quad(0, 0, z, bd / 2 + 0.096, u, 0.05 + f * fh + 0.05, 0.2, 0.36, GLASS2, { glow: k.nextGlow() }); door(k, 0, 0, z, bd / 2 + 0.09, u, 0.05, '#47545c', 0.26, 0.4); } else for (let f = 1; f < fl; f++) balcony(k, 0, 0, z, bd / 2, u, 0.05 + f * fh, 0.7, v % 2 ? '#e2ded4' : '#ffffff', v % 2 ? {} : { ch: Ch.Wall, shade: 1.1 }); }
    for (let f = 1; f < fl; f += 1) for (const s of [2]) balcony(k, s, 0, z, bd / 2, bw * 0.25, 0.05 + f * fh, 0.8, '#ffffff', { ch: Ch.Wall, shade: 0.9 });
    if (v % 2) gable(k, 0, z, bw, bd, y, 0.4, '#ffffff', 4, false, ROOF, 0.1, '#ffffff'); else flatRoof(k, 0, z, bw, bd, y, '#a5a7a4', WALL, '#ffffff', 2);
    if (d > 2.4) { const zz = z + bd / 2 + 0.5; tree(k, -w * 0.34, zz, 0.9); tree(k, w * 0.36, zz + 0.1, 0.85); bench(k, 0.1, zz + 0.12); hedge(k, -0.45, zz, 0.6, 0.12); }
  },
  tower(k, w, d, _e, v) {
    plinth(k, w, d, '#bcbab4');
    const s = Math.min(w, d) - 0.7, fl = 9 + (v % 3) * 2 + (v > 2 ? 1 : 0), fh = 0.48, y = 0.05 + fl * fh, style = v % 3;
    k.box(0, 0.05, 0, w - 0.3, 0.5, d - 0.3, '#dcd8ce', { ao: 0.12 }); windows(k, 0, 0, w - 0.3, d - 0.3, 0.05, 1, 0.5, { gap: 0.5, w: 0.38, h: 0.3, frame: null, lift: 0.1 }); k.box(0, 0.55, 0, w - 0.2, 0.06, d - 0.2, '#f0ede5');
    door(k, 0, 0, 0, d / 2 - 0.15, 0, 0.05, '#3a4650', 0.36, 0.4);
    if (style === 0) {
      // Twin shafts in brick with stacked balconies, after the slab towers of seaside suburbs.
      k.box(0, 0.05, 0, s, y, s * 0.72, '#ffffff', WALL).box(0, 0.05, 0, s * 0.6, y + 0.22, s, '#ffffff', { ...WALL, shade: 0.94 });
      windows(k, 0, 0, s, s * 0.72, 0.6, fl - 1, fh, { gap: 0.4, w: 0.22, h: 0.26, frame: null }); windows(k, 0, 0, s * 0.6, s, 0.6, fl - 1, fh, { gap: 0.44, w: 0.24, h: 0.26, sides: [0, 2], frame: null });
      for (let f = 1; f < fl; f++) for (const u of [-1, 1]) for (const q of [0, 2]) balcony(k, q, 0, 0, s * 0.36, u * s * 0.4, 0.12 + f * fh, s * 0.2, '#ffffff', { ch: Ch.Wall, shade: 1.1 });
      flatRoof(k, 0, 0, s * 0.6, s, y + 0.27, '#a9a59d'); k.box(0, y + 0.05, 0, s, 0.1, s * 0.72, '#a9a59d');
    } else if (style === 1) {
      // White frame with deep windows on every floor.
      k.box(0, 0.05, 0, s, y, s, '#ffffff', WALL);
      for (let f = 1; f < fl; f++) { for (const q of [0, 1, 2, 3]) k.out(q, 0, 0, s / 2, 0, f * fh + 0.02, s + 0.08, 0.07, 0.06, '#f4f2ed'); }
      windows(k, 0, 0, s, s, 0.05, fl, fh, { gap: 0.36, w: 0.23, h: 0.28, frame: null, glass: GLASS2 });
      for (const a of [-1, 1]) for (const b of [-1, 1]) k.box((a * s) / 2, 0.05, (b * s) / 2, 0.16, y + 0.1, 0.16, '#f4f2ed');
      flatRoof(k, 0, 0, s, s, y + 0.05, '#c2c3c0', {}, '#f4f2ed', 2);
    } else {
      // Slim tower with a glazed corner and a stepped crown.
      k.box(0, 0.05, 0, s, y - 1, s, '#ffffff', WALL).box(-0.12, y - 0.95, -0.12, s - 0.3, 1, s - 0.3, '#ffffff', WALL);
      windows(k, 0, 0, s, s, 0.6, fl - 3, fh, { gap: 0.4, w: 0.2, h: 0.3, frame: '#e6e2d8' }); windows(k, -0.12, -0.12, s - 0.3, s - 0.3, y - 0.92, 2, fh, { gap: 0.4, w: 0.22, h: 0.28, frame: null });
      k.box(s / 2 - 0.24, 0.6, s / 2 - 0.24, 0.62, y - 1.45, 0.62, '#6d93ab', { shade: 0.95 }); for (let f = 1; f < fl - 1; f++) { k.box(s / 2 - 0.24, 0.05 + f * fh + 0.02, s / 2 - 0.24, 0.66, 0.05, 0.66, '#e8ecec'); k.quad(0, s / 2 - 0.24, s / 2 - 0.24, 0.316, 0, 0.12 + f * fh, 0.5, 0.34, '#5d86a0', { glow: k.nextGlow() }); k.quad(1, s / 2 - 0.24, s / 2 - 0.24, 0.316, 0, 0.12 + f * fh, 0.5, 0.34, '#5d86a0', { glow: k.nextGlow() }); }
      flatRoof(k, -0.12, -0.12, s - 0.3, s - 0.3, y + 0.05, '#a9aaa6'); k.box(-0.3, y + 0.4, -0.3, 0.05, 1.1, 0.05, '#cfd3d4').box(-0.3, y + 1.45, -0.3, 0.08, 0.08, 0.08, '#ff5b4a', { glow: -1 });
    }
    for (const x of [-1, 1]) { k.box(x * (w / 2 - 0.2), 0.05, d / 2 - 0.12, 0.3, 0.12, 0.18, '#c9c5ba'); bush(k, x * (w / 2 - 0.2), d / 2 - 0.12, 0.8, 0.14); }
  },
  gardentower(k, w, d, _e, v) {
    lawn(k, w, d, '#7eb163');
    const s = Math.min(w, d) - 0.6, fl = 8 + (v % 4), fh = 0.52;
    for (let f = 0; f < fl; f++) {
      const t = f < fl * 0.5 ? 0 : f < fl * 0.8 ? 0.22 : 0.5, W = w - 0.7 - t, D = s - t, y = 0.05 + f * fh, sh = (f % 2) * 0.12 - 0.06;
      k.box(sh, y, 0, W, fh, D, '#ffffff', { ch: Ch.Wall, ao: f ? 0 : 0.15 }).box(sh, y + fh - 0.05, 0, W + 0.34, 0.06, D + 0.34, '#f4f1e8', { bottom: true });
      windows(k, sh, 0, W, D, y, 1, fh, { gap: 0.52, w: 0.4, h: 0.32, frame: null, glass: '#4b7c80', lift: 0.08 });
      for (const q of [0, 1, 2, 3]) for (let i = 0; i < 3; i++) if (k.rnd() < 0.7) k.out(q, sh, 0, (q & 1 ? W : D) / 2 + 0.03, (i - 1) * 0.6 + (k.rnd() - 0.5) * 0.3, y + fh, 0.3 + k.rnd() * 0.2, 0.12 + k.rnd() * 0.14, 0.13, k.pick(LEAVES), { ch: Ch.Leaf });
    }
    const y = 0.05 + fl * fh; tree(k, -0.3, 0.2, 1.1, y); tree(k, 0.4, -0.3, 0.9, y); bush(k, 0.35, 0.4, 1.2, y); k.box(0.1, y + 0.25, -0.05, 0.7, 0.04, 0.5, '#28415e').box(0.1, y, -0.05, 0.05, 0.25, 0.05, '#888');
    door(k, 0, 0, 0, s / 2, 0, 0.03, '#35605a', 0.4, 0.42); tree(k, w / 2 - 0.3, d / 2 - 0.3, 0.8);
  },

  /* ---------------------------------------------------------------- food */
  field(k, w, d, _e, v) {
    k.box(0, -1.15, 0, w - 0.04, 1.18, d - 0.04, '#8a6844', { ao: 0.3 });
    const crop = v % 4, rows = Math.floor((d - 0.3) / 0.3);
    for (let r = 0; r < rows; r++) {
      const z = -d / 2 + 0.3 + r * 0.3;
      if (crop === 1) for (let i = 0; i < (w - 0.4) / 0.34; i++) k.box(-w / 2 + 0.34 + i * 0.34, 0.02, z, 0.19, 0.15, 0.17, '#ffffff', { ch: Ch.Crop, shade: 0.8 + k.rnd() * 0.15, ao: 0.2 });
      else for (let i = 0; i < 3; i++) k.box((i - 1) * (w - 0.35) / 3, 0.02, z, (w - 0.45) / 3, 0.2 + k.rnd() * 0.05, 0.17, '#ffffff', { ch: Ch.Crop, shade: (crop === 2 ? 0.86 : 1) + (k.rnd() - 0.5) * 0.12, ao: 0.35 });
    }
    if (v % 3 === 0) k.box(w * 0.2, 0.02, 0.1, 0.05, 0.62, 0.05, DARKWOOD).box(w * 0.2, 0.36, 0.1, 0.4, 0.05, 0.05, DARKWOOD).box(w * 0.2, 0.28, 0.1, 0.18, 0.22, 0.12, '#a8553f').box(w * 0.2, 0.54, 0.1, 0.13, 0.12, 0.12, '#e3c998').box(w * 0.2, 0.65, 0.1, 0.24, 0.03, 0.24, '#c9a55f');
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.box((x * w) / 2 - x * 0.06, 0, (z * d) / 2 - z * 0.06, 0.07, 0.24, 0.07, DARKWOOD);
  },
  orchard(k, w, d, _e, v) {
    lawn(k, w, d, '#88b060');
    for (let x = -w / 2 + 0.6; x < w / 2 - 0.2; x += 0.95) for (let z = -d / 2 + 0.6; z < d / 2 - 0.2; z += 0.95) { tree(k, x, z, 1); for (let i = 0; i < 4; i++) k.box(x + (k.rnd() - 0.5) * 0.46, 0.4 + k.rnd() * 0.25, z + (k.rnd() < 0.5 ? 1 : -1) * 0.21, 0.06, 0.06, 0.05, v % 2 ? '#d8432f' : '#f0a03a', { ch: Ch.Bare }); }
    fence(k, w - 0.08, d - 0.08, WOOD, 0.8); k.box(w / 2 - 0.35, 0.03, d / 2 - 0.35, 0.26, 0.16, 0.2, PLANK);
  },
  pasture(k, w, d, _e, v) {
    lawn(k, w, d, '#92ba69'); fence(k, w - 0.08, d - 0.08, '#c9b596', 0.8);
    k.box(-w / 2 + 0.75, 0.03, -d / 2 + 0.6, 0.95, 0.5, 0.7, PLANK, { ao: 0.2 }); gable(k, -w / 2 + 0.75, -d / 2 + 0.6, 0.95, 0.7, 0.53, 0.35, '#8d5b45', 4, false, {}, 0.1); k.quad(0, -w / 2 + 0.75, -d / 2 + 0.6, 0.355, 0, 0.03, 0.4, 0.38, '#3b2a1e');
    k.box(w / 2 - 0.6, 0.03, -d / 2 + 0.4, 0.55, 0.12, 0.2, WOOD).flat(w / 2 - 0.6, 0.155, -d / 2 + 0.4, 0.47, 0.13, '#5db3d0'); if (v & 1) tree(k, w / 2 - 0.5, d / 2 - 0.7, 1.2);
  },
  barn(k, w, d, _e, v) {
    lawn(k, w, d, '#a7a15f');
    const c = v % 2 ? '#a8452f' : '#8a5a3a', bw = 1.9, z = -0.1;
    k.box(-0.25, 0.03, z, bw, 0.95, 1.4, c, { ao: 0.2 }); for (let i = 0; i < 8; i++) k.quad(0, -0.25, z, 0.706, (i / 7 - 0.5) * (bw - 0.06), 0.03, 0.025, 0.95, '#6e2f22');
    k.quad(0, -0.25, z, 0.71, 0, 0.03, 0.7, 0.72, '#f0e8da').quad(0, -0.25, z, 0.716, 0, 0.06, 0.62, 0.64, '#5e2d21');
    for (let i = 0; i < 3; i++) k.box(-0.25, 0.98 + i * 0.16, z, bw + 0.2, 0.16, 1.62 - i * 0.18, '#6f6a66', { shade: 1 - (i % 2) * 0.08, bottom: !i }); for (let i = 0; i < 4; i++) k.box(-0.25, 1.46 + i * 0.1, z, bw + 0.2, 0.1, 1.05 - i * 0.26, '#6f6a66', { shade: 1 - (i % 2) * 0.08 });
    k.box(1.12, 0.03, -0.35, 0.6, 1.5, 0.6, '#b9bcb8', { ao: 0.2 }).box(1.12, 1.53, -0.35, 0.5, 0.14, 0.5, '#d9dbd7').box(1.12, 1.67, -0.35, 0.28, 0.1, 0.28, '#d9dbd7'); for (let i = 1; i < 5; i++) k.box(1.12, i * 0.3, -0.35, 0.63, 0.03, 0.63, '#8f938f');
    for (const x of [0.8, 1.12]) k.box(x, 0.03, 0.62, 0.27, 0.22, 0.22, '#d8b64f'); k.box(0.96, 0.25, 0.62, 0.27, 0.2, 0.22, '#e0c05c');
  },
  fishery(k, w, d) {
    k.box(0, -1.0, d * 0.25, w, 1.05, d * 0.5, '#b8a57f', { ao: 0.3 });
    k.box(0, 0.02, 0, w - 0.1, 0.07, d, PLANK).box(0.35, 0.02, -d / 2 - 1.1, 0.6, 0.07, 2.3, PLANK); for (let i = 0; i < 7; i++) k.box(0.35, 0.092, -d / 2 - i * 0.33, 0.6, 0.005, 0.03, DARKWOOD);
    for (let i = 0; i < 4; i++) for (const x of [0.08, 0.62]) k.box(x, -1.4, -d / 2 - 0.2 - i * 0.65, 0.09, 1.72, 0.09, DARKWOOD);
    k.box(-0.42, 0.09, 0.2, 0.9, 0.55, 0.9, '#5f8ba0', { ao: 0.2 }); gable(k, -0.42, 0.2, 0.9, 0.9, 0.64, 0.42, '#ffffff', 4, true); door(k, 0, -0.42, 0.2, 0.45, 0, 0.09, DARKWOOD, 0.24, 0.4, false); k.quad(1, -0.42, 0.2, 0.46, 0, 0.3, 0.22, 0.2, GLASS, { glow: k.nextGlow() });
    k.box(0.55, 0.09, 0.55, 0.24, 0.18, 0.24, WOOD).box(0.78, 0.09, 0.35, 0.2, 0.22, 0.2, '#7a8f98').box(0.6, 0.09, -0.6, 0.05, 0.5, 0.05, DARKWOOD).box(0.1, 0.09, -0.6, 0.05, 0.5, 0.05, DARKWOOD).box(0.35, 0.3, -0.6, 0.5, 0.22, 0.02, '#c7d3cf');
    lampPost(k, 0.6, -d / 2 - 2.1, 0.09);
  },
  greenhouse(k, w, d) {
    lawn(k, w, d); k.box(0, 0.03, 0, w - 0.4, 0.12, d - 0.5, STONE);
    for (const z of [-0.65, 0.65]) { k.box(0, 0.12, z, w - 0.5, 0.55, 1.05, '#a8d8d2', { shade: 1.05 }); gable(k, 0, z, w - 0.5, 1.05, 0.67, 0.4, '#bfe8e2', 4, false, {}, 0.02); for (let i = 0; i <= 8; i++) k.box((i / 8 - 0.5) * (w - 0.5), 0.12, z, 0.04, 0.6, 1.08, '#f3f6f4'); k.quad(0, 0, z, 0.53, 0, 0.16, w - 0.8, 0.26, '#76ae65', { glow: k.nextGlow() }); }
  },

  /* ---------------------------------------------------------------- making */
  lumber(k, w, d) {
    lawn(k, w, d, '#a99a68');
    k.box(-0.55, 0.03, -0.65, 1.5, 0.06, 1.2, PLANK); for (const x of [-1.2, 0.1]) for (const z of [-1.15, -0.15]) k.box(x, 0.03, z, 0.09, 0.85, 0.09, DARKWOOD); gable(k, -0.55, -0.65, 1.4, 1.1, 0.85, 0.42, '#7d6a50', 4, false, {}, 0.14);
    k.box(-0.55, 0.09, -0.65, 0.9, 0.2, 0.22, '#9a6f45').box(-0.4, 0.2, -0.65, 0.03, 0.34, 0.34, '#d5dadb');
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) k.box(0.95, 0.03 + r * 0.17, -0.95 + i * 0.19 + r * 0.095, 0.95, 0.16, 0.17, i % 2 ? '#93683f' : '#80583a').box(1.43, 0.05 + r * 0.17, -0.95 + i * 0.19 + r * 0.095, 0.02, 0.12, 0.12, '#dcb884');
    for (let i = 0; i < 4; i++) k.box(-0.7, 0.03 + i * 0.07, 0.8, 0.9, 0.06, 0.4, i % 2 ? '#d9b27a' : '#cda56c'); k.box(0.7, 0.03, 0.75, 0.2, 0.16, 0.2, '#93683f').box(0.7, 0.19, 0.75, 0.18, 0.02, 0.18, '#dcb884').box(0.74, 0.2, 0.75, 0.03, 0.26, 0.03, WOOD);
  },
  quarry(k, w, d) {
    k.box(0, -1.15, 0, w - 0.06, 1.17, d - 0.06, '#b5afa2', { ao: 0.3 });
    k.box(-0.9, 0.02, -1.1, 1.9, 0.8, 1.4, '#a8a295', { ao: 0.2 }).box(-1.1, 0.82, -1.3, 1.3, 0.55, 0.9, '#b8b2a5').box(0.55, 0.02, -1.3, 0.9, 0.45, 1.0, '#9c968a').box(-1.2, 0.02, 0.1, 0.9, 0.4, 0.8, '#aea89b');
    for (let i = 0; i < 9; i++) k.box((k.rnd() - 0.3) * 2.6, 0.02, 0.4 + k.rnd() * 1.2, 0.18 + k.rnd() * 0.18, 0.14 + k.rnd() * 0.14, 0.2, k.pick(['#c4beb1', '#a29c90', '#b3ada0']));
    k.box(1.15, 0.02, -0.1, 0.1, 1.5, 0.1, DARKWOOD).box(0.75, 1.45, -0.1, 1.1, 0.08, 0.09, WOOD).box(0.3, 0.75, -0.1, 0.02, 0.7, 0.02, '#54483c').box(0.3, 0.5, -0.1, 0.28, 0.26, 0.28, '#cbc5b8'); k.box(1.3, 0.02, 1.1, 0.55, 0.3, 0.34, WOOD);
  },
  workshop(k, w, d, _e, v) {
    plinth(k, w, d, '#a9a08f');
    const bw = w - 0.4, bd = d - 0.6, z = -0.15;
    k.box(0, 0.05, z, bw, 0.75, bd, '#ffffff', WALL); windows(k, 0, z, bw, bd, 0.05, 1, 0.75, { gap: 0.6, w: 0.24, h: 0.26, sides: [1, 2, 3], sill: WOOD });
    k.quad(0, 0, z, bd / 2 + 0.01, -0.28, 0.06, 0.6, 0.55, '#4a3424').quad(0, 0, z, bd / 2 + 0.012, 0.42, 0.25, 0.28, 0.26, GLASS, { glow: k.nextGlow() });
    gable(k, 0, z, bw, bd, 0.8, 0.62, '#ffffff', 5, v % 2 === 0, ROOF, 0.14, '#ffffff'); chimney(k, bw * 0.3, 1.0, z, 0.65);
    k.box(0.55, 0.05, 0.72, 0.3, 0.22, 0.24, PLANK).box(-0.62, 0.05, 0.76, 0.22, 0.26, 0.22, WOOD); k.out(0, 0, z, bd / 2, -0.28, 0.66, 0.7, 0.04, 0.28, '#ffffff', ROOF);
  },
  smithy(k, w, d) {
    plinth(k, w, d, '#8f897d');
    k.box(-0.35, 0.05, -0.15, 0.95, 0.8, 1.2, '#a49d90', { ao: 0.2 }); for (const z of [-0.65, 0.4]) k.box(0.75, 0.05, z, 0.1, 0.7, 0.1, DARKWOOD);
    gable(k, 0, -0.15, 1.6, 1.25, 0.8, 0.55, '#ffffff', 5, false, ROOF, 0.12); chimney(k, -0.4, 1.0, -0.2, 0.85, '#7f786c', true, 0.28);
    k.box(0.35, 0.05, -0.4, 0.4, 0.32, 0.36, '#7f786c').box(0.35, 0.37, -0.4, 0.26, 0.06, 0.22, '#ff7a2a', { glow: -1 }).box(0.45, 0.05, 0.2, 0.12, 0.18, 0.12, WOOD).box(0.45, 0.23, 0.2, 0.28, 0.09, 0.12, '#42484d'); door(k, 0, -0.35, -0.15, 0.6, 0, 0.05, DARKWOOD);
    windows(k, -0.35, -0.15, 0.95, 1.2, 0.05, 1, 0.8, { sides: [2, 3], gap: 0.6 }); k.box(-0.3, 0.05, 0.78, 0.4, 0.14, 0.2, '#5a6167');
  },
  windmill(k, w, d) {
    lawn(k, w, d, '#8faf64');
    for (let i = 0; i < 6; i++) { const s = 1.15 - i * 0.09; k.box(0, 0.03 + i * 0.34, 0, s, 0.34, s, '#ffffff', { ch: Ch.Wall, ao: i ? 0 : 0.2, shade: 1 - (i % 2) * 0.03 }); }
    door(k, 0, 0, 0, 0.575, 0, 0.03, '#6b3d2b'); for (const y of [0.85, 1.5]) for (const s of [0, 1, 3]) k.quad(s, 0, 0, 0.575 - y * 0.13, 0, y, 0.16, 0.2, GLASS, { glow: k.nextGlow() });
    hip(k, 0, 0, 0.72, 0.72, 2.07, 0.5, '#8a4f3c', 4, {}, 0.1, 0.2); k.box(0, 2.0, 0.5, 0.12, 0.12, 0.4, DARKWOOD); fence(k, w - 0.1, d - 0.1, WOOD);
  },
  factory(k, w, d, era, v) {
    plinth(k, w, d, '#a19d95');
    const bw = w - 1.1, bd = d - 0.8, x = -0.35, z = -0.15;
    k.box(x, 0.05, z, bw, 1.3, bd, '#ffffff', WALL); windows(k, x, z, bw, bd, 0.05, 2, 0.62, { gap: 0.5, w: 0.33, h: 0.4, frame: '#d8d2c4', lift: 0.14 });
    const n = Math.round(bw / 0.95); for (let i = 0; i < n; i++) { const px = x - bw / 2 + (i + 0.5) * (bw / n), q = bw / n; for (let j = 0; j < 4; j++) k.box(px - (q * j) / 8, 1.35 + j * 0.13, z, q * (1 - j / 4), 0.13, bd + 0.04, '#7d8287', { shade: 1 - (j % 2) * 0.08 }); k.quad(1, px + q / 2 - 0.01, z, 0.0, 0, 1.38, bd * 0.86, 0.14, '#9fc0cf', { glow: k.nextGlow() }); }
    const cx = w / 2 - 0.42; for (const [zz, h] of v % 2 ? [[-0.9, 2.9], [0.1, 2.5]] : [[-0.7, 3.2]]) { k.box(cx, 0.05, zz, 0.46, 0.7, 0.46, '#8d4b39').box(cx, 0.75, zz, 0.32, h - 0.75, 0.32, '#a5573f').box(cx, h - 0.35, zz, 0.36, 0.1, 0.36, '#e8dfcf').box(cx, h, zz, 0.4, 0.09, 0.4, '#6d3a2c'); k.smoke.push([cx, h + 0.15, zz], [cx, h + 0.12, zz]); }
    k.quad(0, x, z, bd / 2 + 0.014, -bw * 0.3, 0.06, 0.6, 0.6, '#4b565c').out(0, x, z, bd / 2, -bw * 0.3, 0.7, 0.8, 0.05, 0.3, '#5d666b'); door(k, 0, x, z, bd / 2, bw * 0.2, 0.05, '#3d5a4a');
    for (let i = 0; i < 4; i++) k.box(x + bw * 0.05 + i * 0.32, 0.05, d / 2 - 0.25, 0.26, 0.24, 0.26, k.pick([PLANK, '#a9713f', '#6c7f86'])); if (era >= 4) k.box(cx, 0.05, 1.0, 0.6, 0.8, 0.6, '#c9cdca').box(cx, 0.85, 1.0, 0.5, 0.08, 0.5, '#e0e3e0');
  },
  warehouse(k, w, d) {
    plinth(k, w, d, '#a7a59f');
    k.box(0, 0.05, -0.15, w - 0.3, 1.0, d - 0.65, '#ffffff', WALL); gable(k, 0, -0.15, w - 0.3, d - 0.65, 1.05, 0.42, '#8b9195', 5, false, {}, 0.08, '#ffffff');
    for (const u of [-1.15, 0, 1.15]) k.quad(0, 0, -0.15, (d - 0.65) / 2 + 0.012, u, 0.06, 0.72, 0.68, '#5b6f7b').out(0, 0, -0.15, (d - 0.65) / 2, u, 0.78, 0.86, 0.05, 0.22, '#d8d3c6');
    windows(k, 0, -0.15, w - 0.3, d - 0.65, 0.4, 1, 0.6, { sides: [1, 2, 3], gap: 0.7, w: 0.36, h: 0.18 }); for (let i = 0; i < 5; i++) k.box(-1.5 + i * 0.34, 0.05, d / 2 - 0.2, 0.26, 0.22 + (i % 2) * 0.2, 0.24, k.pick([PLANK, '#a9713f']));
  },

  /* ---------------------------------------------------------------- trade */
  market(k, w, d) {
    k.box(0, -1.15, 0, w, 1.19, d, '#c9bea6', { ao: 0.3 });
    const cs = ['#c94f45', '#3f7f8c', '#d99a33', '#54865c', '#8b5a9b'];
    for (let i = 0; i < Math.floor(w); i++) for (const z of [-0.9, 0.55]) {
      const x = i - w / 2 + 0.5, c = cs[(i * 2 + (z > 0 ? 1 : 0)) % cs.length];
      k.box(x, 0.04, z, 0.72, 0.24, 0.34, PLANK, { ao: 0.2 }); for (let q = 0; q < 6; q++) k.box(x - 0.28 + (q % 3) * 0.28, 0.28, z - 0.08 + (q > 2 ? 0.17 : 0), 0.2, 0.08, 0.13, k.pick(['#d8432f', '#f0a03a', '#83b058', '#e9d27a', '#b9643c', '#8a4f8f']));
      for (const a of [-0.38, 0.38]) k.box(x + a, 0.04, z - 0.2, 0.04, 0.82, 0.04, WOOD).box(x + a, 0.04, z + 0.28, 0.04, 0.68, 0.04, WOOD); awning(k, x, 0.8, z - 0.06, 0.86, c); awning(k, x, 0.72, z + 0.2, 0.86, c);
    }
    k.box(w / 2 - 0.25, 0.04, d / 2 - 0.25, 0.22, 0.26, 0.22, WOOD).box(-w / 2 + 0.25, 0.04, d / 2 - 0.25, 0.26, 0.2, 0.26, PLANK);
  },
  inn(k, w, d, _e, v) {
    G.townhouse(k, w, d, 2, v % 2 ? 1 : 3);
    const D = (d - 0.4) / 2 - 0.08; k.out(0, 0, 0, D + 0.05, w * 0.32, 0.72, 0.03, 0.03, 0.42, '#33302c').box(w * 0.32, 0.46, D + 0.34, 0.03, 0.26, 0.26, '#c8922f'); lampPost(k, -w * 0.4, d / 2 - 0.08, 0.05); k.box(w * 0.36, 0.05, d / 2 - 0.1, 0.18, 0.22, 0.18, WOOD);
  },
  shop(k, w, d, era, v) {
    plinth(k, w, d, '#b0aca2');
    const fl = era < 3 ? 2 : 2 + (v % 2), bw = w - 0.14, bd = d - 0.42, z = -0.1, fh = 0.56, y = 0.05 + fl * fh + 0.06, c = ['#c94f45', '#3f7f8c', '#d99a33', '#54865c', '#80568f'][v % 5];
    k.box(0, 0.05, z, bw, fl * fh + 0.06, bd, '#ffffff', WALL).box(0, 0.05, z + bd / 2 - 0.02, bw, 0.6, 0.1, c, { ao: 0.1 });
    k.quad(0, 0, z, bd / 2 + 0.04, -0.28, 0.16, 0.9, 0.32, GLASS2, { glow: k.nextGlow() }).quad(0, 0, z, bd / 2 + 0.04, 0.55, 0.06, 0.26, 0.44, '#2f3e49', { glow: k.nextGlow() }); awning(k, -0.02, 0.6, z + bd / 2 + 0.18, bw * 0.95, c); k.out(0, 0, z, bd / 2 + 0.03, 0, 0.66, bw * 0.8, 0.13, 0.03, '#f7f0dc');
    windows(k, 0, z, bw, bd, 0.08 + fh, fl - 1, fh, { gap: 0.5, w: 0.2, h: 0.3, sill: FRAME }); windows(k, 0, z, bw, bd, 0.05, 1, fh, { gap: 0.6, sides: [1, 2, 3] });
    if (v % 2) gable(k, 0, z, bw, bd, y, 0.6, '#ffffff', 5, false, ROOF, 0.07, '#ffffff'); else { flatRoof(k, 0, z, bw, bd, y, '#a7a59d'); k.box(0, y, z + bd / 2, bw * 0.6, 0.32, 0.08, '#ffffff', WALL); }
    k.box(0.75, 0.05, d / 2 - 0.12, 0.2, 0.2, 0.18, PLANK); bush(k, 0.75, d / 2 - 0.12, 0.7, 0.24);
  },
  cafe(k, w, d, era, v) {
    G.shop(k, w, d, era, (v % 2) * 3 + 1);
    for (const x of [-0.55, 0.12]) { k.box(x, 0.05, d / 2 - 0.14, 0.03, 0.18, 0.03, '#55585a').box(x, 0.22, d / 2 - 0.14, 0.24, 0.03, 0.24, '#f3efe6').box(x, 0.05, d / 2 - 0.14, 0.03, 0.55, 0.03, '#e9e4d8').box(x, 0.58, d / 2 - 0.14, 0.42, 0.05, 0.36, x < 0 ? '#e4b04a' : '#d9705c', { bottom: true }); }
  },
  office(k, w, d, era, v) {
    plinth(k, w, d, '#bfbeb9');
    const fl = 7 + (v % 4) * 2, fh = 0.5, s = [w - 0.5, d - 0.5], step = Math.floor(fl * 0.68);
    const glass = v % 2 ? '#5f8fa8' : '#4c7488', band = v % 2 ? '#eef0ee' : '#ffffff', ch: Opt = v % 2 ? {} : { ch: Ch.Wall };
    k.box(0, 0.05, 0, w - 0.36, 0.62, d - 0.36, '#d5d3cc', { ao: 0.1 }); windows(k, 0, 0, w - 0.36, d - 0.36, 0.05, 1, 0.62, { gap: 0.46, w: 0.36, h: 0.42, frame: null, glass: GLASS2, lift: 0.08 }); door(k, 0, 0, 0, d / 2 - 0.18, 0, 0.05, '#26333c', 0.5, 0.48);
    k.out(0, 0, 0, d / 2 - 0.18, 0, 0.58, 1.1, 0.06, 0.28, '#f1f1ee');
    for (let f = 1; f < fl; f++) { const t = f > step ? 0.55 : 0, W = s[0] - t, D = s[1] - t, y = 0.2 + f * fh; k.box(0, y, 0, W - 0.06, fh, D - 0.06, glass).box(0, y, 0, W, 0.16, D, band, { ...ch, bottom: true }); for (const q of [0, 1, 2, 3]) { const L = q & 1 ? D : W, E = (q & 1 ? W : D) / 2, n = Math.round(L / 0.36); for (let i = 0; i < n; i++) k.quad(q, 0, 0, E - 0.024, ((i + 0.5) / n - 0.5) * L, y + 0.18, L / n - 0.05, fh - 0.2, glass, { glow: k.nextGlow(), shade: 0.92 + k.rnd() * 0.16 }); } if (f === step) flatRoof(k, 0, 0, s[0], s[1], y + fh, '#a5a8a6', ch, band, 0); }
    const y = 0.2 + fl * fh; flatRoof(k, 0, 0, s[0] - 0.55, s[1] - 0.55, y, '#a5a8a6', ch, band, era >= 5 ? 1 : 2); if (v % 3 === 0) k.box(0.2, y + 0.3, 0, 0.05, 1.4, 0.05, '#c9cdce').box(0.2, y + 1.7, 0, 0.09, 0.09, 0.09, '#ff5b4a', { glow: -1 });
    for (const x of [-1, 1]) tree(k, x * (w / 2 - 0.2), d / 2 - 0.12, 0.6);
  },
  department(k, w, d) {
    plinth(k, w, d, '#b9b7b0');
    k.box(0, 0.05, 0, w - 0.3, 1.9, d - 0.4, '#ffffff', WALL).box(-w * 0.18, 1.95, -0.2, w * 0.45, 0.6, d * 0.55, '#ffffff', { ch: Ch.Wall, shade: 0.92 });
    k.box(0, 0.05, d / 2 - 0.2, w - 0.34, 0.6, 0.08, '#3a4853'); for (let i = 0; i < 6; i++) k.quad(0, 0, 0, d / 2 - 0.15, (i - 2.5) * 0.74, 0.12, 0.6, 0.42, GLASS2, { glow: k.nextGlow() }); awning(k, 0, 0.7, d / 2 - 0.05, w - 0.5, '#b8433a');
    for (let i = 0; i < 5; i++) k.box((i - 2) * 0.88, 0.75, d / 2 - 0.17, 0.13, 1.25, 0.09, '#e9e2d0').quad(0, 0, 0, d / 2 - 0.19, (i - 1.5) * 0.88, 0.9, 0.55, 0.85, GLASS, { glow: k.nextGlow() });
    windows(k, 0, 0, w - 0.3, d - 0.4, 0.7, 2, 0.56, { sides: [1, 2, 3], gap: 0.6, w: 0.34, h: 0.34 }); flatRoof(k, 0, 0, w - 0.3, d - 0.4, 1.95, '#a9a7a0', WALL, '#ffffff', 2);
    k.box(0.4, 1.95, d / 2 - 0.35, 2.0, 0.5, 0.1, '#24435e').box(0.4, 2.04, d / 2 - 0.29, 1.6, 0.3, 0.02, '#ffdf8a', { glow: -1 }); k.box(w * 0.28, 2.0, -0.5, 0.9, 0.35, 0.7, '#c9ccc9');
  },
  harbour(k, w, d) {
    k.box(0, -1.4, 0.3, w, 1.46, d - 0.6, '#aaa598', { ao: 0.3 }).box(-1.2, -0.05, -d / 2 - 1.2, 0.8, 0.11, 3, PLANK).box(1.2, -0.05, -d / 2 - 0.9, 0.8, 0.11, 2.4, PLANK);
    for (const [x, n] of [[-1.2, 5], [1.2, 4]]) for (let i = 0; i < n; i++) for (const s of [-0.36, 0.36]) k.box(x + s, -1.4, -d / 2 + 0.1 - i * 0.62, 0.1, 1.7, 0.1, DARKWOOD);
    k.box(-1.0, 0.06, 0.55, 1.5, 0.85, 1.0, '#ffffff', WALL); gable(k, -1.0, 0.55, 1.5, 1.0, 0.91, 0.5, '#ffffff', 4, false, ROOF, 0.1, '#ffffff'); windows(k, -1.0, 0.55, 1.5, 1.0, 0.06, 1, 0.8, { gap: 0.5 }); door(k, 0, -1, 0.55, 0.5, 0, 0.06, '#35576b');
    k.box(1.1, 0.06, -0.4, 0.3, 1.9, 0.3, '#c8553d').box(1.1, 1.8, -1.0, 0.14, 0.14, 1.9, '#c8553d').box(1.1, 1.96, -0.4, 0.4, 0.3, 0.4, '#e9e4d8').box(1.1, 0.9, -1.8, 0.02, 0.9, 0.02, '#444').box(1.1, 0.66, -1.8, 0.34, 0.26, 0.34, PLANK);
    for (let i = 0; i < 7; i++) k.box(0.3 + (i % 3) * 0.42, 0.06 + (i > 4 ? 0.3 : 0), 0.7 + ((i / 3) | 0) * 0.36, 0.36, 0.3, 0.3, k.pick(['#b3703f', '#4d7f8f', '#c9a24a', '#8a5f3c'])); lampPost(k, -1.5, -d / 2 - 2.5, 0.06); lampPost(k, 1.9, 1.2, 0.06);
  },

  /* ---------------------------------------------------------------- civic */
  temple(k, w, d, era, v) {
    lawn(k, w, d, '#86b266'); k.box(0, 0.0, d / 2 - 0.4, 0.5, 0.045, 0.8, '#cfc8ba');
    const bw = 1.35, bd = d - 1.5, z = -0.35;
    k.box(0, 0.03, z, bw, 1.05, bd, '#ffffff', WALL); gable(k, 0, z, bw, bd, 1.08, 0.95, '#ffffff', 7, true, ROOF, 0.1, '#ffffff');
    for (const s of [1, 3]) for (let i = 0; i < 3; i++) { const u = (i - 1) * 0.72; k.quad(s, 0, z, bw / 2 + 0.006, u, 0.25, 0.24, 0.62, '#d9cfb8').quad(s, 0, z, bw / 2 + 0.012, u, 0.29, 0.17, 0.54, k.pick(['#4e7fa8', '#a8564e', '#c79a3f', '#618b67']), { glow: k.nextGlow() }); k.out(s, 0, z, bw / 2, u + 0.36, 0.03, 0.12, 0.85, 0.14, '#d9cfb8'); }
    const tz = z + bd / 2 + 0.3, th = era >= 2 ? 2.35 + (v % 2) * 0.4 : 1.8;
    k.box(0, 0.03, tz, 0.72, th, 0.72, '#ffffff', { ...WALL, shade: 0.97 }).box(0, th * 0.62, tz, 0.78, 0.06, 0.78, '#d9cfb8').box(0, th, tz, 0.82, 0.07, 0.82, '#d9cfb8');
    for (const s of [0, 1, 2, 3]) k.quad(s, 0, tz, 0.37, 0, th - 0.52, 0.26, 0.38, '#2e2a28'); k.box(0, th - 0.42, tz, 0.16, 0.16, 0.16, '#d8a63f'); if (era >= 2) for (const s of [0, 1, 3]) k.quad(s, 0, tz, 0.366, 0, th * 0.44, 0.3, 0.3, '#f7f2e2', { glow: -1 }).quad(s, 0, tz, 0.372, 0, th * 0.44 + 0.14, 0.02, 0.11, '#222');
    hip(k, 0, tz, 0.74, 0.74, th + 0.07, 1.15, '#ffffff', 8, ROOF, 0.05, 0.06); k.box(0, th + 1.2, tz, 0.04, 0.26, 0.04, '#d8a63f').box(0, th + 1.36, tz, 0.16, 0.04, 0.04, '#d8a63f');
    door(k, 0, 0, tz, 0.36, 0, 0.03, '#5b3524', 0.32, 0.5); tree(k, -1.1, 1.3, 1.05); tree(k, 1.15, -1.4, 1.15); bush(k, 1.0, 1.4); bush(k, -1.1, -1.5, 1.1);
  },
  school(k, w, d, era) {
    lawn(k, w, d, era >= 4 ? '#c9bfa8' : '#90b166');
    k.box(0, 0.03, -0.55, w - 0.5, 1.15, 1.25, '#ffffff', WALL); windows(k, 0, -0.55, w - 0.5, 1.25, 0.03, 2, 0.56, { gap: 0.46, w: 0.27, h: 0.33, sill: FRAME }); if (era < 4) hip(k, 0, -0.55, w - 0.5, 1.25, 1.18, 0.55, '#ffffff', 5, ROOF, 0.12, 0.35); else flatRoof(k, 0, -0.55, w - 0.5, 1.25, 1.18, '#a7a9a5', WALL, '#ffffff', 1);
    k.box(0, 0.03, 0.15, 0.85, 1.4, 0.35, '#ffffff', { ...WALL, shade: 0.93 }); gable(k, 0, 0.15, 0.85, 0.35, 1.43, 0.35, '#ffffff', 4, true, ROOF, 0.08); k.quad(0, 0, 0.15, 0.18, 0, 1.0, 0.28, 0.28, '#f7f2e2', { glow: -1 }); door(k, 0, 0, 0.15, 0.175, 0, 0.03, '#a83e34', 0.4, 0.5);
    k.box(0, 1.78, 0.15, 0.22, 0.24, 0.22, FRAME).box(0, 2.02, 0.15, 0.3, 0.08, 0.3, '#ffffff', ROOF);
    fence(k, w - 0.1, d - 0.1, '#5a6a70', 0.9); k.box(-1.4, 0.03, 0.95, 0.04, 1.4, 0.04, '#e9e9e4').box(-1.22, 1.15, 0.95, 0.34, 0.2, 0.02, '#e2b33c'); bench(k, 1.2, 0.9); tree(k, 1.65, 1.1, 0.8); tree(k, -1.7, 0.6, 0.7);
  },
  library(k, w, d) { civicFront(k, w, d, 1.35, '#ffffff', '#6d8f85'); tree(k, -w / 2 + 0.25, d / 2 - 0.25, 0.7); tree(k, w / 2 - 0.25, d / 2 - 0.25, 0.7); },
  museum(k, w, d) { civicFront(k, w, d, 1.7, '#f1ead9', '#9b8f7c'); k.box(0, 1.8, -0.4, 1.5, 0.5, 1.5, '#f1ead9'); hip(k, 0, -0.4, 1.4, 1.4, 2.3, 0.7, '#6d9a8b', 6, {}, 0.05, 0.25); k.box(0, 2.95, -0.4, 0.08, 0.35, 0.08, '#d8a63f'); for (const x of [-1, 1]) { k.box(x * 1.9, 0.05, d / 2 - 0.3, 0.35, 0.3, 0.35, STONE).box(x * 1.9, 0.35, d / 2 - 0.3, 0.16, 0.34, 0.16, '#7d9c8c').box(x * 1.9, 0.69, d / 2 - 0.3, 0.12, 0.12, 0.12, '#7d9c8c'); } },
  townhall(k, w, d, era) {
    plinth(k, w, d, '#bdb6a6');
    k.box(0, 0.05, -0.2, w - 0.5, 1.35, d - 1.0, '#ffffff', WALL).box(0, 0.7, -0.2, w - 0.44, 0.06, d - 0.94, '#e4dcc8'); windows(k, 0, -0.2, w - 0.5, d - 1.0, 0.05, 2, 0.66, { gap: 0.5, w: 0.22, h: 0.36, sill: '#e4dcc8', frame: '#e4dcc8' });
    k.box(0, 1.4, -0.2, w - 0.4, 0.07, d - 0.9, '#e4dcc8'); hip(k, 0, -0.2, w - 0.5, d - 1.0, 1.47, 0.75, '#ffffff', 6, ROOF, 0.06, 0.35);
    const z = (d - 1.0) / 2 - 0.2, h = era >= 3 ? 3.3 : 2.7; k.box(0, 0.05, z, 0.85, h, 0.55, '#ffffff', { ...WALL, shade: 0.95 }).box(0, h - 0.75, z, 0.95, 0.06, 0.65, '#e4dcc8').box(0, h + 0.05, z, 0.98, 0.07, 0.68, '#e4dcc8');
    for (const s of [0, 1, 3]) k.quad(s, 0, z, s === 0 ? 0.29 : 0.44, 0, h - 0.58, 0.42, 0.42, '#f7f2e2', { glow: -1 }).quad(s, 0, z, s === 0 ? 0.296 : 0.446, 0, h - 0.38, 0.03, 0.18, '#222').quad(s, 0, z, s === 0 ? 0.296 : 0.446, 0.06, h - 0.39, 0.13, 0.03, '#222');
    hip(k, 0, z, 0.85, 0.55, h + 0.12, 0.85, '#ffffff', 7, ROOF, 0.06, 0.08); k.box(0, h + 0.95, z, 0.04, 0.4, 0.04, '#d8a63f').box(0.13, h + 1.2, z, 0.24, 0.14, 0.02, '#d9443a'); door(k, 0, 0, z, 0.275, 0, 0.05, '#4f3021', 0.36, 0.52); k.out(0, 0, z, 0.28, 0, 0.78, 0.8, 0.05, 0.22, '#e4dcc8').out(0, 0, z, 0.46, 0, 0.83, 0.8, 0.16, 0.03, '#3a3f44');
    lampPost(k, -1.2, d / 2 - 0.15, 0.05); lampPost(k, 1.2, d / 2 - 0.15, 0.05); flowers(k, -0.85, d / 2 - 0.18, 0.4, 0.2); flowers(k, 0.85, d / 2 - 0.18, 0.4, 0.2);
  },
  clinic(k, w, d) {
    plinth(k, w, d, '#c3c2bd');
    k.box(-0.2, 0.05, -0.3, w - 0.7, 2.1, d - 1.1, '#f6f4ef', { ao: 0.12 }).box(0.3, 0.05, 0.35, w - 1.3, 0.72, 0.9, '#e9eef0', { ao: 0.12 });
    windows(k, -0.2, -0.3, w - 0.7, d - 1.1, 0.05, 4, 0.52, { gap: 0.4, w: 0.27, h: 0.27, frame: null, glass: GLASS2 }); windows(k, 0.3, 0.35, w - 1.3, 0.9, 0.05, 1, 0.7, { gap: 0.5, w: 0.38, h: 0.36, frame: null, sides: [0, 1, 3], lift: 0.1 });
    flatRoof(k, -0.2, -0.3, w - 0.7, d - 1.1, 2.15, '#c5c8c6', {}, '#ffffff', 1); k.box(0.3, 0.77, 0.35, w - 1.2, 0.06, 1.0, '#ffffff'); k.flat(-0.6, 2.215, -0.3, 0.8, 0.8, '#d98b3a').flat(-0.6, 2.22, -0.3, 0.12, 0.5, '#fff').flat(-0.6, 2.221, -0.3, 0.5, 0.12, '#fff');
    k.box(0.5, 1.5, (d - 1.1) / 2 - 0.29, 0.5, 0.16, 0.05, '#cf3f3a', { glow: -1 }).box(0.5, 1.33, (d - 1.1) / 2 - 0.29, 0.16, 0.5, 0.05, '#cf3f3a', { glow: -1 }); door(k, 0, 0.3, 0.35, 0.45, 0, 0.05, '#4d6a75', 0.44, 0.44); tree(k, -w / 2 + 0.35, d / 2 - 0.4, 0.8); bush(k, w / 2 - 0.25, d / 2 - 0.25);
  },
  station(k, w, d) {
    plinth(k, w, d, '#a9a6a0');
    k.box(0, 0.05, -0.3, w - 0.4, 1.1, d - 1.1, '#ffffff', WALL); for (let i = 0; i < 6; i++) k.box(0, 1.15 + i * 0.11, -0.3, w - 0.3, 0.11, (d - 1.0) * Math.sqrt(1 - (i / 6) ** 2), '#6f8d86', { shade: 1 - (i % 2) * 0.09, bottom: !i });
    for (const u of [-1.15, 0, 1.15]) k.quad(0, 0, -0.3, (d - 1.1) / 2 + 0.01, u, 0.06, 0.8, 0.78, '#e9e2d0').quad(0, 0, -0.3, (d - 1.1) / 2 + 0.016, u, 0.06, 0.66, 0.7, '#39454d', { glow: k.nextGlow() }); for (const x of [-1.15, 0, 1.15]) for (const s of [-0.14, 0.14]) k.box(x + s, 0.052, d / 2 - 0.45, 0.04, 0.02, 0.9, '#6b7176');
    windows(k, 0, -0.3, w - 0.4, d - 1.1, 0.05, 1, 1.0, { sides: [1, 2, 3], gap: 0.6, w: 0.3, h: 0.5 }); k.box(1.55, 0.05, 0.55, 0.3, 2.3, 0.3, '#ffffff', WALL).box(1.55, 1.8, 0.55, 0.36, 0.36, 0.36, '#f7f2e2', { glow: -1 }); hip(k, 1.55, 0.55, 0.3, 0.3, 2.35, 0.4, '#6f8d86', 4, {}, 0.06);
  },
  lighthouse(k, w, d) {
    k.box(0, -1.3, 0, w - 0.1, 1.38, d - 0.1, '#a39d90', { ao: 0.3 });
    for (let i = 0; i < 8; i++) { const s = 0.95 - i * 0.055; k.box(0, 0.08 + i * 0.42, 0, s, 0.42, s, i % 2 ? '#d4463a' : '#f6f2e8', { ao: i ? 0 : 0.15 }); }
    k.box(0, 3.44, 0, 0.8, 0.07, 0.8, '#3a4147').box(0, 3.51, 0, 0.36, 0.42, 0.36, '#ffe9a8', { glow: -1 }); for (const x of [-0.2, 0.2]) for (const z of [-0.2, 0.2]) k.box(x, 3.51, z, 0.04, 0.42, 0.04, '#3a4147'); for (const [x, z, a, b] of [[0, 0.38, 0.8, 0.03], [0, -0.38, 0.8, 0.03], [0.38, 0, 0.03, 0.8], [-0.38, 0, 0.03, 0.8]]) k.box(x, 3.62, z, a, 0.03, b, '#3a4147'); hip(k, 0, 0, 0.44, 0.44, 3.93, 0.4, '#d4463a', 4, {}, 0.06, 0.1);
    door(k, 0, 0, 0, 0.475, 0, 0.08, '#35576b'); for (const y of [1.0, 1.9, 2.7]) k.quad(0, 0, 0, 0.47 - y * 0.06, 0, y, 0.14, 0.2, GLASS, { glow: k.nextGlow() }); k.box(0.62, 0.08, -0.45, 0.6, 0.5, 0.7, '#f6f2e8'); gable(k, 0.62, -0.45, 0.6, 0.7, 0.58, 0.3, '#d4463a', 3, true, {}, 0.06);
  },
  observatory(k, w, d) {
    lawn(k, w, d, '#8fa96b'); k.box(0, 0.03, -0.2, 2.0, 0.9, 1.5, '#f2efe7', { ao: 0.15 }); windows(k, 0, -0.2, 2.0, 1.5, 0.03, 1, 0.85, { gap: 0.55 }); flatRoof(k, 0, -0.2, 2.0, 1.5, 0.93, '#b5b7b3', {}, '#f2efe7', 0);
    k.box(-0.2, 0.93, -0.2, 1.15, 0.55, 1.15, '#f2efe7'); for (let i = 0; i < 6; i++) { const r = Math.sqrt(1 - (i / 6) ** 2); k.box(-0.2, 1.48 + i * 0.11, -0.2, 1.25 * r, 0.11, 1.25 * r, '#8fb3ad', { shade: 1 - (i % 2) * 0.07 }); } k.box(-0.2, 1.6, 0.25, 0.2, 0.45, 0.5, '#2f3a42').box(-0.2, 1.95, 0.45, 0.13, 0.13, 0.6, '#d9d3c4'); door(k, 0, 0, -0.2, 0.75, 0.6, 0.03, '#35576b'); tree(k, 1.2, 1.1, 0.8);
  },
  graveyard(k, w, d) {
    lawn(k, w, d, '#72995a'); for (let x = -w / 2 + 0.5; x < w / 2 - 0.3; x += 0.55) for (let z = -d / 2 + 0.55; z < d / 2 - 0.5; z += 0.72) if (k.rnd() < 0.85) { const h = 0.18 + k.rnd() * 0.12; k.box(x, 0.03, z, 0.2, h, 0.06, k.pick(['#c9c6be', '#aeaba3', '#bdb8ac'])).box(x, 0.03 + h, z, 0.12, 0.04, 0.06, '#bdb8ac'); if (k.rnd() < 0.5) k.box(x, 0.03, z + 0.14, 0.1, 0.05, 0.07, k.pick(['#e8607a', '#f4c84b', '#f2f0ea']), { ch: Ch.Bare }); }
    fence(k, w - 0.08, d - 0.08, '#4a5254', 0.7); tree(k, -w / 2 + 0.4, -d / 2 + 0.35, 1.2); tree(k, w / 2 - 0.4, d / 2 - 0.5, 1);
  },

  /* ---------------------------------------------------------------- leisure */
  plaza(k, w, d, era) {
    if (era === 0) {
      k.box(0, -1.15, 0, w, 1.18, d, '#b7a574', { ao: 0.3 }); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; k.box(Math.cos(a) * 0.42, 0.03, Math.sin(a) * 0.42, 0.17, 0.12, 0.17, '#8b867b'); }
      k.box(0, 0.03, 0, 0.5, 0.1, 0.12, DARKWOOD).box(0, 0.05, 0, 0.12, 0.1, 0.5, DARKWOOD).box(0, 0.12, 0, 0.24, 0.22, 0.24, '#ff8b32', { glow: -1 }).box(0.03, 0.3, 0.02, 0.12, 0.16, 0.12, '#ffd05a', { glow: -1 }); k.smoke.push([0, 0.5, 0]); for (const [x, z, t] of [[0, 0.95, 0], [0, -0.95, 0], [0.95, 0, 1], [-0.95, 0, 1]]) k.box(x, 0.03, z, t ? 0.17 : 0.8, 0.14, t ? 0.8 : 0.17, '#80583a'); k.box(1.5, 0.03, 1.5, 0.09, 1.3, 0.09, WOOD).box(1.66, 1.0, 1.5, 0.34, 0.28, 0.02, '#d9443a'); return;
    }
    const pave = era < 3 ? ['#cdbf9f', '#c2b392'] : ['#d6d1c4', '#c6c0b1'];
    k.box(0, -1.15, 0, w, 1.18, d, pave[0], { ao: 0.3 }); for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) if ((x + z) % 2) k.flat(-w / 2 + 0.25 + x * 0.5, 0.034, -d / 2 + 0.25 + z * 0.5, 0.5, 0.5, pave[1]);
    if (era === 1) { for (const [x, z, a, b] of [[0, 0.36, 0.86, 0.14], [0, -0.36, 0.86, 0.14], [0.36, 0, 0.14, 0.6], [-0.36, 0, 0.14, 0.6]]) k.box(x, 0.03, z, a, 0.32, b, STONE, { ao: 0.2 }); k.flat(0, 0.2, 0, 0.6, 0.6, '#3f86a6').box(-0.36, 0.35, 0, 0.07, 0.62, 0.07, DARKWOOD).box(0.36, 0.35, 0, 0.07, 0.62, 0.07, DARKWOOD).box(0, 0.8, 0, 0.8, 0.05, 0.05, WOOD).box(0.08, 0.48, 0, 0.13, 0.14, 0.13, WOOD); gable(k, 0, 0, 0.8, 0.6, 0.95, 0.32, '#8a4f3c', 4, false, {}, 0.1); }
    else {
      const s = era >= 3 ? 1.8 : 1.5; for (const [x, z, a, b] of [[0, s / 2, s + 0.14, 0.14], [0, -s / 2, s + 0.14, 0.14], [s / 2, 0, 0.14, s], [-s / 2, 0, 0.14, s]]) k.box(x, 0.03, z, a, 0.24, b, '#d9d3c5', { ao: 0.2 }); k.flat(0, 0.2, 0, s, s, '#4fa6c9').box(0, 0.1, 0, 0.34, 0.5, 0.34, '#d9d3c5').box(0, 0.6, 0, 0.76, 0.09, 0.76, '#d9d3c5').flat(0, 0.7, 0, 0.64, 0.64, '#7cc4df').box(0, 0.69, 0, 0.2, 0.36, 0.2, '#d9d3c5');
      if (era >= 3) k.box(0, 1.05, 0, 0.17, 0.42, 0.14, '#6f9484').box(0, 1.47, 0, 0.13, 0.13, 0.13, '#6f9484').box(0.14, 1.32, 0, 0.18, 0.06, 0.06, '#6f9484').box(0.24, 1.32, 0, 0.05, 0.3, 0.05, '#d8a63f'); else k.box(0, 1.05, 0, 0.28, 0.06, 0.28, '#7cc4df');
      for (const [x, z] of [[-0.5, 0], [0.5, 0], [0, 0.5], [0, -0.5]]) k.box(x * 0.86, 0.22, z * 0.86, 0.05, 0.42, 0.05, '#c9eaf4');
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) { k.box(x * 1.62, 0.03, z * 1.62, 0.44, 0.1, 0.44, '#b3aa95'); tree(k, x * 1.62, z * 1.62, 0.95, 0.1); lampPost(k, x * 1.8, z * 0.7); } bench(k, 0, 1.75); bench(k, 0, -1.75); bench(k, 1.75, 0, true); bench(k, -1.75, 0, true);
  },
  park(k, w, d, era, v) {
    lawn(k, w, d, '#7db060'); k.box(0, 0.0, 0, w, 0.04, 0.42, '#d8c9a3').box(0, 0.001, 0, 0.42, 0.04, d, '#d8c9a3');
    if (v % 2) { k.box(0, 0.02, 0, 1.4, 0.05, 1.2, '#cfc8ba').flat(0, 0.075, 0, 1.2, 1.0, '#54aacb').box(0.2, 0.075, 0.1, 0.14, 0.03, 0.12, '#63964b').box(-0.3, 0.075, -0.2, 0.12, 0.03, 0.14, '#63964b'); }
    else { k.box(0, 0.02, 0, 1.0, 0.12, 1.0, STONE); for (const x of [-0.42, 0.42]) for (const z of [-0.42, 0.42]) k.box(x, 0.14, z, 0.07, 0.62, 0.07, FRAME); hip(k, 0, 0, 0.95, 0.95, 0.76, 0.5, era >= 3 ? '#6d9a8b' : '#8a4f3c', 5, {}, 0.08, 0.1); }
    for (const x of [-1, 1]) for (const z of [-1, 1]) { const px = x * (w / 4 + 0.1), pz = z * (d / 4 + 0.1); tree(k, px + (k.rnd() - 0.5) * 0.4, pz + (k.rnd() - 0.5) * 0.4, 1.15 + k.rnd() * 0.3); tree(k, x * (w / 2 - 0.3), z * (d / 2 - 0.3), 0.9 + k.rnd() * 0.3); if (k.rnd() < 0.7) flowers(k, x * 0.55, z * (d / 2 - 0.35), 0.45, 0.35, 7); bush(k, x * (w / 2 - 0.25), z * 0.55); }
    bench(k, w * 0.3, 0.32); bench(k, -w * 0.3, -0.32); lampPost(k, 0.3, d / 2 - 0.25); lampPost(k, -0.3, -d / 2 + 0.25);
  },
  playground(k, w, d) {
    k.box(0, -1.15, 0, w - 0.04, 1.18, d - 0.04, '#e0c98f', { ao: 0.3 }); fence(k, w - 0.08, d - 0.08, '#d9705c', 0.6);
    k.box(-0.45, 0.03, -0.35, 0.34, 0.5, 0.34, '#3f7f8c').box(-0.45, 0.53, -0.35, 0.4, 0.04, 0.4, '#e4b04a').box(-0.45, 0.9, -0.35, 0.44, 0.08, 0.44, '#c94f45'); for (const x of [-0.6, -0.3]) k.box(x, 0.53, -0.35, 0.03, 0.4, 0.03, '#c94f45'); for (let i = 0; i < 5; i++) k.box(-0.45, 0.42 - i * 0.09, -0.06 + i * 0.13, 0.22, 0.05, 0.15, '#e4b04a');
    for (const x of [0.15, 0.8]) k.box(x, 0.03, -0.35, 0.04, 0.62, 0.04, '#54865c'); k.box(0.47, 0.63, -0.35, 0.7, 0.04, 0.04, '#54865c').box(0.34, 0.2, -0.35, 0.15, 0.03, 0.1, '#c94f45').box(0.62, 0.2, -0.3, 0.15, 0.03, 0.1, '#c94f45'); k.box(0.45, 0.03, 0.45, 0.5, 0.06, 0.4, '#f1e0b0');
  },
  pitch(k, w, d) {
    k.box(0, -1.15, 0, w, 1.18, d, '#73a95b', { ao: 0.3 }); for (let i = 0; i < 6; i += 2) k.flat(-w / 2 + 0.5 + i, 0.034, 0, 1, d - 0.02, '#7fb565');
    const L = '#eef3e6', a = w - 0.5, b = d - 0.5; for (const [x, z, p, q] of [[0, b / 2, a, 0.05], [0, -b / 2, a, 0.05], [a / 2, 0, 0.05, b], [-a / 2, 0, 0.05, b], [0, 0, 0.05, b], [a / 2 - 0.7, 0.8, 1.4 / 2, 0.05], [a / 2 - 0.7, -0.8, 0.7, 0.05], [-a / 2 + 0.7, 0.8, 0.7, 0.05], [-a / 2 + 0.7, -0.8, 0.7, 0.05], [a / 2 - 1.05, 0, 0.05, 1.6], [-a / 2 + 1.05, 0, 0.05, 1.6], [0, 0.5, 1, 0.05], [0, -0.5, 1, 0.05], [0.5, 0, 0.05, 1], [-0.5, 0, 0.05, 1]]) k.flat(x, 0.04, z, p, q, L);
    for (const x of [-1, 1]) k.box((x * a) / 2, 0.03, 0.4, 0.05, 0.42, 0.05, '#fff').box((x * a) / 2, 0.03, -0.4, 0.05, 0.42, 0.05, '#fff').box((x * a) / 2, 0.43, 0, 0.05, 0.05, 0.85, '#fff').box((x * a) / 2 + x * 0.1, 0.03, 0, 0.02, 0.36, 0.76, '#dfe6e2');
  },

  /* ---------------------------------------------------------------- power */
  powerplant(k, w, d) {
    plinth(k, w, d, '#a5a49f'); k.box(-0.8, 0.05, -0.2, 2.4, 1.5, 2.2, '#ffffff', WALL).box(-0.8, 1.55, -0.2, 1.5, 0.6, 1.8, '#ffffff', { ...WALL, shade: 0.93 }); windows(k, -0.8, -0.2, 2.4, 2.2, 0.05, 2, 0.72, { gap: 0.5, w: 0.26, h: 0.5, frame: '#e4dcc8' }); flatRoof(k, -0.8, -0.2, 1.5, 1.8, 2.15, '#9a9c99');
    for (const [x, z] of [[1.2, -0.9], [1.2, 0.5]]) { k.box(x, 0.05, z, 0.6, 1.2, 0.6, '#d5cfc3', { ao: 0.15 }).box(x, 1.25, z, 0.46, 2.0, 0.46, '#ddd7cb').box(x, 3.0, z, 0.5, 0.16, 0.5, '#cf4f40').box(x, 2.6, z, 0.48, 0.14, 0.48, '#cf4f40'); k.smoke.push([x, 3.3, z], [x, 3.25, z]); }
    for (let i = 0; i < 3; i++) k.box(-1.6 + i * 0.55, 0.05, 1.45, 0.36, 0.42, 0.36, '#7f8a90').box(-1.6 + i * 0.55, 0.47, 1.45, 0.1, 0.2, 0.1, '#c9804a'); door(k, 0, -0.8, -0.2, 1.1, 0.6, 0.05, '#4b565c', 0.4, 0.5);
  },
  turbine(k, w, d) { lawn(k, w, d, '#8eb568'); k.box(0, 0.03, 0, 0.6, 0.1, 0.6, '#cfcdc6'); for (let i = 0; i < 6; i++) k.box(0, 0.1 + i * 0.75, 0, 0.26 - i * 0.024, 0.75, 0.26 - i * 0.024, '#f4f5f3', { ao: i ? 0 : 0.1 }); k.box(0, 4.55, 0.05, 0.24, 0.24, 0.6, '#f4f5f3').box(0, 4.79, -0.15, 0.05, 0.05, 0.05, '#ff5b4a', { glow: -1 }); bush(k, 0.7, 0.6); },
  solar(k, w, d) { lawn(k, w, d, '#8eb568'); for (let z = -d / 2 + 0.55; z < d / 2 - 0.2; z += 0.85) for (let x = -w / 2 + 0.6; x < w / 2 - 0.2; x += 0.95) { for (let i = 0; i < 4; i++) k.box(x, 0.12 + i * 0.075, z + 0.2 - i * 0.13, 0.82, 0.05, 0.14, i % 2 ? '#25446b' : '#2d5180'); k.box(x, 0.03, z, 0.06, 0.22, 0.06, '#9aa0a2'); } fence(k, w - 0.08, d - 0.08, '#8f979b', 0.7); },
};

function civicFront(k: Kit, w: number, d: number, h: number, c: string, roof: string) {
  plinth(k, w, d, '#cdc8bb'); const o: Opt = c === '#ffffff' ? WALL : { ao: 0.12 }, D = d - 0.9, z = -0.3;
  k.box(0, 0.05, z, w - 0.3, h, D, c, o); windows(k, 0, z, w - 0.3, D, 0.05, 2, h / 2, { sides: [1, 2, 3], gap: 0.5, w: 0.22, h: h * 0.3, sill: '#e9e3d4' });
  for (let i = 0; i < 3; i++) k.box(0, 0.05, z + D / 2 + 0.25 - i * 0.08 + 0.14, w * 0.66, 0.06 + i * 0.05, 0.2 + (3 - i) * 0.04, '#dfdacd'); k.box(0, 0.05, z + D / 2 + 0.12, w * 0.62, 0.18, 0.4, '#dfdacd');
  const n = Math.max(4, Math.round(w * 1.4)); for (let i = 0; i < n; i++) k.box(((i / (n - 1)) - 0.5) * w * 0.56, 0.23, z + D / 2 + 0.22, 0.11, h - 0.35, 0.11, '#f3efe4'); k.box(0, h - 0.12, z + D / 2 + 0.12, w * 0.66, 0.16, 0.42, '#f3efe4'); gable(k, 0, z + D / 2 + 0.12, w * 0.62, 0.38, h + 0.04, 0.42, '#f3efe4', 5, true, {}, 0.03);
  k.quad(0, 0, z, D / 2 + 0.01, 0, 0.24, 0.42, 0.62, '#4f3021'); for (const u of [-0.55, 0.55]) k.quad(0, 0, z, D / 2 + 0.01, u, 0.4, 0.22, 0.44, GLASS, { glow: k.nextGlow() }); k.box(0, 0.05 + h, z, w - 0.24, 0.08, D + 0.06, '#f3efe4'); hip(k, 0, z, w - 0.4, D - 0.1, h + 0.13, 0.4, roof, 4, {}, 0, 0.55);
}

const VARIANTS: Record<string, number> = { tent: 3, hut: 2, cottage: 4, farmhouse: 2, townhouse: 6, stonehouse: 2, terrace: 4, tenement: 6, villa: 4, walkup: 12, slab: 6, tower: 6, gardentower: 3, field: 8, orchard: 2, pasture: 2, barn: 2, workshop: 2, inn: 2, shop: 10, cafe: 2, office: 6, temple: 2, park: 2, factory: 2 };
/** Kinds whose look depends on the age of the settlement, not just their own. */
const BY_ERA = new Set(['plaza', 'temple', 'townhall', 'school', 'shop', 'cafe', 'park', 'villa', 'factory', 'office']);

export const variantOf = (kind: string, seed: number) => seed % (VARIANTS[kind] ?? 1);
export function modelKey(kind: string, w: number, d: number, era: number, seed: number) { return `${kind}|${w}|${d}|${BY_ERA.has(kind) ? era : 0}|${variantOf(kind, seed)}`; }

export function makeModel(key: string): Model {
  const [kind, w, d, era, v] = key.split('|');
  let i = 0; const s = kind.length * 131 + kind.charCodeAt(0) * 7 + Number(v) * 977 + Number(w) * 31;
  const k = new Kit(() => hash01(s, i++, 5));
  (G[kind] ?? G.hut)(k, Number(w), Number(d), Number(era), Number(v));
  return { geo: k.build(), height: k.height, smoke: k.smoke };
}

/** Wall and roof colours by kind. Picked per building, so a street reads as many hands over many years. */
const EARTH = ['#efe3cb', '#e7d3b0', '#f2ead9', '#dcc6a2', '#e9d9bd'], PASTEL = ['#f0e0c0', '#e9c9a4', '#d9e0d2', '#e8b9a0', '#c9d8dd', '#f1ead8', '#e6cf8f'], BRICK = ['#b8654c', '#a9573f', '#c67a5a', '#9d5a48', '#c98f6a', '#b5806a'], CITY = ['#efe6d4', '#d98b66', '#c9b28f', '#e3b66f', '#c4cbd0', '#cf7a5c', '#f1efe9', '#b9a48c', '#dfc7a4', '#a9b7b0', '#e0a27e'], TALL = ['#d07b5c', '#f2f0ea', '#c9b59a', '#dc9170', '#dfe3e3', '#c4a183'];
const TILE = ['#b4593f', '#a34e3a', '#c06a48', '#94503f'], SLATE = ['#6f7a84', '#7d858c', '#8a5a4a', '#5f6b74'], MIX = ['#b4593f', '#8f9a8d', '#a9604a', '#7d858c', '#9b6b52'];
const WALLS: Record<string, string[]> = { terrace: BRICK, tenement: ['#c9a489', '#d9c6a6', '#b8755d', '#c4b8a8', '#d8b48a', '#b9b2a6'], walkup: CITY, slab: ['#d9a36a', '#e3c08a', '#cfcac0', '#c9b08c', '#dcd0b8', '#c98f6a'], tower: TALL, office: ['#cdbba4', '#e9e4d8', '#b8c4cb', '#c9a78c'], factory: BRICK, powerplant: ['#b8755d'], warehouse: ['#c9a78c', '#b9b2a6', '#a9b7b0'], townhouse: PASTEL, stonehouse: ['#d5cdbd', '#c9c0ae', '#ddd3bd'], cottage: EARTH, farmhouse: ['#f4efe4', '#ecd9b4', '#e6e9e2'], shop: PASTEL, cafe: PASTEL, villa: ['#f6f1e6', '#f0d9b8', '#e9e6dd', '#f1c9ae'], gardentower: ['#f4f1e8', '#e6dcc6', '#d9c7a8'], temple: ['#f3ecdc', '#ddd3bf', '#e9dfca'], school: ['#c67a5a', '#e9d3a6', '#d9c6a6'], library: ['#ecdfc4', '#d9c8a8'], townhall: ['#ead9b6', '#e3c9a0', '#dcd3c0'], department: ['#e6d9bf', '#d9b48a'], station: ['#c67a5a', '#d9b48a'], windmill: ['#f6f1e6', '#e9dcc2'] };
const ROOFS: Record<string, string[]> = { cottage: TILE, townhouse: [...TILE, '#7a4a3c', '#6f5a4c'], stonehouse: SLATE, terrace: SLATE, tenement: MIX, walkup: MIX, slab: ['#9b6b52', '#8f9a8d', '#a9604a', '#8b8f92'], shop: TILE, villa: TILE, temple: ['#7d858c', '#a34e3a', '#6d8f85'], school: TILE, townhall: ['#6d8f85', '#7a5548', '#5f7f86'], fishery: ['#a34e3a', '#5f6b74', '#6d8f85'] };
export const wallColor = (kind: string, seed: number) => { const p = WALLS[kind] ?? EARTH; return p[(seed >> 3) % p.length]; };
export const roofColor = (kind: string, seed: number) => { const p = ROOFS[kind] ?? TILE; return p[(seed >> 6) % p.length]; };
