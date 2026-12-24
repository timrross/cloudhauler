/**
 * Game state.
 *
 * `S` is the persistent player state. Everything in it is safe to serialise
 * and is restored on load.
 *
 * Flight state lives in `flight/leg.js` and is deliberately NOT part of `S`,
 * because it must never be saved. A save always restores the player to the deck.
 */

import { ORE_KEYS, GOOD_KEYS, START, STATIONS } from './data.js';

/**
 * @typedef {Object} Job
 * @property {string} good     recipe id
 * @property {number} qty      1 to 3
 * @property {string} station  a name from STATIONS
 * @property {number} pay      scrip on delivery
 */

/**
 * @typedef {Object} Stats
 * @property {number} oreMined
 * @property {number} hostilesDowned
 * @property {number} legsFlown
 * @property {number} aborts
 */

/**
 * @typedef {Object} GameState
 * @property {'title'|'dock'|'flight'|'arrival'} mode
 * @property {number} scrip
 * @property {Record<string, number>} ore
 * @property {Record<string, number>} goods
 * @property {number} hull
 * @property {number} hullMax
 * @property {number} hold
 * @property {number} gunLevel
 * @property {number} beamLevel  how well tuned the mining beam is, 1 up
 * @property {Job[]} jobs
 * @property {Job[]} missions   contracts taken and not yet paid, in the order taken
 * @property {number} runs
 * @property {string} at           the station she is moored at, or last left
 * @property {string|null} course  the station she is steering for, or nowhere in particular
 * @property {string[]} visited    stations she has moored at, for the chart
 * @property {Record<string, number>} deliveries  contracts signed for, by station. See STARS.
 * @property {Stats} stats
 * @property {'cockpit'|'close'|'chase'} view  camera mode, a player preference, persisted
 * @property {boolean} muted           audio preference, persisted
 * @property {boolean} tutorialDone    the loop has been taught, do not teach it again
 * @property {string[]} met            which of wind, country and deep she has been told about
 */

/** @returns {Stats} */
export function freshStats() {
  return { oreMined: 0, hostilesDowned: 0, legsFlown: 0, aborts: 0 };
}

/** @returns {GameState} */
export function freshState() {
  const ore = {};
  ORE_KEYS.forEach(k => { ore[k] = 0; });
  const goods = {};
  GOOD_KEYS.forEach(k => { goods[k] = 0; });
  const deliveries = {};
  STATIONS.forEach(n => { deliveries[n] = 0; });
  return {
    mode: 'title',
    scrip: START.scrip,
    ore,
    goods,
    hull: START.hull,
    hullMax: START.hullMax,
    hold: START.hold,
    gunLevel: START.gunLevel,
    beamLevel: START.beamLevel,
    jobs: [],
    missions: [],
    runs: 0,
    at: START.at,
    course: null,
    /** is she to be shown the way there by a wind. For this trip only, so it is not saved. */
    byWind: false,
    visited: [START.at],
    deliveries,
    stats: freshStats(),
    view: START.view,
    muted: false,
    tutorialDone: false,
    met: []
  };
}

/** @type {GameState} */
export const S = freshState();

/**
 * Reset `S` in place back to a brand new game.
 * In place so that every module holding a reference stays correct.
 */
export function resetState() {
  const fresh = freshState();
  Object.keys(S).forEach(k => { delete S[k]; });
  Object.assign(S, fresh);
}

/* ---------- derived helpers ---------- */

/** Total raw ore carried. @returns {number} */
export function oreTotal() {
  let n = 0;
  for (let i = 0; i < ORE_KEYS.length; i++) n += S.ore[ORE_KEYS[i]];
  return n;
}

/** Free ore capacity. @returns {number} */
export function holdFree() {
  return Math.max(0, S.hold - oreTotal());
}

/** Total crafted goods carried. @returns {number} */
export function goodsTotal() {
  let n = 0;
  for (let i = 0; i < GOOD_KEYS.length; i++) n += S.goods[GOOD_KEYS[i]];
  return n;
}

/**
 * The contract she is working on: the one bound for where she is steering, or
 * failing that the first one she took.
 * @returns {Job|null}
 */
export function leadMission() {
  for (let i = 0; i < S.missions.length; i++) if (S.missions[i].station === S.course) return S.missions[i];
  return S.missions[0] || null;
}

/** Is any contract bound for this station. @param {string} station @returns {boolean} */
export function boundFor(station) {
  for (let i = 0; i < S.missions.length; i++) if (S.missions[i].station === station) return true;
  return false;
}

/** How many of a crate her contracts ask for between them. @param {string} good @returns {number} */
export function owedOf(good) {
  let n = 0;
  for (let i = 0; i < S.missions.length; i++) if (S.missions[i].good === good) n += S.missions[i].qty;
  return n;
}

/**
 * Are the crates aboard for a contract, or for the one she is working on.
 * @param {Job|null} [m]
 * @returns {boolean}
 */
export function missionReady(m = leadMission()) {
  return !!m && S.goods[m.good] >= m.qty;
}
