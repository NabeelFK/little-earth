import { AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, HemisphereLight, InstancedBufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, AdditiveBlending, BoxGeometry, Vector3, type Scene } from 'three';
import { clamp, hash01, lerp, sstep } from '../shared/rng';
import { snowCover, type Sky } from '../sim/weather';
import { U } from './materials';

const col = (h: string) => new Color(h);
/** Sky and light through the day: phase, zenith, horizon, sun colour, sun strength, ambient strength. */
const KEYS: [number, Color, Color, Color, number, number][] = [
  [0.0, col('#0d1a33'), col('#1d3050'), col('#7f9fd8'), 0.95, 0.75],
  [0.215, col('#1a2a4c'), col('#4a4a6e'), col('#7f9fd8'), 0.7, 0.75],
  [0.262, col('#6f93bf'), col('#f2b48c'), col('#ffb27a'), 1.7, 1.15],
  [0.33, col('#7fb4dc'), col('#dfe9ea'), col('#ffe2ba'), 2.8, 1.5],
  [0.5, col('#78b3e2'), col('#d9ebf2'), col('#fff3df'), 3.2, 1.65],
  [0.68, col('#7eb0d8'), col('#f0e2c8'), col('#ffe0b0'), 2.9, 1.5],
  [0.755, col('#6b7fb0'), col('#f49f74'), col('#ff9d5c'), 2.0, 1.15],
  [0.8, col('#2c3a66'), col('#7a5a7a'), col('#9a8fc4'), 0.7, 0.8],
  [0.86, col('#0f1d3a'), col('#22365a'), col('#7f9fd8'), 0.95, 0.75],
  [1.0, col('#0d1a33'), col('#1d3050'), col('#7f9fd8'), 0.95, 0.75],
];

export class SkyRig {
  sun = new DirectionalLight('#fff', 2);
  hemi = new HemisphereLight('#bcd9ee', '#8a9a62', 1);
  fill = new AmbientLight('#fff', 0.25);
  private bg: ShaderMaterial;
  private smoke: InstancedMesh; private smokeMat: ShaderMaterial; private puffs = 0;
  private rain: InstancedMesh; private rainMat: ShaderMaterial;
  private pools: InstancedMesh; private poolMat: MeshBasicMaterial;
  private clouds: InstancedMesh; private cloudMat: ShaderMaterial;
  private flash = 0;
  night = 0;
  zenith = new Color(); horizon = new Color();

  constructor(private scene: Scene) {
    scene.add(this.sun, this.sun.target, this.hemi, this.fill);
    this.sun.castShadow = true; this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 2.2;
    this.bg = new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { a: { value: this.zenith }, b: { value: this.horizon }, n: { value: 0 }, r: { value: 1.6 } }, vertexShader: 'varying vec2 v; void main(){ v = position.xy; gl_Position = vec4(position.xy, 1., 1.); }',
      fragmentShader: `uniform vec3 a, b; uniform float n, r; varying vec2 v; float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main(){ float t = clamp(v.y * .5 + .5, 0., 1.); vec3 c = mix(b, a, smoothstep(0., 1., t)); vec2 g = floor(v * vec2(r, 1.) * 90.); float s = step(.9965, h(g)); c += s * n * vec3(.5,.55,.7) * (.4 + .6 * h(g + 3.)); gl_FragColor = vec4(c, 1.); #include <colorspace_fragment>
      }`.replace(' #include', '\n#include') });
    const tri = new BufferGeometry(); tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const sky = new Mesh(tri, this.bg); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

    // Smoke: puffs rise and shrink entirely on the GPU.
    this.smokeMat = new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U }, vertexShader: `uniform float uTime, uWind; attribute vec4 at; varying float vA; varying vec3 vN; void main(){ float life = fract(uTime * .11 + at.w); float s = mix(.09, .34, life); vec3 p = position * s + at.xyz; p.y += life * 1.9; p.x += life * life * (.7 + uWind * 1.3); p.z += life * .35 + sin(uTime * .8 + at.w * 40.) * .06 * life; vA = (1. - life) * smoothstep(0., .1, life); vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: `uniform float uNight; varying float vA; varying vec3 vN; void main(){ vec3 c = vec3(.86,.86,.85) * (.78 + .22 * vN.y) * mix(1., .3, uNight); gl_FragColor = vec4(c, vA * .5);\n#include <colorspace_fragment>\n}` });
    this.smoke = new InstancedMesh(new BoxGeometry(1, 1, 1), this.smokeMat, 1); this.smoke.visible = false;

    // Rain and snow fill a box around the view and wrap.
    const n = 2600, seedA = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) seedA[i] = hash01(i, 8);
    const rg = new BoxGeometry(1, 1, 1); rg.setAttribute('sd', new InstancedBufferAttribute(seedA, 3));
    this.rainMat = new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, c: { value: new Vector3() }, box: { value: new Vector3(40, 20, 40) }, snow: { value: 0 }, amt: { value: 0 } }, vertexShader: `uniform float uTime, uWind, snow, amt; uniform vec3 c, box; attribute vec3 sd; varying float vA; void main(){ float fall = mix(15., 1.7, snow) * (.8 + sd.y * .4); vec3 q = sd * box; q.y -= uTime * fall; q.x += uTime * uWind * mix(2.5, .7, snow) + snow * sin(uTime + sd.z * 40.) * .4; q = c + mod(q - c, box) - box * .5; float k = box.x / 40.; vec3 s = mix(vec3(.013, .55, .013), vec3(.055), snow) * k; vec3 p = position * s; p.x += position.y * .06 * (1. - snow) * k; vA = step(sd.z, amt); gl_Position = projectionMatrix * viewMatrix * vec4(q + p, 1.); if (vA < .5) gl_Position = vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform float snow, uNight; void main(){ gl_FragColor = vec4(mix(vec3(.72,.82,.92), vec3(1.), snow) * mix(1., .6, uNight), mix(.36, .9, snow));\n#include <colorspace_fragment>\n}` });
    this.rain = new InstancedMesh(rg, this.rainMat, n); this.rain.frustumCulled = false; this.rain.visible = false; this.rain.renderOrder = 5; scene.add(this.rain);

    this.poolMat = new MeshBasicMaterial({ color: '#ffb45c', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.poolMat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = uv * 2. - 1.;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <color_fragment>', 'float rr = length(vQ); diffuseColor.a *= pow(max(0., 1. - rr), 1.7);'); };
    this.poolMat.defines = { USE_UV: '' };
    this.pools = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.poolMat, 1); this.pools.visible = false;

    // Clouds: soft clusters that stay clear of a close-up camera.
    const cn = 8, parts: number[] = []; const cg = new BoxGeometry(1, 1, 1);
    for (let i = 0; i < cn; i++) for (let k = 0; k < 9; k++) parts.push(i, (hash01(i, k, 1) - 0.5) * 15, (hash01(i, k, 2) - 0.2) * 2.4, (hash01(i, k, 3) - 0.5) * 8, 4 + hash01(i, k, 4) * 6, 1.5 + hash01(i, k, 5) * 1.8, 3 + hash01(i, k, 6) * 4, 0);
    const A = new Float32Array((parts.length / 8) * 4), B = new Float32Array((parts.length / 8) * 3); for (let i = 0; i < parts.length / 8; i++) { A.set(parts.slice(i * 8, i * 8 + 4), i * 4); B.set(parts.slice(i * 8 + 4, i * 8 + 7), i * 3); }
    cg.setAttribute('pa', new InstancedBufferAttribute(A, 4)); cg.setAttribute('pb', new InstancedBufferAttribute(B, 3));
    this.cloudMat = new ShaderMaterial({ transparent: true, depthWrite: true, uniforms: { ...U, op: { value: 0 }, tint: { value: new Color('#fff') } }, vertexShader: `uniform float uTime; attribute vec4 pa; attribute vec3 pb; varying vec3 vN; varying float vE; float h(float p){ return fract(sin(p * 91.7) * 4375.5); } void main(){ float i = pa.x; vec3 b = vec3(mod(h(i) * 300. + uTime * (.5 + h(i + 2.) * .5), 300.) - 54., 27. + h(i + 4.) * 7., h(i + 7.) * 240. - 24.); vec3 p = position * pb + pa.yzw + b; vN = normal; vE = smoothstep(-50., -20., b.x) * smoothstep(244., 214., b.x); p = mix(b, p, .2 + .8 * vE); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `uniform float op, uNight; uniform vec3 tint; varying vec3 vN; varying float vE; void main(){ vec3 c = tint * (.84 + .16 * vN.y + .05 * vN.x); gl_FragColor = vec4(c, op * vE); if (gl_FragColor.a < .02) discard;\n#include <colorspace_fragment>\n}` });
    this.clouds = new InstancedMesh(cg, this.cloudMat, parts.length / 8); this.clouds.frustumCulled = false; this.clouds.renderOrder = 6; scene.add(this.clouds);
  }

  setSmoke(points: [number, number, number][]) {
    this.smoke.removeFromParent(); this.smoke.geometry.dispose(); this.smoke.dispose();
    const per = 5, g = new BoxGeometry(1, 1, 1), a = new Float32Array(points.length * per * 4);
    points.forEach(([x, y, z], i) => { for (let k = 0; k < per; k++) a.set([x, y, z, (k + hash01(i, 3)) / per + hash01(i, k) * 0.08], (i * per + k) * 4); });
    g.setAttribute('at', new InstancedBufferAttribute(a, 4));
    this.puffs = points.length * per;
    this.smoke = new InstancedMesh(g, this.smokeMat, Math.max(1, this.puffs)); this.smoke.frustumCulled = false; this.smoke.renderOrder = 3; this.smoke.visible = this.puffs > 0; this.scene.add(this.smoke);
  }
  setPools(spots: [number, number, number][]) {
    this.pools.removeFromParent(); this.pools.geometry.dispose(); this.pools.dispose();
    this.pools = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.poolMat, Math.max(1, spots.length)); const m = this.pools.instanceMatrix.array;
    spots.forEach(([x, y, z], i) => { const o = i * 16; m[o] = 4.4; m[o + 5] = 1; m[o + 10] = 4.4; m[o + 12] = x; m[o + 13] = y + 0.06; m[o + 14] = z; m[o + 15] = 1; });
    this.pools.count = spots.length; this.pools.frustumCulled = false; this.pools.renderOrder = 2; this.scene.add(this.pools);
  }

  /** simT months, dayT days, secs a running clock for motion. */
  update(simT: number, dayT: number, secs: number, sky: Sky, target: Vector3, viewW: number, viewH: number, calm: boolean) {
    const f = dayT - Math.floor(dayT);
    let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] <= f) i++;
    const A = KEYS[i], B = KEYS[i + 1], k = clamp((f - A[0]) / (B[0] - A[0]), 0, 1);
    this.zenith.lerpColors(A[1], B[1], k); this.horizon.lerpColors(A[2], B[2], k);
    const night = 1 - sstep(0.235, 0.29, f) * (1 - sstep(0.755, 0.815, f)); this.night = night;
    const gloom = sky.cloud * 0.55 + sky.storm * 0.35;
    const grey = new Color('#93a3b1').multiplyScalar(lerp(1, 0.12, night));
    this.zenith.lerp(grey, gloom * 0.7); this.horizon.lerp(grey.clone().multiplyScalar(1.15), gloom * 0.6);
    this.sun.color.lerpColors(A[3], B[3], k); this.sun.intensity = lerp(A[4], B[4], k) * (1 - gloom * 0.55);
    const amb = lerp(A[5], B[5], k) * (1 - gloom * 0.1);
    this.hemi.color.copy(this.zenith).lerp(new Color('#ffffff'), 0.35 * (1 - night)); // Moonlight takes over early in dusk, so there is no dead moment between sunset and lamplight.
    const moonK = Math.min(1, night * 2.6), dusk = moonK * (1 - night);
    this.hemi.color.lerp(new Color('#6d8fd0'), moonK * 0.75).lerp(new Color('#c9a0b4'), dusk * 0.45); this.hemi.groundColor.set('#97996f').lerp(new Color('#33466b'), night); this.hemi.intensity = amb * lerp(1.15, 2.1, moonK); this.fill.intensity = 0.16 + moonK * 0.3;
    // Sun crosses from camera-right to camera-left; the moon keeps a fixed, flattering angle.
    const dayK = clamp((f - 0.24) / 0.54, 0, 1), moon = f < 0.232 || f > 0.79;
    const el = moon ? 0.95 : 0.36 + Math.sin(dayK * Math.PI) * 0.62, az = moon ? 2.6 : lerp(-0.5, 2.2, dayK);
    const dir = new Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    if (!moon) this.sun.intensity *= sstep(0, 0.05, dayK) * sstep(1, 0.95, dayK) * 0.9 + 0.1; else this.sun.intensity *= f < 0.5 ? 1 - sstep(0.2, 0.232, f) * 0.9 : 0.1 + 0.9 * sstep(0.79, 0.83, f);
    U.uSunDir.value.copy(dir); U.uSunCol.value.copy(this.sun.color); U.uSkyCol.value.copy(this.zenith).lerp(this.horizon, 0.45);
    // Fit the shadow frustum to the view and snap it to texels so shadows do not crawl.
    const half = Math.min(130, Math.max(viewW, viewH * 1.7) * 0.56 + 9), sh = this.sun.shadow, cam = sh.camera;
    const q = Math.round(half / 4) * 4;
    if (cam.right !== q) { cam.left = -q; cam.right = q; cam.top = q; cam.bottom = -q; cam.near = 1; cam.far = 320; cam.updateProjectionMatrix(); }
    const tex = (q * 2) / sh.mapSize.x, right = new Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
    const a = Math.round(target.dot(right) / tex) * tex, b = Math.round(target.dot(up) / tex) * tex, c = target.dot(dir);
    this.sun.target.position.set(0, 0, 0).addScaledVector(right, a).addScaledVector(up, b).addScaledVector(dir, c); this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 160); this.sun.target.updateMatrixWorld();

    // Season.
    const m = ((simT % 12) + 12) % 12;
    U.uAutumn.value = sstep(8, 9.6, m) * (1 - sstep(10.9, 11.6, m)); U.uSpring.value = sstep(2, 3, m) * (1 - sstep(4.6, 6, m)); U.uWinter.value = m > 6 ? sstep(10.9, 11.7, m) : 1 - sstep(1.7, 2.8, m);
    U.uSnow.value = snowCover(simT); U.uFlower.value = sstep(2.6, 3.8, m) * (1 - sstep(9.6, 10.8, m));
    const g = U.uGrass.value; g.setRGB(1, 1, 1); g.lerp(new Color(1.12, 1.02, 0.72), U.uAutumn.value * 0.6); g.lerp(new Color(0.9, 1.04, 0.95), U.uSpring.value * 0.6); g.lerp(new Color(1.05, 0.95, 0.85), U.uWinter.value * 0.6);
    U.uCropH.value = m < 2.5 ? 0.12 : m < 7.5 ? lerp(0.15, 1.15, (m - 2.5) / 5) : m < 8.9 ? 1.15 : m < 9.4 ? lerp(1.15, 0.15, (m - 8.9) / 0.5) : 0.12;
    U.uCropCol.value.set('#7a5c3c').lerp(new Color('#7fb245'), sstep(2.6, 4.2, m)).lerp(new Color('#e3bb4c'), sstep(6.4, 8, m)).lerp(new Color('#8a6a42'), sstep(9, 9.6, m));

    // Weather.
    U.uTime.value = secs; U.uNight.value = night; U.uWind.value = 0.45 + sky.rain * 0.8 + sky.storm * 0.9; U.uCloud.value = 0.12 + sky.cloud * 0.8; U.uWet.value = sky.rain;
    U.uFog.value = sky.fog * 0.75 * (1 - sstep(0.34, 0.52, f)) + sky.snow * 0.14 + sky.rain * 0.05; U.uFogCol.value.copy(this.horizon).lerp(new Color('#e8eef2').multiplyScalar(lerp(1, 0.16, night)), 0.6);
    U.uLit.value = f > 0.5 ? sstep(0.745, 0.83, f) * (1 - sstep(0.87, 1, f) * 0.62) * 0.74 : lerp(0.28, 0.12, sstep(0, 0.12, f)) + sstep(0.16, 0.23, f) * 0.34;
    if (sky.storm > 0.5 && !calm && hash01(Math.floor(secs * 9), 77) < 0.012) this.flash = 1;
    this.flash *= 0.82; U.uFlash.value = this.flash * 0.7;
    (this.bg.uniforms.n as { value: number }).value = night * (1 - gloom);
    this.bg.uniforms.r.value = viewW / viewH;
    const wet = Math.max(sky.rain, sky.snow); this.rain.visible = wet > 0.02;
    if (this.rain.visible) { const s = Math.max(26, viewH * 1.5); this.rainMat.uniforms.c.value.set(target.x, target.y + s * 0.2, target.z); this.rainMat.uniforms.box.value.set(s, s * 0.75, s); this.rainMat.uniforms.snow.value = sky.snow > sky.rain ? 1 : 0; this.rainMat.uniforms.amt.value = wet; }
    this.poolMat.opacity = night * 0.62; this.pools.visible = night > 0.03 && this.pools.count > 0;
    this.cloudMat.uniforms.op.value = sstep(70, 135, viewH) * 0.94; this.clouds.visible = this.cloudMat.uniforms.op.value > 0.02;
    this.cloudMat.uniforms.tint.value.set('#ffffff').lerp(this.horizon, 0.35).multiplyScalar(lerp(1, 0.3, night) * (1 - gloom * 0.25));
    this.smoke.visible = this.puffs > 0 && viewH < 120;
  }
}
