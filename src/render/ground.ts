import { BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, Mesh, RedFormat, ShaderMaterial, UnsignedByteType, type Scene } from 'three';
import { hash01, noise2 } from '../shared/rng';
import { Biome, N, V, WATER_Y, surfaceY, tidx, tileMax, tileMin, type Terrain } from '../sim/terrain';
import { ROAD_BRIDGE } from '../sim/types';
import { groundMaterial, U } from './materials';

const CH = 32;
const hexes = (a: string[]) => a.map((h) => { const c = new Color(h); return [c.r, c.g, c.b] as [number, number, number]; });
const GRASS = hexes(['#84ab5a', '#7ea556', '#8bb061', '#789f52', '#82a85b']), MEADOW = hexes(['#9bb564', '#94af60', '#a4bc6c', '#98b266']), FOREST = hexes(['#678f4a', '#618846', '#6e9650']);
const SAND = hexes(['#ecd9a4', '#e6d199', '#f0deae']), ROCK = hexes(['#a8a49b', '#9d998f', '#b1ada3', '#949087']), SNOW = hexes(['#f3f6f9', '#eaf0f5', '#f8fafb']), BED = hexes(['#cdbd8c', '#b9ac82', '#8fa08c']), DIRT = hexes(['#9b7a54', '#93734e']);
const STRATA = hexes(['#7c5a3c', '#8f6b47', '#a07e58', '#8c8378', '#7a7269', '#6c655e', '#5e5852']);

export class Tris {
  p: number[] = []; n: number[] = []; c: number[] = []; a: number[] = [];
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, col: ArrayLike<number>, ch = 0, s = 1) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) { this.n.push(nx, ny, nz); this.c.push(col[0] * s, col[1] * s, col[2] * s); this.a.push(ch, 0); }
  }
  quad(a: number[], b: number[], c: number[], d: number[], col: ArrayLike<number>, ch = 0, s = 1) { this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col, ch, s); this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], col, ch, s); }
  box(x: number, y: number, z: number, w: number, h: number, d: number, col: ArrayLike<number>, s = 1) {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], col, 0, s); this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], col, 0, s);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], col, 0, s); this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], col, 0, s); this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], col, 0, s);
  }
  geo() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('tone', new BufferAttribute(new Float32Array(this.c), 3)); g.setAttribute('aux', new BufferAttribute(new Float32Array(this.a), 2));
    g.computeBoundingSphere();
    return g;
  }
}

export function buildTerrain(t: Terrain, scene: Scene): Mesh[] {
  const { h, biome, seed } = t, out: Mesh[] = [];
  const pick = (a: [number, number, number][], x: number, z: number) => a[Math.floor(hash01(seed, x, z, 201) * a.length)];
  for (let cz = 0; cz < N; cz += CH) for (let cx = 0; cx < N; cx += CH) {
    const g = new Tris();
    for (let z = cz; z < cz + CH; z++) for (let x = cx; x < cx + CH; x++) {
      const i = z * V + x, a = h[i], b = h[i + 1], c = h[i + V], d = h[i + V + 1], bi = biome[tidx(x, z)];
      const broad = 0.93 + 0.14 * noise2(seed + 300, x / 9, z / 9);
      for (const up of [true, false]) {
        const hs = up ? [a, c, d] : [a, d, b], lo = Math.min(...hs), hi = Math.max(...hs), steep = hi - lo;
        let col: [number, number, number], ch = 0, s = broad * (0.97 + 0.06 * hash01(x, z, up ? 1 : 2));
        if (bi === Biome.Water) col = lo < -1 ? BED[2] : lo < -0.4 ? BED[1] : BED[0];
        else if (bi === Biome.Sand) col = pick(SAND, x, z);
        else if (bi === Biome.Snow) col = steep > 2 ? pick(ROCK, x, z) : pick(SNOW, x, z);
        else if (bi === Biome.Rock || steep > 1.2) { col = pick(ROCK, x, z); s *= 0.9 + 0.18 * hash01(Math.floor(hi * 1.5), 5, seed); if (hi > 11 && steep < 1.6 && hash01(x, z, 8) < (hi - 10) * 0.22) col = pick(SNOW, x, z); }
        else { col = pick(bi === Biome.Forest ? FOREST : bi === Biome.Meadow ? MEADOW : GRASS, x, z); ch = 1; if (steep >= 0.5) s *= 0.97; if (hi <= 1 && lo < 0.5) { col = pick(DIRT, x, z); ch = 0; s *= 1.25; } }
        if (up) g.tri(x, a, z, x, c, z + 1, x + 1, d, z + 1, col, ch, s); else g.tri(x, a, z, x + 1, d, z + 1, x + 1, b, z, col, ch, s);
      }
    }
    const m = new Mesh(g.geo(), groundMaterial); m.receiveShadow = true; m.castShadow = true; m.matrixAutoUpdate = false; scene.add(m); out.push(m);
  }
  // The cut edge: soil and rock layers, like a sample lifted out of the ground.
  const g = new Tris();
  const side = (x0: number, z0: number, x1: number, z1: number, k: number) => {
    const ya = surfaceY(h, x0, z0), yb = surfaceY(h, x1, z1), base = -5 - Math.floor(3.5 * noise2(seed + 400, k / 7, 1)) * 0.5 - Math.floor(hash01(k, 9) * 2) * 0.5;
    let top = [ya, yb], lvl = 0;
    const cuts = [0.45, 1.3, 2.2, 3.4, 5, 7.4, 60];
    while (lvl < 7 && Math.max(top[0], top[1]) > base) {
      const wob = 0.3 * noise2(seed + 410 + lvl, k / 5, 2);
      const na = Math.max(base, ya - cuts[lvl] - wob), nb = Math.max(base, yb - cuts[lvl] - wob);
      g.quad([x0, na, z0], [x1, nb, z1], [x1, top[1], z1], [x0, top[0], z0], STRATA[lvl], 0, 0.95 + 0.1 * hash01(k, lvl, 4));
      top = [na, nb]; lvl++;
    }
    return base;
  };
  for (let i = 0; i < N; i++) { side(i, N, i + 1, N, i); side(N, i + 1, N, i, i + 1000); side(i + 1, 0, i, 0, i + 2000); side(0, i, 0, i + 1, i + 3000); }
  const m = new Mesh(g.geo(), groundMaterial); m.matrixAutoUpdate = false; scene.add(m); out.push(m);
  return out;
}

export const DECK_Y = 0.52;

/** Streets, from footpaths worn into the grass to asphalt with kerbs and crossings. */
export function roadGeometry(t: Terrain, roads: Uint8Array, occupied: (i: number) => boolean, yard: (x: number, z: number) => number): BufferGeometry {
  const g = new Tris(), { h } = t;
  const at = (x: number, z: number) => (x < 0 || z < 0 || x >= N || z >= N ? 0 : roads[tidx(x, z)]);
  const C = hexes(['#c9ab77', '#c2a26d', '#aaa294', '#a1998b', '#63686e', '#5e6369', '#cfcabf', '#c5c0b4', '#eef0ea', '#a88a5e', '#8a8478']);
  const y = (x: number, z: number) => surfaceY(h, x, z);
  const patch = (x0: number, z0: number, x1: number, z1: number, up: number, col: ArrayLike<number>, s = 1, flat?: number) => {
    const q = (x: number, z: number) => (flat ?? y(Math.min(x, N - 0.001), Math.min(z, N - 0.001))) + up;
    // Split on the same diagonal as the ground so nothing pokes through.
    const A = [x0, q(x0 + 1e-4, z0 + 1e-4), z0], B = [x1, q(x1 - 1e-4, z0 + 1e-4), z0], Cc = [x0, q(x0 + 1e-4, z1 - 1e-4), z1], D = [x1, q(x1 - 1e-4, z1 - 1e-4), z1];
    g.tri(A[0], A[1], A[2], Cc[0], Cc[1], Cc[2], D[0], D[1], D[2], col, 0, s); g.tri(A[0], A[1], A[2], D[0], D[1], D[2], B[0], B[1], B[2], col, 0, s);
  };
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const r = at(x, z), here = tidx(x, z);
    if (occupied(here)) continue;
    if (!r) {
      // Back courts: once a block fills in, the grass between buildings gets paved.
      if (x > 0 && z > 0 && x < N - 1 && z < N - 1 && t.flat[here]) {
        const near = (occupied(here - 1) ? 1 : 0) + (occupied(here + 1) ? 1 : 0) + (occupied(here - N) ? 1 : 0) + (occupied(here + N) ? 1 : 0), k = yard(x, z);
        if (near >= 2 && k > 0) { patch(x, z, x + 1, z + 1, 0.02, k > 1 ? C[hash01(x, z, 62) > 0.5 ? 6 : 7] : C[hash01(x, z, 62) > 0.5 ? 0 : 1], 0.9 + 0.06 * hash01(x, z, 63)); if (k > 1 && hash01(x, z, 64) < 0.3) g.box(x + 0.3 + hash01(x, z, 65) * 0.4, surfaceY(h, x + 0.5, z + 0.5) + 0.02, z + 0.35, 0.16, 0.2, 0.14, C[hash01(x, z, 66) > 0.5 ? 9 : 4]); }
      }
      continue;
    }
    const lv = r & 7, e = at(x + 1, z), w = at(x - 1, z), s = at(x, z + 1), n = at(x, z - 1), j = hash01(x, z, 61);
    const cnt = (e ? 1 : 0) + (w ? 1 : 0) + (s ? 1 : 0) + (n ? 1 : 0);
    if (r & ROAD_BRIDGE) {
      const col = lv === 1 ? hexes(['#a87c4c'])[0] : lv === 2 ? C[2] : C[4], rail = lv === 1 ? hexes(['#7a5636'])[0] : C[6];
      g.box(x + 0.5, DECK_Y - 0.22, z + 0.5, 1, 0.22, 1, rail, 0.85); patch(x, z, x + 1, z + 1, 0.004, col, 0.96 + j * 0.08, DECK_Y);
      if (lv === 1) for (let k = 0; k < 4; k++) { if (e || w) patch(x + k * 0.25, z, x + k * 0.25 + 0.025, z + 1, 0.008, rail, 0.8, DECK_Y); else patch(x, z + k * 0.25, x + 1, z + k * 0.25 + 0.025, 0.008, rail, 0.8, DECK_Y); }
      for (const [on, bx, bz, bw, bd] of [[e, 0.96, 0.5, 0.08, 1], [w, 0.04, 0.5, 0.08, 1], [s, 0.5, 0.96, 1, 0.08], [n, 0.5, 0.04, 1, 0.08]] as const) if (!on) { g.box(x + bx, DECK_Y, z + bz, bw, 0.2, bd, rail); g.box(x + bx, DECK_Y, z + bz, 0.14, 0.3, 0.14, rail, 1.05); }
      if ((x + z) % 2 === 0) g.box(x + 0.5, -2.5, z + 0.5, 0.45, 2.8, 0.45, C[10]);
      continue;
    }
    if (tileMax(h, x, z) - tileMin(h, x, z) > 2.4) continue;
    if (lv === 1) {
      const c = C[j > 0.5 ? 0 : 1], a = 0.24 + j * 0.05;
      patch(x + a, z + a, x + 1 - a, z + 1 - a, 0.022, c);
      if (e) patch(x + 1 - a, z + a, x + 1, z + 1 - a, 0.022, c); if (w) patch(x, z + a, x + a, z + 1 - a, 0.022, c);
      if (s) patch(x + a, z + 1 - a, x + 1 - a, z + 1, 0.022, c); if (n) patch(x + a, z, x + 1 - a, z + a, 0.022, c);
      if (e && s && at(x + 1, z + 1)) patch(x + 1 - a, z + 1 - a, x + 1, z + 1, 0.022, c); if (w && s && at(x - 1, z + 1)) patch(x, z + 1 - a, x + a, z + 1, 0.022, c); if (e && n && at(x + 1, z - 1)) patch(x + 1 - a, z, x + 1, z + a, 0.022, c); if (w && n && at(x - 1, z - 1)) patch(x, z, x + a, z + a, 0.022, c);
      if (j > 0.6) patch(x + 0.4, z + 0.42, x + 0.5, z + 0.5, 0.027, C[9]);
      continue;
    }
    const base = lv === 2 ? C[j > 0.5 ? 2 : 3] : C[j > 0.5 ? 4 : 5], k = 0.17, up = 0.024;
    patch(x, z, x + 1, z + 1, up, base, 0.98 + j * 0.04);
    if (lv === 2) for (let q = 0; q < 5; q++) { const a = hash01(x, z, q, 71) * 0.8 + 0.05, b = hash01(x, z, q, 72) * 0.8 + 0.05; patch(x + a, z + b, x + a + 0.12, z + b + 0.09, up + 0.004, q % 2 ? C[10] : C[6], 0.93); }
    const kerb = (x0: number, z0: number, x1: number, z1: number) => patch(x0, z0, x1, z1, 0.055, C[6], 0.97 + j * 0.05);
    if (!e) kerb(x + 1 - k, z, x + 1, z + 1); if (!w) kerb(x, z, x + k, z + 1); if (!s) kerb(x, z + 1 - k, x + 1, z + 1); if (!n) kerb(x, z, x + 1, z + k);
    if (e && s && !at(x + 1, z + 1)) kerb(x + 1 - k, z + 1 - k, x + 1, z + 1); if (w && s && !at(x - 1, z + 1)) kerb(x, z + 1 - k, x + k, z + 1); if (e && n && !at(x + 1, z - 1)) kerb(x + 1 - k, z, x + 1, z + k); if (w && n && !at(x - 1, z - 1)) kerb(x, z, x + k, z + k);
    if (lv === 3 && cnt >= 2) {
      const ew = e && w && !n && !s, ns = n && s && !e && !w, m = up + 0.005;
      const busy = (a: number, b: number) => { const q = at(a, b); if (!q) return false; let c = 0; if (at(a + 1, b)) c++; if (at(a - 1, b)) c++; if (at(a, b + 1)) c++; if (at(a, b - 1)) c++; return c >= 3; };
      if (ew) { if (busy(x + 1, z) || busy(x - 1, z)) { const o = busy(x + 1, z) ? 0.66 : 0.12; for (let q = 0; q < 4; q++) patch(x + o, z + 0.22 + q * 0.15, x + o + 0.24, z + 0.3 + q * 0.15, m, C[8]); } else patch(x + 0.28, z + 0.475, x + 0.72, z + 0.525, m, C[8]); }
      else if (ns) { if (busy(x, z + 1) || busy(x, z - 1)) { const o = busy(x, z + 1) ? 0.66 : 0.12; for (let q = 0; q < 4; q++) patch(x + 0.22 + q * 0.15, z + o, x + 0.3 + q * 0.15, z + o + 0.24, m, C[8]); } else patch(x + 0.475, z + 0.28, x + 0.525, z + 0.72, m, C[8]); }
    }
  }
  return g.geo();
}

export function buildWater(t: Terrain, scene: Scene) {
  const data = new Uint8Array(V * V);
  for (let i = 0; i < V * V; i++) data[i] = Math.max(0, Math.min(255, ((t.h[i] + 3) / 5) * 255));
  const tex = new DataTexture(data, V, V, RedFormat, UnsignedByteType); tex.magFilter = tex.minFilter = LinearFilter; tex.unpackAlignment = 1; tex.needsUpdate = true;
  const mat = new ShaderMaterial({
    uniforms: { ...U, uH: { value: tex } }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vP; varying float vSide; attribute float side; void main(){ vP = position; vSide = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uH, uCloudTex; uniform float uTime, uNight, uCloud, uFlash, uFog, uWet, uWinter; uniform vec3 uSkyCol, uSunCol, uFogCol; varying vec3 vP; varying float vSide;
      float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n2(vec2 p){ return texture2D(uCloudTex, p).r; }
      void main(){
        vec2 uv = (vP.xz + .5) / ${V.toFixed(1)};
        float depth = ${WATER_Y.toFixed(3)} - (texture2D(uH, uv).r * 5. - 3.);
        vec3 shallow = vec3(.17,.62,.66), mid = vec3(.05,.36,.55), deep = vec3(.022,.19,.40);
        vec3 c = mix(shallow, mid, smoothstep(.0, .75, depth)); c = mix(c, deep, smoothstep(.7, 2.4, depth));
        // Blocky ripples, to belong with everything else here.
        vec2 cell = floor(vP.xz * 5.) / 5.;
        float w = n2(cell * .06 + vec2(uTime * .008, uTime * .005)) + n2(cell * vec2(.11, .07) - vec2(uTime * .011, -uTime * .004)) * .8;
        c *= .9 + .22 * smoothstep(.7, 1.15, w);
        float px = fwidth(vP.x) * 5.; float glint = (1. - smoothstep(.25, .8, px)) * step(1.06, w) * step(.72, h21(cell + floor(uTime * 1.6 + h21(cell) * 4.)));
        c += uSunCol * glint * .32 * (1. - uNight * .6);
        float edge = depth + .12 * sin(uTime * .9 + (vP.x + vP.z) * .9) + .1 * (w - .9);
        float foam = smoothstep(.17, .1, edge) * .75 + smoothstep(.035, .0, abs(edge - .33)) * .4;
        c = mix(c, vec3(.92,.97,.97), clamp(foam, 0., 1.));
        c = mix(c, vec3(.80,.88,.93), uWinter * smoothstep(.85, .35, depth) * step(.35, h21(floor(vP.xz * 1.5)) + (.9 - depth) * .5) * .85);
        float cl = n2(vP.xz * .0085 + vec2(uTime * .0021, uTime * .0012));
        c *= 1. - smoothstep(.62 - uCloud * .4, .8 - uCloud * .22, cl) * .22;
        c = mix(c, c * uSkyCol * 1.5, .3);
        c *= mix(1., .24, uNight); c += vec3(.012,.03,.07) * uNight + uFlash * .3;
        c = mix(c, uFogCol, uFog * .4);
        float a = mix(.74, .95, smoothstep(.0, 1.3, depth)); if (vSide > .5) { c *= .62; a = .82; }
        gl_FragColor = vec4(c, max(a, foam));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const p: number[] = [], s: number[] = [];
  const q = (a: number[], b: number[], c: number[], d: number[], side: number) => { p.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) s.push(side); };
  q([0, WATER_Y, 0], [0, WATER_Y, N], [N, WATER_Y, N], [N, WATER_Y, 0], 0);
  for (let i = 0; i < N; i++) for (const [x0, z0, x1, z1] of [[i, N, i + 1, N], [N, i + 1, N, i], [i + 1, 0, i, 0], [0, i, 0, i + 1]]) {
    const a = Math.min(WATER_Y, surfaceY(t.h, x0, z0)), b = Math.min(WATER_Y, surfaceY(t.h, x1, z1));
    if (a < WATER_Y || b < WATER_Y) q([x0, a, z0], [x1, b, z1], [x1, WATER_Y, z1], [x0, WATER_Y, z0], 1);
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('side', new BufferAttribute(new Float32Array(s), 1));
  const m = new Mesh(g, mat); m.renderOrder = 1; m.frustumCulled = false; scene.add(m);
  return m;
}
