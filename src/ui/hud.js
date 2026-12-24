/**
 * The flight HUD: wave bar, compass, hull, hold, speed and height dials, ore
 * manifest, damage report, and the sign for the air she is in.
 *
 * Reads state, writes DOM. Called once per frame during flight, so it must
 * stay cheap: it only touches nodes whose value actually changed.
 */

import { AIR, LEG, ORE_KEYS, COCKPIT, NAV } from '../data.js';
import { S, oreTotal } from '../state.js';
import { nav } from '../flight/nav.js';
import { readGuide, distanceWords } from '../flight/guide.js';
import { air, readAir, kmh, onDial } from '../flight/air.js';
import { viewBlend } from '../scene/camera.js';
import { $ } from './screens.js';

/**
 * Every node this module touches, resolved once and allowed to be missing.
 *
 * syncHUD runs inside the animation loop, which has no try and catch around
 * it, so one renamed id in index.html would stop the game dead mid flight with
 * no way out but a reload. index.html is not this module's to own, so it is
 * treated as something that may change under us.
 *
 * @type {Record<string, HTMLElement|null>}
 */
const N = {};

/** @param {string} id @returns {HTMLElement|null} */
function node(id) {
  if (!(id in N)) N[id] = $(id) || null;
  return N[id];
}

/** @param {string} id @param {string} value */
function setText(id, value) {
  const el = node(id);
  if (el) el.textContent = value;
}

/** @param {string} id @param {string} prop @param {string} value */
function setStyle(id, prop, value) {
  const el = node(id);
  if (el) el.style[prop] = value;
}

/** @param {string} id @param {string} cls @param {boolean} on */
function setClass(id, cls, on) {
  const el = node(id);
  if (el) el.classList.toggle(cls, on);
}

/** Last written values, so we can skip no-op DOM writes. */
const last = {
  hull: -1, hold: -1, speed: -1, ore: {}, wavelab: '', waveval: '', wavefill: -1,
  legfill: -1, calm: null, damage: null,
  heading: -1, dockPos: -999, dockSide: null, alt: null, climbDeg: -999,
  bound: null, way: null, climb: null, lit: null, stowed: null,
  airKind: null, airName: '', airWords: '', airFill: -1, airLit: null, airCabin: null
};

const DEG = 180 / Math.PI;

/**
 * How much card the tape carries, and where it starts.
 *
 * A full turn and a quarter either side, so whatever the heading there is
 * always card under both ends of the strip and the tape never has to be
 * jumped back to the start while it is on screen. North appears on it twice.
 */
const TAPE_FROM = -90;
const TAPE_DEGREES = 540;
const CARDINALS = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

/** Set once the card has been lettered. */
let tapeBuilt = false;

/**
 * Letter the compass card, once.
 *
 * Built here rather than written out in index.html because it is thirty
 * labels that all follow from two numbers, and a table that long in the
 * markup is one nobody will ever keep in step with the tuning.
 */
function buildTape() {
  if (tapeBuilt) return;
  const tape = node('compasstape');
  if (!tape) return;
  tapeBuilt = true;

  // Sized against the strip, so the same arc shows whatever the width.
  tape.style.width = (TAPE_DEGREES / NAV.compassSpan * 100) + '%';
  tape.style.backgroundSize = (10 / TAPE_DEGREES * 100) + '% 6px';

  for (let d = TAPE_FROM; d <= TAPE_FROM + TAPE_DEGREES; d += 30) {
    const on = ((d % 360) + 360) % 360;
    const s = document.createElement('span');
    const card = CARDINALS[on];
    if (card) s.className = 'card';
    s.textContent = card || (on < 100 ? '0' : '') + on;
    s.style.left = ((d - TAPE_FROM) / TAPE_DEGREES * 100) + '%';
    tape.appendChild(s);
  }
}

/**
 * The compass strip and the height gauge.
 *
 * Both read `nav`, which the flight step has already worked out, so these and
 * the brass in the cabin cannot disagree. Every figure is rounded BEFORE it is
 * compared, or a ship in a steady turn would rewrite the DOM every frame for
 * changes nobody could see.
 */
function syncNav() {
  buildTape();

  // To a quarter of a degree, which is under a pixel of card.
  const hd = Math.round(nav.heading * DEG * 4) / 4;
  if (hd !== last.heading) {
    last.heading = hd;
    setStyle('compasstape', 'transform',
      'translateX(' + (-(hd - TAPE_FROM) / TAPE_DEGREES * 100).toFixed(3) + '%)');
  }

  // The dock, as a pip on the card. Off the end of the strip it stops at the
  // edge and turns into an arrow, so it always says which way to come round.
  const half = NAV.compassSpan * 0.47;
  const off = nav.dockOff * DEG;
  if (nav.hasDest !== last.bound) {
    // No course, no pip, and no bar to fill either.
    last.bound = nav.hasDest;
    setStyle('compassdock', 'display', nav.hasDest ? '' : 'none');
    setStyle('legline', 'visibility', nav.hasDest ? '' : 'hidden');
  }
  const side = off < -half ? 'port' : (off > half ? 'stbd' : '');
  const pos = Math.round(Math.max(-half, Math.min(half, off)) * 4) / 4;
  if (pos !== last.dockPos) {
    last.dockPos = pos;
    setStyle('compassdock', 'left', (50 + pos / NAV.compassSpan * 100).toFixed(2) + '%');
  }
  if (side !== last.dockSide) {
    last.dockSide = side;
    setClass('compassdock', 'port', side === 'port');
    setClass('compassdock', 'stbd', side === 'stbd');
  }

  // Height, with an arrow for which way it is going. The needle is the rate:
  // straight up is level, over to the right is a climb.
  const alt = Math.round(nav.altitude / NAV.altitudeStep) * NAV.altitudeStep;
  const arrow = nav.climb > NAV.climbDeadband ? '\u25B2 '
    : (nav.climb < -NAV.climbDeadband ? '\u25BC ' : '');
  const altText = arrow + alt;
  if (altText !== last.alt) {
    last.alt = altText;
    setText('altnum', altText);
  }
  const climbFrac = Math.max(-1, Math.min(1, nav.climb / NAV.climbFull));
  const climbDeg = Math.round(climbFrac * 60) * 2;
  if (climbDeg !== last.climbDeg) {
    last.climbDeg = climbDeg;
    setStyle('altneedle', 'transform', 'rotate(' + climbDeg + 'deg)');
  }
}

/**
 * Where she is going, in a line under the flat compass: the dock, how far, and
 * whether to climb or dive for it. The outside views had none of that but the
 * mark in the sky, and with the mark off the glass, nothing.
 *
 * Built and styled here for the same reason as the damage line below, all but
 * where it goes, which on a phone is somewhere else.
 * @type {{line:HTMLElement, way:HTMLElement, climb:HTMLElement}|null}
 */
let course = null;

/** @returns {typeof course} */
function courseNodes() {
  if (course) return course;
  const host = node('hud');
  if (!host) return null;
  const line = document.createElement('div');
  line.id = 'courseline';
  line.setAttribute('aria-hidden', 'true');
  line.style.cssText =
    'padding:4px 12px;border-radius:3px;background:rgba(11,13,14,.62);' +
    'letter-spacing:.06em;color:#bdf5d8;transition:opacity .28s ease';
  const way = document.createElement('span'), climb = document.createElement('span');
  climb.style.cssText = 'padding:1px 6px;border-radius:2px';
  line.append(way, climb);
  host.appendChild(line);
  return (course = { line, way, climb });
}

/** @param {import('../flight/leg.js').Leg} leg */
function syncCourse(leg) {
  const n = courseNodes();
  if (!n) return;
  // The cabin has its own, on the glass, as it has its own compass.
  const stowed = viewBlend() >= 0.85;
  if (stowed !== last.stowed) { last.stowed = stowed; n.line.style.opacity = stowed ? '0' : ''; }

  const to = readGuide(leg);
  const way = (to.bound ? to.mark : 'OPEN SKY, NEAREST ' + to.name).toUpperCase() + ' ' + distanceWords(to.bound ? to.markGap : to.gap);
  const climb = to.words;
  if (way !== last.way) { last.way = way; n.way.textContent = way; }
  if (climb !== last.climb) {
    last.climb = climb;
    n.climb.textContent = climb;
    n.climb.style.display = climb ? '' : 'none';
  }
  if (to.lit !== last.lit) {
    // Lit up solid when there is something to do about it.
    last.lit = to.lit;
    n.climb.style.color = to.lit ? '#1b1406' : '#ffd36b';
    n.climb.style.background = to.lit ? '#ffd36b' : 'none';
  }
}

/**
 * The sign for the air she is in: which wind is carrying her and how fast she
 * is really going, or how hard the deep is squeezing her. In with the dials,
 * at the foot of the glass on the left, where nothing else ever goes: not the
 * arrow to the dock, not the cross, not the compass and not a message.
 *
 * Drifter country has none. Its name is on the bar at the top.
 * @type {{box:HTMLElement, name:HTMLElement, bar:HTMLElement, fill:HTMLElement, words:HTMLElement}|null}
 */
let sign = null;

/** @returns {typeof sign} */
function signNodes() {
  if (sign) return sign;
  const host = node('hud');
  if (!host) return null;
  const box = document.createElement('div');
  box.id = 'airsign';
  const name = document.createElement('span'), bar = document.createElement('i');
  const fill = document.createElement('i'), words = document.createElement('b');
  // The part of the bar that costs her plates is painted on it from the start,
  // so she can see it coming.
  bar.style.setProperty('--bites', AIR.barBites * 100 + '%');
  bar.append(fill);
  box.append(name, bar, words);
  host.appendChild(box);
  return (sign = { box, name, bar, fill, words });
}

/** @param {import('../flight/leg.js').Leg} leg @param {number} ground units a second */
function syncAir(leg, ground) {
  const n = signNodes();
  if (!n) return;
  readAir(leg, ground);
  if (air.kind !== last.airKind) {
    last.airKind = air.kind;
    // The words are left as they were while it fades, and not emptied first.
    n.box.classList.toggle('on', air.kind !== '');
    if (air.kind) { n.box.classList.toggle('wind', air.kind === 'wind'); n.box.classList.toggle('deep', air.kind === 'deep'); }
    // The number on the dial is the wind's doing as well as hers.
    setClass('speedgauge', 'carried', air.kind === 'wind');
  }
  const cabin = viewBlend() >= 0.85;
  if (cabin !== last.airCabin) { last.airCabin = cabin; n.box.classList.toggle('cabin', cabin); setClass('hud', 'incabin', cabin); }
  if (!air.kind) return;
  if (air.name !== last.airName) { last.airName = air.name; n.name.textContent = air.name; }
  if (air.words !== last.airWords) { last.airWords = air.words; n.words.textContent = air.words; }
  if (air.lit !== last.airLit) { last.airLit = air.lit; n.box.classList.toggle('lit', air.lit); }
  const fill = Math.round(air.fill * 100);
  if (fill !== last.airFill) { last.airFill = fill; n.fill.style.width = fill + '%'; }
}

/**
 * Is there room on the glass for a line of news: no message up already, and
 * the arrow to the dock not standing where it would go.
 * Asked only when there is something to say, because it measures the page.
 * @returns {boolean}
 */
export function newsFits() {
  const line = node('toast'), arrow = node('dockarrow');
  if (!line || line.classList.contains('show')) return false;
  const a = arrow && arrow.getBoundingClientRect();
  if (!a || !a.width) return true;
  const t = line.getBoundingClientRect(), half = Math.min(window.innerWidth, 400) / 2, mid = window.innerWidth / 2;
  return a.bottom < t.top || a.top > t.top + 26 || a.right < mid - half || a.left > mid + half;
}

/**
 * The damage line, built lazily and styled inline.
 *
 * It lives inside the manifest plate so it inherits the riveted look without
 * needing a rule in the stylesheet, which another module owns.
 * @type {HTMLElement|null}
 */
let damageEl = null;

/**
 * What is currently wrong with the ship, in the world's voice.
 * @param {{engineDown:number, gunDown:number}} leg
 * @returns {string}
 */
function damageLine(leg) {
  if (leg.engineDown > 0) return 'ENGINE COUGHING ' + Math.ceil(leg.engineDown) + 's';
  if (leg.gunDown > 0) return 'GUN JAMMED ' + Math.ceil(leg.gunDown) + 's';
  return '';
}

/** @returns {HTMLElement|null} */
function damageNode() {
  if (damageEl) return damageEl;
  const host = node('cargo');
  if (!host) return null;

  damageEl = document.createElement('div');
  damageEl.id = 'damagerow';
  // Inline, because the stylesheet is not this module's to edit.
  damageEl.style.cssText =
    'margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12);' +
    'color:#ffb03a;font-size:11px;letter-spacing:0.08em;display:none';
  host.appendChild(damageEl);
  return damageEl;
}

/**
 * @param {{t:number,dist:number,wave:number,maxWaves:number,active:boolean,
 *          alive:number,total:number,countdown:number,gap:number,
 *          engineDown:number,gunDown:number,boss:Object|null}|null} leg
 * @param {number} [speedFrac] speed over the ground as a share of full ahead,
 *   which with a wind behind her is more than one
 */
export function syncHUD(leg, speedFrac) {
  /* ---------- gauges ---------- */
  const hullFrac = S.hullMax > 0 ? S.hull / S.hullMax : 0;
  const hullRounded = Math.round(S.hull);
  if (hullRounded !== last.hull) {
    last.hull = hullRounded;
    setStyle('hullneedle', 'transform', 'rotate(' + (-120 + hullFrac * 240) + 'deg)');
    setText('hullnum', String(hullRounded));
    // The same thresholds the brass gauge in the cabin uses. They were
    // written out twice, which is exactly how the two instruments end up
    // disagreeing about when the hull is worth worrying about.
    setClass('hullgauge', 'warn', hullFrac <= COCKPIT.hullWarnAt);
    setClass('hullgauge', 'critical', hullFrac <= COCKPIT.hullCriticalAt);
  }

  const total = oreTotal();
  const holdFrac = S.hold > 0 ? total / S.hold : 0;
  if (total !== last.hold) {
    last.hold = total;
    setStyle('holdneedle', 'transform', 'rotate(' + (-120 + Math.min(1, holdFrac) * 240) + 'deg)');
    setText('holdnum', total + '/' + S.hold);
    setClass('holdgauge', 'warn', holdFrac >= 1);
  }

  for (let i = 0; i < ORE_KEYS.length; i++) {
    const k = ORE_KEYS[i];
    if (S.ore[k] !== last.ore[k]) {
      last.ore[k] = S.ore[k];
      setText('c_' + k, String(S.ore[k]));
    }
  }

  // Speed. She has a throttle, so this is a number the pilot is flying by and
  // not just decoration. Rounded to whole km/h before the compare, or the
  // needle would be rewritten every frame she is spooling up.
  const ground = Math.max(0, speedFrac || 0) * LEG.forwardSpeed;
  const shown = kmh(ground);
  if (shown !== last.speed) {
    last.speed = shown;
    setStyle('speedneedle', 'transform', 'rotate(' + (-120 + onDial(speedFrac) * 240) + 'deg)');
    setText('speednum', String(shown));
    // Under way or not is the one thing worth calling out: a pilot wondering
    // why the dock is not getting closer has usually let go of the throttle.
    setClass('speedgauge', 'warn', shown === 0);
  }

  syncNav();

  if (!leg) return;
  syncCourse(leg);
  syncAir(leg, ground);

  /* ---------- what is broken ---------- */
  // One line, one fault at a time, counting itself down so the player can see
  // that it is temporary rather than wondering what they have ruined.
  const dmg = damageLine(leg);
  if (dmg !== last.damage) {
    last.damage = dmg;
    const el = damageNode();
    if (el) {
      el.textContent = dmg;
      el.style.display = dmg ? 'block' : 'none';
    }
  }

  /* ---------- wave bar ---------- */
  let lab, val, fill, calm;
  if (leg.boss && leg.bossReady) {
    // A barge takes the bar over once it is close enough to see. Naming it
    // while it is still a shape in the fog just points at cloud, so until then
    // the wave line below runs and the escort count stays visible. The bar is
    // the slugs its engines will still take, and the count is the engines.
    calm = false;
    const u = leg.boss.userData;
    lab = 'BARGE, SHOOT THE ENGINES';
    val = u.podsLeft + ' LEFT';
    fill = (u.hp / u.hpMax) * 100;
  } else if (leg.active) {
    calm = false;
      lab = leg.raid === 'barge' ? 'ORE BARGE' : leg.raid ? 'DRIFTERS' : 'WAVE ' + leg.wave + ', DRIFTERS';
    val = leg.alive + ' LEFT';
    fill = leg.total > 0 ? (leg.alive / leg.total) * 100 : 0;
  } else if (leg.countdown > LEG.waveAlertAt) {
    // Most of a leg is this. It is time to mine and build in, and the bar
    // says so rather than counting down to the next fight the whole way.
    calm = true;
    lab = leg.country ? leg.country.toUpperCase() : 'CLEAR SKIES';
    val = leg.country ? 'DRIFTER COUNTRY' : 'MINE AND BUILD';
    fill = 0;
  } else {
    calm = true;
    lab = 'DRIFTERS IN';
    val = Math.ceil(Math.max(0, leg.countdown)) + 's';
    fill = (1 - leg.countdown / Math.min(leg.gap, LEG.waveAlertAt)) * 100;
  }

  if (lab !== last.wavelab) { last.wavelab = lab; setText('wavelab', lab); }
  if (val !== last.waveval) { last.waveval = val; setText('waveval', val); }
  if (Math.abs(fill - last.wavefill) > 0.5) {
    last.wavefill = fill;
    setStyle('wavefill', 'width', Math.max(0, Math.min(100, fill)) + '%');
  }
  if (calm !== last.calm) {
    last.calm = calm;
    setClass('wavetrack', 'calm', calm);
  }

  // How much of the run is behind her, by how near the dock is rather than by
  // ground covered, so turning away genuinely winds this back.
  const legPct = leg.startToGo > 0
    ? Math.max(0, Math.min(100, (1 - leg.toGo / leg.startToGo) * 100))
    : 0;
  if (Math.abs(legPct - last.legfill) > 0.3) {
    last.legfill = legPct;
    setStyle('legfill', 'width', legPct + '%');
  }
}

/** Force the next sync to write everything. Call when a leg starts. */
export function resetHUD() {
  last.hull = -1;
  last.hold = -1;
  last.speed = -1;
  last.ore = {};
  last.wavelab = '';
  last.waveval = '';
  last.wavefill = -1;
  last.legfill = -1;
  last.calm = null;
  last.damage = null;
  last.heading = -1;
  last.dockPos = -999;
  last.dockSide = null;
  last.alt = null;
  last.climbDeg = -999;
  last.bound = null;
  last.way = null;
  last.climb = null;
  last.lit = null;
  last.stowed = null;
  last.airKind = last.airLit = last.airCabin = null;
  last.airName = last.airWords = '';
  last.airFill = -1;
}
