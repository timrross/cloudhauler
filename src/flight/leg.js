/**
 * Leg lifecycle and wave scheduling.
 *
 * The `leg` object is flight only state. It is created on cast off and thrown
 * away on arrival, and it is deliberately never serialised. A save always puts
 * the player back on the deck.
 */

import { LEG, FOES, ABORT, ORE_KEYS, ORE, GOOD_NAME } from '../data.js';
import { S } from '../state.js';
import { emit } from '../bus.js';
import { clearWorld, spawnFoe } from '../scene/entities.js';
import { saveGame } from '../save.js';
import { rollJobs } from '../economy.js';
import { oreTotal } from '../state.js';

/**
 * @typedef {Object} Leg
 * @property {number} t          elapsed seconds
 * @property {number} len        total seconds
 * @property {number} wave       waves started so far
 * @property {number} maxWaves
 * @property {number} countdown  seconds to the next wave
 * @property {number} gap
 * @property {boolean} active    is a wave live
 * @property {number} alive      hostiles still up
 * @property {number} total      hostiles in the current wave
 * @property {number} rockTimer
 * @property {number} oreMined   banked for the ledger
 * @property {number} downed
 */

/** @type {Leg|null} */
export let leg = null;

/** @returns {Leg|null} */
export function currentLeg() { return leg; }

/**
 * Begin a leg. Assumes a mission is accepted, the caller checks.
 */
export function startLeg() {
  leg = {
    t: 0,
    len: LEG.length,
    wave: 0,
    maxWaves: LEG.maxWaves,
    countdown: LEG.waveGap,
    gap: LEG.waveGap,
    active: false,
    alive: 0,
    total: 0,
    rockTimer: 0,
    oreMined: 0,
    downed: 0
  };
  clearWorld();
  S.stats.legsFlown++;
  emit('leg:start', { mission: S.mission, station: S.mission ? S.mission.station : null });
}

/** Send in the next wave. */
export function startWave() {
  leg.wave++;
  const n = LEG.waveSizeBase + leg.wave;
  leg.total = n;
  leg.alive = n;
  leg.active = true;

  for (let i = 0; i < n; i++) {
    const grabber = leg.wave >= FOES.grabber.fromWave && Math.random() < FOES.grabber.weight;
    const kind = grabber ? 'grabber' : 'stinger';
    spawnFoe(kind);
    emit('foe:spawn', { kind });
  }
  emit('wave:start', { wave: leg.wave, total: n });
}

/**
 * Called whenever the live hostile count reaches zero.
 * Guarded, because several code paths can be the one that finishes a wave.
 */
export function waveCleared() {
  if (!leg || !leg.active) return;
  leg.active = false;
  leg.alive = 0;
  leg.countdown = leg.gap;
  emit('wave:clear', { wave: leg.wave, last: leg.wave >= leg.maxWaves });
}

/**
 * Finish the leg.
 * @param {boolean} crashed hull reached zero
 * @returns {{crashed:boolean, rows:Array, delivered:boolean, pay:number}}
 */
export function endLeg(crashed) {
  const rows = [];
  let delivered = false;
  let pay = 0;

  if (crashed) {
    S.stats.aborts++;
    const lost = {};
    for (let i = 0; i < ORE_KEYS.length; i++) {
      const key = ORE_KEYS[i];
      const l = Math.floor(S.ore[key] * ABORT.oreLossFraction);
      S.ore[key] -= l;
      if (l > 0) lost[key] = l;
    }
    S.hull = Math.max(ABORT.hullFloor, Math.round(S.hullMax * ABORT.hullFraction));

    const lostKeys = Object.keys(lost);
    rows.push(['<span class="stamp">RUN ABORTED</span>', '']);
    rows.push(['Ore jettisoned to stay airborne',
      lostKeys.length ? lostKeys.map(k => lost[k] + ' ' + ORE[k].name).join(', ') : 'none']);
    rows.push(['Patched hull', S.hull + ' / ' + S.hullMax]);
    rows.push(['Contract', S.mission ? 'still open' : 'none']);
  } else {
    const m = S.mission;
    if (m && S.goods[m.good] >= m.qty) {
      S.goods[m.good] -= m.qty;
      S.scrip += m.pay;
      pay = m.pay;
      delivered = true;
      S.runs++;
      emit('deliver', { good: m.good, qty: m.qty, pay: m.pay, station: m.station });
      rows.push(['Delivered', m.qty + ' × ' + GOOD_NAME[m.good]]);
      rows.push(['Paid by ' + m.station, '+' + m.pay + ' scrip']);
    } else if (m) {
      rows.push(['<span class="stamp">NOT LOADED</span>', '']);
      rows.push(['Still owed', m.qty + ' × ' + GOOD_NAME[m.good]]);
      rows.push(['Note', 'Craft it on the deck, then run it out again.']);
    }
    rows.push(['Ore in the hold', oreTotal() + ' / ' + S.hold]);
    rows.push(['Hull', S.hull + ' / ' + S.hullMax]);
  }

  const result = { crashed, rows, delivered, pay, station: S.mission ? S.mission.station : null };

  // The mission is only cleared once the ledger has read it, and a delivery
  // puts a fresh board of contracts up.
  if (delivered) {
    S.mission = null;
    rollJobs();
  }

  leg = null;
  clearWorld();
  emit('leg:end', result);
  saveGame();
  return result;
}
