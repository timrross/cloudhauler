/**
 * Game state.
 *
 * `S` is the persistent player state. Everything in it is safe to serialise
 * and is restored on load.
 *
 * Flight state lives in `flight/leg.js` and is deliberately NOT part of `S`,
 * because it must never be saved. A save always restores the player to the deck.
 */

import { ORE_KEYS, GOOD_KEYS, START } from './data.js';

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
 * @property {Job|null} mission
 * @property {number} runs
 * @property {string} at           the station she is moored at, or last left
 * @property {string|null} course  the station she is steering for, or nowhere in particular
 * @property {string[]} visited    stations she has moored at, for the chart
 * @property {Stats} stats
 * @property {'cockpit'|'close'|'chase'} view  camera mode, a player preference, persisted
 * @property {boolean} muted           audio preference, persisted
 * @property {boolean} tutorialDone    the loop has been taught, do not teach it again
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
    mission: null,
    runs: 0,
    at: START.at,
    course: null,
    visited: [START.at],
    stats: freshStats(),
    view: START.view,
    muted: false,
    tutorialDone: false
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
 * Can the accepted mission be fulfilled right now.
 * @returns {boolean}
 */
export function missionReady() {
  return !!S.mission && S.goods[S.mission.good] >= S.mission.qty;
}
