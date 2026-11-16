/**
 * The clouds: banks and towers standing on the decks, wisps adrift between
 * them, and the great storm heads on the horizon.
 *
 * CLOUDS ARE PLACES, AND THE SAME PLACES EVERY TIME. The atmosphere is cut
 * into cells. What stands in a cell is rolled from a hash of which cell it is,
 * so nothing has to be remembered: fly a hundred cells away and back, and the
 * cell is rolled again and comes out the same. There is no list of clouds
 * anywhere, only a rule for what a piece of sky contains, which is what lets
 * the weather be endless in every direction without ever holding more than
 * the patch around her. It is also why being PUT somewhere, at cast off or at
 * the dock, needs no special handling: wherever the eye is, the cells around
 * it are simply the cells around it.
 *
 * EVERY PUFF IS ONE INSTANCE of a single square, all drawn in one call. A
 * tower is forty soft discs. Each is lit as a ball would be, each knows which
 * way it faces out of its tower, and each has its edge torn with noise, so
 * forty of them read as one heaped mass with a sunlit side and a shaded one.
 *
 * NOTHING HERE MAY HIDE WHAT SHE HAS TO SEE. Inside `puff.clearRange` every
 * puff thins to a wash, so a rock or a drifter close enough to matter is never
 * behind a wall of cloud.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { hash3, reseed, roll } from './noise.js';
import { shared, commonGLSL, drift, deckHeight, deckBelow, deckDensity } from './field.js';

/** Floats per puff: position 3, size 1, facing 3, shade, turn, group. */
const STRIDE = 10;

/**
 * One layer of puffs: a buffer, a mesh and a count.
 * @typedef {{array:Float32Array, buffer:THREE.InstancedInterleavedBuffer,
 *            mesh:THREE.Mesh, cap:number, count:number, dropped:number}} Layer
 */

/** @type {Layer|null} the banks, towers and wisps near her */
let local = null;
/** @type {Layer|null} the storm heads on the horizon */
let giants = null;

/** Cell offsets out to the dressed range, nearest first. */
let localOffsets = null;
let giantOffsets = null;

/** Which cells were last dressed, so nothing is rolled twice. */
const localKey = { x: NaN, z: NaN, k: NaN };
const giantKey = { x: NaN, z: NaN };

/**
 * The formations close to her, for the veil: x, y, z in the field and a
 * radius, four floats each.
 */
const NEAR_MAX = 48;
const near = new Float32Array(NEAR_MAX * 4);
let nearCount = 0;

/** Every cell offset within a radius, sorted nearest first. */
function ring(reach) {
  const out = [];
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx * dx + dz * dz <= reach * reach) out.push([dx, dz]);
    }
  }
  out.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
  const flat = new Int16Array(out.length * 2);
  for (let i = 0; i < out.length; i++) { flat[i * 2] = out[i][0]; flat[i * 2 + 1] = out[i][1]; }
  return flat;
}

/** The one square every puff is an instance of. */
function quad() {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0
  ]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

/**
 * @param {number} cap most puffs this layer can hold
 * @param {Object} look fades and strengths, from SKY
 * @param {boolean} storm whether these flicker with lightning
 * @returns {Layer}
 */
function makeLayer(cap, look, storm) {
  const array = new Float32Array(cap * STRIDE);
  const buffer = new THREE.InstancedInterleavedBuffer(array, STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geo = quad();
  geo.setAttribute('aPos', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geo.setAttribute('aFace', new THREE.InterleavedBufferAttribute(buffer, 3, 4));
  geo.setAttribute('aMisc', new THREE.InterleavedBufferAttribute(buffer, 3, 7));
  geo.instanceCount = 0;

  const P = SKY.puff;
  const material = new THREE.ShaderMaterial({
    name: storm ? 'SkyStorm' : 'SkyPuff',
    defines: storm ? { STORM: 1 } : {},
    uniforms: {
      uNoise: shared.uNoise,
      uInvTwoR: shared.uInvTwoR,
      uKeepA: shared.uKeepA,
      uKeepB: shared.uKeepB,
      uDrift: shared.uDrift,
      uSunDir: shared.uSunDir,
      uHazeOut: shared.uHazeOut,
      uTime: shared.uTime,
      uFade: { value: new THREE.Vector3(look.fadeFrom, look.fadeTo, 1 / look.hazeLength) },
      uClear: { value: new THREE.Vector2(P.clearRange, P.clearAlpha) },
      uLook: { value: new THREE.Vector4(P.erode, P.bulk, P.rim, look.opacity) },
      uLit: { value: new THREE.Color(SKY.cloud.lit).multiplyScalar(SKY.cloud.litGain) },
      uShade: { value: new THREE.Color(SKY.cloud.shade) },
      uFlash: { value: new THREE.Color(SKY.giant.flashColour) },
      uFlashGain: { value: 0 }
    },
    vertexShader: /* glsl */`
      attribute vec4 aPos;
      attribute vec3 aFace;
      attribute vec3 aMisc;
      uniform vec2 uDrift;
      varying vec2 vP;
      varying vec2 vTurn;
      varying vec3 vFace;
      varying vec3 vMisc;
      varying vec3 vDir;
      varying float vDist;
      varying float vSize;
      varying float vKeep;
      ${commonGLSL()}
      void main() {
        // Stored in the weather's own frame. The wind carries the lot.
        vec3 placed = vec3(aPos.x + uDrift.x, aPos.y, aPos.z + uDrift.y);
        // Off the buoy and off the dock, whatever the wind brings.
        vKeep = keepClear(placed, aPos.w);
        vec3 centre = skyCurve(placed);
        vec3 rel = centre - cameraPosition;
        vDist = length(rel);
        vDir = rel / max(vDist, 0.001);

        // Faces the lens, and is turned in its own plane by its own amount,
        // so a thousand copies of one square do not all sit the same way up.
        float turn = aMisc.y * 6.2831853;
        vTurn = vec2(cos(turn), sin(turn));
        vec2 corner = vec2(
          position.x * vTurn.x - position.y * vTurn.y,
          position.x * vTurn.y + position.y * vTurn.x);

        vec4 mv = viewMatrix * vec4(centre, 1.0);
        mv.xy += corner * aPos.w;
        gl_Position = projectionMatrix * mv;

        vP = position.xy * 2.0;
        vFace = aFace;
        vMisc = aMisc;
        vSize = aPos.w;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uNoise;
      uniform vec3 uSunDir;
      uniform vec3 uHazeOut;
      uniform float uTime;
      uniform vec3 uFade;
      uniform vec2 uClear;
      uniform vec4 uLook;
      uniform vec3 uLit;
      uniform vec3 uShade;
      uniform vec3 uFlash;
      uniform float uFlashGain;
      varying vec2 vP;
      varying vec2 vTurn;
      varying vec3 vFace;
      varying vec3 vMisc;
      varying vec3 vDir;
      varying float vDist;
      varying float vSize;
      varying float vKeep;
      ${commonGLSL()}
      void main() {
        float r = length(vP);
        if (r > 1.0 || vKeep < 0.004) discard;

        // The edge is torn, in the puff's own frame so the tear does not
        // swim across it as she moves. Two scales: a ragged outline and a
        // finer fray along it.
        vec2 q = vP + vMisc.y * 17.0;
        float torn = (texture2D(uNoise, q * 0.11).g - 0.5) * uLook.x
                   + (texture2D(uNoise, q * 0.31).b - 0.5) * uLook.x * 0.55;
        float a = 1.0 - smoothstep(0.30, 1.0, r + torn);
        if (a < 0.004) discard;

        // Lit as a ball, pushed toward the way this puff faces out of its
        // tower. The ball gives each one its own roundness, the facing makes
        // the whole heap share a sunlit side.
        vec2 n2 = vec2(vP.x * vTurn.x - vP.y * vTurn.y, vP.x * vTurn.y + vP.y * vTurn.x);
        vec3 ball = vec3(n2, sqrt(max(1.0 - r * r, 0.0))) * mat3(viewMatrix);
        vec3 normal = normalize(vFace * uLook.y + ball);
        float lit = dot(normal, uSunDir) * 0.5 + 0.5;
        // The foot of a cloud is in the shadow of the rest of it.
        lit *= 0.62 + 0.38 * vMisc.x;
        vec3 col = mix(uShade, uLit, smoothstep(0.08, 0.72, lit));

        // Standing between her and the sun, cloud is lit THROUGH: the thin
        // edge glows and even the body of it lifts. Without this a tower seen
        // against the light is a brown column, which reads as smoke.
        float through = pow(max(dot(vDir, uSunDir), 0.0), 5.0);
        col = mix(col, uLit, clamp(through * uLook.z * (0.3 + 0.7 * (1.0 - a)), 0.0, 1.0));

        #ifdef STORM
          // Lightning, deep in the tower. Slow and soft on purpose: a glow
          // that swells and fades in the lower half, never a flash.
          float phase = fract(uTime * 0.045 + vMisc.z);
          float pulse = smoothstep(0.0, 0.03, phase) * (1.0 - smoothstep(0.03, 0.16, phase));
          col += uFlash * pulse * uFlashGain * (1.0 - vMisc.x) * (1.0 - r);
        #endif

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>

        float haze = 1.0 - exp(-vDist * uFade.z);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeTint(uHazeOut, vDir), haze);

        a *= uLook.w * (1.0 - smoothstep(uFade.x, uFade.y, vDist));
        // Thin near the ship, so nothing she must react to is hidden...
        a *= mix(uClear.y, 1.0, smoothstep(uClear.x * 0.55, uClear.x * 1.3, vDist));
        // ...and gone before a single puff can fill the lens.
        a *= smoothstep(vSize * 0.22, vSize * 0.75, vDist);

        gl_FragColor.a = a * vKeep;
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  return { array, buffer, mesh, cap, count: 0, dropped: 0 };
}

/**
 * Add one puff to a layer.
 * @returns {boolean} false if the layer is full
 */
function put(layer, x, y, z, size, fx, fy, fz, shade, group) {
  if (layer.count >= layer.cap) { layer.dropped++; return false; }
  const a = layer.array;
  const i = layer.count * STRIDE;
  const inv = 1 / Math.max(1e-4, Math.sqrt(fx * fx + fy * fy + fz * fz));
  a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = size;
  a[i + 4] = fx * inv; a[i + 5] = fy * inv; a[i + 6] = fz * inv;
  a[i + 7] = shade; a[i + 8] = roll(); a[i + 9] = group;
  layer.count++;
  return true;
}

/** A low heap of cloud lying on a deck. */
function bank(layer, x, y, z, scale) {
  const F = SKY.formation;
  const n = Math.round((F.bankPuffs[0] + roll() * (F.bankPuffs[1] - F.bankPuffs[0])) * scale);
  const rx = F.bankRadius[0] + roll() * (F.bankRadius[1] - F.bankRadius[0]);
  const rz = F.bankRadius[0] + roll() * (F.bankRadius[1] - F.bankRadius[0]);
  const ry = F.bankHeight[0] + roll() * (F.bankHeight[1] - F.bankHeight[0]);
  for (let i = 0; i < n; i++) {
    // A direction and a cube rooted distance, which fills a ball evenly.
    const u = roll() * 2 - 1, t = roll() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const d = Math.cbrt(roll());
    const ox = s * Math.cos(t) * d, oy = u * d, oz = s * Math.sin(t) * d;
    const size = (F.puffSize[0] + roll() * (F.puffSize[1] - F.puffSize[0])) * (1.15 - 0.45 * d);
    put(layer, x + ox * rx, y + oy * ry, z + oz * rz, size,
      ox, oy * 1.4 + 0.25, oz, oy * 0.5 + 0.5, 0);
  }
  return Math.max(rx, rz);
}

/** A column of cloud standing up off a deck toward the next one. */
function tower(layer, x, y, z, scale) {
  const F = SKY.formation;
  const foot = bank(layer, x, y, z, scale * 0.6);
  const n = Math.round((F.towerPuffs[0] + roll() * (F.towerPuffs[1] - F.towerPuffs[0])) * scale);
  const h = F.towerHeight[0] + roll() * (F.towerHeight[1] - F.towerHeight[0]);
  const r0 = F.towerRadius[0] + roll() * (F.towerRadius[1] - F.towerRadius[0]);
  // Leans a little, downwind, because nothing in a wind grows straight.
  const lean = (roll() - 0.3) * 0.35;
  for (let i = 0; i < n; i++) {
    const t = Math.pow(roll(), 0.85);
    const a = roll() * Math.PI * 2;
    // Narrows as it rises, then swells again into a head.
    const rad = r0 * (1 - 0.6 * t + (t > 0.78 ? (t - 0.78) * 2.2 : 0)) * Math.sqrt(roll());
    const size = (F.puffSize[0] + roll() * (F.puffSize[1] - F.puffSize[0])) * (1.05 - 0.3 * t);
    put(layer,
      x + Math.cos(a) * rad + lean * t * h * SKY.windHeading.x,
      y + t * h,
      z + Math.sin(a) * rad + lean * t * h * SKY.windHeading.z,
      size, Math.cos(a), 0.25 + t * 1.1, Math.sin(a), t, 0);
  }
  return Math.max(foot, h * 0.5);
}

/** A few small scraps adrift between two decks, close enough to pass. */
function stray(layer, x, y, z) {
  const F = SKY.formation;
  const n = 3 + Math.floor(roll() * 4);
  for (let i = 0; i < n; i++) {
    const size = F.straySize[0] + roll() * (F.straySize[1] - F.straySize[0]);
    const ox = (roll() - 0.5) * 2, oy = (roll() - 0.5) * 2, oz = (roll() - 0.5) * 2;
    put(layer, x + ox * 26, y + oy * 9, z + oz * 26, size, ox, oy + 0.4, oz, 0.75, 0);
  }
  return 30;
}

/**
 * Roll what stands in one cell on one deck.
 * @param {number} cx @param {number} cz cell
 * @param {number} k deck
 * @param {boolean} close whether to note it for the veil
 * @param {number} scale puff count multiplier for the tier
 */
function fillCell(cx, cz, k, close, scale) {
  const C = SKY.cell;
  const F = SKY.formation;
  reseed(hash3(cx, cz, k, SKY.seed));
  const x = (cx + 0.15 + roll() * 0.7) * C;
  const z = (cz + 0.15 + roll() * 0.7) * C;
  const pick = roll();

  // Planted where the deck itself is thick, so a tower stands on cloud and a
  // hole in the deck is a hole all the way up.
  const over = deckDensity(x, z, k) - SKY.deck.cover;
  let y, radius;
  if (over > F.towerAbove && pick < F.towerChance) {
    y = deckHeight(k);
    radius = tower(local, x, y, z, scale);
  } else if (over > F.bankAbove) {
    y = deckHeight(k);
    radius = bank(local, x, y, z, scale);
  } else if (pick < F.strayChance) {
    y = deckHeight(k) + SKY.cloudLayerGap * (0.2 + roll() * 0.6);
    radius = stray(local, x, y, z);
  } else {
    return;
  }

  if (close && nearCount < NEAR_MAX) {
    const i = nearCount * 4;
    near[i] = x; near[i + 1] = y; near[i + 2] = z; near[i + 3] = radius;
    nearCount++;
  }
}

/** One storm head: a tower two kilometres tall with a spreading top. */
function fillGiant(gx, gz) {
  const G = SKY.giant;
  reseed(hash3(gx, gz, 7777, SKY.seed));
  if (roll() > G.chance) return;
  const x = (gx + 0.2 + roll() * 0.6) * G.cell;
  const z = (gz + 0.2 + roll() * 0.6) * G.cell;
  const h = G.height[0] + roll() * (G.height[1] - G.height[0]);
  const r0 = G.radius[0] + roll() * (G.radius[1] - G.radius[0]);
  const group = roll();
  const n = Math.round((G.puffs[0] + roll() * (G.puffs[1] - G.puffs[0])) * giants.scale);
  for (let i = 0; i < n; i++) {
    const t = roll();
    const a = roll() * Math.PI * 2;
    // A waist, and then the anvil: the top fifth spreads to twice the foot.
    const spread = t > 0.8 ? 1 + (t - 0.8) * 6 : 1 - 0.45 * Math.sin(t * Math.PI / 0.8);
    const rad = r0 * spread * Math.sqrt(roll());
    const size = (G.puffSize[0] + roll() * (G.puffSize[1] - G.puffSize[0])) * (t > 0.8 ? 1.2 : 1);
    put(giants, x + Math.cos(a) * rad, G.base + t * h, z + Math.sin(a) * rad, size,
      Math.cos(a), t > 0.8 ? 0.9 : 0.15 + t * 0.5, Math.sin(a), t, group);
  }
}

/**
 * Turn a layer end for end.
 *
 * It is FILLED nearest first, so that if the budget runs out it is the far
 * cloud that goes missing and not the cloud beside her. It is DRAWN farthest
 * first, because soft cloud laid over soft cloud only looks right painted
 * back to front. So it is filled one way and then reversed in place.
 */
function reverse(layer) {
  const a = layer.array;
  for (let i = 0, j = layer.count - 1; i < j; i++, j--) {
    const p = i * STRIDE, q = j * STRIDE;
    for (let s = 0; s < STRIDE; s++) {
      const t = a[p + s]; a[p + s] = a[q + s]; a[q + s] = t;
    }
  }
}

function commit(layer) {
  reverse(layer);
  layer.buffer.needsUpdate = true;
  layer.mesh.geometry.instanceCount = layer.count;
}

/**
 * Build both layers.
 * @param {string} tier 'full' or 'lite'
 * @returns {THREE.Mesh[]} the storm heads, then the near cloud
 */
export function buildFormations(tier) {
  const T = SKY.tiers[tier] || SKY.tiers.full;
  local = makeLayer(T.puffs, {
    fadeFrom: T.range * 0.6, fadeTo: T.range * 0.97,
    hazeLength: SKY.puff.hazeLength, opacity: SKY.puff.opacity
  }, false);
  local.scale = T.puffScale;
  local.mesh.renderOrder = -4;
  localOffsets = ring(Math.ceil(T.range / SKY.cell));

  const G = SKY.giant;
  giants = makeLayer(T.giantPuffs, {
    fadeFrom: G.fadeFrom, fadeTo: G.fadeTo, hazeLength: G.hazeLength, opacity: G.opacity
  }, true);
  giants.scale = T.giantScale;
  giants.mesh.renderOrder = -8;
  giantOffsets = ring(G.reach);

  return [giants.mesh, local.mesh];
}

/**
 * Dress the sky around the eye. Does nothing at all unless she has crossed
 * into a new cell or through a deck, which at full ahead is once every several
 * seconds.
 *
 * @param {THREE.Vector3} eye
 * @param {boolean} reduceMotion no lightning for a player who asked for less
 */
export function updateFormations(eye, reduceMotion) {
  if (!local) return;
  giants.mesh.material.uniforms.uFlashGain.value = reduceMotion ? 0 : SKY.giant.flashGain;

  // Where she is in the weather's own frame, which is the world less the wind.
  const fx = eye.x - drift.x, fz = eye.z - drift.y;

  const cx = Math.floor(fx / SKY.cell), cz = Math.floor(fz / SKY.cell);
  const k = deckBelow(eye.y);
  if (cx !== localKey.x || cz !== localKey.z || k !== localKey.k) {
    localKey.x = cx; localKey.z = cz; localKey.k = k;
    local.count = 0; local.dropped = 0; nearCount = 0;
    for (let i = 0; i < localOffsets.length; i += 2) {
      const dx = localOffsets[i], dz = localOffsets[i + 1];
      const close = Math.abs(dx) <= 1 && Math.abs(dz) <= 1;
      // The deck under her and the one over her. The rest of the stack is
      // behind one or other of those and would only be painted over.
      fillCell(cx + dx, cz + dz, k, close, local.scale);
      fillCell(cx + dx, cz + dz, k + 1, close, local.scale);
    }
    commit(local);
  }

  const gx = Math.floor(fx / SKY.giant.cell), gz = Math.floor(fz / SKY.giant.cell);
  if (gx !== giantKey.x || gz !== giantKey.z) {
    giantKey.x = gx; giantKey.z = gz;
    giants.count = 0; giants.dropped = 0;
    for (let i = 0; i < giantOffsets.length; i += 2) {
      fillGiant(gx + giantOffsets[i], gz + giantOffsets[i + 1]);
    }
    commit(giants);
  }
}

/**
 * How deep inside a formation the eye is.
 * @param {THREE.Vector3} eye
 * @returns {number} 0 in clear air, toward 1 in the heart of a cloud
 */
export function formationVeil(eye) {
  const fx = eye.x - drift.x, fz = eye.z - drift.y;
  let deepest = 0;
  for (let i = 0; i < nearCount; i++) {
    const j = i * 4;
    const dx = near[j] - fx, dy = (near[j + 1] - eye.y) * 1.6, dz = near[j + 2] - fz;
    const depth = 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(1, near[j + 3]);
    if (depth > deepest) deepest = depth;
  }
  return deepest;
}

/** The layers, for the checks. */
export function formationDebug() {
  return { local, giants, stride: STRIDE, localKey, giantKey, nearCount };
}
