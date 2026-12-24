/**
 * A DOCK IS SOLID.
 *
 * The berth is a point and the flight only ever knew about the point, so a
 * pilot who came at a dock from the side, from behind or from over the top
 * flew straight through its tower and out again. Straight in from the front
 * nobody saw it, because she is moored before she gets that far.
 *
 * Each dock is put together its own way (STATION_LOOKS), so each is measured,
 * the same corners the trials measure, into a SHELL: looking out from the
 * middle of it, how far the dock reaches in each direction at each height.
 * Anything nearer the middle than that is dock. It is a little more than the
 * dock, since it fills the gaps between a mast and a tower, and a ship has no
 * business in those.
 *
 * She is FENDED OFF and nothing worse. No plates are lost on a dock: they are
 * the only friends she has out here. She is put back outside the shell, by the
 * shortest way out, and the way she had on into it is taken off her, so she
 * slides along a wall she meets at a slant and stops against one she meets
 * square.
 *
 * THE BERTH IS CLEAR AIR whatever the shell says, and once she has touched it
 * she is mooring and this has nothing more to say.
 *
 * Where the dock stands is the scene's business (scene/station.js turns it to
 * face her), so the scene says so here each time it stands one.
 */

import { Vector3 } from 'three';
import { DOCK, LEG } from '../data.js';
import { MADE_OF, layOut } from '../scene/yard.js';
import { shipPos, shipFwd } from './pose.js';

const K = DOCK.solid;
const TURN = Math.PI * 2;

/** The dock in the world now: whose it is, where its middle is, and the way it faces. No name is no dock. */
export const stand = { name: '', at: new Vector3(), out: new Vector3(0, 0, 1) };

/**
 * Say where a dock has been stood.
 * @param {string} name a station
 * @param {Vector3} at the middle of it, in the world
 * @param {Vector3} out the way it faces, level and one unit long: the berth is DOCK.holdOff that way
 */
export function standDock(name, at, out) {
  stand.name = name;
  stand.at.copy(at);
  stand.out.copy(out);
}

/** There is no dock in the world. */
export function noDock() { stand.name = ''; }

/**
 * @typedef {Object} Shell
 * @property {number} lo      the height of the foot of the lowest band, in the dock's own frame
 * @property {number} bands   how many bands, each K.band high
 * @property {number} most    the furthest it reaches anywhere
 * @property {Float32Array} reach  bands by K.sectors: how far out the dock goes there
 */

/** @type {Object<string, Shell>} */
const shells = {};

/**
 * The shell of a station's dock. Measured once and kept.
 * @param {string} name
 * @returns {Shell}
 */
export function shellOf(name) {
  if (shells[name]) return shells[name];
  const shapes = MADE_OF.map(made => layOut(name, made));
  let lo = Infinity, hi = -Infinity;
  for (const g of shapes) {
    const p = g.attributes.position.array;
    for (let v = 1; v < p.length; v += 3) { if (p[v] < lo) lo = p[v]; if (p[v] > hi) hi = p[v]; }
  }
  const bands = Math.max(1, Math.ceil((hi - lo) / K.band));
  const reach = new Float32Array(bands * K.sectors);
  let most = 0;
  const mark = (x, y, z) => {
    const r = Math.hypot(x, z);
    const b = Math.min(bands - 1, Math.max(0, Math.floor((y - lo) / K.band)));
    const s = Math.floor((Math.atan2(x, z) / TURN + 1) % 1 * K.sectors) % K.sectors;
    if (r > reach[b * K.sectors + s]) reach[b * K.sectors + s] = r;
    if (r > most) most = r;
  };
  for (const g of shapes) {
    const p = g.attributes.position.array, i = g.index.array;
    for (let t = 0; t < i.length; t += 3) {
      const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3;
      // Finely enough that no face is stepped over: a deck is two corners a
      // long way apart and all of it is deck.
      const long = Math.max(
        Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]),
        Math.hypot(p[b] - p[c], p[b + 1] - p[c + 1], p[b + 2] - p[c + 2]),
        Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]));
      const n = Math.max(1, Math.min(K.finest, Math.ceil(long / K.grain)));
      for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
        const q = n - u - w;
        mark((p[a] * u + p[b] * w + p[c] * q) / n, (p[a + 1] * u + p[b + 1] * w + p[c + 1] * q) / n, (p[a + 2] * u + p[b + 2] * w + p[c + 2] * q) / n);
      }
    }
  }
  return shells[name] = { lo, bands, most, reach };
}

/**
 * How far out the dock goes at a height and a bearing, both in its own frame.
 * Blended between one band and the next, and one sector and the next, so that
 * a ship sliding round it is on a curve and not on a flight of steps.
 */
function reachAt(shell, y, round) {
  const fb = (y - shell.lo) / K.band - 0.5, fs = round / TURN * K.sectors - 0.5;
  const b = Math.floor(fb), s = Math.floor(fs), tb = fb - b, ts = fs - s;
  const s0 = (s + K.sectors) % K.sectors, s1 = (s + 1) % K.sectors;
  const row = k => k < 0 || k >= shell.bands ? 0 : shell.reach[k * K.sectors + s0] * (1 - ts) + shell.reach[k * K.sectors + s1] * ts;
  return row(b) * (1 - tb) + row(b + 1) * tb;
}

/** As `reachAt`, and with room for her own height: she is a bag over a car, not a point. */
function wallAt(shell, y, round) {
  return Math.max(reachAt(shell, y, round), reachAt(shell, y - K.tall, round), reachAt(shell, y + K.tall, round));
}

const hit = { into: 0, at: new Vector3(), away: new Vector3() };

/**
 * Keep her out of the dock. Moves her if she is in it.
 *
 * @param {import('./leg.js').Leg} leg
 * @returns {{into:number, at:Vector3, away:Vector3}|null} null if she is clear
 *   of it. Otherwise `into` is how squarely she was going at it, 0 along it and
 *   1 straight in, `at` where they met and `away` the way she was put off it.
 *   One record, used again.
 */
export function fendOff(leg) {
  if (!stand.name || leg.arrivedAt >= 0) return null;
  const x = shipPos.x - stand.at.x, y = shipPos.y - stand.at.y, z = shipPos.z - stand.at.z;
  // Long before any of the sums, for the whole of a trip that is not at a dock.
  if (x * x + z * z > K.farthest * K.farthest) return null;
  const shell = shellOf(stand.name), o = stand.out;
  if (y < shell.lo - K.pad - K.tall || y > shell.lo + shell.bands * K.band + K.pad + K.tall) return null;
  // Into the dock's own frame: its face is +z there.
  const lx = x * o.z - z * o.x, lz = x * o.x + z * o.z, r = Math.hypot(lx, lz);
  if (r > shell.most + K.pad) return null;
  if (Math.hypot(lx, y, lz - DOCK.holdOff) < LEG.arriveWithin) return null;

  const round = (Math.atan2(lx, lz) + TURN) % TURN;
  const deep = wallAt(shell, y, round) + K.pad - r;
  if (deep <= 0) return null;

  // Out sideways, or over the top of it, or under: whichever is nearest.
  let lift = 0;
  for (let d = K.step; d < deep && d <= K.climb && !lift; d += K.step) {
    if (wallAt(shell, y + d, round) + K.pad <= r) lift = d;
    else if (wallAt(shell, y - d, round) + K.pad <= r) lift = -d;
  }
  if (lift) {
    hit.away.set(0, Math.sign(lift), 0);
    shipPos.y += lift;
  } else {
    // Dead on the middle of it there is no way that is out, so it is the front.
    if (r > 1e-3) hit.away.set((lx * o.z + lz * o.x) / r, 0, (lz * o.z - lx * o.x) / r);
    else hit.away.copy(o);
    shipPos.addScaledVector(hit.away, deep);
  }
  hit.into = Math.max(0, -shipFwd.dot(hit.away));
  hit.at.copy(shipPos).addScaledVector(hit.away, -K.pad);
  return hit;
}
