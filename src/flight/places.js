/**
 * Where everything is on the planet.
 *
 * The stations stand at fixed places (PLACES in data.js), and she is always
 * moored at one of them or on her way between them.
 *
 * TWO SETS OF FIGURES. A PLANET position is where a thing is on the chart. A
 * WORLD position is where it is in the scene, and the scene's zero is always
 * the berth she last cast off from. That is what lets every screen that is
 * staged at the origin (the title, the deck, the ledger) go on being staged
 * there wherever on the planet she happens to be, and it keeps the numbers the
 * graphics card sees small. `origin` is the one figure between the two:
 *
 *     planet = world + origin
 *
 * Anything that belongs to the PLANET and not to the trip (the weather, the
 * decks, the altimeter, what ore is found where) must be worked out from
 * planet figures, or it will change every time she moors.
 *
 * A LEAF, like the pose: three and the tuning table and nothing else.
 */

import { Vector3 } from 'three';
import { PLACES, STATIONS, START } from '../data.js';

/** The planet position of the scene's zero. Read it, never write it. */
export const origin = new Vector3();

/** Move the scene's zero to a station's berth. @param {string} name */
export function setOrigin(name) {
  const p = PLACES[name] || PLACES[START.at];
  origin.set(p.x, p.y, p.z);
}
setOrigin(START.at);

/**
 * A station's berth, in WORLD figures.
 * @param {string} name @param {Vector3} [out]
 * @returns {Vector3}
 */
export function berthOf(name, out) {
  const p = PLACES[name];
  return (out || new Vector3()).set(p.x - origin.x, p.y - origin.y, p.z - origin.z);
}

/** How far apart two stations are, units. */
export function gapBetween(a, b) {
  const p = PLACES[a], q = PLACES[b];
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

/** What `nearestTo` last found, rewritten in place. */
const found = { name: '', gap: Infinity };

/**
 * The station nearest a spot in the WORLD.
 * @param {{x:number,y:number,z:number}} at
 * @param {string} [but] a station to leave out
 * @returns {{name:string, gap:number}} shared, so read it before asking again
 */
export function nearestTo(at, but) {
  found.name = ''; found.gap = Infinity;
  for (let i = 0; i < STATIONS.length; i++) {
    const n = STATIONS[i];
    if (n === but) continue;
    const p = PLACES[n];
    const d = Math.hypot(at.x + origin.x - p.x, at.y + origin.y - p.y, at.z + origin.z - p.z);
    if (d < found.gap) { found.gap = d; found.name = n; }
  }
  return found;
}
