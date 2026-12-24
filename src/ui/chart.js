/**
 * The chart: where the docks are, where she is, and where she is going.
 *
 * One drawing, used twice. On the deck it is a card, and choosing from it is
 * how a trip begins. In the air it opens on M over the top of the flight,
 * which HOLDS STILL while it is up: main.js stops stepping the flight and
 * flight/input.js stops listening to the hands. A child reading a map is not
 * also dodging.
 *
 * Each chart is a map and a list of the same docks. The map is for looking and
 * for a mouse or a finger. The list is the way in for the keyboard, it is what
 * a screen reader is given, and it is where the figures are written out.
 *
 * NOTHING HERE RUNS EVERY FRAME. A chart is drawn when it opens, when a course
 * is picked and when its box changes size. She is moored or the flight is
 * paused, so nothing on it can move in between.
 *
 * TO SAY MORE ABOUT A DOCK (what it buys, what ore is near, how dangerous it
 * is), add rows to `stationRows`. Nothing else needs to know.
 */

import { CHART, LEG, PLACES, STATIONS } from '../data.js';
import { S } from '../state.js';
import { on, emit } from '../bus.js';
import { currentLeg, setCourse } from '../flight/leg.js';
import { origin } from '../flight/places.js';
import { shipPos } from '../flight/pose.js';
import { nav, bearingOf } from '../flight/nav.js';
import { holdHands } from '../flight/input.js';
import { $ } from './screens.js';

/* ============================================================
   THE FIGURES
   ============================================================ */

/** Where she is on the planet, moored or flying. @returns {{x:number,y:number,z:number}} */
function whereSheIs() {
  if (!currentLeg()) return PLACES[S.at];
  return { x: shipPos.x + origin.x, y: shipPos.y + origin.y, z: shipPos.z + origin.z };
}

/** Is she tied up at this dock now. */
function mooredAt(name) { return !currentLeg() && S.at === name; }

/** How far a dock is from her, straight there, in units. @param {string} name */
export function howFar(name) {
  const p = PLACES[name], q = whereSheIs();
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

/** "840 m", "2.5 km" @param {number} units */
export function distanceText(units) {
  return units >= 1000 ? (units / 1000).toFixed(1) + ' km' : Math.round(units / 10) * 10 + ' m';
}

/** How long that is at full ahead. "50 s", "1 min 15 s" @param {number} units */
export function timeText(units) {
  const step = CHART.timeStep;
  const s = Math.max(step, Math.round(units / LEG.forwardSpeed / step) * step);
  const m = Math.floor(s / 60), left = s % 60;
  return ((m ? m + ' min ' : '') + (left ? left + ' s' : '')).trim();
}

/** "2.5 km, 1 min 15 s" for anywhere else that names a dock. @param {string} name */
export function farText(name) {
  const d = howFar(name);
  return distanceText(d) + ', ' + timeText(d);
}

/** How much higher than her a dock is, to the nearest ten, or 0 for level. */
function higherBy(name) {
  const d = PLACES[name].y - whereSheIs().y;
  return Math.abs(d) < CHART.sameHeight ? 0 : Math.round(d / 10) * 10;
}

/**
 * Everything the chart says about a dock, in the order it is said.
 *
 * THE HOOK for whatever a dock comes to be known for. A row is
 * `{ key, text }`, with `label` in front of the text if it needs one, as in
 * `{ key: 'buys', label: 'Buys', text: 'Lamp Coils', more: true }`. Rows
 * marked `more` are kept for the dock she is steering for, so seven docks do
 * not become seven paragraphs.
 *
 * @param {string} name
 * @returns {Array<{key:string, text:string, label?:string, more?:boolean}>}
 */
export function stationRows(name) {
  if (mooredAt(name)) return [{ key: 'here', text: 'You are moored here' }];
  const up = higherBy(name);
  return [
    { key: 'far', text: farText(name) },
    { key: 'high', text: up ? Math.abs(up) + ' m ' + (up > 0 ? 'higher' : 'lower') : 'level' },
    { key: 'been', text: S.visited.indexOf(name) >= 0 ? 'been there' : 'new to you' }
  ];
}

/* ============================================================
   ONE CHART
   ============================================================ */

/**
 * Build a chart into a box on the page.
 * @param {HTMLElement} host
 * @param {function():void} onPick told once the course has been changed
 * @returns {{draw:function():void, step:function(number):void}}
 */
export function createChart(host, onPick) {
  const map = el('div', 'chartmap');
  // The list says all of this in words, so a reader is not told it twice.
  map.setAttribute('aria-hidden', 'true');
  const list = el('div', 'chartlist');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Where to go');
  host.appendChild(map);
  host.appendChild(list);

  // Built once and only written to after that, so the keyboard never loses
  // its place when a course is picked.
  const rows = {};
  for (let i = 0; i < STATIONS.length; i++) rows[STATIONS[i]] = makeRow(STATIONS[i]);
  const none = makeRow(null);
  let order = '';

  function makeRow(name) {
    const b = el('button', 'chartrow' + (name ? '' : ' none'));
    b.type = 'button';
    b.dataset.focus = 'chart:' + (name || 'none');
    b.addEventListener('click', () => pick(name));
    return b;
  }

  function pick(name) {
    emit('ui:click', {});
    if (!setCourse(name)) return;
    draw();
    onPick();
  }

  // The whole mark is the target, the name under it included.
  map.addEventListener('click', e => {
    const mark = e.target.closest && e.target.closest('[data-station]');
    if (mark) pick(mark.getAttribute('data-station'));
  });

  list.addEventListener('keydown', e => {
    const way = arrowWay(e);
    if (way) { e.preventDefault(); step(way); }
  });

  /** Move the keyboard along the list. @param {number} way 1 down, -1 up */
  function step(way) {
    const all = Array.prototype.filter.call(list.children, b => !b.disabled);
    const at = all.indexOf(document.activeElement);
    all[at < 0 ? 0 : (at + way + all.length) % all.length].focus();
  }

  function draw() {
    const near = STATIONS.slice().sort((a, b) => howFar(a) - howFar(b));
    for (let i = 0; i < near.length; i++) paintRow(rows[near[i]], near[i]);
    none.innerHTML = '<span class="cname">NO COURSE, JUST FLY</span>'
      + '<span class="cfacts">Go and look. Any dock will take you in.</span>';
    none.setAttribute('aria-pressed', S.course ? 'false' : 'true');
    // Nearest first. Only moved when the order has really changed, because
    // moving a button takes the keyboard off it.
    if (near.join() !== order) {
      order = near.join();
      for (let i = 0; i < near.length; i++) list.appendChild(rows[near[i]]);
      list.appendChild(none);
    }
    paintMap(map);
  }

  // A chart drawn before its screen is showing has no size to be drawn at.
  new ResizeObserver(() => paintMap(map)).observe(map);

  return { draw, step };
}

/** @param {HTMLElement} b @param {string} name */
function paintRow(b, name) {
  const steering = S.course === name;
  const facts = stationRows(name).filter(r => !r.more || steering);
  b.innerHTML = '<span class="cname">' + name.toUpperCase()
    + (S.mission && S.mission.station === name ? '<span class="ctag job">CONTRACT</span>' : '')
    + (steering ? '<span class="ctag">COURSE</span>' : '') + '</span>'
    + '<span class="cfacts">' + facts.map(r => '<span class="f_' + r.key + '">'
      + (r.label ? r.label + ' ' : '') + r.text + '</span>').join('') + '</span>';
  b.disabled = mooredAt(name);
  b.setAttribute('aria-pressed', steering ? 'true' : 'false');
}

/* ============================================================
   THE MAP
   ============================================================ */

/**
 * Draw the map to fit its box. NORTH IS UP, so x runs across and z runs down.
 *
 * Drawn at the box's own size in pixels rather than scaled to it, so the names
 * are the same size to read on a phone as on a desk.
 * @param {HTMLElement} box
 */
function paintMap(box) {
  const w = box.clientWidth, h = box.clientHeight;
  if (w < 60 || h < 60) return;

  const at = whereSheIs();
  const flying = !!currentLeg();

  // Every dock, and her too, however far off the edge of things she has gone.
  let x0 = at.x, x1 = at.x, z0 = at.z, z1 = at.z;
  for (let i = 0; i < STATIONS.length; i++) {
    const p = PLACES[STATIONS[i]];
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  // On a phone the docks are closer together than their names are long. Held
  // sideways there is only room for the names, and the list is right beside it
  // with the times.
  const terse = h < CHART.terseBelow;
  const small = terse || w < CHART.smallBelow;
  const P = terse ? CHART.padTerse : CHART.pad;
  const k = Math.min((w - P.side * 2) / (x1 - x0), (h - P.top - P.bottom) / (z1 - z0));
  const ox = (w - (x1 - x0) * k) / 2 - x0 * k;
  const oy = P.top + (h - P.top - P.bottom - (z1 - z0) * k) / 2 - z0 * k;
  const px = x => +(ox + x * k).toFixed(1);
  const py = z => +(oy + z * k).toFixed(1);

  let s = '<svg' + (small ? ' class="small"' : '') + ' viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">';
  s += paintSky(w, h) + paintGrid(w, h, px, py);

  // How far she gets in a minute, and in two. Worth more than a scale bar to
  // somebody who has never had to use one.
  const hx = px(at.x), hy = py(at.z);
  for (let i = 1; i <= CHART.rings; i++) {
    const r = LEG.forwardSpeed * 60 * i * k;
    s += '<circle class="cring" cx="' + hx + '" cy="' + hy + '" r="' + r.toFixed(1) + '"/>'
      + (terse ? '' : '<text class="cringlab" x="' + (hx + r * 0.707 + 3).toFixed(1) + '" y="' + (hy + r * 0.707 + 9).toFixed(1) + '">'
      + i + ' MIN</text>');
  }

  if (S.course && PLACES[S.course]) {
    const c = PLACES[S.course];
    s += '<line class="ccourse" x1="' + hx + '" y1="' + hy + '" x2="' + px(c.x) + '" y2="' + py(c.z) + '"/>';
  }

  s += paintRose(w - 34, 38);
  for (let i = 0; i < STATIONS.length; i++) s += paintDock(STATIONS[i], px, py, w, small, terse);

  // Moored she is drawn facing the way she will cast off.
  let face = nav.heading;
  if (!flying) face = S.course ? bearingOf(PLACES[S.course].x - at.x, PLACES[S.course].z - at.z) : 0;
  s += '<g class="cship" transform="translate(' + hx + ' ' + hy + ') rotate(' + (face * 180 / Math.PI).toFixed(1) + ') scale(1.25)">'
    + '<path class="fin" d="M-8 15L0 4L8 15L0 11Z"/><ellipse rx="5" ry="12"/><path class="nose" d="M-4.6 -6Q-3 -12.6 0 -14Q3 -12.6 4.6 -6Z"/></g>';

  box.innerHTML = s + '</svg>';
}

/** Bands of cloud, the way the giant wears them. The same ones every time. */
function paintSky(w, h) {
  let s = '';
  for (let i = 0; i < 9; i++) {
    const y = h * (i + 0.5) / 9, a = 5 + (i * 7) % 9, wide = h / (14 + (i * 5) % 13);
    s += '<path class="cband' + (i % 2 ? ' dark' : '') + '" stroke-width="' + wide.toFixed(1) + '" d="M-10 ' + y.toFixed(1)
      + 'C' + (w * 0.3).toFixed(1) + ' ' + (y - a).toFixed(1) + ' ' + (w * 0.6).toFixed(1) + ' ' + (y + a * 1.6).toFixed(1)
      + ' ' + (w + 10) + ' ' + (y - a * 0.4).toFixed(1) + '"/>';
  }
  return s;
}

function paintGrid(w, h, px, py) {
  const g = CHART.grid, k = px(g) - px(0);
  let d = '';
  for (let x = ((px(0) % k) + k) % k; x < w; x += k) d += 'M' + x.toFixed(1) + ' 0V' + h;
  for (let y = ((py(0) % k) + k) % k; y < h; y += k) d += 'M0 ' + y.toFixed(1) + 'H' + w;
  return '<path class="cgrid" d="' + d + '"/>';
}

function paintRose(x, y) {
  return '<g class="crose" transform="translate(' + x + ' ' + y + ')"><circle r="15"/>'
    + '<path d="M0 -20L4 0L0 20L-4 0Z"/><path class="dim" d="M-15 0L0 -3L15 0L0 3Z"/>'
    + '<path class="north" d="M0 -20L4 0L-4 0Z"/><text y="-23">N</text></g>';
}

/** One dock: a ring, filled in once she has been there, and its name. */
function paintDock(name, px, py, w, small, terse) {
  const p = PLACES[name], x = px(p.x), y = py(p.z);
  const here = mooredAt(name), up = here ? 0 : higherBy(name);
  const cls = 'cdock' + (S.visited.indexOf(name) >= 0 ? ' been' : '')
    + (S.course === name ? ' course' : '') + (here ? ' here' : '');
  // A name near the edge leans in from it rather than running off the map.
  const half = name.length * (small ? 3.4 : 3.9) + 4;
  const tx = Math.max(half, Math.min(w - half, x)) - x;
  let s = '<g class="' + cls + '" transform="translate(' + x + ' ' + y + ')"'
    + (here ? '' : ' data-station="' + name + '"') + '>'
    + '<rect class="hit" x="' + (tx - half) + '" y="-20" width="' + half * 2 + '" height="60"/>'
    + '<circle class="rim" r="' + (here ? 17 : 9) + '"/><circle class="hub" r="' + (here ? 0 : 4) + '"/>';
  if (S.mission && S.mission.station === name) {
    // The crate she owes them, hung over the dock.
    s += '<g class="ccrate" transform="translate(0 ' + (here ? -27 : -19) + ')"><rect x="-6" y="-6" width="12" height="12"/><path d="M-6 -6L6 6M6 -6L-6 6"/></g>';
  }
  s += '<text class="nm" x="' + tx + '" y="' + (here ? 30 : 23) + '">' + name.toUpperCase() + '</text>'
    + (terse || (here && small) ? '' : '<text class="tm" x="' + tx + '" y="' + (here ? 44 : 36) + '">'
    + (here ? 'YOU ARE HERE' : (up ? (up > 0 ? '\u25B2 ' : '\u25BC ') : '') + timeText(howFar(name))) + '</text>');
  return s + '</g>';
}

/* ============================================================
   IN THE AIR
   ============================================================ */

let open = false;
/** @type {{draw:Function, step:Function}|null} */
let flightChart = null;
/** Set by main, so this need not reach into the simulation. @type {Function} */
let callTow = () => {};
/** The course when it was opened, so shutting it can say what has changed. */
let courseWas = null;

/** Is the chart up over the flight. The flight is not stepped while it is. */
export function isChartOpen() { return open; }

/** Wire the chart in the air. Call once at boot. @param {{tow:Function}} opts */
export function initChart(opts) {
  callTow = opts.tow;
  flightChart = createChart($('chart_body'), paintFlying);

  /*
   * Caught on the way DOWN, before anything else on the page hears it. With
   * the chart up every key belongs to the chart: E must not open the workshop
   * under it, a number must not spend ore, and C must not swap the view. The
   * browser still does its own work with them, so tab and enter are as usual.
   * The mute key is heard first and goes on working.
   */
  window.addEventListener('keydown', onKey, true);

  // And every press, drag and scroll. The window listeners steer her, fire the
  // gun and swing the camera on anything that reaches them.
  const root = $('chart');
  ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchmove'].forEach(n =>
    root.addEventListener(n, e => e.stopPropagation(), { passive: true }));

  const btn = $('chartbtn');
  ['pointerdown', 'pointerup'].forEach(n => btn.addEventListener(n, e => e.stopPropagation()));
  // Never given the focus by a mouse, or the space bar would press it again.
  btn.addEventListener('mousedown', e => e.preventDefault());
  btn.addEventListener('click', openChart);

  $('chart_close').addEventListener('click', closeChart);
  $('chart_go').addEventListener('click', closeChart);
  $('chart_tow').addEventListener('click', () => askTow(true));
  $('chart_towno').addEventListener('click', () => askTow(false));
  $('chart_towyes').addEventListener('click', () => { closeChart(); callTow(); });

  on('leg:end', closeChart);
}

export function openChart() {
  if (open || S.mode !== 'flight') return;
  open = true;
  courseWas = S.course;
  holdHands(true);
  askTow(false);
  $('chart').classList.add('on');
  $('hud').inert = true;
  flightChart.draw();
  paintFlying();
  // On the panel and not on a button in it. She may well be firing, and a
  // space bar that is already down would press whatever had the focus.
  $('chart').focus({ preventScroll: true });
  emit('chart:toggle', { open: true });
}

export function closeChart() {
  if (!open) return;
  open = false;
  $('chart').classList.remove('on');
  $('hud').inert = false;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  holdHands(false);
  if (S.course !== courseWas) {
    emit('toast', { msg: S.course ? 'STEER FOR ' + S.course.toUpperCase() : 'NO COURSE, JUST FLY', tone: 'good' });
  }
  emit('chart:toggle', { open: false });
}

function paintFlying() {
  $('chart_go').textContent = S.course ? 'FLY ON TO ' + S.course.toUpperCase() : 'FLY ON';
}

/** Swap the tow button for the question, or back. @param {boolean} asking */
function askTow(asking) {
  const leg = currentLeg();
  $('chart_foot').hidden = asking;
  $('chart_ask').hidden = !asking;
  if (!asking) return;
  $('chart_asktext').textContent = 'A tug will pull her back to ' + (leg ? leg.from : S.at)
    + ', where this trip began. You keep all your ore and crates.';
  $('chart_towno').focus();
}

/** @param {KeyboardEvent} e @returns {number} */
function arrowWay(e) { return e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; }

/** @param {KeyboardEvent} e */
function onKey(e) {
  if (S.mode !== 'flight') return;
  const k = (e.key || '').toLowerCase();
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey;

  if (!open) {
    if (k === 'm' && plain && !e.repeat) { e.stopImmediatePropagation(); openChart(); }
    return;
  }
  e.stopImmediatePropagation();
  if (!plain) return;
  if ((k === 'm' || k === 'escape') && !e.repeat) { e.preventDefault(); closeChart(); return; }
  const way = arrowWay(e);
  if (way) { e.preventDefault(); flightChart.step(way); }
  // A key still held from flying her is not an answer to anything.
  if (e.repeat && (k === ' ' || k === 'enter')) e.preventDefault();
}

/* ---------- helpers ---------- */

function el(tag, cls) {
  const n = document.createElement(tag);
  n.className = cls;
  return n;
}
