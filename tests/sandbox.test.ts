import { beforeAll, describe, expect, it, vi } from 'vitest';
import { planYear, SPEEDS, speedNote, TIMETABLE, worldSpan } from '../src/app/pace';
import { EPOCH_MS, WORLD_MONTH_MS, WORLD_SEED } from '../src/shared/config';
import type { Clock, FromWorker, ToWorker } from '../src/shared/protocol';
import { makeTerrain } from '../src/sim/terrain';
import { Sim } from '../src/sim/world';
import type { World } from '../src/sim/types';

describe('the time panel', () => {
  it('states what the world’s own clock says', () => expect(TIMETABLE).toEqual([['10 minutes', '1 day'], ['30 minutes', '1 month'], ['1 hour', '2 months'], ['6 hours', '1 year'], ['24 hours', '4 years'], ['1 week', '28 years'], ['30 days', '120 years'], ['365 days', '1,460 years']]));
  it('agrees with the clock the simulation runs on', () => { expect(WORLD_MONTH_MS).toBe(1_800_000); expect(worldSpan(WORLD_MONTH_MS * 12)).toBe('1 year'); expect(EPOCH_MS).toBe(Date.UTC(2026, 9, 28)); });
  it('describes every speed', () => expect(SPEEDS.map(speedNote)).toEqual(['paused', 'one year every 6 hours', 'one year every 36 minutes', 'one year every 3.6 minutes', 'about 3 years a minute', 'about 28 years a minute', 'about 56 years a minute']));
});

describe('asking for a year', () => {
  const now = 230 * 12 + 5.5;
  it('goes forward to the first moment of that year', () => { expect(planYear('231', now)).toEqual({ to: 2772 }); expect(planYear(' 1,230 ', now)).toEqual({ to: 14_760 }); });
  it('begins again to reach an earlier year', () => { expect(planYear('100', now)).toEqual({ restart: 100 }); expect(planYear('0', now)).toEqual({ restart: 0 }); });
  it.each(['', 'soon', '-5', '1.5', '1e3', '0x10', '230', '1231', '10001', '99999999999999999999', 'Infinity'])('explains why not for %j', (s) => expect(planYear(s, now)).toHaveProperty('say'));
  it('will not go back further than a link may open', () => expect(planYear('2000', 3000 * 12)).toHaveProperty('say'));
});

describe('jumping in the worker', () => {
  const out: FromWorker[] = []; let send: (m: ToWorker) => void;
  const clock = (sim: number): Clock => ({ real: Date.now(), sim, simRate: 0, day: 1.5, dayRate: 0 });
  const until = async (type: FromWorker['type']) => vi.waitFor(() => { const m = out.find((x) => x.type === type); if (!m) throw new Error(`no ${type} yet`); return m; }, { timeout: 60_000, interval: 5 });
  const world = async () => { out.length = 0; send({ type: 'ask', q: 1, what: 'export', arg: 0 }); return ((await until('answer')) as { data: World }).data; };
  const plain = (w: World) => JSON.stringify({ ...w, citizens: [...w.citizens.values()], buildings: [...w.buildings.values()], roads: [...w.roads] });
  beforeAll(async () => {
    const self = { postMessage: (m: FromWorker) => out.push(m), onmessage: null as ((e: { data: ToWorker }) => void) | null }; vi.stubGlobal('self', self);
    await import('../src/worker/sim.worker'); send = (data) => self.onmessage!({ data });
    send({ type: 'init', seed: WORLD_SEED, epochMs: 0, monthMs: WORLD_MONTH_MS, clock: clock(3), regs: [], snapshot: null });
  }, 60_000);
  it('arrives at the same world as living through it', async () => {
    out.length = 0; send({ type: 'jump', to: 363 }); expect(await until('landed')).toEqual({ type: 'landed', m: 363 });
    expect(out.filter((m) => m.type === 'jumping').length).toBeGreaterThan(1);
    const slow = new Sim(makeTerrain(WORLD_SEED)); while (slow.w.m < 363) slow.step(); expect(plain(await world())).toBe(plain(slow.w));
  }, 60_000);
  it('stops where it is when asked, and stays there', async () => {
    out.length = 0; send({ type: 'jump', to: 12_000 }); await until('jumping'); send({ type: 'stop' }); const { m } = (await until('landed')) as { m: number };
    expect(m).toBeGreaterThan(363); expect(m).toBeLessThan(2000); await new Promise((r) => setTimeout(r, 300)); expect((await world()).m).toBe(m);
  }, 60_000);
  it('shows nothing from the years in between, and answers questions only on arrival', async () => {
    const { m } = await world(); out.length = 0; send({ type: 'jump', to: m + 90 }); send({ type: 'ask', q: 2, what: 'export', arg: 0 }); send({ type: 'names', hidden: [] }); await until('answer');
    const told = out.filter((x) => x.type !== 'jumping' && x.type !== 'legs'); expect(told.slice(0, 3).map((x) => x.type)).toEqual(['view', 'landed', 'answer']);
    expect(told[0]).toMatchObject({ view: { m: m + 90 } }); expect((told[2] as { data: World }).data.m).toBe(m + 90);
  }, 60_000);
  it('answers a jump to the past without moving', async () => { const { m } = await world(); out.length = 0; send({ type: 'jump', to: 5 }); expect(await until('landed')).toEqual({ type: 'landed', m }); });
});
