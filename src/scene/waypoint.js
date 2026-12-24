/**
 * The marks on the docks.
 *
 * The plate on the glass says the dock is 2.1 km away, which is a number. This
 * is the thing that number is about: a real point out in the sky, sitting
 * where the dock actually is, that slides across the glass as she turns. Look
 * left and it goes right. When the dock itself finally comes up out of the
 * murk the mark is already sitting on it, so the two read as the same thing
 * rather than as a label and a building.
 *
 * The one she is steering for has a green ring, its name, how far off it is,
 * and chevrons over it or under it when it is not at her height. The others
 * have a small pale ring each, and only when she looks their way. She is free
 * to go anywhere, and a pilot can only want to go to a place they know is
 * there. Those are quiet on purpose: they are for a pilot who is looking
 * round, not for one who is busy.
 *
 * All of it lives in the scene, because these are places and not stickers on
 * the window, but it is SIZED in pixels, because it has to be read. Everything
 * is drawn with a dark edge and laid over the sky. It was added to the sky, as
 * light, and the sky is pale: green on a cream cloud came out as cream.
 */

import * as THREE from 'three';
import { WAYPOINT, STATIONS } from '../data.js';
import { scene, camera } from './setup.js';
import { viewBlend } from './camera.js';
import { S } from '../state.js';
import { currentLeg } from '../flight/leg.js';
import { shipPos, shipFwd, shipUp, shipRight } from '../flight/pose.js';
import { berthOf } from '../flight/places.js';
import { guide, readGuide, distanceWords } from '../flight/guide.js';
import { nav } from '../flight/nav.js';
import { ship } from './ship.js';

const DEG = Math.PI / 180;
const MONO = '"Share Tech Mono", ui-monospace, monospace';
const STENCIL = '"Black Ops One", Impact, sans-serif';

/** The mark on the dock she is bound for. @type {THREE.Group|null} */
let mark = null;
let ring = null, brackets = null, chevron = null, label = null;
let lastLabel = '';
/** is the name under the frame, because there is no room over it */
let under = false;

/** One for every station, whether or not it is showing. */
const others = [];

let lastT = -1;

const _dir = new THREE.Vector3(), _at = new THREE.Vector3(), _fwd = new THREE.Vector3();
const _right = new THREE.Vector3(), _up = new THREE.Vector3();

let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
}

/** A canvas to draw a mark on, and the sprite that hangs it in the sky. */
function plate(w, h, order) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false
  }));
  s.renderOrder = order;
  s.userData = { g, tex, w, h };
  return s;
}

/** A dark edge to whatever is drawn next, so it stands off a pale cloud. */
function edge(g, blur) {
  g.shadowColor = 'rgba(6,18,14,0.95)';
  g.shadowBlur = blur;
}

/** Drawn twice over, because one shadow is too thin to hold a letter up. */
function twice(fn) { fn(); fn(); }

/** Build the marks. Call once, after the scene exists. */
export function buildWaypoint() {
  if (mark) return mark;
  buildArrow();

  mark = new THREE.Group();
  mark.visible = false;

  ring = plate(128, 128, 8);
  let g = ring.userData.g;
  edge(g, 9);
  g.strokeStyle = '#8ff0bd'; g.lineWidth = 9;
  twice(() => { g.beginPath(); g.arc(64, 64, 46, 0, Math.PI * 2); g.stroke(); });
  g.fillStyle = '#e6fff2';
  twice(() => { g.beginPath(); g.arc(64, 64, 11, 0, Math.PI * 2); g.fill(); });

  // Four ticks round the ring. They pull in as she closes, which is the
  // cheapest possible way of saying "nearly there" without a word of text.
  brackets = plate(256, 256, 8);
  g = brackets.userData.g;
  edge(g, 9);
  g.fillStyle = '#8ff0bd';
  twice(() => {
    for (let i = 0; i < 4; i++) {
      g.save(); g.translate(128, 128); g.rotate(i * Math.PI / 2);
      g.fillRect(76, -4, 40, 8);
      g.restore();
    }
  });

  // Pointing up. Turned over for one that is below her.
  chevron = plate(96, 96, 8);
  g = chevron.userData.g;
  edge(g, 8);
  g.strokeStyle = '#ffd36b'; g.lineWidth = 11;
  twice(() => {
    for (const y of [44, 78]) {
      g.beginPath(); g.moveTo(16, y); g.lineTo(48, y - 28); g.lineTo(80, y); g.stroke();
    }
  });

  // The name and the range, hung under the ring so they travel with it.
  label = plate(600, 128, 8);
  mark.add(ring, brackets, chevron, label);
  scene.add(mark);

  for (const name of STATIONS) {
    // Under the ore and the hostiles, which are both more pressing.
    const s = plate(340, 128, 5);
    s.visible = false;
    // Hung by the middle of its ring, which is near the foot of the picture.
    s.center.set(0.5, 1 - OTHER_RING / 128);
    scene.add(s);
    others.push({ name, sprite: s, shown: 0, want: 0, last: '', at: new THREE.Vector3(), gap: 0, x: 0, y: 0 });
  }
  return mark;
}

/** How far down its picture the ring of a small mark is. */
const OTHER_RING = 104;

/** @param {string} name @param {string} range @param {string} climb @param {boolean} steep */
function drawLabel(name, range, climb, steep) {
  const { g, tex, w, h } = label.userData;
  g.clearRect(0, 0, w, h);
  edge(g, 8);
  g.textAlign = 'center';
  g.fillStyle = '#c9ffe2';
  g.font = '400 42px ' + STENCIL;
  twice(() => g.fillText(name.toUpperCase(), w / 2, 46));

  g.font = '600 32px ' + MONO;
  const gap = climb ? 26 : 0;
  const a = g.measureText(range).width, b = climb ? g.measureText(climb).width : 0;
  const x = (w - a - gap - b) / 2;
  g.textAlign = 'left';
  twice(() => g.fillText(range, x, 92));
  if (climb) {
    g.fillStyle = steep ? '#ffd36b' : '#c9ffe2';
    twice(() => g.fillText(climb, x + a + gap, 92));
  }
  tex.needsUpdate = true;
}

/** @param {typeof others[0]} o @param {string} range */
function drawOther(o, range) {
  const { g, tex, w, h } = o.sprite.userData;
  g.clearRect(0, 0, w, h);
  edge(g, 7);
  g.textAlign = 'center';
  g.fillStyle = g.strokeStyle = WAYPOINT.other.colour;
  g.font = '400 27px ' + STENCIL;
  twice(() => g.fillText(o.name.toUpperCase(), w / 2, 34));
  g.font = '600 25px ' + MONO;
  twice(() => g.fillText(range, w / 2, 66));
  g.lineWidth = 5;
  twice(() => { g.beginPath(); g.arc(w / 2, OTHER_RING, 12, 0, Math.PI * 2); g.stroke(); });
  tex.needsUpdate = true;
}

/** How many units a pixel is, at a range. */
function unitsPerPixel(range) {
  const high = window.innerHeight || WAYPOINT.screen;
  const k = Math.max(WAYPOINT.scaleMin, Math.min(WAYPOINT.scaleMax, high / WAYPOINT.screen));
  return 2 * range * Math.tan(camera.fov * DEG / 2) / high * k;
}

/** Size a sprite in pixels, and hang it by a point in its own picture. */
function size(s, px, upp) { s.scale.set(px * upp, px * upp * s.userData.h / s.userData.w, 1); }

/**
 * Put the marks where the docks are.
 * @param {number} t elapsed seconds
 */
export function updateWaypoint(t) {
  if (!mark) return;
  const leg = currentLeg();
  if (!leg || S.mode !== 'flight') { hideWaypoint(); return; }
  const dt = lastT < 0 ? 0 : Math.max(0, Math.min(0.05, t - lastT));
  lastT = t;

  _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _up.set(0, 1, 0).applyQuaternion(camera.quaternion);

  markCourse(leg, t);
  markOthers(leg, dt);
  pointAt(leg);
}

/* ============================================================
   THE ARROW AT THE EDGE OF THE GLASS
   ============================================================ */

/** @type {{box:HTMLElement, head:HTMLElement, name:HTMLElement}|null} */
let arrow = null;
let arrowOn = false, arrowSays = '', cardRight = 0, cardTop = 0, cardFoot = 0, arrowX = 0, arrowY = 0;

/** Laid over the picture and not in it, so that it is never behind anything. */
function buildArrow() {
  const root = document.getElementById('hud');
  if (!root) return;
  const box = document.createElement('div');
  box.id = 'dockarrow';
  box.style.cssText = 'position:absolute;left:0;top:0;display:none;pointer-events:none;text-align:center;'
    + 'font:600 15px ' + MONO + ';color:#8ff0bd;text-shadow:0 0 4px #0a1a14,0 0 8px #0a1a14,0 1px 2px #0a1a14;will-change:transform';
  const head = document.createElement('div');
  head.innerHTML = '<svg width="34" height="34" viewBox="-17 -17 34 34" style="display:block;margin:0 auto;overflow:visible">'
    + '<path d="M0 -14L11 9L0 3L-11 9Z" fill="#8ff0bd" stroke="#0a1a14" stroke-width="2.5" paint-order="stroke"/></svg>';
  const name = document.createElement('div');
  box.append(head, name);
  root.appendChild(box);
  arrow = { box, head, name };
}

/**
 * Point at the dock she is bound for whenever it is out of view, for as long
 * as it is. She may be told once that it is high above her, but the thing that
 * brings her back to it has to stay there until she is.
 */
function pointAt(leg) {
  if (!arrow) return;
  let show = false;
  if (leg.dest && leg.arrivedAt < 0) {
    _dir.subVectors(leg.aim, camera.position);
    const ahead = _dir.dot(_fwd), W = window.innerWidth, H = window.innerHeight, A = WAYPOINT.arrow;
    const px = H / 2 / Math.tan(camera.fov * DEG / 2);
    let x = _dir.dot(_right), y = -_dir.dot(_up);
    const small = Math.min(1, H / 700), cabin = viewBlend() > 0.5;
    const top = (cabin ? A.cabinTop * small : Math.min(A.top, H * 0.45)) - H / 2, foot = H / 2 - (cabin ? A.cabinBottom * H / 800 : A.bottom * small), side = W / 2 - A.side;
    // The dash comes up on one side as she leans, and the arrow goes up before it.
    const lean = cabin && ship ? Math.abs(Math.sin(ship.rotation.z)) * W * 0.32 : 0;
    if (ahead > 0) { x *= px / ahead; y *= px / ahead; }
    show = ahead <= 0 || Math.abs(x) > W / 2 - 24 || y < 24 - H / 2 || y > (cabin ? foot + 60 : H / 2 - 24);
    if (show) {
      if (ahead <= 0) { const n = Math.hypot(x, y) || 1; x *= 1e4 / n; y *= 1e4 / n; }
      const k = Math.min(1, side / Math.max(1, Math.abs(x)), y < 0 ? top / y : foot / Math.max(1, y));
      let atX = x * k, atY = y * k, turn = Math.atan2(x, -y);
      if (guide.behind) {
        // The same way round as the words say, at the side and level with her,
        // and not over the top because the dock happens to be a little higher.
        const s = nav.dockOff < 0 ? -1 : 1;
        atX = s * side; atY = cabin ? 0 : H * A.behindAt; turn = s * Math.PI / 2;
      }
      const says = guide.mark.toUpperCase() + ' ' + distanceWords(guide.markGap);
      if (says !== arrowSays) {
        arrowSays = says; arrow.name.textContent = says;
        // Where the training card is, asked only as often as the words change.
        const card = document.getElementById('tut_card'), box = card && card.getBoundingClientRect();
        cardRight = box ? box.right : 0; cardTop = box ? box.top : 0; cardFoot = box ? box.bottom : 0;
      }
      if (cardRight > 0 && W / 2 + atX - A.side < cardRight && H / 2 + atY - 40 < cardFoot && H / 2 + atY + 40 > cardTop) {
        // Under the card, or beside it where there is no room for that.
        if (cardFoot + 70 < H * 0.7) atY = cardFoot + 40 - H / 2;
        else atX = cardRight + A.side - W / 2;
      }
      if (lean) atY = Math.max(top, Math.min(atY, foot - lean));
      arrow.box.style.transform = 'translate(' + Math.round(W / 2 + atX) + 'px,' + Math.round(H / 2 + atY) + 'px) translate(-50%,-50%)';
      arrowX = atX; arrowY = atY;
      arrow.head.style.transform = 'rotate(' + turn.toFixed(2) + 'rad)';
    }
  }
  // One or the other: at the very edge both of them said the same thing.
  if (show) mark.visible = false;
  if (show !== arrowOn) { arrowOn = show; arrow.box.style.display = show ? '' : 'none'; }
}

/**
 * Stand a mark on the true line from the eye to a place, height and all, and
 * at arm's length while the place itself is over the horizon.
 * @returns {number} how far from the eye it was put
 */
function hang(o, at) {
  _dir.subVectors(at, camera.position);
  const far = _dir.length();
  if (far < 1e-3) _dir.copy(_fwd); else _dir.divideScalar(far);
  const held = Math.max(1, Math.min(far, WAYPOINT.holdAt));
  o.position.copy(camera.position).addScaledVector(_dir, held);
  return held;
}

function markCourse(leg, t) {
  mark.visible = !!leg.dest;
  if (!leg.dest) return;

  // By way of a wind it is a mark on nothing but air, and whole however near it is.
  const W = WAYPOINT, left = leg.via ? W.ringWhole : leg.toGo;
  const upp = unitsPerPixel(hang(mark, leg.aim));
  const pulse = reduceMotion ? 1 : 1 + Math.sin(t * W.pulseRate) * W.pulseAmp;
  // Once the building can be seen it does the talking, and this backs away.
  const clear = Math.max(0, Math.min(1, (left - W.fadeTo) / (W.fadeFrom - W.fadeTo)));

  size(ring, W.ringSize * pulse, upp);
  // A frame round the dock and never a thing in front of it. The ring is only
  // for a place too far off to be seen, and the brackets open as it grows.
  const wide = Math.max(W.bracketsFar, W.frame / Math.max(1, left));
  size(brackets, wide * 256 / 232, upp);
  brackets.material.opacity = clear;
  ring.material.opacity = Math.max(0, Math.min(1, (left - W.ringGone) / (W.ringWhole - W.ringGone)));
  ring.visible = ring.material.opacity > 0.01;

  // Over it or under it, and how far.
  const up = leg.aim.y - shipPos.y;
  const to = readGuide(leg);
  const climb = to.behind ? '' : to.words;
  const reach = wide / 2;
  chevron.visible = climb !== '';
  if (chevron.visible) {
    size(chevron, W.chevronSize, upp);
    // Held off by its own middle, since a sprite is always square to the eye.
    chevron.center.set(0.5, up > 0 ? -reach / W.chevronSize : 1 + reach / W.chevronSize);
    flip(chevron, up < 0);
    chevron.material.opacity = 0.35 + 0.65 * clear;
  }

  // Over the frame and over the chevrons too, where it is on the sky: under it
  // is her own gas bag, and the dials. Unless it is so high on the glass that
  // it would be up among the instruments.
  const tall = W.labelWidth * label.userData.h / label.userData.w, drop = (reach + W.labelDrop) / tall;
  size(label, W.labelWidth, upp);
  _dir.subVectors(leg.aim, camera.position);
  const high = _dir.dot(_up) / Math.max(1e-3, _dir.dot(_fwd)) / unitsPerPixel(1);
  if (high > W.labelTop + 15) under = true; else if (high < W.labelTop - 15) under = false;
  const over = chevron.visible && up > 0 ? W.chevronSize / tall : 0;
  label.center.set(0.5, under ? 1 + drop + (chevron.visible && up < 0 ? W.chevronSize / tall : 0) : -drop - over);
  // In the cabin the plate on the glass says all this, an arm's length away.
  // Printed twice, the two ran into each other and into the compass. The name
  // is only wanted when she is looking round and the plate is out of view.
  let read = clear;
  if (viewBlend() > 0.5) {
    const round = Math.abs(Math.atan2(_fwd.dot(shipRight), _fwd.dot(shipFwd)));
    if (round < W.plateAcross) read = 0;
  }
  // Nor under the buttons in the top right corner. The line under the compass
  // has the same words in it.
  const across = window.innerWidth, tallest = window.innerHeight, short = tallest <= 480;
  const big = tallest / (2 * Math.tan(camera.fov * DEG / 2)) * unitsPerPixel(1), ahead = Math.max(1e-3, _dir.dot(_fwd));
  const nameX = _dir.dot(_right) / ahead * tallest / (2 * Math.tan(camera.fov * DEG / 2)) + 85 * big;
  const nameY = (high + (under ? -1 : 1) * (reach + 40)) * big;
  // Nor run off the side of a narrow window.
  if (nameX > across / 2 + 10 || nameX - 170 * big < -across / 2 - 10) read = 0;
  if (nameX > across / 2 - (short ? 240 : 125) && nameY > tallest / 2 - (short ? 125 : 180)) read = 0;
  label.material.opacity = read;
  label.visible = read > 0.01;

  const range = distanceWords(to.markGap);
  const key = to.mark + '|' + range + '|' + climb + (to.lit ? '!' : '');
  if (key !== lastLabel) {
    lastLabel = key;
    drawLabel(to.mark, range, climb, to.lit);
  }
}

/** Turn a picture upside down, by reading it from the other end. */
function flip(s, over) {
  const map = s.material.map, want = over ? -1 : 1;
  if (map.repeat.y === want) return;
  map.repeat.y = want;
  map.offset.y = over ? 1 : 0;
}

function markOthers(leg, dt) {
  const O = WAYPOINT.other;
  const upp = unitsPerPixel(1);

  // With a dock filling the glass in front of her, a name from beyond it only
  // reads as something written on the building.
  let room = 1;
  if (leg.away && leg.nearGap < WAYPOINT.fadeFrom) {
    berthOf(leg.near, _at);
    if (_dir.subVectors(_at, camera.position).normalize().dot(_fwd) > 0.5) {
      room = Math.max(0, (leg.nearGap - WAYPOINT.fadeTo) / (WAYPOINT.fadeFrom - WAYPOINT.fadeTo));
    }
  }

  for (let i = 0; i < others.length; i++) {
    const o = others[i];
    o.want = 0;
    if (o.name === leg.course) continue;
    berthOf(o.name, o.at);
    o.gap = o.at.distanceTo(shipPos);
    _dir.subVectors(o.at, camera.position).normalize();
    const ahead = _dir.dot(_fwd);
    if (ahead <= 0.3) continue;
    // Where it is on the glass, in pixels from the middle.
    o.x = _dir.dot(_right) / ahead / upp; o.y = _dir.dot(_up) / ahead / upp;
    const off = Math.acos(Math.min(1, ahead)) / DEG;
    const middle = Math.max(0, Math.min(1, (O.gone - off) / (O.gone - O.full)));
    const far = Math.max(0, Math.min(1, (o.gap - O.nearRange) / (O.farRange - O.nearRange)));
    const seen = Math.max(0, Math.min(1, (o.gap - WAYPOINT.fadeTo) / (WAYPOINT.fadeFrom - WAYPOINT.fadeTo)));
    o.want = middle * seen * (o.name === leg.near ? 1 : room) * (O.opacityNear + (O.opacityFar - O.opacityNear) * far) * (leg.active ? O.inAFight : 1);
  }

  // Two names on top of each other are no names at all. The one she is bound
  // for always has its room, and after that whichever is nearer.
  if (leg.aim) {
    _dir.subVectors(leg.aim, camera.position).normalize();
    const ahead = _dir.dot(_fwd);
    if (ahead > 0.3) {
      _at.set(_dir.dot(_right) / ahead / upp, _dir.dot(_up) / ahead / upp, 0);
      // Its name is over it or under it, so it is given the room for both.
      for (const o of others) {
        if (Math.abs(o.x - _at.x) < O.roomX && Math.abs(o.y - _at.y) < O.roomY * 2.6) o.want = 0;
      }
    }
  }
  if (arrowOn) {
    // Nor under the arrow at the edge, which is laid over all of them.
    const big = window.innerHeight * upp / (2 * Math.tan(camera.fov * DEG / 2));
    for (const o of others) if (Math.abs(o.x * big - arrowX) < O.roomX && Math.abs(-o.y * big - arrowY) < O.roomY) o.want = 0;
  }
  for (let i = 0; i < others.length; i++) {
    const a = others[i];
    if (!a.want) continue;
    for (let j = 0; j < others.length; j++) {
      const b = others[j];
      if (i === j || !b.want || b.gap >= a.gap) continue;
      if (Math.abs(a.x - b.x) < O.roomX && Math.abs(a.y - b.y) < O.roomY) { a.want = 0; break; }
    }
  }

  const k = Math.min(1, dt * O.ease);
  let drawn = false;
  for (let i = 0; i < others.length; i++) {
    const o = others[i], s = o.sprite;
    o.shown += (o.want - o.shown) * k;
    if (o.want === 0 && o.shown < 0.01) o.shown = 0;
    s.visible = o.shown > 0;
    if (!s.visible) continue;
    size(s, O.width, unitsPerPixel(hang(s, o.at)));
    s.material.opacity = o.shown;
    // One at most in a frame: each is a small picture sent to the card.
    if (drawn) continue;
    const up = o.at.y - shipPos.y;
    const words = distanceWords(o.gap) + (up > WAYPOINT.levelWithin ? ' \u25B2' : up < -WAYPOINT.levelWithin ? ' \u25BC' : '');
    if (words !== o.last) { o.last = words; drawOther(o, words); drawn = true; }
  }
}

/** Put them all away. */
export function hideWaypoint() {
  if (arrowOn) { arrowOn = false; arrow.box.style.display = 'none'; }
  if (mark) mark.visible = false;
  for (let i = 0; i < others.length; i++) { others[i].shown = 0; others[i].sprite.visible = false; }
}
