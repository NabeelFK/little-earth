import { BufferGeometry } from 'three';
import { hash01 } from '../shared/rng';
import { Biome, N, Tree, surfaceY, tidx, type Terrain } from '../sim/terrain';
import { Ch, Kit } from './kit';
import { instMaterial, U } from './materials';
import { InstLayer, type Item } from './layer';
import { lampPost } from './architecture';

const L: { ch: Ch } = { ch: Ch.Leaf };
type Maker = (k: Kit, r: () => number) => void;

/** Bare limbs. The crown hides them until winter thins it out. */
function limbs(k: Kit, y: number, h: number, w: number, c: string) {
  k.box(0, y - 0.1, 0, 0.09, h + 0.1, 0.09, c);
  for (const [dx, dz, f, l] of [[1, 0.25, 0.08, 1], [-1, -0.2, 0.2, 0.9], [0.2, 1, 0.3, 0.85], [-0.3, -1, 0.42, 0.75], [0.8, -0.5, 0.55, 0.55], [-0.7, 0.6, 0.62, 0.5]]) {
    const x = dx * w * l * 0.42, z = dz * w * l * 0.42, b = y + h * f;
    k.box(x / 2, b, z / 2, Math.abs(x) + 0.05, 0.05, Math.abs(z) > Math.abs(x) ? Math.abs(z) + 0.05 : 0.05, c).box(x, b, z, 0.05, h * (0.95 - f) * 0.7, 0.05, c);
  }
}

const MAKERS: Record<number, Maker[]> = {
  [Tree.Oak]: [
    (k) => { k.box(0, -0.2, 0, 0.13, 0.65, 0.13, '#6d4c33'); k.box(0, 0.38, 0, 0.92, 0.42, 0.86, '#568b44', { ...L, ao: 0.3 }).box(0.1, 0.66, -0.06, 0.74, 0.36, 0.7, '#669b4f', L).box(-0.12, 0.92, 0.04, 0.48, 0.26, 0.46, '#75ab59', L).box(-0.36, 0.5, 0.3, 0.36, 0.3, 0.34, '#5f954a', L).box(0.36, 0.46, 0.3, 0.32, 0.26, 0.3, '#6ba154', L); },
    (k) => { k.box(0, -0.2, 0, 0.12, 0.7, 0.12, '#7a5638'); k.box(0, 0.42, 0, 0.78, 0.5, 0.78, '#639749', { ...L, ao: 0.3 }).box(0.06, 0.82, 0.05, 0.56, 0.34, 0.52, '#73a855', L).box(0.3, 0.6, -0.24, 0.36, 0.3, 0.36, '#568c42', L).box(-0.3, 0.52, -0.2, 0.34, 0.32, 0.36, '#6ca251', L); },
  ],
  [Tree.Birch]: [(k) => { k.box(0, -0.2, 0, 0.08, 0.85, 0.08, '#e9e5da').box(0, 0.24, 0.001, 0.084, 0.04, 0.084, '#4a4640').box(0, 0.42, 0, 0.084, 0.03, 0.084, '#4a4640'); k.box(0, 0.5, 0, 0.5, 0.36, 0.48, '#8ab760', { ...L, ao: 0.25 }).box(0.04, 0.82, 0.02, 0.4, 0.34, 0.38, '#98c46c', L).box(-0.02, 1.12, 0, 0.24, 0.22, 0.24, '#a5ce77', L); }],
  [Tree.Pine]: [
    (k) => { k.box(0, -0.2, 0, 0.1, 0.42, 0.1, '#5f432e'); for (let i = 0; i < 5; i++) { const s = 0.86 - i * 0.165; k.box(0, 0.18 + i * 0.25, 0, s, 0.17, s, i % 2 ? '#416d52' : '#39634a', { ao: 0.25 }).box(0, 0.35 + i * 0.25, 0, s * 0.68, 0.09, s * 0.68, '#487659'); } k.box(0, 1.43, 0, 0.09, 0.16, 0.09, '#518364'); },
    (k) => { k.box(0, -0.2, 0, 0.1, 0.4, 0.1, '#5f432e'); for (let i = 0; i < 4; i++) { const s = 0.72 - i * 0.16; k.box(0, 0.16 + i * 0.27, 0, s, 0.27, s, i % 2 ? '#487450' : '#3e6948', { ao: 0.3 }); } k.box(0, 1.24, 0, 0.1, 0.18, 0.1, '#52815a'); },
  ],
  [Tree.Poplar]: [(k) => { k.box(0, -0.2, 0, 0.09, 0.45, 0.09, '#6d4c33'); k.box(0, 0.2, 0, 0.4, 0.5, 0.4, '#61964f', { ...L, ao: 0.3 }).box(0.02, 0.65, -0.01, 0.44, 0.55, 0.42, '#6fa45a', L).box(-0.01, 1.15, 0.01, 0.32, 0.4, 0.32, '#7cb165', L).box(0, 1.5, 0, 0.17, 0.24, 0.17, '#87ba6f', L); }],
  [Tree.Bush]: [(k) => { k.box(0, -0.1, 0, 0.44, 0.34, 0.4, '#61954d', { ...L, ao: 0.35 }).box(0.13, -0.05, 0.14, 0.28, 0.24, 0.26, '#71a658', L).box(-0.14, 0.12, -0.05, 0.24, 0.2, 0.24, '#7aaf61', L); }],
  [Tree.Rock]: [(k) => { k.box(0, -0.2, 0, 0.5, 0.42, 0.42, '#a19d93', { ao: 0.3 }).box(0.16, -0.2, 0.18, 0.3, 0.32, 0.28, '#b1ada3', { ao: 0.3 }).box(-0.1, 0.2, -0.04, 0.26, 0.14, 0.24, '#b9b5ab'); }],
  [Tree.Reed]: [(k, r) => { for (let i = 0; i < 9; i++) { const x = (r() - 0.5) * 0.6, z = (r() - 0.5) * 0.6, h = 0.3 + r() * 0.3; k.box(x, -0.1, z, 0.03, h, 0.03, '#96a356'); if (i % 3 === 0) k.box(x, h - 0.12, z, 0.05, 0.12, 0.05, '#7a5230'); } }],
  [Tree.Blossom]: [(k) => { k.box(0, -0.2, 0, 0.1, 0.55, 0.1, '#6b4636'); k.box(0, 0.32, 0, 0.72, 0.34, 0.68, '#efb7c4', { ...L, ao: 0.2 }).box(0.06, 0.6, 0.03, 0.52, 0.3, 0.5, '#f5c9d3', L).box(-0.28, 0.44, 0.22, 0.3, 0.24, 0.28, '#f2c0cb', L); }],
};

const LIMBS: Record<number, (Maker | undefined)[] | undefined> = {
  [Tree.Oak]: [(k) => limbs(k, 0.4, 0.75, 0.84, '#64462f'), (k) => limbs(k, 0.45, 0.7, 0.72, '#6e4d33')],
  [Tree.Birch]: [(k) => limbs(k, 0.55, 0.8, 0.46, '#d8d2c4')], [Tree.Poplar]: [(k) => limbs(k, 0.25, 1.35, 0.38, '#64462f')], [Tree.Blossom]: [(k) => limbs(k, 0.35, 0.5, 0.66, '#5f3f31')],
};

/** Silhouettes for wide views, where a whole tree covers a few pixels. */
const FAR: Record<number, Maker> = {
  [Tree.Oak]: (k) => { k.box(0, 0.3, 0, 0.94, 0.5, 0.88, '#5c9148', { ...L, ao: 0.3 }).box(0, 0.8, 0, 0.62, 0.36, 0.6, '#6fa355', L); },
  [Tree.Birch]: (k) => { k.box(0, -0.2, 0, 0.09, 0.75, 0.09, '#e9e5da').box(0, 0.5, 0, 0.48, 0.75, 0.46, '#90bc65', { ...L, ao: 0.25 }); },
  [Tree.Pine]: (k) => { k.box(0, 0.1, 0, 0.8, 0.5, 0.8, '#3c674c', { ao: 0.3 }).box(0, 0.6, 0, 0.5, 0.45, 0.5, '#457150').box(0, 1.05, 0, 0.22, 0.4, 0.22, '#4c7a55'); },
  [Tree.Poplar]: (k) => { k.box(0, 0.1, 0, 0.42, 1.1, 0.42, '#699e55', { ...L, ao: 0.3 }).box(0, 1.2, 0, 0.28, 0.5, 0.28, '#7cb165', L); },
  [Tree.Bush]: (k) => { k.box(0, -0.1, 0, 0.46, 0.4, 0.42, '#699d54', { ...L, ao: 0.35 }); },
  [Tree.Blossom]: (k) => { k.box(0, 0.25, 0, 0.72, 0.6, 0.68, '#f1bfca', { ...L, ao: 0.2 }); },
};

export class Nature {
  private layers: { type: number; v: number; layer: InstLayer; limbs?: InstLayer; far?: InstLayer }[] = [];
  private tufts: InstLayer;
  private lamps: InstLayer;
  lampSpots: [number, number, number][] = [];
  meshes: import('three').InstancedMesh[] = [];

  constructor(private t: Terrain) {
    for (const [type, list] of Object.entries(MAKERS)) list.forEach((mk, v) => {
      let i = 0; const r = () => hash01(Number(type), v, i++);
      const k = new Kit(r); mk(k, r);
      const lm = LIMBS[Number(type)]?.[v], lk = new Kit(r); if (lm) lm(lk, r);
      this.layers.push({ type: Number(type), v, layer: new InstLayer(k.build(), instMaterial), limbs: lm && new InstLayer(lk.build(), instMaterial), far: this.farLayer(Number(type)) });
    });
    const k = new Kit(() => 0.5);
    k.box(0, -0.05, 0, 0.04, 0.16, 0.04, '#82ae56').box(0.07, -0.05, 0.03, 0.035, 0.12, 0.035, '#95bb66').box(-0.05, -0.05, 0.06, 0.035, 0.13, 0.035, '#79a450').box(0.03, 0.08, 0.06, 0.055, 0.05, 0.055, '#ffffff', { ch: Ch.Wall });
    this.tufts = new InstLayer(k.build(), instMaterial, { cast: false });
    const lk = new Kit(() => 0.5); lampPost(lk, 0, 0, 0);
    this.lamps = new InstLayer(lk.build(), instMaterial);
    this.meshes = this.allMeshes();
  }

  private farLayer(type: number) { const mk = FAR[type] as Maker | undefined; if (!mk) return undefined; const k = new Kit(() => 0.5); mk(k, () => 0.5); return new InstLayer(k.build(), instMaterial); }
  private allMeshes() { return [...this.layers.flatMap((l) => [l.layer.mesh, ...(l.limbs ? [l.limbs.mesh] : []), ...(l.far ? [l.far.mesh] : [])]), this.tufts.mesh, this.lamps.mesh]; }

  /** Plants everything the settlements have not cleared. */
  plant(occupied: (i: number) => boolean, roads: Uint8Array, settled: (x: number, z: number) => number) {
    const { trees, h, biome, seed } = this.t;
    const items: Item[][] = this.layers.map(() => []);
    for (let i = 0; i < trees.length; i += 5) {
      const x = trees[i], z = trees[i + 1], type = trees[i + 2], s = trees[i + 3], sd = trees[i + 4], ti = tidx(x | 0, z | 0);
      if (occupied(ti) || roads[ti]) continue;
      if (type !== Tree.Reed && settled(x, z) > 0.75 && sd % 10 < 6) continue;
      const cand = this.layers.findIndex((l) => l.type === type && l.v === sd % MAKERS[type].length);
      items[cand].push({ x, y: surfaceY(h, x, z), z, rot: ((sd % 4) * Math.PI) / 2 + ((sd % 7) - 3) * 0.05, s, sy: s * (0.88 + (sd % 13) * 0.02), seed: sd });
    }
    // Garden trees and hedgerows fill the gaps inside a settlement.
    const oak = this.layers.findIndex((l) => l.type === Tree.Oak), bush = this.layers.findIndex((l) => l.type === Tree.Bush), pop = this.layers.findIndex((l) => l.type === Tree.Poplar), birch = this.layers.findIndex((l) => l.type === Tree.Birch);
    const tuft: Item[] = [], FL = [[0.95, 0.85, 0.35], [0.95, 0.95, 0.92], [0.85, 0.45, 0.6], [0.55, 0.5, 0.85], [0.25, 0.45, 0.12]];
    const lamp: Item[] = []; this.lampSpots = [];
    for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) {
      const i = tidx(x, z), b = biome[i], r = hash01(seed, x, z, 501);
      if (roads[i]) {
        // Lamps stand on the kerb of paved streets.
        if ((roads[i] & 7) >= 2 && !(roads[i] & 8) && settled(x, z) > 0.2 && (x * 3 + z * 5) % 7 === 0) {
          const o = !roads[i + 1] ? [0.92, 0.5] : !roads[i - 1] ? [0.08, 0.5] : !roads[i + N] ? [0.5, 0.92] : !roads[i - N] ? [0.5, 0.08] : null;
          if (o) { const px = x + o[0], pz = z + o[1], y = surfaceY(h, px, pz) + 0.05; lamp.push({ x: px, y, z: pz }); this.lampSpots.push([px, y, pz]); }
        }
        continue;
      }
      if (occupied(i) || b === Biome.Water) continue;
      const st = settled(x, z);
      if (st > 0.3 && b !== Biome.Sand && r < 0.62) {
        const px = x + 0.25 + hash01(x, z, 1) * 0.5, pz = z + 0.25 + hash01(x, z, 2) * 0.5, y = surfaceY(h, px, pz), s = 0.75 + hash01(x, z, 3) * 0.5;
        items[r < 0.24 ? oak + (r < 0.12 ? 1 : 0) : r < 0.4 ? bush : r < 0.5 ? pop : birch].push({ x: px, y, z: pz, s, seed: (r * 9999) | 0, rot: r * 9 });
      }
      if ((b === Biome.Grass || b === Biome.Meadow || b === Biome.Forest) && r > (b === Biome.Meadow ? 0.45 : 0.72)) for (let q = 0; q < (b === Biome.Meadow ? 3 : 2); q++) {
        const px = x + hash01(x, z, 10 + q), pz = z + hash01(x, z, 20 + q), f = hash01(x, z, 30 + q);
        tuft.push({ x: px, y: surfaceY(h, px, pz), z: pz, rot: f * 6, s: 0.8 + f * 0.6, tint: FL[f < (b === Biome.Meadow ? 0.75 : 0.3) ? Math.floor(f * 17) % 4 : 4] });
      }
    }
    this.layers.forEach((l, i) => { l.layer.set(items[i]); l.limbs?.set(items[i]); l.far?.set(items[i]); });
    this.tufts.set(tuft); this.lamps.set(lamp);
    this.meshes = this.allMeshes();
  }
  cull(v: import('./layer').ViewTest, viewH: number, tier = 2) {
    const wide = viewH > [40, 60, 90][tier];
    for (const l of this.layers) { l.layer.cull(v, wide && !!l.far); l.far?.cull(v, !wide); l.limbs?.cull(v, wide || viewH > 75 || U.uWinter.value < 0.02); }
    this.tufts.cull(v, viewH > 34 || U.uSnow.value > 0.45); this.lamps.cull(v, viewH > 130); }
}
export type { BufferGeometry };
