/**
 * Where everyone is, at any moment.
 *
 * A person's day is a pure function of (world state, person, day), so nothing has to be broadcast for
 * two visitors to see the same baker cross the same square. The output is a "leg": timed keyframes the
 * renderer interpolates. Legs are chained, each starting where the previous one ends.
 */
import { DAY_SECONDS } from '../shared/time';
import { hash, hash01 } from '../shared/rng';
import { weatherOfDay } from './weather';
import { Biome, N, heightAt, inMap, tidx } from './terrain';
import { KIND, TRAITS, type Trait } from './catalog';
import { PathFinder } from './pathfind';
import { doorTile, type Sim } from './world';
import type { Building, Citizen, Settlement } from './types';

export const enum Pose { Walk, Stand, Sit, Work, Play, Dance, Hidden, Swim }
/** Floats per keyframe: seconds since leg start, x, z, pose, facing. */
export const KF = 5;

export interface Leg {
  id: number;
  /** Days, absolute. */
  t0: number; t1: number;
  k: Float32Array;
  /** What they are doing on the way, and once there. */
  going: string; doing: string;
  /** Seconds after t0 at which they arrive. */
  arrive: number;
  b: number;
}

interface Stop { at: number; b?: Building; x?: number; z?: number; pose: Pose; roam?: number; going: string; doing: string; inside?: boolean }

const OPEN_WALK = new Set(['plaza', 'park', 'market', 'graveyard', 'playground', 'pitch', 'harbour', 'fishery', 'quarry', 'lumber']);
const has = (c: Citizen, t: Trait) => c.traits.includes(TRAITS.indexOf(t));

export const VEHICLE_BASE = 10_000_000;
export const BOAT_BASE = 20_000_000;

export class Agenda {
  private pf = new PathFinder();
  private walk = new Float32Array(N * N);
  private paths = new Map<number, number[] | null>();
  private sites: Building[][] = [];
  private kinds: Record<string, Building[]>[] = [];
  private roadTiles: number[][] = [];
  private plans = new Map<number, { day: number; stops: Stop[] }>();
  private waterSpots: number[] = [];

  constructor(private sim: Sim) { this.refresh(); }

  /** Call after the world has advanced. */
  refresh(sim = this.sim) {
    this.sim = sim;
    const { w, terrain, occ } = sim;
    this.paths.clear(); this.plans.clear();
    this.sites = []; this.kinds = []; this.roadTiles = [];
    for (const s of w.settlements) { this.sites[s.id] = []; this.kinds[s.id] = {}; this.roadTiles[s.id] = []; }
    for (const b of w.buildings.values()) {
      if (b.t1 > w.m + 1) { this.sites[b.sid].push(b); continue; }
      (this.kinds[b.sid][b.kind] ??= []).push(b);
    }
    for (let i = 0; i < N * N; i++) {
      const r = w.roads[i], o = occ[i];
      let c: number;
      if (o) { const k = w.buildings.get(o)!.kind; c = OPEN_WALK.has(k) ? 1.6 : k === 'field' || k === 'orchard' || k === 'pasture' ? 3.2 : -1; }
      else if (r) c = 1;
      else if (terrain.biome[i] === Biome.Water) c = -1;
      else if (terrain.biome[i] === Biome.Rock || terrain.biome[i] === Biome.Snow) c = 5;
      else c = terrain.biome[i] === Biome.Forest ? 3 : 2.3;
      this.walk[i] = c;
      if (r && !(r & 8) && !o) this.roadTiles[sim.owner[i]]?.push(i);
    }
    if (!this.waterSpots.length) for (let z = 2; z < N - 2; z += 2) for (let x = 2; x < N - 2; x += 2) if (this.openWater(tidx(x, z))) this.waterSpots.push(tidx(x, z));
  }

  private openWater(i: number) {
    const b = this.sim.terrain.biome;
    return b[i] === Biome.Water && b[i - 1] === Biome.Water && b[i + 1] === Biome.Water && b[i - N] === Biome.Water && b[i + N] === Biome.Water && !this.sim.w.roads[i];
  }

  /** Always searched from the lower tile to the higher, so the answer never depends on who asked first. */
  private route(from: number, to: number): number[] | null {
    if (from === to) return [from];
    const a = Math.min(from, to), b = Math.max(from, to), key = a * 40000 + b;
    let p = this.paths.get(key);
    if (p === undefined) {
      const { h } = this.sim.terrain;
      p = this.pf.find(a, b, (i, j) => {
        const c = this.walk[j];
        if (c < 0) return j === b ? 1 : -1;
        if (c === 1) return 1;
        const dh = Math.abs(heightAt(h, (i % N) + 0.5, ((i / N) | 0) + 0.5) - heightAt(h, (j % N) + 0.5, ((j / N) | 0) + 0.5));
        return dh > 1.6 ? -1 : c + dh * 2;
      }, 1, 14000);
      if (this.paths.size > 6000) this.paths.clear();
      this.paths.set(key, p);
    }
    return p && from !== a ? [...p].reverse() : p;
  }

  /** Tile path to points on the right-hand pavement. */
  private polyline(path: number[], side: number): number[] {
    const out: number[] = [], { roads } = this.sim.w;
    for (let k = 0; k < path.length; k++) {
      const i = path[k], x = i % N, z = (i / N) | 0;
      const p = k > 0 ? path[k - 1] : i, n = k < path.length - 1 ? path[k + 1] : i;
      const ax = x - (p % N), az = z - ((p / N) | 0), bx = (n % N) - x, bz = ((n / N) | 0) - z;
      let ox = 0, oz = 0;
      if (roads[i]) {
        const straight = ax === bx && az === bz;
        if (ax || az) { ox -= az; oz += ax; }
        if ((bx || bz) && !straight) { ox -= bz; oz += bx; }
        ox *= side; oz *= side;
        if (straight && k % 3 && path.length > 6) continue; // collinear points add nothing
      } else { ox = (hash01(i, 3) - 0.5) * 0.5; oz = (hash01(i, 4) - 0.5) * 0.5; }
      out.push(x + 0.5 + ox, z + 0.5 + oz);
    }
    return out;
  }

  private face(b: Building): [number, number] {
    return b.rot === 0 ? [b.x + b.w / 2, b.z + b.d - 0.12] : b.rot === 1 ? [b.x + b.w - 0.12, b.z + b.d / 2] : b.rot === 2 ? [b.x + b.w / 2, b.z + 0.12] : [b.x + 0.12, b.z + b.d / 2];
  }

  /** A comfortable place to be inside an open-air site. */
  private within(b: Building, h: number): [number, number] {
    const u = hash01(h, 1), v = hash01(h, 2);
    if (b.kind === 'plaza') {
      // Keep clear of the centrepiece.
      const side = h & 3, r = 1.2 + v * 0.55, t = (u - 0.5) * 3.2;
      return side === 0 ? [b.x + 2 + t, b.z + 2 + r] : side === 1 ? [b.x + 2 + t, b.z + 2 - r] : side === 2 ? [b.x + 2 + r, b.z + 2 + t] : [b.x + 2 - r, b.z + 2 + t];
    }
    return [b.x + 0.35 + u * (b.w - 0.7), b.z + 0.35 + v * (b.d - 0.7)];
  }

  private find(s: number, ...ids: string[]): Building[] {
    const out: Building[] = [], k = this.kinds[s];
    if (k) for (const id of ids) if (k[id]) out.push(...k[id]);
    return out;
  }

  private wild(s: Settlement, h: number, far: number): [number, number] {
    const { biome } = this.sim.terrain;
    for (let k = 0; k < 14; k++) {
      const x = s.x + Math.round((hash01(h, k, 1) - 0.5) * 2 * far), z = s.z + Math.round((hash01(h, k, 2) - 0.5) * 2 * far);
      if (!inMap(x, z)) continue;
      const i = tidx(x, z);
      if (this.sim.occ[i] || this.sim.w.roads[i] || biome[i] === Biome.Water || biome[i] >= Biome.Rock) continue;
      if (Math.abs(x - s.x) + Math.abs(z - s.z) < s.r * 0.7) continue;
      return [x + 0.5, z + 0.5];
    }
    return [s.x + 3, s.z + 3];
  }

  private shore(s: Settlement, h: number): [number, number] | null {
    const { biome } = this.sim.terrain;
    let best: [number, number] | null = null, bd = 1e9;
    for (let k = 0; k < 60; k++) {
      const x = s.x + Math.round((hash01(h, k, 5) - 0.5) * 60), z = s.z + Math.round((hash01(h, k, 6) - 0.5) * 60);
      if (x < 2 || z < 2 || x > N - 3 || z > N - 3) continue;
      const i = tidx(x, z);
      if (biome[i] === Biome.Water || this.sim.occ[i] || biome[i] >= Biome.Rock) continue;
      if (biome[i - 1] !== Biome.Water && biome[i + 1] !== Biome.Water && biome[i - N] !== Biome.Water && biome[i + N] !== Biome.Water) continue;
      const d = Math.abs(x - s.x) + Math.abs(z - s.z);
      if (d < bd) { bd = d; best = [x + 0.5, z + 0.5]; }
      if (d < 26) break;
    }
    return best;
  }

  /** The shape of one person's day. */
  private planDay(c: Citizen, day: number): Stop[] {
    const { w } = this.sim;
    const h = hash(w.seed, c.id, day), r = (i: number) => hash01(h, i);
    const s = w.settlements[c.sid - 1];
    const home = w.buildings.get(c.home);
    const age = (w.m - c.born) / 12;
    const wx = weatherOfDay(w.seed, day);
    const foul = wx.kind === 'rain' || wx.kind === 'storm';
    const plaza = this.find(s.id, 'plaza')[0];
    const stops: Stop[] = [];
    const bed: Stop = home
      ? { at: 0, b: home, pose: Pose.Hidden, inside: true, going: 'Heading home', doing: 'At home, asleep' }
      : { at: 0, b: plaza, pose: Pose.Sit, going: 'Heading to the square', doing: 'Resting by the square' };
    if (!w.citizens.has(c.id) && plaza) {
      // Arrived since the last month turned: stays out on the square, in plain sight, until a home is found.
      const out: Stop[] = [{ at: 0, b: plaza, pose: Pose.Sit, going: 'Heading to the square', doing: 'Resting on a bench, bags packed' }];
      for (let k = 0; k < 7; k++) out.push({ at: 0.25 + k * 0.08 + r(k + 20) * 0.02, b: plaza, pose: k % 3 === 2 ? Pose.Sit : Pose.Stand, roam: 16, going: 'Looking around the square', doing: foul ? 'Taking in the square, rain and all' : ['Taking in the square', 'Meeting the neighbours', 'Resting by the fountain'][k % 3] });
      out.push({ at: 0.84, b: plaza, pose: Pose.Sit, going: 'Back to the bench', doing: 'Watching the lamps come on' });
      return out;
    }
    stops.push(bed);
    const label = (b: Building) => b.name ?? `the ${KIND[b.kind].name}`;
    const go = (at: number, b: Building | undefined, pose: Pose, going: string, doing: string, roam = 0) => {
      if (!b) return;
      const inside = !KIND[b.kind].open;
      stops.push({ at, b, pose: inside ? Pose.Hidden : pose, inside, going, doing, roam });
    };
    const spot = (at: number, p: [number, number] | null, pose: Pose, going: string, doing: string, roam = 0) => { if (p) stops.push({ at, x: p[0], z: p[1], pose, going, doing, roam }); };
    const social = (at: number, k: number, evening: boolean) => {
      const q = r(k);
      if (foul && q < 0.7) { const v = this.find(s.id, 'inn', 'cafe', 'library', 'temple'); if (v.length) { const b = v[hash(h, k) % v.length]; go(at, b, Pose.Sit, `Hurrying to ${label(b)} out of the rain`, `Sheltering in ${label(b)}`); } return; }
      const partner = c.partner ? w.citizens.get(c.partner) : undefined;
      if (age > 55 && !partner && q < 0.12) { go(at, this.find(s.id, 'graveyard')[0], Pose.Stand, 'Walking to the graveyard', 'Remembering someone at the graveyard'); return; }
      if (has(c, 'quiet') || has(c, 'dreamy') ? q < 0.5 : q < 0.1) { spot(at, this.shore(s, h + k), r(k + 60) < 0.5 ? Pose.Sit : Pose.Stand, 'Strolling to the water', 'Watching the water'); return; }
      if (c.friends.length && q < 0.36) {
        const f = w.citizens.get(c.friends[hash(h, k, 1) % c.friends.length]);
        if (f && f.died < 0 && f.sid === c.sid && f.home) { go(at, w.buildings.get(f.home), Pose.Stand, `Going to see {c:${f.id}}`, `Visiting {c:${f.id}}`); return; }
      }
      const parks = this.find(s.id, 'park');
      if (parks.length && q < 0.55) { go(at, parks[hash(h, k, 2) % parks.length], r(k + 61) < 0.45 ? Pose.Sit : Pose.Walk, 'Walking to the park', 'Enjoying the park', 9); return; }
      if (evening) { const v = this.find(s.id, 'inn', 'cafe'); if (v.length && q < 0.74) { const b = v[hash(h, k, 3) % v.length]; go(at, b, Pose.Sit, `Off to ${label(b)}`, `Spending the evening at ${label(b)}`); return; } }
      go(at, plaza, has(c, 'musical') && r(k + 62) < 0.6 ? Pose.Dance : r(k + 62) < 0.35 ? Pose.Sit : Pose.Stand, 'Walking to the square', has(c, 'musical') ? 'Playing music in the square' : 'Chatting in the square', 14);
    };

    const early = has(c, 'hardworking') ? -0.025 : 0;
    const homeAt = 0.775 + r(9) * 0.1 + (has(c, 'sociable') ? 0.05 : 0);
    if (age < 4) {
      if (r(1) < 0.4 && !foul) { go(0.42 + r(2) * 0.1, this.find(s.id, 'park', 'playground', 'plaza')[0], Pose.Play, 'Toddling out with the family', 'Discovering puddles', 5); stops.push({ ...bed, at: 0.58 + r(3) * 0.06 }); }
      return stops;
    }
    if (age < 17) {
      const schools = this.find(s.id, 'school');
      const holiday = day % 6 === 5;
      if (schools.length && !holiday && age > 5) go(0.27 + r(1) * 0.03, schools[hash(c.id, 4) % schools.length], Pose.Sit, 'Walking to school', 'In class');
      else spot(0.29 + r(1) * 0.06, r(8) < 0.6 && plaza ? this.within(plaza, h) : this.wild(s, h, s.r + 5), Pose.Play, 'Running out to play', 'Playing outside', 5);
      const at = 0.53 + r(2) * 0.05;
      const play = this.find(s.id, 'playground', 'park', 'pitch', 'plaza');
      if (!foul && play.length) go(at, play[hash(h, 5) % play.length], Pose.Play, 'Racing to the playground', 'Playing with friends', 4);
      if (!foul && r(5) < 0.4) spot(0.66 + r(6) * 0.03, this.shore(s, h), Pose.Play, 'Running to the water', 'Skipping stones', 6);
      stops.push({ ...bed, at: 0.745 + r(7) * 0.05 });
      return stops;
    }
    const off = !c.work && c.job !== 'builder' && c.job !== 'forager' ? true : (day + (c.id % 6)) % 6 === 0;
    if (age > 67 || off) {
      social(0.31 + r(1) * 0.08, 20, false);
      if (off && age < 62 && !foul && (has(c, 'curious') || has(c, 'restless') || has(c, 'bold') || r(2) < 0.25)) {
        spot(0.46 + r(3) * 0.05, this.wild(s, h, s.r + 20), Pose.Stand, 'Exploring beyond the last houses', 'Taking in the view', 16);
      } else {
        const m = this.find(s.id, 'market', 'shop', 'department');
        if (m.length) { const b = m[hash(h, 7) % m.length]; go(0.44 + r(3) * 0.06, b, Pose.Stand, `Walking to ${label(b)}`, `Shopping at ${label(b)}`, 8); }
      }
      social(0.58 + r(4) * 0.07, 21, false);
      stops.push({ ...bed, at: 0.7 + r(5) * 0.08 });
      return stops;
    }
    // Working day.
    const start = 0.25 + r(1) * 0.055 + early;
    const site = c.job === 'builder' ? this.sites[s.id] : null;
    const wk = c.work ? w.buildings.get(c.work) : site?.length ? site[hash(c.id, w.m) % site.length] : undefined;
    const toWork = (at: number) => {
      if (site?.length && wk) { const p: [number, number] = [wk.x + 0.2 + r(31) * (wk.w - 0.4), wk.z + wk.d + 0.35]; const [dx, dz] = doorTile(wk); stops.push({ at, x: wk.rot === 0 ? p[0] : dx + 0.5, z: wk.rot === 0 ? p[1] : dz + 0.5, pose: Pose.Work, going: 'Heading to the building site', doing: `Building a ${KIND[wk.kind].name}`, roam: 11 }); }
      else if (wk && c.job === 'fisher') go(at, wk, Pose.Work, 'Heading down to the dock', 'Mending nets on the dock', 15);
      else if (wk) go(at, wk, Pose.Work, `Going to work at ${label(wk)}`, `Working as a ${c.job}${wk.name ? ` at ${wk.name}` : ''}`, 9);
      else spot(at, this.wild(s, h, s.r + 9), Pose.Work, 'Going out to forage', 'Gathering berries and firewood', 8);
    };
    toWork(start);
    if (wk && !KIND[wk.kind].open && r(10) < 0.4) {
      // Deliveries and errands keep the streets busy.
      const v = this.find(s.id, 'shop', 'market', 'warehouse', 'office', 'workshop', 'townhall');
      if (v.length) { const b = v[hash(h, 11) % v.length]; if (b !== wk) { go(0.37 + r(12) * 0.03, b, Pose.Stand, `Running an errand to ${label(b)}`, `On an errand at ${label(b)}`); toWork(0.43 + r(13) * 0.02); } }
    }
    const lunch = 0.49 + r(14) * 0.045;
    if (r(15) < 0.62) { social(lunch, 22, false); toWork(lunch + 0.075); }
    if (r(16) < (has(c, 'sociable') || has(c, 'cheerful') ? 0.85 : 0.5)) social(0.665 + r(17) * 0.045 - early, 23, true);
    stops.push({ ...bed, at: homeAt });
    return stops;
  }

  private anchor(st: Stop, h: number): { tile: number; pts: [number, number][] } {
    if (st.b) {
      const [dx, dz] = doorTile(st.b), tile = tidx(Math.min(N - 1, Math.max(0, dx)), Math.min(N - 1, Math.max(0, dz)));
      return { tile, pts: [st.inside ? this.face(st.b) : this.within(st.b, h)] };
    }
    return { tile: tidx(st.x! | 0, st.z! | 0), pts: [[st.x!, st.z!]] };
  }

  /** The leg a citizen is in at time t (days). */
  leg(c: Citizen, t: number): Leg {
    const day = Math.floor(t), f = t - day;
    let plan = this.plans.get(c.id);
    if (!plan || plan.day !== day) { plan = { day, stops: this.planDay(c, day).sort((a, b) => a.at - b.at) }; this.plans.set(c.id, plan); }
    const { stops } = plan;
    let k = 0;
    while (k + 1 < stops.length && stops[k + 1].at <= f + 1e-9) k++;
    const st = stops[k], end = k + 1 < stops.length ? stops[k + 1].at : 1;
    const seed = hash(c.id, day, k);
    const to = this.anchor(st, hash(c.id, day, k));
    const kf: number[] = [];
    let time = 0;
    const span = (end - st.at) * DAY_SECONDS;
    const last = to.pts[0];
    if (k > 0) {
      const prev = stops[k - 1], from = this.anchor(prev, hash(c.id, day, k - 1));
      const path = this.route(from.tile, to.tile);
      if (path) {
        const age = (this.sim.w.m - c.born) / 12;
        let speed = (age < 15 ? 1.35 : age > 68 ? 0.8 : 1.08) + (hash01(c.id, 8) - 0.5) * 0.24;
        const pl = this.polyline(path, 0.3 + (hash01(c.id, 9) - 0.5) * 0.12);
        const pts = [from.pts[0][0], from.pts[0][1], ...pl, last[0], last[1]];
        let len = 0;
        for (let i = 2; i < pts.length; i += 2) len += dist(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]);
        speed = Math.max(speed, len / (span * 0.9));
        for (let i = 0; i < pts.length; i += 2) {
          if (i) time += dist(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]) / speed;
          kf.push(time, pts[i], pts[i + 1], Pose.Walk, 0);
        }
      }
    }
    const arrive = time;
    if (st.inside) kf.push(time + 0.01, last[0], last[1], Pose.Hidden, 0);
    else {
      const faceTo = hash01(seed, 77) * 6.28;
      kf.push(time + 0.01, last[0], last[1], st.pose === Pose.Walk ? Pose.Stand : st.pose, faceTo);
      if (st.roam) {
        // Small purposeful movements: tending rows, circling the square, chasing a ball.
        let x = last[0], z = last[1];
        for (let q = 1; q < 40; q++) {
          time += st.roam * (0.6 + hash01(seed, q, 1) * 0.9);
          if (time > span - 4) break;
          let nx: number, nz: number;
          if (st.b && st.b.kind !== 'plaza') [nx, nz] = this.within(st.b, hash(seed, q, 2));
          else if (st.b) { [nx, nz] = this.within(st.b, hash(seed, q, 2)); if (Math.abs(nx - x) + Math.abs(nz - z) > 1.9) continue; }
          else { nx = st.x! + (hash01(seed, q, 3) - 0.5) * 2.4; nz = st.z! + (hash01(seed, q, 4) - 0.5) * (this.sites[c.sid]?.length && c.job === 'builder' ? 0.6 : 2.4); if (inMap(nx, nz) && this.walk[tidx(nx | 0, nz | 0)] < 0) continue; }
          kf.push(time, x, z, Pose.Walk, 0);
          time += dist(x, z, nx, nz) / (st.pose === Pose.Play ? 1.9 : 0.75);
          x = nx; z = nz;
          kf.push(time, x, z, st.pose === Pose.Walk ? Pose.Stand : st.pose, hash01(seed, q, 5) * 6.28);
        }
      }
    }
    return { id: c.id, t0: day + st.at, t1: day + end, k: Float32Array.from(kf), going: k ? st.going : st.doing, doing: st.b === undefined && !st.inside ? st.doing : f > 0.85 || f < 0.25 ? st.doing : st.doing.replace('At home, asleep', 'At home'), arrive, b: st.b?.id ?? 0 };
  }

  /* ------------------------------------------------------------------ traffic */

  vehicleCount(s: Settlement) { return s.pop < 25 || s.era < 1 ? 0 : Math.min(34, Math.round([0, 0.02, 0.035, 0.05, 0.085, 0.07][s.era] * s.pop) + 1); }

  /** Vehicle v of a settlement: a trip every slot, parked in between. */
  vehicleLeg(s: Settlement, v: number, t: number): Leg | null {
    const tiles = this.roadTiles[s.id];
    if (!tiles?.length) return null;
    const SLOT = 0.1, ph = hash01(s.id, v, 17) * SLOT;
    const k = Math.floor((t + ph) / SLOT), t0 = k * SLOT - ph;
    const id = VEHICLE_BASE + s.id * 1000 + v;
    const at = (q: number): number => {
      const linked = this.sim.w.settlements.filter((o) => o.linked && o.pop > 20 && o.id !== s.id);
      const away = s.linked && linked.length && v % 5 === 0 && q % 2 === 0;
      const list = away ? this.roadTiles[linked[hash(id, q, 3) % linked.length].id] : tiles;
      return list[hash(id, q, this.sim.w.seed) % list.length];
    };
    const f = t0 - Math.floor(t0);
    const awake = f > 0.24 && f < 0.86;
    // Overnight vehicles stay where the last trip left them.
    let q = k;
    if (!awake) while (q > k - 12) { const g = q * SLOT - ph, gf = g - Math.floor(g); if (gf > 0.24 && gf < 0.86) break; q--; }
    const a = at(q - 1), b = at(q);
    const kf: number[] = [];
    let time = 0;
    if (awake) {
      const key = -(a * 40000 + b) - 1;
      let p = this.paths.get(key);
      if (p === undefined) {
        const { roads } = this.sim.w;
        p = this.pf.find(a, b, (_, j) => (roads[j] && !this.sim.occ[j] ? 1 : -1), 1, 30000);
        this.paths.set(key, p);
      }
      if (p && p.length > 1) {
        const pl = this.polyline(p, 0.17);
        let len = 0;
        for (let i = 2; i < pl.length; i += 2) len += dist(pl[i - 2], pl[i - 1], pl[i], pl[i + 1]);
        const speed = Math.max([1, 1.1, 1.2, 1.8, 2.7, 2.7][s.era], len / (SLOT * DAY_SECONDS * 0.96));
        for (let i = 0; i < pl.length; i += 2) { if (i) time += dist(pl[i - 2], pl[i - 1], pl[i], pl[i + 1]) / speed; kf.push(time, pl[i], pl[i + 1], Pose.Walk, 0); }
      }
    }
    if (!kf.length) kf.push(0, (b % N) + 0.5 + 0.3, ((b / N) | 0) + 0.5, Pose.Hidden, 0);
    else kf.push(time + 0.01, kf[kf.length - 4], kf[kf.length - 3], Pose.Hidden, 0);
    return { id, t0, t1: t0 + SLOT, k: Float32Array.from(kf), going: '', doing: '', arrive: time, b: 0 };
  }

  boatCount(s: Settlement) { return this.find(s.id, 'fishery').length + this.find(s.id, 'harbour').length * 3; }
  boatLeg(s: Settlement, v: number, t: number): Leg | null {
    const docks = this.find(s.id, 'fishery', 'harbour', 'harbour', 'harbour');
    const d = docks[v];
    if (!d || !this.waterSpots.length) return null;
    const SLOT = 0.25, ph = hash01(s.id, v, 19) * SLOT, k = Math.floor((t + ph) / SLOT), t0 = k * SLOT - ph;
    const id = BOAT_BASE + s.id * 1000 + v;
    const near = (x: number, z: number, h: number, max: number) => {
      let best = this.waterSpots[0], bd = 1e9;
      for (let q = 0; q < (max > 20 ? 50 : this.waterSpots.length); q++) {
        const i = max > 20 ? this.waterSpots[hash(h, q) % this.waterSpots.length] : this.waterSpots[q];
        const dd = Math.abs((i % N) - x) + Math.abs(((i / N) | 0) - z);
        if (dd < bd && dd > max * 0.3) { bd = dd; best = i; }
      }
      return best;
    };
    const dock = near(d.x + d.w / 2, d.z + d.d / 2, 0, 2 + (v % 3) * 2), sea = near(d.x, d.z, hash(id, k), 40);
    const key = -(dock * 40000 + sea) - 2_000_000_000;
    let p = this.paths.get(key);
    if (p === undefined) { p = this.pf.find(dock, sea, (_, j) => (this.openWater(j) ? 1 : -1), 1, 16000); this.paths.set(key, p); }
    const kf: number[] = [];
    if (p && p.length > 3) {
      const pl: number[] = [];
      for (let i = 0; i < p.length; i += 4) pl.push((p[i] % N) + 0.5, ((p[i] / N) | 0) + 0.5);
      let len = 0; for (let i = 2; i < pl.length; i += 2) len += dist(pl[i - 2], pl[i - 1], pl[i], pl[i + 1]);
      const span = SLOT * DAY_SECONDS, speed = Math.max(0.7, len / (span * 0.4));
      let time = 2;
      kf.push(0, pl[0], pl[1], Pose.Stand, 0);
      for (let i = 0; i < pl.length; i += 2) { if (i) time += dist(pl[i - 2], pl[i - 1], pl[i], pl[i + 1]) / speed; kf.push(time, pl[i], pl[i + 1], Pose.Walk, 0); }
      kf.push(time + 0.01, pl[pl.length - 2], pl[pl.length - 1], Pose.Stand, 0);
      time = Math.max(time + 2, span - time - 1);
      for (let i = pl.length - 2; i >= 0; i -= 2) { if (i < pl.length - 2) time += dist(pl[i + 2], pl[i + 3], pl[i], pl[i + 1]) / speed; kf.push(time, pl[i], pl[i + 1], Pose.Walk, 0); }
    } else kf.push(0, (dock % N) + 0.5, ((dock / N) | 0) + 0.5, Pose.Stand, 0);
    return { id, t0, t1: t0 + SLOT, k: Float32Array.from(kf), going: '', doing: '', arrive: 0, b: 0 };
  }
}

const dist = (a: number, b: number, c: number, d: number) => Math.sqrt((a - c) * (a - c) + (b - d) * (b - d));
