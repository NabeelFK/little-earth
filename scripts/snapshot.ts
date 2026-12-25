/**
 * Publishes world state so visitors do not have to simulate from year 0.
 *
 *   npm run snapshot                writes public/world/genesis.txt, a state with no registrations. Only for a world nobody has
 *                                   joined yet: browsers reject a state that misses citizens and start from year 0 instead
 *   npm run snapshot:check          works out the state a publish would upload, runs every check, and uploads nothing.
 *                                   Reads with the public key that every visitor has
 *   npm run snapshot -- --publish   the same, then uploads it
 *                                   (needs SUPABASE_URL and SUPABASE_SECRET_KEY in the environment; never ship that key to a browser)
 *
 * Browsers trust a snapshot that lists the right citizens, so nothing is uploaded unless it repeats the history already in use.
 * Logs may be public: they hold counts and error codes, never names or rows.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { makeTerrain } from '../src/sim/terrain';
import { effectiveMonth, Sim } from '../src/sim/world';
import { packWorld, unpackWorld } from '../src/sim/pack';
import { sanitizeLook, sanitizeTraits } from '../src/net/names';
import { EPOCH_MS, WORLD_ID, WORLD_MONTH_MS, WORLD_SEED } from '../src/shared/config';
import type { Registration, World } from '../src/sim/types';

const publish = process.argv.includes('--publish'), shared = publish || process.argv.includes('--check');
const stop = (why: string): never => { console.error(`Nothing was published. ${why}`); process.exit(1); };
const plain = (w: World) => JSON.stringify({ ...w, citizens: [...w.citizens.values()], buildings: [...w.buildings.values()], roads: [...w.roads] });
/** Two worlds with the same counters and the same position in the random sequence have lived the same history. Names are left out: they can be removed. */
const mark = (w: World) => [w.m, w.rng, w.nextC, w.nextB, w.nextE, w.bornTotal, w.regCount, w.regSeq].join();
/** The database refuses 8 MB. */
const LIMIT = 7_900_000, KEEP_MONTHS = 144;

const regs: Registration[] = [], known: World[] = [];
let db: import('@supabase/supabase-js').SupabaseClient | null = null;
async function rpc<T>(name: string, args: object = {}): Promise<T> {
  const { data, error } = await db!.rpc(name, { p_world: WORLD_ID, ...args });
  return error ? stop(`${name} failed (${error.code || 'no answer'}).`) : (data as T);
}

if (shared) {
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL || (publish ? '' : process.env.VITE_SUPABASE_URL), key = publish ? process.env.SUPABASE_SECRET_KEY : process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) stop(publish ? 'Set SUPABASE_URL and SUPABASE_SECRET_KEY first.' : 'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY first.');
  db = createClient(url!, key!, { auth: { persistSession: false } });
  const [clock] = await rpc<{ seed: number; epoch_ms: number; month_ms: number }[]>('world_clock');
  if (!clock || clock.seed !== WORLD_SEED || Number(clock.epoch_ms) !== EPOCH_MS || clock.month_ms !== WORLD_MONTH_MS) stop('The database and this code describe different worlds.');
  for (let from = 0; ;) {
    const rows = await rpc<{ seq: number; pid: string; at_ms: number; name: string | null; look: never; traits: number[] }[]>('citizens_since', { p_seq: from, p_limit: 1000 });
    regs.push(...rows.map((r) => ({ seq: Number(r.seq), pid: r.pid, at: Number(r.at_ms), name: r.name ?? 'A quiet neighbour', look: sanitizeLook(r.look), traits: sanitizeTraits(r.traits) })));
    if (rows.length < 1000) break;
    from = Number(rows[rows.length - 1].seq);
  }
  if (regs.some((r, i) => r.seq !== i + 1)) stop('The list of citizens has gaps.');
  // History this one has to agree with: the state shipped with the page, and the last one published.
  known.push(await unpackWorld(readFileSync('public/world/genesis.txt', 'utf8')));
  const last = await rpc<string | null>('latest_snapshot');
  if (last) known.push(await unpackWorld(last).catch(() => stop('The snapshot now in the database cannot be read. Delete it, then run this again.')));
}
// Stay a couple of months behind so a late registration cannot invalidate what was just published.
const target = Math.max(1, Math.floor((Date.now() - EPOCH_MS) / WORLD_MONTH_MS) - (shared ? 2 : 0));
const by = new Map<number, Registration[]>();
for (const r of regs) { const m = effectiveMonth(r.at, EPOCH_MS, WORLD_MONTH_MS); (by.get(m) ?? by.set(m, []).get(m)!).push(r); }
const t0 = performance.now();
const sim = new Sim(makeTerrain(WORLD_SEED));
while (sim.w.m < target) {
  sim.step((by.get(sim.w.m + 1) ?? []).sort((a, b) => a.seq - b.seq));
  for (const k of known) if (k.m === sim.w.m && mark(k) !== mark(sim.w)) stop(`History differs from the ${k === known[0] ? 'state shipped with the page' : 'last snapshot'} at month ${k.m}. Either the simulation rules changed or that state is wrong.`);
}
const text = await packWorld(sim.w);
if (plain(await unpackWorld(text)) !== plain(sim.w)) stop('The packed state does not unpack to the same world.');
if (text.length > LIMIT) stop(`The state is ${(text.length / 1e6).toFixed(1)} MB, which is more than the database accepts.`);
console.log(`year ${(sim.w.m / 12).toFixed(1)}, ${sim.w.settlements.reduce((a, s) => a + s.pop, 0)} people, ${sim.w.regCount} of ${regs.length} registrations, ${(text.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (publish) {
  const { error } = await db!.from('world_snapshots').upsert({ world_id: WORLD_ID, month: sim.w.m, reg_seq: sim.w.regSeq, state: text });
  if (error) stop(`The upload failed (${error.code || 'no answer'}).`);
  // Asked for the way a visitor asks. Older copies go only once the new one is known to be readable.
  if ((await rpc<string | null>('latest_snapshot')) !== text) { console.error('Uploaded, but visitors are being given something else. Look at world_snapshots.'); process.exit(1); }
  const old = await db!.from('world_snapshots').delete().eq('world_id', WORLD_ID).lt('month', sim.w.m - KEEP_MONTHS);
  console.log(old.error ? `published, but old copies could not be removed (${old.error.code})` : 'published and read back');
} else if (shared) console.log(`checks passed against ${known.length > 1 ? 'the shipped state and the last snapshot' : 'the shipped state; no snapshot is stored yet'}. Nothing was uploaded.`);
else { mkdirSync('public/world', { recursive: true }); writeFileSync('public/world/genesis.txt', text); }
