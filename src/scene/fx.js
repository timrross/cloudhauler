/**
 * Fire, smoke, sparks, dust and broken bits.
 *
 * Everything that bursts used to be the same burst: up to thirty square dots
 * of one colour, fading together in seven tenths of a second. A drifter blown
 * apart looked like a chunk of ore being scratched, only orange.
 *
 * A burst is now a small RECIPE (FX.bursts in data.js) of a few kinds of
 * particle, each of which behaves like what it is:
 *
 *   smoke  a lit, lumpy cloud that swells, slows and wears away into holes.
 *          Given heat it starts as a fireball and cools from white through
 *          orange to soot, which is what an explosion is.
 *   spark  a hot streak along the way it is going, slowing and falling
 *   chip   a tumbling flake of whatever broke
 *   flash  the first tenth of a second
 *   ring   the shock, seen edge on to nothing: it always faces the eye
 *
 * ONE DRAW, AND NO WORK PER FRAME. Where a particle is can be worked out from
 * where it started and how long ago, so the graphics card does that. A burst
 * writes its particles into a ring of slots once and nobody touches them
 * again. A full slot is simply written over.
 *
 * It is light and it is soot in the same draw: the picture is laid down as
 * "add this, and keep so much of what is behind", so a particle that keeps
 * everything is a glow and one that keeps nothing is a solid.
 *
 * It rolls dice of its own. The flight step's are part of how a leg plays
 * out, and how pretty a bang is should have no say in that.
 */

import * as THREE from 'three';
import { FX, SKY, SIGHTS } from '../data.js';
import { scene, skyTier } from './setup.js';

const KINDS = { smoke: 0, spark: 1, chip: 2, flash: 3, ring: 4 };
const CAP = FX.capacity;
/** Numbers to a particle: place and birth, way and life, sizes and drag and fall, colour and kind, and four more. */
const STRIDE = 20;

let mesh = null, slots = null, data = null, uniforms = null, lamp = null;
/** Bangs whose light is still to come. */
const toLight = [];
let clock = 0, next = 0, lastDies = 0, lampHeat = 0;

let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  if (mq.addEventListener) mq.addEventListener('change', e => { reduceMotion = e.matches; });
}

/** Whether whoever is playing has asked for less movement. @returns {boolean} */
export function calm() { return reduceMotion; }

let dice = 1;
/** Its own dice, 0 to 1. */
function roll() {
  dice = (Math.imul(dice, 1664525) + 1013904223) >>> 0;
  return dice / 4294967296;
}
const between = r => r[0] + (r[1] - r[0]) * roll();

/* ---------- the picture of a puff ---------- */

/**
 * Four different billows. Each is a heap of balls seen from the front, so it
 * has a real lumpy face to catch the light: which way it leans in red and
 * green, how thick it is in blue, and in the alpha the order it wears away in.
 */
function billows() {
  const N = 128, W = N * 2, px = new Uint8Array(W * W * 4);
  const high = new Float32Array(N * N), wear = new Float32Array(N * N), thick = new Float32Array(N * N);
  let s = 90210;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let cell = 0; cell < 4; cell++) {
    high.fill(0); wear.fill(0); thick.fill(0);
    for (let b = 0; b < 110; b++) {
      // Big ones in the middle, small ones out at the edge.
      const out = Math.sqrt(rnd()) * 0.66, a = rnd() * Math.PI * 2;
      const r = (0.32 - 0.26 * out) * (0.5 + 0.7 * rnd()), cx = Math.cos(a) * out, cy = Math.sin(a) * out;
      const lift = (1 - out) * 0.45, worn = rnd();
      for (let y = 0; y < N; y++) {
        const dy = (y + 0.5) / N * 2 - 1 - cy;
        if (dy > r || dy < -r) continue;
        for (let x = 0; x < N; x++) {
          // Pushed about a little, so no big ball leaves a long smooth side.
          const push = 0.05 * Math.sin(y * 0.19 + cell * 2.1 + b) + 0.03 * Math.sin((x + y) * 0.31 + b * 1.7);
          const dx = (x + 0.5) / N * 2 - 1 - cx + push, q = r * r - dx * dx - dy * dy;
          if (q <= 0) continue;
          const h = lift + Math.sqrt(q), i = y * N + x;
          // How much of it is looked through. Nothing at a ball's rim, so the
          // edge of the whole heap is soft and not cut out with scissors.
          thick[i] += q * 7;
          if (h > high[i]) { high[i] = h; wear[i] = worn; }
        }
      }
    }
    // A noise of its own through it, so it wears in wisps and not in plates.
    const grid = [5, 11, 23, 47].map(n => ({ n, v: Float32Array.from({ length: (n + 1) * (n + 1) }, rnd) }));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let f = 0, amp = 0.5;
      for (const { n, v } of grid) {
        const u = x / N * n, w = y / N * n, a = u | 0, b = w | 0, p = u - a, q = w - b, e = p * p * (3 - 2 * p), g = q * q * (3 - 2 * q), k = b * (n + 1) + a;
        f += amp * ((v[k] * (1 - e) + v[k + 1] * e) * (1 - g) + (v[k + n + 1] * (1 - e) + v[k + n + 2] * e) * g); amp *= 0.55;
      }
      const i = y * N + x, m = Math.min(1, Math.max(0, (f / 1.01 - 0.5) * 2.2 + 0.5));
      wear[i] = 0.82 * m + 0.18 * wear[i];
      if (high[i] > 0) high[i] += (m - 0.5) * 0.10;
      // And nothing at the edge of the tile, or a puff has a straight side.
      const out = Math.hypot(x / N * 2 - 1, y / N * 2 - 1);
      thick[i] *= (0.45 + 1.1 * m) * Math.min(1, Math.max(0, (0.98 - out) / 0.2));
    }
    // Rubbed over a little, or every ball has a hard rim.
    for (const [f, times] of [[high, 2], [wear, 1], [thick, 1]]) for (let n = 0; n < times; n++) {
      const was = f.slice();
      for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
        const i = y * N + x;
        f[i] = (was[i] * 2 + was[i - 1] + was[i + 1] + was[i - N] + was[i + N]) / 6;
      }
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const at = (i, j) => high[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
      const nx = (at(x - 1, y) - at(x + 1, y)) * N * 0.22, ny = (at(x, y - 1) - at(x, y + 1)) * N * 0.22, l = 1 / Math.hypot(nx, ny, 1);
      const o = ((y + (cell >> 1) * N) * W + x + (cell & 1) * N) * 4, i = y * N + x;
      px[o] = (nx * l * 0.5 + 0.5) * 255;
      px[o + 1] = (ny * l * 0.5 + 0.5) * 255;
      px[o + 2] = (1 - Math.exp(-thick[i] * 1.4)) * 255;
      px[o + 3] = Math.min(1, wear[i]) * 255;
    }
  }
  const t = new THREE.DataTexture(px, W, W, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/* ---------- how one is drawn ---------- */

let billowsMade = null;
/** That picture, made the first time it is asked for. Her engines' smoke wears it too: see scene/exhaust.js. */
export function billow() { return billowsMade = billowsMade || billows(); }

const VERTEX = /* glsl */`
attribute vec4 aFrom, aWay, aHow, aColour, aMore;
uniform float uTime, uPixel;
varying vec2 vAt;
varying vec4 vColour, vMore;   // colour and kind; seed, heat, solidity, how far through
varying vec2 vTurn;
varying float vFar, vAge, vSeed;
void main() {
  float age = uTime - aFrom.w, through = age / aWay.w;
  vColour = aColour; vAge = age; vSeed = aMore.x;
  vMore = vec4(aMore.x, aMore.z, aMore.w, through);
  vAt = position.xy;
  if (age < 0.0 || through >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vTurn = vec2(1.0, 0.0); vFar = 0.0; return; }

  float drag = aHow.z, slow = exp(-drag * age);
  float run = drag > 0.01 ? (1.0 - slow) / drag : age;
  // Falling, or rising, up to the speed the air allows it.
  float fall = aHow.w * age * age * 0.5 / (1.0 + drag * age * 0.5);
  vec3 at = aFrom.xyz + aWay.xyz * run + vec3(0.0, fall, 0.0);
  vec4 mv = viewMatrix * vec4(at, 1.0);
  float far = -mv.z;
  float size = mix(aHow.x, aHow.y, 1.0 - pow(1.0 - through, 3.0));
  vec2 corner = position.xy;
  float a = aMore.x * 6.283 + aMore.y * run;
  vTurn = vec2(cos(a), sin(a));

  if (aColour.w == 1.0) {
    // As long as the way it goes in a thirtieth of a second, and never so
    // thin that it comes and goes between pixels: it goes faint instead.
    vec3 v = mat3(viewMatrix) * (aWay.xyz * slow + vec3(0.0, aHow.w * age, 0.0));
    float pace = length(v.xy);
    vec2 along = pace > 0.01 ? v.xy / pace : vec2(1.0, 0.0);
    float wide = max(size, far * uPixel * 1.1);
    vMore.z *= size / wide;
    mv.xy += along * corner.x * (wide + pace * 0.033) + vec2(-along.y, along.x) * corner.y * wide;
  } else if (aColour.w == 2.0) {
    // A flake turning over: seen flat, then edge on.
    float flip = cos(aMore.y * 2.3 * age + aMore.x * 9.0);
    // Plate goes to nothing edge on. Stone, which is never hot, is a lump.
    vec2 c = corner * vec2(1.0, aMore.z > 0.0 ? 0.25 + 0.75 * abs(flip) : 0.85 + 0.15 * abs(flip));
    mv.xy += vec2(c.x * vTurn.x - c.y * vTurn.y, c.x * vTurn.y + c.y * vTurn.x) * size;
    vMore.x = flip;
  } else {
    mv.xy += vec2(corner.x * vTurn.x - corner.y * vTurn.y, corner.x * vTurn.y + corner.y * vTurn.x) * size;
  }
  vFar = far;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */`
uniform sampler2D uBillow;
uniform vec3 uSun, fogColor;      // which way the sun is, as the eye sees it
uniform float fogDensity;
varying vec2 vAt;
varying vec4 vColour, vMore;
varying vec2 vTurn;
varying float vFar, vAge, vSeed;

/** The colour of something that hot: soot, red, orange, yellow, white. */
vec3 hot(float h) {
  vec3 f = vec3(3.6, 1.5, 0.45) * smoothstep(vec3(0.05, 0.10, 0.60), vec3(0.65, 1.15, 1.6), vec3(h)) * (0.3 + 1.3 * h);
  // Never so little green that it is crimson. Nothing burns crimson.
  f.g = max(f.g, f.r * 0.13);
  return f;
}

void main() {
  float kind = vColour.w, through = vMore.w, solid = 0.0;
  float r = length(vAt);
  vec3 c = vec3(0.0);
  float lit = 0.0;
  // Smoke that is a landmark and not a puff is laid down with its solidity
  // turned negative. See the plume in FX.bursts.
  float plume = kind == 0.0 ? step(vMore.z, -0.001) : 0.0, firm = abs(vMore.z);
  if (kind == 0.0) {
    vec2 cell = vec2(mod(floor(vMore.x * 64.0), 2.0), mod(floor(vMore.x * 32.0), 2.0));
    vec4 b = texture2D(uBillow, (clamp(vAt * 0.5 + 0.5, 0.01, 0.99) + cell) * 0.5);
    // Wears into holes, thin places first, as well as going faint.
    float worn = max(0.0, through * 1.1 - 0.12);
    float body = smoothstep(worn * 0.8, worn * 0.8 + 0.85, b.b * (0.66 + 0.5 * b.a));
    solid = body * firm * smoothstep(0.0, 0.05, through) * (1.0 - smoothstep(0.4, 1.0, through));
    vec2 n2 = b.rg * 2.0 - 1.0;
    vec3 n = vec3(n2.x * vTurn.x - n2.y * vTurn.y, n2.x * vTurn.y + n2.y * vTurn.x, sqrt(max(0.05, 1.0 - dot(n2, n2))));
    float sun = clamp(dot(n, uSun) * 0.6 + 0.4, 0.0, 1.0);
    // The sky lights it from all round, and the sun from one side.
    c = vColour.rgb * (vec3(0.95, 0.74, 0.55) + vec3(2.3, 1.8, 1.25) * sun * sun) * (0.6 + 0.5 * b.b);
    // The heat is deep in it, so it shows longest in the creases.
    float h = vMore.y * exp(-vAge * 2.6 / max(0.2, vMore.y)) * (0.45 + 1.0 * (1.0 - b.a)) * (0.5 + 0.7 * b.b);
    // Coolest where it is thinnest and as it goes, so yellow is never laid
    // faintly over soot, which is mustard.
    h *= (0.5 + 0.5 * body) * (1.0 - 0.45 * smoothstep(0.35, 0.85, through));
    vec3 fire = hot(h);
    lit = smoothstep(0.15, 0.6, h);
    c = mix(c, c * 0.25, smoothstep(0.05, 0.4, h)) + fire;
  } else if (kind == 1.0) {
    // Drawn out to nothing behind.
    float side = vAt.y / mix(0.25, 1.0, vAt.x * 0.5 + 0.5);
    float body = max(0.0, 1.0 - side * side) * (1.0 - smoothstep(0.2, 1.0, abs(vAt.x)));
    float left = 1.0 - through;
    c = mix(vColour.rgb, vec3(1.0, 0.97, 0.9), 0.4 * left * left * left * body) * body * left * vMore.z * 2.1;
  } else if (kind == 2.0) {
    if (vMore.y <= 0.0) {
      // A lump of stone, and a real one: the space inside nine flat cuts, as
      // seen from here. The nearest cut is the face, and off the end of them
      // all there is no stone.
      vec2 p = vec2(vAt.x * (1.0 + 0.5 * fract(vSeed * 5.7)), vAt.y);
      float high = 9.0;
      vec3 face = vec3(0.0, 0.0, 1.0);
      for (int i = 0; i < 9; i++) {
        vec3 dice = fract(sin(vec3(float(i) + vSeed * 57.0) * vec3(12.99, 78.23, 37.72)) * 43758.5);
        // The five round the side are spread evenly enough to close the shape.
        float a = (i < 5 ? float(i) * 1.2566 + dice.x * 0.6 : float(i) * 2.4 + dice.x * 1.3) + vMore.x * 0.5;
        float up = i < 5 ? 0.12 + 0.2 * dice.y : 0.45 + 0.5 * dice.y;
        vec3 n = vec3(vec2(cos(a), sin(a)) * sqrt(1.0 - up * up), up);
        float z = (0.52 + 0.3 * dice.z - dot(n.xy, p)) / n.z;
        if (z < high) { high = z; face = n; }
      }
      if (high < 0.0) discard;
      solid = 1.0 - smoothstep(0.75, 1.0, through);
      face.xy = vec2(face.x * vTurn.x - face.y * vTurn.y, face.x * vTurn.y + face.y * vTurn.x);
      float sun = max(0.0, dot(face, uSun));
      c = vColour.rgb * (vec3(0.34, 0.28, 0.24) + 0.2 * face.y + vec3(1.35, 1.1, 0.8) * sun);
    } else {
      // A splinter, no two the same shape, red hot along its edges longest.
      float s = fract(vSeed * 7.3), s2 = fract(vSeed * 23.1);
      vec2 p = vAt * vec2(1.0, 0.9 + 2.6 * s * s) + vec2((s2 - 0.5) * 1.2 * vAt.y, 0.0);
      if (max(max(p.x * 0.7 + p.y, -p.x * (0.5 + s2) - p.y * 0.9), max(p.y * 1.1 - p.x * 0.6 * s, p.x * 0.9 - p.y * 0.8)) > 0.62) discard;
      solid = 1.0 - smoothstep(0.75, 1.0, through);
      float gleam = abs(vMore.x), rim = smoothstep(0.1, 0.62, max(abs(p.x) * 0.7, abs(p.y)));
      c = vColour.rgb * (0.18 + 0.8 * gleam * (0.6 + 0.8 * vAt.x * vMore.x) + 2.2 * pow(gleam, 14.0)) + hot(vMore.y * exp(-vAge * 3.0) * (0.35 + 0.65 * rim));
    }
  } else if (kind == 3.0) {
    float a = atan(vAt.y, vAt.x);
    float rays = 0.72 + 0.28 * sin(a * 5.0 + vMore.x * 40.0) * sin(a * 3.0 + vMore.x * 17.0);
    float body = pow(max(0.0, 1.0 - r / rays), 2.2) * 1.4 + pow(max(0.0, 1.0 - r), 5.0) * 5.0;
    c = mix(vColour.rgb, vec3(1.0), clamp(body * 0.4, 0.0, 0.8)) * body * (1.0 - through) * (1.0 - through) * vMore.z;
  } else {
    // Broken arcs of it. A whole one is a soap bubble.
    float a = atan(vAt.y, vAt.x), k = vMore.x * 20.0;
    float edge = 0.90 - 0.03 * sin(a * 3.0 + k) - 0.02 * sin(a * 7.0 - k);
    float arc = smoothstep(-0.5, 0.9, sin(a * 2.0 + k) + 0.6 * sin(a * 5.0 - k * 1.7));
    float body = pow(smoothstep(edge - 0.16, edge, r), 3.0) * (1.0 - smoothstep(edge, edge + 0.08, r)) * arc;
    c = vColour.rgb * body * pow(1.0 - through, 2.4) * vMore.z;
  }
  // Right at the glass it goes, or one puff is the whole screen.
  float near = smoothstep(1.2, 5.0, vFar);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float murk = 1.0 - exp(-fogDensity * fogDensity * vFar * vFar);
  // It carries most of the way through the murk, comes up out of nothing at
  // the end of its reach, and is thin right round her or it is all she sees.
  murk *= 1.0 - 0.62 * plume;
  near *= mix(1.0, smoothstep(8.0, 60.0, vFar) * (1.0 - smoothstep(${(SIGHTS.seen - 40).toFixed(1)}, ${(SIGHTS.begin - 30).toFixed(1)}, vFar)), plume);
  bool glows = kind == 1.0 || kind > 2.5;
  // Murk hides a solid thing, and only dims a light.
  if (glows) gl_FragColor = vec4(gl_FragColor.rgb * near * (1.0 - 0.7 * murk), 0.0);
  // Soot sinks into the haze and fire shines through most of it, or a kill at
  // a hundred units is a lump the colour of the sky.
  else gl_FragColor = vec4(mix(gl_FragColor.rgb, fogColor, murk * (1.0 - 0.65 * lit)) * solid * near, solid * near);
}
`;

/** Build it. Call once, after the scene. */
export function buildFx() {
  if (mesh || !scene) return;
  data = new Float32Array(CAP * STRIDE);
  slots = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
  slots.setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  ['aFrom', 'aWay', 'aHow', 'aColour', 'aMore'].forEach((name, i) =>
    geo.setAttribute(name, new THREE.InterleavedBufferAttribute(slots, 4, i * 4)));
  geo.instanceCount = 0;
  uniforms = {
    uTime: { value: 0 }, uPixel: { value: 0.001 }, uBillow: { value: billow() }, uSun: { value: new THREE.Vector3() },
    fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, fogNear: { value: 1 }, fogFar: { value: 2 }
  };
  mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, fog: true,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
  }));
  const toSun = new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    uniforms.uSun.value.copy(toSun).transformDirection(camera.matrixWorldInverse);
    uniforms.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, renderer.domElement.height);
  };
  mesh.frustumCulled = false;
  mesh.renderOrder = FX.renderOrder;
  mesh.visible = false;
  scene.add(mesh);

  // One lamp for every bang there is, put wherever the last one was. It stays
  // in the scene at nothing: adding a lamp later would stop the game while
  // every material was made over again.
  if (skyTier === 'full') {
    lamp = new THREE.PointLight(FX.lamp.colour, 0, FX.lamp.reach, 1.6);
    scene.add(lamp);
  }
}

const _c = new THREE.Color();
const _out = new THREE.Vector3();

/**
 * Set something off.
 * @param {keyof typeof FX.bursts} name which recipe
 * @param {{x:number,y:number,z:number}} pos
 * @param {{colour?:number, stone?:number, size?:number, vel?:THREE.Vector3, dir?:THREE.Vector3, delay?:number}} [how]
 *   `colour` and `stone` stand in for the recipe's own 'colour' and 'stone',
 *   `vel` is what the thing was doing when it went, `dir` the way a spray goes
 */
export function burst(name, pos, how = {}) {
  if (!mesh) return;
  const size = how.size || 1, delay = how.delay || 0;
  const share = skyTier === 'full' ? 1 : FX.liteShare;
  const first = next;
  let wrapped = false;
  for (const part of FX.bursts[name]) {
    const kind = KINDS[part.kind];
    // Less movement asked for: no ring rushing out, and half the sparks.
    if (reduceMotion && part.kind === 'ring') continue;
    const few = reduceMotion && part.kind === 'spark' ? share * 0.5 : share;
    const many = part.n > 2 ? Math.max(2, Math.round(part.n * few)) : part.n;
    for (let i = 0; i < many; i++) {
      // Any way at all, or within a cone of the way it was hit.
      const y = 1 - 2 * roll(), a = roll() * Math.PI * 2, f = Math.sqrt(1 - y * y);
      _out.set(Math.cos(a) * f, y, Math.sin(a) * f);
      if (how.dir && part.cone !== undefined) _out.multiplyScalar(part.cone).add(how.dir).normalize();
      const speed = part.speed ? between(part.speed) * size : 0, from = (part.from || 0) * size * Math.cbrt(roll());
      const born = clock + delay + (part.late ? between(part.late) : 0), life = between(part.life);
      const grow = between(part.size) * size;
      _c.setHex(part.colour === 'colour' ? how.colour : part.colour === 'stone' ? how.stone : part.colour);
      const tint = 1 - (part.vary || 0) * roll(), v = how.vel, keep = v ? FX.keepsWay : 0;
      const o = next * STRIDE;
      data[o] = pos.x + _out.x * from; data[o + 1] = pos.y + _out.y * from; data[o + 2] = pos.z + _out.z * from; data[o + 3] = born;
      data[o + 4] = _out.x * speed + (v ? v.x * keep : 0); data[o + 5] = _out.y * speed + (v ? v.y * keep : 0); data[o + 6] = _out.z * speed + (v ? v.z * keep : 0); data[o + 7] = life;
      data[o + 8] = grow * (part.start === undefined ? 1 : part.start); data[o + 9] = grow; data[o + 10] = part.drag || 0; data[o + 11] = part.fall || 0;
      data[o + 12] = _c.r * tint; data[o + 13] = _c.g * tint; data[o + 14] = _c.b * tint; data[o + 15] = kind;
      data[o + 16] = roll(); data[o + 17] = (roll() - 0.5) * (part.spin || 0); data[o + 18] = reduceMotion ? Math.min(FX.calmHeat, part.heat || 0) : part.heat || 0;
      data[o + 19] = (part.solid === undefined ? 1 : part.solid) * (part.far ? -1 : 1) * (kind === KINDS.flash && reduceMotion ? 0.3 : 1);
      lastDies = Math.max(lastDies, born + life);
      if (++next === CAP) { next = 0; wrapped = true; }
    }
    if (lamp && part.lamp && !reduceMotion) toLight.push({ when: clock + delay, x: pos.x, y: pos.y, z: pos.z, heat: part.lamp * size });
  }
  if (wrapped) slots.clearUpdateRanges();
  slots.addUpdateRange(wrapped ? 0 : first * STRIDE, (wrapped ? CAP : next - first) * STRIDE);
  slots.needsUpdate = true;
  mesh.geometry.instanceCount = wrapped ? CAP : Math.max(mesh.geometry.instanceCount, next);
}

/** Move time on. Nothing else has to be done. */
export function stepFx(dt) {
  if (!mesh) return;
  clock += dt;
  uniforms.uTime.value = clock;
  mesh.visible = clock < lastDies;
  if (!lamp) return;
  for (let i = toLight.length - 1; i >= 0; i--) {
    const l = toLight[i];
    if (l.when > clock) continue;
    lamp.position.set(l.x, l.y, l.z);
    lampHeat = Math.max(lampHeat, l.heat);
    toLight.splice(i, 1);
  }
  lampHeat *= Math.exp(-dt * FX.lamp.fade);
  if (lampHeat < 0.01) lampHeat = 0;
  lamp.intensity = lampHeat;
}

/** Put out every fire. Between legs. */
export function clearFx() {
  if (!mesh) return;
  // Starting the clock again as well keeps it a small number, and so exact.
  clock = next = lastDies = lampHeat = 0;
  toLight.length = 0;
  dice = 1;
  mesh.geometry.instanceCount = 0;
  mesh.visible = false;
  if (lamp) lamp.intensity = 0;
}
