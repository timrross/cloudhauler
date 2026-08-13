/**
 * Leg lifecycle and wave scheduling.
 *
 * The `leg` object is flight only state. It is created on cast off and thrown
 * away on arrival, and it is deliberately never serialised. A save always puts
 * the player back on the deck.
 *
 * It also carries the ship's battle damage, because a knocked out engine is a
 * fact about this flight and must never survive into the save.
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
 * @property {number} gap        the gap that countdown started from
 * @property {boolean} active    is a wave live
 * @property {number} alive      hostiles still up
 * @property {number} total      hostiles in the current wave
 * @property {number} rockTimer
 * @property {number} oreMined   banked for the ledger
 * @property {number} downed
 * @property {number} engineDown seconds of engine trouble left, 0 when healthy
 * @property {number} gunDown    seconds of gun jam left, 0 when healthy
 * @property {number} systemGrace seconds before anything else can be knocked out
 * @property {number} rockGrace  seconds before another chunk strike can bite
 * @property {boolean} rockWarned has the chunk hazard been called out this leg
 * @property {import('three').Group|null} boss the hauler, while one is up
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
    countdown: LEG.firstWaveGap,
    gap: LEG.firstWaveGap,
    active: false,
    alive: 0,
    total: 0,
    rockTimer: 0,
    oreMined: 0,
    downed: 0,
    engineDown: 0,
    gunDown: 0,
    systemGrace: 0,
    rockGrace: 0,
    rockWarned: false,
    boss: null
  };
  clearWorld();
  S.stats.legsFlown++;
  emit('leg:start', { mission: S.mission, station: S.mission ? S.mission.station : null });
}

/**
 * Is this the wave where a hauler comes out of the cloud.
 *
 * Gated on deliveries flown, not on hull or gun level, so a child's first
 * couple of runs are the game they were taught and the boss is something they
 * grow into rather than a wall on run one.
 *
 * @param {number} wave
 * @returns {boolean}
 */
function bossWave(wave) {
  return wave >= LEG.maxWaves && S.runs >= FOES.hauler.fromRun;
}

/** Send in the next wave. */
export function startWave() {
  leg.wave++;

  if (bossWave(leg.wave)) {
    leg.boss = spawnFoe('hauler');
    emit('foe:spawn', { kind: 'hauler' });
    for (let i = 0; i < FOES.hauler.escorts; i++) {
      spawnFoe('stinger');
      emit('foe:spawn', { kind: 'stinger' });
    }
    leg.total = 1 + FOES.hauler.escorts;
  } else {
    const n = LEG.waveSizeBase + leg.wave;
    // Grabbers get commoner as the leg runs on, so the last waves are the
    // ones that come for the hold rather than the hull.
    const grabWeight = FOES.grabber.weight +
      Math.max(0, leg.wave - FOES.grabber.fromWave) * FOES.grabber.weightPerWave;

    for (let i = 0; i < n; i++) {
      const grabber = leg.wave >= FOES.grabber.fromWave && Math.random() < grabWeight;
      const kind = grabber ? 'grabber' : 'stinger';
      spawnFoe(kind);
      emit('foe:spawn', { kind });
    }
    leg.total = n;
  }

  leg.alive = leg.total;
  leg.active = true;
  emit('wave:start', {
    wave: leg.wave,
    total: leg.total,
    last: leg.wave >= leg.maxWaves,
    boss: !!leg.boss
  });
}

/**
 * Called whenever the live hostile count reaches zero.
 * Guarded, because several code paths can be the one that finishes a wave.
 */
export function waveCleared() {
  if (!leg || !leg.active) return;
  leg.active = false;
  leg.alive = 0;
  leg.boss = null;

  // Each cleared wave pulls the next one in closer, so the leg builds instead
  // of running at one pitch the whole way.
  leg.gap = Math.max(LEG.waveGapMin, LEG.waveGap - leg.wave * LEG.waveGapStep);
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
