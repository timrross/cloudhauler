/**
 * Where the next dock is, in words a pilot can fly by.
 *
 * Three things tell her the way: the marker in the sky, the plate on the glass
 * of the cabin, and the line under the flat compass. They all say it from here,
 * so they cannot disagree, and so there is one place that knows what to say
 * when she has no course at all: how far off is nowhere in particular must
 * never reach the glass as a number.
 *
 * ONE THING TO DO, IF THERE IS ONE. Stations stand as much as nine hundred
 * units above or below each other. She trims herself for the one she is bound
 * for (SHIP.trimMost), so most of the time its height is only a thing to know.
 * When it is too steep for that, CLIMB or DIVE says so, and when it is behind
 * her, whatever its height, the word is to turn round. While the deep is taking
 * plates off her there is only one thing to do, and it is not about the dock.
 *
 * A LEAF, like the pose and the nav.
 */

import { PLACES, WAYPOINT, SHIP } from '../data.js';
import { S } from '../state.js';
import { shipPos, shipFwd } from './pose.js';
import { origin } from './places.js';
import { nav, bearingOf, wrapPi } from './nav.js';

/**
 * The figures, rewritten in place by `readGuide`.
 *
 * `bound` is whether she has a course. `name` is the dock it is for, or the
 * nearest one if she has none, or where she is moored if she is not flying.
 * `gap` is how far off that is and `up` how much higher than her, both units.
 * `behind` is whether it is behind her, and `lit` whether `words` is a thing to
 * do now and not only a thing to know.
 */
export const guide = { flying: false, bound: false, name: '', gap: 0, up: 0, behind: false, lit: false, words: '', mark: '', markGap: 0 };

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
  // What the mark in the sky is on: the dock, or the way there by a wind.
  const via = guide.bound && leg.aim !== leg.dest ? leg.via : null;
  guide.mark = !via ? guide.name : via.on ? 'FOLLOW THE WIND' : via.name;
  guide.markGap = via && !via.on ? shipPos.distanceTo(leg.aim) : guide.gap;
  guide.up = guide.bound ? leg.aim.y - shipPos.y : leg && p ? p.y - origin.y - shipPos.y : 0;
  const up = Math.abs(guide.up);
  const steep = up >= WAYPOINT.levelWithin
    && up > Math.tan(SHIP.trimMost) * (guide.bound ? Math.hypot(leg.aim.x - shipPos.x, leg.aim.z - shipPos.z) : guide.gap);
  guide.behind = guide.bound && Math.abs(nav.dockOff) > WAYPOINT.behind;
  const crushed = !!leg && leg.pressure > 0;
  guide.lit = crushed || guide.behind || (guide.bound && steep);
  if (crushed) guide.words = '\u25B2 CLIMB OUT';
  else if (guide.behind) guide.words = nav.dockOff < 0 ? '\u25C0 TURN ROUND' : 'TURN ROUND \u25B6';
  else guide.words = climbWords(guide.up, guide.lit);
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
 * How much higher or lower a place is, or nothing at all if it is about level.
 * @param {number} up how much higher than her the place is, units
 * @param {boolean} [now] is it for the pilot to do something about
 */
export function climbWords(up, now) {
  if (!Number.isFinite(up) || Math.abs(up) < WAYPOINT.levelWithin) return '';
  const m = Math.round(Math.abs(up) / 10) * 10 + ' m';
  if (now) return up > 0 ? '\u25B2 CLIMB ' + m : '\u25BC DIVE ' + m;
  return up > 0 ? '\u25B2 ' + m + ' UP' : '\u25BC ' + m + ' DOWN';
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
