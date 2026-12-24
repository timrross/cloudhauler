/**
 * Flight school. The first run teaching layer.
 *
 * Design rules, in priority order:
 *  1. A ten year old reads nothing. One instruction at a time, in the moment
 *     it is needed, and never a wall of text.
 *  2. Nothing blocks play. The card is an overlay with no pointer capture,
 *     the game keeps running underneath it.
 *  3. A lesson clears when the player actually does the thing, and only then
 *     does it pay out a well done line. An instruction that times out leaves
 *     quietly and comes back later, it never congratulates anyone.
 *  4. It is skippable, it never replays once the loop has been taught, and an
 *     adult can put it back with one button on the deck.
 *
 * Lessons are data, see LESSONS below. Other modules can add their own with
 * `addLesson()` or by emitting `tutorial:add` on the bus, which is how a new
 * part of the ship could teach itself without this file knowing it exists.
 *
 * Timing discipline, because this is a state machine and not a race:
 *  - exactly one lesson timer exists, `hold()` is the only thing that sets it
 *    and it always clears the previous one first.
 *  - every timer callback re-checks that the lesson it was started for is
 *    still the current one, so a stray timer can never act on its successor.
 *  - every lesson has a hard expiry, so nothing queued behind an instruction
 *    the player cannot do can ever starve.
 *
 * Everything here subscribes defensively. Payload fields are read through
 * guards, because gameplay events are still growing and a missing field must
 * never take the game down.
 */

import { TUTORIAL, CAMERA, SHIP, CLICK_GUARD_SEC, GOOD_NAME } from '../data.js';
import { S, missionReady, leadMission } from '../state.js';
import { on, emit } from '../bus.js';
import { saveGame } from '../save.js';
import { recipeById, canCraft } from '../economy.js';
import { workshopState, PATCH_ROW } from '../workshop-rows.js';
import { currentLeg } from '../flight/leg.js';
import { nav } from '../flight/nav.js';
import { viewBlend } from '../scene/camera.js';
import { isWorkshopOpen, workshopRowId } from './workshop.js';
import { $ } from './screens.js';

/* ============================================================
   THE LESSONS
   ============================================================ */

/**
 * @typedef {Object} Lesson
 * @property {string} id                        unique, also the seen key
 * @property {'dock'|'flight'|'arrival'} where  which mode it belongs to
 * @property {string|function(Object):string} text     the instruction
 * @property {string|function(Object):string} [touch]  instruction on a touch screen
 * @property {string[]|function():string[]} [keys]     key caps drawn under the text
 * @property {string|function():string} [anchor]       element id to ring
 * @property {function():boolean} [gate]        is it worth teaching right now
 * @property {string[]} [doneOn]                bus events that complete it
 * @property {function(Object):boolean} [doneWhen]   extra test on the payload
 * @property {'steer'|'throttle'|'fire'|'look'} [doneOnInput]   completed by the hands
 * @property {string[]} [armOn]                 bus events that push it in front
 * @property {function(Object):boolean} [armWhen]    extra test before arming
 * @property {boolean} [armOnly]                never queued, only armed
 * @property {boolean} [urgent]                 may cut a well done beat short
 * @property {boolean} [advisory]               nothing to do, it just dwells
 * @property {string|function(Object):string} [reward]  paid out only when earned
 * @property {boolean} [finishes]               completing it ends the tutorial
 */

/** @type {Lesson[]} */
const LESSONS = [
  /* ---------- the deck ---------- */
  {
    id: 'takejob',
    where: 'dock',
    text: 'Take a job, or pick any dock on the chart.',
    anchor: 'card_jobs',
    gate: () => !leadMission(),
    // Either is an answer. She may cast off with a job, with a course, or with
    // neither, so nothing after this may count on there being a contract.
    doneOn: ['ui:job', 'course:set'],
    // Taking a job sets the course too, and says so first. The job is the news.
    doneWhen: p => p.job ? true : !!p.station && !leadMission(),
    reward: ctx => ctx.event === 'ui:job' ? 'Signed, and your course is set. You can hold three.' : 'Course set.'
  },
  {
    id: 'craft',
    where: 'dock',
    text: () => craftLine(),
    anchor: 'card_craft',
    gate: () => !!thisJob() && !jobReady() && missionCraftable(),
    doneOn: ['ui:craft'],
    // Only the contract's own good counts, and a contract can want three of
    // them, so keep asking until the hold is right or the ore runs out.
    doneWhen: p => isMissionCraft(p) && (jobReady() || !missionCraftable()),
    reward: () => dueHere() ? 'Made. Now hand it over.' : jobReady() ? 'Cargo ready for the run.' : 'Ore in, cargo out.'
  },
  {
    id: 'needore',
    where: 'dock',
    text: 'No ore for that yet. Cast off and mine some.',
    anchor: 'd_castoff',
    gate: () => !!thisJob() && !jobReady() && !missionCraftable(),
    doneOn: ['mode'],
    doneWhen: p => !!p && p.to === 'flight'
  },
  {
    id: 'castoff',
    where: 'dock',
    text: () => S.course ? 'Cast off for ' + S.course + ' when you are ready.' : 'Cast off and see what is out there.',
    anchor: 'd_castoff',
    gate: () => !leadMission() || (jobReady() && !dueHere()),
    // The chart is under `doneOn` so the line is rewritten if she changes her
    // mind. Only leaving answers it.
    doneOn: ['mode', 'course:set'],
    doneWhen: p => !!p && p.to === 'flight'
  },
  {
    id: 'handover',
    where: 'dock',
    text: 'This is the dock that wants your cargo. Hand it over.',
    anchor: 'card_jobs',
    gate: () => dueHere(),
    // She may well make the last of the crates here, long after the card that
    // would have said this had its turn.
    armOn: ['ui:craft'],
    armWhen: () => dueHere(),
    doneOn: ['deliver'],
    reward: 'Signed for and paid. That is the whole job.',
    finishes: true
  },

  /* ---------- the teaching leg ---------- */
  {
    id: 'steer',
    where: 'flight',
    text: 'Hold the up arrow for ahead. She is heavy, so give her a moment.',
    touch: 'Hold a finger on the glass for ahead, and drag to steer.',
    keys: ['\u25B2'],
    doneOnInput: 'throttle',
    reward: 'Under way.'
  },
  {
    id: 'steerturn',
    where: 'flight',
    text: 'A and D to steer. W and S to climb and dive. Down arrow to slow her down.',
    touch: 'Drag anywhere to steer.',
    keys: ['A', 'D'],
    doneOnInput: 'steer',
    reward: 'That is flying.'
  },
  {
    id: 'letgo',
    where: 'flight',
    text: 'Let go and she points at your dock.',
    // Only while it is true: she tips her own nose up or down to a dock that is
    // more or less ahead of her, and turning round to one is the pilot's job.
    gate: () => nav.hasDest && Math.abs(nav.dockOff) < SHIP.trimAhead,
    advisory: true
  },
  {
    id: 'shoot',
    where: 'flight',
    text: 'Point at a rock and hold the right mouse button, or F. The beam cuts the ore out.',
    touch: 'Line up a rock. Your mining beam works by itself.',
    keys: ['F'],
    // A full hold still means they found one, and it is the only other event
    // a beamed rock can produce, so it must not be able to strand the lesson.
    doneOn: ['rock:mine', 'hold:full'],
    // The one warning that has to land, delivered the moment it makes sense.
    reward: ctx => ctx.event === 'hold:full'
      ? 'Hold is full. Rocks still dent you, so do not ram them.'
      : 'Ore in the hold. Never ram a rock, it dents the hull.'
  },
  {
    id: 'chart',
    where: 'flight',
    text: 'Press M for the chart. You can change course any time.',
    touch: 'Tap CHART. You can change course any time.',
    keys: ['M'],
    anchor: 'chartbtn',
    // On the way out of it, because the card waits while the chart is up.
    doneOn: ['chart:toggle'],
    doneWhen: p => !p.open,
    reward: 'Go where you like.'
  },
  {
    id: 'look',
    where: 'flight',
    text: () => S.view === 'cockpit' ? 'Move the mouse to look around. The gun fires where you look.' : 'Move the mouse to look all round her.',
    gate: () => !isTouch(),
    doneOnInput: 'look',
    reward: 'Eyes everywhere.'
  },
  {
    id: 'view',
    where: 'flight',
    text: 'Press C to fly from outside the ship.',
    touch: 'Tap VIEW to fly from outside the ship.',
    keys: ['C'],
    anchor: 'viewbtn',
    doneOn: ['view:toggle'],
    reward: () => isTouch() ? 'Press it again any time.' : 'The mouse looks all round her. R looks ahead again.'
  },

  /* ---------- barge ins, armed by the world ---------- */
  {
    id: 'ram',
    where: 'flight',
    armOnly: true,
    urgent: true,
    armOn: ['rock:crash'],
    text: 'Rocks bite. Mine them, do not fly into them.',
    anchor: 'hullgauge',
    advisory: true
  },
  {
    id: 'wave',
    where: 'flight',
    armOnly: true,
    urgent: true,
    armOn: ['wave:warn', 'wave:start'],
    text: 'Drifters. Shoot them before they reach you.',
    doneOn: ['foe:die', 'wave:clear'],
    // Nothing shot down is nothing to cheer about, so the wave clearing on its
    // own retires the lesson in silence.
    reward: ctx => ctx.event === 'foe:die' ? 'Down it goes.' : ''
  },
  {
    id: 'grab',
    where: 'flight',
    armOnly: true,
    urgent: true,
    armOn: ['grabber:latch', 'grabber:steal'],
    text: ctx => ctx.event === 'grabber:latch'
      ? 'It has hold of your cargo. Shoot it off.'
      : 'Purple drifters rob the hold. Shoot those first.',
    doneOn: ['grabber:shakeoff', 'grabber:steal', 'foe:die', 'wave:clear'],
    reward: ctx => ctx.event === 'grabber:shakeoff' ? 'Saved it.' : ''
  },
  {
    id: 'runin',
    where: 'flight',
    armOnly: true,
    armOn: ['wave:clear'],
    armWhen: p => !!(p && p.last),
    text: () => 'That is them gone for now. ' + (S.course ? 'On to ' + S.course + '.' : 'Any dock will take you in.'),
    advisory: true
  },

  /* ---------- the workshop, once there is a reason to open it ---------- */

  /*
   * Two steps, one at a time. Shut, the lesson says to open it and rings the
   * chip. Open, it names the one key that will work right now and rings that
   * row. The panel opening or closing is listed under `doneOn` only so that
   * the card is rewritten when it happens: `doneWhen` turns it down as an
   * answer, and the engine restates an instruction it has not finished with.
   */
  {
    id: 'bench',
    where: 'flight',
    armOnly: true,
    // The moment a row would actually build something, and not before.
    armOn: ['rock:mine'],
    armWhen: () => benchUseful(),
    gate: () => benchUseful(),
    text: () => isWorkshopOpen() ? buildLine(false) : 'Press E to open the workshop. You can build cargo in the air.',
    touch: () => isWorkshopOpen() ? buildLine(true) : 'Tap WORKSHOP. You can build cargo in the air.',
    keys: () => isWorkshopOpen() ? rowKeys(readyCraftRow()) : ['E'],
    anchor: () => isWorkshopOpen() ? rowAnchor(readyCraftRow()) : 'workchip',
    doneOn: ['ui:craft', 'workshop:toggle'],
    doneWhen: p => !isToggle(p) && (!p || p.where !== 'deck'),
    reward: 'Built in the air. No need to wait for the deck.'
  },
  {
    id: 'repairbay',
    where: 'flight',
    armOnly: true,
    armOn: ['ship:damage'],
    armWhen: p => hurtEnough(p) && patchAvailable(),
    gate: () => patchAvailable(),
    text: () => isWorkshopOpen()
      ? 'Press ' + patchRow().key + ' to patch the hull. It costs ferrite.'
      : 'The hull is hurt. Press E to open the workshop.',
    touch: () => isWorkshopOpen()
      ? 'Tap the patch row to mend the hull. It costs ferrite.'
      : 'The hull is hurt. Tap WORKSHOP.',
    keys: () => isWorkshopOpen() ? rowKeys(patchRow()) : ['E'],
    anchor: () => isWorkshopOpen() ? rowAnchor(patchRow()) : 'workchip',
    doneOn: ['ship:patch', 'workshop:toggle'],
    doneWhen: p => !isToggle(p),
    reward: 'Patched. Ore well spent.'
  }

  /*
   * There is no card on the ledger. It is the payday, it is all words already,
   * and a card there covered the pay and the way on. The first money she makes
   * ends the training, and ui/arrival.js says so in the ledger itself.
   */
];

/**
 * THINGS MET FOR THE FIRST TIME: a wind, drifter country and the deep.
 *
 * Not part of the training. That is over in three trips, and she may not find
 * any of these for ten. Each gets the card once in the life of a logbook, the
 * first time she is really in it and nobody is shooting at her, and there is
 * nothing to press and nothing to answer. `S.met` is the ones she has had.
 *
 * `still` is whether she is in it now, asked again right up to the moment the
 * card goes up.
 * @type {Array<Lesson & {first:boolean, on:string, still:function(Object):boolean}>}
 */
const FIRSTS = [
  {
    id: 'deep', on: 'deep:in', still: leg => leg.deep,
    text: 'The deep is thick with rock, but it squeezes the hull. Climb before the bar turns red.'
  },
  {
    id: 'country', on: 'country:in', still: leg => leg.country !== '',
    text: 'This is drifter country. More drifters, but a lot more rock to mine. It is on your chart.'
  },
  {
    id: 'wind', on: 'wind:in', still: leg => leg.riding,
    text: 'You are riding a wind. Stay in it and it carries you nearly twice as fast, for nothing.'
  }
].map(f => Object.assign(f, {
  where: 'flight', armOnly: true, advisory: true, first: true,
  gate: () => { const leg = currentLeg(); return !!leg && f.still(leg) && quiet(leg); }
}));

/** Is there time to read a card: nobody about, nobody nearly here, and not mooring. */
function quiet(leg) {
  return !leg.active && leg.countdown > TUTORIAL.firstQuiet && leg.arrivedAt < 0;
}

/* ---------- lesson helpers ---------- */

/**
 * The workshop instruction, counted down to what is actually still missing.
 * "Make 2 more lamp coils" beats "craft the required goods".
 */
function craftLine() {
  const job = thisJob();
  if (!job) return 'Make the cargo in the workshop.';
  const name = (GOOD_NAME[job.good] || 'cargo').toLowerCase();
  const need = Math.max(1, job.qty - (S.goods[job.good] || 0));
  return need > 1
    ? 'Make ' + need + ' more ' + name + 's in the workshop.'
    : 'Make a ' + name + ' in the workshop.';
}

/**
 * The one contract a card on the deck is about. With three in the book there
 * is still only one instruction at a time: what this dock wants, if it wants
 * something she has not made yet, and otherwise the one she is steering for.
 */
function thisJob() {
  return S.missions.find(m => m.station === S.at && !missionReady(m)) || leadMission();
}

/** Are the crates for that one aboard. */
function jobReady() { return missionReady(thisJob()); }

/** Was that craft the one the contract asked for. */
function isMissionCraft(p) {
  return !!p && S.missions.some(m => m.good === p.id);
}

/** Has she the crates for any contract that is bound for the dock she is at. */
function dueHere() {
  return S.missions.some(m => m.station === S.at && missionReady(m));
}

/** Can that contract's good be crafted with the ore aboard. */
function missionCraftable() {
  if (!thisJob() || jobReady()) return false;
  const r = recipeById(thisJob().good);
  return !!r && !!safe(() => canCraft(r), false);
}

/*
 * The workshop lessons read the same rows the panel draws, so the key the
 * card names is the key that is lit, whatever the contract has put on top.
 */

/** @returns {Array<Object>} the workshop's rows, or none if it cannot say */
function workRows() {
  const ws = safe(workshopState, null);
  return ws && Array.isArray(ws.rows) ? ws.rows : [];
}

/** The first recipe that would build right now. The contract's, if it can. */
function readyCraftRow() {
  const rows = workRows();
  for (let i = 0; i < rows.length; i++) if (rows[i].kind === 'craft' && rows[i].ready) return rows[i];
  return null;
}

/** The hull patch row, ready or not. */
function patchRow() {
  const rows = workRows();
  for (let i = 0; i < rows.length; i++) if (rows[i].id === PATCH_ROW) return rows[i];
  return { key: '4', ready: false };
}

/** Would opening the workshop let her build anything at all. */
function benchUseful() {
  return !!readyCraftRow();
}

/** Is a patch legal right now: hurt, a kit left, and the ferrite to pay for it. */
function patchAvailable() {
  return patchRow().ready === true;
}

/** "Press 1 to build a lamp coil." With the panel open, name the lit key. */
function buildLine(touch) {
  const row = readyCraftRow();
  // The ore can go between the lesson arming and the panel opening, to a
  // grabber or to a patch, and then there is no key worth naming.
  if (!row) return 'Mine more rocks. A row lights up when you can build it.';
  const what = 'a ' + String(row.name).toLowerCase();
  return touch ? 'Tap the lit row to build ' + what + '.' : 'Press ' + row.key + ' to build ' + what + '.';
}

/** The key cap for a row, or none when there is no row to press. */
function rowKeys(row) {
  return row ? [row.key] : [];
}

/** The element to ring for a row: the row itself, or the chip if it has gone. */
function rowAnchor(row) {
  return row ? workshopRowId(Number(row.key) - 1) : 'workchip';
}

/** Was that payload the panel opening or closing, rather than work being done. */
function isToggle(p) {
  return !!p && typeof p.open === 'boolean';
}

/** Is the ship hurt enough to be worth spending ore on. */
function hurtEnough(p) {
  const max = p && Number(p.hullMax) > 0 ? Number(p.hullMax) : S.hullMax;
  const hull = p && Number.isFinite(Number(p.hull)) ? Number(p.hull) : S.hull;
  if (!(max > 0)) return false;
  return hull / max <= TUTORIAL.repairHintAt;
}

/** Call something that belongs to another module without ever throwing. */
function safe(fn, fallback) {
  try {
    const v = fn();
    return v === undefined ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

/* ============================================================
   ENGINE
   ============================================================ */

/** Lessons finished with, this run through. Cleared on reset. */
const seen = new Set();
/** How many times an instruction has timed out unanswered. @type {Map<string,number>} */
const tries = new Map();
/** How many times each has been put up at all. @type {Map<string,number>} */
const shows = new Map();
/** Arming context waiting for a lesson that had to be queued. @type {Map<string,Object>} */
const pending = new Map();

/** Has a contract actually been paid out since the training started. */
let delivered = false;

/** @type {Lesson[]} */
let queue = [];
/** @type {Lesson|null} */
let current = null;
/** Event name and payload that put the current lesson on screen. */
let currentCtx = emptyCtx();
/** 'idle' while nothing is up, 'showing' during an instruction, 'reward' after. */
let phase = 'idle';

/** The one and only lesson timer. Set by hold(), cleared by hold() and stop(). */
let stepTimer = null;
/** What that timer is counting down to, and the same again while the chart is up. */
let holding = null;
let waiting = null;

let mode = 'title';
let wired = false;
/** Live only while there is something to teach, torn down when there is not. */
let teachWired = false;
/** Unsubscribes that live for the page: the mode event and the deck button. */
const permanentOff = [];
/** Unsubscribes dropped the moment there is nothing left to teach. */
let teachOff = [];
let teachAbort = null;

/** A reset or ?tutorial overrides the "already flown this much" guard. */
let forcedSession = false;
let urlChecked = false;

const MS = 1000;

function emptyCtx() { return { event: '', payload: {} }; }

/* ---------- public ---------- */

export const Tutorial = {
  init,
  reset,
  skip,
  addLesson,
  isActive,
  /** @returns {boolean} is the tutorial currently teaching */
  get active() { return teaching(); }
};

/**
 * Is the training still running. Other presentation code leans on this: the
 * flat HUD gauges stay up while it is true, because a lesson points at one.
 * @returns {boolean}
 */
export function isActive() { return teaching(); }

export default Tutorial;

/* ---------- the flat gauges ---------- */

/**
 * Show or stow the flat HUD gauges.
 *
 * In the cockpit the brass console IS the instrument. A second flat copy of it
 * in the corner tells the player the real one is decoration, so it goes away.
 * In chase view there is no console to read, so it stays. In the cabin it
 * comes back only for the one lesson that rings the hull dial, because the
 * rest of the time it is lying over the real ones.
 */
function syncGauges() {
  const el = document.querySelector('.gauges');
  if (!el) return;
  const cabin = viewBlend() >= 0.85;
  el.classList.toggle('stowed', cabin && !(ringAnchor && el.contains($(ringAnchor))));
  // And the ore lies down out of the way of the speed dial. See style.css.
  const side = $('sidecol');
  if (side) side.classList.toggle('cabin', cabin);
  // The compass goes the same way for the same reason: the cabin has its own
  // on the glass. No lesson points at it, so it does not wait for the training.
  const compass = document.getElementById('compass');
  if (compass) compass.classList.toggle('stowed', viewBlend() >= 0.85);
}

/** Pending settle check, so a rapid double toggle does not stack timers. */
let gaugeTimer = null;

/**
 * Re-check once the camera has finished moving.
 *
 * `view:toggle` fires at the START of the blend, when viewBlend() still reads
 * the view we are leaving, so a single sync here would always be one toggle
 * behind. Sync now for the case that needs no blend, then again after the
 * camera has settled.
 */
function scheduleGaugeSync() {
  syncGauges();
  clearTimeout(gaugeTimer);
  gaugeTimer = setTimeout(syncGauges, CAMERA.switchBlend * 1000 + 60);
}

/**
 * Wire the tutorial. Called once at boot, before the first mode change.
 *
 * Only two light listeners live for the life of the page: the mode event and
 * the deck button. Everything else is wired when there is something to teach
 * and torn down again when there is not.
 */
export function init() {
  if (wired) return;
  wired = true;

  cacheDom();
  wireControls();
  wireTitleTrainer();
  syncTouchClass();

  permanentOff.push(on('mode', onMode));
  permanentOff.push(on('tutorial:add', p => { if (p && p.lesson) addLesson(p.lesson); }));
  // The flat gauge rule outlives the training, so it is wired for the page.
  permanentOff.push(on('view:toggle', scheduleGaugeSync));
  permanentOff.push(on('leg:start', scheduleGaugeSync));
  permanentOff.push(on('chart:toggle', onChart));
  for (let i = 0; i < FIRSTS.length; i++) permanentOff.push(on(FIRSTS[i].on, () => meet(FIRSTS[i])));
  permanentOff.push(on('wave:start', clearForAFight));
  syncGauges();
}

/**
 * Put the training back. Used by the deck button, the console and ?tutorial.
 *
 * Clears the "already flown this much" guard for the session, otherwise the
 * one player who asks for this, an adult testing repeatedly, is the one player
 * it would refuse.
 */
export function reset() {
  forcedSession = true;
  S.tutorialDone = false;
  delivered = false;
  seen.clear();
  tries.clear();
  shows.clear();
  pending.clear();
  S.met = [];
  saveGame();
  wireTeaching();
  start(mode);
  emit('toast', { msg: 'TRAINING BACK ON', tone: 'good' });
}

/** Turn the training off for good. The player pressed skip. */
export function skip() {
  // Off means off, for the things she has yet to meet as well.
  S.met = FIRSTS.map(f => f.id);
  finish();
  emit('toast', { msg: 'TRAINING OFF' });
}

/**
 * Add a lesson from another module. Later lessons run after the built in ones
 * for the same mode, so a station can teach itself without this file knowing
 * anything about it.
 * @param {Lesson} lesson
 */
export function addLesson(lesson) {
  if (!lesson || typeof lesson !== 'object') return;
  if (!lesson.id || typeof lesson.id !== 'string') return;
  if (LESSONS.some(l => l.id === lesson.id)) return;
  LESSONS.push(lesson);
  if (teachWired) subscribeLesson(lesson);
  if (teaching() && lesson.where === mode && !lesson.armOnly && !seen.has(lesson.id)) {
    queue.push(lesson);
    if (phase === 'idle') advance();
  }
}

/* ---------- things met for the first time ---------- */

/** The ones she is in and has yet to be told about. @type {Array<Object>} */
let unmet = [];
let meetTimer = null;

/** She is in one of them. If it is new to her, tell her as soon as it is quiet. */
function meet(first) {
  if (S.met.indexOf(first.id) >= 0 || unmet.indexOf(first) >= 0) return;
  unmet.push(first);
  waitToMeet();
}

/**
 * Looked at now and again and not on the event, for two reasons. The line of
 * news about going in has the glass first, and there may be a fight on.
 */
function waitToMeet() {
  clearTimeout(meetTimer);
  meetTimer = unmet.length ? setTimeout(tryToMeet, TUTORIAL.firstWaitSec * MS) : null;
}

function tryToMeet() {
  const leg = currentLeg();
  // Out of it again. It is still new to her, and will be said another time.
  unmet = leg ? unmet.filter(f => f.still(leg)) : [];
  const next = unmet[0];
  const held = dom.root && dom.root.classList.contains('waiting');
  const busy = !!current && (current.first || current.urgent || phase !== 'showing');
  if (next && !held && !busy && next.gate()) {
    unmet.shift();
    arm(next, emptyCtx());
  }
  waitToMeet();
}

/** Read, or as good as. */
function hasMet(first) {
  if (S.met.indexOf(first.id) < 0) S.met.push(first.id);
  saveGame();
}

/** Drifters. A card about anything else comes down at once. */
function clearForAFight() {
  if (!current || !current.first) return;
  const card = current;
  if ((now() - shownAt) / MS >= TUTORIAL.dwellSec / 2) hasMet(card);
  else meet(card);
  stop();
  hideCard();
  if (teaching()) hold(null, TUTORIAL.gapSec, advance);
}

/* ---------- teaching gate ---------- */

/** Is the tutorial allowed to say anything at all right now. */
function teaching() {
  if (S.tutorialDone === true) return false;
  // A logbook already this deep does not need lesson one, unless an adult has
  // explicitly asked for it back.
  if (!forcedSession && S.runs >= TUTORIAL.maxTeachingLegs) return false;
  return true;
}

/* ---------- DOM ---------- */

const dom = {};

function cacheDom() {
  dom.root = $('tut');
  dom.card = $('tut_card');
  dom.text = $('tut_text');
  dom.eyebrow = $('tut_eyebrow');
  dom.keys = $('tut_keys');
  dom.ring = $('tut_ring');
  dom.skip = $('tut_skip');
  dom.replay = $('d_replay');
}

function wireControls() {
  if (dom.skip) dom.skip.addEventListener('click', e => { e.stopPropagation(); if (now() - cardUpAt > CLICK_GUARD_SEC * MS) skip(); });
  // One button, both ways. An adult testing repeatedly needs to put the
  // training back, and a child who already knows it needs it gone.
  if (dom.replay) dom.replay.addEventListener('click', e => {
    e.stopPropagation();
    if (teaching()) skip(); else reset();
  });
  syncReplayLabel();
}

/** Keep the deck button honest about what pressing it will do. */
function syncReplayLabel() {
  // The deck keeps half its bottom strip for the card while there may be one.
  if (document.body) document.body.classList.toggle('tut-school', teaching());
  if (!dom.replay) return;
  dom.replay.textContent = teaching() ? 'TURN THE TRAINING OFF' : 'SHOW THE TRAINING AGAIN';
}

/* ---------- listener lifecycle ---------- */

/**
 * Wire everything the teaching needs: one subscription per event any lesson
 * cares about, plus the hands and the ring. Idempotent.
 */
function wireTeaching() {
  if (teachWired) return;
  teachWired = true;

  teachAbort = typeof AbortController === 'function' ? new AbortController() : null;
  const opts = teachAbort ? { signal: teachAbort.signal } : undefined;
  const passive = teachAbort ? { signal: teachAbort.signal, passive: true } : { passive: true };

  teachOff.push(on('deliver', onDeliver));
  for (let i = 0; i < LESSONS.length; i++) subscribeLesson(LESSONS[i]);

  addWindow('keydown', onKeyDown, opts);
  addWindow('pointerdown', onPointerDown, passive);
  addWindow('pointerup', onPointerUp, passive);
  addWindow('pointercancel', onPointerUp, passive);
  addWindow('pointermove', onPointerMove, passive);
  addWindow('resize', syncRing, opts);
}

/**
 * Drop the lot. Once the loop has been taught this module costs the page
 * nothing, which matters because the pointermove listener runs on every mouse
 * move for the life of the tab otherwise.
 */
function unwireTeaching() {
  if (!teachWired) return;
  teachWired = false;
  if (teachAbort) { safe(() => teachAbort.abort(), null); }
  teachAbort = null;
  for (let i = 0; i < teachOff.length; i++) {
    if (typeof teachOff[i] === 'function') safe(teachOff[i], null);
  }
  teachOff = [];
  stopRing();
}

function addWindow(name, fn, opts) {
  if (typeof window === 'undefined') return;
  window.addEventListener(name, fn, opts);
  // Without AbortController, remove by hand on teardown.
  if (!teachAbort) teachOff.push(() => window.removeEventListener(name, fn, opts));
}

/** One subscription per event name a lesson cares about, never two. */
function subscribeLesson(lesson) {
  const names = [];
  const add = n => { if (typeof n === 'string' && names.indexOf(n) < 0) names.push(n); };
  if (Array.isArray(lesson.doneOn)) lesson.doneOn.forEach(add);
  if (Array.isArray(lesson.armOn)) lesson.armOn.forEach(add);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    teachOff.push(on(name, payload => handleEvent(lesson, name, payload || {})));
  }
}

/* ---------- bus ---------- */

function onDeliver() { delivered = true; }

/**
 * The flight holds still while the chart is up, so the lesson does too. Its
 * card is put away and its clock stopped, and both start again afterwards.
 * Otherwise a slow reader comes back to find a lesson has given up on them.
 */
function onChart(p) {
  if (dom.root) dom.root.classList.toggle('waiting', p.open);
  if (p.open) {
    waiting = stepTimer === null ? null : holding;
    clearTimeout(stepTimer);
    stepTimer = null;
  } else if (waiting) {
    const w = waiting;
    waiting = null;
    hold(w.lesson, w.sec, w.fn);
  }
}

function onMode(p) {
  const to = p && typeof p.to === 'string' ? p.to : null;
  if (!to) return;

  applyUrlForce();
  retireOnMode(p);

  // Paid is taught. That is the end of it, whether she was paid on the ledger
  // or on the deck and left before the well done line had gone.
  const finishing = teaching() && ((to === 'arrival' && delivered) || !!(current && current.finishes && phase === 'reward'));
  mode = to;
  if (finishing) { finish(); return; }
  // Paid on the deck, and then off again. The next ledger is about that trip.
  if (to === 'flight') delivered = false;

  if (teaching()) wireTeaching(); else unwireTeaching();
  start(to);
}

/**
 * One lesson's view of one event. Completion always wins over arming, so a
 * lesson that is being answered is never shoved aside by its own answer.
 */
function handleEvent(lesson, name, payload) {
  if (!teaching()) return;

  const isDone = Array.isArray(lesson.doneOn) && lesson.doneOn.indexOf(name) >= 0;
  if (isDone && current === lesson && phase === 'showing') {
    if (lesson.doneWhen && !test(lesson.doneWhen, payload)) {
      // Right idea, not finished. Keep the instruction up but restate it, so
      // "make 2 more" counts down as the player works.
      refreshText();
      return;
    }
    complete({ event: name, payload }, true);
    return;
  }

  const isArm = Array.isArray(lesson.armOn) && lesson.armOn.indexOf(name) >= 0;
  if (isArm) {
    // Arming and completing ask different questions, so they get their own
    // tests. "Do you have the ore for this" must not also have to be true
    // after the ore has been spent answering it.
    if (lesson.armWhen && !test(lesson.armWhen, payload)) return;
    arm(lesson, { event: name, payload });
  }
}

function test(fn, payload) {
  try { return !!fn(payload); } catch (e) { return false; }
}

/**
 * A lesson answered by leaving the room, such as cast off, is satisfied by the
 * mode change itself. Retire it quietly before the queue is rebuilt, otherwise
 * it would be waiting on the deck again next time.
 */
function retireOnMode(p) {
  if (!current) return;
  if (!Array.isArray(current.doneOn) || current.doneOn.indexOf('mode') < 0) return;
  if (current.doneWhen && !test(current.doneWhen, p)) return;
  seen.add(current.id);
}

/* ---------- lifecycle ---------- */

/**
 * Rebuild the queue for a mode. Called on every mode change.
 * @param {string} to
 */
function start(to) {
  stop();
  // Whatever it was about, it was about somewhere else.
  hideCard();
  syncReplayLabel();

  if (!teaching() || to === 'title') { queue = []; return; }

  queue = LESSONS.filter(l => l.where === to && !l.armOnly && !seen.has(l.id));
  if (dom.root) dom.root.classList.toggle('deck', to !== 'flight');
  hold(null, TUTORIAL.gapSec, advance);
}

/** Pick the next lesson whose gate still passes. */
function advance() {
  stop();
  if (!teaching()) return;

  while (queue.length) {
    const next = queue.shift();
    if (seen.has(next.id)) continue;
    if (next.gate && !test(next.gate, null)) continue;
    const ctx = pending.get(next.id) || emptyCtx();
    pending.delete(next.id);
    showLesson(next, ctx);
    return;
  }
  hideCard();
}

/** Put a lesson on screen now, ahead of whatever was there. */
function arm(lesson, ctx) {
  if (seen.has(lesson.id)) return;
  if (lesson.where !== mode) return;
  if (current === lesson) return;
  if (lesson.gate && !test(lesson.gate, null)) return;

  // A well done beat is not interrupted by anything that can wait. Something
  // urgent, such as a grabber with a one second window, cuts it short instead,
  // and keeps its payload so it still says the right thing.
  if (phase === 'reward' && !lesson.urgent) {
    pending.set(lesson.id, ctx);
    if (queue.indexOf(lesson) < 0) queue.unshift(lesson);
    return;
  }

  if (current && current !== lesson && !seen.has(current.id) && phase === 'showing') {
    // An advisory that has already had most of its moment has been read.
    const shownFor = (now() - shownAt) / MS;
    if (current.advisory && shownFor >= TUTORIAL.dwellSec / 2) { seen.add(current.id); if (current.first) hasMet(current); }
    else if (queue.indexOf(current) < 0) queue.unshift(current);
  }
  showLesson(lesson, ctx);
}

let shownAt = 0;

function showLesson(lesson, ctx) {
  // Twice is teaching and three times is nagging. Put aside for something else
  // counts, because she has had the card in front of her all the same.
  const n = (shows.get(lesson.id) || 0) + 1;
  if (n > TUTORIAL.maxShows && !lesson.finishes) { seen.add(lesson.id); phase = 'idle'; current = null; hideCard(); hold(null, TUTORIAL.gapSec, advance); return; }
  shows.set(lesson.id, n);
  current = lesson;
  currentCtx = ctx || emptyCtx();
  phase = 'showing';
  shownAt = now();
  lookTravel = 0;

  // One met long after the training is done has no training to turn off.
  if (dom.root) {
    dom.root.classList.toggle('first', !!lesson.first);
    dom.root.classList.toggle('deck', mode !== 'flight');
  }
  if (dom.eyebrow) dom.eyebrow.textContent = lesson.first ? 'NEW TO YOU' : 'FLIGHT SCHOOL';
  refreshText();
  showCard();

  // Every lesson expires. An advisory has said its piece by then, an
  // instruction goes to the back of the queue and tries again later.
  hold(lesson, lesson.advisory ? TUTORIAL.dwellSec : TUTORIAL.expirySec, () => expire(lesson));
  emit('tutorial:step', { id: lesson.id, where: lesson.where });
}

/**
 * The player did the thing.
 * @param {Object} ctx
 * @param {boolean} earned only an earned completion gets a well done line
 */
function complete(ctx, earned) {
  if (!current) return;
  const lesson = current;
  seen.add(lesson.id);
  tries.delete(lesson.id);

  const line = earned ? resolve(lesson.reward, ctx || currentCtx) : '';
  if (line) {
    phase = 'reward';
    setCard(line, null, true);
    emit('tutorial:reward', { id: lesson.id });
    hold(lesson, TUTORIAL.rewardSec, () => {
      if (lesson.finishes) { finish(); return; }
      hideCard();
      hold(null, TUTORIAL.gapSec, advance);
    });
    return;
  }

  phase = 'idle';
  if (lesson.finishes) { finish(); return; }
  hideCard();
  hold(null, TUTORIAL.gapSec, advance);
}

/**
 * Nobody answered. Leave without a word, and let an instruction that was
 * simply badly timed come round again rather than being lost.
 */
function expire(lesson) {
  const advisory = lesson.advisory === true;
  if (lesson.first) hasMet(lesson);
  const n = (tries.get(lesson.id) || 0) + 1;

  if (advisory || n > TUTORIAL.maxTries) {
    seen.add(lesson.id);
    if (advisory && lesson.finishes) { finish(); return; }
  } else {
    tries.set(lesson.id, n);
    if (queue.indexOf(lesson) < 0) queue.push(lesson);
  }

  phase = 'idle';
  hideCard();
  hold(null, TUTORIAL.gapSec, advance);
}

/** Done teaching, for good. */
function finish() {
  stop();
  queue = [];
  hideCard();
  S.tutorialDone = true;
  saveGame();
  syncReplayLabel();
  // Deferred: finish() often runs inside a bus emit, and unsubscribing from
  // the list being iterated would silently skip the next listener on it,
  // which could belong to anyone.
  setTimeout(() => { if (!teaching()) unwireTeaching(); }, 0);
  emit('tutorial:done', {});
}

/* ---------- the one timer ---------- */

/**
 * Set the lesson timer. The only place it is ever set, and it always clears
 * whatever was pending first, so two timers can never be in flight at once.
 *
 * The callback re-checks that the lesson it was started for is still current,
 * which makes a leaked timer harmless rather than a phantom reward.
 *
 * @param {Lesson|null} lesson the lesson this timer belongs to, null for none
 * @param {number} sec
 * @param {Function} fn
 */
function hold(lesson, sec, fn) {
  clearTimeout(stepTimer);
  holding = { lesson, sec, fn };
  stepTimer = setTimeout(() => {
    stepTimer = null;
    if (lesson && current !== lesson) return;
    fn();
  }, Math.max(0, sec) * MS);
}

/** Stop the clock and forget what was on screen. */
function stop() {
  clearTimeout(stepTimer);
  stepTimer = null;
  waiting = null;
  current = null;
  currentCtx = emptyCtx();
  phase = 'idle';
}

function now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/* ---------- the card ---------- */

/**
 * Rewrite the current instruction from the state it describes: the words, the
 * key caps under them and the control the ring is round. All three can follow
 * the state, because a lesson with two steps points somewhere else for the
 * second.
 */
function refreshText() {
  if (!current) return;
  const body = isTouch() && current.touch ? current.touch : current.text;
  // A finger has no keys to be shown.
  setCard(resolve(body, currentCtx), isTouch() ? null : resolveKeys(current.keys), false);
  const anchor = resolve(current.anchor, currentCtx) || null;
  if (anchor !== ringAnchor) setRing(anchor);
}

/** A lesson's key caps may be a list or a function that returns one. */
function resolveKeys(v) {
  if (typeof v !== 'function') return v;
  try { return v(); } catch (e) { return null; }
}

/** A lesson's copy may be a string or a function of the arming context. */
function resolve(v, ctx) {
  if (typeof v === 'function') {
    try { return String(v(ctx || emptyCtx()) || ''); } catch (e) { return ''; }
  }
  return typeof v === 'string' ? v : '';
}

function setCard(text, keys, isReward) {
  if (!dom.text) return;
  dom.text.textContent = text;
  if (dom.card) dom.card.classList.toggle('good', !!isReward);
  if (!dom.keys) return;
  dom.keys.innerHTML = '';
  if (isReward || !Array.isArray(keys)) return;
  for (let i = 0; i < keys.length; i++) {
    const k = document.createElement('kbd');
    k.textContent = keys[i];
    dom.keys.appendChild(k);
  }
}

/** When the card last came up from nothing, for the guard on its button. */
let cardUpAt = 0;

function showCard() {
  if (dom.root && !dom.root.classList.contains('on')) cardUpAt = now();
  if (dom.root) dom.root.classList.add('on');
  if (!document.body) return;
  document.body.classList.add('tut-on');
  // On a narrow deck the strip makes room for it, however many lines it is.
  if (dom.card) document.body.style.setProperty('--tut-h', dom.card.offsetHeight + 'px');
}

function hideCard() {
  if (dom.root) dom.root.classList.remove('on');
  if (document.body) document.body.classList.remove('tut-on');
  setRing(null);
}

/* ---------- the highlight ring ---------- */

let ringAnchor = null;
let ringFrame = null;
/** Frame ids and timer ids are different number spaces, so remember which. */
let ringIsFrame = false;

/**
 * Point at a control. The ring is a box drawn over the element, so it works
 * for HUD gauges and deck cards alike without either knowing about it.
 * @param {string|null} id
 */
function setRing(id) {
  ringAnchor = id;
  syncGauges();
  if (!id) { stopRing(); return; }

  // The deck scrolls and the job board grows, so the target may well be off
  // screen. Bring it into view once, then track it every frame.
  const el = $(id);
  if (el && mode !== 'flight' && offScreen(el.getBoundingClientRect()) && el.scrollIntoView) {
    safe(() => el.scrollIntoView({ block: 'center', inline: 'nearest' }), null);
  }
  syncRing();
  trackRing();
}

/**
 * Track the target every frame. The deck rebuilds itself with innerHTML on
 * every interaction, so anything slower leaves the ring visibly wrong. It is
 * one rectangle read per frame, and only while a ring is up.
 */
function trackRing() {
  if (ringFrame !== null) return;
  if (typeof requestAnimationFrame !== 'function') {
    // No frame clock, such as a test harness. Fall back to a slow poll.
    ringIsFrame = false;
    ringFrame = setInterval(syncRing, TUTORIAL.ringResyncSec * MS);
    return;
  }
  ringIsFrame = true;
  const step = () => {
    if (!ringAnchor) { ringFrame = null; return; }
    syncRing();
    ringFrame = requestAnimationFrame(step);
  };
  ringFrame = requestAnimationFrame(step);
}

function stopRing() {
  ringAnchor = null;
  if (ringFrame !== null) {
    if (ringIsFrame) cancelAnimationFrame(ringFrame);
    else clearInterval(ringFrame);
    ringFrame = null;
  }
  if (dom.ring) dom.ring.classList.remove('on');
}

function syncRing() {
  if (!dom.ring) return;
  if (!ringAnchor) { dom.ring.classList.remove('on'); return; }
  const el = $(ringAnchor);
  if (!el) { dom.ring.classList.remove('on'); return; }

  const r = el.getBoundingClientRect();
  // A ring drawn round something nobody can see is worse than no ring at all.
  if (r.width < 2 || r.height < 2 || offScreen(r)) { dom.ring.classList.remove('on'); return; }

  const pad = 6;
  dom.ring.style.left = (r.left - pad) + 'px';
  dom.ring.style.top = (r.top - pad) + 'px';
  dom.ring.style.width = (r.width + pad * 2) + 'px';
  // A tall card runs on under the strip at the foot of the deck. Its ring stops there.
  const deck = mode === 'dock' ? $('d_scroll') : null;
  const foot = deck && deck.contains(el) ? Math.min(r.bottom, deck.getBoundingClientRect().bottom - pad * 2) : r.bottom;
  dom.ring.style.height = Math.max(0, foot - r.top + pad * 2) + 'px';
  dom.ring.classList.add('on');
}

/** Is this rectangle mostly outside the window. */
function offScreen(r) {
  const w = viewport('innerWidth', 1024);
  const h = viewport('innerHeight', 768);
  // Half of it has to be on screen to be worth ringing.
  return r.bottom < r.height / 2 || r.top > h - r.height / 2 || r.right < 0 || r.left > w;
}

function viewport(key, fallback) {
  const v = typeof window !== 'undefined' ? window[key] : 0;
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/* ---------- the hands ---------- */

/*
 * These have to be the keys flight/input.js actually reads, or the lesson is
 * taught on a lie. They once had W and S down as the throttle after the helm
 * had taken them, so "Hold W for ahead" was ticked off by a key that only
 * lifted her nose and a child was told "Under way" at a dead stop.
 *
 * The up and down arrows and shift are the engine room. Everything that
 * swings the nose is the helm.
 */
const THROTTLE_KEYS = ['arrowup', 'arrowdown', 'shift'];
const STEER_KEYS = ['w', 'a', 's', 'd', 'arrowleft', 'arrowright'];

/** How far the mouse has travelled since the look lesson appeared, in screens. */
let lookTravel = 0;
let lastPointer = { x: 0, y: 0, has: false };
/**
 * The pointer type of the most recent event, never latched. A hybrid laptop
 * that was tapped once must go straight back to keyboard copy when the player
 * picks the mouse up again, which is bug 2 in the spec.
 * @type {string}
 */
let lastPointerType = '';
let pointerHeld = false;

function onKeyDown(e) {
  const k = (e.key || '').toLowerCase();
  if (THROTTLE_KEYS.indexOf(k) >= 0) inputHit('throttle');
  else if (STEER_KEYS.indexOf(k) >= 0) inputHit('steer');
  else if (k === ' ') inputHit('fire');
}

function onPointerDown(e) {
  notePointer(e);
  pointerHeld = true;
}

function onPointerUp() { pointerHeld = false; }

function onPointerMove(e) {
  notePointer(e);
  if (e.pointerType === 'touch') {
    // A finger on the glass is both the throttle and the stick on touch.
    if (pointerHeld) { inputHit('throttle'); inputHit('steer'); }
    return;
  }
  if (!current || current.doneOnInput !== 'look') { lastPointer.has = false; return; }

  // Look is measured as travel across the window, so a nudge does not count.
  if (lastPointer.has) {
    const dx = (e.clientX - lastPointer.x) / viewport('innerWidth', 1024);
    const dy = (e.clientY - lastPointer.y) / viewport('innerHeight', 768);
    lookTravel += Math.abs(dx) + Math.abs(dy);
  }
  lastPointer.x = e.clientX;
  lastPointer.y = e.clientY;
  lastPointer.has = true;
  if (lookTravel >= TUTORIAL.lookTravel) inputHit('look');
}

function notePointer(e) {
  const t = e && typeof e.pointerType === 'string' ? e.pointerType : '';
  if (!t || t === lastPointerType) return;
  lastPointerType = t;
  syncTouchClass();
  // The copy for the lesson on screen belongs to the hands using it now.
  if (current && phase === 'showing') refreshText();
}

/** @param {'steer'|'throttle'|'fire'|'look'} kind */
function inputHit(kind) {
  if (!current || phase !== 'showing') return;
  if (current.doneOnInput !== kind) return;
  complete(currentCtx, true);
}

/** Is the player on a touch screen right now. */
function isTouch() {
  if (lastPointerType) return lastPointerType === 'touch';
  return coarsePointer();
}

function coarsePointer() {
  try {
    return !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
  } catch (e) {
    return false;
  }
}

/** The title screen shows fingers or keys, whichever the player is using. */
function syncTouchClass() {
  if (!document.body) return;
  document.body.classList.toggle('touch', isTouch());
}

/* ============================================================
   TITLE SCREEN KEY TRAINER
   ============================================================ */

/**
 * The controls list on the title screen is a thing you press, not a thing you
 * read. Each cap lights while it is held and stays stamped once it has been
 * tried, so a child learns the keys before they ever leave the mooring.
 *
 * These listeners live only while the title screen does.
 */

let trainerAbort = null;
let capsTotal = 0;
let capsLearned = 0;

function wireTitleTrainer() {
  const caps = document.querySelectorAll ? document.querySelectorAll('#t_controls .cap') : [];
  capsTotal = caps.length;
  if (!capsTotal || typeof window === 'undefined') return;

  trainerAbort = typeof AbortController === 'function' ? new AbortController() : null;
  const opts = trainerAbort ? { signal: trainerAbort.signal } : undefined;
  window.addEventListener('keydown', trainerKeyDown, opts);
  window.addEventListener('keyup', trainerKeyUp, opts);
  window.addEventListener('pointermove', trainerPointer, trainerAbort
    ? { signal: trainerAbort.signal, passive: true } : { passive: true });

  permanentOff.push(on('mode', p => { if (p && p.to && p.to !== 'title') unwireTitleTrainer(); }));
}

function unwireTitleTrainer() {
  // A key held down as the player clicks BOARD THE SHIP must not stay lit.
  const lit = document.querySelectorAll ? document.querySelectorAll('#t_controls .cap.lit') : [];
  for (let i = 0; i < lit.length; i++) lit[i].classList.remove('lit');
  if (trainerAbort) { safe(() => trainerAbort.abort(), null); trainerAbort = null; }
  else if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', trainerKeyDown);
    window.removeEventListener('keyup', trainerKeyUp);
    window.removeEventListener('pointermove', trainerPointer);
  }
}

function trainerKeyDown(e) { trainerKey((e.key || '').toLowerCase(), true); }
function trainerKeyUp(e) { trainerKey((e.key || '').toLowerCase(), false); }

function trainerKey(key, down) {
  if (S.mode !== 'title') return;
  const cap = findCap(key === ' ' ? 'space' : key);
  if (!cap) return;
  cap.classList.toggle('lit', down);
  if (down) learnCap(cap);
}

function trainerPointer(e) {
  notePointer(e);
  if (S.mode !== 'title' || (e && e.pointerType === 'touch')) return;
  const cap = findCap('mouse');
  if (cap) learnCap(cap);
}

/** Never build a selector from a raw key name. */
function findCap(name) {
  const safeName = String(name).replace(/[^a-z0-9_-]/g, '');
  if (!safeName || !document.querySelector) return null;
  return safe(() => document.querySelector('#t_controls .cap[data-key="' + safeName + '"]'), null);
}

function learnCap(cap) {
  if (cap.classList.contains('learned')) return;
  cap.classList.add('learned');
  capsLearned++;
  if (capsLearned < capsTotal) return;
  const card = $('t_controls');
  if (card) card.classList.add('alllearned');
  const sub = $('t_ctrlsub');
  if (sub) sub.textContent = 'You have the lot. Get aboard.';
}

/* ---------- testing hooks ---------- */

/**
 * `?tutorial` or `#tutorial` in the address bar forces the training back on
 * for one session. Applied at the first mode change, because the saved
 * logbook has not been loaded yet when this module is wired.
 */
function applyUrlForce() {
  if (urlChecked) return;
  urlChecked = true;
  const forced = safe(
    () => location.search.indexOf('tutorial') >= 0 || location.hash === '#tutorial',
    false
  );
  if (!forced) return;
  forcedSession = true;
  S.tutorialDone = false;
  delivered = false;
  seen.clear();
  tries.clear();
  shows.clear();
}
