import { clamp, fbm, hash, hash01, noise2, sstep } from '../shared/rng';

/** Tiles per side. One tile is one world unit. */
export const N = 192;
export const V = N + 1;
export const WATER_Y = -0.18;

export const enum Biome { Water, Sand, Grass, Meadow, Forest, Rock, Snow }
export const enum Tree { Oak, Birch, Pine, Poplar, Bush, Rock, Reed, Blossom }

export interface Terrain {
  seed: number;
  /** Corner heights, V*V, multiples of 0.5. */
  h: Float32Array;
  biome: Uint8Array;
  /** 1 where a foundation can sit, 0 otherwise. */
  flat: Uint8Array;
  /** Tree list packed as x, z, type, scale, seed. */
  trees: Float32Array;
  /** Forest density per tile, 0..255. */
  wood: Uint8Array;
  river: Float32Array;
}

export const tidx = (x: number, z: number) => z * N + x;
export const inMap = (x: number, z: number) => x >= 0 && z >= 0 && x < N && z < N;

export function heightAt(h: Float32Array, x: number, z: number): number {
  const cx = clamp(x, 0, N - 0.001), cz = clamp(z, 0, N - 0.001);
  const xi = cx | 0, zi = cz | 0, fx = cx - xi, fz = cz - zi;
  const i = zi * V + xi;
  const a = h[i], b = h[i + 1], c = h[i + V], d = h[i + V + 1];
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Height on the rendered surface: each tile is two flat triangles split along its a-d diagonal. */
export function surfaceY(h: Float32Array, x: number, z: number): number {
  const cx = clamp(x, 0, N - 0.001), cz = clamp(z, 0, N - 0.001);
  const xi = cx | 0, zi = cz | 0, fx = cx - xi, fz = cz - zi, i = zi * V + xi;
  const a = h[i], b = h[i + 1], c = h[i + V], d = h[i + V + 1];
  return fz >= fx ? a + (c - a) * fz + (d - c) * fx : a + (b - a) * fx + (d - b) * fz;
}

export function tileMin(h: Float32Array, x: number, z: number) {
  const i = z * V + x;
  return Math.min(h[i], h[i + 1], h[i + V], h[i + V + 1]);
}
export function tileMax(h: Float32Array, x: number, z: number) {
  const i = z * V + x;
  return Math.max(h[i], h[i + 1], h[i + V], h[i + V + 1]);
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  const ex = px - ax - dx * t, ez = pz - az - dz * t;
  return Math.sqrt(ex * ex + ez * ez);
}

export function makeTerrain(seed: number): Terrain {
  const h = new Float32Array(V * V);

  // The river runs from the mountain corner, past the middle, to the sea.
  const pts: number[] = [];
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wob = (noise2(seed + 5, t * 5.2, 3.1) - 0.5) * 46 * sstep(0, 0.2, t);
    const wob2 = (noise2(seed + 6, t * 4.1, 9.7) - 0.5) * 20;
    pts.push(N * (0.27 + 0.2 * t) + wob, N * (0.14 + 0.9 * t) + wob2);
  }
  const riverDist = (x: number, z: number) => {
    let best = 1e9, at = 0;
    for (let i = 0; i < steps; i++) {
      const d = segDist(x, z, pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3]);
      if (d < best) { best = d; at = i / steps; }
    }
    return [best, at] as const;
  };
  const lx = N * (0.73 + (hash01(seed, 21) - 0.5) * 0.06), lz = N * (0.47 + (hash01(seed, 22) - 0.5) * 0.06);

  for (let z = 0; z < V; z++) for (let x = 0; x < V; x++) {
    const u = x / N, v = z / N;
    let e = 0.9 + fbm(seed, x / 46, z / 46, 4) * 3.4;
    // Mountain range in the far corner, with a lower spur reaching along one side.
    const dm = Math.sqrt((u - 0.02) * (u - 0.02) + (v - 0.02) * (v - 0.02));
    const spur = Math.sqrt((u - 0.03) * (u - 0.03) * 7 + (v - 0.42) * (v - 0.42));
    const spur2 = Math.sqrt((v - 0.02) * (v - 0.02) * 7 + (u - 0.62) * (u - 0.62));
    const ridge = 1 - Math.abs(fbm(seed + 40, x / 24, z / 24, 4) * 2 - 1);
    const m1 = sstep(0.42, 0.02, dm);
    const m2 = sstep(0.34, 0.02, spur) * 0.5, m3 = sstep(0.36, 0.02, spur2) * 0.5;
    const m = Math.max(m1, m2, m3);
    e += m * (6.5 + 13 * ridge * ridge) * (0.4 + 0.6 * m);
    // Sea along the near-left side, with a bay.
    const coast = 0.86 + (fbm(seed + 80, u * 5, 1.5, 3) - 0.5) * 0.2 - 0.07 * sstep(0.2, 0.02, Math.abs(u - 0.55));
    const s = (v - coast) * N;
    if (s > -16) e = Math.min(e, 2.6 - (s + 16) * 0.13 + (fbm(seed + 90, x / 9, z / 9, 2) - 0.5) * 0.8);
    // A second, smaller shore at the near corner.
    const c2 = (u + v * 0.55 - 1.44 + (fbm(seed + 95, v * 6, 4.4, 3) - 0.5) * 0.12) * N;
    if (c2 > -12) e = Math.min(e, 2.2 - (c2 + 12) * 0.15);
    // Lake.
    const la = (x - lx) / 13, lb = (z - lz) / 9;
    const ld = Math.sqrt(la * la + lb * lb) + (fbm(seed + 97, x / 8, z / 8, 2) - 0.5) * 0.5;
    if (ld < 2.2) e = Math.min(e, ld < 1 ? -1.6 * (1 - ld) - 0.6 : 0.5 + (ld - 1) * 3.2);
    // River.
    const [rd, rt] = riverDist(x, z);
    const w = 1.25 + rt * 1.7;
    if (rd < 22) {
      if (rd < w) e = Math.min(e, -0.75);
      else e = Math.min(e, 0.55 + (rd - w) * (rt < 0.3 ? 0.65 : 0.17));
    }
    if (e > 15) e = 15 + (e - 15) * 0.55;
    h[z * V + x] = clamp(Math.round(e * 2) / 2, -3, 26);
  }

  // Limit slopes: gentle terraces in the lowlands, steeper faces up high. Only ever lowers ground.
  for (let pass = 0; pass < 24; pass++) {
    let changed = false;
    const relax = (i: number, j: number) => {
      const lo = Math.min(h[i], h[j]);
      const lim = lo < 0 ? 1 : lo < 5 ? 0.5 : lo < 8 ? 1 : 2.5;
      if (h[i] - h[j] > lim) { h[i] = h[j] + lim; changed = true; }
      else if (h[j] - h[i] > lim) { h[j] = h[i] + lim; changed = true; }
    };
    for (let z = 0; z < V; z++) for (let x = 0; x < V; x++) {
      const i = z * V + x;
      if (x < N) relax(i, i + 1);
      if (z < N) relax(i, i + V);
    }
    for (let z = N; z >= 0; z--) for (let x = N; x >= 0; x--) {
      const i = z * V + x;
      if (x < N) relax(i, i + 1);
      if (z < N) relax(i, i + V);
    }
    if (!changed) break;
  }

  const biome = new Uint8Array(N * N), flat = new Uint8Array(N * N), wood = new Uint8Array(N * N);
  const trees: number[] = [];
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = tidx(x, z);
    const lo = tileMin(h, x, z), hi = tileMax(h, x, z), mid = (lo + hi) / 2;
    const jitter = hash01(seed, x, z, 7);
    let b: Biome;
    if (lo < -0.25) b = Biome.Water;
    else if (lo < 0.25 || (hi <= 0.5 && (z > N * 0.74 || x + z * 0.55 > N * 1.32))) b = Biome.Sand;
    else if (mid > 13 + (fbm(seed + 7, x / 8, z / 8, 2) - 0.5) * 5) b = Biome.Snow;
    else if (mid > 7.5 + jitter * 1.5 || hi - lo > 1.4) b = Biome.Rock;
    else {
      const f = fbm(seed + 200, x / 21, z / 21, 3) + sstep(2.5, 7, mid) * 0.12;
      b = f > 0.545 ? Biome.Forest : f < 0.4 ? Biome.Meadow : Biome.Grass;
    }
    biome[i] = b;
    flat[i] = lo >= 0.5 && hi - lo <= 0.5 && mid < 9 ? 1 : 0;
    const add = (type: Tree, sc: number, k: number) => {
      trees.push(x + 0.18 + 0.64 * hash01(seed, x, z, 30 + k), z + 0.18 + 0.64 * hash01(seed, x, z, 50 + k), type, sc, hash(seed, x, z, 70 + k) % 10000);
    };
    if (b === Biome.Forest) {
      const n = jitter < 0.86 ? 1 : 0, high = mid > 4.4 || noise2(seed + 210, x / 14, z / 14) > 0.62;
      wood[i] = 200;
      for (let k = 0; k < n; k++) {
        const r = hash01(seed, x, z, 90 + k);
        add(high ? (r < 0.88 ? Tree.Pine : Tree.Birch) : r < 0.5 ? Tree.Oak : r < 0.72 ? Tree.Birch : r < 0.84 ? Tree.Poplar : r < 0.92 ? Tree.Pine : Tree.Bush, 0.8 + 0.5 * hash01(seed, x, z, 110 + k), k);
      }
    } else if (b === Biome.Grass || b === Biome.Meadow) {
      const p = b === Biome.Grass ? 0.085 : 0.035;
      if (jitter < p) add(jitter < p * 0.45 ? Tree.Oak : jitter < p * 0.6 ? Tree.Poplar : jitter < p * 0.8 ? Tree.Bush : jitter < p * 0.92 ? Tree.Birch : Tree.Blossom, 0.85 + 0.4 * hash01(seed, x, z, 111), 0);
      else if (jitter > 0.985) add(Tree.Rock, 0.5 + 0.4 * hash01(seed, x, z, 112), 0);
    } else if (b === Biome.Rock) {
      if (jitter < 0.13) add(Tree.Rock, 0.7 + hash01(seed, x, z, 113), 0);
      else if (jitter > 0.84 && mid < 11) add(Tree.Pine, 0.6 + 0.4 * hash01(seed, x, z, 114), 0);
    } else if (b === Biome.Snow) {
      if (jitter < 0.05) add(Tree.Rock, 0.8 + hash01(seed, x, z, 115), 0);
    } else if (b === Biome.Sand) {
      if (jitter < 0.07 && riverDist(x, z)[0] < 8) add(Tree.Reed, 0.8 + 0.4 * hash01(seed, x, z, 116), 0);
      else if (jitter > 0.975) add(Tree.Rock, 0.4 + 0.3 * hash01(seed, x, z, 117), 0);
    }
  }
  return { seed, h, biome, flat, trees: Float32Array.from(trees), wood, river: Float32Array.from(pts) };
}
