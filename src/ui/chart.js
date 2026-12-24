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
 * ONE DOCK AT A TIME IS TOLD IN FULL, over the map: the one under the mouse, or
 * with the keyboard on it, or else the one she is steering for. The other six
 * keep to a name, a time and a few small pictures, or it could not be read.
 *
 * TO SAY MORE ABOUT A DOCK (how dangerous it is, say), add rows to
 * `stationRows`. Nothing else needs to know.
 */

import { CHART, GOOD_NAME, LEG, ORE, ORE_KEYS, PLACES, STARS, STATIONS } from '../data.js';
import { S, boundFor, missionReady } from '../state.js';
import { bestRound, plannedStops, sellPriceFresh, sellableCount, starsAt, toNextStar } from '../economy.js';
import { on, emit } from '../bus.js';
import { currentLeg, setCourse } from '../flight/leg.js';
import { origin, wantedAt, mainOreAt, oreAt } from '../flight/places.js';
import { shipPos } from '../flight/pose.js';
import { nav, bearingOf } from '../flight/nav.js';
import { holdHands } from '../flight/input.js';
import { $ } from './screens.js';
import { goodMark, goodShape, oreLumps, starMarks } from './marks.js';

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
 * marked `more` are kept for the dock being looked at, so seven docks do not
 * become seven paragraphs. A row with `html` is drawn with that instead of its
 * text, for the ones with pictures in.
 *
 * WHAT SHE HAS NOT SEEN IS HEARSAY. Every dock says what it is short of and
 * what rock is round it, so a trip can always be planned, but what it pays is
 * only written down once she has been there to read the board.
 *
 * @param {string} name
 * @returns {Array<{key:string, text:string, label?:string, html?:string, more?:boolean}>}
 */
export function stationRows(name) {
  const been = S.visited.indexOf(name) >= 0, rows = [];
  if (mooredAt(name)) rows.push({ key: 'here', text: 'You are moored here' });
  else {
    const up = higherBy(name);
    rows.push({ key: 'far', text: farText(name) },
      { key: 'high', text: up ? Math.abs(up) + ' m ' + (up > 0 ? 'higher' : 'lower') : 'level' });
    if (!been) rows.push({ key: 'new', text: 'new to you' });
  }

  rows.push({ key: 'known', text: PLACES[name].known, more: true });
  rows.push(wantsRow(name, been));

  const main = ORE[mainOreAt(name)].name.toLowerCase();
  rows.push({ key: 'ore', text: 'Mostly ' + main + ' rocks', html: oreLumps(name) + 'mostly ' + main, more: true });

  const stars = starsAt(name), next = toNextStar(name);
  const toGo = next + (next === 1 ? ' job' : ' jobs');
  const text = !stars ? toGo + ' wins a star'
    : '+' + Math.round(stars * STARS.pays * 100) + '% pay' + (next ? ', ' + toGo + ' to next' : '');
  rows.push({ key: 'stars', text, html: starMarks(stars) + text, more: true });

  for (const m of S.missions) {
    if (m.station !== name) continue;
    const have = Math.min(m.qty, S.goods[m.good]);
    const job = m.qty + ' \u00D7 ' + GOOD_NAME[m.good] + ' for ' + m.pay;
    const made = have >= m.qty ? 'aboard' : have + ' made';
    rows.push({ key: 'job', label: 'Job', text: job + ', ' + made, more: true,
      html: goodMark(m.good) + job + ' <span class="' + (have >= m.qty ? 'done' : '') + '">(' + made + ')</span>' });
  }
  return rows;
}

/** What a dock is short of, and what it gives for one if she has been to see. */
function wantsRow(name, been) {
  const goods = wantedAt(name);
  if (!goods.length) return { key: 'wants', label: 'Wants', text: 'nothing special. A fair price for everything.', more: true };
  // Against the price where she is standing, which in the air is nowhere.
  const against = !currentLeg() && name !== S.at;
  const say = g => GOOD_NAME[g] + (been ? ' ' + sellPriceFresh(g, name) + (against ? ' (' + sellPriceFresh(g) + ' here)' : '') : '');
  return {
    key: 'wants', label: been ? 'Wants' : 'They say it wants', text: goods.map(say).join(', '), more: true,
    html: goods.map(g => '<span class="want">' + goodMark(g) + GOOD_NAME[g]
      + (been ? ' <b>' + sellPriceFresh(g, name) + '</b>' + (against ? '<small>' + sellPriceFresh(g) + ' here</small>' : '') : '')
      + '</span>').join('')
  };
}

/* ============================================================
   ONE CHART
   ============================================================ */

/**
 * Build a chart into a box on the page.
 * @param {HTMLElement} host
 * @param {function():void} onPick told once the course has been changed
 * @returns {{draw:function():void, step:function(number):void, look:function(string|null):void}}
 *   `look` shows a dock without steering for it, and null goes back to her course
 */
export function createChart(host, onPick) {
  const map = el('div', 'chartmap');
  // The list says all of this in words, so a reader is not told it twice.
  map.setAttribute('aria-hidden', 'true');
  const list = el('div', 'chartlist');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Where to go');
  // The dock being looked at, in full.
  const card = el('div', 'chartlook');
  card.setAttribute('aria-live', 'polite');
  host.appendChild(card);
  host.appendChild(map);
  host.appendChild(list);

  // Built once and only written to after that, so the keyboard never loses
  // its place when a course is picked.
  const rows = {};
  for (let i = 0; i < STATIONS.length; i++) rows[STATIONS[i]] = makeRow(STATIONS[i]);
  const none = makeRow(null);
  let order = '';
  /** The dock under the mouse or the keyboard. @type {string|null} */
  let looking = null;

  function makeRow(name) {
    const b = el('button', 'chartrow' + (name ? '' : ' none'));
    b.type = 'button';
    b.dataset.focus = 'chart:' + (name || 'none');
    if (name) b.dataset.look = name;
    b.addEventListener('click', () => pick(name));
    return b;
  }

  function pick(name) {
    emit('ui:click', {});
    if (!setCourse(name)) return;
    draw();
    onPick();
  }

  function look(name) {
    if (name === looking) return;
    looking = name;
    paintLook();
  }

  function paintLook() {
    const name = looking || S.course || (currentLeg() ? nearest() : S.at);
    card.innerHTML = lookHtml(name);
    markLook(map, looking);
    for (const n in rows) rows[n].classList.toggle('look', n === looking);
  }

  /**
   * The card keeps the height of the fullest dock there is. If it grew and
   * shrank, the map and the list would slide about under the mouse that was
   * choosing from them.
   */
  function holdHeight() {
    card.style.minHeight = '';
    let most = 0;
    for (const n of STATIONS) {
      card.innerHTML = lookHtml(n);
      most = Math.max(most, card.offsetHeight);
    }
    card.style.minHeight = most + 'px';
  }

  // Looking is only ever a mouse passing over, or the keyboard landing on it.
  // A button given the focus by a click has been picked, not looked at.
  map.addEventListener('pointerover', e => {
    const mark = e.target.closest && e.target.closest('[data-look]');
    look(mark ? mark.getAttribute('data-look') : null);
  });
  map.addEventListener('pointerleave', () => look(null));
  list.addEventListener('pointerover', e => {
    const row = e.target.closest('.chartrow');
    look(row ? row.dataset.look || null : null);
  });
  list.addEventListener('pointerleave', () => look(null));
  list.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) look(e.target.dataset.look || null); });
  list.addEventListener('focusout', () => look(null));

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
    resize();
  }

  function resize() {
    holdHeight();
    paintMap(map);
    paintLook();
  }

  // A chart drawn before its screen is showing has no size to be drawn at.
  new ResizeObserver(resize).observe(map);

  return { draw, step, look };
}

/** The dock nearest her. */
function nearest() {
  return STATIONS.reduce((a, b) => (howFar(b) < howFar(a) ? b : a));
}

/** The card for one dock. @param {string} name */
function lookHtml(name) {
  const rows = stationRows(name);
  const line = r => '<div class="l_' + r.key + '">' + (r.label ? '<em>' + r.label + '</em>' : '') + (r.html || r.text) + '</div>';
  return '<div class="lookname">' + name.toUpperCase()
    + '<span>' + rows.filter(r => r.key === 'far' || r.key === 'here').map(r => r.text).join('. ') + '</span></div>'
    + rows.filter(r => r.more).map(line).join('');
}

/** @param {HTMLElement} b @param {string} name */
function paintRow(b, name) {
  const steering = S.course === name;
  const facts = stationRows(name).filter(r => !r.more), stars = starsAt(name);
  b.innerHTML = '<span class="cname">' + name.toUpperCase() + (stars ? starMarks(stars) : '')
    + (boundFor(name) ? '<span class="ctag job">CONTRACT</span>' : '')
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
  s += paintSky(w, h) + paintRocks(w, h, px, py, box.parentNode.id) + paintGrid(w, h, px, py);

  // How far she gets in a minute, and in two. Worth more than a scale bar to
  // somebody who has never had to use one.
  const hx = px(at.x), hy = py(at.z);
  for (let i = 1; i <= CHART.rings; i++) {
    const r = LEG.forwardSpeed * 60 * i * k;
    const at = terse ? null : ringSpot(hx, hy, r, w, h, px, py);
    s += '<circle class="cring" cx="' + hx + '" cy="' + hy + '" r="' + r.toFixed(1) + '"/>'
      + (at ? '<text class="cringlab" x="' + at.x.toFixed(1) + '" y="' + (at.y + 4).toFixed(1) + '">' + i + ' MIN</text>' : '');
  }

  if (S.course && PLACES[S.course]) {
    const c = PLACES[S.course];
    s += '<line class="ccourse" x1="' + hx + '" y1="' + hy + '" x2="' + px(c.x) + '" y2="' + py(c.z) + '"/>';
  }

  // Filled in by `markLook`: the way round everything she has said she will do.
  s += '<g class="croute"></g>' + paintRose(w - 34, 38) + (terse ? '' : paintKey(h));
  for (let i = 0; i < STATIONS.length; i++) s += paintDock(STATIONS[i], px, py, w, small, terse, flying ? { x: hx, y: hy } : null);

  // Moored she is drawn facing the way she will cast off.
  let face = nav.heading;
  if (!flying) face = S.course ? bearingOf(PLACES[S.course].x - at.x, PLACES[S.course].z - at.z) : 0;
  s += '<g class="cship" data-at="' + hx + ' ' + hy + '" transform="translate(' + hx + ' ' + hy + ') rotate(' + (face * 180 / Math.PI).toFixed(1) + ') scale(1.25)">'
    + '<path class="fin" d="M-8 15L0 4L8 15L0 11Z"/><ellipse rx="5" ry="12"/><path class="nose" d="M-4.6 -6Q-3 -12.6 0 -14Q3 -12.6 4.6 -6Z"/></g>';

  box.innerHTML = s + '</svg>';
}

/**
 * The rock out there, strewn over the whole map in its own colours, so that
 * "the aetherite is up north" is a thing that can be seen. Each lump is what
 * `oreAt` would really give for that spot, and is the same lump every time.
 * `id` keeps the colours of the two charts apart: one that borrowed them from
 * the other would lose them whenever the other was not on the screen.
 */
function paintRocks(w, h, px, py, id) {
  const g = CHART.rockGap, k = px(1000) / 1000 - px(0) / 1000;
  const d = ORE_KEYS.map(() => '');
  // Under them, the colour of what there is most of near each dock, stronger
  // the more of it there is.
  let tint = '<defs>' + ORE_KEYS.map(o => '<radialGradient id="' + id + '_' + o + '"><stop offset="0" stop-color="' + ORE[o].ui
    + '"/><stop offset="1" stop-color="' + ORE[o].ui + '" stop-opacity="0"/></radialGradient>').join('') + '</defs>';
  for (const n of STATIONS) {
    const p = PLACES[n], main = mainOreAt(n);
    const share = p.ore[ORE_KEYS.indexOf(main)] / p.ore.reduce((a, b) => a + b);
    tint += '<circle cx="' + px(p.x) + '" cy="' + py(p.z) + '" r="' + (CHART.tintReach * k).toFixed(1)
      + '" fill="url(#' + id + '_' + main + ')" opacity="' + (CHART.tint * share).toFixed(2) + '"/>';
  }
  const spot = { x: 0, y: 0, z: 0 };
  const i0 = Math.floor(-px(0) / k / g), i1 = Math.ceil((w - px(0)) / k / g);
  const j0 = Math.floor(-py(0) / k / g), j1 = Math.ceil((h - py(0)) / k / g);
  // A course laid from very far off would be a map of nothing but rock.
  if ((i1 - i0) * (j1 - j0) > 3000) return tint;
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const x = (i + 0.9 * dice(i, j, 1)) * g, z = (j + 0.9 * dice(i, j, 2)) * g;
      spot.x = x - origin.x; spot.z = z - origin.z;
      const r = 1.8 + dice(i, j, 4) * 2.2;
      d[ORE_KEYS.indexOf(oreAt(spot, dice(i, j, 3)))] += 'M' + (px(x) - r).toFixed(1) + ' ' + py(z)
        + 'l' + r.toFixed(1) + ' ' + (-r).toFixed(1) + 'l' + (r * 1.2).toFixed(1) + ' ' + (r * 0.7).toFixed(1)
        + 'l' + (-r * 0.5).toFixed(1) + ' ' + (r * 1.3).toFixed(1) + 'z';
    }
  }
  return tint + ORE_KEYS.map((o, i) => '<path class="crock" fill="' + ORE[o].ui + '" d="' + d[i] + '"/>').join('');
}

/** The same number between 0 and 1 for the same square, every time. */
function dice(i, j, salt) {
  const n = Math.sin(i * 127.1 + j * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Which colour is which ore. */
function paintKey(h) {
  let x = 10, s = '';
  for (const k of ORE_KEYS) {
    s += '<circle cx="' + x + '" cy="' + (h - 11) + '" r="4" fill="' + ORE[k].ui + '"/><text x="' + (x + 8) + '" y="' + (h - 7) + '">' + ORE[k].name.toUpperCase() + '</text>';
    x += 20 + ORE[k].name.length * 7;
  }
  return '<g class="ckey">' + s + '</g>';
}

/**
 * Light the dock being looked at, and lay the shortest way round it and
 * everywhere she is already bound. Written into the map that is there rather
 * than drawing a new one, because the mouse is on it.
 * @param {HTMLElement} box @param {string|null} name
 */
function markLook(box, name) {
  const route = box.querySelector('.croute');
  if (!route) return;
  box.querySelectorAll('.cdock').forEach(d => d.classList.toggle('look', d.getAttribute('data-look') === name));
  const stops = plannedStops();
  if (name && !mooredAt(name) && stops.indexOf(name) < 0) stops.push(name);
  // One stop that is her course has its own line already.
  if (!stops.length || (stops.length === 1 && stops[0] === S.course)) { route.innerHTML = ''; return; }
  const spot = n => box.querySelector('.cdock[data-look="' + n + '"]').getAttribute('data-at');
  route.innerHTML = '<path d="M' + box.querySelector('.cship').getAttribute('data-at') + 'L'
    + bestRound(stops, n => howFar(n) / LEG.forwardSpeed).order.map(spot).join('L') + '"/>';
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

/**
 * Where on a ring to write how long it is: the spot furthest from any dock and
 * its name. @returns {{x:number,y:number}|null} null if the ring is off the map
 */
function ringSpot(hx, hy, r, w, h, px, py) {
  let best = null, most = 26;
  for (let a = 0; a < 24; a++) {
    const x = hx + Math.cos(a * Math.PI / 12) * r, y = hy + Math.sin(a * Math.PI / 12) * r;
    // Clear of the edges, and of the compass and the key in their corners.
    if (x < 26 || x > w - 26 || y < 16 || y > h - 30 || (x > w - 80 && y < 80)) continue;
    // A dock's middle, for this, is between its ring and its name, and names
    // are wide, so across counts for less than down.
    const gap = Math.min(...STATIONS.map(n => Math.hypot((x - px(PLACES[n].x)) * 0.6, y - py(PLACES[n].z) - 14)));
    if (gap > most) { most = gap; best = { x, y }; }
  }
  return best;
}

/** One dock: a ring, filled in once she has been there, and its name. */
function paintDock(name, px, py, w, small, terse, ship) {
  const p = PLACES[name], x = px(p.x), y = py(p.z);
  const here = mooredAt(name), up = here ? 0 : higherBy(name);
  const cls = 'cdock' + (S.visited.indexOf(name) >= 0 ? ' been' : '')
    + (S.course === name ? ' course' : '') + (here ? ' here' : '');
  // A name near the edge leans in from it rather than running off the map.
  const half = name.length * (small ? 3.4 : 3.9) + 4;
  const tx = Math.max(half, Math.min(w - half, x)) - x;
  // Its name goes on the far side of her when she is lying across where it was.
  const over = !!ship && Math.abs(ship.x - x - tx) < half + 8 && ship.y > y + 2 && ship.y < y + 44;
  let s = '<g class="' + cls + '" transform="translate(' + x + ' ' + y + ')"'
    + ' data-look="' + name + '" data-at="' + x + ' ' + y + '"' + (here ? '' : ' data-station="' + name + '"') + '>'
    + '<rect class="hit" x="' + (tx - half) + '" y="-20" width="' + half * 2 + '" height="60"/>'
    + '<circle class="rim" r="' + (here ? 17 : 9) + '"/><circle class="hub" r="' + (here ? 0 : 4) + '"/>';
  if (boundFor(name)) {
    // The crates she owes them, hung over the dock, green once they are aboard.
    const jobs = S.missions.filter(m => m.station === name);
    const wide = (jobs.length - 1) * 15;
    s += jobs.map((m, i) => '<g class="ccrate' + (missionReady(m) ? ' ready' : '') + '" transform="translate(' + (i * 15 - wide / 2) + ' ' + (here ? -27 : -19)
      + ')"><rect x="-6" y="-6" width="12" height="12"/><path d="M-6 -6L6 6M6 -6L-6 6"/></g>').join('');
  }
  {
    // What it is short of on one side, lit if she has one to sell, and the
    // stars it has given her on the other.
    const out = here ? 21 : 13, stars = starsAt(name);
    s += wantedAt(name).map((g, i) => '<g class="cwant' + (sellableCount(g) > 0 ? ' has' : '') + '" transform="translate(' + (out + 7 + i * 15) + ' 0) scale(.8)">'
      + '<circle class="disc" r="9"/>' + goodShape(g) + '</g>').join('');
    if (stars) s += '<text class="cstar" x="' + -out + '" y="4">' + '\u2605'.repeat(stars) + '</text>';
  }
  s += '<text class="nm" x="' + tx + '" y="' + (over ? (ship.y - y + 29).toFixed(1) : here ? 30 : 23) + '">' + name.toUpperCase() + '</text>'
    + (over || terse || (here && small) ? '' : '<text class="tm" x="' + tx + '" y="' + (here ? 44 : 36) + '">'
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
  flightChart.look(null);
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
