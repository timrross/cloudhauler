/**
 * Flight school. The first run teaching layer.
 *
 * Design rules, in priority order:
 *  1. A ten year old reads nothing. One instruction at a time, in the moment
 *     it is needed, and never a wall of text.
 *  2. Nothing blocks play. The card is an overlay with no pointer capture,
 *     the game keeps running underneath it.
 *  3. A lesson clears when the player actually does the thing, driven by bus
 *     events, and pays out a short well done line.
 *  4. It is skippable, it never replays once the loop has been taught, and an
 *     adult can put it back with one button on the deck.
 *
 * Lessons are data, see LESSONS below. Other modules can add their own with
 * `addLesson()` or by emitting `tutorial:add` on the bus, which is how the
 * cockpit stations will teach themselves without this file knowing they exist.
 *
 * Everything here subscribes defensively. Payload fields are read through
 * guards, because gameplay events are still growing and a missing field must
 * never take the game down.
 */

import { TUTORIAL, GOOD_NAME, RECIPES, FLIGHT_WORK } from '../data.js';
import { S, missionReady } from '../state.js';
import { on, emit } from '../bus.js';
import { saveGame } from '../save.js';
import { canCraft } from '../economy.js';
import { $ } from './screens.js';

/* ============================================================
   THE LESSONS
   ============================================================ */

/**
 * @typedef {Object} Lesson
 * @property {string} id                     unique, also the seen key
 * @property {'dock'|'flight'|'arrival'} where  which mode it belongs to
 * @property {string|function(Object):string} text     the instruction
 * @property {string|function(Object):string} [touch]  instruction on a touch screen
 * @property {string[]} [keys]               key caps drawn under the text
 * @property {string} [anchor]               element id to ring
 * @property {function():boolean} [gate]     is it worth teaching right now
 * @property {string[]} [doneOn]             bus events that complete it
 * @property {function(Object):boolean} [doneWhen]  extra test on the payload
 * @property {'steer'|'fire'|'look'} [doneOnInput]  completed by the hands, not the bus
 * @property {string[]} [armOn]              bus events that push it in front
 * @property {boolean} [armOnly]             never queued, only armed
 * @property {boolean} [auto]                clears itself after the dwell
 * @property {string|function(Object):string} [reward]  the well done line
 * @property {boolean} [finishes]            completing it ends the whole tutorial
 */

/** @type {Lesson[]} */
const LESSONS = [
  /* ---------- the deck ---------- */
  {
    id: 'takejob',
    where: 'dock',
    text: 'Take a job. It says what to build and where to fly it.',
    anchor: 'card_jobs',
    gate: () => !S.mission,
    doneOn: ['ui:job'],
    reward: 'Contract signed.'
  },
  {
    id: 'craft',
    where: 'dock',
    text: () => craftLine(),
    anchor: 'card_craft',
    gate: () => !!S.mission && !missionReady() && missionCraftable(),
    doneOn: ['ui:craft'],
    // A contract can want three of them, so keep asking until the hold is
    // right or the ore runs out.
    doneWhen: () => missionReady() || !missionCraftable(),
    reward: () => missionReady() ? 'Cargo ready. That is the workshop.' : 'Ore in, cargo out.'
  },
  {
    id: 'needore',
    where: 'dock',
    text: 'No ore for that yet. Cast off and mine some on the way.',
    anchor: 'd_castoff',
    gate: () => !!S.mission && !missionReady() && !missionCraftable(),
    doneOn: ['mode'],
    doneWhen: p => p && p.to === 'flight'
  },
  {
    id: 'castoff',
    where: 'dock',
    text: () => 'Cargo is aboard. Cast off for ' + (S.mission ? S.mission.station : 'the dock') + '.',
    anchor: 'd_castoff',
    gate: () => !!S.mission && missionReady(),
    doneOn: ['mode'],
    doneWhen: p => p && p.to === 'flight'
  },

  /* ---------- the teaching leg ---------- */
  {
    id: 'steer',
    where: 'flight',
    text: 'Fly with W, A, S and D.',
    touch: 'Drag anywhere to steer.',
    keys: ['W', 'A', 'S', 'D'],
    doneOnInput: 'steer',
    reward: 'That is flying.'
  },
  {
    id: 'shoot',
    where: 'flight',
    text: 'Hold space and shoot a rock. Rocks give you ore.',
    touch: 'Line up a rock. Your gun fires by itself.',
    keys: ['SPACE'],
    doneOn: ['rock:mine'],
    reward: 'Ore in the hold.'
  },
  {
    id: 'ram',
    where: 'flight',
    text: 'Never fly into a rock. Shoot it, then slide past.',
    armOn: ['rock:crash'],
    anchor: 'hullgauge',
    auto: true
  },
  {
    id: 'hull',
    where: 'flight',
    text: 'Hull dial, bottom left. At zero you turn back and drop half the ore.',
    anchor: 'hullgauge',
    auto: true
  },
  {
    id: 'look',
    where: 'flight',
    text: 'Move the mouse to look around the cockpit. The gun fires where you look.',
    gate: () => S.view === 'cockpit' && !isTouch(),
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
    reward: 'Press it again any time.'
  },
  {
    id: 'wave',
    where: 'flight',
    armOn: ['wave:warn', 'wave:start'],
    armOnly: true,
    text: 'Drifters. Shoot them before they reach you.',
    doneOn: ['foe:die', 'wave:clear'],
    reward: 'Down it goes.'
  },
  {
    id: 'grab',
    where: 'flight',
    armOn: ['grabber:latch', 'grabber:steal'],
    armOnly: true,
    text: ctx => ctx.event === 'grabber:latch'
      ? 'It has hold of your cargo. Shoot it off.'
      : 'Purple drifters rob the hold. Shoot those first.',
    doneOn: ['grabber:shakeoff', 'grabber:steal', 'foe:die', 'wave:clear'],
    auto: true,
    reward: ctx => ctx.event === 'grabber:shakeoff' ? 'Saved it.' : 'Shoot the next one early.'
  },
  {
    id: 'runin',
    where: 'flight',
    armOn: ['wave:clear'],
    armOnly: true,
    armWhen: p => !!(p && p.last),
    text: 'Skies clear. Run it in to the dock.',
    auto: true
  },

  /* ---------- the cabin, once there is a reason to turn round ---------- */
  {
    id: 'bench',
    where: 'flight',
    armOnly: true,
    // The moment the hold can actually build the contract, and not before.
    armOn: ['rock:mine'],
    armWhen: () => missionCraftable(),
    gate: () => S.view === 'cockpit',
    text: 'Look left to the workbench. Press E to build the cargo up here.',
    touch: 'Tap BUILD to make the cargo up here.',
    keys: ['E'],
    doneOn: ['ui:craft'],
    auto: true,
    reward: 'Built in the air. No need to wait for the deck.'
  },
  {
    id: 'repairbay',
    where: 'flight',
    armOnly: true,
    armOn: ['ship:damage'],
    armWhen: p => hurtEnough(p) && hasPatchOre(),
    gate: () => S.view === 'cockpit',
    text: 'Look right to the repair bay. Press E to beat ferrite into the hull.',
    touch: 'Tap PATCH to beat ferrite into the hull.',
    keys: ['E'],
    doneOn: ['ship:patch'],
    auto: true,
    reward: 'Patched. Ore well spent.'
  },

  /* ---------- the payoff ---------- */
  {
    id: 'paid',
    where: 'arrival',
    text: 'Paid. Spend it on the ship, take another job, and go again.',
    gate: () => delivered,
    auto: true,
    finishes: true
  }
];

/**
 * The workshop instruction, counted down to what is actually still missing.
 * "Make 2 more lamp coils" beats "craft the required goods".
 */
function craftLine() {
  if (!S.mission) return 'Make the cargo in the workshop.';
  const name = (GOOD_NAME[S.mission.good] || 'cargo').toLowerCase();
  const need = Math.max(1, S.mission.qty - (S.goods[S.mission.good] || 0));
  return need > 1
    ? 'Make ' + need + ' more ' + name + 's in the workshop.'
    : 'Make a ' + name + ' in the workshop.';
}

/** Can the accepted contract's good be crafted with the ore aboard. */
function missionCraftable() {
  if (!S.mission) return false;
  if (missionReady()) return false;
  const r = RECIPES.find(x => x.id === S.mission.good);
  return !!r && canCraft(r);
}

/** Is the ship hurt enough to be worth spending ore on. */
function hurtEnough(p) {
  if (!p) return false;
  const max = Number(p.hullMax) > 0 ? Number(p.hullMax) : S.hullMax;
  const hull = Number.isFinite(Number(p.hull)) ? Number(p.hull) : S.hull;
  if (!(max > 0)) return false;
  return hull / max <= TUTORIAL.repairHintAt;
}

/** Is there ore aboard to beat into a patch. */
function hasPatchOre() {
  const patch = FLIGHT_WORK && FLIGHT_WORK.patch;
  if (!patch) return false;
  return (S.ore[patch.ore] || 0) >= patch.cost;
}

/* ============================================================
   ENGINE
   ============================================================ */

/** Lessons already taught this run through. Cleared on reset. */
const seen = new Set();

/** Has a contract actually been paid out yet this session. */
let delivered = false;

/** @type {Lesson[]} */
let queue = [];
/** @type {Lesson|null} */
let current = null;
/** Payload and event name that armed the current lesson. */
let currentCtx = EMPTY_CTX();
/** 'idle' while nothing is up, 'showing' during an instruction, 'reward' after. */
let phase = 'idle';
/** When the current instruction went up, so an interruption can judge it. */
let shownAt = 0;

let stepTimer = null;
let ringTimer = null;
let ringAnchor = null;
let mode = 'title';
let wired = false;

/** How far the mouse has travelled since the look lesson appeared, in screens. */
let lookTravel = 0;
let lastPointer = { x: 0, y: 0, has: false };
let pointerIsTouch = false;
let pointerHeld = false;

function EMPTY_CTX() { return { event: '', payload: {} }; }

const MS = 1000;

/* ---------- public ---------- */

export const Tutorial = {
  init,
  reset,
  skip,
  addLesson,
  /** @returns {boolean} is the tutorial currently teaching */
  get active() { return teaching(); }
};

/**
 * Wire the tutorial. Safe to call once, at boot, before the first mode change.
 */
export function init() {
  if (wired) return;
  wired = true;

  cacheDom();
  wireControls();
  wireInput();
  wireBus();
  initTitleTrainer();
}

/**
 * Put the training back. Used by the deck button and by the console.
 */
export function reset() {
  S.tutorialDone = false;
  seen.clear();
  saveGame();
  start(mode);
  emit('toast', { msg: 'TRAINING BACK ON', tone: 'good' });
}

/**
 * Turn the training off for good. The player pressed skip.
 */
export function skip() {
  finish();
  emit('toast', { msg: 'TRAINING OFF' });
}

/**
 * Add a lesson from another module. Later lessons run after the built in ones
 * for the same mode, so a cockpit station can teach itself without this file
 * knowing anything about it.
 * @param {Lesson} lesson
 */
export function addLesson(lesson) {
  if (!lesson || typeof lesson !== 'object') return;
  if (!lesson.id || typeof lesson.id !== 'string') return;
  if (LESSONS.some(l => l.id === lesson.id)) return;
  LESSONS.push(lesson);
  subscribeLesson(lesson);
  // If we are already in that mode and idle, let it join the back of the queue.
  if (teaching() && lesson.where === mode && !lesson.armOnly) {
    queue.push(lesson);
    if (phase === 'idle') advance();
  }
}

/* ---------- teaching gate ---------- */

/** Is the tutorial allowed to say anything at all right now. */
function teaching() {
  if (S.tutorialDone === true) return false;
  // A logbook that is somehow deep into the game does not need lesson one.
  if (S.runs >= TUTORIAL.maxTeachingLegs) return false;
  return true;
}

/* ---------- DOM ---------- */

const dom = {};

function cacheDom() {
  dom.root = $('tut');
  dom.card = $('tut_card');
  dom.text = $('tut_text');
  dom.keys = $('tut_keys');
  dom.ring = $('tut_ring');
  dom.skip = $('tut_skip');
  dom.replay = $('d_replay');
}

function wireControls() {
  if (dom.skip) dom.skip.addEventListener('click', e => { e.stopPropagation(); skip(); });
  // One button, both ways. An adult testing repeatedly needs to put the
  // training back, and a child who already knows it needs it gone.
  if (dom.replay) dom.replay.addEventListener('click', e => {
    e.stopPropagation();
    if (teaching()) skip(); else reset();
  });
}

/** Keep the deck button honest about what pressing it will do. */
function syncReplayLabel() {
  if (!dom.replay) return;
  dom.replay.textContent = teaching() ? 'TURN THE TRAINING OFF' : 'SHOW THE TRAINING AGAIN';
}

/* ---------- bus ---------- */

function wireBus() {
  on('mode', p => {
    const to = p && typeof p.to === 'string' ? p.to : null;
    if (!to) return;
    applyUrlForce();
    retireOnMode(p);
    // The payoff lesson is the last one. Leaving the ledger ends the training
    // whether or not the player sat and read it.
    const finishing = !!(current && current.finishes);
    mode = to;
    if (finishing) { finish(); return; }
    start(to);
  });

  // Anything can push a lesson in without importing this module.
  on('tutorial:add', p => { if (p && p.lesson) addLesson(p.lesson); });

  // The payoff lesson only makes sense once the player has actually been paid.
  on('deliver', () => { delivered = true; });

  for (let i = 0; i < LESSONS.length; i++) subscribeLesson(LESSONS[i]);

  window.addEventListener('resize', syncRing);
  // The deck scrolls, so a ring pinned to a card has to keep up.
  window.addEventListener('scroll', syncRing, true);
}

/** One subscription per event name a lesson cares about. */
function subscribeLesson(lesson) {
  const names = [];
  if (Array.isArray(lesson.doneOn)) names.push(...lesson.doneOn);
  if (Array.isArray(lesson.armOn)) names.push(...lesson.armOn);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    on(name, payload => handleEvent(lesson, name, payload || {}));
  }
}

/**
 * One lesson's view of one event. Completion always wins over arming, so a
 * lesson that is being answered is never shoved aside by its own answer.
 */
function handleEvent(lesson, name, payload) {
  if (!teaching()) return;

  const isDone = Array.isArray(lesson.doneOn) && lesson.doneOn.indexOf(name) >= 0;
  if (isDone && current === lesson && phase === 'showing') {
    if (lesson.doneWhen && !safeTest(lesson.doneWhen, payload)) {
      // Right idea, not finished. Keep the instruction up but restate it, so
      // "make 2 more" counts down as the player works.
      refreshText();
      return;
    }
    complete({ event: name, payload });
    return;
  }

  const isArm = Array.isArray(lesson.armOn) && lesson.armOn.indexOf(name) >= 0;
  if (isArm) {
    // Arming and completing ask different questions, so they get their own
    // tests. "Do you have the ore for this" must not also have to be true
    // after the ore has been spent answering it.
    if (lesson.armWhen && !safeTest(lesson.armWhen, payload)) return;
    arm(lesson, { event: name, payload });
  }
}

function safeTest(fn, payload) {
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
  if (current.doneWhen && !safeTest(current.doneWhen, p)) return;
  seen.add(current.id);
}

/* ---------- lifecycle ---------- */

/**
 * Rebuild the queue for a mode. Called on every mode change.
 * @param {string} to
 */
function start(to) {
  clearTimers();
  current = null;
  phase = 'idle';
  hideCard();

  syncReplayLabel();

  if (!teaching() || to === 'title') { queue = []; return; }

  // A fresh look at the pilot's hands each leg. Mouse travel is per lesson.
  lookTravel = 0;

  queue = LESSONS.filter(l => l.where === to && !l.armOnly && !seen.has(l.id));
  if (dom.root) dom.root.classList.toggle('deck', to !== 'flight');
  scheduleAdvance(TUTORIAL.gapSec);
}

/** Pick the next lesson whose gate still passes. */
function advance() {
  clearTimers();
  current = null;
  currentCtx = EMPTY_CTX();
  phase = 'idle';

  if (!teaching()) { hideCard(); return; }

  while (queue.length) {
    const next = queue.shift();
    if (seen.has(next.id)) continue;
    if (next.gate && !safeTest(next.gate, null)) continue;
    showLesson(next, EMPTY_CTX());
    return;
  }
  hideCard();
}

/** Put a lesson on screen right now, ahead of whatever was there. */
function arm(lesson, ctx) {
  if (seen.has(lesson.id)) return;
  if (lesson.where !== mode) return;
  if (current === lesson) return;
  if (lesson.gate && !safeTest(lesson.gate, null)) return;

  // Never stamp on a well done beat. The armed lesson goes next instead.
  if (phase === 'reward') {
    if (queue.indexOf(lesson) < 0) queue.unshift(lesson);
    return;
  }

  if (current && !seen.has(current.id) && queue.indexOf(current) < 0) {
    // An advisory that has already had most of its moment has been read.
    // Only put it back if it barely got on screen.
    const shownFor = (Date.now() - shownAt) / MS;
    if (current.auto && shownFor >= TUTORIAL.dwellSec / 2) seen.add(current.id);
    else queue.unshift(current);
  }
  showLesson(lesson, ctx);
}

function showLesson(lesson, ctx) {
  current = lesson;
  currentCtx = ctx || EMPTY_CTX();
  phase = 'showing';
  shownAt = Date.now();
  lookTravel = 0;

  const body = isTouch() && lesson.touch ? lesson.touch : lesson.text;
  setCard(resolve(body, currentCtx), lesson.keys, false);
  setRing(lesson.anchor || null);
  showCard();

  if (lesson.auto) scheduleComplete(TUTORIAL.dwellSec);
  emit('tutorial:step', { id: lesson.id, where: lesson.where });
}

/** The player did the thing. Pay it out, then move on. */
function complete(ctx) {
  if (!current) return;
  const lesson = current;
  seen.add(lesson.id);
  phase = 'reward';
  clearTimers();

  const line = resolve(lesson.reward, ctx || currentCtx);
  if (line) {
    setCard(line, null, true);
    emit('tutorial:reward', { id: lesson.id });
  } else {
    hideCard();
  }

  stepTimer = setTimeout(() => {
    if (lesson.finishes) { finish(); return; }
    if (line) hideCard();
    scheduleAdvance(TUTORIAL.gapSec);
  }, (line ? TUTORIAL.rewardSec : 0) * MS);
}

/** Done teaching, for good. */
function finish() {
  clearTimers();
  current = null;
  queue = [];
  phase = 'idle';
  hideCard();
  S.tutorialDone = true;
  saveGame();
  syncReplayLabel();
  emit('tutorial:done', {});
}

function scheduleAdvance(sec) {
  clearTimers();
  stepTimer = setTimeout(advance, sec * MS);
}

function scheduleComplete(sec) {
  clearTimeout(stepTimer);
  stepTimer = setTimeout(() => complete(currentCtx), sec * MS);
}

function clearTimers() {
  clearTimeout(stepTimer);
  stepTimer = null;
}

/** Rewrite the current instruction from the state it describes. */
function refreshText() {
  if (!current || phase !== 'showing') return;
  const body = isTouch() && current.touch ? current.touch : current.text;
  setCard(resolve(body, currentCtx), current.keys, false);
}

/** A lesson's copy may be a string or a function of the arming context. */
function resolve(v, ctx) {
  if (typeof v === 'function') {
    try { return String(v(ctx || EMPTY_CTX()) || ''); } catch (e) { return ''; }
  }
  return typeof v === 'string' ? v : '';
}

/* ---------- the card ---------- */

function setCard(text, keys, isReward) {
  if (!dom.text) return;
  dom.text.textContent = text;
  if (dom.card) dom.card.classList.toggle('good', !!isReward);
  if (dom.keys) {
    dom.keys.innerHTML = '';
    if (!isReward && Array.isArray(keys)) {
      for (let i = 0; i < keys.length; i++) {
        const k = document.createElement('kbd');
        k.textContent = keys[i];
        dom.keys.appendChild(k);
      }
    }
  }
}

function showCard() {
  if (dom.root) dom.root.classList.add('on');
  document.body.classList.add('tut-on');
}

function hideCard() {
  if (dom.root) dom.root.classList.remove('on');
  document.body.classList.remove('tut-on');
  setRing(null);
}

/* ---------- the highlight ring ---------- */

/**
 * Point at a control. The ring is a plain box drawn over the element, so it
 * works for HUD gauges and deck cards alike without either knowing about it.
 * @param {string|null} id
 */
function setRing(id) {
  ringAnchor = id;
  clearInterval(ringTimer);
  ringTimer = null;
  if (!id) {
    if (dom.ring) dom.ring.classList.remove('on');
    return;
  }
  syncRing();
  // Cards move as the deck scrolls and fonts settle. Cheap resync, tutorial only.
  ringTimer = setInterval(syncRing, TUTORIAL.ringResyncSec * MS);
}

function syncRing() {
  if (!dom.ring) return;
  if (!ringAnchor) { dom.ring.classList.remove('on'); return; }
  const el = $(ringAnchor);
  if (!el) { dom.ring.classList.remove('on'); return; }
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) { dom.ring.classList.remove('on'); return; }
  const pad = 6;
  dom.ring.style.left = (r.left - pad) + 'px';
  dom.ring.style.top = (r.top - pad) + 'px';
  dom.ring.style.width = (r.width + pad * 2) + 'px';
  dom.ring.style.height = (r.height + pad * 2) + 'px';
  dom.ring.classList.add('on');
}

/* ---------- the hands ---------- */

const STEER_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];

function wireInput() {
  window.addEventListener('keydown', e => {
    const k = (e.key || '').toLowerCase();
    if (STEER_KEYS.indexOf(k) >= 0) inputHit('steer');
    else if (k === ' ') inputHit('fire');
    titleKey(k, true);
  });

  window.addEventListener('keyup', e => titleKey((e.key || '').toLowerCase(), false));

  window.addEventListener('pointerdown', e => {
    pointerIsTouch = e.pointerType === 'touch';
    pointerHeld = true;
    if (pointerIsTouch) document.body.classList.add('touch');
  }, { passive: true });

  window.addEventListener('pointerup', () => { pointerHeld = false; }, { passive: true });
  window.addEventListener('pointercancel', () => { pointerHeld = false; }, { passive: true });

  window.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') {
      pointerIsTouch = true;
      document.body.classList.add('touch');
      if (pointerHeld) inputHit('steer');
      return;
    }
    pointerIsTouch = false;
    titleMouse();

    // Look is measured as travel across the window, so a nudge does not count.
    if (lastPointer.has) {
      const dx = (e.clientX - lastPointer.x) / Math.max(1, window.innerWidth);
      const dy = (e.clientY - lastPointer.y) / Math.max(1, window.innerHeight);
      lookTravel += Math.abs(dx) + Math.abs(dy);
    }
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    lastPointer.has = true;
    if (lookTravel >= TUTORIAL.lookTravel) inputHit('look');
  }, { passive: true });
}

/** @param {'steer'|'fire'|'look'} kind */
function inputHit(kind) {
  if (!current || phase !== 'showing') return;
  if (current.doneOnInput !== kind) return;
  complete(currentCtx);
}

/** Is the player on a touch screen right now. */
function isTouch() {
  if (pointerIsTouch) return true;
  try {
    return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  } catch (e) {
    return false;
  }
}

/* ============================================================
   TITLE SCREEN KEY TRAINER
   ============================================================ */

/**
 * The controls list on the title screen is a thing you press, not a thing you
 * read. Each cap lights while it is held and stays stamped once it has been
 * tried, so a child learns the keys before they ever leave the mooring.
 */

let capsTotal = 0;
let capsLearned = 0;

function initTitleTrainer() {
  const caps = document.querySelectorAll('#t_controls .cap');
  capsTotal = caps.length;
  if (!capsTotal) return;
  try {
    if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
      document.body.classList.add('touch');
    }
  } catch (e) { /* old browser, keyboard layout is the safe default */ }
}

function titleKey(key, down) {
  if (S.mode !== 'title' || !capsTotal) return;
  const sel = key === ' ' ? '#t_controls .cap[data-key="space"]' : '#t_controls .cap[data-key="' + cssEscape(key) + '"]';
  let cap = null;
  try { cap = document.querySelector(sel); } catch (e) { return; }
  if (!cap) return;
  cap.classList.toggle('lit', down);
  if (down) learnCap(cap);
}

function titleMouse() {
  if (S.mode !== 'title' || !capsTotal) return;
  const cap = document.querySelector('#t_controls .cap[data-key="mouse"]');
  if (cap) learnCap(cap);
}

function learnCap(cap) {
  if (cap.classList.contains('learned')) return;
  cap.classList.add('learned');
  capsLearned++;
  if (capsLearned < capsTotal) return;
  const card = $('t_controls');
  if (card) card.classList.add('alllearned');
  const sub = $('t_ctrlsub');
  if (sub) sub.textContent = 'That is the lot. Get aboard.';
}

/** Only letters and simple names reach this, but never build a selector blind. */
function cssEscape(s) {
  return s.replace(/[^a-z0-9_-]/g, '');
}

/* ---------- testing hooks ---------- */

/**
 * `?tutorial` or `#tutorial` in the address bar forces the training back on
 * for one session. Applied at the first mode change, because the saved
 * logbook has not been loaded yet when this module is wired.
 */
let urlForceApplied = false;

function applyUrlForce() {
  if (urlForceApplied) return;
  urlForceApplied = true;
  let forced = false;
  try {
    forced = location.search.indexOf('tutorial') >= 0 || location.hash === '#tutorial';
  } catch (e) {
    forced = false;
  }
  if (!forced) return;
  S.tutorialDone = false;
  delivered = false;
  seen.clear();
}

export default Tutorial;
