/** Runs the world headless and prints how it grew. Usage: npm run simulate -- [years] [seed] */
import { makeTerrain } from '../src/sim/terrain';
import { Sim } from '../src/sim/world';
import { KIND, ERAS } from '../src/sim/catalog';
import { WORLD_SEED } from '../src/shared/config';

const years = Number(process.argv[2] ?? 200), seed = Number(process.argv[3] ?? WORLD_SEED);
let t0 = performance.now();
const terrain = makeTerrain(seed);
console.log('terrain', (performance.now() - t0).toFixed(0), 'ms, trees', terrain.trees.length / 5);
t0 = performance.now();
const sim = new Sim(terrain);
for (let y = 1; y <= years; y++) {
  for (let m = 0; m < 12; m++) sim.step();
  if (y % 20 === 0) console.log(`y${y}`.padEnd(6), sim.w.settlements.map((s) => `${s.name}:${s.pop}/${ERAS[s.era].name.split(' ')[0]}/r${s.r}/f${s.food | 0} w${s.wood | 0} s${s.stone | 0} g${s.goods | 0}`).join(' | '), `${(performance.now() - t0) | 0}ms`);
}
const kinds: Record<string, number> = {};
for (const b of sim.w.buildings.values()) kinds[b.kind] = (kinds[b.kind] ?? 0) + 1;
console.log(kinds, 'buildings', sim.w.buildings.size, 'roads', sim.w.roads.filter((r) => r).length, 'bridges', sim.w.bridges, 'citizens kept', sim.w.citizens.size);
console.log('techs', sim.w.techs.map((t) => `${t.id}@${(t.t / 12) | 0}`).join(' '));
const homeless = [...sim.w.citizens.values()].filter((c) => c.died < 0 && !c.home).length, idle = [...sim.w.citizens.values()].filter((c) => c.died < 0 && c.job === 'forager').length;
console.log({ homeless, idle, events: sim.w.events.length, json: JSON.stringify({ ...sim.w, citizens: [...sim.w.citizens.values()], buildings: [...sim.w.buildings.values()] }).length });
for (const e of sim.w.events.filter((e) => e.imp === 3).slice(-40)) console.log(`  y${(e.t / 12) | 0}`, e.text);
void KIND;
