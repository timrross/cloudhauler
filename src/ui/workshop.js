/**
 * The workshop panel: build cargo and patch the hull without leaving the helm.
 *
 * WHAT THIS REPLACED, AND WHY. The work used to be done at two benches inside
 * the cabin. Q and E swung the pilot's chair sixty degrees round to face one,
 * and a second key did the job. It read well on paper and it did not work for
 * the child flying her: the gun went dead while the chair was turned and
 * nothing said so, the view stayed locked sideways while the ship flew on, the
 * boards said PRESS E for a job that was on the space bar, the chase camera
 * showed nothing at all, and a touch player who tapped BUILD could never get
 * back to the controls. The complaint was one line: it should be easy.
 *
 * So it is a panel now, and it follows three rules.
 *
 *   One key. E opens it and E shuts it, in either view. Escape shuts it too.
 *
 *   Nothing stops. Steering, the throttle and the gun all carry on with it
 *   open. There is no mode to be in and so no mode to be stuck in.
 *
 *   Nothing is hidden. Every recipe has a row and a number, every row says
 *   what it costs against what she is carrying, and a row that cannot be done
 *   says why in words. The pilot picks; the panel never picks for them.
 *
 * WHAT IT COSTS A FRAME. Closed, it asks `workshopState()` whether there is
 * anything worth doing, compares one boolean and returns. Open, it compares
 * one string as well. The DOM is only written on a frame where something the
 * panel shows has actually changed, and then only the rows that changed. The
 * row elements themselves are built once and kept, which is also what lets a
 * row flash: a flash on a node that is about to be thrown away is not seen.
 *
 * The rows are plain data from `workshop-rows.js`, which the cockpit's benches
 * and the trials read as well. Nothing in here decides what is allowed.
 */

import { ORE } from '../data.js';
import { S } from '../state.js';
import { on, emit } from '../bus.js';
import { craftNow, repairNow } from '../economy.js';
import { workshopState, WORK_ROW_COUNT } from '../workshop-rows.js';
import { touchActive } from '../flight/input.js';
import { $ } from './screens.js';

/** Is the panel showing. The only state this module has that is not a cache. */
let open = false;

/** Every node this module writes to, resolved once at boot. */
const dom = {
  col: null, panel: null, chip: null, chipLab: null,
  /** @type {Array<{root:HTMLElement,key:HTMLElement,name:HTMLElement,mark:HTMLElement,cost:HTMLElement,note:HTMLElement}>} */
  rows: []
};

/** What was last written, so nothing is written twice. */
const last = { key: null, sigs: [], work: null, touch: null, open: null };

/** Element id of a row, by its place in the list. The training rings these. */
export function workshopRowId(i) { return 'ws_row' + i; }

/** @returns {boolean} is the panel open */
export function isWorkshopOpen() { return open; }

/* ============================================================
   BUILD, ONCE
   ============================================================ */

/** @param {string} tag @param {string} cls @returns {HTMLElement} */
function el(tag, cls) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
}

/**
 * Make the four rows and wire the keys. Call once at boot.
 *
 * The rows are buttons, for a mouse and for a finger, but they are kept out of
 * the tab order and never allowed to take focus. Space is the gun: a row that
 * held the focus after a click would be pressed again by every burst fired
 * for the rest of the leg. The keyboard's way in is E and the number keys.
 */
export function initWorkshop() {
  dom.col = $('sidecol');
  dom.panel = $('workshop');
  dom.chip = $('workchip');
  dom.chipLab = $('workchiplab');
  const host = $('workrows');
  if (!dom.panel || !dom.chip || !host) return;

  for (let i = 0; i < WORK_ROW_COUNT; i++) {
    const root = el('button', 'wsrow');
    root.type = 'button';
    root.id = workshopRowId(i);
    root.tabIndex = -1;

    const key = el('span', 'wskey');
    key.setAttribute('aria-hidden', 'true');
    const body = el('span', 'wsbody');
    const top = el('span', 'wstop');
    const name = el('span', 'wsname');
    const mark = el('span', 'wsmark');
    const cost = el('span', 'wscost');
    const note = el('span', 'wsnote');

    top.appendChild(name);
    top.appendChild(mark);
    body.appendChild(top);
    body.appendChild(cost);
    body.appendChild(note);
    root.appendChild(key);
    root.appendChild(body);
    host.appendChild(root);

    // On the press, not the release: this is a thing done in the middle of a
    // fight, and a quarter of a second waiting for a click is a bolt taken.
    root.addEventListener('pointerdown', e => { if (pressed(e)) act(i); });
    dom.rows.push({ root, key, name, mark, cost, note });
    last.sigs.push(null);
  }

  dom.chip.addEventListener('pointerdown', e => { if (pressed(e)) toggleWorkshop(); });

  // Everything inside the column that takes the pointer keeps it. The window
  // listeners in flight/input.js steer and fire on any press that reaches
  // them, and a tap on BUILD must not also be a tap on the sky behind it.
  const keep = [dom.panel, dom.chip];
  for (let i = 0; i < keep.length; i++) {
    keep[i].addEventListener('pointerdown', swallow);
    keep[i].addEventListener('click', swallow);
    // Stops the button taking focus from a mouse. See the note above on space.
    keep[i].addEventListener('mousedown', e => e.preventDefault());
  }

  window.addEventListener('keydown', onKey);

  // A leg that has ended has no workshop. Listening for both, because the
  // mode changes first and the frame loop that would have noticed stops with it.
  on('leg:end', closeWorkshop);
  on('mode', p => { if (!p || p.to !== 'flight') closeWorkshop(); });
  // And a new one starts shut, with nothing trusted from the last.
  on('leg:start', () => { closeWorkshop(); forget(); });

  paintOpen();
}

/** @param {Event} e */
function swallow(e) { e.stopPropagation(); }

/**
 * Is this a press that means it: the main button, or a finger. Also stops it
 * going any further, and stops the browser turning it into a focus or a drag.
 * @param {PointerEvent} e
 * @returns {boolean}
 */
function pressed(e) {
  e.stopPropagation();
  e.preventDefault();
  return !(e.pointerType === 'mouse' && e.button !== 0);
}

/* ============================================================
   KEYS
   ============================================================ */

/**
 * E, Escape and the number keys.
 *
 * Our own listener, because flight/input.js only reports what the hands are
 * doing and these are not flight controls. None of them is a key it reads:
 * the helm is W A S D, the engine room is the arrows and shift, the gun is
 * space, C and V swap the view, M is the chart and N the sound.
 *
 * The numbers only mean anything while the panel is up. With it shut they do
 * nothing at all, so a stray hand on the top row cannot spend the hold.
 *
 * @param {KeyboardEvent} e
 */
function onKey(e) {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (S.mode !== 'flight') return;
  const k = (e.key || '').toLowerCase();

  if (k === 'e') { e.preventDefault(); toggleWorkshop(); return; }
  if (!open) return;
  if (k === 'escape') { e.preventDefault(); closeWorkshop(); return; }

  const n = digitOf(e);
  if (n >= 1 && n <= WORK_ROW_COUNT) { e.preventDefault(); act(n - 1); }
}

/**
 * Which number key this is, 0 to 9, or -1 for anything else.
 *
 * Read off the key's POSITION first and its character second. Shift is one of
 * the two keys for full ahead, and with shift held the character a number key
 * sends is a punctuation mark, so a pilot under way could open the panel and
 * then find none of its numbers worked. Position also keeps the top row
 * working on a keyboard that needs shift for its digits.
 *
 * @param {KeyboardEvent} e
 * @returns {number}
 */
function digitOf(e) {
  const c = e.code || '';
  if (c.length === 6 && c.indexOf('Digit') === 0) return c.charCodeAt(5) - 48;
  if (c.length === 7 && c.indexOf('Numpad') === 0) return c.charCodeAt(6) - 48;
  const k = e.key || '';
  return k.length === 1 && k >= '0' && k <= '9' ? k.charCodeAt(0) - 48 : -1;
}

/* ============================================================
   OPEN AND SHUT
   ============================================================ */

/** Open it if it is shut, shut it if it is open. Flight only. */
export function toggleWorkshop() {
  if (open) closeWorkshop(); else openWorkshop();
}

export function openWorkshop() {
  if (open || S.mode !== 'flight') return;
  open = true;
  paintOpen();
  // Drawn now rather than on the next frame, so the panel never appears empty.
  syncWorkshop();
  emit('workshop:toggle', { open: true });
}

export function closeWorkshop() {
  if (!open) return;
  open = false;
  paintOpen();
  emit('workshop:toggle', { open: false });
}

/** Show or hide the panel, and keep the chip honest about what E will do. */
function paintOpen() {
  if (last.open === open) return;
  last.open = open;
  if (dom.panel) dom.panel.classList.toggle('on', open);
  // The stylesheet stows the manifest on a short screen while this is up.
  if (dom.col) dom.col.classList.toggle('open', open);
  if (dom.chip) dom.chip.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (dom.chipLab) dom.chipLab.textContent = open ? 'CLOSE' : 'WORKSHOP';
}

/* ============================================================
   DO THE WORK
   ============================================================ */

/**
 * Build or patch whatever is on row `i`.
 *
 * The economy has the last word and says its own piece when it refuses, on the
 * bus, which the toast and the audio pick up. All this adds is the flash on
 * the row itself, so the answer lands where the eye already is.
 *
 * @param {number} i place in the list, 0 at the top
 */
function act(i) {
  if (!open || S.mode !== 'flight') return;
  const row = workshopState().rows[i];
  if (!row) return;

  const did = row.kind === 'patch' ? repairNow() : craftNow(row.id);
  if (did) flash(i, 'done');
  // A ready row that said no was only on its cooldown, a second press landing
  // on the heels of the first. That is not a mistake and gets no red flash.
  else if (!row.ready) flash(i, 'deny');
}

/**
 * Flash a row. The class is taken off and put back with a layout read in
 * between, which is what makes the same animation run again on a second press.
 * @param {number} i @param {'done'|'deny'} cls
 */
function flash(i, cls) {
  const r = dom.rows[i];
  if (!r) return;
  r.root.classList.remove('done', 'deny');
  void r.root.offsetWidth;
  r.root.classList.add(cls);
}

/* ============================================================
   PER FRAME
   ============================================================ */

/**
 * Keep the chip and the panel true. Called once a frame during flight.
 *
 * Shut, this is one function call and two compares. Open, it is three.
 */
export function syncWorkshop() {
  if (!dom.chip) return;
  const ws = workshopState();

  // The chip glows when opening the panel would be worth it.
  if (ws.anyReady !== last.work) {
    last.work = ws.anyReady;
    dom.chip.classList.toggle('work', ws.anyReady);
  }

  // A finger has no keys, so the key caps come off for it. Recomputed from the
  // live flag rather than latched, the same way the autofire is.
  if (touchActive !== last.touch) {
    last.touch = touchActive;
    if (dom.col) dom.col.classList.toggle('touch', touchActive);
  }

  if (!open || ws.key === last.key) return;
  last.key = ws.key;

  for (let i = 0; i < dom.rows.length; i++) {
    const row = ws.rows[i];
    if (!row || row.sig === last.sigs[i]) continue;
    last.sigs[i] = row.sig;
    paintRow(dom.rows[i], row);
  }
}

/**
 * Write one row. Only ever called for a row whose `sig` has changed.
 * @param {{root:HTMLElement,key:HTMLElement,name:HTMLElement,mark:HTMLElement,cost:HTMLElement,note:HTMLElement}} r
 * @param {import('../workshop-rows.js').WorkRow} row
 */
function paintRow(r, row) {
  r.root.classList.toggle('ready', row.ready);
  // Not `disabled`: a disabled button swallows the press without telling
  // anyone, and a row that is not ready still owes the player a reason.
  r.root.setAttribute('aria-disabled', row.ready ? 'false' : 'true');

  r.key.textContent = row.key;
  r.name.textContent = row.name;
  r.mark.textContent = row.mark;
  r.mark.classList.toggle('contract', !!row.contract);

  // "5/3 ferrite": what she has, over what it takes.
  r.cost.textContent = '';
  for (let i = 0; i < row.cost.length; i++) {
    const c = row.cost[i];
    const chip = el('span', 'wsore' + (c.short ? ' short' : ''));
    const dot = el('span', 'dot');
    dot.style.background = ORE[c.ore] ? ORE[c.ore].ui : '#888';
    const n = el('b');
    n.textContent = c.have + '/' + c.need;
    chip.appendChild(dot);
    chip.appendChild(n);
    chip.appendChild(document.createTextNode(' ' + c.name));
    r.cost.appendChild(chip);
  }

  // One line under the cost: why not, or what it will cost the contract.
  const note = row.reason || row.warning;
  r.note.textContent = note;
  r.note.className = 'wsnote' + (row.reason ? ' reason' : (row.warning ? ' warn' : ''));

  r.root.setAttribute('aria-label',
    row.key + ', ' + row.name + '. ' + (row.ready ? 'Ready. ' : '') + (row.mark ? row.mark + '. ' : '') + note);
}

/**
 * Forget what was drawn, so the first frame of a leg writes everything rather
 * than trusting a panel left over from the last one.
 */
function forget() {
  last.key = null;
  last.work = null;
  last.touch = null;
  for (let i = 0; i < last.sigs.length; i++) last.sigs[i] = null;
}
