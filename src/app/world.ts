import { get, set } from 'idb-keyval';
import { DAYS_PER_MONTH, MONTHS_PER_YEAR, worldTime } from '../shared/time';
import { EPOCH_MS, WORLD_MONTH_MS, WORLD_SEED } from '../shared/config';
import { dayAt, simAt, type Clock, type FromWorker, type Profile, type SearchHit, type ToWorker, type BuildingInfo } from '../shared/protocol';
import { REG_BASE, type Registration, type World } from '../sim/types';
import { unpackWorld } from '../sim/pack';
import { LocalRegistry, store as kv } from '../net/local';
import { JoinError, type JoinRequest, type Registry } from '../net/registry';
import { humanCheck, SITE_KEY } from './check';
import { sandboxStart } from './links';
import { LAST_YEAR, MAX_JUMP } from './pace';
import { Engine, type Pick } from '../render/engine';
import { setUi, toast, useUi, type Status } from './store';

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined, SUPA_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const params = new URLSearchParams(location.search);
export const isSandbox = params.has('sandbox');

/** Connects the registry, the simulation worker and the engine, and mirrors slow-changing facts into the interface store. */
export class WorldClient {
  engine: Engine;
  registry!: Registry;
  private worker: Worker;
  private genesis: Promise<string | null> | null;
  private asks = new Map<number, (v: unknown) => void>(); private q = 0;
  private regs: Registration[] = [];
  private epochMs = EPOCH_MS; private monthMs = WORLD_MONTH_MS;
  private clock!: Clock;
  private key = 'local'; private first = true; private lastPoll = 0; private fails = 0; private timer = 0; private stopped = false;

  constructor(canvas: HTMLCanvasElement) {
    performance.mark('le:start');
    // The worker and the download get going first; this thread is about to be busy building the landscape.
    this.worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module' });
    this.post({ type: 'warm', seed: WORLD_SEED });
    this.genesis = fetch(`${import.meta.env.BASE_URL}world/genesis.txt`).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    this.engine = new Engine(canvas, WORLD_SEED);
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
    this.worker.onerror = (e) => setUi({ fatal: e.message || 'The world could not start in this browser.' });
    this.engine.onPick = (p) => this.picked(p);
    this.engine.onFollowLost = () => setUi({ following: 0 });
    this.engine.onUserMove = () => { const was = useUi.getState(); if (was.cinematic) this.tour(false); else if (was.following) this.follow(0); };
    this.engine.onShot = (caption) => setUi({ caption });
    performance.mark('le:landscape');
    void this.engine.warm().then(() => performance.mark('le:shaders')); performance.mark('le:warm-called');
    void this.boot();
  }

  private post(m: ToWorker) { this.worker.postMessage(m); }

  private async boot() {
    let status: Status = 'local', skew = 0, seed = WORLD_SEED;
    if (isSandbox) { this.key = 'sandbox'; status = 'sandbox'; this.epochMs = Date.now() - sandboxStart(params) * this.monthMs; this.registry = new LocalRegistry('sandbox', this.epochMs, () => this.epochMs + this.time() * this.monthMs, false); await LocalRegistry.wipe('sandbox'); }
    else if (SUPA_URL && SUPA_KEY) {
      const { SupabaseRegistry } = await import('../net/supabase'); this.key = 'shared'; this.registry = new SupabaseRegistry(SUPA_URL, SUPA_KEY, SITE_KEY ? humanCheck : undefined);
      if (!SITE_KEY) console.warn('VITE_TURNSTILE_SITE_KEY is not set. If CAPTCHA protection is on in Supabase, nobody can join.');
      try {
        const o = await this.registry.open(); seed = o.seed; this.epochMs = o.epochMs; this.monthMs = o.monthMs; skew = o.skewMs; status = 'live';
        await set('params:shared', o, kv).catch(() => {});
      } catch { status = 'offline'; const o = await get('params:shared', kv).catch(() => null); if (o) { this.epochMs = o.epochMs; this.monthMs = o.monthMs; skew = o.skewMs; } }
    } else this.registry = new LocalRegistry();
    if (seed !== WORLD_SEED) { setUi({ fatal: 'This page is older than the world. Reload to update.' }); return; }
    const cached: Registration[] = isSandbox ? [] : (await get(`regs-cache:${this.key}`, kv).catch(() => null)) ?? [];
    this.regs = this.key === 'shared' ? cached : [];
    if (status !== 'offline') try { this.regs.push(...await this.registry.since(this.regs.at(-1)?.seq ?? 0)); } catch { status = this.key === 'shared' ? 'offline' : status; }
    const now = Date.now(), sim = worldTime({ epochMs: this.epochMs, monthMs: this.monthMs, skewMs: skew }, now);
    this.clock = { real: now, sim, simRate: 1 / this.monthMs, day: sim * DAYS_PER_MONTH, dayRate: DAYS_PER_MONTH / this.monthMs };
    // Best starting point: what this browser saved, the published snapshot, then the one shipped with the page.
    const target = Math.floor(sim), good = (w: World | null | undefined): w is World => !!w && w.seed === seed && w.m <= target && w.m > 0; let snap: World | null = null;
    if (!isSandbox || target > 0) {
      const mine = isSandbox ? null : await get<World>(`world:${this.key}`, kv).catch(() => null); if (good(mine) && this.fits(mine)) snap = mine;
      // About half a megabyte, so a world saved within the last ten years catches up by itself.
      if ((!snap || target - snap.m > 120) && status === 'live') { const s = await this.registry.snapshot(); if (good(s) && this.fits(s) && s.m > (snap?.m ?? -1)) snap = s; }
      if (!snap) { try { const text = await this.genesis; if (text) { const s = await unpackWorld(text); if (good(s) && this.fits(s)) snap = s; } } catch { /* fall back to simulating from year 0 */ } }
    }
    // Far into a sandbox, open on the world shipped with the page and jump from there, where it can be watched and stopped.
    if (isSandbox && snap && target - snap.m > 120) { this.later = sim; this.clock = { ...this.clock, sim: snap.m, day: snap.m * DAYS_PER_MONTH }; }
    setUi({ status, t: this.clock.sim }); performance.mark('le:state');
    this.tally(); this.engine.setClock(this.clock);
    this.post({ type: 'init', seed, epochMs: this.epochMs, monthMs: this.monthMs, clock: this.clock, regs: this.regs, snapshot: snap });
    void this.refreshMine(); this.lastPoll = Date.now(); if (status === 'live') void this.names().catch(() => {});
    this.timer = window.setInterval(() => this.second(), 1000);
    addEventListener('online', this.poke); document.addEventListener('visibilitychange', this.poke);
  }
  private fits(w: World) { let n = 0, top = 0; for (const r of this.regs) if (this.eff(r) <= w.m) { n++; top = Math.max(top, r.seq); } return n === w.regCount && top === w.regSeq; }
  private eff(r: Registration) { const t = (r.at - this.epochMs) / this.monthMs, m = Math.ceil(t); return Math.max(1, m - t < 90_000 / this.monthMs ? m + 1 : m); }

  time() { return this.clock ? simAt(this.clock, Date.now()) : 0; }
  day() { return this.clock ? dayAt(this.clock, Date.now()) : 0; }

  private receive(m: FromWorker) {
    switch (m.type) {
      case 'progress': setUi({ progress: { year: m.year, of: m.of } }); break;
      case 'view': {
        if (useUi.getState().jump) { this.arrival = m; break; }
        if (this.first) performance.mark('le:simulated');
        if (isSandbox && !this.first) this.wait(m.view.m);
        this.engine.setView(m.view);
        setUi({ towns: m.view.settlements, events: m.view.events, history: m.view.history, techs: m.view.techs });
        this.count();
        if (this.first) { this.first = false; this.engine.openShot(); this.engine.start(); performance.mark('le:placed'); setTimeout(() => { performance.mark('le:ready'); setUi({ ready: true, progress: null }); if (this.later) this.jump(this.later); void this.openLink(); }, 60); }
        else void this.refreshOpen();
        break;
      }
      case 'jumping': { const j = useUi.getState().jump; if (j) setUi({ jump: { ...j, at: m.m } }); break; }
      case 'landed': this.land(m.m); break;
      case 'legs': this.engine.addLegs(m.legs); break;
      case 'save': if (!isSandbox) void set(`world:${this.key}`, m.world, kv).catch(() => {}); break;
      case 'answer': this.asks.get(m.q)?.(m.data); this.asks.delete(m.q); break;
      case 'error': console.error(m.message); if (this.first) setUi({ fatal: 'The world could not start in this browser.' }); break;
    }
  }
  private ask<T>(what: 'profile' | 'building' | 'search' | 'byPid' | 'export', arg: string | number): Promise<T> { return new Promise((r) => { const q = ++this.q; this.asks.set(q, r as (v: unknown) => void); this.post({ type: 'ask', q, what, arg }); }); }
  search(s: string) { return this.ask<SearchHit[]>('search', s); }
  profile(id: number) { return this.ask<Profile | null>('profile', id); }

  private count() { const v = this.engine.view; if (!v) return; const t = this.time(); let n = 0; for (const c of v.citizens) if (c.born <= t && (c.died < 0 || c.died > t)) n++; setUi({ population: n }); }

  /** Uses the list every page already holds, so it costs no request. Removing a name keeps its row, so nobody drops out of the count. */
  private tally() { if (this.key === 'shared') setUi({ added: this.regs.length || useUi.getState().status === 'live' ? this.regs.length : null }); }
  private second() {
    if (useUi.getState().jump) return;
    const t = this.time(); setUi({ t }); this.tally();
    this.count();
    const u = useUi.getState();
    if (u.panel === 'citizen' && u.profile) { const a = this.engine.crowd.current(u.profile.id); if (a) { const s = (this.day() - a.t0) * 600; const raw = s < a.arrive ? a.going : a.doing; const text = raw.replace(/\{c:(\d+)\}/g, (_, id) => this.engine.citizen(Number(id))?.name ?? 'a friend'); if (text !== u.doing) setUi({ doing: text }); } else if (u.doing) setUi({ doing: '' }); }
    const { x, z } = this.engine.rig.now; if (Math.abs(x - this.fx) + Math.abs(z - this.fz) > 12) { this.fx = x; this.fz = z; this.post({ type: 'near', x, z }); }
    if (this.key === 'shared' && !document.hidden) { const wait = this.fails ? Math.min(300, 15 * 2 ** this.fails) : 60; if (Date.now() - this.lastPoll > wait * 1000) void this.poll(); }
  }
  private fx = 0; private fz = 0;
  private poke = () => { if (this.key === 'shared' && !document.hidden && Date.now() - this.lastPoll > 10_000) { this.fails = 0; void this.poll(); } };

  /** One small request a minute: only registrations newer than the last one seen. */
  private async poll() {
    this.lastPoll = Date.now();
    try {
      const fresh = await this.registry.since(this.regs.at(-1)?.seq ?? 0);
      if (useUi.getState().status === 'offline') { const o = await this.registry.open(); const now = Date.now(), sim = worldTime({ ...o, skewMs: o.skewMs }, now); this.setClock({ ...this.clock, real: now, sim, day: sim * DAYS_PER_MONTH }); setUi({ status: 'live' }); }
      this.fails = 0; if (fresh.length) this.take(fresh);
      if (Date.now() - this.lastNames > 600_000) await this.names();
    } catch { this.fails++; if (this.fails > 1) setUi({ status: 'offline' }); }
  }
  private lastNames = 0;
  /** Removed and hidden names. Asked for at the start, because a saved world may still hold them. */
  private async names() { const hidden = await this.registry.hidden(); this.lastNames = Date.now(); this.post({ type: 'names', hidden }); }
  private take(fresh: Registration[]) { const seen = new Set(this.regs.map((r) => r.seq)); const add = fresh.filter((r) => !seen.has(r.seq)); if (!add.length) return; this.regs = [...this.regs, ...add].sort((a, b) => a.seq - b.seq); this.tally(); this.post({ type: 'regs', regs: add }); if (this.key === 'shared') void set('regs-cache:shared', this.regs, kv).catch(() => {}); }
  private setClock(c: Clock) { this.clock = c; this.engine.setClock(c); this.engine.crowd.clearLegs(); this.post({ type: 'clock', clock: c }); }

  /** Sandbox only. The shared world's clock is not negotiable. */
  setSpeed(speed: number) { if (!isSandbox || useUi.getState().jump) return; const now = Date.now(); this.setClock({ real: now, sim: this.time(), simRate: speed / this.monthMs, day: this.day(), dayRate: (Math.min(speed, 3) * DAYS_PER_MONTH) / this.monthMs }); setUi({ speed }); }
  private later = 0; private arrival: FromWorker | null = null;
  /** Sandbox only. Holds the clock still while the worker lives through the months in between. */
  jump(to: number) {
    const from = this.time(), end = LAST_YEAR * MONTHS_PER_YEAR; to = Math.min(to, end, from + MAX_JUMP * MONTHS_PER_YEAR); if (!isSandbox || useUi.getState().jump || !(to > from)) return;
    this.later = to; this.arrival = null; setUi({ jump: { from, at: from, to } }); this.engine.frozen = true;
    // Unlike a change of speed, this keeps everyone's current steps, so nobody disappears from the still picture.
    this.clock = { ...this.clock, real: Date.now(), sim: from, simRate: 0, day: this.day(), dayRate: 0 }; this.engine.setClock(this.clock); this.post({ type: 'clock', clock: this.clock }); this.post({ type: 'jump', to: Math.floor(to) });
  }
  stopJump() { if (isSandbox) this.post({ type: 'stop' }); }
  /** Arrives at the exact moment asked for, or at the month a stopped jump had reached. Date and scene change together, between two frames. */
  private land(m: number) {
    const j = useUi.getState().jump; if (!j) return; const sim = m >= Math.floor(j.to) ? j.to : Math.max(j.from, m); this.later = 0;
    this.clock = { ...this.clock, real: Date.now(), sim }; setUi({ jump: null, t: sim }); this.setSpeed(useUi.getState().speed);
    const view = this.arrival; this.arrival = null; if (view) this.receive(view); this.engine.frozen = false;
  }
  /** A sandbox runs no faster than this device can simulate, and does not race to make up for time spent asleep. */
  private wait(m: number) {
    const u = useUi.getState(); if (u.jump) return; const now = Date.now();
    if (m >= LAST_YEAR * MONTHS_PER_YEAR) { if (u.speed) { this.setSpeed(0); toast(`The sandbox ends at year ${LAST_YEAR.toLocaleString('en')}.`); } return; }
    if (this.time() - m > 12 + this.clock.simRate * 2500) { this.clock = { ...this.clock, real: now, sim: m + 0.99, day: this.day() }; this.engine.setClock(this.clock); this.post({ type: 'clock', clock: this.clock }); }
  }

  /* ---------------------------------------------------------------- people */

  async refreshMine() { try { const mine = await this.registry.mine(); setUi({ mine }); this.engine.mine = new Set(mine.map((m) => REG_BASE + m.seq)); } catch { /* shown again on the next poll */ } }
  async join(req: JoinRequest) { if (useUi.getState().jump) throw new JoinError('Wait for the jump to finish, or stop it, then try again.'); const r = await this.registry.join(req); this.take([r]); await this.refreshMine(); setTimeout(() => void this.openCitizen(REG_BASE + r.seq, true), 350); return r; }
  async forget(pid: string) { await this.registry.forget(pid); this.post({ type: 'names', hidden: await this.registry.hidden() }); await this.refreshMine(); setUi({ panel: null }); toast('Your name has been removed.'); }
  async report(pid: string) { try { await this.registry.report(pid); toast('Thank you. The name will be reviewed.'); } catch (e) { toast(e instanceof JoinError ? e.message : 'That did not go through. Try again in a minute.'); } }

  async openCitizen(id: number, follow = false) {
    const p = await this.profile(id); if (!p) { toast('That person is no longer in the records.'); return; }
    setUi({ panel: 'citizen', profile: p, doing: '' }); if (follow && p.died < 0) this.follow(id); this.second();
  }
  async openBuilding(id: number, go = false) { const b = await this.ask<BuildingInfo | null>('building', id); if (!b) return; setUi({ panel: 'building', building: b }); if (go) this.engine.goBuilding(id); }
  openTown(id: number) { setUi({ panel: 'town', town: id, following: 0 }); this.engine.goTown(id); }
  private async refreshOpen() { const u = useUi.getState(); if (u.panel === 'citizen' && u.profile) { const p = await this.profile(u.profile.id); if (p && useUi.getState().profile?.id === p.id) setUi({ profile: p }); else if (!p && isSandbox) setUi({ panel: null, profile: null }); } }
  follow(id: number) { if (useUi.getState().cinematic && id) this.tour(false); this.engine.follow(id); setUi({ following: id }); }
  tour(on: boolean) { this.engine.setCinematic(on); setUi({ cinematic: on, following: 0, caption: '' }); }

  private picked(p: Pick) {
    const u = useUi.getState(); if (u.panel === 'join' || u.jump) return;
    if (p.kind === 'citizen') void this.openCitizen(p.id); else if (p.kind === 'building') void this.openBuilding(p.id); else if (u.panel === 'citizen' || u.panel === 'building' || u.panel === 'town' || u.panel === 'time') setUi({ panel: null });
  }

  /* ---------------------------------------------------------------- links */

  private async openLink() {
    const c = params.get('c'), p = params.get('p'), s = params.get('s'), b = params.get('b'), at = params.get('at');
    if (c) { const id = await this.ask<number | null>('byPid', c); if (id) void this.openCitizen(id, true); else toast(useUi.getState().status === 'local' ? 'That citizen lives in the shared world, which this copy is not connected to.' : 'No citizen has that link.'); }
    else if (p && /^\d+$/.test(p)) void this.openCitizen(Number(p), true);
    else if (s && this.engine.town(Number(s))) this.openTown(Number(s));
    else if (b && /^\d+$/.test(b)) void this.openBuilding(Number(b), true);
    else if (at) { const v = at.split(',').map(Number); if (v.length >= 3 && v.every(Number.isFinite)) this.engine.rig.fly({ x: v[0], z: v[1], size: v[2], ...(v[3] !== undefined ? { yaw: v[3] } : {}) }, 2); }
    if (params.has('tour')) this.tour(true);
    if (params.has('ambient')) { this.tour(true); setUi({ ambient: true }); }
  }
  link(kind: 'citizen' | 'town' | 'view', id = 0): string {
    const u = new URL(location.origin + location.pathname);
    if (kind === 'citizen') { const p = useUi.getState().profile; if (p?.pid) u.searchParams.set('c', p.pid); else u.searchParams.set('p', String(id)); }
    else if (kind === 'town') u.searchParams.set('s', String(id));
    else { const n = this.engine.rig.now; u.searchParams.set('at', [n.x.toFixed(1), n.z.toFixed(1), n.size.toFixed(1), n.yaw.toFixed(2)].join(',')); }
    return u.toString();
  }
  dispose() { if (this.stopped) return; this.stopped = true; clearInterval(this.timer); removeEventListener('online', this.poke); document.removeEventListener('visibilitychange', this.poke); this.worker.terminate(); this.engine.dispose(); }
}
