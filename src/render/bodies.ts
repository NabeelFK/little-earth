import { BufferAttribute, BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial } from 'three';
import type { Look } from '../sim/types';
import { bodyMaterial } from './materials';

/** People, animals and vehicles: one merged geometry per species, limbs moved in the vertex shader. */

export const SKIN = ['#f6d5b8', '#ecbf98', '#d9a274', '#b87c50', '#8c5a38', '#5f3c28'];
export const HAIR = ['#2b211c', '#5a3a24', '#8a5a30', '#c4924a', '#e6c878', '#a8482c', '#b9b5b0', '#4a5f8a'];
export const TOPS = ['#d9553f', '#e79a3c', '#f0cf5c', '#5fa257', '#3f8f94', '#3f6fb0', '#7a5bab', '#d97a9e', '#f1ece0', '#4b5560'];
export const BOTTOMS = ['#3c4a63', '#6b5139', '#54585e', '#8c7a5c', '#5a3f55', '#3f5f50'];
export const HAIR_NAMES = ['Short', 'Bob', 'Bun', 'Long', 'Curly', 'Shaved'], HAT_NAMES = ['None', 'Straw hat', 'Cap', 'Beanie', 'Top hat', 'Flower crown'], EXTRA_NAMES = ['None', 'Scarf', 'Backpack', 'Apron'];

const enum C { A = -1, B = -2, Cc = -3, D = -4 }
class Body {
  p: number[] = []; n: number[] = []; t: number[] = []; q: number[] = [];
  /** colour: hex, or an instance colour slot with a shade. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: string | [C, number], part = 0, slot = 0, variant = 0, pivot = 0) {
    let tone: [number, number, number];
    if (typeof c === 'string') { const k = new Color(c); tone = [k.r, k.g, k.b]; } else tone = [c[0], c[1], 0];
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    const f = (a: number[], n: number[]) => { for (const i of [0, 1, 2, 0, 2, 3]) { this.p.push(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]); this.n.push(...n); this.t.push(...tone); this.q.push(part, slot, variant, pivot); } };
    f([x0, y, z1, x1, y, z1, x1, y1, z1, x0, y1, z1], [0, 0, 1]); f([x1, y, z1, x1, y, z0, x1, y1, z0, x1, y1, z1], [1, 0, 0]); f([x1, y, z0, x0, y, z0, x0, y1, z0, x1, y1, z0], [0, 0, -1]); f([x0, y, z0, x0, y, z1, x0, y1, z1, x0, y1, z0], [-1, 0, 0]); f([x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], [0, 1, 0]);
    return this;
  }
  geo() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('tone', new BufferAttribute(new Float32Array(this.t), 3)); g.setAttribute('part', new BufferAttribute(new Float32Array(this.q), 4));
    return g;
  }
}
/** Slots: A skin, B hair, C top, D bottom. */
export function personGeometry(detail: boolean) {
  const b = new Body(), S: [C, number] = [C.A, 1], H: [C, number] = [C.B, 1], T: [C, number] = [C.Cc, 1], D: [C, number] = [C.D, 1];
  b.box(-0.036, 0, 0, 0.056, 0.13, 0.062, D, 1, 0, 0, 0.13).box(0.036, 0, 0, 0.056, 0.13, 0.062, D, 2, 0, 0, 0.13);
  b.box(0, 0.125, 0, 0.14, 0.135, 0.088, T);
  b.box(-0.09, 0.135, 0, 0.042, 0.12, 0.052, [C.Cc, 0.88], 3, 0, 0, 0.245).box(0.09, 0.135, 0, 0.042, 0.12, 0.052, [C.Cc, 0.88], 4, 0, 0, 0.245);
  b.box(0, 0.262, 0, 0.122, 0.112, 0.112, S, 5, 0, 0, 0.26);
  if (!detail) { b.box(0, 0.345, -0.012, 0.134, 0.045, 0.126, H, 5, 0, 0, 0.26); return b.geo(); }
  b.box(-0.036, 0, 0.012, 0.06, 0.03, 0.082, '#3b2f28', 1, 0, 0, 0.13).box(0.036, 0, 0.012, 0.06, 0.03, 0.082, '#3b2f28', 2, 0, 0, 0.13);
  b.box(-0.09, 0.108, 0, 0.04, 0.032, 0.046, S, 3, 0, 0, 0.245).box(0.09, 0.108, 0, 0.04, 0.032, 0.046, S, 4, 0, 0, 0.245);
  b.box(-0.028, 0.306, 0.0565, 0.017, 0.022, 0.003, '#2a2320', 5, 0, 0, 0.26).box(0.028, 0.306, 0.0565, 0.017, 0.022, 0.003, '#2a2320', 5, 0, 0, 0.26).box(0, 0.282, 0.0565, 0.03, 0.007, 0.003, '#a85a4a', 5, 0, 0, 0.26);
  const h = (v: number, ...a: number[][]) => a.forEach(([x, y, z, w, hh, d]) => b.box(x, y, z, w, hh, d, H, 5, 1, v, 0.26));
  h(0, [0, 0.352, -0.008, 0.134, 0.04, 0.13], [0, 0.29, -0.052, 0.13, 0.07, 0.03]);
  h(1, [0, 0.352, -0.006, 0.138, 0.042, 0.134], [0, 0.262, -0.05, 0.138, 0.1, 0.034], [-0.064, 0.27, -0.008, 0.018, 0.09, 0.09], [0.064, 0.27, -0.008, 0.018, 0.09, 0.09]);
  h(2, [0, 0.352, -0.008, 0.132, 0.036, 0.128], [0, 0.3, -0.052, 0.128, 0.06, 0.026], [0, 0.372, -0.04, 0.066, 0.056, 0.066]);
  h(3, [0, 0.352, -0.006, 0.138, 0.042, 0.134], [0, 0.18, -0.058, 0.13, 0.18, 0.032], [-0.066, 0.22, -0.012, 0.018, 0.14, 0.07], [0.066, 0.22, -0.012, 0.018, 0.14, 0.07]);
  h(4, [0, 0.345, -0.01, 0.166, 0.066, 0.158], [0, 0.28, -0.058, 0.154, 0.08, 0.05], [0, 0.405, -0.01, 0.11, 0.024, 0.11]);
  h(5, [0, 0.37, -0.004, 0.126, 0.012, 0.118]);
  const t = (v: number, c: string | [C, number], ...a: number[][]) => a.forEach(([x, y, z, w, hh, d]) => b.box(x, y, z, w, hh, d, c, 5, 2, v, 0.26));
  t(1, '#e3c477', [0, 0.378, 0, 0.23, 0.014, 0.23], [0, 0.39, 0, 0.128, 0.05, 0.128]); t(1, '#c2573f', [0, 0.391, 0, 0.133, 0.016, 0.133]);
  t(2, [C.Cc, 0.8], [0, 0.365, -0.004, 0.142, 0.044, 0.138], [0, 0.366, 0.09, 0.12, 0.014, 0.06]);
  t(3, [C.Cc, 0.75], [0, 0.352, -0.002, 0.144, 0.05, 0.138], [0, 0.4, -0.002, 0.1, 0.03, 0.1]); t(3, '#f3efe6', [0, 0.428, -0.002, 0.04, 0.034, 0.04], [0, 0.35, -0.002, 0.15, 0.018, 0.144]);
  t(4, '#2c2f36', [0, 0.38, 0, 0.2, 0.014, 0.2], [0, 0.39, 0, 0.122, 0.13, 0.122]); t(4, '#b5483c', [0, 0.394, 0, 0.127, 0.02, 0.127]);
  t(5, '#5c9a46', [0, 0.378, 0, 0.158, 0.02, 0.152]); t(5, '#f08aa4', [-0.05, 0.388, 0.06, 0.036, 0.03, 0.036], [0.06, 0.388, -0.04, 0.036, 0.03, 0.036]); t(5, '#f7d35e', [0.02, 0.388, 0.066, 0.034, 0.03, 0.034], [-0.062, 0.388, -0.03, 0.034, 0.03, 0.034]);
  const x = (v: number, c: string, ...a: number[][]) => a.forEach(([px, y, z, w, hh, d]) => b.box(px, y, z, w, hh, d, c, 0, 3, v));
  x(1, '#d8443a', [0, 0.238, 0, 0.15, 0.034, 0.108], [0.034, 0.15, 0.05, 0.034, 0.1, 0.016]); x(2, '#b0713f', [0, 0.14, -0.075, 0.112, 0.112, 0.062], [0, 0.25, -0.07, 0.1, 0.022, 0.05]); x(3, '#f0e9da', [0, 0.1, 0.048, 0.108, 0.13, 0.01], [0, 0.18, 0, 0.146, 0.016, 0.096]);
  return b.geo();
}
function quadruped(body: string, head: string, leg: string, s: { l: number; h: number; w: number; leg: number; neck?: number }, extra?: (b: Body) => void) {
  const b = new Body(), y = s.leg;
  b.box(0, y, 0, s.w, s.h, s.l, body);
  for (const [i, x, z] of [[1, -1, 1], [2, 1, 1], [2, -1, -1], [1, 1, -1]]) b.box(x * (s.w / 2 - 0.02), 0, z * (s.l / 2 - 0.035), 0.036, y + 0.01, 0.036, leg, i, 0, 0, y);
  const n = s.neck ?? 0; if (n) b.box(0, y + s.h * 0.6, s.l / 2 - 0.02, 0.055, n, 0.055, body, 5, 0, 0, y + s.h * 0.6);
  b.box(0, y + s.h * 0.5 + n, s.l / 2 + 0.05, 0.085, 0.085, 0.12, head, 5, 0, 0, y + s.h * 0.5);
  extra?.(b); return b.geo();
}
export const ANIMALS = {
  sheep: () => quadruped('#f3efe4', '#3f3a38', '#3f3a38', { l: 0.27, h: 0.17, w: 0.19, leg: 0.09 }, (b) => { b.box(0, 0.245, -0.01, 0.15, 0.035, 0.22, '#ffffff'); }),
  cow: () => quadruped('#f1ebe0', '#7a4a32', '#e9e2d6', { l: 0.42, h: 0.21, w: 0.2, leg: 0.14 }, (b) => { b.box(0.05, 0.19, 0.06, 0.112, 0.165, 0.14, '#7a4a32').box(-0.05, 0.2, -0.1, 0.112, 0.155, 0.12, '#7a4a32'); }),
  deer: () => quadruped('#b07a48', '#b98654', '#8a5d38', { l: 0.34, h: 0.15, w: 0.13, leg: 0.19, neck: 0.12 }, (b) => { for (const x of [-0.04, 0.04]) b.box(x, 0.47, 0.18, 0.016, 0.12, 0.016, '#7a5a3c', 5, 0, 0, 0.27).box(x * 1.9, 0.53, 0.18, 0.06, 0.016, 0.016, '#7a5a3c', 5, 0, 0, 0.27); b.box(0, 0.28, -0.18, 0.05, 0.06, 0.03, '#fff'); }),
  dog: () => quadruped('#c08a50', '#a8733f', '#8a5d38', { l: 0.2, h: 0.09, w: 0.09, leg: 0.08 }, (b) => { b.box(0, 0.15, -0.13, 0.025, 0.09, 0.025, '#a8733f'); }),
  bird: () => new Body().box(0, 0, 0, 0.06, 0.05, 0.17, '#f7f8f8').box(0, 0.01, 0.1, 0.04, 0.04, 0.05, '#f7f8f8').box(0, 0.015, 0.14, 0.02, 0.015, 0.04, '#f0a03a').box(-0.11, 0.03, 0, 0.18, 0.014, 0.09, '#dfe5e8', 6).box(0.11, 0.03, 0, 0.18, 0.014, 0.09, '#dfe5e8', 7).geo(),
  duck: () => new Body().box(0, 0.0, 0, 0.1, 0.07, 0.17, '#e9e2d0').box(0, 0.05, 0.075, 0.06, 0.09, 0.06, '#3f7a55').box(0, 0.075, 0.12, 0.035, 0.02, 0.04, '#eaa03a').box(0, 0.03, -0.09, 0.06, 0.05, 0.04, '#8a6f52').geo(),
};
const wheel = (b: Body, x: number, z: number, r = 0.09, c = '#2c2b2b') => b.box(x, 0, z, 0.04, r * 2, r * 1.6, c).box(x, r * 0.2, z, 0.038, r * 1.6, r * 2, c).box(x * 1.04, r * 0.65, z, 0.04, r * 0.7, r * 0.7, '#cfcac0');
/** Vehicle colours: slot C is paint. */
export const VEHICLES = {
  cart: () => { const b = new Body(); b.box(0, 0.12, -0.12, 0.26, 0.05, 0.42, '#9a6f45').box(-0.12, 0.17, -0.12, 0.02, 0.09, 0.42, '#7d5836').box(0.12, 0.17, -0.12, 0.02, 0.09, 0.42, '#7d5836').box(-0.03, 0.17, -0.18, 0.14, 0.12, 0.18, [C.Cc, 1]).box(0.05, 0.17, 0.01, 0.1, 0.09, 0.1, '#d8b64f'); wheel(b, -0.16, -0.14, 0.1, '#5b3d29'); wheel(b, 0.16, -0.14, 0.1, '#5b3d29'); b.box(0, 0.16, 0.2, 0.03, 0.03, 0.28, '#7d5836').box(0, 0.13, 0.36, 0.14, 0.14, 0.3, '#8a5d3c').box(0, 0.24, 0.53, 0.08, 0.1, 0.1, '#8a5d3c').box(0, 0.21, 0.59, 0.07, 0.07, 0.08, '#6b4630'); for (const x of [-0.045, 0.045]) for (const z of [0.25, 0.47]) b.box(x, 0, z, 0.036, 0.14, 0.036, '#5b3d29', x * z > 0 ? 1 : 2, 0, 0, 0.14); return b.geo(); },
  truck: () => { const b = new Body(); b.box(0, 0.09, 0, 0.27, 0.06, 0.72, '#33363a').box(0, 0.15, 0.22, 0.26, 0.2, 0.22, [C.Cc, 1]).box(0, 0.15, 0.36, 0.22, 0.11, 0.1, [C.Cc, 0.9]).box(0, 0.24, 0.334, 0.22, 0.08, 0.005, '#bcd6e2').box(0, 0.15, -0.14, 0.28, 0.24, 0.44, '#d9cdb4'); for (const z of [0.26, -0.22]) for (const x of [-0.13, 0.13]) wheel(b, x, z, 0.065); return b.geo(); },
  car: () => { const b = new Body(); b.box(0, 0.06, 0, 0.25, 0.1, 0.52, [C.Cc, 1]).box(0, 0.16, -0.02, 0.22, 0.085, 0.28, '#24323d').box(0, 0.235, -0.02, 0.21, 0.02, 0.26, [C.Cc, 1.05]); for (const z of [0.16, -0.16]) for (const x of [-0.115, 0.115]) wheel(b, x, z, 0.055); for (const x of [-0.08, 0.08]) b.box(x, 0.1, 0.26, 0.05, 0.03, 0.006, '#fff6d0').box(x, 0.1, -0.26, 0.05, 0.03, 0.006, '#d8362f'); return b.geo(); },
  bus: () => { const b = new Body(); b.box(0, 0.06, 0, 0.3, 0.14, 1.0, [C.Cc, 1]).box(0, 0.2, 0, 0.29, 0.13, 0.98, '#26343f').box(0, 0.33, 0, 0.3, 0.05, 1.0, [C.Cc, 1.05]); for (let i = 0; i < 6; i++) b.box(0, 0.2, -0.42 + i * 0.168, 0.296, 0.13, 0.03, [C.Cc, 1]); for (const z of [0.3, -0.3]) for (const x of [-0.14, 0.14]) wheel(b, x, z, 0.065); for (const x of [-0.1, 0.1]) b.box(x, 0.1, 0.5, 0.05, 0.035, 0.006, '#fff6d0'); return b.geo(); },
  boat: () => { const b = new Body(); b.box(0, -0.05, 0, 0.34, 0.14, 0.78, [C.Cc, 1]).box(0, -0.02, 0.44, 0.22, 0.12, 0.12, [C.Cc, 1]).box(0, 0.075, 0, 0.27, 0.02, 0.66, '#a87c4c').box(0, 0.1, -0.14, 0.27, 0.03, 0.09, '#7d5836').box(0, 0.1, 0.16, 0.27, 0.03, 0.09, '#7d5836').box(0, 0.12, -0.14, 0.11, 0.13, 0.08, '#d9553f').box(0, 0.25, -0.14, 0.09, 0.09, 0.09, '#d9a274').box(0, 0.33, -0.14, 0.16, 0.015, 0.16, '#e3c477'); return b.geo(); },
  sail: () => { const b = new Body(); b.box(0, -0.06, 0, 0.42, 0.18, 1.1, [C.Cc, 1]).box(0, -0.02, 0.62, 0.26, 0.15, 0.16, [C.Cc, 1]).box(0, 0.12, 0, 0.35, 0.02, 1.0, '#c39a63').box(0, 0.13, -0.32, 0.24, 0.15, 0.26, '#f1ead8').box(0, 0.13, 0.12, 0.04, 1.35, 0.04, '#7d5836').box(0, 0.32, -0.16, 0.03, 0.03, 0.56, '#7d5836'); for (let i = 0; i < 6; i++) b.box(0.012, 0.36 + i * 0.16, -0.16 + i * 0.043, 0.025, 0.16, 0.52 - i * 0.085, i % 3 === 1 ? '#e8c0a0' : '#f7f2e6'); for (let i = 0; i < 4; i++) b.box(-0.012, 0.36 + i * 0.18, 0.28 - i * 0.03, 0.02, 0.18, 0.26 - i * 0.06, '#efe8d8'); return b.geo(); },
};

const depth = new MeshDepthMaterial();
const tmp = new Color();
export const lin = (hex: string): [number, number, number] => { tmp.set(hex); return [tmp.r, tmp.g, tmp.b]; };
const LUT = { skin: SKIN.map(lin), hair: HAIR.map(lin), top: TOPS.map(lin), bottom: BOTTOMS.map(lin) };
export function lookColors(l: Look, age = 30): number[] {
  const hair = age > 66 ? LUT.hair[6] : LUT.hair[l.hairColor];
  return [...LUT.skin[l.skin], ...hair, ...LUT.top[l.top], ...LUT.bottom[l.bottom]];
}

/** A frame-by-frame stream of bodies. Push what is visible, then commit. */
export class BodyStream {
  mesh: InstancedMesh; n = 0;
  private col: InstancedBufferAttribute[]; private va: InstancedBufferAttribute; private po: InstancedBufferAttribute;
  constructor(geo: BufferGeometry, public cap: number, cast = true, material = bodyMaterial) {
    this.mesh = new InstancedMesh(geo, material, cap);
    this.mesh.frustumCulled = false; this.mesh.castShadow = cast; this.mesh.receiveShadow = true; this.mesh.customDepthMaterial = depth;
    this.col = ['cA', 'cB', 'cC', 'cD'].map((n) => { const a = new InstancedBufferAttribute(new Float32Array(cap * 3), 3); geo.setAttribute(n, a); return a; });
    this.va = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); geo.setAttribute('iVar', this.va);
    this.po = new InstancedBufferAttribute(new Float32Array(cap * 2), 2); geo.setAttribute('iPose', this.po);
  }
  begin() { this.n = 0; }
  push(x: number, y: number, z: number, heading: number, s: number, colors: ArrayLike<number>, hair: number, hat: number, extra: number, phase: number, pose: number, amt: number, tilt = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++, m = this.mesh.instanceMatrix.array as Float32Array, o = i * 16, c = Math.cos(heading) * s, q = Math.sin(heading) * s;
    m[o] = c; m[o + 1] = tilt * s; m[o + 2] = -q; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = q; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0; m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) (this.col[k].array as Float32Array)[i * 3 + j] = colors[k * 3 + j];
    const v = this.va.array as Float32Array; v[i * 4] = hair; v[i * 4 + 1] = hat; v[i * 4 + 2] = extra; v[i * 4 + 3] = phase;
    (this.po.array as Float32Array)[i * 2] = pose; (this.po.array as Float32Array)[i * 2 + 1] = amt;
  }
  commit() {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (!this.n) return;
    for (const [a, s] of [[this.mesh.instanceMatrix, 16], [this.va, 4], [this.po, 2], ...this.col.map((c) => [c, 3])] as [InstancedBufferAttribute, number][]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * s); a.needsUpdate = true; }
  }
}
