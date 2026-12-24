/**
 * Rivers of fast air: long streaks of vapour torn along a course through the
 * sky, which she can find from a good way off, steer into and ride.
 *
 * Whoever owns the rivers hands over their courses once, as points on the
 * planet (`setRivers`), and this draws them. It knows nothing about what they
 * do to her.
 *
 * Each is a loose rope of a few strands, every strand a ribbon one streak
 * wide that turns to face the eye, and the streaks are a pattern sliding down
 * it. All the strands of all the rivers are one mesh and one draw, moved by
 * nothing but the clock.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { shared } from './field.js';
import { mulberry32 } from './noise.js';

/** Floats per corner: position 3, which way the river runs 3, then side,
 * how far along, how solid, and which strand. */
const STRIDE = 10;

/** @type {THREE.Mesh|null} */
let mesh = null;
let array = null, buffer = null;
let strands = 0, dropped = 0;

const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));

/**
 * @param {string} tier 'full' or 'lite'
 * @returns {THREE.Mesh}
 */
export function buildRivers(tier) {
  const R = SKY.rivers;
  const T = SKY.tiers[tier] || SKY.tiers.full;
  strands = T.riverStrands;

  // Room for the lot, made once. Sixteen bits of index is plenty.
  const steps = Math.min(R.maxSteps, 32000);
  array = new Float32Array(steps * 2 * STRIDE);
  buffer = new THREE.InterleavedBuffer(array, STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geo.setAttribute('aRun', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  geo.setAttribute('aStreak', new THREE.InterleavedBufferAttribute(buffer, 4, 6));
  const index = new Uint16Array(steps * 6);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);

  const material = new THREE.ShaderMaterial({
    name: 'SkyRivers',
    uniforms: {
      uNoise: shared.uNoise,
      uShift: shared.uStill,
      /** how far the pattern has slid, in turns of the noise table */
      uSlide: { value: 0 },
      uFade: { value: new THREE.Vector4(R.near, R.near * 3, R.seenFrom, R.seenTo) },
      uColour: { value: new THREE.Color(R.colour) },
      /** they go dark with everything else when the weather does */
      uTint: shared.uTint,
      uOpacity: { value: R.opacity },
      /** 0 to 1, how much she is in fast air herself */
      uRiding: { value: 0 }
    },
    vertexShader: /* glsl */`
      attribute vec3 aRun;
      attribute vec4 aStreak;
      uniform vec3 uShift;
      varying float vSide;
      varying vec2 vAt;
      varying float vSolid;
      varying float vDist;
      varying vec3 vLook;
      void main() {
        vec3 rel = position + uShift - cameraPosition;
        vDist = length(rel);
        vec3 side = cross(aRun, rel);
        side /= max(length(side), 0.001);
        // Never thinner than a pixel or so, or a river far off is a dotted
        // line that crawls.
        float wide = max(${glsl(R.width)} * (0.6 + 0.8 * fract(aStreak.w * 7.0)), vDist * 0.0032);
        vec4 mv = viewMatrix * vec4(position + uShift + side * aStreak.x * wide, 1.0);
        gl_Position = projectionMatrix * mv;
        vLook = mv.xyz;
        vSide = aStreak.x;
        vAt = vec2(aStreak.y, aStreak.w);
        vSolid = aStreak.z;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uNoise;
      uniform float uSlide;
      uniform vec4 uFade;
      uniform vec3 uColour;
      uniform vec3 uTint;
      uniform float uOpacity;
      varying float vSide;
      varying vec2 vAt;
      varying float vSolid;
      varying float vDist;
      varying vec3 vLook;
      uniform float uRiding;
      void main() {
        float streak = texture2D(uNoise, vec2(vAt.x - uSlide, vAt.y)).g;
        // Bright at the head of each streak, thinning out behind it.
        float a = smoothstep(0.36, 0.72, streak) * (1.0 - vSide * vSide);
        // Near by, a strand is not one soft bar but a sheaf of fine threads,
        // short enough to be seen going past.
        float thread = texture2D(uNoise, vec2((vAt.x - uSlide) * 3.0, vAt.y * 5.0 + vSide * 0.17)).g;
        float off = smoothstep(90.0, 380.0, vDist);
        // More of it, too, once she is riding: what is all round her has to
        // carry the whole feeling of being swept along.
        float all = smoothstep(0.24, 0.52, streak) * (1.0 - vSide * vSide);
        a = mix(mix(a, all, uRiding) * smoothstep(0.38, 0.60, thread) * (1.4 + 0.4 * uRiding), a, off);
        a = min(a * vSolid * uOpacity, 0.85);
        a *= smoothstep(uFade.x, uFade.y, vDist) * (1.0 - smoothstep(uFade.z, uFade.w, vDist));
        // Looking down the river from inside it, every strand runs together
        // dead ahead, which is where she is aiming. They thin out there and
        // stream by round the edge of the glass.
        float aside = length(vLook.xy) / max(-vLook.z, 0.001);
        a *= mix(1.0, smoothstep(0.03, 0.32, aside), uRiding * 0.85);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColour * (0.35 + 0.65 * uTint), a);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false
  });

  mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  // Over the clouds and under the motes: it is no good if it cannot be seen.
  mesh.renderOrder = -3.5;
  mesh.visible = false;
  return mesh;
}

const at = new THREE.Vector3(), next = new THREE.Vector3();
const run = new THREE.Vector3(), across = new THREE.Vector3(), over = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Lay the rivers. Call it when they change, not every frame.
 *
 * @param {THREE.Vector3[][]|null} list each one a course of two points or
 *   more, in PLANET figures, in the order the air runs. Nothing to clear them.
 */
export function setRivers(list) {
  if (!mesh) return;
  const R = SKY.rivers;
  const index = mesh.geometry.index.array;
  const rng = mulberry32(SKY.seed ^ 0x1B873593);
  const cap = index.length / 6;
  let step = 0, used = 0;
  dropped = 0;
  for (const points of list || []) {
    if (!points || points.length < 2) continue;
    // A smooth way through the points, walked in even paces.
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const long = curve.getLength();
    const paces = Math.max(2, Math.ceil(long / R.pace));
    for (let s = 0; s < strands; s++) {
      if (step + paces + 1 > cap) { dropped++; continue; }
      const seed = rng(), turn = rng() * Math.PI * 2, twist = (rng() - 0.5) * 0.006;
      const reach = R.radius * Math.sqrt((s + 0.5) / strands);
      for (let i = 0; i <= paces; i++) {
        const u = i / paces, d = u * long;
        curve.getPointAt(u, at);
        curve.getTangentAt(u, run);
        across.crossVectors(run, UP);
        if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
        across.normalize();
        over.crossVectors(across, run);
        // Wound loosely round the middle, and drawn together at either end.
        const ends = Math.min(1, d / R.taper, (long - d) / R.taper);
        const a = turn + d * twist, out = reach * (0.35 + 0.65 * ends);
        next.copy(at).addScaledVector(across, Math.cos(a) * out)
          .addScaledVector(over, Math.sin(a) * out * 0.7);
        for (let e = -1; e <= 1; e += 2) {
          const j = (step * 2 + (e + 1) / 2) * STRIDE;
          array[j] = next.x; array[j + 1] = next.y; array[j + 2] = next.z;
          array[j + 3] = run.x; array[j + 4] = run.y; array[j + 5] = run.z;
          array[j + 6] = e; array[j + 7] = d / R.pattern + seed;
          array[j + 8] = ends; array[j + 9] = seed;
        }
        if (i < paces) {
          const v = step * 2;
          index[used++] = v; index[used++] = v + 1; index[used++] = v + 2;
          index[used++] = v + 2; index[used++] = v + 1; index[used++] = v + 3;
        }
        step++;
      }
    }
  }
  buffer.needsUpdate = true;
  mesh.geometry.index.needsUpdate = true;
  mesh.geometry.setDrawRange(0, used);
  mesh.visible = used > 0;
}

/**
 * @param {number} dt seconds
 * @param {number} riding 0 to 1, how much she is in fast air
 * @param {boolean} reduceMotion they are still there to be found, and stand still
 */
export function updateRivers(dt, riding, reduceMotion) {
  if (!mesh || !mesh.visible) return;
  mesh.material.uniforms.uRiding.value = riding;
  if (reduceMotion) return;
  const u = mesh.material.uniforms.uSlide;
  // Folded at one turn of the table, where the pattern meets itself.
  u.value = (u.value + dt * SKY.rivers.speed / SKY.rivers.pattern) % 1;
}

/** For the checks. */
export function riverDebug() {
  return { mesh, array, stride: STRIDE, strands, dropped };
}
