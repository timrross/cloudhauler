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

import { Vector3, CatmullRomCurve3 } from 'three';
import { PLACES, STATIONS, START, WANTS, LEG, ORE_KEYS, GOOD_KEYS, COUNTRY, WIND, DEEP } from '../data.js';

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

/** Seconds between two stations at full ahead. */
export function secondsBetween(a, b) {
  return gapBetween(a, b) / LEG.forwardSpeed;
}

/** The crates a dock is short of, best paid first. @param {string} name @returns {string[]} */
export function wantedAt(name) {
  const pays = PLACES[name].pays;
  return GOOD_KEYS.filter(g => pays[g] >= WANTS).sort((a, b) => pays[b] - pays[a]);
}

/** The ore there is most of round a station. @param {string} name @returns {string} */
export function mainOreAt(name) {
  const ore = PLACES[name].ore;
  return ORE_KEYS[ore.indexOf(Math.max(...ore))];
}

/**
 * Pick the ore for a spot in the WORLD.
 *
 * Every station pulls on the mix, by the square of how near it is, so the sky
 * round a dock is that dock's and changes by degrees on the way to the next.
 * @param {{x:number,y:number,z:number}} at
 * @param {number} dice 0 to 1
 * @returns {string}
 */
export function oreAt(at, dice) {
  const mix = oreAt.mix;
  mix.fill(0);
  let all = 0;
  for (let i = 0; i < STATIONS.length; i++) {
    const p = PLACES[STATIONS[i]];
    const dx = at.x + origin.x - p.x, dz = at.z + origin.z - p.z;
    const pull = 1 / (dx * dx + dz * dz + 9e4);
    for (let k = 0; k < mix.length; k++) { mix[k] += p.ore[k] * pull; all += p.ore[k] * pull; }
  }
  let left = dice * all;
  for (let k = 0; k < mix.length; k++) if ((left -= mix[k]) < 0) return ORE_KEYS[k];
  return ORE_KEYS[mix.length - 1];
}
oreAt.mix = ORE_KEYS.map(() => 0);

/* ============================================================
   DRIFTER COUNTRY, THE WINDS AND THE DEEP
   ============================================================ */

/** What `dangerAt` last found, rewritten in place. */
const threat = { level: 0, name: '' };

/**
 * How far into drifter country a spot in the WORLD is.
 * @param {{x:number,z:number}} at
 * @returns {{level:number, name:string}} 0 open sky to 1 the thick of it, and
 *   which country, empty outside. Shared, so read it before asking again.
 */
export function dangerAt(at) {
  threat.level = 0; threat.name = '';
  for (let i = 0; i < COUNTRY.length; i++) {
    const c = COUNTRY[i];
    const d = Math.hypot(at.x + origin.x - c.x, at.z + origin.z - c.z) / c.r;
    const level = Math.max(0, Math.min(1, (1 - d) * 4));
    if (level > threat.level) { threat.level = level; threat.name = c.name; }
  }
  return threat;
}

/** Does the straight line between two stations cross drifter country. @returns {string} which, or empty */
export function countryBetween(a, b) {
  const p = PLACES[a], q = PLACES[b];
  const dx = q.x - p.x, dz = q.z - p.z;
  for (const c of COUNTRY) {
    const t = Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.z - p.z) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(p.x + dx * t - c.x, p.z + dz * t - c.z) < c.r * 0.8) return c.name;
  }
  return '';
}

/**
 * The winds as points a fixed step apart, in PLANET figures, for the flight to
 * ask and for the chart and the sky to draw.
 * @type {Array<{name:string, loop:boolean, points:Vector3[]}>}
 */
export const rivers = WIND.rivers.map(w => {
  const line = new CatmullRomCurve3(w.path.map(p => new Vector3(p[0], p[1], p[2])), w.loop, 'centripetal');
  return { name: w.name, loop: w.loop, points: line.getSpacedPoints(Math.round(line.getLength() / WIND.step)) };
});

/**
 * What `windAt` last found, rewritten in place. `strength` is 0 to 1, `way`
 * the direction of the flow, `off` from the spot to the middle of the river.
 */
const flow = { strength: 0, name: '', gap: Infinity, way: new Vector3(), off: new Vector3() };

/**
 * The wind at a spot in the WORLD.
 * @param {{x:number,y:number,z:number}} at
 * @returns {{strength:number, name:string, gap:number, way:Vector3, off:Vector3}} shared
 */
export function windAt(at) {
  const x = at.x + origin.x, y = at.y + origin.y, z = at.z + origin.z;
  let best = Infinity;
  flow.name = '';
  for (let r = 0; r < rivers.length; r++) {
    const pts = rivers[r].points;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / (dx * dx + dy * dy + dz * dz)));
      const ox = a.x + dx * t - x, oy = a.y + dy * t - y, oz = a.z + dz * t - z;
      const d = ox * ox + oy * oy + oz * oz;
      if (d >= best) continue;
      best = d;
      flow.name = rivers[r].name;
      flow.way.set(dx, dy, dz);
      flow.off.set(ox, oy, oz);
    }
  }
  flow.gap = Math.sqrt(best);
  flow.way.normalize();
  const k = Math.max(0, Math.min(1, (WIND.edge - flow.gap) / (WIND.edge - WIND.core)));
  flow.strength = k * k * (3 - 2 * k);
  return flow;
}

/**
 * How deep a spot in the WORLD is, 0 where the pressure starts and 1 where it
 * is at its worst. Below nought there is none.
 */
export function pressureAt(at) {
  return Math.min(1, (DEEP.from - (at.y + origin.y)) / (DEEP.from - DEEP.full));
}

/** The planet height of a spot in the WORLD. */
export function heightOf(at) { return at.y + origin.y; }
