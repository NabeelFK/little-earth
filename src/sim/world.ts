import { clamp, hash, hash01, Rng } from '../shared/rng';
import { weatherOfDay } from './weather';
import { DAYS_PER_MONTH, seasonOf } from '../shared/time';
import { Biome, N, heightAt, inMap, tidx, type Terrain } from './terrain';
import { ERA_RULES, ERAS, KIND, KINDS, TECH, TECHS, TRAITS, type Kind } from './catalog';
import { businessName, familyName, givenName, streetName, townName } from './names';
import { PathFinder } from './pathfind';
import { LOOK_LIMITS, REG_BASE, ROAD_BRIDGE, RULES_VERSION, type Building, type Citizen, type EventKind, type Look, type Registration, type Settlement, type World } from './types';

const ADULT = 17 * 12, ELDER = 67 * 12;
const T = (name: (typeof TRAITS)[number]) => TRAITS.indexOf(name);
const BOLD = T('bold'), RESTLESS = T('restless'), STUBBORN = T('stubborn'), SOCIABLE = T('sociable'), CURIOUS = T('curious'), HARD = T('hardworking'), GENTLE = T('gentle');
/** Births slow as the land fills. */
const SOFT_CAP = 1650;
/** "baker" to "a baker", "engineer" to "an engineer". */
const an = (s: string) => `${/^[aeio]/i.test(s) ? 'an' : 'a'} ${s}`;

export const MAX_SETTLEMENTS = 7;

export function doorTile(b: { x: number; z: number; w: number; d: number; rot: number }): [number, number] {
  switch (b.rot) {
    case 0: return [b.x + (b.w >> 1), b.z + b.d];
    case 1: return [b.x + b.w, b.z + ((b.d - 1) >> 1)];
    case 2: return [b.x + ((b.w - 1) >> 1), b.z - 1];
    default: return [b.x - 1, b.z + (b.d >> 1)];
  }
}

export function randomLook(h: number): Look {
  const p = (i: number, n: number) => hash(h, i, 55) % n;
  return { skin: p(0, LOOK_LIMITS.skin), hair: p(1, LOOK_LIMITS.hair), hairColor: p(2, LOOK_LIMITS.hairColor), top: p(3, LOOK_LIMITS.top), bottom: p(4, LOOK_LIMITS.bottom), hat: p(5, 10) < 6 ? 0 : 1 + p(6, LOOK_LIMITS.hat - 1), extra: p(7, 10) < 6 ? 0 : 1 + p(8, LOOK_LIMITS.extra - 1) };
}

/** Owns the world state plus everything derivable from it, and advances it one month at a time. */
export class Sim {
  w: World;
  occ = new Int32Array(N * N);
  street = new Uint8Array(N * N);
  owner = new Uint8Array(N * N);
  residents = new Map<number, number[]>();
  workers = new Map<number, number[]>();
  private rng: Rng;
  private pf = new PathFinder();
  private bySettlement: Building[][] = [];

  constructor(public terrain: Terrain, world?: World) {
    this.w = world ?? {
      v: RULES_VERSION, seed: terrain.seed, m: 0, rng: hash(terrain.seed, 99) | 0, nextC: 1, nextB: 1, nextE: 1,
      citizens: new Map(), buildings: new Map(), settlements: [], roads: new Uint8Array(N * N), events: [], techs: [],
      bridges: 0, regSeq: 0, regCount: 0, history: [], bornTotal: 0,
    };
    this.rng = new Rng(this.w.rng);
    if (!world) this.genesis();
    else { this.rebuildGrids(); this.indexPeople(); }
  }

  clone(): World { return structuredClone(this.w); }

  /* ------------------------------------------------------------------ derived */

  private rebuildGrids() {
    this.occ.fill(0);
    for (const b of this.w.buildings.values()) this.stampB(b, b.id);
    this.rebuildStreets();
  }
  private stampB(b: Building, id: number) {
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) this.occ[tidx(x, z)] = id;
  }
  private rebuildStreets() {
    const { settlements } = this.w;
    this.street.fill(0); this.owner.fill(0);
    if (!settlements.length) return;
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      let best = 1e9, s: Settlement = settlements[0];
      for (const c of settlements) { const d = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z); if (d < best) { best = d; s = c; } }
      const i = tidx(x, z);
      this.owner[i] = s.id;
      if (best < 44 * 44 && this.terrain.flat[i] && (s.vx.includes(x - s.x) || s.vz.includes(z - s.z))) this.street[i] = 1;
    }
  }
  private indexPeople() {
    this.residents.clear(); this.workers.clear();
    this.bySettlement = [];
    for (const s of this.w.settlements) { s.pop = 0; this.bySettlement[s.id] = []; }
    for (const b of this.w.buildings.values()) { this.residents.set(b.id, []); this.workers.set(b.id, []); this.bySettlement[b.sid].push(b); }
    for (const c of this.w.citizens.values()) {
      if (c.died >= 0) continue;
      this.w.settlements[c.sid - 1].pop++;
      if (c.home) { const r = this.residents.get(c.home); if (r) r.push(c.id); else c.home = 0; }
      if (c.work) { const r = this.workers.get(c.work); if (r) r.push(c.id); else { c.work = 0; c.job = ''; } }
    }
  }

  /* ------------------------------------------------------------------ helpers */

  private ev(kind: EventKind, imp: number, text: string, at: { x: number; z: number }, ref: { c?: number; s?: number; b?: number } = {}, t?: number) {
    this.w.events.push({ id: this.w.nextE++, t: t ?? this.w.m + this.rng.next(), kind, imp, text, x: at.x, z: at.z, ...ref });
  }
  private log(c: Citizen, text: string, big = false, t?: number) {
    c.log.push({ t: t ?? this.w.m + this.rng.next(), text, ...(big ? { big } : {}) });
    const cap = c.reg || c.line ? 40 : 12;
    if (c.log.length > cap) {
      const i = c.log.findIndex((e, k) => k > 0 && !e.big);
      c.log.splice(i > 0 ? i : 1, 1);
    }
  }
  private alive(id: number): Citizen | undefined { const c = this.w.citizens.get(id); return c && c.died < 0 ? c : undefined; }
  private spot(c: Citizen) { const b = this.w.buildings.get(c.home); if (b) return { x: b.x + b.w / 2, z: b.z + b.d / 2 }; const s = this.w.settlements[c.sid - 1]; return { x: s.x, z: s.z }; }
  private place(b: Building) { return `${KIND[b.kind].name}${b.street ? ` on ${b.street}` : ''}`; }
  /** Milestones in the lives of visitors and their families are worth a line in the chronicle. */
  private impOf(c: Citizen, base = 1) { return c.reg ? Math.max(2, base) : base; }

  private newCitizen(p: Partial<Citizen> & { sid: number; born: number }, id?: number): Citizen {
    const nid = id ?? this.w.nextC++;
    const h = hash(this.w.seed, nid, 31);
    const c: Citizen = {
      id: nid, given: givenName(h), family: familyName(hash(h, 2)), died: -1, look: randomLook(h),
      traits: [h % TRAITS.length, (h >>> 8) % TRAITS.length].filter((v, i, a) => a.indexOf(v) === i),
      parents: [], kids: [], partner: 0, friends: [], home: 0, work: 0, job: '', reg: 0, line: 0, heir: 0, namesake: 0, log: [], ...p,
    };
    this.w.citizens.set(nid, c);
    return c;
  }

  /* ------------------------------------------------------------------ founding */

  private siteScore(x: number, z: number, first: boolean): number {
    const { flat, biome, wood } = this.terrain;
    if (!flat[tidx(x, z)]) return -1;
    let f = 0, wet = 0, tr = 0, rock = 0, n = 0;
    for (let dz = -18; dz <= 18; dz += 3) for (let dx = -18; dx <= 18; dx += 3) {
      if (!inMap(x + dx, z + dz)) continue;
      const i = tidx(x + dx, z + dz); n++;
      f += flat[i]; if (biome[i] === Biome.Water) wet++; if (wood[i]) tr++; if (biome[i] === Biome.Rock) rock++;
    }
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (!inMap(x + dx, z + dz) || !this.terrain.flat[tidx(x + dx, z + dz)]) return -1;
    if (n < 130) return -1;
    let s = f / n + Math.min(0.14, wet / n) * 1.6 + Math.min(0.12, tr / n) + Math.min(0.05, rock / n);
    if (first) { const dx = x / N - 0.55, dz = z / N - 0.56; s -= (dx * dx + dz * dz) * 9; }
    return s;
  }

  private bestSite(first: boolean, from?: Settlement): [number, number] | null {
    let best = first ? -9 : 0.62, at: [number, number] | null = null;
    for (let z = 16; z < N - 16; z += 2) for (let x = 16; x < N - 16; x += 2) {
      let near = 1e9;
      for (const s of this.w.settlements) near = Math.min(near, (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z));
      if (near < 47 * 47) continue;
      let s = this.siteScore(x, z, first);
      if (s < 0) continue;
      if (from) { const dx = from.x - x, dz = from.z - z; s -= Math.sqrt(dx * dx + dz * dz) * 0.0012; }
      s += hash01(this.w.seed, x, z, 640) * 0.05;
      if (s > best) { best = s; at = [x, z]; }
    }
    return at;
  }

  private found(x: number, z: number, mother?: Settlement): Settlement {
    const { w, rng } = this;
    const id = w.settlements.length + 1;
    let coast = false;
    for (let dz = -14; dz <= 14; dz += 2) for (let dx = -14; dx <= 14; dx += 2) if (inMap(x + dx, z + dz) && z + dz > N * 0.7 && this.terrain.biome[tidx(x + dx, z + dz)] === Biome.Water) coast = true;
    const lines = () => {
      const out = [-3, 2];
      for (let a = 2; a < 44;) { a += 5 + rng.int(3); out.push(a); }
      for (let a = -3; a > -44;) { a -= 5 + rng.int(3); out.push(a); }
      return out;
    };
    const s: Settlement = {
      id, name: townName(hash(w.seed, id, 77), coast ? 'coast' : heightAt(this.terrain.h, x, z) > 3.4 ? 'hill' : 'plain', w.settlements.map((q) => q.name)),
      x, z, founded: w.m, era: 0, r: 8, food: 70, wood: 60, stone: 6, goods: 0, know: 0, techs: mother ? mother.techs.filter((t) => TECH[t].era < 2) : [],
      vx: lines(), vz: lines(), pop: 0, milestone: 0, honor: [], linked: false, hungry: 0, mother: mother?.id ?? 0, quarters: 0, nofit: {},
    };
    w.settlements.push(s);
    this.bySettlement[id] = [];
    this.rebuildStreets();
    const plaza = this.put(KIND.plaza, s, x - 2, z - 2, 4, 4, 0);
    plaza.t1 = w.m + 0.5;
    for (let i = -3; i <= 2; i++) for (const [a, b] of [[i, -3], [i, 2], [-3, i], [2, i]]) this.pave(x + a, z + b, 1);
    return s;
  }

  private genesis() {
    const at = this.bestSite(true) ?? [N >> 1, N >> 1];
    const s = this.found(at[0], at[1]);
    const { rng } = this;
    const people: Citizen[] = [];
    for (let i = 0; i < 8; i++) {
      const a = this.newCitizen({ sid: 1, born: -rng.range(19, 32) * 12 });
      people.push(a);
      if (i < 6) {
        const b = this.newCitizen({ sid: 1, born: -rng.range(19, 32) * 12, family: a.family });
        a.partner = b.id; b.partner = a.id; people.push(b);
      }
    }
    for (const c of people) this.log(c, `Arrived with the founders of {s:1}`, true, 0);
    this.ev('founding', 3, `${people.length} people came ashore with everything they owned and named the place {s:1}.`, s, { s: 1 }, 0);
    this.indexPeople();
    this.w.rng = rng.s;
  }

  /* ------------------------------------------------------------------ building */

  private pave(x: number, z: number, level: number) {
    if (!inMap(x, z)) return;
    const i = tidx(x, z);
    if (this.occ[i] || this.terrain.biome[i] === Biome.Water) return;
    if ((this.w.roads[i] & 7) < level) this.w.roads[i] = (this.w.roads[i] & ROAD_BRIDGE) | level;
  }
  private roadLevel(s: Settlement) { return s.era < 2 ? 1 : s.era < 4 ? 2 : 3; }

  private put(kind: Kind, s: Settlement, x: number, z: number, w: number, d: number, rot: number): Building {
    const id = this.w.nextB++;
    const b: Building = { id, kind: kind.id, x, z, w, d, rot, sid: s.id, era: s.era, seed: hash(this.w.seed, id, 12) % 100000, t0: this.w.m + this.rng.next(), t1: 0, street: '', no: 0 };
    b.t1 = b.t0 + kind.months * (0.85 + 0.3 * this.rng.next());
    const [dx, dz] = doorTile(b);
    const lx = s.vx.indexOf(dx - s.x), lz = s.vz.indexOf(dz - s.z);
    if (lx >= 0 && (rot === 1 || rot === 3)) { b.street = streetName(s.id, 0, lx); b.no = 1 + Math.abs(dz - s.z) * 2 + (rot === 1 ? 1 : 0); }
    else if (lz >= 0) { b.street = streetName(s.id, 1, lz); b.no = 1 + Math.abs(dx - s.x) * 2 + (rot === 0 ? 1 : 0); }
    this.w.buildings.set(id, b);
    this.stampB(b, id);
    this.residents.set(id, []); this.workers.set(id, []);
    this.bySettlement[s.id].push(b);
    return b;
  }

  private remove(b: Building) {
    this.stampB(b, 0);
    this.w.buildings.delete(b.id);
    for (const id of this.residents.get(b.id) ?? []) { const c = this.w.citizens.get(id); if (c) c.home = 0; }
    for (const id of this.workers.get(b.id) ?? []) { const c = this.w.citizens.get(id); if (c) { c.work = 0; c.job = ''; } }
    this.residents.delete(b.id); this.workers.delete(b.id);
    const list = this.bySettlement[b.sid]; const i = list.indexOf(b); if (i >= 0) list.splice(i, 1);
  }

  /** Farmland and outdated houses may give way to something the settlement needs more. */
  private replaceable(id: number, s: Settlement, kind: Kind): number {
    const b = this.w.buildings.get(id);
    if (!b || b.sid !== s.id || b.t1 > this.w.m) return -1;
    if (kind.place === 'out' || kind.place === 'water' || kind.place === 'edge') return -1;
    const k = KIND[b.kind];
    if ((b.kind === 'field' || b.kind === 'pasture' || b.kind === 'orchard') && s.food > s.pop * 2) { const dx = b.x - s.x, dz = b.z - s.z; return s.era >= 3 && dx * dx + dz * dz < s.r * s.r * 0.6 ? 0.2 : 2; }
    if (k.cat === 'home' && k.to < s.era - (s.era >= 4 ? 0 : 1)) return 1.2;
    if ((b.kind === 'barn' || b.kind === 'workshop' || b.kind === 'inn') && k.to < s.era - 1) return 1.5;
    return -1;
  }

  private findSite(kind: Kind, s: Settlement, renew: boolean): { x: number; z: number; w: number; d: number; rot: number; clear: number[] } | null {
    const { flat, h, biome, wood } = this.terrain;
    const { roads } = this.w;
    const out = kind.place === 'out', water = kind.place === 'water', hill = kind.place === 'hill';
    const loose = out || water || hill;
    const R = Math.min(42, out ? s.r + 14 : loose ? s.r + 16 : s.r + 1);
    const inner = out ? s.r * 0.72 : 0;
    let best = 1e9, res: ReturnType<Sim['findSite']> = null;
    const size = kind.sizes[this.rng.int(kind.sizes.length)];
    const salt = this.rng.int(1 << 20);
    for (let rot = 0; rot < 4; rot++) {
      const w = rot & 1 ? size[1] : size[0], d = rot & 1 ? size[0] : size[1];
      for (let z = Math.max(1, s.z - R); z <= Math.min(N - d - 2, s.z + R); z++) for (let x = Math.max(1, s.x - R); x <= Math.min(N - w - 2, s.x + R); x++) {
        const i0 = tidx(x, z);
        if (this.owner[i0] !== s.id) continue;
        if (!renew && (this.occ[i0] || this.occ[tidx(x + w - 1, z + d - 1)])) continue;
        if (roads[i0] || (!flat[i0] && !water)) continue;
        const [dx, dz] = doorTile({ x, z, w, d, rot });
        if (!inMap(dx, dz)) continue;
        const di = tidx(dx, dz);
        if (!loose && !this.street[di]) continue;
        if (this.occ[di] || biome[di] === Biome.Water) continue;
        const cx = x + w / 2 - s.x, cz = z + d / 2 - s.z;
        const dist = Math.sqrt(cx * cx + cz * cz);
        if (dist > R || dist < inner) continue;
        let ok = true, lo = 99, hi = -99, pen = 0, treeN = 0;
        let clear: number[] | null = null;
        for (let zz = z; ok && zz < z + d; zz++) for (let xx = x; xx < x + w; xx++) {
          const i = tidx(xx, zz);
          if (roads[i] || (this.street[i] && !loose) || (loose && this.street[i] && dist < s.r + 4)) { ok = false; break; }
          if (!(flat[i] || (water && biome[i] === Biome.Sand))) { ok = false; break; }
          const o = this.occ[i];
          if (o) {
            if (!renew) { ok = false; break; }
            if (!clear) clear = [];
            if (!clear.includes(o)) { const c = this.replaceable(o, s, kind); if (c < 0) { ok = false; break; } clear.push(o); pen += c; }
          }
          const c = h[zz * (N + 1) + xx], e = h[(zz + 1) * (N + 1) + xx + 1];
          lo = Math.min(lo, c, e); hi = Math.max(hi, c, e);
          if (wood[i]) treeN++;
        }
        if (!ok || hi - lo > (out ? 1 : 0.5)) continue;
        let score = hash01(salt, x, z, rot) * 2.2 + pen * 3;
        if (water) {
          // The side opposite the door must touch water.
          const bx = rot === 1 ? x - 1 : rot === 3 ? x + w : x + (w >> 1), bz = rot === 0 ? z - 1 : rot === 2 ? z + d : z + (d >> 1);
          if (!inMap(bx, bz) || biome[tidx(bx, bz)] !== Biome.Water) continue;
          score += dist * 0.4;
        } else if (kind.place === 'center') score += dist * 0.62;
        else if (kind.place === 'near') score += dist * 0.36;
        else if (kind.place === 'any') score += dist * 0.15;
        else if (kind.place === 'edge') score += Math.abs(dist - s.r * 0.85) * 0.5;
        else if (hill) score += dist * 0.12 - heightAt(h, x + w / 2, z + d / 2) * 1.6;
        else if (kind.id === 'lumber') {
          let near = 0;
          for (let a = -4; a <= 7; a += 2) for (let b = -4; b <= 7; b += 2) if (inMap(x + b, z + a) && wood[tidx(x + b, z + a)]) near++;
          score += dist * 0.25 - near * 0.7;
        } else if (kind.id === 'quarry') {
          score += dist * 0.1 - lo * 1.4;
        } else score += dist * 0.42 + treeN * 0.35;
        // Neighbours make a street: reward touching what is already there.
        if (!loose) {
          const l = tidx(x - 1, z), r = tidx(x + w, z), u = tidx(x, z - 1), dn = tidx(x, z + d);
          if (this.occ[l]) score -= 0.9; if (this.occ[r]) score -= 0.9; if (this.occ[u]) score -= 0.5; if (this.occ[dn]) score -= 0.5;
          if (roads[di]) score -= 1.6;
        }
        if (score < best) { best = score; res = { x, z, w, d, rot, clear: clear ?? [] }; }
      }
    }
    return res;
  }

  private stepCost = (a: number, b: number): number => {
    const { h, biome, flat, wood } = this.terrain;
    if (this.occ[b]) return -1;
    const r = this.w.roads[b];
    if (r) return 0.55;
    if (biome[b] === Biome.Water) return 5.5;
    const ha = heightAt(h, (a % N) + 0.5, ((a / N) | 0) + 0.5), hb = heightAt(h, (b % N) + 0.5, ((b / N) | 0) + 0.5);
    const dh = Math.abs(ha - hb);
    if (dh > 0.8) return -1;
    return (this.street[b] ? 0.8 : flat[b] ? 1.7 : 2.6) + dh * 5 + (wood[b] ? 0.6 : 0);
  };

  /** Lays a road along a path. Returns the number of new bridge tiles. */
  private layRoad(path: number[], level: number): number {
    let bridge = 0;
    const { roads } = this.w;
    for (const i of path) {
      if (this.occ[i]) continue;
      if (this.terrain.biome[i] === Biome.Water) { if (!roads[i]) bridge++; roads[i] = Math.max(level, roads[i] & 7) | ROAD_BRIDGE; }
      else if ((roads[i] & 7) < level) roads[i] = level;
    }
    return bridge;
  }

  private connect(b: Building, s: Settlement) {
    const [dx, dz] = doorTile(b);
    const lvl = this.roadLevel(s);
    const start = tidx(dx, dz);
    const cat = KIND[b.kind].place;
    const roadLvl = cat === 'out' ? 1 : lvl;
    const p = this.pf.find(start, (i) => this.w.roads[i] > 0 && this.owner[i] === s.id, this.stepCost, 0, 9000);
    if (p) { const n = this.layRoad(p, roadLvl); if (n) this.bridged(n, p, s); }
    if (cat !== 'out' && cat !== 'water' && cat !== 'hill') {
      // Finish the pavement along the whole frontage.
      for (let k = 0; k < (b.rot & 1 ? b.d : b.w); k++) {
        const x = b.rot === 1 ? b.x + b.w : b.rot === 3 ? b.x - 1 : b.x + k;
        const z = b.rot === 0 ? b.z + b.d : b.rot === 2 ? b.z - 1 : b.z + k;
        if (inMap(x, z) && this.street[tidx(x, z)]) this.pave(x, z, lvl);
      }
    }
  }

  private bridged(tiles: number, path: number[], s: Settlement, other?: Settlement) {
    if (tiles < 2) return;
    this.w.bridges++;
    const i = path.find((p) => this.w.roads[p] & ROAD_BRIDGE) ?? path[0];
    const at = { x: i % N, z: (i / N) | 0 };
    const first = this.w.bridges === 1;
    this.ev('bridge', first ? 3 : 2, first ? `The first bridge in the world opened near {s:${s.id}}. People crossed it twice, just to be sure.` : `{s:${s.id}} finished a bridge${other ? ` on the road to {s:${other.id}}` : ' over the water'}.`, at, { s: s.id });
  }

  private build(kind: Kind, s: Settlement, renew = false): Building | null {
    if (s.wood < kind.wood || s.stone < kind.stone || s.goods < kind.goods) return null;
    const key = kind.id + (renew ? '+' : '');
    if ((s.nofit[key] ?? 0) > this.w.m) return null;
    const site = this.findSite(kind, s, renew);
    if (!site) { s.nofit[key] = this.w.m + (kind.place === 'water' || kind.place === 'hill' ? 90 : 14); return null; }
    for (const id of site.clear) { const b = this.w.buildings.get(id); if (b) this.remove(b); }
    s.wood -= kind.wood; s.stone -= kind.stone; s.goods -= kind.goods;
    const b = this.put(kind, s, site.x, site.z, site.w, site.d, site.rot);
    this.connect(b, s);
    return b;
  }

  /* ------------------------------------------------------------------ month */

  /** Advances to month w.m + 1. `regs` are the registrations that take effect in that month, in order. */
  step(regs: readonly Registration[] = []) {
    const { w, rng } = this;
    w.m++;
    this.indexPeople();
    for (const r of regs) this.admit(r);
    this.finishBuildings();
    this.people();
    this.pairs();
    for (const s of w.settlements) if (s.pop > 0) this.settle(s);
    this.housing();
    this.employment();
    this.migration();
    this.roads();
    this.expedition();
    this.weather();
    if (w.m % 12 === 0) {
      let pop = 0, homes = 0;
      for (const s of w.settlements) pop += s.pop;
      for (const b of w.buildings.values()) if (KIND[b.kind].cat === 'home') homes++;
      w.history.push({ y: w.m / 12, pop, homes });
      if (w.history.length > 600) w.history = w.history.filter((_, i) => i % 2 === 0 || i > 300);
      this.prune();
    }
    this.trimEvents();
    w.rng = rng.s;
  }

  /** The citizen a registration will become. Pure: used both by the tick and for people still on their way. */
  newcomer(r: Registration, m: number): Citizen {
    const h = hash(this.w.seed, r.seq, 881);
    const live = this.w.settlements.filter((s) => s.pop > 0);
    let tot = 0; for (const s of live) tot += 14 + s.pop;
    let pick = (h % 9973) / 9973 * tot, sid = live[0]?.id ?? 1;
    for (const s of live) { pick -= 14 + s.pop; if (pick <= 0) { sid = s.id; break; } }
    return {
      id: REG_BASE + r.seq, given: r.name, family: familyName(hash(h, 6)), born: m - (18 + (h % 7)) * 12 - ((h >>> 5) % 12), died: -1,
      look: r.look, traits: r.traits, parents: [], kids: [], partner: 0, friends: [], home: 0, work: 0, job: '', sid, reg: r.seq, line: REG_BASE + r.seq, heir: 0, namesake: 0, log: [],
    };
  }

  private admit(r: Registration) {
    const c = this.newcomer(r, this.w.m);
    if (this.w.citizens.has(c.id)) return;
    this.w.citizens.set(c.id, c);
    this.w.regSeq = Math.max(this.w.regSeq, r.seq); this.w.regCount++;
    const s = this.w.settlements[c.sid - 1];
    s.pop++;
    this.log(c, `Arrived from far away and settled in {s:${s.id}}`, true, this.w.m);
    this.ev('arrival', 2, `{c:${c.id}} arrived from far away and settled in {s:${s.id}}.`, s, { c: c.id, s: s.id }, this.w.m);
  }

  private finishBuildings() {
    const { w } = this;
    for (const b of w.buildings.values()) {
      if (b.t1 < w.m || b.t1 >= w.m + 1) continue;
      const k = KIND[b.kind], s = w.settlements[b.sid - 1], at = { x: b.x + b.w / 2, z: b.z + b.d / 2 };
      if (b.kind === 'plaza') continue;
      const same = this.bySettlement[s.id].filter((o) => o.kind === b.kind).length;
      if (['shop', 'inn', 'cafe', 'department', 'factory'].includes(b.kind) && !b.name) {
        let owner: Citizen | undefined;
        for (const c of w.citizens.values()) {
          if (c.died >= 0 || c.sid !== s.id || w.m - c.born < 22 * 12 || w.m - c.born > 60 * 12) continue;
          const fit = (c.traits.includes(BOLD) || c.traits.includes(SOCIABLE) || c.traits.includes(HARD) ? 0.05 : 0.02) + (c.work ? 0 : 0.05) + (c.reg ? 0.08 : 0);
          if (this.rng.chance(fit)) { owner = c; break; }
        }
        b.name = businessName(b.kind, owner?.family ?? familyName(b.seed), b.seed);
        if (owner) {
          this.quit(owner); owner.work = b.id; owner.job = k.job!; this.workers.get(b.id)!.push(owner.id);
          this.log(owner, `Opened ${b.name}`, true, b.t1);
          this.ev('business', this.impOf(owner, same === 1 || b.kind === 'factory' ? 2 : 1), `{c:${owner.id}} opened {b:${b.id}|${b.name}} in {s:${s.id}}.`, at, { c: owner.id, b: b.id, s: s.id }, b.t1);
          continue;
        }
      }
      if (k.notable && same === 1) {
        const worldFirst = ![...w.buildings.values()].some((o) => o.kind === b.kind && o.id !== b.id);
        this.ev('building', worldFirst && ['market', 'temple', 'school', 'harbour', 'lighthouse', 'factory', 'library', 'museum', 'observatory', 'turbine', 'clinic'].includes(b.kind) ? 3 : 2, `{s:${s.id}} completed its first {b:${b.id}|${k.name}}${worldFirst ? ', the first anywhere' : ''}.`, at, { b: b.id, s: s.id }, b.t1);
      } else if (['tower', 'gardentower', 'museum', 'station'].includes(b.kind)) {
        this.ev('building', 1, `A new {b:${b.id}|${k.name}} was finished on ${b.street || 'the edge of town'}, {s:${s.id}}.`, at, { b: b.id, s: s.id }, b.t1);
      }
    }
  }

  private die(c: Citizen, why: string) {
    const { w } = this;
    const t = w.m + this.rng.next();
    c.died = t;
    const s = w.settlements[c.sid - 1], at = this.spot(c), age = Math.floor((t - c.born) / 12);
    s.pop--;
    this.quit(c);
    const p = this.alive(c.partner);
    if (p) { this.log(p, `Said goodbye to {c:${c.id}}`, true, t); p.partner = 0; }
    const res = this.residents.get(c.home); if (res) { const i = res.indexOf(c.id); if (i >= 0) res.splice(i, 1); }
    this.log(c, `Died ${why}, aged ${age}`, true, t);
    // A visitor's line never simply ends: it passes to a descendant, or to a child named in their memory.
    if (c.line && (c.reg || w.citizens.get(c.line)?.heir === c.id)) {
      const root = w.citizens.get(c.line)!;
      const heir = this.findHeir(c);
      if (heir) this.inherit(root, c, heir, t);
      else { root.heir = 0; s.honor.push(root.id); }
    }
    this.ev('death', this.impOf(c, age > 96 ? 2 : 1), `{c:${c.id}} of {s:${s.id}} died ${why} at ${age}${c.kids.length > 2 ? `, leaving ${c.kids.length} children` : ''}.`, at, { c: c.id, s: s.id }, t);
  }

  private findHeir(c: Citizen): Citizen | undefined {
    let gen = c.kids;
    for (let g = 0; g < 3 && gen.length; g++) {
      const live = gen.map((id) => this.alive(id)).filter((x): x is Citizen => !!x && !x.reg && (!x.line || x.line === c.line));
      if (live.length) return live.sort((a, b) => a.born - b.born)[0];
      gen = gen.flatMap((id) => this.w.citizens.get(id)?.kids ?? []);
    }
    return undefined;
  }
  private inherit(root: Citizen, from: Citizen, heir: Citizen, t: number) {
    root.heir = heir.id; heir.line = root.id;
    this.log(heir, `Took up the family story after {c:${from.id}}`, true, t);
    this.log(root, `The line passed to {c:${heir.id}}`, true, t);
  }

  private people() {
    const { w, rng } = this;
    let pop = 0, young = 0;
    for (const s of w.settlements) pop += s.pop;
    for (const c of w.citizens.values()) if (c.died < 0 && w.m - c.born < ADULT) young++;
    // A crowded world has fewer children, but the brake follows the size of the next generation. Following the
    // whole population would let a wave of arrivals stop everyone else's births, and empty the world decades later.
    const crowd = clamp(1.25 - Math.min(pop, young * 4.5) / SOFT_CAP, 0.12, 1);
    for (const c of [...w.citizens.values()]) {
      if (c.died >= 0) continue;
      const s = w.settlements[c.sid - 1];
      const age = w.m - c.born;
      const y = age / 12;
      const care = s.techs.includes('medicine') ? 0.72 : 1;
      const old = y > 60 ? y - 60 : 0;
      let hz = (0.00022 + old * old * 0.0000215) * care + (s.hungry > 2 ? 0.0016 : 0);
      if (y < 2) hz += s.era < 2 ? 0.0012 : 0.0002;
      if (c.reg && y < 60) hz = 0;
      if (y > 104) hz = 0.2;
      if (rng.next() < hz) { this.die(c, y > 62 ? 'peacefully' : s.hungry > 2 ? 'in the hungry months' : y < 16 ? 'of a fever' : rng.chance(0.5) ? 'of an illness' : 'in an accident'); continue; }

      if (age >= ADULT && age < ADULT + 1) this.log(c, 'Came of age', false);
      if (age >= ELDER && c.work && rng.chance(0.06)) { this.log(c, `Retired after years as ${an(c.job)}`, true); this.quit(c); c.job = 'retired'; }

      // Children.
      if (c.partner > c.id && y < 45 && c.home) {
        const p = this.alive(c.partner);
        if (p && w.m - p.born < 47 * 12 && c.kids.length < 5) {
          const last = c.kids.length ? w.citizens.get(c.kids[c.kids.length - 1]) : undefined;
          const space = !last || w.m - last.born > 20;
          const fed = clamp(s.food / Math.max(1, s.pop * 3), 0, 1);
          const want = [0.038, 0.034, 0.03, 0.026, 0.017, 0.013][s.era] * (c.reg || p.reg ? 1.6 : 1) * (c.kids.length > 2 ? 0.45 : 1);
          if (space && rng.chance(want * fed * crowd)) this.birth(c, p, s);
        }
      }
    }
  }

  private birth(a: Citizen, b: Citizen, s: Settlement) {
    const { w, rng } = this;
    const t = w.m + rng.next();
    const parentReg = a.reg ? a : b.reg ? b : a;
    const family = a.reg || b.reg || a.line || b.line || rng.chance(0.6) ? parentReg.family : parentReg === a ? b.family : a.family;
    const kid = this.newCitizen({ sid: s.id, born: t, parents: [a.id, b.id], family, home: a.home });
    // Not after a parent, a sibling or anyone in town, if the list of names allows it.
    const taken = new Set<string>(); for (const c of w.citizens.values()) if (c !== kid && c.died < 0 && c.sid === s.id) taken.add(c.given);
    for (const id of [...a.kids, ...b.kids]) { const c = w.citizens.get(id); if (c) taken.add(c.given); }
    for (let k = 1; k < 24 && taken.has(kid.given); k++) kid.given = givenName(hash(w.seed, kid.id, 71, k));
    // Children take after their parents.
    const pa = rng.chance(0.5) ? a : b;
    kid.look.skin = pa.look.skin; kid.look.hairColor = (rng.chance(0.5) ? a : b).look.hairColor;
    if (rng.chance(0.4) && pa.traits.length) kid.traits[0] = pa.traits[0];
    kid.traits = kid.traits.filter((v, i, arr) => arr.indexOf(v) === i);
    a.kids.push(kid.id); b.kids.push(kid.id);
    s.pop++; w.bornTotal++;
    this.residents.get(a.home)?.push(kid.id);
    this.log(kid, `Born in {s:${s.id}} to {c:${a.id}} and {c:${b.id}}`, true, t);
    this.log(a, `Welcomed {c:${kid.id}}`, true, t); this.log(b, `Welcomed {c:${kid.id}}`, true, t);
    const at = this.spot(a);
    if (s.honor.length && !a.line && !b.line) {
      const root = w.citizens.get(s.honor.shift()!);
      if (root) {
        root.heir = kid.id; kid.line = root.id; kid.namesake = root.id;
        this.log(kid, `Named in memory of {c:${root.id}}`, true, t);
        this.log(root, `A newborn, {c:${kid.id}}, was named in their memory`, true, t);
        this.ev('heir', 2, `{c:${a.id}} and {c:${b.id}} named their newborn in memory of {c:${root.id}}.`, at, { c: kid.id, s: s.id }, t);
        return;
      }
    }
    this.ev('birth', this.impOf(parentReg), w.bornTotal === 1 ? `{c:${kid.id}} was born, the first child of this world.` : `{c:${kid.id}} was born to {c:${a.id}} and {c:${b.id}}.`, at, { c: kid.id, s: s.id }, t);
    if (w.bornTotal === 1) w.events[w.events.length - 1].imp = 3;
  }

  private pairs() {
    const { w, rng } = this;
    const singles: Citizen[][] = [], all: Citizen[][] = [];
    for (const c of w.citizens.values()) {
      if (c.died >= 0) continue;
      (all[c.sid] ??= []).push(c);
      const y = (w.m - c.born) / 12;
      if (!c.partner && y > 18 && y < 58) (singles[c.sid] ??= []).push(c);
    }
    for (const s of w.settlements) {
      const l = singles[s.id] ?? [];
      for (const a of l) {
        if (a.partner || !rng.chance(a.reg ? 0.045 : 0.03)) continue;
        for (let k = 0; k < 5; k++) {
          const b = rng.pick(l);
          if (b === a || b.partner || Math.abs(a.born - b.born) > 9 * 12) continue;
          if (a.parents.some((p) => b.parents.includes(p)) || a.kids.includes(b.id) || b.kids.includes(a.id)) continue;
          a.partner = b.id; b.partner = a.id;
          const t = w.m + rng.next();
          // Many couples pick a new name together, which keeps a small world from ending up with five surnames.
          const chose = !a.reg && !b.reg && !a.line && !b.line && rng.chance(0.5);
          if (chose) a.family = b.family = familyName(hash(w.seed, a.id, b.id, 88));
          const and = chose ? `. Together they chose the name ${a.family}` : ''; this.log(a, `Married {c:${b.id}}${and}`, true, t); this.log(b, `Married {c:${a.id}}${and}`, true, t);
          this.ev('wedding', a.reg || b.reg ? 2 : 1, `{c:${a.id}} and {c:${b.id}} were married in {s:${s.id}}.`, s, { c: a.reg ? a.id : b.reg ? b.id : a.id, s: s.id }, t);
          break;
        }
      }
      // Friendships start where lives overlap: at work or next door.
      const p = all[s.id] ?? [];
      const tries = 1 + Math.floor(p.length / 40);
      for (let k = 0; k < tries && p.length > 4; k++) {
        const a = rng.pick(p);
        const pool = (a.work && this.workers.get(a.work)) || (a.home && this.residents.get(a.home)) || null;
        const b = pool && pool.length > 1 && rng.chance(0.7) ? this.alive(rng.pick(pool)) : rng.pick(p);
        if (!b || b === a || b.id === a.partner || a.friends.includes(b.id) || Math.abs(a.born - b.born) > 15 * 12) continue;
        const cap = a.traits.includes(GENTLE) || a.traits.includes(SOCIABLE) ? 6 : 4;
        if (a.friends.length >= cap || b.friends.length >= 6) continue;
        a.friends.push(b.id); b.friends.push(a.id);
        if (a.reg || rng.chance(0.3)) this.log(a, `Became friends with {c:${b.id}}`);
        if (b.reg || rng.chance(0.3)) this.log(b, `Became friends with {c:${a.id}}`);
      }
    }
  }

  private quit(c: Citizen) {
    if (!c.work) return;
    const l = this.workers.get(c.work); if (l) { const i = l.indexOf(c.id); if (i >= 0) l.splice(i, 1); }
    c.work = 0; c.job = '';
  }

  private household(c: Citizen): Citizen[] {
    const out = [c]; const p = this.alive(c.partner); if (p) out.push(p);
    for (const id of new Set([...c.kids, ...(p?.kids ?? [])])) { const k = this.alive(id); if (k && this.w.m - k.born < 20 * 12 && !k.partner && k.sid === c.sid && (!k.home || k.home === c.home || k.home === p?.home)) out.push(k); }
    return out;
  }
  private moveTo(group: Citizen[], b: Building) {
    for (const c of group) {
      const old = this.residents.get(c.home); if (old) { const i = old.indexOf(c.id); if (i >= 0) old.splice(i, 1); }
      c.home = b.id; this.residents.get(b.id)!.push(c.id);
    }
  }

  private housing() {
    const { w, rng } = this;
    const free: Building[][] = [];
    for (const b of w.buildings.values()) {
      const k = KIND[b.kind];
      if (k.beds && b.t1 <= w.m + 1 && this.residents.get(b.id)!.length < k.beds) (free[b.sid] ??= []).push(b);
    }
    for (const c of w.citizens.values()) {
      if (c.died >= 0 || w.m - c.born < 17 * 12) continue;
      const p = this.alive(c.partner);
      const apart = p && p.home !== c.home;
      const over = c.home && this.residents.get(c.home)!.length > (KIND[w.buildings.get(c.home)!.kind].beds ?? 0);
      const nest = p && p.id > c.id && c.home && c.parents.some((q) => this.alive(q)?.home === c.home);
      const upgrade = c.home && rng.chance(0.004) && KIND[w.buildings.get(c.home)!.kind].to < w.settlements[c.sid - 1].era;
      if (c.home && !apart && !over && !nest && !upgrade) continue;
      const list = free[c.sid]; if (!list) continue;
      const group = this.household(c);
      let best: Building | null = null, bs = -1e9;
      for (let k = 0; k < Math.min(8, list.length); k++) {
        const b = list.length <= 8 ? list[k] : rng.pick(list);
        const room = KIND[b.kind].beds! - this.residents.get(b.id)!.length;
        if (room < group.length || b.id === c.home) continue;
        const sc = KIND[b.kind].from * 2 + (c.friends.some((f) => this.w.citizens.get(f)?.home === b.id) ? 3 : 0) + rng.next();
        if (sc > bs) { bs = sc; best = b; }
      }
      if (!best) continue;
      const had = c.home;
      this.moveTo(group, best);
      const addr = `${this.place(best)}`, t = w.m + rng.next();
      for (const g of group) if (w.m - g.born > 6 * 12) this.log(g, `Moved into ${an(addr)}`, false, t);
      if (group.length > 2 && !had || c.reg || p?.reg) this.ev('home', this.impOf(c.reg ? c : p?.reg ? p : c), `${group.length > 2 ? `The ${c.family} family` : `{c:${c.id}}`} moved into ${an(addr).split(' ')[0]} {b:${best.id}|${addr}} in {s:${c.sid}}.`, { x: best.x, z: best.z }, { c: c.id, b: best.id, s: c.sid }, t);
    }
  }

  private employment() {
    const { w, rng } = this;
    const open: Building[][] = [];
    const building: number[] = [];
    for (const b of w.buildings.values()) {
      const k = KIND[b.kind];
      if (b.t1 > w.m) { building[b.sid] = (building[b.sid] ?? 0) + 1; continue; }
      if (k.jobs && this.workers.get(b.id)!.length < k.jobs) (open[b.sid] ??= []).push(b);
    }
    const crew: number[] = [];
    for (const c of w.citizens.values()) if (c.died < 0 && c.job === 'builder') { if (building[c.sid]) crew[c.sid] = (crew[c.sid] ?? 0) + 1; else c.job = ''; }
    for (const c of w.citizens.values()) {
      if (c.died >= 0) continue;
      const age = w.m - c.born;
      if (age < ADULT) { c.job = age < 5 * 12 ? '' : 'pupil'; continue; }
      if (c.job === 'pupil') c.job = '';
      if (age > ELDER && !c.work) { c.job = 'retired'; continue; }
      if (c.work) { if (c.traits.includes(RESTLESS) && rng.chance(0.006)) this.quit(c); else continue; }
      const s = w.settlements[c.sid - 1];
      const list = open[c.sid];
      if (list?.length && rng.chance(0.5)) {
        const short = s.food < s.pop * 3;
        let best: Building | null = null, bs = -1;
        for (let k = 0; k < 4; k++) {
          const b = rng.pick(list), kd = KIND[b.kind];
          if (this.workers.get(b.id)!.length >= kd.jobs!) continue;
          const sc = rng.next() + (short && kd.cat === 'food' ? 2 : 0) + (kd.cat === 'food' && c.traits.includes(T('green-fingered')) ? 0.8 : 0) + (kd.cat === 'civic' && c.traits.includes(CURIOUS) ? 0.6 : 0);
          if (sc > bs) { bs = sc; best = b; }
        }
        if (best) {
          c.work = best.id; c.job = KIND[best.kind].job!; this.workers.get(best.id)!.push(c.id);
          this.log(c, `Became ${an(c.job)}${best.name ? ` at ${best.name}` : ''}`, !!c.reg);
          continue;
        }
      }
      if (!c.job || c.job === 'forager') {
        if (building[c.sid] && (crew[c.sid] ?? 0) < 3 + s.pop * 0.05) { c.job = 'builder'; crew[c.sid] = (crew[c.sid] ?? 0) + 1; }
        else c.job = 'forager';
      }
    }
  }

  private migration() {
    const { w, rng } = this;
    if (w.settlements.length < 2 || w.m % 3) return;
    const live = w.settlements.filter((s) => s.pop > 0);
    for (const c of w.citizens.values()) {
      const y = (w.m - c.born) / 12;
      if (c.died >= 0 || y < 18 || y > 50 || c.traits.includes(STUBBORN)) continue;
      if (!rng.chance((!c.home ? 0.12 : 0.004) + (c.traits.includes(RESTLESS) ? 0.003 : 0))) continue;
      const from = w.settlements[c.sid - 1];
      // Bigger places pull harder.
      const a = rng.pick(live), z = rng.pick(live);
      const to = a.pop + a.era * 60 > z.pop + z.era * 60 ? a : z;
      if (to === from || from.pop < 20 || to.hungry || (!from.linked && !to.linked)) continue;
      const group = this.household(c);
      for (const g of group) {
        const old = this.residents.get(g.home); if (old) { const i = old.indexOf(g.id); if (i >= 0) old.splice(i, 1); }
        this.quit(g); g.home = 0; g.sid = to.id; from.pop--; to.pop++;
        this.log(g, `Left {s:${from.id}} for {s:${to.id}}`, true);
      }
      if (c.reg) this.ev('home', 2, `{c:${c.id}} packed up and moved to {s:${to.id}}.`, to, { c: c.id, s: to.id });
    }
  }

  /* ------------------------------------------------------------------ settlements */

  private settle(s: Settlement) {
    const { w } = this;
    const list = this.bySettlement[s.id];
    const season = seasonOf(w.m);
    const cnt: Record<string, number> = {};
    let beds = 0, jobs = 0, active = 0, foodJobs = 0, schools = 0;
    for (const b of list) {
      const k = KIND[b.kind];
      cnt[b.kind] = (cnt[b.kind] ?? 0) + 1;
      beds += k.beds ?? 0; jobs += k.jobs ?? 0;
      if (b.t1 > w.m) { active++; continue; }
      if (k.cat === 'food') foodJobs += k.jobs ?? 0;
      if (b.kind === 'school' || b.kind === 'library' || b.kind === 'observatory' || b.kind === 'museum') schools++;
      const n = this.workers.get(b.id)!.length;
      const boost = 1 + s.era * 0.55;
      if (k.cat === 'food') s.food += n * boost * (b.kind === 'fishery' ? 3.6 : b.kind === 'greenhouse' ? 7 : season === 0 ? 0.6 : season === 3 ? 8.2 : 4.4);
      else if (k.cat === 'wood') s.wood += n * 2.2 * boost;
      else if (k.cat === 'stone') s.stone += n * 1.9 * boost;
      else if (k.cat === 'goods') s.goods += n * (b.kind === 'factory' ? 1.5 : 1.1);
      else if (b.kind === 'office' || b.kind === 'warehouse') { s.goods += n * 0.35; s.stone += n * 0.4; s.wood += n * 0.2; }
    }
    // Everyone gathers a little.
    s.food += s.pop * (season === 0 ? 0.35 : 0.75) * (s.era === 0 ? 1.45 : s.era === 1 ? 0.75 : 0.35);
    s.wood += 2 + s.pop * 0.12; s.stone += 0.3 + s.pop * 0.05;
    s.food -= s.pop;
    // Connected settlements share what they have.
    if (s.linked) for (const o of w.settlements) if (o !== s && o.linked && o.food > o.pop * 6 && s.food < s.pop * 3) { const g = Math.min(s.pop * 2, (o.food - o.pop * 5) * 0.5); o.food -= g; s.food += g; }
    const cap = s.pop * 13 + 60;
    s.food = Math.min(s.food, cap); s.wood = Math.min(s.wood, 160 + s.pop * 1.6); s.stone = Math.min(s.stone, 160 + s.pop * 1.8); s.goods = Math.min(s.goods, 90 + s.pop * 1.2);
    if (s.food < 0) {
      s.food = 0; s.hungry++;
      if (s.hungry === 3) this.ev('hardship', 2, `Stores ran empty in {s:${s.id}}. A hungry season followed.`, s, { s: s.id });
    } else s.hungry = Math.max(0, s.hungry - 1);

    // Knowledge.
    s.know += (0.10 + Math.sqrt(s.pop) * 0.082) * (1 + schools * 0.3) * (s.hungry ? 0.4 : 1);
    if (s.linked) for (const o of w.settlements) if (o !== s && o.techs.length > s.techs.length) { s.know += Math.sqrt(s.pop) * 0.14; break; }
    for (const t of TECHS) {
      if (s.techs.includes(t.id) || !t.needs.every((q) => s.techs.includes(q)) || (t.minPop ?? 0) > s.pop) continue;
      if (t.from && !(cnt[t.from] > 0)) continue;
      if (s.know < t.cost) break;
      s.know -= t.cost * 0.55; s.techs.push(t.id);
      if (!w.techs.some((q) => q.id === t.id)) {
        w.techs.push({ id: t.id, t: w.m, sid: s.id });
        this.ev('tech', 3, `${t.name}. In {s:${s.id}}, people ${t.line}.`, s, { s: s.id });
      }
      break;
    }

    // Era.
    const nxt = ERA_RULES[s.era + 1];
    if (nxt && s.pop >= nxt.pop && nxt.techs.every((q) => s.techs.includes(q)) && nxt.built.every((q) => list.some((b) => b.kind === q && b.t1 <= w.m))) {
      s.era++;
      const firstEver = !w.settlements.some((o) => o !== s && o.era >= s.era);
      this.ev('era', firstEver ? 3 : 2, firstEver ? `The ${ERAS[s.era].name.toLowerCase()} began in {s:${s.id}}.` : `{s:${s.id}} grew into a proper ${ERAS[s.era].settlement}.`, s, { s: s.id });
    }
    for (const mark of [25, 50, 100, 200, 300, 400, 500, 750, 1000]) if (s.pop >= mark && s.milestone < mark) {
      s.milestone = mark;
      if (mark >= 50) this.ev('population', mark >= 300 ? 3 : 2, `{s:${s.id}} is now home to ${mark} people.`, s, { s: s.id });
    }

    this.plan(s, cnt, beds, jobs, foodJobs, active, list);
  }

  private plan(s: Settlement, cnt: Record<string, number>, beds: number, jobs: number, foodJobs: number, active: number, list: Building[]) {
    const { w, rng } = this;
    const max = 1 + Math.floor(s.pop / 48);
    if (active >= max) return;
    const has = (k: Kind) => (!k.tech || s.techs.includes(k.tech)) && k.from <= s.era && k.to >= s.era;
    const wants: [number, Kind, boolean][] = [];
    const need = s.pop + Math.max(4, s.pop * (s.era >= 3 ? 0.12 : 0.1)) - beds;
    if (need > 0) {
      const opts = KINDS.filter((k) => k.cat === 'home' && has(k));
      if (opts.length) {
        // Pressure for space decides between spreading out and building up.
        const dense = opts.filter((k) => k.place === 'center' || (k.beds ?? 0) >= 20);
        const k = dense.length && rng.chance(0.42 + Math.min(0.2, s.r / 160)) ? rng.pick(dense) : rng.pick(opts.filter((o) => o.id !== 'villa' || rng.chance(0.4)));
        if (k) wants.push([5 + need / 6, k, s.era >= 3 || (s.era >= 2 && rng.chance(0.55))]);
      }
    }
    const adults = s.pop * 0.6;
    const feeds = 4.6 * (1 + s.era * 0.55);
    if (foodJobs * feeds * 0.62 < s.pop * 1.05 + 6 || s.food < s.pop * 3) {
      const opts = KINDS.filter((k) => k.cat === 'food' && has(k) && k.id !== 'windmill' && k.id !== 'barn' && (k.id !== 'fishery' || (cnt.fishery ?? 0) < 3));
      if (opts.length) wants.push([s.food < s.pop * 3 ? 8 : 4.2, rng.chance(0.5) && has(KIND.field) ? KIND.field : rng.pick(opts), false]);
    }
    if (has(KIND.barn) && (cnt.barn ?? 0) < (cnt.field ?? 0) / 3.2) wants.push([2.6, KIND.barn, false]);
    if (has(KIND.lumber) && (cnt.lumber ?? 0) < 1 + s.pop / 260 && s.pop > 11) wants.push([cnt.lumber ? 2 : 6, KIND.lumber, false]);
    if (has(KIND.quarry) && (cnt.quarry ?? 0) < 1 + Math.floor(s.pop / 280) && s.pop > 15) wants.push([cnt.quarry ? 2 : 5, KIND.quarry, false]);
    if (has(KIND.workshop) && (cnt.workshop ?? 0) < Math.max(1, s.pop / 42)) wants.push([3.4, KIND.workshop, false]);
    if (has(KIND.factory) && (cnt.factory ?? 0) < 1 + Math.floor(s.pop / 190)) wants.push([cnt.factory ? 3 : 7, KIND.factory, false]);
    for (const k of KINDS) {
      if (!k.per || !has(k)) continue;
      const have = cnt[k.id] ?? 0;
      if (s.pop >= (k.min ?? 0) && have < Math.max(k.min || k.notable ? 1 : 0, Math.floor(s.pop / k.per))) wants.push([(have ? 2.2 : 3.8) + rng.next(), k, s.era >= 3]);
    }
    if (jobs < adults * 0.92) {
      const opts = KINDS.filter((k) => k.cat === 'trade' && k.jobs && has(k) && k.id !== 'harbour' && k.id !== 'department' && k.id !== 'market');
      if (opts.length) wants.push([3 + (adults - jobs) / 20, rng.pick(opts), true]);
    }
    wants.sort((a, b) => b[0] - a[0]);
    for (const [score, k, renew] of wants.slice(0, 5)) {
      if (s.wood < k.wood || s.stone < k.stone || s.goods < k.goods) { if (score > 6) return; continue; }
      const b = this.build(k, s, renew) ?? this.build(k, s, true);
      if (b) {
        if (k.cat === 'home') this.quarter(s, b);
        return;
      }
      if (k.place !== 'water' && k.place !== 'hill' && s.r < 36) { s.r += 1; s.nofit = {}; return; }
    }
    // Nothing pressing: renew something from an earlier age.
    if (s.era >= 1 && rng.chance(0.3 + s.pop / 900)) {
      const old = list.filter((b) => KIND[b.kind].cat === 'home' && KIND[b.kind].to < s.era && b.t1 < w.m && !(b.era === 2 && s.era >= 4 && b.seed % 3 === 0));
      if (old.length) {
        old.sort((a, b) => (a.x - s.x) * (a.x - s.x) + (a.z - s.z) * (a.z - s.z) - ((b.x - s.x) * (b.x - s.x) + (b.z - s.z) * (b.z - s.z)));
        const b = old[Math.min(old.length - 1, rng.int(5))];
        const fw = b.rot & 1 ? b.d : b.w, fd = b.rot & 1 ? b.w : b.d;
        const opts = KINDS.filter((k) => k.cat === 'home' && has(k) && k.sizes.some(([a, c]) => a === fw && c === fd));
        const k = opts.length ? rng.pick(opts) : null;
        if (k && s.wood >= k.wood && s.stone >= k.stone && s.goods >= k.goods) {
          s.wood -= k.wood; s.stone -= k.stone; s.goods -= k.goods;
          b.kind = k.id; b.era = s.era; b.seed = hash(b.seed, w.m) % 100000; b.t0 = w.m + rng.next(); b.t1 = b.t0 + k.months;
          for (const id of this.residents.get(b.id)!) { const c = this.w.citizens.get(id)!; if (c.reg) this.log(c, `Watched the old house be rebuilt as ${an(k.name)}`); }
        }
      }
    }
  }

  private quarter(s: Settlement, b: Building) {
    const dx = b.x - s.x, dz = b.z - s.z;
    if (dx * dx + dz * dz < 12 * 12 || s.pop < 60) return;
    const q = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 2) : dz > 0 ? 4 : 8;
    if (s.quarters & q) return;
    s.quarters |= q;
    this.ev('quarter', 2, `The first homes went up around {b:${b.id}|${b.street || 'the fields'}}, a new neighbourhood of {s:${s.id}}.`, b, { s: s.id, b: b.id }, b.t0);
  }

  private roads() {
    const { w, rng } = this;
    const { roads } = w;
    // Link settlements that have grown enough to miss each other.
    if (w.m % 6 === 0) for (const s of w.settlements) {
      if (s.linked || s.pop < 24 || w.settlements.length < 2) continue;
      const others = w.settlements.filter((o) => o !== s && o.pop > 0).sort((a, b) => (a.x - s.x) ** 2 + (a.z - s.z) ** 2 - ((b.x - s.x) ** 2 + (b.z - s.z) ** 2));
      const o = s.mother ? w.settlements[s.mother - 1] : others[0];
      const p = this.pf.find(tidx(s.x - 3, s.z - 3), tidx(o.x - 3, o.z - 3), this.stepCost, 0.55, 60000);
      if (!p) continue;
      s.linked = true; o.linked = true;
      const n = this.layRoad(p, Math.max(1, Math.min(2, this.roadLevel(s))));
      if (n) this.bridged(n, p, s, o);
      this.ev('road', 2, `A road now joins {s:${s.id}} and {s:${o.id}}, ${p.length} paces from square to square.`, { x: p[p.length >> 1] % N, z: (p[p.length >> 1] / N) | 0 }, { s: s.id });
    }
    // Resurface and complete the street grid a few tiles at a time.
    for (const s of w.settlements) {
      if (!s.pop) continue;
      const lvl = this.roadLevel(s), tries = 40 + s.pop;
      const R = s.r + 6;
      for (let k = 0; k < tries; k++) {
        const x = s.x - R + rng.int(R * 2 + 1), z = s.z - R + rng.int(R * 2 + 1);
        if (!inMap(x, z) || x < 1 || z < 1 || x > N - 2 || z > N - 2) continue;
        const i = tidx(x, z), r = roads[i];
        if (this.owner[i] !== s.id) continue;
        if (r) { if ((r & 7) < lvl && this.street[i]) roads[i] = (r & ROAD_BRIDGE) | lvl; continue; }
        if (this.street[i] && !this.occ[i]) {
          const l = roads[i - 1] ? 1 : 0, q = roads[i + 1] ? 1 : 0, u = roads[i - N] ? 1 : 0, d = roads[i + N] ? 1 : 0;
          const near = this.occ[i - 1] || this.occ[i + 1] || this.occ[i - N] || this.occ[i + N];
          if (l + q + u + d >= 1 && near && KIND[w.buildings.get(near)!.kind].place !== 'out') roads[i] = lvl;
        }
      }
    }
  }

  private expedition() {
    const { w, rng } = this;
    if (w.settlements.length >= MAX_SETTLEMENTS || w.m % 4 || w.m < 14 * 12) return;
    const last = w.settlements[w.settlements.length - 1];
    if (w.m - last.founded < 9 * 12) return;
    for (const s of w.settlements) {
      if (s.pop < 52 || !rng.chance(0.05)) continue;
      const at = this.bestSite(false, s);
      if (!at) return;
      const party: Citizen[] = [];
      for (const c of w.citizens.values()) {
        const y = (w.m - c.born) / 12;
        if (c.died >= 0 || c.sid !== s.id || y < 19 || y > 40 || party.includes(c) || c.traits.includes(STUBBORN)) continue;
        if (c.reg) continue;
        if (rng.chance(c.traits.includes(BOLD) || c.traits.includes(RESTLESS) ? 0.5 : 0.12)) party.push(...this.household(c).filter((g) => !party.includes(g)));
        if (party.length >= 11) break;
      }
      if (party.length < 6) continue;
      const n = this.found(at[0], at[1], s);
      n.food = party.length * 9; n.wood = 90;
      for (const c of party) {
        const old = this.residents.get(c.home); if (old) { const i = old.indexOf(c.id); if (i >= 0) old.splice(i, 1); }
        this.quit(c); c.home = 0; s.pop--; n.pop++; c.sid = n.id;
        this.log(c, `Set out from {s:${s.id}} and helped found {s:${n.id}}`, true);
      }
      this.ev('founding', 3, `${party.length} people left {s:${s.id}} with borrowed tools and founded {s:${n.id}}.`, n, { s: n.id });
      return;
    }
  }

  private weather() {
    const { w, rng } = this;
    for (let d = 0; d < DAYS_PER_MONTH; d++) {
      const day = w.m * DAYS_PER_MONTH + d, wx = weatherOfDay(w.seed, day), t = w.m + (d + 0.5) / DAYS_PER_MONTH;
      if (wx.kind === 'storm' && wx.power > 0.6) {
        const live = w.settlements.filter((s) => s.pop > 0);
        if (!live.length) continue;
        const s = rng.pick(live);
        const homes = this.bySettlement[s.id].filter((b) => KIND[b.kind].cat === 'home' && b.t1 < w.m && KIND[b.kind].from < 4);
        if (homes.length && rng.chance(0.4)) {
          const b = rng.pick(homes);
          b.t0 = t; b.t1 = t + 1.6;
          this.ev('weather', 2, `Lightning struck ${an(this.place(b)).split(' ')[0]} {b:${b.id}|${this.place(b)}} in {s:${s.id}}. The neighbours began rebuilding the same evening.`, b, { s: s.id, b: b.id }, t);
        } else if (wx.power > 0.88 && !w.events.some((e) => e.kind === 'weather' && e.text.includes('storm') && t - e.t < 10 * 12)) this.ev('weather', 2, `A great storm rolled over {s:${s.id}}. By morning the gutters were full of leaves.`, s, { s: s.id }, t);
      } else if (wx.kind === 'snow' && wx.power > 0.95 && !w.events.some((e) => e.kind === 'weather' && e.text.includes('snow') && t - e.t < 15 * 12)) {
        const s = rng.pick(w.settlements.filter((q) => q.pop > 0)), k = hash(w.seed, w.m) % 4;
        this.ev('weather', 2, [`Heavy snow closed the roads around {s:${s.id}}. Children were delighted.`, `{s:${s.id}} woke to snow up to the windowsills.`, `The deepest snow in years fell on {s:${s.id}}. The bakery gave away bread.`, `Three days of snow shut {s:${s.id}} off from its neighbours.`][k], s, { s: s.id }, t);
      }
    }
  }

  /** Forget the long dead, except visitors and anyone tied to them. */
  private prune() {
    const { w } = this;
    const keep = new Set<number>();
    for (const c of w.citizens.values()) {
      if (c.reg || c.line) { keep.add(c.id); for (const p of c.parents) keep.add(p); for (const k of c.kids) keep.add(k); if (c.partner) keep.add(c.partner); }
      if (c.died < 0) for (const p of c.parents) keep.add(p);
    }
    for (const e of w.events) if (e.c) keep.add(e.c);
    for (const c of [...w.citizens.values()]) if (c.died >= 0 && w.m - c.died > 30 * 12 && !keep.has(c.id)) w.citizens.delete(c.id);
  }

  /** The chronicle is bounded: everyday lines fade first, history stays. */
  private trimEvents() {
    const { w } = this;
    if (w.events.length < 760) return;
    const quota = [0, 160, 240, 260];
    const out = [];
    const sorted = [...w.events].sort((a, b) => b.t - a.t || b.id - a.id);
    for (const e of sorted) if (quota[e.imp]-- > 0) out.push(e);
    w.events = out.reverse();
  }
}

/** Registrations take effect at the next month boundary, with a margin so late network arrivals never rewrite the present. */
export function effectiveMonth(atMs: number, epochMs: number, monthMs: number): number {
  const t = (atMs - epochMs) / monthMs;
  const m = Math.ceil(t);
  return Math.max(1, m - t < 90_000 / monthMs ? m + 1 : m);
}
