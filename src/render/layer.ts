import { InstancedBufferAttribute, InstancedMesh, Matrix4, type BufferGeometry, type Camera, type Material } from 'three';

/** What the camera can see, for cheap per-instance rejection in an orthographic view. */
export class ViewTest {
  private e = new Float32Array(16);
  private m = new Matrix4();
  sx = 1; sy = 1; mx = 0.2; my = 0.2;
  set(cam: Camera, viewW: number, viewH: number, marginWorld: number) {
    this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.e.set(this.m.elements);
    this.sx = 2 / viewW; this.sy = 2 / viewH;
    this.mx = 1 + marginWorld * this.sx; this.my = 1 + marginWorld * this.sy;
  }
  sees(x: number, y: number, z: number, r: number): boolean {
    const e = this.e;
    const nx = e[0] * x + e[4] * y + e[8] * z + e[12], ny = e[1] * x + e[5] * y + e[9] * z + e[13];
    return Math.abs(nx) < this.mx + r * this.sx && Math.abs(ny) < this.my + r * this.sy;
  }
}

export interface Item { x: number; y: number; z: number; rot?: number; s?: number; sy?: number; tint?: ArrayLike<number>; tint2?: ArrayLike<number>; seed?: number; progress?: number; lit?: number; h?: number }

/** An instanced mesh that uploads only the instances in view. */
export class InstLayer {
  mesh: InstancedMesh;
  private cap = 0;
  private n = 0;
  private mat = new Float32Array(0); private t1 = new Float32Array(0); private t2 = new Float32Array(0); private info = new Float32Array(0);
  private pos = new Float32Array(0);
  radius: number;
  constructor(public geo: BufferGeometry, private material: Material, private opts: { cast?: boolean; receive?: boolean; depth?: Material; radius?: number } = {}) {
    geo.computeBoundingSphere();
    const b = geo.boundingSphere!;
    this.radius = opts.radius ?? b.radius + b.center.length();
    this.mesh = this.alloc(16);
  }
  private alloc(cap: number): InstancedMesh {
    const m = new InstancedMesh(this.geo, this.material, cap);
    m.frustumCulled = false; m.castShadow = this.opts.cast ?? true; m.receiveShadow = this.opts.receive ?? true; m.count = 0;
    if (this.opts.depth) m.customDepthMaterial = this.opts.depth;
    this.geo.setAttribute('iTint', new InstancedBufferAttribute(new Float32Array(cap * 3), 3));
    this.geo.setAttribute('iTint2', new InstancedBufferAttribute(new Float32Array(cap * 3), 3));
    this.geo.setAttribute('iInfo', new InstancedBufferAttribute(new Float32Array(cap * 4), 4));
    this.cap = cap;
    return m;
  }
  set(items: Item[]): InstancedMesh | null {
    let fresh: InstancedMesh | null = null;
    if (items.length > this.cap) {
      const parent = this.mesh.parent; this.mesh.removeFromParent(); this.mesh.dispose();
      fresh = this.mesh = this.alloc(Math.ceil(items.length * 1.3) + 8);
      parent?.add(this.mesh);
    }
    const n = (this.n = items.length);
    if (this.mat.length < n * 16) { this.mat = new Float32Array(this.cap * 16); this.t1 = new Float32Array(this.cap * 3); this.t2 = new Float32Array(this.cap * 3); this.info = new Float32Array(this.cap * 4); this.pos = new Float32Array(this.cap * 4); }
    for (let i = 0; i < n; i++) {
      const it = items[i], s = it.s ?? 1, sy = it.sy ?? s, c = Math.cos(it.rot ?? 0) * s, q = Math.sin(it.rot ?? 0) * s, o = i * 16, m = this.mat;
      m[o] = c; m[o + 1] = 0; m[o + 2] = -q; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = q; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0; m[o + 12] = it.x; m[o + 13] = it.y; m[o + 14] = it.z; m[o + 15] = 1;
      this.t1.set(it.tint ?? ONE, i * 3); this.t2.set(it.tint2 ?? ONE, i * 3);
      this.info[i * 4] = it.seed ?? i; this.info[i * 4 + 1] = it.progress ?? 1; this.info[i * 4 + 2] = it.lit ?? 1; this.info[i * 4 + 3] = it.h ?? 1;
      this.pos[i * 4] = it.x; this.pos[i * 4 + 1] = it.y; this.pos[i * 4 + 2] = it.z; this.pos[i * 4 + 3] = this.radius * s;
    }
    return fresh;
  }
  cull(v: ViewTest, hide = false) {
    const g = this.geo, M = this.mesh.instanceMatrix, a = g.attributes.iTint as InstancedBufferAttribute, b = g.attributes.iTint2 as InstancedBufferAttribute, c = g.attributes.iInfo as InstancedBufferAttribute;
    let k = 0;
    if (!hide) for (let i = 0; i < this.n; i++) {
      const p = i * 4;
      if (!v.sees(this.pos[p], this.pos[p + 1], this.pos[p + 2], this.pos[p + 3])) continue;
      for (let j = 0; j < 16; j++) M.array[k * 16 + j] = this.mat[i * 16 + j];
      for (let j = 0; j < 3; j++) { a.array[k * 3 + j] = this.t1[i * 3 + j]; b.array[k * 3 + j] = this.t2[i * 3 + j]; }
      for (let j = 0; j < 4; j++) c.array[k * 4 + j] = this.info[i * 4 + j];
      k++;
    }
    this.mesh.count = k; this.mesh.visible = k > 0;
    if (!k) return;
    for (const [at, s] of [[M, 16], [a, 3], [b, 3], [c, 4]] as const) { at.clearUpdateRanges(); at.addUpdateRange(0, k * s); at.needsUpdate = true; }
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.geo.dispose(); }
}
const ONE = [1, 1, 1];
