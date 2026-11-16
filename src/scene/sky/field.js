/**
 * The shape of the weather: where the decks are, where on them there is cloud,
 * and how far the wind has carried the lot.
 *
 * Everything that draws the sky reads this, and so does everything that needs
 * to ask it a question, so that a deck drawn by a shader, the towers standing
 * on it and the check that asks "is she inside cloud" are all describing the
 * same sky.
 *
 * FIELD COORDINATES. The whole pattern drifts on the wind as one piece. A
 * point in the world is turned into a point in the pattern by taking the drift
 * off it, and everything about the weather is worked out there. In its own
 * frame the weather never moves at all, which is what lets it be hashed.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { sampleNoise } from './noise.js';

/** How far the wind has carried the weather since the sky was built, units. */
export const drift = new THREE.Vector2(0, 0);

const windDir = new THREE.Vector2(SKY.windHeading.x, SKY.windHeading.z).normalize();

/** @param {number} dt seconds */
export function advanceWind(dt) {
  drift.x += windDir.x * SKY.windSpeed * dt;
  drift.y += windDir.y * SKY.windSpeed * dt;
}

/**
 * Uniforms every sky material shares. One object each, handed to every
 * material by reference, so updating a value here updates the whole sky.
 */
export const shared = {
  /** the baked noise table */
  uNoise: { value: null },
  /** 1 / (2 * planet radius), for the curve of the world */
  uInvTwoR: { value: 1 / (2 * SKY.planetRadius) },
  /** wind drift, world units */
  uDrift: { value: drift },
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** the fog colour as it reaches the screen, for hazing things into it */
  uHazeOut: { value: new THREE.Color() },
  /** 0 to 1, how deep in cloud the eye is */
  uVeil: { value: 0 },
  /** places cloud is kept off: world x, y, z and a radius. See `keepClear`. */
  uKeepA: { value: new THREE.Vector4(0, 0, 0, 0) },
  uKeepB: { value: new THREE.Vector4(0, 0, 0, 0) }
};

/**
 * How much cloud is allowed at a spot in the WORLD, 0 none to 1 all of it.
 *
 * The weather drifts on the wind, so sooner or later a tower will drift over
 * the home buoy, or over the dock at the end of a leg. Neither will do. The
 * buoy is where every menu is staged, and the dock's whole arrival is built
 * on it coming out of the murk at a known range with its light ahead of it.
 * So those two places are kept in clear air, with cloud thinning away to
 * nothing as it nears them and returning as it passes.
 *
 * MUST MIRROR `keepClear` IN THE PUFF SHADER (sky/formations.js).
 *
 * @param {number} x @param {number} y @param {number} z world position
 * @param {number} [size] how big the thing asking is, so a large puff clears
 *   by its edge and not its middle
 * @returns {number}
 */
export function keepClear(x, y, z, size) {
  let keep = 1;
  for (let i = 0; i < 2; i++) {
    const k = (i === 0 ? shared.uKeepA : shared.uKeepB).value;
    if (k.w <= 0) continue;
    const d = Math.sqrt((x - k.x) * (x - k.x) + (y - k.y) * (y - k.y) + (z - k.z) * (z - k.z))
      - (size || 0) * 0.5;
    const t = Math.max(0, Math.min(1, (d - k.w * 0.6) / (k.w * 0.4)));
    keep = Math.min(keep, t * t * (3 - 2 * t));
  }
  return keep;
}

/**
 * The height of a deck.
 *
 * Decks are flat, at true heights, stacked for ever. `deckOffset` slides the
 * whole stack so the buoy and the dock, both at height nought, sit in clear
 * air half way between two of them rather than inside one.
 *
 * @param {number} k deck number, any integer
 * @returns {number} world y
 */
export function deckHeight(k) {
  return SKY.deckOffset + k * SKY.cloudLayerGap;
}

/**
 * The deck at or below a height.
 * @param {number} y world y
 * @returns {number} deck number
 */
export function deckBelow(y) {
  return Math.floor((y - SKY.deckOffset) / SKY.cloudLayerGap);
}

/**
 * How much cloud a deck has over a spot, before the threshold.
 *
 * MUST MIRROR `deckDensity` IN THE DECK SHADER (sky/decks.js). Same taps,
 * same weights, same offsets. This is the function the towers are planted
 * with and the veil is worked out from, so if the two drift apart the towers
 * stand in clear air and she whites out in a hole.
 *
 * @param {number} fx @param {number} fz field coordinates
 * @param {number} k deck number, so no two decks carry the same pattern
 * @returns {number} roughly 0 to 1
 */
export function deckDensity(fx, fz, k) {
  const D = SKY.deck;
  // Folded down exactly as the shader's copy is (sky/decks.js), so a deck a
  // thousand layers up still has a small number to offset its pattern by.
  const salt = ((k % 64) + 64) % 64;
  const u = fx * D.scale + salt * 0.37;
  const v = fz * D.scale + salt * 0.61;
  const broad = sampleNoise(u, v, 0);
  // The same table again, turned and at another size. One reading of a
  // tiling table repeats, and from a height the repeat is plain to see; two
  // that never line up do not.
  const u2 = (u * 0.8 - v * 0.6) * D.second, v2 = (u * 0.6 + v * 0.8) * D.second;
  const wide = sampleNoise(u2 + 0.13, v2 + 0.71, 0);
  // The lumps are read twice for the same reason, or the same few peaks poke
  // through the threshold in a neat grid of polka dots across the clear air.
  const ul = (u * 0.6 + v * 0.8) * D.detail * 0.57, vl = (v * 0.6 - u * 0.8) * D.detail * 0.57;
  const lumps = 0.5 * (sampleNoise(u * D.detail + 0.31, v * D.detail + 0.17, 1)
                     + sampleNoise(ul + 0.59, vl + 0.43, 1));
  const vary = sampleNoise(u * D.varyScale + 0.5, v * D.varyScale + 0.5, 3);
  return broad * 0.32 + wide * 0.36 + lumps * 0.32 + (vary - 0.5) * D.vary;
}

/**
 * How solid a deck is over a spot.
 * @returns {number} 0 clear air, 1 full cloud
 */
export function deckCover(fx, fz, k) {
  const D = SKY.deck;
  const t = Math.max(0, Math.min(1, (deckDensity(fx, fz, k) - D.cover) / D.soft));
  return t * t * (3 - 2 * t);
}

/**
 * GLSL every sky shader starts with.
 *
 * THE CURVE OF THE WORLD is drawn, not built. Everything in the sky is stored
 * flat, at its true height, and each vertex is lowered on its way to the
 * screen by how far it is from the eye, the way the surface of a planet falls
 * away from wherever you happen to be standing. That gives a horizon, with
 * the far edge of every deck below the eye line, without a single thing in
 * the world having to know the planet is round: level flight stays level, a
 * height stays a height, and the altimeter does not have to lie.
 *
 * `hazeTint` is the fog, as a function of which way you are looking: brighter
 * toward the sun and darker toward the depths. The same lines are spliced
 * into three's own fog (sky/atmosphere.js), so a rock fading into the murk
 * and a cloud fading into the distance arrive at the same colour.
 */
export function commonGLSL() {
  const s = new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  const f = n => (Number.isInteger(n) ? n + '.0' : String(n));
  return /* glsl */`
    uniform float uInvTwoR;
    uniform vec4 uKeepA;
    uniform vec4 uKeepB;
    // MUST MIRROR keepClear IN sky/field.js.
    float keepClear(vec3 world, float size) {
      float keep = 1.0;
      if (uKeepA.w > 0.0) {
        float d = distance(world, uKeepA.xyz) - size * 0.5;
        keep = min(keep, smoothstep(uKeepA.w * 0.6, uKeepA.w, d));
      }
      if (uKeepB.w > 0.0) {
        float d = distance(world, uKeepB.xyz) - size * 0.5;
        keep = min(keep, smoothstep(uKeepB.w * 0.6, uKeepB.w, d));
      }
      return keep;
    }
    vec3 skyCurve(vec3 world) {
      vec2 d = world.xz - cameraPosition.xz;
      world.y -= dot(d, d) * uInvTwoR;
      return world;
    }
    ${hazeGLSL(s, f)}
  `;
}

/** The haze function alone, for splicing into three's fog. */
export function hazeGLSL(s, f) {
  const H = SKY.haze;
  return /* glsl */`
    vec3 hazeTint(vec3 base, vec3 dir) {
      float toSun = max(dot(dir, vec3(${f(s.x)}, ${f(s.y)}, ${f(s.z)})), 0.0);
      float sun = pow(toSun, ${f(H.sunPower)}) * ${f(H.sunGain)};
      float vert = dir.y >= 0.0 ? dir.y * ${f(H.up)} : dir.y * ${f(H.down)};
      return base * (1.0 + sun + vert);
    }
  `;
}
