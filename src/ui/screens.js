/**
 * Screen switching and the toast line.
 *
 * Screens are HTML overlays above the canvas. Only one is ever on.
 */

import { FX } from '../data.js';
import { on, emit } from '../bus.js';
import { S } from '../state.js';

export const $ = id => document.getElementById(id);

const SCREENS = ['s_title', 's_dock', 's_arrival'];

/** Last mode announced on the bus, so the event only fires on a real change. */
let announced = null;

/**
 * Show one screen, or none at all during flight.
 *
 * Every mode transition funnels through here, so this is also where the
 * documented `mode` event is emitted. `S.mode` is already set by the caller.
 * @param {string|null} id
 */
export function show(id) {
  for (let i = 0; i < SCREENS.length; i++) {
    const el = $(SCREENS[i]);
    if (el) el.classList.toggle('on', SCREENS[i] === id);
  }
  // Scroll a freshly shown screen back to the top, otherwise the deck opens
  // halfway down after a long session.
  if (id) {
    const el = $(id);
    if (el) el.scrollTop = 0;
  }

  if (S.mode !== announced) {
    const from = announced;
    announced = S.mode;
    emit('mode', { from, to: S.mode });
  }
}

/** @param {boolean} on */
export function setHud(on) {
  $('hud').classList.toggle('on', on);
}

/* ---------- toast ---------- */

let toastTimer = null;

/**
 * Big centred message. Short, concrete, in the world's voice.
 * @param {string} msg
 * @param {'info'|'good'|'bad'} [tone]
 */
export function toast(msg, tone) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'show ' + (tone || 'info');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = tone || 'info'; }, FX.toastMs);
}

/** Red damage vignette. */
export function hitFlash() {
  const f = $('flash');
  f.classList.add('hit');
  setTimeout(() => f.classList.remove('hit'), FX.hitFlashMs);
}

/**
 * Anything can ask for a toast by emitting on the bus, which keeps gameplay
 * modules free of DOM knowledge.
 */
on('toast', p => toast(p.msg, p.tone));
