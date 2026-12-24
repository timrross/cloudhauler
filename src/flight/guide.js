/**
 * Where the next dock is, in words a pilot can fly by.
 *
 * Three things tell her the way: the marker in the sky, the plate on the glass
 * of the cabin, and the line under the flat compass. They all say it from here,
 * so they cannot disagree, and so there is one place that knows what to say
 * when she has no course at all: how far off is nowhere in particular must
 * never reach the glass as a number.
 *
 * HEIGHT GETS A WORD OF ITS OWN. Stations stand as much as nine hundred units
 * above or below each other and her nose comes back to level when the keys are
 * let go, so a pilot who only ever steers left and right sails clean over the
 * place. CLIMB and DIVE say what to do about it, and how much of it.
 *
 * A LEAF, like the pose and the nav.
 */

import { PLACES, WAYPOINT } from '../data.js';
import { S } from '../state.js';
import { shipPos, shipFwd } from './pose.js';
import { origin } from './places.js';
import { bearingOf, wrapPi } from './nav.js';

/**
 * The figures, rewritten in place by `readGuide`.
 *
 * `bound` is whether she has a course. `name` is the dock it is for, or the
 * nearest one if she has none, or where she is moored if she is not flying.
 * `gap` is how far off that is and `up` how much higher than her, both units.
 * `steep` is whether flying on level would take her clean over or under it.
 */
export const guide = { flying: false, bound: false, name: '', gap: 0, up: 0, steep: false };

/**
 * Take the figures from a leg.
 * @param {import('./leg.js').Leg|null} leg
 */
export function readGuide(leg) {
  guide.flying = !!leg;
  guide.bound = !!(leg && leg.dest);
  guide.name = !leg ? S.at : (guide.bound ? leg.course : leg.near);
  guide.gap = !leg ? 0 : (guide.bound ? leg.toGo : leg.nearGap);
  const p = PLACES[guide.name];
  guide.up = leg && p ? p.y - origin.y - shipPos.y : 0;
  const up = Math.abs(guide.up);
  guide.steep = up >= WAYPOINT.levelWithin && up > WAYPOINT.steepSlope * Math.sqrt(Math.max(0, guide.gap * guide.gap - up * up));
  return guide;
}

/**
 * A distance to read. Always a number of steps, so it is not a blur of digits.
 * @param {number} m units, which the game calls metres
 */
export function distanceWords(m) {
  if (!Number.isFinite(m)) return '';
  if (m >= 1000) return (m / 1000).toFixed(1) + ' km';
  return Math.max(0, Math.round(m / 10) * 10) + ' m';
}

/**
 * What to do about her height, or nothing at all if it will do as it is.
 * @param {number} up how much higher than her the place is, units
 */
export function climbWords(up) {
  if (!Number.isFinite(up) || Math.abs(up) < WAYPOINT.levelWithin) return '';
  return (up > 0 ? '\u25B2 CLIMB ' : '\u25BC DIVE ') + Math.round(Math.abs(up) / 10) * 10 + ' m';
}

/**
 * Which way a place in the world lies from her nose, for calling it out.
 * True whatever way she comes at it, because it is worked out and not assumed.
 * @param {{x:number,y:number,z:number}} at
 */
export function whereWords(at) {
  const dx = at.x - shipPos.x, dy = at.y - shipPos.y, dz = at.z - shipPos.z;
  const over = Math.hypot(dx, dz);
  const lift = Math.atan2(dy, over);
  if (Math.abs(lift) > WAYPOINT.callSteep) return dy > 0 ? 'HIGH ABOVE YOU' : 'FAR BELOW YOU';
  const off = wrapPi(bearingOf(dx, dz) - bearingOf(shipFwd.x, shipFwd.z));
  if (Math.abs(off) < WAYPOINT.callAhead) {
    if (Math.abs(lift) > WAYPOINT.callAhead / 2) return dy > 0 ? 'AHEAD AND ABOVE' : 'AHEAD AND BELOW';
    return 'DEAD AHEAD';
  }
  if (Math.abs(off) > Math.PI - WAYPOINT.callBehind) return 'BEHIND YOU';
  return off > 0 ? 'ON YOUR RIGHT' : 'ON YOUR LEFT';
}
