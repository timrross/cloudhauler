/**
 * The shape of the weather: where the decks are, where on them there is cloud,
 * and how far the wind has carried the lot.
 *
 * Everything that draws the sky reads this, and so does everything that needs
 * to ask it a question, so that a deck drawn by a shader, the towers standing
 * on it and the check that asks "is she inside cloud" are all describing the
 * same sky.
 *
 * FIELD COORDINATES. The whole pattern drifts on the wind as one piece, over
 * the PLANET and not over the scene. The scene's zero moves every time she
 * moors (flight/places.js), so weather worked out from scene figures would be
 * different weather the moment she tied up. A spot in the world is turned into
 * a spot in the pattern by taking `shift` off it, which is the wind so far
 * less where the scene's zero is, and everything about the weather is worked
 * out there. In its own frame the weather never moves at all, which is what
 * lets it be hashed. A field HEIGHT is simply a height on the planet, the
 * same one the altimeter shows.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { origin, berthOf, nearestTo } from '../../flight/places.js';
import { sampleNoise } from './noise.js';

/** How far the wind has carried the weather since the sky was built, units. */
export const drift = new THREE.Vector2(0, 0);

const windDir = new THREE.Vector2(SKY.windHeading.x, SKY.windHeading.z).normalize();

/** @param {number} dt seconds */
export function advanceWind(dt) {
  drift.x += windDir.x * SKY.windSpeed * dt;
  drift.y += windDir.y * SKY.windSpeed * dt;
}

/** world = field + shift. The wind, and where the scene's zero is. */
export const shift = new THREE.Vector3();
/** The same for things that stand still on the planet: the storm heads. */
export const still = new THREE.Vector3();

/**
 * Work out where the weather is in the scene. Once a frame, before anything
 * asks. The sums are done here in double precision and the graphics card is
 * handed the answer, good to a hundredth of a unit after days in the air.
 */
export function placeWeather() {
  still.set(-origin.x, -origin.y, -origin.z);
  shift.set(drift.x - origin.x, -origin.y, drift.y - origin.z);
}

/* ---- what the air is like, by height and by where she is ---- */

const LEVELS = SKY.levels.map(l => ({
  y: l.y, cover: l.cover, fog: new THREE.Color(l.fog), tint: new THREE.Color(l.tint)
}));
const beltFog = SKY.belts.fog.map(c => new THREE.Color(c));
const beltTint = SKY.belts.tint.map(c => new THREE.Color(c));

/** Which two levels a height is between, and how far from one to the other. */
const between = { a: LEVELS[0], b: LEVELS[0], t: 0 };
function findLevel(y) {
  let i = 0;
  while (i < LEVELS.length - 2 && y > LEVELS[i + 1].y) i++;
  const a = LEVELS[i], b = LEVELS[i + 1];
  between.a = a; between.b = b;
  between.t = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
  return between;
}

/**
 * The colour of the air at a place on the planet.
 *
 * Deeper is darker and redder, higher is paler. Across that lie the belts,
 * which run east and west round a gas giant, so going north or south slowly
 * changes the light as well. Both are slow enough never to be seen happening.
 * They are how she can tell, looking out, that she is somewhere else.
 *
 * @param {number} px @param {number} py @param {number} pz planet position
 * @param {THREE.Color} fog written with the fog's colour
 * @param {THREE.Color} tint written with what cloud and dome are multiplied by
 */
export function airAt(px, py, pz, fog, tint) {
  const L = findLevel(py), B = SKY.belts;
  fog.lerpColors(L.a.fog, L.b.fog, L.t);
  tint.lerpColors(L.a.tint, L.b.tint, L.t);
  // Wandering a little from east to west, because no belt has a ruled edge.
  const s = Math.sin((pz + B.wander * Math.sin(px / B.wanderLength)) * Math.PI * 2 / B.width);
  const i = s > 0 ? 1 : 0, amount = Math.abs(s) * B.amount;
  fog.lerp(beltFog[i], amount);
  scratchTint.setRGB(1, 1, 1).lerp(beltTint[i], amount);
  tint.multiply(scratchTint);
}
const scratchTint = new THREE.Color();

/**
 * The density above which a deck has cloud. By height: the deep decks are
 * nearly shut and the high ones broken.
 * @param {number} k deck number
 */
export function deckThreshold(k) {
  const L = findLevel(deckHeight(k));
  return L.a.cover + (L.b.cover - L.a.cover) * L.t;
}

/**
 * Uniforms every sky material shares. One object each, handed to every
 * material by reference, so updating a value here updates the whole sky.
 */
export const shared = {
  /** the baked noise table */
  uNoise: { value: null },
  /** the sheet of puffs every cloud is made of */
  uPuffs: { value: null },
  /** lightning a long way off: which way, and how bright it is just now */
  uBolt: { value: new THREE.Vector4(0, 0, -1, 0) },
  /** world = field + this. See `placeWeather`. */
  uShift: { value: shift },
  /** the same for what does not go with the wind */
  uStill: { value: still },
  /** what cloud is shaded from, tinted by where she is. See `airAt`. */
  uLit: { value: new THREE.Color() },
  uShade: { value: new THREE.Color() },
  uUnder: { value: new THREE.Color() },
  /** and what is a long way down goes to */
  uDeep: { value: new THREE.Color() },
  uTint: { value: new THREE.Color(1, 1, 1) },
  /** where she is under the high ceiling, in heights of it */
  uUnderRoof: { value: new THREE.Vector2() },
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** the fog colour as it reaches the screen, for hazing things into it */
  uHazeOut: { value: new THREE.Color() },
  /** and the paler colour of the band along the horizon */
  uHorizonOut: { value: new THREE.Color() },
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
 * a station. That will not do. The berth is where every menu is staged, and
 * the whole arrival is built on the dock coming out of the murk at a known
 * range with its light ahead of it. So a dock is kept in clear air, with
 * cloud thinning away to nothing as it nears and returning as it passes.
 *
 * There are more docks than slots, and never a need for more than the two
 * nearest her: see `clearTheDocks`.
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

const berth = new THREE.Vector3();

/** Clear the air round one dock, by as much as its distance calls for. */
function clearOne(slot, eye, name) {
  if (!name) { slot.w = 0; return; }
  const K = SKY.keepClear;
  berthOf(name, berth);
  const d = berth.distanceTo(eye);
  const t = Math.max(0, Math.min(1, (K.gone - d) / (K.gone - K.whole)));
  slot.set(berth.x, berth.y, berth.z, K.dock * t * t * (3 - 2 * t));
}

/**
 * Give the two clear places to the two stations nearest the eye.
 *
 * NOTHING POPS WHEN THEY CHANGE HANDS, because a clearing opens as she comes
 * near and is shut again by `keepClear.gone`, and there is nowhere on the
 * planet with a third station nearer than that. So the slot being handed over
 * is always one with nothing in it. The sky check walks the chart to prove it.
 *
 * @param {THREE.Vector3} eye world position
 */
export function clearTheDocks(eye) {
  const first = nearestTo(eye).name;
  clearOne(shared.uKeepA.value, eye, first);
  clearOne(shared.uKeepB.value, eye, nearestTo(eye, first).name);
}

/**
 * The height of a deck, on the planet.
 *
 * Decks are flat, stacked for ever. `deckOffset` slides the whole stack so
 * that every whole step of the gap, which is where the stations are, sits in
 * clear air between two of them.
 *
 * @param {number} k deck number, any integer
 * @returns {number} planet height
 */
export function deckHeight(k) {
  return SKY.deckOffset + k * SKY.cloudLayerGap;
}

/**
 * The deck at or below a height.
 * @param {number} y planet height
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
  const t = Math.max(0, Math.min(1, (deckDensity(fx, fz, k) - deckThreshold(k)) / D.soft));
  return t * t * (3 - 2 * t);
}

/**
 * GLSL every sky shader starts with.
 *
 * THE WORLD IS FLAT, near enough. A gas giant is seventy thousand kilometres
 * from middle to edge. At forty kilometres, further than anything is drawn,
 * its curve has dropped eleven metres, which is less than a pixel, and its
 * horizon is a tenth of a degree down and dead straight. So nothing here
 * bends. What makes the horizon is distance alone: decks running out so far
 * that they close up to a line.
 *
 * `hazeTint` is the fog, as a function of which way you are looking: brighter
 * toward the sun and darker toward the depths. The same lines are spliced
 * into three's own fog (sky/atmosphere.js), so a rock fading into the murk
 * and a cloud fading into the distance arrive at the same colour.
 *
 * `farHaze` is the same thing for what is miles off. Along the horizon the
 * light has come through so much air that it is paler than the haze near by,
 * in a narrow band. The dome wears that band and everything far enough away
 * sinks into it, which is what lets the end of the floor and the bottom of
 * the sky be the same colour where they meet.
 */
export function commonGLSL() {
  const s = new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  const f = n => (Number.isInteger(n) ? n + '.0' : String(n));
  return /* glsl */`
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
    ${hazeGLSL(s, f)}
    uniform vec3 uHorizonOut;
    uniform vec4 uBolt;
    vec3 farHaze(vec3 base, vec3 dir, float dist) {
      float band = exp(-abs(dir.y) * ${f(SKY.air.lineSharpness)}) * ${f(SKY.air.lineAmount)};
      float sun = pow(max(dot(dir, vec3(${f(s.x)}, ${f(s.y)}, ${f(s.z)})), 0.0), ${f(SKY.haze.sunPower)});
      vec3 pale = uHorizonOut * (1.0 + sun * ${f(SKY.air.lineSun)});
      vec3 air = mix(hazeTint(base, dir), pale, band * (1.0 - exp(-dist * ${f(1 / SKY.air.lineLength)})));
      // Lightning a long way off lights up the haze in front of it.
      return air + vec3(1.0, 0.82, 0.70) * (uBolt.w * pow(max(dot(dir, uBolt.xyz), 0.0), 22.0));
    }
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
