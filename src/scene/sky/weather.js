/**
 * The mood of the air round her, which the flight may turn up and down.
 *
 * MENACE is drifter country: the light bruises and goes down, and there is
 * lightning a long way off. WIND is fast air tearing past. Both are nought
 * unless somebody asks, and both are eased, so a caller may set them as
 * abruptly as it likes and the sky will still come over by degrees.
 *
 * Nothing here has any say in what she can see at what range. The colour of
 * the murk moves. How thick it is does not.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { shared } from './field.js';
import { mulberry32 } from './noise.js';

/** What has been asked for. */
const want = { menace: 0, wind: 0 };

/** What it is like at the moment. `blow` is how fast the air goes, units a second. */
export const mood = { menace: 0, wind: 0, blow: new THREE.Vector3() };

/** which way the wind asked for goes */
const heading = new THREE.Vector3(0, 0, -1);

const rng = mulberry32(SKY.seed ^ 0x0F1BBCDC);
/** Seconds until the next lightning, and how far into this one we are. */
let wait = 2, into = Infinity;

const bruise = new THREE.Color(SKY.menace.tint);
const murk = new THREE.Color(SKY.menace.fog);
const scratch = new THREE.Color();

const unit = v => Math.max(0, Math.min(1, Number(v) || 0));

/**
 * Ask for a change in the weather. What is left out stays as it was.
 *
 * @param {{menace?:number, wind?:number, dir?:{x:number,y:number,z:number}}} w
 *   `menace` and `wind` 0 to 1, and `dir` the way the wind blows, any length
 */
export function setWeather(w) {
  if (!w) return;
  if (w.menace !== undefined) want.menace = unit(w.menace);
  if (w.wind !== undefined) want.wind = unit(w.wind);
  if (w.dir) {
    const l = Math.sqrt(w.dir.x * w.dir.x + w.dir.y * w.dir.y + w.dir.z * w.dir.z);
    if (l > 1e-6) heading.set(w.dir.x / l, w.dir.y / l, w.dir.z / l);
  }
}

/**
 * Step it. Before the colour of the air is worked out.
 * @param {number} dt seconds
 * @param {boolean} reduceMotion no lightning, and hardly any wind
 */
export function updateWeather(dt, reduceMotion) {
  const M = SKY.menace;
  const k = Math.min(1, dt * M.rate), g = Math.min(1, dt * SKY.gust.rate);
  mood.menace += (want.menace - mood.menace) * k;
  mood.wind += (want.wind - mood.wind) * g;
  if (mood.menace < 0.001 && want.menace === 0) mood.menace = 0;
  if (mood.wind < 0.001 && want.wind === 0) mood.wind = 0;
  mood.blow.copy(heading)
    .multiplyScalar(mood.wind * SKY.gust.speed * (reduceMotion ? 0.1 : 1));

  const bolt = shared.uBolt.value;
  if (reduceMotion || mood.menace < 0.02) { bolt.w = 0; into = Infinity; return; }
  into += dt;
  if (into > M.boltLast) {
    bolt.w = 0;
    wait -= dt * mood.menace;
    if (wait > 0) return;
    // Somewhere new along the horizon, and a while until the one after.
    wait = M.boltEvery[0] + rng() * (M.boltEvery[1] - M.boltEvery[0]);
    into = 0;
    const a = rng() * Math.PI * 2, y = 0.04 + rng() * 0.12, r = Math.sqrt(1 - y * y);
    bolt.set(Math.cos(a) * r, y, Math.sin(a) * r, 0);
  }
  // Two soft swells, the second smaller, and never a strobe.
  const t = into / M.boltLast;
  const swell = (from, to) => t > from && t < to ? Math.sin((t - from) / (to - from) * Math.PI) : 0;
  bolt.w = (swell(0, 0.4) + 0.6 * swell(0.45, 1)) * M.boltGain * mood.menace;
}

/**
 * Bruise the air.
 * @param {THREE.Color} fog @param {THREE.Color} tint both changed in place
 */
export function darken(fog, tint) {
  if (mood.menace === 0) return;
  fog.lerp(murk, mood.menace * SKY.menace.fogShare);
  tint.multiply(scratch.setRGB(1, 1, 1).lerp(bruise, mood.menace));
}
