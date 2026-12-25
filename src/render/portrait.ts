import { BoxGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshLambertMaterial, NeutralToneMapping, OrthographicCamera, PCFShadowMap, Scene, WebGLRenderer } from 'three';
import type { Look } from '../sim/types';
import { BodyStream, lookColors, personGeometry } from './bodies';
import { makeBodyMaterial, U } from './materials';

/** A single citizen on a little plinth, drawn by its own small renderer. */
export class Portrait {
  private r: WebGLRenderer; private scene = new Scene(); private cam = new OrthographicCamera(-0.42, 0.42, 0.52, -0.52, 0.1, 20);
  private time = { value: 0 }; private body: BodyStream; private turn = new Group(); private raf = 0; private last = 0;
  yaw = 0.45; private target = 0.45; private wave = 0; look: Look; age = 28;
  constructor(public canvas: HTMLCanvasElement, look: Look, private still = false) {
    this.look = look;
    this.r = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }); this.r.toneMapping = NeutralToneMapping; this.r.shadowMap.enabled = true; this.r.shadowMap.type = PCFShadowMap;
    const own = { ...U, uTime: this.time, uNight: { value: 0 }, uCloud: { value: -4 }, uFog: { value: 0 }, uFlash: { value: 0 } };
    this.body = new BodyStream(personGeometry(true), 1, true, makeBodyMaterial(own));
    const sun = new DirectionalLight('#fff3e0', 2.9); sun.position.set(2.4, 3.4, 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -0.8, right: 0.8, top: 0.8, bottom: -0.8, near: 0.5, far: 12 }); sun.shadow.normalBias = 0.006; sun.shadow.radius = 3;
    this.scene.add(sun, new HemisphereLight('#d6e8f6', '#a8b28a', 1.9));
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: string) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshLambertMaterial({ color: new Color(c) })); m.position.set(x, y - h / 2, z); m.receiveShadow = m.castShadow = true; this.turn.add(m); };
    box(0, 0, 0, 0.4, 0.045, 0.4, '#84ab5a'); box(0, -0.045, 0, 0.4, 0.045, 0.4, '#8f6b47'); box(0, 0.006, 0, 0.2, 0.012, 0.4, '#c9ab77');
    box(-0.15, 0.045, -0.14, 0.045, 0.045, 0.045, '#e8607a'); box(0.16, 0.05, -0.1, 0.04, 0.05, 0.04, '#f4c84b'); box(-0.16, 0.035, 0.11, 0.04, 0.035, 0.04, '#f2f0ea'); box(0.155, 0.055, 0.14, 0.06, 0.055, 0.05, '#6e9650');
    this.turn.add(this.body.mesh); this.scene.add(this.turn);
    this.cam.position.set(0, 1.55, 3.1); this.cam.lookAt(0, 0.17, 0); this.size();
  }
  size(w = this.canvas.clientWidth || 260, h = this.canvas.clientHeight || 300, pr = Math.min(2, devicePixelRatio || 1)) { this.r.setPixelRatio(pr); this.r.setSize(w, h, false); const a = w / h, top = 0.41, bot = -0.39; this.cam.top = top; this.cam.bottom = bot; this.cam.left = (-(top - bot) / 2) * a; this.cam.right = -this.cam.left; this.cam.updateProjectionMatrix(); }
  setLook(l: Look, greet = false) { this.look = l; if (greet) this.wave = 1.1; if (this.still) this.draw(0); }
  spin(d: number) { this.target += d; if (this.still) { this.yaw = this.target; this.draw(0); } }
  draw(dt: number) {
    this.time.value += dt; this.wave = Math.max(0, this.wave - dt); this.yaw += (this.target - this.yaw) * Math.min(1, dt * 7); this.turn.rotation.y = this.yaw;
    const l = this.look, s = this.age < 4 ? 0.55 : this.age < 17 ? 0.62 + (this.age / 17) * 0.36 : 1;
    this.body.begin(); this.body.push(0, 0.006, 0, 0.3, s, lookColors(l, this.age), l.hair, l.hat, l.extra, 0.6, this.wave > 0 ? 5 : 1, 0); this.body.commit();
    this.r.render(this.scene, this.cam);
  }
  start() { const f = (t: number) => { this.raf = requestAnimationFrame(f); const dt = Math.min(0.05, (t - this.last) / 1000); if (dt < 0.015) return; this.last = t; this.draw(dt); }; if (this.still) this.draw(0); else this.raf = requestAnimationFrame(f); return this; }
  dispose() { cancelAnimationFrame(this.raf); this.scene.traverse((o) => { const m = o as Mesh; if (m.geometry) m.geometry.dispose(); }); this.r.dispose(); this.r.forceContextLoss(); }
}
