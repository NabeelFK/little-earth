import type { Scene } from 'three';
import { hash, hash01 } from '../shared/rng';
import { DAY_SECONDS } from '../shared/time';
import type { Leg } from '../sim/agenda';
import type { VCitizen, ViewState } from '../shared/protocol';
import { ANIMALS, BodyStream, lin, lookColors, personGeometry, TOPS, VEHICLES } from './bodies';
import type { ViewTest } from './layer';
import { N, Biome, tidx, type Terrain } from '../sim/terrain';

const KF = 5, HIDDEN = 6;
export interface Agent {
  id: number; type: 'person' | 'vehicle' | 'boat'; cit?: VCitizen; model?: keyof typeof VEHICLES;
  legs: Leg[]; i: number; x: number; y: number; z: number; heading: number; pose: number; speed: number; phase: number;
  shown: boolean; grow: number; colors: number[]; scale: number; placed: boolean; onScreen: boolean;
}

interface Critter { kind: keyof typeof ANIMALS; x: number; z: number; hx: number; hz: number; r: number; tx: number; tz: number; wait: number; h: number; ph: number; s: number }

/** Everyone who moves. Citizens and vehicles replay legs from the worker; animals are local set dressing. */
export class Crowd {
  agents = new Map<number, Agent>();
  private near: BodyStream; private far: BodyStream;
  private veh: Record<string, BodyStream> = {}; private ani: Record<string, BodyStream> = {};
  private critters: Critter[] = [];
  private flocks: { x: number; z: number; r: number; n: number; s: number; h: number }[] = [];
  visiblePeople = 0; outdoors = 0;

  constructor(scene: Scene, private t: Terrain, private groundY: (x: number, z: number, vehicle: boolean) => number) {
    this.near = new BodyStream(personGeometry(true), 1400); this.far = new BodyStream(personGeometry(false), 5000);
    scene.add(this.near.mesh, this.far.mesh);
    for (const [k, g] of Object.entries(VEHICLES)) { this.veh[k] = new BodyStream(g(), 260); scene.add(this.veh[k].mesh); }
    for (const [k, g] of Object.entries(ANIMALS)) { this.ani[k] = new BodyStream(g(), 260, k !== 'bird'); scene.add(this.ani[k].mesh); }
  }

  sync(view: ViewState) {
    const keep = new Set<number>();
    const add = (id: number, f: () => Partial<Agent> & Pick<Agent, 'type' | 'colors'>) => {
      keep.add(id);
      let a = this.agents.get(id);
      if (!a) { a = { id, legs: [], i: 0, x: 0, y: 0, z: 0, heading: 0, pose: HIDDEN, speed: 0, phase: hash01(id, 2) * 6.28, shown: false, grow: 0, scale: 1, placed: false, onScreen: false, ...f() }; this.agents.set(id, a); } else Object.assign(a, f());
      return a;
    };
    for (const c of view.citizens) { const age = (view.m - c.born) / 12; add(c.id, () => ({ type: 'person', cit: c, colors: lookColors(c.look, age), scale: age < 4 ? 0.5 : age < 17 ? 0.56 + (age / 17) * 0.4 : age > 72 ? 0.94 : 0.97 + hash01(c.id, 5) * 0.1 })); }
    const paint = (id: number) => { const p = lin(TOPS[hash(id, 7) % TOPS.length]); return [1, 1, 1, 1, 1, 1, ...p, 1, 1, 1]; };
    for (const v of view.vehicles) { const h = hash(v.id, 3) % 10; add(v.id, () => ({ type: 'vehicle', colors: paint(v.id), scale: 1, model: v.era < 3 ? 'cart' : v.era === 3 ? (h < 4 ? 'cart' : h < 8 ? 'truck' : 'bus') : h < 7 ? 'car' : h < 9 ? 'truck' : 'bus' })); }
    for (const b of view.boats) add(b.id, () => ({ type: 'boat', colors: paint(b.id), scale: 1, model: hash(b.id, 4) % 3 === 0 ? 'sail' : 'boat' }));
    for (const id of this.agents.keys()) if (!keep.has(id)) this.agents.delete(id);
    this.populate(view);
  }

  private populate(view: ViewState) {
    const { biome, wood } = this.t; const c: Critter[] = [];
    const mk = (kind: Critter['kind'], x: number, z: number, r: number, k: number, s = 1): void => { c.push({ kind, x, z, hx: x, hz: z, r, tx: x, tz: z, wait: hash01(k, 1) * 8, h: hash01(k, 2) * 6, ph: hash01(k, 3) * 6, s }); };
    for (const b of view.buildings) if (b.kind === 'pasture' && b.t1 < view.m + 1) for (let i = 0; i < 6; i++) mk(b.seed % 3 ? 'sheep' : 'cow', b.x + 0.8 + hash01(b.id, i, 1) * (b.w - 1.6), b.z + 1.2 + hash01(b.id, i, 2) * (b.d - 1.8), 0.9, b.id * 7 + i);
    const busy = (x: number, z: number) => view.settlements.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 7);
    for (let i = 0, n = 0; i < 900 && n < 30; i++) { const x = 6 + hash(i, 41) % (N - 12), z = 6 + hash(i, 42) % (N - 12); if (wood[tidx(x, z)] && biome[tidx(x, z)] === Biome.Forest && !busy(x, z)) { mk('deer', x + 0.5, z + 0.5, 3, i * 11, 1); mk('deer', x + 1.3, z + 0.2, 3, i * 11 + 1, 0.8); n += 2; } }
    for (let i = 0, n = 0; i < 1600 && n < 26; i++) { const x = 3 + hash(i, 43) % (N - 6), z = 3 + hash(i, 44) % (N - 6), j = tidx(x, z); if (biome[j] === Biome.Water && biome[j + 2] === Biome.Water && biome[j - 2] === Biome.Water && biome[j + 2 * N] === Biome.Water && z < N * 0.8) { for (let q = 0; q < 3; q++) mk('duck', x + 0.5 + q * 0.4, z + 0.5 + (q % 2) * 0.3, 1.1, i * 13 + q, q ? 0.8 : 1); n += 3; } }
    for (const s of view.settlements) if (s.pop > 15) for (let i = 0; i < 1 + Math.min(4, s.pop / 60); i++) mk('dog', s.x + 1.5 + i * 0.4, s.z + 2.5, 4, s.id * 17 + i);
    this.critters = c;
    this.flocks = view.settlements.slice(0, 5).map((s, i) => ({ x: s.x, z: s.z, r: 9 + hash01(i, 7) * 12, n: 5 + (hash(i, 8) % 6), s: 0.1 + hash01(i, 9) * 0.06, h: 9 + hash01(i, 10) * 4 }));
  }

  addLegs(legs: Leg[], day: number) {
    for (const l of legs) {
      const a = this.agents.get(l.id); if (!a) continue;
      while (a.legs.length && a.legs[a.legs.length - 1].t0 >= l.t0 - 1e-9) a.legs.pop();
      // A leg already in progress replaces the plan it interrupts.
      if (l.t0 <= day && a.legs.length && a.legs[0].t1 > day && l.t0 !== a.legs[0].t1) a.legs = [];
      if (!a.legs.length) a.i = 0;
      a.legs.push(l);
    }
  }
  clearLegs() { for (const a of this.agents.values()) a.legs = []; }

  current(id: number): Leg | null { return this.agents.get(id)?.legs[0] ?? null; }

  private move(a: Agent, day: number, dt: number) {
    while (a.legs.length > 1 && a.legs[1].t0 <= day) { a.legs.shift(); a.i = 0; }
    const l = a.legs[0]; if (!l) { a.shown = false; return; }
    const k = l.k, n = k.length / KF, s = (day - l.t0) * DAY_SECONDS;
    if (a.i >= n || (a.i > 0 && k[a.i * KF] > s)) a.i = 0;
    while (a.i < n - 1 && k[(a.i + 1) * KF] <= s) a.i++;
    const o = a.i * KF, pose = k[o + 3]; let x = k[o + 1], z = k[o + 2], sp = 0, want = k[o + 4];
    if (pose === 0 && a.i < n - 1) {
      const t0 = k[o], t1 = k[o + KF], f = Math.min(1, Math.max(0, (s - t0) / Math.max(1e-3, t1 - t0))), nx = k[o + KF + 1], nz = k[o + KF + 2];
      const dx = nx - x, dz = nz - z, d = Math.hypot(dx, dz); x += dx * f; z += dz * f; sp = d / Math.max(1e-3, t1 - t0); want = d > 0.01 ? Math.atan2(dx, dz) : a.heading;
    }
    if (a.placed && Math.hypot(a.x - x, a.z - z) > 1.6 && a.shown) a.grow = 0;
    if (!a.placed) { a.heading = want; a.grow = 1; }
    let dh = want - a.heading; dh = ((dh + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; a.heading += dh * Math.min(1, dt * (a.type === 'person' ? 9 : 6));
    a.x = x; a.z = z; a.placed = true; a.pose = pose; a.speed = pose === 0 ? sp : 0; a.phase += a.speed * dt * (a.type === 'person' ? 10.5 / a.scale : 8);
    a.shown = !(pose === HIDDEN && a.type === 'person') && (a.type !== 'vehicle' || pose === 0 || true);
    a.grow = Math.min(1, a.grow + dt * 3.2);
  }

  update(day: number, simT: number, dt: number, secs: number, v: ViewTest, viewH: number, focusId: number) {
    const detail = viewH < 46;
    this.near.begin(); this.far.begin(); for (const s of Object.values(this.veh)) s.begin(); for (const s of Object.values(this.ani)) s.begin();
    let vis = 0, out = 0;
    for (const a of this.agents.values()) {
      this.move(a, day, dt); a.onScreen = false;
      if (!a.shown) continue;
      if (a.cit && (a.cit.born > simT || (a.cit.died >= 0 && a.cit.died <= simT))) { a.shown = false; continue; }
      if (a.type === 'person') out++;
      if (a.type === 'boat') a.y = -0.13 + Math.sin(secs * 1.1 + a.phase) * 0.025; else a.y = this.groundY(a.x, a.z, a.type === 'vehicle');
      if (!v.sees(a.x, a.y, a.z, 0.6)) continue;
      a.onScreen = true;
      const s = a.scale * a.grow * (viewH > 70 ? 1.25 : 1);
      if (a.type === 'person') {
        vis++; const l = a.cit!.look;
        (detail || a.id === focusId ? this.near : this.far).push(a.x, a.y + (a.pose === 0 && a.speed ? Math.abs(Math.sin(a.phase)) * 0.018 : 0), a.z, a.heading, s, a.colors, l.hair, l.hat, l.extra, a.phase, a.pose, a.speed > 0 ? 1 : 0);
      } else this.veh[a.model!].push(a.x, a.y, a.z, a.heading, s, a.colors, 0, 0, 0, a.phase, 0, a.speed > 0 ? 1 : 0, a.type === 'boat' ? Math.sin(secs * 0.9 + a.phase) * 0.05 : 0);
    }
    this.visiblePeople = vis; this.outdoors = out;
    if (viewH < 90) {
      const none = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
      for (const c of this.critters) {
        if (!v.sees(c.x, 1, c.z, 3)) continue;
        let sp = 0;
        if (c.wait > 0) { c.wait -= dt; if (c.wait <= 0) { const a = Math.random() * 6.28, r = Math.random() * c.r; const tx = c.hx + Math.cos(a) * r, tz = c.hz + Math.sin(a) * r, j = tidx(Math.floor(tx), Math.floor(tz)); if ((this.t.biome[j] === Biome.Water) === (c.kind === 'duck')) { c.tx = tx; c.tz = tz; } } }
        else { const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz), pace = c.kind === 'dog' ? 1 : c.kind === 'deer' ? 0.6 : 0.24; if (d < 0.04) c.wait = 2 + Math.random() * 9; else { sp = pace; const q = Math.min(d, pace * dt) / d; c.x += dx * q; c.z += dz * q; let dh = Math.atan2(dx, dz) - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); c.h += dh * Math.min(1, dt * 5); c.ph += dt * pace * 22; } }
        this.ani[c.kind].push(c.x, c.kind === 'duck' ? -0.18 + Math.sin(secs * 1.7 + c.ph) * 0.012 : this.groundY(c.x, c.z, false), c.z, c.h, c.s, none, 0, 0, 0, c.ph, 0, sp ? 1 : 0);
      }
      const f = day - Math.floor(day);
      if (f > 0.26 && f < 0.76) for (const q of this.flocks) for (let i = 0; i < q.n; i++) { const a = secs * q.s + i * 0.09 + (i % 2) * 0.05, r = q.r + (i % 3) * 0.7 + Math.sin(secs * 0.3 + i) * 0.5; const x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r * 0.8; this.ani.bird.push(x, q.h + Math.sin(secs * 0.6 + i) * 0.4, z, -a, 1.5, none, 0, 0, 0, i * 1.7, 0, Math.sin(secs * 0.4 + i * 0.2) > -0.3 ? 1 : 0.15); }
    }
    this.near.commit(); this.far.commit(); for (const s of Object.values(this.veh)) s.commit(); for (const s of Object.values(this.ani)) s.commit();
  }
}
