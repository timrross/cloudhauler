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
import { distanceWords, climbWords } from '../flight/guide.js';

const DEG = Math.PI / 180;
const MONO = '"Share Tech Mono", ui-monospace, monospace';
const STENCIL = '"Black Ops One", Impact, sans-serif';

/** The mark on the dock she is bound for. @type {THREE.Group|null} */
let mark = null;
let ring = null, brackets = null, chevron = null, label = null;
let lastLabel = '';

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

  const W = WAYPOINT, left = leg.toGo;
  const upp = unitsPerPixel(hang(mark, leg.dest));
  const pulse = reduceMotion ? 1 : 1 + Math.sin(t * W.pulseRate) * W.pulseAmp;
  const near = 1 - Math.min(1, left / Math.max(1, leg.startToGo));
  // Once the building can be seen it does the talking, and this backs away.
  const clear = Math.max(0, Math.min(1, (left - W.fadeTo) / (W.fadeFrom - W.fadeTo)));

  size(ring, W.ringSize * pulse, upp);
  size(brackets, (W.bracketsFar + (W.bracketsNear - W.bracketsFar) * near) * 256 / 232, upp);
  ring.material.opacity = brackets.material.opacity = W.ringNear + (1 - W.ringNear) * clear;

  // Over it or under it, and how far.
  const up = leg.dest.y - shipPos.y;
  const climb = climbWords(up);
  const reach = W.bracketsFar / 2;
  chevron.visible = climb !== '';
  if (chevron.visible) {
    size(chevron, W.chevronSize, upp);
    // Held off by its own middle, since a sprite is always square to the eye.
    chevron.center.set(0.5, up > 0 ? -reach / W.chevronSize : 1 + reach / W.chevronSize);
    flip(chevron, up < 0);
    chevron.material.opacity = 0.35 + 0.65 * clear;
  }

  // Over the ring, clear of the compass and the dials below it, unless the dock
  // is above her: then the chevrons are up there, and the plate on the glass,
  // and there is room underneath.
  const tall = W.labelWidth * label.userData.h / label.userData.w, drop = (reach + W.labelDrop) / tall;
  size(label, W.labelWidth, upp);
  label.center.set(0.5, climb && up > 0 ? 1 + drop : -drop);
  // The plate in the cabin says all this too, so the name gives way to it.
  let read = clear;
  if (viewBlend() > 0.5) {
    const high = Math.asin(Math.max(-1, Math.min(1, _dir.dot(shipUp))));
    const round = Math.abs(Math.atan2(_dir.dot(shipRight), _dir.dot(shipFwd)));
    if (round < W.plateAcross) read *= Math.max(0, Math.min(1, (W.plateTo - high) / (W.plateTo - W.plateFrom)));
  }
  label.material.opacity = read;
  label.visible = read > 0.01;

  const over = Math.hypot(leg.dest.x - shipPos.x, leg.dest.z - shipPos.z);
  const steep = Math.abs(up) > over * W.steepSlope;
  const range = distanceWords(left);
  const key = leg.course + '|' + range + '|' + climb + (steep ? '!' : '');
  if (key !== lastLabel) {
    lastLabel = key;
    drawLabel(leg.course, range, climb, steep);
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
  if (leg.dest) {
    _dir.subVectors(leg.dest, camera.position).normalize();
    const ahead = _dir.dot(_fwd);
    if (ahead > 0.3) {
      _at.set(_dir.dot(_right) / ahead / upp, _dir.dot(_up) / ahead / upp, 0);
      // Its name is over it or under it, so it is given the room for both.
      for (const o of others) {
        if (Math.abs(o.x - _at.x) < O.roomX && Math.abs(o.y - _at.y) < O.roomY * 2.6) o.want = 0;
      }
    }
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
  if (mark) mark.visible = false;
  for (let i = 0; i < others.length; i++) { others[i].shown = 0; others[i].sprite.visible = false; }
}
