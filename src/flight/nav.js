/**
 * Which way she is heading, how high she is, and where the dock lies.
 *
 * The pose says where the ship is. This says what a pilot would call it: a
 * heading on a compass, a height, a rate of climb and a bearing to steer for.
 * It is worked out once a frame here so the flat HUD and the brass in the
 * cabin are reading the same figures and cannot disagree with each other.
 *
 * NORTH IS -Z, on the chart and in the scene alike. East is +X, so headings
 * climb as she comes round to starboard, the way they do on a real card.
 *
 * Like the pose, this is a LEAF: it reads the pose and the tuning table and
 * nothing else, so anything may import it.
 */

import { NAV } from '../data.js';
import { shipPos, shipFwd } from './pose.js';
import { origin } from './places.js';

const TAU = Math.PI * 2;

/**
 * The figures, rewritten in place every frame of a leg.
 *
 * `heading` and `dockBearing` are radians clockwise from north, 0 to 2 pi.
 * `dockOff` is how far round the dock is from the nose, -pi to pi, positive
 * to starboard, and nought with no course set, when `hasDest` is false. `altitude` is in units above the datum, `climb` in units per
 * second, positive going up.
 */
export const nav = {
  heading: 0,
  dockBearing: 0,
  dockOff: 0,
  hasDest: false,
  altitude: NAV.altitudeDatum,
  climb: 0
};

/**
 * The compass bearing of a direction over the ground.
 * @param {number} x @param {number} z
 * @returns {number} radians clockwise from north, 0 to 2 pi
 */
export function bearingOf(x, z) {
  const a = Math.atan2(x, -z);
  return a < 0 ? a + TAU : a;
}

/**
 * Fold an angle into the half turn either side of zero.
 * @param {number} a radians
 * @returns {number} -pi to pi
 */
export function wrapPi(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/**
 * Refresh the figures from the pose.
 *
 * @param {{x:number,y:number,z:number}|null} dest where the dock is, or null
 *   when there is no leg to steer for
 * @param {number} speed her way through the air, units per second
 */
export function updateNav(dest, speed) {
  /*
   * Standing on her tail she has no heading: the nose is over no particular
   * piece of ground, and the arctangent of two noughts is whatever the
   * rounding makes of it. The card would spin through every point of the
   * compass in the top of a loop. Held at the last honest reading instead.
   */
  if (shipFwd.x * shipFwd.x + shipFwd.z * shipFwd.z > NAV.headingFloor) {
    nav.heading = bearingOf(shipFwd.x, shipFwd.z);
  }

  if (dest) {
    const dx = dest.x - shipPos.x;
    const dz = dest.z - shipPos.z;
    // Directly over or under it there is no bearing to give, for the same
    // reason. It keeps pointing where it last pointed.
    if (dx * dx + dz * dz > 1) nav.dockBearing = bearingOf(dx, dz);
  }
  nav.hasDest = !!dest;
  nav.dockOff = dest ? wrapPi(nav.dockBearing - nav.heading) : 0;

  nav.altitude = NAV.altitudeDatum + origin.y + shipPos.y;
  nav.climb = (speed || 0) * shipFwd.y;
}
