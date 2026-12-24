/**
 * What to say about the air she is in: the winds, drifter country and the deep.
 *
 * The rules of all three are in flight/update.js. This is the words and the
 * figures, in one place and with no screen in them, so that the flat HUD, the
 * brass in the cabin, the chart and the training cannot tell her different
 * things, and so that what is said can be tested.
 *
 * Two kinds of telling. THE NEWS is one short line as she goes in or comes
 * out. THE SIGN is what stands on the glass for as long as she is there.
 */

import { AIR, COUNTRY, DEEP, LEG, PLACES, STATIONS, WIND } from '../data.js';
import { on } from '../bus.js';
import { rivers } from './places.js';

/* ============================================================
   THE NEWS
   ============================================================ */

/**
 * One line waiting for each of the three, the most pressing first. A line
 * waits its turn, because there is one place on the glass for a line and
 * something else may be in it. `into` is whether it is about going in.
 */
const waiting = ['deep', 'country', 'wind'].map(kind => ({ kind, msg: '', tone: 'info', age: 0, into: false }));
const [deepNews, countryNews, windNews] = waiting;

/** Seconds of flight since a wind was last remarked on. */
let windQuiet = Infinity;
/** Was the last wind she got into one she was told about. */
let windSaid = false;

function goingIn(line, msg, tone) {
  line.msg = msg; line.tone = tone; line.age = 0; line.into = true;
}

/** Coming out of a thing she was never told she was in is not news. */
function comingOut(line, msg, tone) {
  const unsaid = line.msg !== '' && line.into;
  line.msg = unsaid ? '' : msg;
  line.tone = tone; line.age = 0; line.into = false;
}

/** Nothing said about one trip may be left over for the next. */
export function hushNews() {
  for (let i = 0; i < waiting.length; i++) waiting[i].msg = '';
  windQuiet = Infinity;
  windSaid = false;
}

on('wind:in', p => {
  windSaid = windQuiet > AIR.windAgain;
  if (windSaid) goingIn(windNews, 'CAUGHT ' + p.river.toUpperCase(), 'good');
});
on('wind:off', p => { windSaid = false; goingIn(windNews, 'OFF HERE FOR ' + p.station.toUpperCase(), 'good'); });
on('wind:out', () => { if (windSaid) comingOut(windNews, 'THE WIND LETS GO', 'info'); });
on('country:in', p => goingIn(countryNews, 'INTO ' + p.name.toUpperCase() + ', STAY SHARP', 'bad'));
on('country:out', p => comingOut(countryNews, 'CLEAR OF ' + p.name.toUpperCase(), 'good'));
on('deep:in', () => goingIn(deepNews, 'DEEP AIR, RICH ROCK, SHE CREAKS', 'bad'));
on('deep:out', () => comingOut(deepNews, 'SHE CAN BREATHE AGAIN', 'good'));
on('leg:start', hushNews);
on('leg:end', hushNews);

/**
 * The next line to put up, if there is one and there is room for it.
 * @param {import('./leg.js').Leg} leg
 * @param {number} dt
 * @param {function():boolean} fits is there room on the glass for a line. Only
 *   asked when there is one.
 * @returns {{msg:string, tone:string}|null} read it at once
 */
export function nextNews(leg, dt, fits) {
  windQuiet += dt;
  // At the berth the only news is that she is there.
  if (leg.arrivedAt >= 0) { hushNews(); return null; }
  let say = null;
  for (let i = 0; i < waiting.length; i++) {
    const w = waiting[i];
    if (!w.msg) continue;
    w.age += dt;
    if (w.age > AIR.newsKeeps) { w.msg = ''; continue; }
    // In a fight only the one that is about to cost her something.
    if (say || (leg.active && w !== deepNews) || !fits()) continue;
    said.msg = w.msg; said.tone = w.tone;
    say = said;
    w.msg = '';
    if (w === windNews && w.into) windQuiet = 0;
  }
  return say;
}
const said = { msg: '', tone: 'info' };

/* ============================================================
   THE SIGN
   ============================================================ */

/**
 * What stands on the glass, rewritten in place by `readAir`.
 *
 * `kind` is wind, deep or nothing. There is none for drifter country, because
 * the bar at the top has its name on it. `fill` is the pressure bar, 0 to 1,
 * and `lit` whether `words` is a thing to do now.
 */
export const air = { kind: '', name: '', words: '', fill: 0, lit: false };

/** How far short of nought `pressure` is where the bar starts, which is where the ore gets thick. */
const EASE = (DEEP.ore - DEEP.from) / (DEEP.from - DEEP.full);

/**
 * @param {import('./leg.js').Leg|null} leg
 * @param {number} ground her speed over the ground, units a second
 */
export function readAir(leg, ground) {
  air.kind = air.name = air.words = '';
  air.fill = 0; air.lit = false;
  if (!leg || leg.arrivedAt >= 0) return air;
  if (leg.deep) {
    air.kind = 'deep';
    air.name = 'THE DEEP';
    air.lit = leg.pressure > 0;
    air.fill = squeeze(leg.pressure);
    air.words = air.lit ? '\u25B2 CLIMB' : 'RICH ROCK';
  } else if (leg.riding) {
    air.kind = 'wind';
    air.name = 'RIDING ' + leg.river.toUpperCase();
    air.words = kmh(ground) + ' km/h';
  }
  return air;
}

/** Where the pressure bar stands, 0 to 1, with AIR.barBites where it starts to cost her. */
export function squeeze(pressure) {
  const p = pressure > 0 ? AIR.barBites + (1 - AIR.barBites) * pressure : AIR.barBites * (1 + pressure / EASE);
  return Math.max(0, Math.min(1, p));
}

/** A speed as it is read out. @param {number} units a second */
export function kmh(units) { return Math.round(units * LEG.kmhPerUnit); }

/** The most she can ever make over the ground, in shares of full ahead. */
export const FASTEST = (LEG.forwardSpeed + WIND.push) / LEG.forwardSpeed;

/**
 * Where the speed needle stands, 0 to 1.
 * @param {number} share her speed over the ground, as a share of full ahead
 */
export function onDial(share) {
  if (!(share > 0)) return 0;
  if (share <= 1) return share * AIR.dialFull;
  return Math.min(1, AIR.dialFull + (1 - AIR.dialFull) * (share - 1) / (FASTEST - 1));
}

/* ============================================================
   THE WAY THERE, FOR THE CHART
   ============================================================ */

/**
 * The drifter country on the straight way from a spot to a dock.
 * As `countryBetween`, which can only start from a dock.
 * @param {{x:number,z:number}} p planet figures @param {string} name
 * @returns {string} which, or empty
 */
export function countryAhead(p, name) {
  const q = PLACES[name], dx = q.x - p.x, dz = q.z - p.z, long = dx * dx + dz * dz || 1;
  for (const c of COUNTRY) {
    const t = Math.max(0, Math.min(1, ((c.x - p.x) * dx + (c.z - p.z) * dz) / long));
    if (Math.hypot(p.x + dx * t - c.x, p.z + dz * t - c.z) < c.r * 0.8) return c.name;
  }
  return '';
}

/**
 * Seconds from the head of each river to each of its points, for a ship riding
 * it. A loop is gone round twice, so that a ride may cross where it joins.
 */
const rides = rivers.map(r => {
  const n = r.points.length - 1, all = r.loop ? n * 2 : n, at = [0];
  for (let i = 1; i <= all; i++) {
    const a = r.points[(i - 1) % n], b = r.points[(i - 1) % n + 1];
    const sheltered = STATIONS.some(s => Math.hypot(b.x - PLACES[s].x, b.y - PLACES[s].y, b.z - PLACES[s].z) < WIND.shelter);
    at.push(at[i - 1] + a.distanceTo(b) / (LEG.forwardSpeed + (sheltered ? 0 : WIND.push * AIR.share)));
  }
  return { river: r, n, at };
});

/**
 * The quickest way from a spot to a dock by way of a wind, if it is worth it.
 * @param {{x:number,y:number,z:number}} p planet figures @param {string} name
 * @returns {{name:string, seconds:number, straight:number, points:Array}|null}
 *   `points` is the stretch of the river she would ride
 */
export function windTo(p, name) {
  const q = PLACES[name], far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / LEG.forwardSpeed;
  const straight = far(p, q);
  let best = Infinity, from = 0, to = 0, by = null;
  for (const ride of rides) {
    // The best place to have got in, for every place she could get out.
    let head = Infinity, headAt = 0;
    for (let i = 0; i < ride.at.length; i++) {
      const spot = ride.river.points[i % ride.n || (i ? ride.n : 0)];
      const on = far(p, spot) - ride.at[i];
      if (on < head) { head = on; headAt = i; }
      const all = head + ride.at[i] + far(spot, q) + AIR.settle;
      if (i > headAt && all < best) { best = all; from = headAt; to = i; by = ride; }
    }
  }
  if (!by || straight - best < Math.max(AIR.worthSeconds, straight * AIR.worthShare)) return null;
  const points = [];
  for (let i = from; i <= to; i++) points.push(by.river.points[i % by.n || (i ? by.n : 0)]);
  return { name: by.river.name, seconds: best, straight, points };
}

/**
 * Where to point a ship that has been told to ride a wind.
 *
 * @param {{points:Array, at:number, on:boolean}} via as `windTo` gives it, with
 *   how far along it she is, which is kept here
 * @param {{x:number,y:number,z:number}} p planet figures
 * @returns {{x:number,y:number,z:number}|'off'|'lost'} a point in planet
 *   figures, or that it is time to get off, or that she has wandered away
 */
export function followWind(via, p) {
  const pts = via.points, end = pts.length - 1;
  const far = q => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
  let gap = far(pts[via.at]);
  if (!via.on && gap < AIR.join) via.on = true;
  if (!via.on) return pts[via.at];
  while (via.at < end) {
    const next = far(pts[via.at + 1]);
    if (next > gap) break;
    via.at++; gap = next;
  }
  if (via.at >= end - 1) return 'off';
  if (gap > AIR.lost) return 'lost';
  return pts[Math.min(end, via.at + AIR.lead)];
}
