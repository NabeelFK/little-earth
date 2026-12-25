import { BoxGeometry, Color, InstancedMesh, Mesh, MeshLambertMaterial, NoToneMapping, Object3D, PCFShadowMap, Scene, SRGBColorSpace, Vector3, WebGLRenderer, NeutralToneMapping } from 'three';
import { hash, hash01, sstep } from '../shared/rng';
import { dayAt, simAt, type Clock, type VBuilding, type VCitizen, type ViewState, type VSettlement } from '../shared/protocol';
import { makeTerrain, N, surfaceY, tidx, V, Biome, type Terrain } from '../sim/terrain';
import { skyAt, type Sky } from '../sim/weather';
import type { Leg } from '../sim/agenda';
import { makeModel, modelKey, roofColor, wallColor, type Model } from './architecture';
import { lin } from './bodies';
import { CameraRig } from './camera';
import { Crowd, type Agent } from './crowd';
import { buildTerrain, buildWater, DECK_Y, roadGeometry } from './ground';
import { InstLayer, ViewTest, type Item } from './layer';
import { buildDepth, groundMaterial, instMaterial, U } from './materials';
import { Nature } from './nature';
import { SkyRig } from './sky';
import { Kit } from './kit';

export type Quality = 'auto' | 'low' | 'medium' | 'high';
export type Pick = { kind: 'citizen'; id: number } | { kind: 'building'; id: number } | { kind: 'ground' };
export interface Label { key: string; kind: 'town' | 'visitor' | 'follow'; text: string; sub?: string; x: number; y: number; id: number }
export interface Stats { fps: number; ms: number; calls: number; tris: number; people: number; outdoors: number; tier: string; heap: number }

const OPEN = new Set(['plaza', 'park', 'market', 'graveyard', 'playground', 'pitch', 'harbour', 'fishery', 'quarry', 'lumber', 'field', 'orchard', 'pasture', 'solar']);

export class Engine {
  scene = new Scene();
  renderer: WebGLRenderer;
  rig: CameraRig;
  terrain: Terrain;
  view: ViewState | null = null;
  clock: Clock = { real: Date.now(), sim: 0, simRate: 0, day: 0.45, dayRate: 0 };
  crowd: Crowd;
  following = 0;
  cinematic = false;
  /** Set by the interface: visitors' name tags on or off. */
  tags = true;
  mine = new Set<number>();
  onFollowLost: (() => void) | null = null;
  onUserMove: (() => void) | null = null;
  onLabels: ((l: Label[]) => void) | null = null;
  onPick: ((p: Pick) => void) | null = null;
  onShot: ((text: string) => void) | null = null;
  sky: Sky;

  private sky3: SkyRig;
  private nature: Nature;
  private seen = new ViewTest();
  private models = new Map<string, { model: Model; layer: InstLayer; ids: number[] }>();
  private scaff = new Map<string, InstLayer>();
  private crane: InstLayer;
  private roads: Mesh | null = null;
  private occ = new Int32Array(N * N);
  private baseY = new Map<number, number>();
  private top = new Map<number, number>();
  private byId = new Map<number, VBuilding>();
  private growing: VBuilding[] = [];
  private lastGrow = 0;
  private rotors: { mesh: InstancedMesh; at: [number, number, number, number, number][] }[] = [];
  private dirty = true;
  /** Holds the picture still during a sandbox jump. Nothing is drawn unless the camera or the window moves. */
  frozen = false; private stillAt = '';
  private cullKey = '';
  private raf = 0; private last = 0; private secs = 0; private frame = 0;
  private quality: Quality = 'auto'; private tier = 2; private avg = 12; private slow = 0; private settle = 0;
  private reduced = false;
  private shotT = 0; private shotLen = 0; private shotN = 0; private shotSpin = 0;
  private dispose_: (() => void)[] = [];
  private tmp = new Vector3();

  constructor(private canvas: HTMLCanvasElement, seed: number) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = SRGBColorSpace; this.renderer.toneMapping = NeutralToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap; this.renderer.info.autoReset = false;
    void NoToneMapping;
    this.terrain = makeTerrain(seed);
    buildTerrain(this.terrain, this.scene); buildWater(this.terrain, this.scene);
    this.sky3 = new SkyRig(this.scene); this.sky = skyAt(seed, 0.4);
    this.nature = new Nature(this.terrain);
    this.rig = new CameraRig((x, z) => Math.max(0, surfaceY(this.terrain.h, x, z)), () => this.reduced);
    this.crowd = new Crowd(this.scene, this.terrain, (x, z, veh) => this.groundY(x, z, veh));
    const ck = new Kit(() => 0.5);
    // A tower crane, one unit tall so it can be stretched to the building.
    for (let i = 0; i < 9; i++) ck.box(0, i / 9, 0, 0.16, 0.1, 0.16, i % 2 ? '#f0b53a' : '#e0a22e'); ck.box(0.5, 0.97, 0, 2.6, 0.022, 0.1, '#f0b53a').box(-0.62, 0.93, 0, 0.3, 0.05, 0.22, '#6f757a').box(0, 0.99, 0, 0.09, 0.09, 0.09, '#f0b53a').box(0.09, 0.945, 0.12, 0.16, 0.03, 0.14, '#dfe8ec').box(1.45, 0.72, 0, 0.015, 0.25, 0.015, '#444').box(1.45, 0.7, 0, 0.3, 0.02, 0.12, '#b98a56');
    this.crane = new InstLayer(ck.build(), instMaterial); this.scene.add(this.crane.mesh);
    for (const m of this.nature.meshes) this.scene.add(m);
    this.bind();
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.setQuality('auto');
    this.resize();
  }

  /** Lets the graphics driver compile shaders in the background while the world is still loading. */
  warm() { return this.renderer.compileAsync(this.scene, this.rig.cam).then(() => undefined, () => undefined); }

  /* ------------------------------------------------------------------ state in */

  setClock(c: Clock) { this.clock = c; }
  setReduced(v: boolean) { this.reduced = v; }

  setView(v: ViewState) {
    const prev = this.view; this.view = v;
    this.occ.fill(0); this.byId.clear();
    for (const b of v.buildings) { this.byId.set(b.id, b); for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) this.occ[tidx(x, z)] = b.id; if (!this.baseY.has(b.id)) this.baseY.set(b.id, this.foot(b)); }
    this.placeBuildings();
    let changed = !prev || prev.roads.length !== v.roads.length; if (prev && !changed) for (let i = 0; i < v.roads.length; i++) if (v.roads[i] !== prev.roads[i]) { changed = true; break; }
    if (changed) {
      if (this.roads) { this.scene.remove(this.roads); this.roads.geometry.dispose(); }
      this.roads = new Mesh(roadGeometry(this.terrain, v.roads, (i) => this.occ[i] > 0, (x, z) => { for (const s of v.settlements) if (Math.hypot(s.x - x, s.z - z) < s.r * 0.8) return s.era >= 3 ? 2 : s.era >= 2 ? 1 : 0; return 0; }), groundMaterial); this.roads.receiveShadow = true; this.roads.frustumCulled = false; this.scene.add(this.roads);
    }
    if (changed || !prev || prev.buildings.length !== v.buildings.length || prev.buildings.at(-1)?.id !== v.buildings.at(-1)?.id) {
      this.nature.plant((i) => this.occ[i] > 0, v.roads, (x, z) => { let k = 0; for (const s of v.settlements) if (s.pop > 0) { const d = Math.hypot(s.x - x, s.z - z); k = Math.max(k, sstep(s.r + 3, s.r * 0.55, d)); } return k; });
      for (const m of this.nature.meshes) if (!m.parent) this.scene.add(m);
      this.sky3.setPools(this.nature.lampSpots);
    }
    this.crowd.sync(v);
    this.dirty = true;
  }
  addLegs(l: Leg[]) { this.crowd.addLegs(l, dayAt(this.clock, Date.now())); }

  private foot(b: VBuilding) { let y = -9; for (let z = b.z; z <= b.z + b.d; z++) for (let x = b.x; x <= b.x + b.w; x++) y = Math.max(y, this.terrain.h[z * V + x]); return Math.max(0, y); }

  private placeBuildings() {
    const v = this.view!, t = simAt(this.clock, Date.now());
    const groups = new Map<string, { items: Item[]; ids: number[] }>(), sc = new Map<string, Item[]>(), cranes: Item[] = [], smoke: [number, number, number][] = [];
    const mills: [number, number, number, number, number][] = [], turb: [number, number, number, number, number][] = [];
    this.growing = [];
    const eraOf = new Map(v.settlements.map((s) => [s.id, s.era]));
    for (const b of v.buildings) {
      const progress = Math.min(1, Math.max(0, (t - b.t0) / (b.t1 - b.t0))), odd = b.rot & 1, w = odd ? b.d : b.w, d = odd ? b.w : b.d;
      if (progress < 1) this.growing.push(b);
      if (t < b.t0) continue;
      const era = b.kind === 'plaza' || b.kind === 'temple' || b.kind === 'townhall' || b.kind === 'park' ? eraOf.get(b.sid) ?? b.era : b.era, key = modelKey(b.kind, w, d, era, b.seed);
      let g = groups.get(key); if (!g) groups.set(key, (g = { items: [], ids: [] }));
      let m = this.models.get(key);
      if (!m) { const model = makeModel(key); m = { model, layer: new InstLayer(model.geo, instMaterial, { depth: buildDepth, radius: Math.max(model.height, Math.hypot(w, d)) }), ids: [] }; this.models.set(key, m); this.scene.add(m.layer.mesh); }
      const x = b.x + b.w / 2, z = b.z + b.d / 2, y = this.baseY.get(b.id)!, rot = (b.rot * Math.PI) / 2;
      this.top.set(b.id, m.model.height);
      g.items.push({ x, y, z, rot, tint: lin(wallColor(b.kind, b.seed)), tint2: lin(roofColor(b.kind, b.seed)), seed: b.seed % 997, progress: progress >= 1 ? 1 : 0.04 + progress * 0.95, h: m.model.height, lit: b.kind === 'office' ? 0.75 : 1 }); g.ids.push(b.id);
      const c = Math.cos(rot), s = Math.sin(rot), W = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
      if (progress >= 1) {
        for (const p of m.model.smoke) if (b.kind === 'factory' || b.kind === 'powerplant' || b.kind === 'smithy' || b.kind === 'plaza' || hash01(b.id, 3) < 0.45) smoke.push(W(...p));
        if (b.kind === 'windmill') mills.push([...W(0, 2.06, 0.74), rot, b.id]); if (b.kind === 'turbine') turb.push([...W(0, 4.67, 0.4), 0.9, b.id]);
      } else if (!OPEN.has(b.kind)) {
        const sk = `${w}x${d}`; if (!sc.has(sk)) sc.set(sk, []); const h = Math.max(0.6, m.model.height * Math.min(1, progress + 0.12)); sc.get(sk)!.push({ x, y, z, rot, sy: h, s: 1 });
        if (m.model.height > 3.2) { const p = W(-w / 2 + 0.12, 0, -d / 2 + 0.12); cranes.push({ x: p[0], y: p[1], z: p[2], rot: rot + hash01(b.id, 5) * 1.2, s: 1, sy: m.model.height + 1.6 }); }
      }
    }
    for (const [k, m] of this.models) { const g = groups.get(k); const fresh = m.layer.set(g?.items ?? []); m.ids = g?.ids ?? []; if (fresh && !fresh.parent) this.scene.add(fresh); }
    for (const [k, items] of sc) if (!this.scaff.has(k)) { const [w, d] = k.split('x').map(Number); const l = new InstLayer(scaffold(w, d).build(), instMaterial); this.scaff.set(k, l); this.scene.add(l.mesh); void items; }
    for (const [k, l] of this.scaff) { l.radius = 12; const f = l.set(sc.get(k) ?? []); if (f && !f.parent) this.scene.add(f); }
    this.crane.radius = 14; const cf = this.crane.set(cranes); if (cf && !cf.parent) this.scene.add(cf);
    this.sky3.setSmoke(smoke);
    this.setRotors(mills, turb);
    this.dirty = true;
  }

  private setRotors(mills: [number, number, number, number, number][], turb: [number, number, number, number, number][]) {
    for (const r of this.rotors) { r.mesh.removeFromParent(); r.mesh.geometry.dispose(); (r.mesh.material as MeshLambertMaterial).dispose(); r.mesh.dispose(); }
    const mk = (at: typeof mills, len: number, wid: number, blades: number, c: string) => { const g = new BoxGeometry(wid, len, 0.03); g.translate(0, len / 2, 0); const mesh = new InstancedMesh(g, new MeshLambertMaterial({ color: c }), Math.max(1, at.length * blades)); mesh.count = at.length * blades; mesh.castShadow = true; mesh.frustumCulled = false; this.scene.add(mesh); return { mesh, at }; };
    this.rotors = [mk(mills, 1.25, 0.26, 4, '#f1e6cf'), mk(turb, 2.3, 0.13, 3, '#f7f8f7')];
  }
  private spin() {
    const o = new Object3D();
    this.rotors.forEach((r, q) => { const n = q ? 3 : 4; r.at.forEach(([x, y, z, yaw, id], i) => { for (let b = 0; b < n; b++) { o.position.set(x, y, z); o.rotation.set(0, yaw, 0); o.rotateZ(this.secs * (q ? 0.9 : 0.55) + id + (b / n) * Math.PI * 2); o.updateMatrix(); r.mesh.setMatrixAt(i * n + b, o.matrix); } }); if (r.at.length) r.mesh.instanceMatrix.needsUpdate = true; });
  }

  groundY(x: number, z: number, veh: boolean): number {
    const xi = Math.max(0, Math.min(N - 1, Math.floor(x))), zi = Math.max(0, Math.min(N - 1, Math.floor(z))), i = zi * N + xi, o = this.occ[i], r = this.view?.roads[i] ?? 0;
    if (o) { const b = this.byId.get(o)!; if (OPEN.has(b.kind)) return this.baseY.get(o)! + (b.kind === 'fishery' ? 0.09 : 0.035); }
    if (r & 8) return DECK_Y + 0.01;
    const y = surfaceY(this.terrain.h, x, z);
    if (!r) return y; if ((r & 7) < 2 || veh) return y + 0.028;
    const fx = x - xi, fz = z - zi, k = 0.17, R = this.view!.roads;
    return y + ((fx > 1 - k && !R[i + 1]) || (fx < k && !R[i - 1]) || (fz > 1 - k && !R[i + N]) || (fz < k && !R[i - N]) ? 0.058 : 0.03);
  }

  /* ------------------------------------------------------------------ camera verbs */

  town(id: number) { return this.view?.settlements.find((s) => s.id === id); }
  capital(): VSettlement | undefined { return this.view?.settlements.reduce<VSettlement | undefined>((a, b) => (!a || b.pop > a.pop ? b : a), undefined); }
  /** The opening frame: the liveliest settlement, close enough to see people. */
  openShot() { const c = this.capital(); if (!c) return; const narrow = this.rig.aspect < 0.8; Object.assign(this.rig.goal, { x: c.x + 2, z: c.z + 2, size: narrow ? 34 : 30, yaw: Math.PI / 4, pitch: 0.6 }); this.rig.now = { ...this.rig.goal, size: this.rig.goal.size * (this.reduced ? 1 : 1.5) }; }
  goTown(id: number) { const s = this.town(id); if (!s) return; this.follow(0); this.rig.fly({ x: s.x, z: s.z, size: 16 + s.r * 0.9 }, 2.8); }
  goto(x: number, z: number, size = 18) { this.follow(0); this.rig.fly({ x, z, size }, 2.6); }
  goBuilding(id: number) { const b = this.byId.get(id); if (b) this.goto(b.x + b.w / 2, b.z + b.d / 2, 15); }
  overview() { this.follow(0); this.rig.fly({ x: N * 0.46, z: N * 0.46, size: this.rig.aspect < 1 ? 240 : 186, yaw: Math.PI / 4, pitch: 0.62 }, 3); }
  follow(id: number) {
    this.following = id; if (!id) return;
    const p = this.locate(id); if (p) this.rig.fly({ x: p[0], z: p[1], size: Math.min(this.rig.now.size, 13) }, 2.4);
  }
  /** Where someone is right now, indoors or out. */
  locate(id: number): [number, number] | null { const a = this.crowd.agents.get(id); return a?.placed ? [a.x, a.z] : null; }

  private direct(dt: number) {
    if (!this.cinematic || !this.view) return;
    this.shotT += dt;
    if (!this.rig.flying && !this.following) { this.rig.goal.yaw += this.shotSpin * dt; this.rig.goal.size *= 1 - 0.0022 * dt; }
    if (this.shotT < this.shotLen) return;
    this.shotT = 0; const n = this.shotN++, live = this.view.settlements.filter((s) => s.pop > 0); if (!live.length) return;
    const r = Math.random; this.shotSpin = (r() < 0.5 ? -1 : 1) * (0.008 + r() * 0.012); this.shotLen = 26 + r() * 12;
    const yaw = this.rig.now.yaw + (r() - 0.5) * 1.2, kind = n % 5;
    if (kind === 1 || kind === 3) {
      // Someone out and about, preferring visitors.
      const out = [...this.crowd.agents.values()].filter((a) => a.type === 'person' && a.shown && a.speed > 0 && (a.legs[0]?.arrive ?? 0) > 14); const v = out.filter((a) => a.cit!.reg), pool = v.length && r() < 0.6 ? v : out;
      if (pool.length) { const a = pool[Math.floor(r() * pool.length)]; this.following = a.id; this.rig.fly({ x: a.x, z: a.z, size: 11 + r() * 5, yaw, pitch: 0.52 + r() * 0.15 }, 4.5); this.onShot?.(a.cit!.name); return; }
    }
    this.following = 0;
    if (kind === 4) { this.rig.fly({ x: N / 2, z: N / 2, size: 150 + r() * 30, yaw, pitch: 0.55 }, 6); this.onShot?.(''); return; }
    const s = live[Math.floor(r() * live.length)]; this.rig.fly({ x: s.x + (r() - 0.5) * s.r * 0.6, z: s.z + (r() - 0.5) * s.r * 0.6, size: 15 + r() * Math.min(18, s.r), yaw, pitch: 0.5 + r() * 0.2 }, 5); this.onShot?.(s.name);
  }
  setCinematic(on: boolean) { this.cinematic = on; this.shotT = 0; this.shotLen = on ? 7 : 0; this.shotSpin = 0.012; if (!on) this.following = 0; }

  /* ------------------------------------------------------------------ input */

  private bind() {
    const el = this.canvas, pts = new Map<number, { x: number; y: number }>(); let moved = 0, downAt = 0, pinch = 0, ang = 0, vx = 0, vy = 0, rot = false; const keys = new Set<string>();
    const on = <K extends keyof HTMLElementEventMap>(t: HTMLElement | Window, k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.dispose_.push(() => t.removeEventListener(k, f as EventListener)); };
    const user = () => { if (this.cinematic || this.following) this.onUserMove?.(); };
    on(el, 'pointerdown', (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; downAt = performance.now(); rot = e.button === 2 || e.shiftKey || e.ctrlKey; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); ang = Math.atan2(a.y - b.y, a.x - b.x); } });
    on(el, 'pointermove', (e) => {
      const p = pts.get(e.pointerId); if (!p) { this.hoverAt = [e.clientX, e.clientY]; return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (moved < 5) return;
      const h = el.clientHeight;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), g = Math.atan2(a.y - b.y, a.x - b.x), r = el.getBoundingClientRect(); if (pinch > 0) this.rig.zoom(pinch / Math.max(1, d), ((a.x + b.x) / 2 - r.left) / r.width * 2 - 1, 1 - ((a.y + b.y) / 2 - r.top) / r.height * 2); let da = g - ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; this.rig.rotate(da); pinch = d; ang = g; this.rig.pan(dx / h / 2, dy / h / 2); user(); return; }
      if (rot) this.rig.rotate(dx * 0.006, dy * 0.004); else { this.rig.pan(dx / h, dy / h); vx = dx / h; vy = dy / h; } user();
    });
    const up = (e: PointerEvent) => { const had = pts.delete(e.pointerId); if (!had) return; if (moved < 6 && performance.now() - downAt < 500 && e.type === 'pointerup' && e.button !== 2) this.pick(e.clientX, e.clientY); else if (!rot && pts.size === 0 && !this.reduced) { this.rig.pan(vx * 5, vy * 5); } vx = vy = 0; };
    on(el, 'pointerup', up); on(el, 'pointercancel', up); on(el, 'contextmenu', (e) => e.preventDefault()); on(el, 'pointerleave', () => { this.hoverAt = null; });
    on(el, 'wheel', (e) => { e.preventDefault(); const r = el.getBoundingClientRect(), f = Math.exp(Math.max(-90, Math.min(90, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.0022); this.rig.zoom(f, this.following ? 0 : ((e.clientX - r.left) / r.width) * 2 - 1, this.following ? 0 : 1 - ((e.clientY - r.top) / r.height) * 2); if (this.cinematic) user(); }, { passive: false });
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.getAttribute('role') === 'radio'); };
    on(window, 'keydown', (e) => { if (!typing() && !e.metaKey && !e.ctrlKey && !e.altKey) keys.add(e.key.toLowerCase()); }); on(window, 'keyup', (e) => keys.delete(e.key.toLowerCase())); window.addEventListener('blur', () => keys.clear());
    this.keyTick = (dt) => { if (!keys.size) return; const k = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0), s = dt * 0.75, x = k('a', 'arrowleft') - k('d', 'arrowright'), y = k('w', 'arrowup') - k('s', 'arrowdown'); if (document.activeElement && document.activeElement !== document.body && document.activeElement !== el && (keys.has('arrowleft') || keys.has('arrowright') || keys.has('arrowup') || keys.has('arrowdown'))) return; if (x || y) { this.rig.pan(x * s, y * s); user(); } if (keys.has('q')) this.rig.rotate(-dt * 1.3); if (keys.has('e')) this.rig.rotate(dt * 1.3); if (keys.has('=') || keys.has('+')) this.rig.zoom(1 - dt * 1.2); if (keys.has('-')) this.rig.zoom(1 + dt * 1.2); };
    const ro = new ResizeObserver(() => this.resize()); ro.observe(el.parentElement ?? el); this.dispose_.push(() => ro.disconnect());
  }
  private keyTick: (dt: number) => void = () => {};
  hoverAt: [number, number] | null = null;

  private toScreen(x: number, y: number, z: number): [number, number] { this.tmp.set(x, y, z).project(this.rig.cam); return [(this.tmp.x * 0.5 + 0.5) * this.canvas.clientWidth, (0.5 - this.tmp.y * 0.5) * this.canvas.clientHeight]; }

  private nearest(cx: number, cy: number, max: number): Agent | null {
    const r = this.canvas.getBoundingClientRect(), px = cx - r.left, py = cy - r.top; let best: Agent | null = null, bd = max;
    for (const a of this.crowd.agents.values()) { if (a.type !== 'person' || !a.shown || !a.onScreen) continue; const [sx, sy] = this.toScreen(a.x, a.y + 0.2, a.z); const d = Math.hypot(sx - px, sy - py) - (a.cit?.reg ? 5 : 0); if (d < bd) { bd = d; best = a; } }
    return best;
  }
  pick(cx: number, cy: number) {
    const px = this.canvas.clientHeight / this.rig.viewH, a = this.rig.viewH < 80 ? this.nearest(cx, cy, Math.max(12, Math.min(26, px * 0.4))) : null;
    if (a) { this.onPick?.({ kind: 'citizen', id: a.id }); return; }
    const r = this.canvas.getBoundingClientRect(), nx = ((cx - r.left) / r.width) * 2 - 1, ny = 1 - ((cy - r.top) / r.height) * 2;
    const o = new Vector3(nx, ny, -1).unproject(this.rig.cam), d = new Vector3(nx, ny, 1).unproject(this.rig.cam).sub(o).normalize(); let hit = 0, best = 1e9;
    for (const b of this.view?.buildings ?? []) {
      const y0 = this.baseY.get(b.id)! - 0.2, y1 = y0 + 0.2 + Math.max(0.3, this.top.get(b.id) ?? 0.5); let t0 = -1e9, t1 = 1e9;
      for (const [p, q, lo, hi] of [[o.x, d.x, b.x + 0.1, b.x + b.w - 0.1], [o.y, d.y, y0, y1], [o.z, d.z, b.z + 0.1, b.z + b.d - 0.1]]) { const u = (lo - p) / q, w = (hi - p) / q; t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w)); }
      if (t0 <= t1 && t0 < best) { best = t0; hit = b.id; }
    }
    this.onPick?.(hit ? { kind: 'building', id: hit } : { kind: 'ground' });
  }

  /* ------------------------------------------------------------------ frame */

  resize() {
    const p = this.canvas.parentElement ?? this.canvas, w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, [0.8, 1.25, 2][this.tier])); this.renderer.setSize(w, h, true); this.rig.resize(w, h); this.dirty = true;
  }
  setQuality(q: Quality) {
    this.quality = q;
    const weak = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
    // Integrated graphics start on the light setting. Finding that out by stuttering takes seconds.
    const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'), gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    const shared = /Intel(?!.*Arc)|Radeon\(TM\) (Vega \d+ )?Graphics|SwiftShader|Basic Render/i.test(gpu);
    this.applyTier(q === 'low' ? 0 : q === 'medium' ? 1 : q === 'high' ? 2 : shared ? 0 : weak ? 1 : 2);
  }
  private applyTier(t: number) {
    this.tier = t; const s = [1024, 2048, 4096][t], sh = this.sky3.sun.shadow;
    if (sh.mapSize.x !== s) { sh.mapSize.set(s, s); sh.map?.dispose(); sh.map = null as never; }
    this.settle = 2.5; this.slow = 0; this.dirty = true; this.resize();
  }

  start() {
    this.last = performance.now();
    // Every frame on screens up to 90 Hz, every other one on faster screens.
    const loop = (t: number) => { this.raf = requestAnimationFrame(loop); if (t - this.last < 11) return; const dt = Math.min(0.1, (t - this.last) / 1000); if (!this.frozen) this.track(t - this.last, dt); this.last = t; this.tick(dt); };
    this.raf = requestAnimationFrame(loop);
  }
  private track(ms: number, dt: number) {
    if (ms > 400) return; this.avg += (ms - this.avg) * 0.05; if (this.settle > 0) { this.settle -= dt; return; }
    // In automatic mode, sustained slow frames cost one tier; it never climbs back, so it cannot oscillate.
    if (this.quality === 'auto' && this.tier > 0) { this.slow = this.avg > 27 ? this.slow + dt : 0; if (this.slow > 2.5) this.applyTier(this.tier - 1); }
  }

  tick(dt: number) {
    const now = Date.now(), simT = simAt(this.clock, now), day = dayAt(this.clock, now); this.secs += this.reduced ? dt * 0.35 : dt; this.frame++;
    this.keyTick(dt);
    if (this.frozen) {
      this.rig.update(dt); this.secs -= this.reduced ? dt * 0.35 : dt; dt = 0;
      const { x, z, size, yaw, pitch } = this.rig.now, at = [x, z, size, yaw, pitch, this.rig.offset.x, this.rig.offset.y].map((v) => v.toFixed(3)).join();
      if (at === this.stillAt && !this.dirty) return; this.stillAt = at;
    } else this.direct(dt);
    if (this.view && this.growing.length && now - this.lastGrow > (this.clock.simRate > 1e-5 ? 500 : 5000)) { this.lastGrow = now; this.placeBuildings(); }
    if (this.following) { const a = this.crowd.agents.get(this.following); if (!a || (a.cit && a.cit.died >= 0 && a.cit.died <= simT)) { this.following = 0; this.onFollowLost?.(); } else if (a.placed) { const g = this.rig.goal; if (this.rig.flying) { const f = (this.rig as unknown as { flight: { to: { x: number; z: number } } }).flight; f.to.x = a.x; f.to.z = a.z; } g.x = a.x; g.z = a.z; } }
    this.rig.update(dt);
    { const a = this.following ? this.crowd.agents.get(this.following) : null, p = U.uPeek.value, want = a?.shown && this.rig.viewH < 60 ? 0.62 + this.rig.viewH * 0.035 : 0; p.w += (want - p.w) * (this.reduced ? 1 : 1 - Math.exp(-dt * 7)); if (a) p.set(a.x, a.y + 0.2, a.z, p.w); this.rig.cam.getWorldDirection(U.uView.value).negate(); }
    const { viewW, viewH, target } = this.rig;
    this.sky = skyAt(this.terrain.seed, day);
    this.sky3.update(simT, day, this.secs, this.sky, target, viewW, viewH, this.reduced);
    this.seen.set(this.rig.cam, viewW, viewH, 7);
    const n = this.rig.now, key = `${(n.x * 2) | 0},${(n.z * 2) | 0},${(n.size * 4) | 0},${(n.yaw * 40) | 0},${(n.pitch * 40) | 0},${this.rig.aspect.toFixed(2)},${(this.rig.offset.x * 40) | 0},${(this.rig.offset.y * 40) | 0}`;
    if (key !== this.cullKey || this.dirty) { this.cullKey = key; this.dirty = false; for (const m of this.models.values()) m.layer.cull(this.seen); for (const l of this.scaff.values()) l.cull(this.seen); this.crane.cull(this.seen); this.nature.cull(this.seen, viewH, this.tier); }
    this.crowd.update(day, simT, dt, this.secs, this.seen, viewH, this.following); this.spin();
    this.renderer.shadowMap.autoUpdate = this.tier === 2 || this.frame % (this.tier === 1 ? 2 : 4) === 0 || this.rig.flying;
    this.renderer.info.reset(); this.renderer.render(this.scene, this.rig.cam);
    this.labels(viewH);
  }

  private labels(viewH: number) {
    if (!this.onLabels || !this.view) return;
    const out: Label[] = [], W = this.canvas.clientWidth, H = this.canvas.clientHeight, push = (l: Omit<Label, 'x' | 'y'>, x: number, y: number, z: number) => { const [sx, sy] = this.toScreen(x, y, z); if (sx > -60 && sx < W + 60 && sy > -20 && sy < H + 40) out.push({ ...l, x: sx, y: sy }); };
    if (viewH > 44) for (const s of this.view.settlements) if (s.pop > 0) push({ key: `s${s.id}`, kind: 'town', text: s.name, sub: String(s.pop), id: s.id }, s.x, surfaceY(this.terrain.h, s.x, s.z) + 5 + s.era * 1.2, s.z);
    const f = this.following ? this.crowd.agents.get(this.following) : null;
    if (f?.cit && f.placed) push({ key: `c${f.id}`, kind: 'follow', text: f.cit.name, id: f.id }, f.x, f.y + 0.55, f.z);
    if (this.hoverAt && viewH < 60 && this.frame % 3 === 0) { const a = this.nearest(this.hoverAt[0], this.hoverAt[1], 16); this.hover = a && a.id !== this.following ? a : null; this.canvas.style.cursor = a ? 'pointer' : ''; } else if (!this.hoverAt) this.hover = null;
    if (this.hover?.shown) push({ key: `h${this.hover.id}`, kind: 'visitor', text: this.hover.cit!.name, id: this.hover.id }, this.hover.x, this.hover.y + 0.55, this.hover.z);
    if (this.tags && viewH < 110) {
      // Tags claim their space in order: whoever is followed or hovered, then your own, then everyone else.
      const free = (l: Label) => { const w = l.text.length * 4.2 + 14; return !out.some((o) => o !== l && Math.abs(o.x - l.x) < w + o.text.length * 4.2 + 14 && Math.abs(o.y - l.y) < 27); };
      for (const own of [true, false]) {
        if (!own && viewH > 50) break; let k = 0;
        for (const a of this.crowd.agents.values()) {
          if (!a.cit?.reg || this.mine.has(a.id) !== own || a === f || a === this.hover || !a.shown || !a.onScreen) continue;
          const n = out.length; push({ key: `c${a.id}`, kind: 'visitor', text: a.cit.name, id: a.id }, a.x, a.y + 0.55, a.z);
          if (out.length > n && !free(out[n])) out.length = n; else if (!own && ++k >= 14) break;
        }
      }
    }
    this.onLabels(out);
  }
  private hover: Agent | null = null;

  /** Sound mix inputs: what the listener is near. */
  ambience() {
    const { x, z } = this.rig.now, near = 1 - sstep(20, 110, this.rig.viewH); let water = 0, wood = 0, town = 0, n = 0;
    for (let a = -8; a <= 8; a += 4) for (let b = -8; b <= 8; b += 4) { const i = Math.floor(x + a), j = Math.floor(z + b); if (i < 0 || j < 0 || i >= N || j >= N) continue; n++; const t = tidx(i, j); if (this.terrain.biome[t] === Biome.Water) water++; if (this.terrain.wood[t]) wood++; if (this.occ[t] || this.view?.roads[t]) town++; }
    const c = this.view?.settlements.reduce((p, s) => { const d = Math.hypot(s.x - x, s.z - z); return d < p.d ? { d, era: s.era } : p; }, { d: 1e9, era: 0 });
    return { near, water: water / Math.max(1, n), wood: wood / Math.max(1, n), town: town / Math.max(1, n), era: c?.era ?? 0, night: this.sky3.night, sky: this.sky, people: this.crowd.visiblePeople };
  }

  stats(): Stats { const i = this.renderer.info.render, m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory; return { fps: Math.round(1000 / this.avg), ms: this.avg, calls: i.calls, tris: i.triangles, people: this.crowd.visiblePeople, outdoors: this.crowd.outdoors, tier: ['low', 'medium', 'high'][this.tier], heap: m ? Math.round(m.usedJSHeapSize / 1e6) : 0 }; }

  /** Renders one frame at a chosen size and returns it as a canvas. */
  capture(w: number, h: number): HTMLCanvasElement {
    const pr = this.renderer.getPixelRatio(), cw = this.canvas.width, ch = this.canvas.height, asp = this.rig.aspect, off = this.rig.offset; this.rig.offset = { x: 0, y: 0 }; this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.rig.resize(w, h); const ins = this.rig.inset; this.rig.inset = { x: 0, y: 0 }; this.rig.update(0); this.rig.inset = ins;
    this.seen.set(this.rig.cam, this.rig.viewW, this.rig.viewH, 7); for (const m of this.models.values()) m.layer.cull(this.seen); this.nature.cull(this.seen, this.rig.viewH); this.renderer.render(this.scene, this.rig.cam);
    const out = document.createElement('canvas'); out.width = w; out.height = h; out.getContext('2d')!.drawImage(this.canvas, 0, 0, w, h);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(cw / pr, ch / pr, false); this.rig.aspect = asp; this.rig.offset = off; this.dirty = true; this.rig.update(0); this.renderer.render(this.scene, this.rig.cam);
    return out;
  }
  citizen(id: number): VCitizen | undefined { return this.crowd.agents.get(id)?.cit; }
  dispose() { cancelAnimationFrame(this.raf); this.dispose_.forEach((f) => f()); this.scene.traverse((o) => { const m = o as Mesh; if (m.geometry) m.geometry.dispose(); }); this.renderer.dispose(); }
}

function scaffold(w: number, d: number): Kit {
  const k = new Kit(() => 0.5), W = w - 0.05, D = d - 0.05, P = '#a07a4c', B = '#c9a26c';
  for (const s of [-1, 1]) { const nx = Math.max(2, Math.round(W / 0.7)), nz = Math.max(2, Math.round(D / 0.7)); for (let i = 0; i <= nx; i++) k.box((i / nx - 0.5) * W, 0, (s * D) / 2, 0.04, 1, 0.04, P); for (let i = 1; i < nz; i++) k.box((s * W) / 2, 0, (i / nz - 0.5) * D, 0.04, 1, 0.04, P); }
  for (const y of [0.32, 0.64, 0.95]) for (const s of [-1, 1]) k.box(0, y, (s * D) / 2, W + 0.08, 0.012, 0.13, B, { bottom: true }).box((s * W) / 2, y, 0, 0.13, 0.012, D + 0.08, B, { bottom: true });
  return k;
}
export const paletteHash = (id: number) => hash(id, 1);
void Color;
