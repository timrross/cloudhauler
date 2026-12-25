/**
 * What comes out of her engines: a ragged flame, the smoke it turns to, and
 * steam.
 *
 * SHE BURNS WHATEVER THERE IS. The flames were two smooth cones of light, one
 * inside the other, as clean as a gas ring. Now each is torn along its edge,
 * goes from yellow at the throat through orange to a dull red, and is gone in
 * half the length, because the rest of it is smoke: brown and still hot in its
 * creases where it leaves the fire, then paler as the steam in it takes over.
 * And each pod lets a little steam by at its valves, moving or not.
 *
 * NOTHING IS WORKED OUT HERE FOR EACH PUFF. Where one is follows from the time
 * and its own number, so the graphics card does that, and it is one thing to
 * draw for both engines. It hangs from the ship and not in the world: she
 * leaves a second of it behind her, and in the world the camera would be
 * flown through every puff. It is bent as she turns, by `swing`, which is what
 * the eye would have caught of that.
 */

import * as THREE from 'three';
import { SHIP, SKY } from '../data.js';
import { billow } from './fx.js';

const X = SHIP.exhaust;
const f = v => v.toFixed(4);

const uniforms = {
  uTime: { value: 0 }, uWay: { value: 0 }, uSwing: { value: new THREE.Vector2() },
  uBillow: { value: null }, uSun: { value: new THREE.Vector3() }
};

/** The colour of something that hot: soot, red, orange, yellow. */
const HOT = /* glsl */`
vec3 hot(float h) {
  vec3 c = vec3(2.9, 1.15, 0.26) * smoothstep(vec3(0.05, 0.16, 0.65), vec3(0.6, 1.2, 1.6), vec3(h)) * (0.3 + 1.2 * h);
  c.g = max(c.g, c.r * 0.13);
  return c;
}`;

/* ---------- the smoke ---------- */

const SMOKE_V = /* glsl */`
attribute vec3 aFrom;   // the mouth it comes out of
attribute vec4 aPuff;   // where in the round it starts, two dice, and 0 smoke, 1 steam from a valve
uniform float uTime, uWay;
uniform vec2 uSwing;
varying vec2 vAt, vTurn;
varying vec4 vMore;     // its age 0 to 1, how much is steam, its dice, how solid
varying float vFar;
void main() {
  bool valve = aPuff.w > 0.5;
  float rate = valve ? ${f(X.valveRate)} : mix(${f(X.rateIdle)}, ${f(X.rateFull)}, 0.5);
  float turn = aPuff.x + uTime * rate, age = fract(turn);
  // Fresh dice each time it comes round, or the same puff is seen again and again.
  float d1 = fract(aPuff.y + floor(turn) * 0.618), d2 = fract(aPuff.z + floor(turn) * 0.414);
  float a = d1 * 6.283, wide = age * (valve ? 0.14 : mix(0.20, 0.34, uWay));
  vec3 at = aFrom + vec3(cos(a), sin(a), 0.0) * wide * (0.4 + d2);
  float gone = 1.0 - pow(1.0 - age, valve ? 1.6 : 1.35);
  // Stopped, it hangs about and climbs. With way on, it is left behind.
  at.z += gone * mix(${f(X.reachIdle)}, ${f(X.reachFull)}, uWay) * (valve ? 0.42 : 0.97 + 0.06 * d2);
  at.y += (valve ? 0.55 : 0.75) * gone * gone * (1.25 - 0.95 * uWay);
  at.xy += uSwing * gone * gone;
  float size = (valve ? mix(0.05, 0.26, sqrt(age)) : mix(${f(X.sizeFrom)}, mix(${f(X.sizeIdle)}, ${f(X.sizeFull)}, uWay), pow(age, 0.7))) * (0.75 + 0.5 * d1);
  float spin = d2 * 6.283 + (d1 - 0.5) * 2.4 * age;
  vTurn = vec2(cos(spin), sin(spin));
  vAt = position.xy;
  vMore = vec4(age, valve ? 1.0 : smoothstep(0.12, 0.62, age + (d1 - 0.5) * 0.5), d2, valve ? 0.34 * (1.0 - 0.4 * uWay) : mix(${f(X.solidIdle)}, ${f(X.solidFull)}, uWay));
  vec4 mv = modelViewMatrix * vec4(at, 1.0);
  mv.xy += vec2(position.x * vTurn.x - position.y * vTurn.y, position.x * vTurn.y + position.y * vTurn.x) * size;
  vFar = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const SMOKE_F = /* glsl */`
uniform sampler2D uBillow;
uniform vec3 uSun;
uniform float uWay;
varying vec2 vAt, vTurn;
varying vec4 vMore;
varying float vFar;
${HOT}
void main() {
  float age = vMore.x, steam = vMore.y;
  vec2 cell = vec2(floor(fract(vMore.z * 7.0) * 2.0), floor(fract(vMore.z * 13.0) * 2.0));
  vec4 b = texture2D(uBillow, (clamp(vAt * 0.5 + 0.5, 0.01, 0.99) + cell) * 0.5);
  float worn = max(0.0, age * 1.05 - 0.1);
  float body = smoothstep(worn * 0.8, worn * 0.8 + 0.85, b.b * (0.66 + 0.5 * b.a));
  float solid = body * vMore.w * smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.3, 1.0, age));
  vec2 n2 = b.rg * 2.0 - 1.0;
  vec3 n = vec3(n2.x * vTurn.x - n2.y * vTurn.y, n2.x * vTurn.y + n2.y * vTurn.x, sqrt(max(0.05, 1.0 - dot(n2, n2))));
  float sun = clamp(dot(n, uSun) * 0.6 + 0.4, 0.0, 1.0);
  vec3 c = mix(vec3(${new THREE.Color(X.soot).toArray().map(f)}), vec3(${new THREE.Color(X.steam).toArray().map(f)}), steam);
  c *= (vec3(0.95, 0.74, 0.55) + vec3(2.3, 1.8, 1.25) * sun * sun) * (0.6 + 0.5 * b.b);
  // Still alight in its creases as it leaves the fire.
  float heat = (1.0 - steam) * (0.35 + 0.65 * uWay) * exp(-age * ${f(X.cools)}) * (0.45 + 1.0 * (1.0 - b.a)) * (0.5 + 0.7 * b.b) * 1.5;
  c = mix(c, c * 0.3, smoothstep(0.05, 0.4, heat)) + hot(heat);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  solid *= smoothstep(0.6, 2.5, vFar);
  gl_FragColor = vec4(gl_FragColor.rgb * solid, solid);
}`;

/* ---------- the fire ---------- */

const FIRE_V = /* glsl */`
uniform float uTime;
varying vec2 vUv;
varying float vRim;
void main() {
  vUv = uv;
  vec3 at = position;
  // It is thrown about more the further out it gets.
  float w = position.y * position.y;
  at.x += w * (sin(uTime * 23.0 + position.y * 7.0) * 0.16 + sin(uTime * 41.0) * 0.10);
  at.z += w * (cos(uTime * 27.0 + position.y * 6.0) * 0.16);
  vec4 mv = modelViewMatrix * vec4(at, 1.0);
  vRim = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;

const FIRE_F = /* glsl */`
uniform sampler2D uBillow;
uniform float uTime, uWay, uPhase, uHeat, uSee;
varying vec2 vUv;
varying float vRim;
${HOT}
void main() {
  float along = vUv.y;
  // Two lots of the same rags going aft at two speeds, so it never repeats to the eye.
  float r1 = texture2D(uBillow, fract(vec2(vUv.x + uPhase, along * 0.42 - uTime * 1.55)) * 0.46 + 0.02).a;
  float r2 = texture2D(uBillow, fract(vec2(vUv.x * 2.0 + uPhase * 1.7, along * 0.8 - uTime * 2.6)) * 0.46 + 0.52).a;
  float rag = r1 * 0.6 + r2 * 0.4;
  float left = 1.0 - along;
  // Torn away from the tail end forward, and thin where the edge of it is seen.
  float body = smoothstep(along * 0.95 - 0.12, along * 0.95 + 0.30, rag + 0.10) * smoothstep(0.0, 0.55, vRim) * smoothstep(0.0, 0.22, left);
  float h = uHeat * (0.45 + 0.55 * uWay) * (0.25 + 0.95 * left) * (0.55 + 0.75 * rag);
  gl_FragColor = vec4(hot(h), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * body * uSee, body * uSee * 0.35);
}`;

/** Light and soot in the one draw: add this, and keep so much of what is behind. */
const LAID = {
  transparent: true, depthWrite: false, toneMapped: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor
};

/** @type {Array<{mesh:THREE.Mesh, wide:number, long:number}>} */
const fires = [];

/**
 * Make it, for engines whose mouths are at these places.
 * @param {(mesh:THREE.Mesh) => void} add hangs a thing on the ship
 * @param {THREE.Vector3[]} mouths
 */
export function buildExhaust(add, mouths) {
  uniforms.uBillow.value = billow();

  const TH = SHIP.thruster;
  // A pipe that swells and closes, y from its mouth to its tail.
  const swell = [];
  for (let i = 0; i <= 9; i++) { const t = i / 9; swell.push(new THREE.Vector2((0.86 + 0.28 * Math.sin(Math.min(1, t * 1.7) * Math.PI) * (1 - t)) * Math.pow(1 - t, 0.55) + 0.02, t)); }
  const flameGeo = new THREE.LatheGeometry(swell, 18);
  mouths.forEach((at, side) => {
    for (const [wide, long, heat, see] of [[1, 1, 0.62, 0.8], [0.6, 0.55, 1.15, 0.9]]) {
      const mat = new THREE.ShaderMaterial({
        ...LAID, side: THREE.DoubleSide, vertexShader: FIRE_V, fragmentShader: FIRE_F,
        uniforms: { uTime: uniforms.uTime, uWay: uniforms.uWay, uBillow: uniforms.uBillow, uPhase: { value: side * 0.37 + wide }, uHeat: { value: heat }, uSee: { value: see } }
      });
      const mesh = new THREE.Mesh(flameGeo, mat);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.copy(at).z -= 0.12;
      mesh.renderOrder = 4;
      add(mesh);
      fires.push({ mesh, wide: wide * TH.nozzleRadius * 0.92, long });
    }
  });

  // Dice with no pattern in them. Anything regular falls into step with the
  // order they are let out in, and the smoke comes out in balls.
  const dice = (i, side) => { const v = Math.sin(i * 127.1 + side * 311.7 + 1.3) * 43758.5; return v - Math.floor(v); };
  const from = [], puff = [];
  mouths.forEach((at, side) => {
    for (let i = 0; i < X.puffs; i++) {
      from.push(at.x, at.y, at.z + 0.1);
      puff.push((i + side * 0.5) / X.puffs, dice(i, side), dice(i + 71, side), 0);
    }
    for (let i = 0; i < X.valvePuffs; i++) {
      from.push(at.x + X.valve[0], at.y + X.valve[1], at.z + X.valve[2]);
      puff.push((i + side * 0.37) / X.valvePuffs, dice(i + 13, side), dice(i + 29, side), 1);
    }
  });
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('aFrom', new THREE.InstancedBufferAttribute(new Float32Array(from), 3));
  geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(puff), 4));
  geo.instanceCount = from.length / 3;
  const smoke = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...LAID, uniforms, vertexShader: SMOKE_V, fragmentShader: SMOKE_F }));
  const toSun = new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  smoke.onBeforeRender = (renderer, scene, camera) => { uniforms.uSun.value.copy(toSun).transformDirection(camera.matrixWorldInverse); };
  smoke.frustumCulled = false;
  // Under the fire, which shines through the start of it.
  smoke.renderOrder = 3.9;
  add(smoke);
  // Banked, until she is told otherwise: a flame nobody has set is a yard across.
  stokeExhaust(0, 0, 0, 0, 0);
}

/**
 * How hard they are burning.
 * @param {number} way 0 stopped to 1 full ahead
 * @param {number} t seconds, or always the same for a player who asked for less movement
 * @param {number} dt seconds since the last
 * @param {number} yaw where the helm is, positive to port, and `pitch` positive for nose up
 */
export function stokeExhaust(way, t, dt, yaw, pitch) {
  const TH = SHIP.thruster, ease = 1 - Math.exp(-3 * dt);
  uniforms.uTime.value = t;
  uniforms.uWay.value = way;
  const s = uniforms.uSwing.value;
  // Her tail goes the other way from her nose, and the smoke is left where the tail was.
  s.x += (yaw * X.swing * way - s.x) * ease;
  s.y += (-pitch * X.swing * way - s.y) * ease;
  for (let i = 0; i < fires.length; i++) {
    const { mesh, wide, long } = fires[i];
    const tremble = 1 + TH.flicker * (Math.sin(t * TH.flickerRate + i * 1.7) * 0.6 + Math.sin(t * TH.flickerRate * 2.7 + i * 5) * 0.4);
    mesh.scale.set(wide, (TH.flameIdle + (TH.flameFull - TH.flameIdle) * way) * long * tremble, wide);
  }
}
