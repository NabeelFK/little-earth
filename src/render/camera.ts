import { OrthographicCamera, Vector3 } from 'three';
import { clamp, lerp } from '../shared/rng';
import { N } from '../sim/terrain';

export interface Pose3 { x: number; z: number; size: number; yaw: number; pitch: number }
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const MIN_SIZE = 5, MAX_SIZE = 240;

/** Orthographic camera on a tether: every input moves a goal, and the view glides after it. */
export class CameraRig {
  cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 620);
  goal: Pose3 = { x: N / 2, z: N / 2, size: 40, yaw: Math.PI / 4, pitch: 0.6 };
  now: Pose3 = { ...this.goal };
  target = new Vector3();
  private y = 0;
  private flight: { from: Pose3; to: Pose3; t: number; dur: number; arc: number } | null = null;
  viewW = 1; viewH = 1; aspect = 1;
  /** Share of the view covered by a side or bottom panel. The subject is centred in what is left. */
  inset = { x: 0, y: 0 }; offset = { x: 0, y: 0 };
  onArrive: (() => void) | null = null;

  constructor(private heightAt: (x: number, z: number) => number, private reduced: () => boolean) {}

  resize(w: number, h: number) { this.aspect = w / h; }

  /** Long moves rise first, then settle. */
  fly(to: Partial<Pose3>, dur = 2.4) {
    const t: Pose3 = { ...this.goal, ...to }; t.size = clamp(t.size, MIN_SIZE, MAX_SIZE);
    while (t.yaw - this.now.yaw > Math.PI) t.yaw -= Math.PI * 2; while (t.yaw - this.now.yaw < -Math.PI) t.yaw += Math.PI * 2;
    this.goal = t;
    if (this.reduced()) { this.now = { ...t }; this.flight = null; return; }
    const d = Math.hypot(t.x - this.now.x, t.z - this.now.z);
    this.flight = { from: { ...this.now }, to: t, t: 0, dur, arc: Math.min(60, Math.max(0, d - Math.max(this.now.size, t.size) * 0.8) * 0.75) };
  }
  stop() { if (this.flight) { this.goal = { ...this.now }; this.flight = null; } }
  get flying() { return !!this.flight; }

  pan(dx: number, dy: number) {
    this.stop();
    const u = this.now.size, c = Math.cos(this.now.yaw), s = Math.sin(this.now.yaw), fy = dy / Math.sin(this.now.pitch);
    // Screen right is (s, -c) and screen up points away from the camera.
    this.goal.x = clamp(this.goal.x - dx * u * s - fy * u * c, -4, N + 4); this.goal.z = clamp(this.goal.z + dx * u * c - fy * u * s, -4, N + 4);
  }
  zoom(f: number, nx = 0, ny = 0) {
    this.stop();
    const before = this.goal.size, after = clamp(before * f, MIN_SIZE, MAX_SIZE), k = (before - after) / 2; this.goal.size = after;
    const c = Math.cos(this.now.yaw), s = Math.sin(this.now.yaw), rx = nx * k * this.aspect, ry = (ny * k) / Math.sin(this.now.pitch);
    this.goal.x = clamp(this.goal.x + rx * s - ry * c, -4, N + 4); this.goal.z = clamp(this.goal.z - rx * c - ry * s, -4, N + 4);
  }
  rotate(a: number, b = 0) { this.stop(); this.goal.yaw += a; this.goal.pitch = clamp(this.goal.pitch + b, 0.42, 1.2); }

  update(dt: number) {
    if (this.flight) {
      const f = this.flight; f.t = Math.min(1, f.t + dt / f.dur); const e = ease(f.t);
      this.now.x = lerp(f.from.x, f.to.x, e); this.now.z = lerp(f.from.z, f.to.z, e); this.now.yaw = lerp(f.from.yaw, f.to.yaw, e); this.now.pitch = lerp(f.from.pitch, f.to.pitch, e);
      this.now.size = Math.exp(lerp(Math.log(f.from.size), Math.log(f.to.size), e)) + Math.sin(e * Math.PI) * f.arc;
      if (f.t >= 1) { this.flight = null; this.onArrive?.(); }
    } else {
      const k = this.reduced() ? 1 : 1 - Math.exp(-dt * 9);
      for (const p of ['x', 'z', 'size', 'yaw', 'pitch'] as const) this.now[p] += (this.goal[p] - this.now[p]) * k;
    }
    const n = this.now, gy = this.heightAt(clamp(n.x, 0, N - 1), clamp(n.z, 0, N - 1));
    this.y += (gy - this.y) * (1 - Math.exp(-dt * 3));
    this.viewH = n.size; this.viewW = n.size * this.aspect;
    this.target.set(n.x, this.y, n.z);
    const c = this.cam, d = 250, o = this.offset, q = this.reduced() ? 1 : 1 - Math.exp(-dt * 6); o.x += (this.inset.x - o.x) * q; o.y += (this.inset.y - o.y) * q;
    const ox = (o.x / 2) * this.viewW, oy = (o.y / 2) * this.viewH;
    c.position.set(n.x + Math.cos(n.yaw) * Math.cos(n.pitch) * d, this.y + Math.sin(n.pitch) * d, n.z + Math.sin(n.yaw) * Math.cos(n.pitch) * d);
    c.lookAt(this.target); c.left = -this.viewW / 2 + ox; c.right = this.viewW / 2 + ox; c.top = this.viewH / 2 - oy; c.bottom = -this.viewH / 2 - oy; c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
}
