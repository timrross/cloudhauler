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

import { Vector3 } from 'three';
import { LEG, FOES, ABORT, ORE_KEYS, ORE, GOOD_NAME, PLACES } from '../data.js';
import { S, leadMission } from '../state.js';
import { emit } from '../bus.js';
import { clearWorld, spawnFoe } from '../scene/entities.js';
import { saveGame } from '../save.js';
import { rollJobs, countDelivery, bestRound } from '../economy.js';
import { oreTotal } from '../state.js';
import { berthOf, setOrigin, origin } from './places.js';
import { windTo, followWind } from './air.js';
import { shipPos, faceShip } from './pose.js';
import { bearingOf } from './nav.js';

/**
 * @typedef {Object} Leg
 * @property {number} t          elapsed seconds
 * @property {string} from       the station she cast off from
 * @property {string|null} course the station she is steering for, or null for
 *   nowhere in particular. Change it with `setCourse`, never by hand.
 * @property {import('three').Vector3|null} dest  where that is, in the world, or null
 * @property {number} toGo       how far away it is, units. Infinity with no course.
 * @property {number} startToGo  how far it was when the course was set
 * @property {string} near       the station she is nearest, whatever her course
 * @property {number} nearGap    and how far off that is, units
 * @property {boolean} away      has she got clear of the berth she left
 * @property {string|null} arrived the station whose berth she has reached
 * @property {boolean} towed     did the pilot call for a tow
 * @property {number} wave       waves started so far
 * @property {number} danger     how far into drifter country she is, 0 to 1
 * @property {string} country    and which, empty in open sky
 * @property {number} wind       how much of a river of wind has hold of her, 0 to 1
 * @property {string} river      and which one is nearest
 * @property {number} pressure   0 where the deep starts to bite, 1 at its worst, below nought above it
 * @property {number} creak      seconds to the next plate the pressure takes
 * @property {boolean} hadBoss   has a barge come out this trip
 * @property {boolean} bargeAbout is one in sight on a road of its own, see sights.js
 * @property {string} raid       what brought these hostiles, if it was not the clock: trap | rescue | barge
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
 * @property {number} holdFullCool seconds before HOLD FULL is worth saying again
 * @property {boolean} holdWasFull was the hold full last time a chunk was shot
 * @property {boolean} rockWarned has the chunk hazard been called out this leg
 * @property {import('three').Group|null} boss the barge, while one is up
 * @property {boolean} bossReady is the barge close enough to see and name
 */

/** @type {Leg|null} */
export let leg = null;

/** @returns {Leg|null} */
export function currentLeg() { return leg; }

/**
 * Begin a leg from wherever she is moored.
 *
 * With a course set she casts off already facing it. Without one she is just
 * going out to have a look, which is allowed: there is always something to
 * mine, and every berth on the planet will take her.
 */
export function startLeg() {
  setOrigin(S.at);
  leg = {
    t: 0,
    from: S.at,
    course: null,
    dest: null,
    /** where to steer for just now: the dock, or the next bend of the wind that leads to it */
    aim: null,
    via: null,
    toGo: Infinity,
    startToGo: 0,
    near: S.at,
    nearGap: 0,
    away: false,
    arrived: null,
    /** leg.t at which she first reached that berth, or -1 while still out. */
    arrivedAt: -1,
    towed: false,
    /** seconds before another bump on a dock is told. See DOCK.solid. */
    dockGrace: 0,
    /** The ore pocket the field is currently laying down, and where it is. */
    pocketOre: null,
    pocketLeft: 0,
    pocketAt: new Vector3(),
    wave: 0,
    danger: 0,
    country: '',
    wind: 0,
    river: '',
    pressure: -1,
    creak: 0,
    hadBoss: false,
    bargeAbout: false,
    raid: '',
    /** have the wind, and the deep, been called out, so each is said once a visit */
    riding: false,
    slack: 0,
    deep: false,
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
    /** seconds before another bolt or ram can bite. See SHIP.hitGrace. */
    hitGrace: 0,
    holdFullCool: 0,
    holdWasFull: false,
    rockWarned: false,
    boss: null,
    bossReady: false
  };
  clearWorld();
  if (S.course === S.at) S.course = null;
  setCourse(S.course, S.byWind);
  if (leg.aim) faceShip(bearingOf(leg.aim.x, leg.aim.z));
  S.stats.legsFlown++;
  emit('leg:start', { mission: leadMission(), station: leg.course, from: leg.from });
}

/**
 * Steer for a station, or for nowhere in particular.
 *
 * Works on the deck and in the air. It only moves the marker and the figures
 * that go with it: nothing turns her but the pilot.
 *
 * @param {string|null} name
 * @returns {boolean} is that now the course
 */
export function setCourse(name, byWind = false) {
  if (name && !PLACES[name]) return false;
  // Moored there already, so there is nothing to steer for.
  if (name && !leg && name === S.at) return false;
  const changed = S.course !== (name || null) || S.byWind !== !!(name && byWind);
  S.course = name || null;
  S.byWind = !!(name && byWind);
  if (leg) {
    leg.course = S.course;
    leg.dest = name ? berthOf(name) : null;
    leg.toGo = leg.dest ? shipPos.distanceTo(leg.dest) : Infinity;
    leg.startToGo = leg.dest ? leg.toGo : 0;
    leg.via = S.byWind ? wayByWind(name) : null;
    aimLeg();
  }
  if (changed) emit('course:set', { station: S.course, flying: !!leg });
  return true;
}

/** The wind to be shown the way by, from where she is now. Null if none would help. */
function wayByWind(name) {
  const by = windTo({ x: shipPos.x + origin.x, y: shipPos.y + origin.y, z: shipPos.z + origin.z }, name);
  return by && { name: by.name, points: by.points, at: 0, on: false };
}

const _bend = new Vector3();

/** Work out where to steer for. Every frame, and whenever the course is changed. */
export function aimLeg() {
  leg.aim = leg.dest;
  if (!leg.via || !leg.dest) return;
  let to = followWind(leg.via, _bend.copy(shipPos).add(origin));
  // Blown off it or gone to look at something. There may be another way in.
  if (to === 'lost') {
    leg.via = wayByWind(leg.course);
    if (leg.via) to = leg.via.points[0];
  }
  if (typeof to === 'string') {
    if (to === 'off') emit('wind:off', { station: leg.course });
    leg.via = null;
    S.byWind = false;
    return;
  }
  leg.aim = _bend.copy(to).sub(origin);
}

/**
 * Is this the wave where a barge comes out of the cloud.
 *
 * Gated on deliveries flown, not on hull or gun level, so a child's first
 * couple of runs are the game they were taught and the boss is something they
 * grow into rather than a wall on run one.
 *
 * Also gated on there being room to go after it. A barge is a thing to hunt
 * and it takes a while, and one that turned up on the dock's doorstep would
 * be announced and then moored past. With too little of the run left it is
 * simply not a barge wave, and the player gets an ordinary one instead.
 *
 * @returns {boolean}
 */
function bossWave() {
  if (leg.hadBoss || leg.bargeAbout || leg.danger < 0.5) return false;
  if (S.runs < FOES.barge.fromRun) return false;
  // And only now and then. See FOES.barge.chance.
  if (Math.random() >= FOES.barge.chance) return false;
  // Enough ground left that the fight is not happening on the dock's doorstep.
  // Measured in distance, because a hovering pilot has all the time they like.
  return leg.toGo >= FOES.barge.minRunway;
}

/** Send in the next wave. */
export function startWave() {
  leg.wave++;

  if (bossWave()) {
    leg.boss = spawnFoe('barge');
    leg.bossReady = false;
    leg.hadBoss = true;
    emit('foe:spawn', { kind: 'barge' });
    // Its escort casts off from the barge itself, so the drifters of this
    // wave come from somewhere a pilot can see.
    for (let i = 0; i < FOES.barge.escorts; i++) {
      spawnFoe('stinger', leg.boss.position, leg.boss.userData.vel);
      emit('foe:spawn', { kind: 'stinger' });
    }
    leg.total = 1 + FOES.barge.escorts;
  } else {
    // Few in open sky, and more the further into drifter country she is.
    const n = LEG.waveSizeBase + Math.round(leg.danger * LEG.waveSizeWild + Math.random() * 0.98);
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
  // Kept at zero rather than left running negative, so anything reading it
  // between waves sees a sane number.
  leg.countdown = 0;
  emit('wave:start', {
    wave: leg.wave,
    total: leg.total,
    boss: !!leg.boss
  });
}

/**
 * Hostiles that were already out there have turned on her. They are counted
 * in with whatever wave is up, or are a wave of their own.
 * @param {number} n how many
 * @param {'trap'|'rescue'|'barge'} raid what she has walked into
 */
export function joinWave(n, raid) {
  if (!leg || n <= 0) return;
  if (leg.active) { leg.alive += n; leg.total += n; }
  else {
    leg.alive = leg.total = n;
    leg.active = true;
    leg.countdown = 0;
    leg.raid = raid;
  }
  emit('wave:start', { wave: leg.wave, total: leg.total, boss: raid === 'barge', raid });
}

/**
 * Called whenever the live hostile count reaches zero.
 * Guarded, because several code paths can be the one that finishes a wave.
 */
export function waveCleared() {
  if (!leg || !leg.active) return;
  leg.active = false;
  leg.alive = 0;
  leg.raid = '';
  leg.boss = null;
  leg.bossReady = false;

  // Each cleared wave pulls the next one in closer, so the leg builds instead
  // of running at one pitch the whole way.
  leg.gap = Math.max(LEG.waveGapMin, LEG.waveGap - leg.wave * LEG.waveGapStep);
  leg.countdown = leg.gap;

  // `last` is whether that is the end of it for now: it is in open sky, and
  // in drifter country it is not.
  emit('wave:clear', { wave: leg.wave, last: leg.danger < 0.5 });
}

/**
 * Sign for every contract bound for the dock she is moored at that she has the
 * crates for. The one place a contract is ever paid, whether she has just come
 * alongside or finished the crates on the deck after she did.
 *
 * The board is not touched: what is on it is this dock's until she moors at
 * another. Except when it is bare, because a dock with no work is a dead end.
 *
 * @returns {Array<{good:string, qty:number, pay:number, station:string}>} what was paid for
 */
export function deliverHere() {
  const paid = [];
  for (let i = 0; i < S.missions.length; i++) {
    const m = S.missions[i];
    if (m.station !== S.at || S.goods[m.good] < m.qty) continue;
    S.goods[m.good] -= m.qty;
    S.scrip += m.pay;
    S.runs++;
    S.missions.splice(i--, 1);
    paid.push(m);
    emit('deliver', { good: m.good, qty: m.qty, pay: m.pay, station: m.station });
    countDelivery(m.station);
  }
  if (paid.length && !S.jobs.length) rollJobs();
  return paid;
}

/** Where she will most likely want to go next: the first stop on the quickest way round her contracts. */
function nextCourse() {
  const bound = S.missions.map(m => m.station).filter((n, i, all) => n !== S.at && all.indexOf(n) === i);
  return bestRound(bound).order[0] || null;
}

/** How her open contracts stand, for the ledger. */
function openContracts() {
  const n = S.missions.length;
  return n ? n + ' still open' : 'none';
}

/**
 * Finish the leg.
 *
 * She ends up MOORED somewhere, always: at the berth she reached, or, if she
 * was towed or came apart, back at the one she left. Never at the berth she
 * was making for, or being shot down would be a way of getting there.
 *
 * @param {boolean} crashed hull reached zero, or she was towed
 * @returns {{crashed:boolean, rows:Array, delivered:boolean, pay:number}}
 */
export function endLeg(crashed) {
  const rows = [];
  let delivered = false;
  let pay = 0;

  /*
   * TOWED is not the same as ABORTED, even though both end a trip back where
   * it began. Aborting is a hull emergency, and ore goes over the side to keep
   * her in the air. A tow is a pilot who has seen enough and wants to go home,
   * so it keeps the hold and keeps the hull. The way back is the whole of the
   * price, and that is enough of one.
   */
  const towed = !!(leg && leg.towed);
  const home = leg ? leg.from : S.at;
  S.at = (crashed ? home : (leg && (leg.arrived || leg.course))) || home;
  const fresh = S.visited.indexOf(S.at) < 0;
  if (fresh) S.visited.push(S.at);

  if (towed) {
    rows.push(['<span class="stamp">TOWED IN</span>', '']);
    rows.push(['Back at', S.at]);
    rows.push(['Ore kept aboard', oreTotal() + ' / ' + S.hold]);
    rows.push(['Hull', S.hull + ' / ' + S.hullMax]);
    rows.push(['Contracts', openContracts()]);
  } else if (crashed) {
    S.stats.aborts++;
    const lost = {};
    for (let i = 0; i < ORE_KEYS.length; i++) {
      const key = ORE_KEYS[i];
      const l = Math.floor(S.ore[key] * ABORT.oreLossFraction);
      S.ore[key] -= l;
      if (l > 0) lost[key] = l;
    }
    // Clamped to the maximum as well as floored. The floor is in plates, not
    // a fraction, so a ship whose hull maximum is ever smaller than the floor
    // would otherwise limp home with more hull than it can physically hold.
    S.hull = Math.min(S.hullMax,
      Math.max(ABORT.hullFloor, Math.round(S.hullMax * ABORT.hullFraction)));

    const lostKeys = Object.keys(lost);
    rows.push(['<span class="stamp">RUN ABORTED</span>', '']);
    rows.push(['Ore jettisoned to stay airborne',
      lostKeys.length ? lostKeys.map(k => lost[k] + ' ' + ORE[k].name).join(', ') : 'none']);
    rows.push(['Patched hull', S.hull + ' / ' + S.hullMax]);
    rows.push(['Contracts', openContracts()]);
  } else {
    if (S.at !== home) rollJobs();
    const paid = deliverHere();
    delivered = paid.length > 0;
    for (const m of paid) {
      pay += m.pay;
      rows.push(['Delivered ' + m.qty + ' × ' + GOOD_NAME[m.good], '+' + m.pay + ' scrip']);
    }
    let elsewhere = 0;
    for (const m of S.missions) {
      if (m.station !== S.at) { elsewhere++; continue; }
      rows.push(['<span class="stamp soft">NO CRATES YET</span>', '']);
      rows.push(['This dock is waiting for', (m.qty - S.goods[m.good]) + ' × ' + GOOD_NAME[m.good]]);
      rows.push(['What to do', 'Make it on the deck and hand it over.']);
    }
    if (elsewhere) rows.push(['Bound for other docks', elsewhere + (elsewhere === 1 ? ' contract' : ' contracts')]);
    rows.push(['Ore in the hold', oreTotal() + ' / ' + S.hold]);
    rows.push(['Hull', S.hull + ' / ' + S.hullMax]);
  }

  const result = {
    crashed, rows, delivered, pay, towed,
    /** where she is moored now, and whether that is for the first time */
    station: S.at,
    fresh,
    // So the arrival screen can title the trip honestly. "Arrived empty" over
    // a ledger that says the hold is full is not honest.
    oreAboard: oreTotal()
  };

  S.course = nextCourse();
  S.byWind = false;

  // The scene is staged round the berth she is at now.
  setOrigin(S.at);
  leg = null;
  clearWorld();
  emit('leg:end', result);
  saveGame();
  return result;
}
