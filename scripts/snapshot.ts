/**
 * Publishes world state so visitors do not have to simulate from year 0.
 *
 *   npm run snapshot                writes public/world/genesis.txt, a state with no registrations. Only for a world nobody has
 *                                   joined yet: browsers reject a state that misses citizens and start from year 0 instead
 *   npm run snapshot -- --publish   folds in the registrations from Supabase and uploads the result
 *                                   (needs SUPABASE_URL and SUPABASE_SECRET_KEY in the environment; never ship that key to a browser)
 *
 * A snapshot is an optimization, never an authority: clients recompute the same state without it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { makeTerrain } from '../src/sim/terrain';
import { effectiveMonth, Sim } from '../src/sim/world';
import { packWorld } from '../src/sim/pack';
import { EPOCH_MS, WORLD_ID, WORLD_MONTH_MS, WORLD_SEED } from '../src/shared/config';
import type { Registration } from '../src/sim/types';

const publish = process.argv.includes('--publish');
const now = Date.now();
let epoch = EPOCH_MS, monthMs = WORLD_MONTH_MS, regs: Registration[] = [], db: import('@supabase/supabase-js').SupabaseClient | null = null;

if (publish) {
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY first.'); process.exit(1); }
  db = createClient(url, key, { auth: { persistSession: false } });
  const { data: clock, error } = await db.rpc('world_clock', { p_world: WORLD_ID }).single<{ epoch_ms: number; month_ms: number }>();
  if (error) throw error;
  epoch = Number(clock.epoch_ms); monthMs = Number(clock.month_ms);
  for (let from = 0; ;) {
    const { data, error: e } = await db.rpc('citizens_since', { p_world: WORLD_ID, p_seq: from, p_limit: 1000 });
    if (e) throw e;
    const rows = data as { seq: number; pid: string; at_ms: number; name: string | null; look: never; traits: number[] }[];
    regs.push(...rows.map((r) => ({ seq: Number(r.seq), pid: r.pid, at: Number(r.at_ms), name: r.name ?? 'A quiet neighbour', look: r.look, traits: r.traits })));
    if (rows.length < 1000) break;
    from = Number(rows[rows.length - 1].seq);
  }
}
// Stay a couple of months behind so a late registration cannot invalidate what was just published.
const target = Math.max(1, Math.floor((now - epoch) / monthMs) - (publish ? 2 : 0));
const by = new Map<number, Registration[]>();
for (const r of regs) { const m = effectiveMonth(r.at, epoch, monthMs); (by.get(m) ?? by.set(m, []).get(m)!).push(r); }
const t0 = performance.now();
const sim = new Sim(makeTerrain(WORLD_SEED));
while (sim.w.m < target) sim.step((by.get(sim.w.m + 1) ?? []).sort((a, b) => a.seq - b.seq));
const text = await packWorld(sim.w);
console.log(`year ${(sim.w.m / 12).toFixed(1)}, ${sim.w.settlements.reduce((a, s) => a + s.pop, 0)} people, ${(text.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (db) {
  const { error } = await db.from('world_snapshots').upsert({ world_id: WORLD_ID, month: sim.w.m, reg_seq: sim.w.regSeq, state: text });
  if (error) throw error;
  await db.from('world_snapshots').delete().eq('world_id', WORLD_ID).lt('month', sim.w.m - 1460);
  console.log('published');
} else { mkdirSync('public/world', { recursive: true }); writeFileSync('public/world/genesis.txt', text); }
