import { BufferAttribute, BufferGeometry, Color } from 'three';

/** Tint channels: which per-instance colour multiplies a vertex, and special behaviours. */
export const enum Ch { None = 0, Wall = 1, Roof = 2, Leaf = 3, Crop = 4, Bare = 5 }

const cache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let c = cache.get(hex);
  if (!c) { const k = new Color(hex); c = [k.r, k.g, k.b]; cache.set(hex, c); }
  return c;
}

export interface Opt { ch?: Ch; /** window id; -1 is a lamp */ glow?: number; /** darkening at the foot */ ao?: number; shade?: number; noTop?: boolean; bottom?: boolean }

/** Accumulates flat-shaded boxes and quads with vertex colours. Local space: y up, front faces +z. */
export class Kit {
  pos: number[] = []; nor: number[] = []; col: number[] = []; aux: number[] = [];
  height = 0;
  smoke: [number, number, number][] = [];
  private glowN = 1;
  constructor(public rnd: () => number) {}

  nextGlow() { return this.glowN++; }
  pick<T>(a: readonly T[]): T { return a[(this.rnd() * a.length) | 0]; }

  private v4(p: number[], n: [number, number, number], c: string, o: Opt, dark: [number, number, number, number]) {
    const [r, g, b] = rgb(c), s = o.shade ?? 1;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      this.nor.push(n[0], n[1], n[2]);
      const k = s * dark[i];
      this.col.push(r * k, g * k, b * k);
      this.aux.push(o.ch ?? 0, o.glow ?? 0);
      if (p[i * 3 + 1] > this.height) this.height = p[i * 3 + 1];
    }
  }

  /** x, z centre; y base. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: string, o: Opt = {}): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    const a = 1 - (o.ao ?? 0), D: [number, number, number, number] = [a, a, 1, 1];
    this.v4([x0, y, z1, x1, y, z1, x1, y1, z1, x0, y1, z1], [0, 0, 1], c, o, D);
    this.v4([x1, y, z1, x1, y, z0, x1, y1, z0, x1, y1, z1], [1, 0, 0], c, o, D);
    this.v4([x1, y, z0, x0, y, z0, x0, y1, z0, x1, y1, z0], [0, 0, -1], c, o, D);
    this.v4([x0, y, z0, x0, y, z1, x0, y1, z1, x0, y1, z0], [-1, 0, 0], c, o, D);
    if (!o.noTop) this.v4([x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0], [0, 1, 0], c, o, [1, 1, 1, 1]);
    if (o.bottom) this.v4([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], [0, -1, 0], c, o, [0.8, 0.8, 0.8, 0.8]);
    return this;
  }

  /** Horizontal rectangle. */
  flat(x: number, y: number, z: number, w: number, d: number, c: string, o: Opt = {}): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    this.v4([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], [0, 1, 0], c, o, [1, 1, 1, 1]);
    return this;
  }

  /** Upright rectangle on a side of a block centred at (cx, cz). Side 0 +z, 1 +x, 2 -z, 3 -x. u runs left to right seen from outside. */
  quad(side: number, cx: number, cz: number, dist: number, u: number, y: number, w: number, h: number, c: string, o: Opt = {}): this {
    const n: [number, number, number] = side === 0 ? [0, 0, 1] : side === 1 ? [1, 0, 0] : side === 2 ? [0, 0, -1] : [-1, 0, 0];
    const tx = side === 0 ? 1 : side === 2 ? -1 : 0, tz = side === 1 ? -1 : side === 3 ? 1 : 0;
    const px = cx + n[0] * dist, pz = cz + n[2] * dist;
    const a = u - w / 2, b = u + w / 2;
    this.v4([px + tx * a, y, pz + tz * a, px + tx * b, y, pz + tz * b, px + tx * b, y + h, pz + tz * b, px + tx * a, y + h, pz + tz * a], n, c, o, [1, 1, 1, 1]);
    return this;
  }

  /** Box attached to the outside of a wall. */
  out(side: number, cx: number, cz: number, dist: number, u: number, y: number, w: number, h: number, depth: number, c: string, o: Opt = {}): this {
    const nx = side === 1 ? 1 : side === 3 ? -1 : 0, nz = side === 0 ? 1 : side === 2 ? -1 : 0;
    const tx = side === 0 ? 1 : side === 2 ? -1 : 0, tz = side === 1 ? -1 : side === 3 ? 1 : 0;
    const k = dist + depth / 2;
    return this.box(cx + nx * k + tx * u, y, cz + nz * k + tz * u, tx ? w : depth, h, tx ? depth : w, c, { bottom: y > 0.3, ...o });
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('tone', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aux', new BufferAttribute(new Float32Array(this.aux), 2));
    return g;
  }
}
