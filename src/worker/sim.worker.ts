/// <reference lib="webworker" />
import { makeTerrain, N } from '../sim/terrain';
import { effectiveMonth, Sim } from '../sim/world';
import { Agenda, BOAT_BASE, VEHICLE_BASE, type Leg } from '../sim/agenda';
import { ERAS, KIND, TRAITS } from '../sim/catalog';
import { REG_BASE, RULES_VERSION, type Citizen, type Registration, type World } from '../sim/types';
import { dayAt, simAt, type BuildingInfo, type Clock, type FromWorker, type PersonRef, type Profile, type Rich, type SearchHit, type ToWorker, type ViewState } from '../shared/protocol';

const post = (m: FromWorker, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr);

let sim: Sim, agenda: Agenda, clock: Clock, epochMs = 0, monthMs = 1;
let regs: Registration[] = [];
let hidden = new Set<number>();
/** Earlier states to fall back to when a registration turns up late. */
let saves: World[] = [];
let pending: Citizen[] = [];
const legEnd = new Map<number, number>();
let focus: [number, number] = [N / 2, N / 2];
let ready = false;

const eff = (r: Registration) => effectiveMonth(r.at, epochMs, monthMs);
const now = () => simAt(clock, Date.now());
const today = () => dayAt(clock, Date.now());

/* ---------------------------------------------------------------- names */

function nameOf(c: Citizen): string {
  if (c.reg) { if (hidden.has(c.reg)) return 'A quiet neighbour'; return c.given; }
  return `${c.given} ${c.family}`;
}
const ref = (id: number): PersonRef | null => {
  const c = person(id);
  return c ? { id, name: nameOf(c), alive: c.died < 0 || c.died > now() } : null;
};
const person = (id: number) => sim.w.citizens.get(id) ?? pending.find((p) => p.id === id);
const settlementName = (id: number) => sim.w.settlements[id - 1]?.name ?? 'the wilds';

function rich(text: string): Rich {
  const out: Rich = [];
  let last = 0;
  for (const m of text.matchAll(/\{([csb]):(\d+)(?:\|([^}]*))?\}/g)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const id = Number(m[2]);
    if (m[1] === 'c') { const c = person(id); out.push(c ? { c: id, label: nameOf(c) } : 'someone long gone'); }
    else if (m[1] === 's') out.push({ s: id, label: settlementName(id) });
    else out.push(sim.w.buildings.has(id) ? { b: id, label: m[3] ?? 'building' } : m[3] ?? 'building');
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/* ---------------------------------------------------------------- stepping */

function stepOnce(keep = true) {
  const m = sim.w.m + 1;
  sim.step(regs.filter((r) => r.seq > 0 && eff(r) === m).sort((a, b) => a.seq - b.seq));
  if (keep && sim.w.m % 12 === 0) { saves.push(sim.clone()); if (saves.length > 4) saves.shift(); }
}

/** A state is only usable if it folded in exactly the registrations we know took effect by then. */
function matches(w: World): boolean {
  if (w.v !== RULES_VERSION || w.seed !== sim.terrain.seed) return false;
  let n = 0, top = 0;
  for (const r of regs) if (eff(r) <= w.m) { n++; top = Math.max(top, r.seq); }
  return n === w.regCount && top === w.regSeq;
}

function restart(from: World | null) { sim = new Sim(sim.terrain, from ? structuredClone(from) : undefined); }

function rewind() {
  if (matches(sim.w)) return;
  while (saves.length && !matches(saves[saves.length - 1])) saves.pop();
  restart(saves[saves.length - 1] ?? null);
}

/** Runs the simulation up to the present. Returns true if anything changed. */
function catchUp(budgetMs: number, report = false): boolean {
  const target = Math.floor(now()), t0 = performance.now(), start = sim.w.m;
  let last = t0;
  while (sim.w.m < target) {
    stepOnce();
    const t = performance.now();
    if (report && t - last > 60) { last = t; post({ type: 'progress', year: Math.floor(sim.w.m / 12), of: Math.floor(target / 12) }); }
    if (t - t0 > budgetMs) break;
  }
  return sim.w.m !== start;
}

/** Where a jump is heading, or 0. Each piece is short, so a request to stop is heard between two of them. */
let jumpTo = 0, told = 0;
/** Whatever arrives during a jump waits for the end, so nobody is shown a year in between. */
let held: ToWorker[] = [];
/** Just landed: people get their places as soon as the page confirms the new date. */
let fresh = false;
function leap() {
  if (!jumpTo) return;
  try {
    const t0 = performance.now();
    while (sim.w.m < jumpTo && performance.now() - t0 < 120) stepOnce(jumpTo - sim.w.m < 48);
    if (sim.w.m >= jumpTo) land(); else { if (t0 - told > 250) { told = t0; post({ type: 'jumping', m: sim.w.m }); } setTimeout(leap); }
  } catch (e) { post({ type: 'error', message: String((e as Error).stack ?? e) }); land(); }
}
function land() {
  jumpTo = 0; fresh = true;
  if (saves.at(-1)?.m !== sim.w.m) { saves.push(sim.clone()); if (saves.length > 4) saves.shift(); }
  publish();
  post({ type: 'landed', m: sim.w.m });
  const late = held; held = []; for (const m of late) receive(m);
}

function publish() {
  const { w } = sim;
  pending = regs.filter((r) => eff(r) > w.m && !w.citizens.has(REG_BASE + r.seq)).map((r) => sim.newcomer(r, w.m));
  agenda.refresh(sim);
  const view: ViewState = {
    m: w.m,
    buildings: [...w.buildings.values()].map((b) => ({ id: b.id, kind: b.kind, x: b.x, z: b.z, w: b.w, d: b.d, rot: b.rot, sid: b.sid, era: b.era, seed: b.seed, t0: b.t0, t1: b.t1, name: b.name })),
    settlements: w.settlements.map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z, era: s.era, pop: s.pop, r: s.r, founded: s.founded, hungry: s.hungry })),
    citizens: [], vehicles: [], boats: [],
    roads: w.roads.slice(),
    events: w.events.map((e) => ({ ...e, text: rich(e.text) })),
    history: w.history.map((h) => ({ y: h.y, pop: h.pop })),
    techs: w.techs.map((t) => t.id),
  };
  for (const c of [...w.citizens.values(), ...pending]) {
    if (c.died >= 0 && c.died < w.m) continue;
    const root = c.line && c.line !== c.id ? c.line : undefined;
    view.citizens.push({ id: c.id, name: nameOf(c), look: c.look, born: c.born, died: c.died, sid: c.sid, reg: c.reg, heirOf: root && w.citizens.get(root)?.heir === c.id ? root : undefined, job: c.job, pending: pending.includes(c) });
  }
  for (const s of w.settlements) {
    for (let v = 0; v < agenda.vehicleCount(s); v++) view.vehicles.push({ sid: s.id, id: VEHICLE_BASE + s.id * 1000 + v, era: s.era });
    for (let v = 0; v < agenda.boatCount(s); v++) view.boats.push({ sid: s.id, id: BOAT_BASE + s.id * 1000 + v });
  }
  post({ type: 'view', view });
  legEnd.clear();
  roster = null;
}

/* ---------------------------------------------------------------- walking */

type Agent = { id: number; make: (t: number) => Leg | null; x: number; z: number };
let roster: Agent[] | null = null;

function agents(): Agent[] {
  if (roster) return roster;
  const { w } = sim;
  const out: Agent[] = [];
  for (const c of [...w.citizens.values(), ...pending]) {
    if (c.died >= 0 && c.died < w.m) continue;
    const b = w.buildings.get(c.home), s = w.settlements[c.sid - 1];
    out.push({ id: c.id, make: (t) => agenda.leg(c, t), x: b?.x ?? s.x, z: b?.z ?? s.z });
  }
  for (const s of w.settlements) {
    for (let v = 0; v < agenda.vehicleCount(s); v++) out.push({ id: VEHICLE_BASE + s.id * 1000 + v, make: (t) => agenda.vehicleLeg(s, v, t), x: s.x, z: s.z });
    for (let v = 0; v < agenda.boatCount(s); v++) out.push({ id: BOAT_BASE + s.id * 1000 + v, make: (t) => agenda.boatLeg(s, v, t), x: s.x, z: s.z });
  }
  const [fx, fz] = focus;
  out.sort((a, b) => Math.abs(a.x - fx) + Math.abs(a.z - fz) - Math.abs(b.x - fx) - Math.abs(b.z - fz));
  roster = out;
  return out;
}

/** Keeps every agent supplied with movement slightly ahead of the clock, nearest first. */
function feed(budgetMs: number) {
  const t = today(), ahead = Math.max(0.01, clock.dayRate * 4000), t0 = performance.now();
  let batch: Leg[] = [];
  const flush = () => { if (batch.length) post({ type: 'legs', legs: batch }, batch.map((l) => l.k.buffer as ArrayBuffer)); batch = []; };
  for (const a of agents()) {
    let end = legEnd.get(a.id);
    if (end !== undefined && (end > t + ahead || clock.dayRate === 0)) continue;
    if (end !== undefined && end < t - 1) end = undefined;
    const leg = a.make(end === undefined ? t : Math.max(end + 1e-7, t - 0.5));
    if (!leg) { legEnd.set(a.id, t + 0.05); continue; }
    legEnd.set(a.id, leg.t1);
    batch.push(leg);
    if (batch.length >= 120) flush();
    if (performance.now() - t0 > budgetMs) break;
  }
  flush();
}

/* ---------------------------------------------------------------- questions */

function address(id: number): { id: number; label: string } | null {
  const b = sim.w.buildings.get(id);
  if (!b) return null;
  const street = b.street ? `${b.no} ${b.street}` : `near ${settlementName(b.sid)}`;
  return { id, label: b.name ? `${b.name}, ${street}` : `${KIND[b.kind].name[0].toUpperCase()}${KIND[b.kind].name.slice(1)}, ${street}` };
}

function profile(id: number): Profile | null {
  const c = person(id);
  if (!c) return null;
  const t = now(), dead = c.died >= 0 && c.died <= t;
  const list = (ids: number[]) => ids.map(ref).filter((r): r is PersonRef => !!r);
  const root = c.line && c.line !== c.id ? sim.w.citizens.get(c.line) : undefined;
  return {
    id, name: nameOf(c), family: c.family, look: c.look, traits: c.traits.map((i) => TRAITS[i]).filter(Boolean),
    born: c.born, died: dead ? c.died : -1, age: Math.max(0, Math.floor(((dead ? c.died : t) - c.born) / 12)), job: c.job, pending: pending.includes(c),
    sid: c.sid, settlement: settlementName(c.sid), home: address(c.home), work: address(c.work),
    partner: c.partner ? ref(c.partner) : null, parents: list(c.parents), kids: list(c.kids), friends: list(c.friends),
    log: c.log.filter((e) => e.t <= t).sort((a, b) => a.t - b.t).map((e) => ({ t: e.t, text: rich(e.text), big: !!e.big })),
    reg: c.reg, pid: c.reg ? regs.find((r) => r.seq === c.reg)?.pid ?? null : null,
    heir: c.heir && dead ? ref(c.heir) : null, lineOf: root ? ref(root.id) : null,
  };
}

function buildingInfo(id: number): BuildingInfo | null {
  const b = sim.w.buildings.get(id);
  if (!b) return null;
  const k = KIND[b.kind], a = address(id)!;
  const ids = (k.beds ? sim.residents : sim.workers).get(id) ?? [];
  return {
    id, kind: b.kind, title: b.name ?? k.name[0].toUpperCase() + k.name.slice(1), address: `${b.street ? `${b.no} ${b.street}, ` : ''}${settlementName(b.sid)}`,
    built: b.t0, done: b.t1, era: ERAS[b.era].name, people: ids.map(ref).filter((r): r is PersonRef => !!r && r.alive), role: k.beds ? 'home' : k.jobs ? 'work' : 'open',
    ...(a ? {} : {}),
  };
}

function search(q: string): SearchHit[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const hits: (SearchHit & { rank: number })[] = [];
  const t = now();
  for (const c of [...sim.w.citizens.values(), ...pending]) {
    const name = nameOf(c), i = name.toLowerCase().indexOf(s);
    if (i < 0 || c.born > t) continue;
    const alive = c.died < 0 || c.died > t;
    if (!alive && !c.reg) continue;
    hits.push({ id: c.id, name, visitor: !!c.reg, alive, note: alive ? `${Math.floor((t - c.born) / 12)}, ${c.job || 'at home'} in ${settlementName(c.sid)}` : `Lived in ${settlementName(c.sid)} until year ${Math.floor(c.died / 12)}`, rank: (c.reg ? 0 : 10) + (alive ? 0 : 3) + (i === 0 ? 0 : 2) });
  }
  return hits.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).slice(0, 12).map(({ rank: _r, ...h }) => h);
}

/* ---------------------------------------------------------------- loop */

let shown = 0;
function loop() {
  if (!ready || jumpTo) return;
  try {
    const pace = clock.simRate * monthMs, fast = pace > 4;
    // At a sandbox's highest speeds, fewer and larger steps: redrawing the towns costs more than simulating them.
    if ((pace < 2000 || performance.now() - shown > 900) && catchUp(fast && pace < 2000 ? 160 : 400)) {
      shown = performance.now(); publish();
      if (sim.w.m % 12 === 0 && !fast) post({ type: 'save', world: sim.clone() });
    }
    feed(45);
  } catch (e) { post({ type: 'error', message: String((e as Error).stack ?? e) }); }
}

self.onmessage = (ev: MessageEvent<ToWorker>) => receive(ev.data);
function receive(m: ToWorker) {
  if (jumpTo && (m.type === 'ask' || m.type === 'names' || m.type === 'regs')) { held.push(m); return; }
  try {
    switch (m.type) {
      case 'warm': if (!sim) sim = new Sim(makeTerrain(m.seed)); break;
      case 'init': {
        ({ epochMs, monthMs, clock } = m);
        regs = m.regs; saves = []; legEnd.clear(); pending = [];
        const terrain = sim?.terrain.seed === m.seed ? sim.terrain : makeTerrain(m.seed);
        sim = new Sim(terrain);
        if (m.snapshot && m.snapshot.m <= Math.floor(now()) && matches(m.snapshot)) { restart(m.snapshot); saves.push(sim.clone()); }
        catchUp(Infinity, true);
        agenda = new Agenda(sim);
        publish();
        ready = true;
        feed(600);
        post({ type: 'save', world: sim.clone() });
        break;
      }
      case 'regs': {
        const known = new Set(regs.map((r) => r.seq));
        const fresh = m.regs.filter((r) => !known.has(r.seq));
        if (!fresh.length) break;
        regs = [...regs, ...fresh];
        rewind(); catchUp(Infinity); publish(); feed(120);
        break;
      }
      case 'names': hidden = new Set(m.hidden); if (ready) publish(); break;
      case 'clock': clock = m.clock; legEnd.clear(); if (fresh) { fresh = false; feed(120); } break;
      case 'jump': if (ready && !jumpTo && m.to > sim.w.m) { jumpTo = m.to; told = 0; leap(); } else if (!jumpTo) post({ type: 'landed', m: sim.w.m }); break;
      case 'stop': if (jumpTo) land(); break;
      case 'near': focus = [m.x, m.z]; roster = null; break;
      case 'ask': {
        const data = !ready ? null
          : m.what === 'profile' ? profile(Number(m.arg))
          : m.what === 'building' ? buildingInfo(Number(m.arg))
          : m.what === 'search' ? search(String(m.arg))
          : m.what === 'byPid' ? (() => { const r = regs.find((q) => q.pid === m.arg); return r ? REG_BASE + r.seq : null; })()
          : sim.clone();
        post({ type: 'answer', q: m.q, data });
        break;
      }
    }
  } catch (e) { post({ type: 'error', message: String((e as Error).stack ?? e) }); }
}
setInterval(loop, 400);
