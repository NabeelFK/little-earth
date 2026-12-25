import { beforeAll, describe, expect, it, vi } from 'vitest';
import { makeTerrain, N } from '../src/sim/terrain';
import { effectiveMonth, randomLook, Sim } from '../src/sim/world';
import { Agenda } from '../src/sim/agenda';
import { packWorld, unpackWorld } from '../src/sim/pack';
import { REG_BASE, type Registration, type World } from '../src/sim/types';
import { WORLD_SEED } from '../src/shared/config';

// These run centuries of history, which a hot or busy laptop does several times slower.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const terrain = makeTerrain(WORLD_SEED);
const plain = (w: World) => JSON.stringify({ ...w, citizens: [...w.citizens.values()], buildings: [...w.buildings.values()], roads: [...w.roads] });
const reg = (seq: number, name = 'Juniper'): Registration => ({ seq, pid: `pid${seq}`, at: 0, name, look: randomLook(seq * 77), traits: [0, 3] });
const run = (sim: Sim, to: number, at: Record<number, Registration[]> = {}) => { while (sim.w.m < to) sim.step(at[sim.w.m + 1] ?? []); return sim; };

describe('the world is reproducible', () => {
  it('gives two independent runs the same state', () => {
    const joins = { 300: [reg(1)], 500: [reg(2, 'Moss')] };
    expect(plain(run(new Sim(terrain), 900, joins).w)).toBe(plain(run(new Sim(terrain), 900, joins).w));
  });
  it('gives the same terrain for the same seed and different terrain otherwise', () => {
    expect([...makeTerrain(WORLD_SEED).h]).toEqual([...terrain.h]);
    expect([...makeTerrain(WORLD_SEED + 1).h]).not.toEqual([...terrain.h]);
  });
  it('continues identically from a packed snapshot, including one taken mid-year', async () => {
    const a = run(new Sim(terrain), 607, { 300: [reg(1)] });
    const b = new Sim(terrain, await unpackWorld(await packWorld(a.w)));
    expect(plain(b.w)).toBe(plain(a.w));
    expect(plain(run(b, 1100).w)).toBe(plain(run(a, 1100).w));
  });
  it('is not affected by later changes to a clone', () => {
    const a = run(new Sim(terrain), 240), copy = a.clone(), before = plain(copy);
    run(a, 300);
    expect(plain(copy)).toBe(before);
  });
  it('reaches the same state when a late registration forces a rewind', () => {
    const live = run(new Sim(terrain), 240), save = live.clone();
    run(live, 252); // went ahead without knowing about the registration for month 245
    const fixed = run(new Sim(terrain, save), 252, { 245: [reg(1)] });
    expect(plain(fixed.w)).toBe(plain(run(new Sim(terrain), 252, { 245: [reg(1)] }).w));
    expect(plain(live.w)).not.toBe(plain(fixed.w));
  });
});

describe('registrations', () => {
  const month = 1_800_000, epoch = 1_000_000_000_000;
  it('take effect at the next month', () => { expect(effectiveMonth(epoch + 10.2 * month, epoch, month)).toBe(11); });
  it('skip a month when the boundary is too close for everyone to hear about it', () => { expect(effectiveMonth(epoch + 11 * month - 30_000, epoch, month)).toBe(12); });
  it('become a citizen with the chosen name, look and traits, and a home soon after', () => {
    const r = reg(1), sim = run(new Sim(terrain), 312, { 300: [r] }), c = sim.w.citizens.get(REG_BASE + 1)!;
    expect(c.given).toBe('Juniper'); expect(c.look).toEqual(r.look); expect(c.traits).toEqual(r.traits);
    expect(sim.w.buildings.has(c.home)).toBe(true); expect(sim.w.regCount).toBe(1); expect(sim.w.regSeq).toBe(1);
  });
  it('keep a line going: when a visitor dies someone inherits', () => {
    const joins: Record<number, Registration[]> = { 600: [reg(1), reg(2, 'Moss'), reg(3, 'Fern'), reg(4, 'Alder')] };
    const { w } = run(new Sim(terrain), 600 + 12 * 115, joins);
    for (const seq of [1, 2, 3, 4]) {
      const c = w.citizens.get(REG_BASE + seq)!;
      expect(c, `visitor ${seq} is still on record`).toBeDefined(); expect(c.died).toBeGreaterThan(600);
      expect(c.heir > 0 || w.settlements.some((s) => s.honor.includes(c.id))).toBe(true);
      if (c.heir) expect(w.citizens.get(c.heir)!.line).toBe(c.id);
    }
  });
  it('can be absorbed in large numbers without breaking the world', () => {
    const crowd = Array.from({ length: 300 }, (_, i) => reg(i + 1, `Guest ${i}`)), sim = run(new Sim(terrain), 1260, { 1200: crowd });
    const alive = crowd.filter((r) => { const c = sim.w.citizens.get(REG_BASE + r.seq); return c && c.died < 0; });
    expect(alive.length).toBeGreaterThan(280);
  });
});

describe('history', () => {
  let w: World; let years: { y: number; pop: number; era: number; towns: number }[];
  beforeAll(() => { const sim = new Sim(terrain); years = []; while (sim.w.m < 2760) { sim.step(); if (sim.w.m % 240 === 0) years.push({ y: sim.w.m / 12, pop: sim.w.settlements.reduce((a, s) => a + s.pop, 0), era: Math.max(...sim.w.settlements.map((s) => s.era)), towns: sim.w.settlements.length }); } w = sim.w; });
  it('starts small and grows into towns in later eras', () => {
    expect(years[0].pop).toBeLessThan(120); expect(years.at(-1)!.pop).toBeGreaterThan(800);
    expect(years.at(-1)!.era).toBeGreaterThanOrEqual(4); expect(years.at(-1)!.towns).toBeGreaterThan(4);
    for (let i = 1; i < years.length; i++) expect(years[i].era).toBeGreaterThanOrEqual(years[i - 1].era);
  });
  it('never puts two buildings on one tile, or any in the water', () => {
    const used = new Set<number>();
    for (const b of w.buildings.values()) for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) { const i = z * N + x; expect(used.has(i)).toBe(false); used.add(i); }
  });
  it('keeps relationships consistent', () => {
    for (const c of w.citizens.values()) {
      if (c.died >= 0) continue;
      if (c.partner) { const p = w.citizens.get(c.partner)!; if (p.died < 0) expect(p.partner).toBe(c.id); }
      if (c.home) expect(w.buildings.has(c.home)).toBe(true);
      if (c.work) expect(w.buildings.has(c.work)).toBe(true);
    }
  });
  it('stays bounded', () => { expect(plain(w).length).toBeLessThan(6_000_000); expect(w.events.length).toBeLessThan(2000); });
  it('writes the chronicle from things that happened', () => {
    for (const e of w.events) { expect(e.t).toBeLessThanOrEqual(w.m + 1); for (const [, id] of e.text.matchAll(/\{s:(\d+)/g)) expect(w.settlements.some((s) => s.id === Number(id))).toBe(true); }
    expect(w.events.some((e) => e.kind === 'era')).toBe(true);
  });
});

describe('daily life', () => {
  const sim = run(new Sim(terrain), 1200);
  const living = [...sim.w.citizens.values()].filter((c) => c.died < 0);
  it('puts every visitor’s copy of a person in the same place, whenever they start watching', () => {
    const a = new Agenda(sim), b = new Agenda(new Sim(terrain, sim.clone()));
    const t = 1200 * 3;
    for (const c of living.slice(0, 60)) {
      let la = a.leg(c, t + 0.02); for (let k = 0; k < 40 && la.t1 <= t + 0.6; k++) la = a.leg(c, la.t1 + 1e-6);
      const lb = b.leg(c, t + 0.6);
      expect([lb.t0, lb.t1, lb.doing, [...lb.k]]).toEqual([la.t0, la.t1, la.doing, [...la.k]]);
    }
  });
  it('keeps people on the map and gives everyone something to do', () => {
    const a = new Agenda(sim);
    for (const c of living) for (const f of [0.1, 0.4, 0.7]) { const l = a.leg(c, 3600 + f); expect(l.doing.length).toBeGreaterThan(3); for (let i = 0; i < l.k.length; i += 5) { expect(l.k[i + 1]).toBeGreaterThanOrEqual(0); expect(l.k[i + 1]).toBeLessThanOrEqual(N); expect(l.k[i + 2]).toBeGreaterThanOrEqual(0); expect(l.k[i + 2]).toBeLessThanOrEqual(N); } }
  });
});

describe('a wave of arrivals', () => {
  it('does not empty the world a lifetime later', () => {
    const pop = (s: Sim) => [...s.w.citizens.values()].filter((c) => c.died < 0).length;
    const start = 230 * 12, sim = run(new Sim(terrain), start), before = pop(sim);
    run(sim, start + 1, { [start + 1]: Array.from({ length: 1000 }, (_, i) => reg(i + 1, `Guest ${i}`)) });
    expect(pop(sim)).toBeGreaterThan(before + 900);
    let low = Infinity;
    for (let y = 1; y <= 160; y++) { run(sim, start + 1 + y * 12); low = Math.min(low, pop(sim)); }
    expect(low).toBeGreaterThan(before * 0.75);
  }, 90_000);
});
