import { Color, DataTexture, LinearFilter, MeshDepthMaterial, MeshLambertMaterial, RedFormat, RepeatWrapping, UnsignedByteType, Vector3, Vector4, type WebGLProgramParametersWithUniforms } from 'three';
import { hash01 } from '../shared/rng';

/** One set of uniforms drives every material, so season, night and weather change the whole world at once. */
function cloudTexture() {
  const S = 64, data = new Uint8Array(S * S);
  const g = (x: number, y: number, f: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    const h = (p: number, q: number) => hash01(((p % f) + f) % f, ((q % f) + f) % f, f);
    return (h(xi, yi) * (1 - a) + h(xi + 1, yi) * a) * (1 - b) + (h(xi, yi + 1) * (1 - a) + h(xi + 1, yi + 1) * a) * b;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) data[y * S + x] = 255 * (g((x / S) * 4, (y / S) * 4, 4) * 0.55 + g((x / S) * 8, (y / S) * 8, 8) * 0.3 + g((x / S) * 16, (y / S) * 16, 16) * 0.15);
  const t = new DataTexture(data, S, S, RedFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uLit: { value: 0 }, uSnow: { value: 0 }, uWind: { value: 0.5 }, uWet: { value: 0 },
  uAutumn: { value: 0 }, uSpring: { value: 0 }, uWinter: { value: 0 }, uCropH: { value: 1 }, uCropCol: { value: new Color('#8fb04a') }, uFlower: { value: 1 },
  uGrass: { value: new Color(1, 1, 1) }, uCloud: { value: 0.3 }, uCloudTex: { value: cloudTexture() }, uFog: { value: 0 }, uFogCol: { value: new Color('#dfe8ee') },
  uSunDir: { value: new Vector3(0.5, 0.8, 0.3) }, uSunCol: { value: new Color('#fff') }, uSkyCol: { value: new Color('#9cc4e4') }, uFlash: { value: 0 },
  /** Followed person (xyz) and radius (w) of the cutaway that keeps them in sight. uView points at the camera. */
  uPeek: { value: new Vector4(0, 0, 0, 0) }, uView: { value: new Vector3(0, 1, 0) },
};

const VERT_HEAD = /* glsl */ `
attribute vec3 tone; attribute vec2 aux;
uniform float uTime, uWind, uAutumn, uSpring, uWinter, uCropH, uFlower, uSnow; uniform vec3 uCropCol, uGrass;
varying vec3 vTone, vWPos, vWNor; varying vec4 vInfo; varying vec2 vAux; varying float vLocalY;
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
#ifdef LE_INST
attribute vec3 iTint, iTint2; attribute vec4 iInfo;
#endif`;

const VERT_BODY = /* glsl */ `
vTone = tone; vAux = aux; vLocalY = position.y;
#ifdef LE_INST
  vInfo = iInfo;
  mat4 wm = modelMatrix * instanceMatrix;
  float ch = aux.x;
  if (ch > .5 && ch < 1.5) vTone *= iTint;
  else if (ch > 1.5 && ch < 2.5) vTone *= iTint2;
  else if (ch > 2.5 && ch < 3.5) {
    vec3 wp0 = (wm * vec4(position, 1.)).xyz;
    float hh = h11(iInfo.x * .37 + floor(wp0.x * .7) * 3.1 + floor(wp0.z * .7) * 7.7);
    vec3 fall = mix(vec3(.72,.30,.05), mix(vec3(.62,.12,.05), vec3(.78,.52,.08), step(.55, hh)), step(.35, hh)) * (.75 + tone.g * .9);
    vTone = mix(vTone, vTone * vec3(1.25,1.28,.85), uSpring * .55);
    vTone = mix(vTone, fall, clamp(uAutumn * 1.6 - hh * .6, 0., 1.));
    vTone = mix(vTone, vec3(.42,.31,.24) * (.82 + hh * .4), uWinter * .88);
    transformed.xz += sin(uTime * (1.1 + hh * .5) + wp0.xz * .8 + hh * 6.) * .03 * uWind * max(0., position.y);
  }
  else if (ch > 3.5 && ch < 4.5) { vTone *= uCropCol; transformed.y = .02 + (transformed.y - .02) * uCropH; transformed.x += sin(uTime * 1.6 + (wm * vec4(position,1.)).x * 1.7 + position.z) * .03 * uWind * uCropH * step(.05, position.y); }
  else if (ch > 4.5) { vTone = mix(vec3(.2,.26,.09), vTone, uFlower); }
#else
  vInfo = vec4(0., 1., 0., 0.);
  mat4 wm = modelMatrix;
  if (aux.x > .5) vTone *= uGrass;
#endif
vWPos = (wm * vec4(transformed, 1.)).xyz; vWNor = normalize(mat3(wm) * normal);`;

const FRAG_HEAD = /* glsl */ `
uniform float uTime, uNight, uLit, uSnow, uCloud, uFog, uWet, uFlash, uWinter; uniform sampler2D uCloudTex; uniform vec3 uFogCol, uSkyCol, uView; uniform vec4 uPeek;
varying vec3 vTone, vWPos, vWNor; varying vec4 vInfo; varying vec2 vAux; varying float vLocalY;
float h11f(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`;

const FRAG_COLOR = /* glsl */ `
if (vInfo.y < 1. && vLocalY > .06 && vLocalY > vInfo.y * vInfo.w) discard;
#ifdef LE_INST
if (uPeek.w > .01) {
  vec3 pq = vWPos - uPeek.xyz; float along = dot(pq, uView);
  if (along > .45 && h21(floor(gl_FragCoord.xy * .5)) > smoothstep(uPeek.w * .78, uPeek.w, length(pq - uView * along))) discard;
}
#endif
if (uWinter > .01 && vAux.x > 2.5 && vAux.x < 3.5) {
  // Fallen leaves: the crown breaks into twigs. Too far away to see twigs, it stays a soft brown mass.
  vec3 cell = floor(vWPos * 8. + .02); float near = 1. - smoothstep(.35, 1.1, fwidth(vWPos.x) * 8. + fwidth(vWPos.z) * 8.);
  if (h21(cell.xz + cell.y * 17.3) < uWinter * near * (vWNor.y > .6 ? .5 : .74)) discard;
}
diffuseColor.rgb = vTone;
float glowId = vAux.y;
bool isWin = glowId > .5;
float roomH = h11f(glowId * 1.37 + vInfo.x * 13.1);
if (isWin) { diffuseColor.rgb = mix(diffuseColor.rgb, uSkyCol * .8, .12 + .3 * step(.72, roomH) * (1. - uNight)); }
float snowN = h21(floor(vWPos.xz * 7.)) * .35;
float snowAmt = isWin || glowId < -.5 ? 0. : smoothstep(.2, .55, uSnow * 1.25 - snowN) * smoothstep(.55, .9, vWNor.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.74,.8,.89), snowAmt);
diffuseColor.rgb *= 1. - uWet * .22 * smoothstep(.5, .9, vWNor.y);`;

const FRAG_LIGHT = /* glsl */ `
float cl = texture2D(uCloudTex, vWPos.xz * .0085 + vec2(uTime * .0021, uTime * .0012)).r;
outgoingLight *= 1. - smoothstep(.62 - uCloud * .4, .8 - uCloud * .22, cl) * .34 * (1. - uNight * .8);
if (isWin) {
  float on = step(roomH, uLit * (vInfo.z > 0. ? vInfo.z : 1.)) * step(1., vInfo.y);
  vec3 warm = mix(vec3(1., .62, .24), vec3(1., .83, .55), h11f(glowId * 3.7 + vInfo.x));
  outgoingLight = mix(outgoingLight, warm * (1.05 + .35 * h11f(glowId + vInfo.x * 2.)), on * uNight);
} else if (glowId < -.5) outgoingLight = mix(outgoingLight, vTone * 1.5, .25 + .75 * uNight);
outgoingLight += uFlash * vec3(.5,.55,.7);
float mist = uFog * smoothstep(9., -.5, vWPos.y) * (.35 + .65 * texture2D(uCloudTex, vWPos.xz * .013 - vec2(uTime * .004, 0.)).r);
outgoingLight = mix(outgoingLight, uFogCol, clamp(mist, 0., .8));`;

function inject(s: WebGLProgramParametersWithUniforms) {
  Object.assign(s.uniforms, U);
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_HEAD}`).replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`).replace('#include <opaque_fragment>', `${FRAG_LIGHT}\n#include <opaque_fragment>`);
}

function make(inst: boolean) {
  const m = new MeshLambertMaterial({ color: 0xffffff });
  if (inst) m.defines = { LE_INST: '' };
  m.onBeforeCompile = inject;
  m.customProgramCacheKey = () => (inst ? 'le-inst' : 'le-ground');
  return m;
}
export const instMaterial = make(true);
export const groundMaterial = make(false);

/** Buildings under construction only cast the shadow of what already stands. */
export const buildDepth = new MeshDepthMaterial();
buildDepth.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iInfo; varying vec3 vCut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = vec3(position.y, iInfo.y, iInfo.w);');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCut;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCut.y < 1. && vCut.x > .06 && vCut.x > vCut.y * vCut.z) discard;');
};

/** Animated bodies: people, animals. `aux.x` picks colours, `part` picks the moving limb. */
type Uniforms = Record<string, { value: unknown }>;
const BODY_HEAD = /* glsl */ `
attribute vec3 tone; attribute vec4 part; /* id, variant slot, variant, pivotY */
attribute vec3 cA, cB, cC, cD; attribute vec4 iVar; /* hair, hat, extra, phase */ attribute vec2 iPose; /* pose, amount */
uniform float uTime; varying vec3 vTone, vWPos;
mat3 rx(float a){ float s = sin(a), c = cos(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
mat3 rz(float a){ float s = sin(a), c = cos(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }`;
const BODY_VERT = /* glsl */ `
vTone = tone;
if (tone.r < 0.) { float q = -tone.r; vTone = (q < 1.5 ? cA : q < 2.5 ? cB : q < 3.5 ? cC : cD) * tone.g; }
float id = part.x, ph = iVar.w, pose = iPose.x, amt = iPose.y;
if (part.y > .5) { float want = part.y < 1.5 ? iVar.x : part.y < 2.5 ? iVar.y : iVar.z; if (abs(want - part.z) > .5) transformed = vec3(0.); }
vec3 pv = vec3(0., part.w, 0.);
float sw = sin(ph) * amt;
if (id > .5 && id < 1.5) transformed = rx(sw * .75) * (transformed - pv) + pv;
else if (id > 1.5 && id < 2.5) transformed = rx(-sw * .75) * (transformed - pv) + pv;
else if (id > 2.5 && id < 4.5) {
  float s = id < 3.5 ? 1. : -1.;
  float a = -s * sw * .7;
  if (pose > 2.5 && pose < 3.5) a = -1. - .75 * sin(uTime * 5. + ph + s * .2);
  if (pose > 3.5 && pose < 4.5) a = -2.5 + .5 * sin(uTime * 8. + ph * s);
  if (pose > 4.5 && pose < 5.5) a = -1.15 + .35 * sin(uTime * 7. + s * 1.4 + ph);
  if (pose > .5 && pose < 1.5) a = -max(0., sin(uTime * .9 + ph)) * .9 * step(0., s * sin(uTime * .23 + ph * 2.));
  transformed = rx(a) * (transformed - pv) + pv;
}
else if (id > 5.5 && id < 7.5) { float s = id < 6.5 ? 1. : -1.; transformed = rz(s * (sin(uTime * 9. + ph) * .7 * amt)) * (transformed - pv) + pv; }
else if (id > 4.5 && id < 5.5 && pose > .5) transformed = rx(.1 * sin(uTime * 1.3 + ph)) * (transformed - pv) + pv;
if (pose > 1.5 && pose < 2.5) { if (id > .5 && id < 2.5) transformed = rx(-1.45) * (transformed - pv) + pv; transformed.y -= part.w > 0. || id < .5 ? .07 : 0.; }
if (pose > 3.5 && pose < 5.5) transformed.y += abs(sin(uTime * 6. + ph)) * .07;`;
export function makeBodyMaterial(uniforms: Uniforms) {
  const m = new MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, uniforms);
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BODY_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${BODY_VERT}\nvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime, uCloud, uNight, uFlash, uFog; uniform sampler2D uCloudTex; uniform vec3 uFogCol; varying vec3 vTone, vWPos;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vTone;')
    .replace('#include <opaque_fragment>', `float cl = texture2D(uCloudTex, vWPos.xz * .0085 + vec2(uTime * .0021, uTime * .0012)).r;
outgoingLight *= 1. - smoothstep(.62 - uCloud * .4, .8 - uCloud * .22, cl) * .34 * (1. - uNight * .8); outgoingLight += diffuseColor.rgb * uNight * .16 + uFlash * .4;
outgoingLight = mix(outgoingLight, uFogCol, uFog * .3);\n#include <opaque_fragment>`);
  };
  return m;
}
export const bodyMaterial = makeBodyMaterial(U);
