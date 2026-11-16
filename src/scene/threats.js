/**
 * Marks on the hostiles, and arrows to the ones she cannot see.
 *
 * THEY CAME OUT OF NOWHERE, and they did. A drifter is born up to two hundred
 * and thirty units ahead, in fog that hides ninety-eight parts in a hundred
 * of anything that far off, and it stays hidden until it is about a hundred
 * and twenty away. At full ahead that left a pilot about two seconds with a
 * stinger and one with a grabber. Nothing was wrong with the drifters. There
 * was simply no way to know one was there.
 *
 * So each one carries a mark: four corner brackets round it, drawn through
 * the fog and through cloud, from the moment it exists. The murk still hides
 * WHAT is coming, which is right, that is what fog is for. It no longer hides
 * THAT something is. The mark is strongest far off, where the thing itself is
 * invisible, and backs away as it closes and the drifter can speak for
 * itself.
 *
 * And for the ones that are not on the glass at all, because they are off to
 * one side or have gone by and are coming about, an arrow sits on the edge of
 * the screen and points at them. A stinger behind her is not a threat until
 * it is in front again (see FOES.stinger.seenFrom), but she should still know
 * it is there and which way to turn to deal with it.
 *
 * This module only LOOKS at the hostiles. It reads the same list the flight
 * step keeps and changes nothing in it, so it cannot make the game harder or
 * easier, only plainer. It is run from the frame loop after the camera has
 * been placed.
 */

import * as THREE from 'three';
import { THREATS, ORE } from '../data.js';
import { scene, camera } from './setup.js';
import { foes, rocks } from './entities.js';

/** @type {THREE.Sprite[]} one mark per hostile, pooled */
const marks = [];

/** @type {THREE.Sprite[]} one small diamond per chunk of ore, pooled */
const oreMarks = [];
/** The one arrow to the nearest ore, for when none of it is on the glass. */
const oreArrow = { el: null, left: -1, top: -1, turn: 999, ore: '', on: false };

/** @type {{el:HTMLElement, left:number, top:number, turn:number, kind:string, on:boolean}[]} */
const arrows = [];

const _p = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _colour = new THREE.Color();

/** Watched, not sampled once, so changing the setting takes effect at once. */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
}

/** Four corner brackets, white, to be tinted by whoever wears them. */
function bracketTexture() {
  // Drawn large and thin. At 128 with a line thirteen wide the brackets were
  // chunky enough to hide the drifter they were round.
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = THREATS.lineWidth;
  g.lineCap = 'square';
  const a = 18, b = 78;
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const x = sx > 0 ? a : N - a, y = sy > 0 ? a : N - a;
    g.beginPath();
    g.moveTo(x, y + sy * (b - a));
    g.lineTo(x, y);
    g.lineTo(x + sx * (b - a), y);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A hollow diamond, white, to be tinted by the ore it sits on. */
function diamondTexture() {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = THREATS.lineWidth;
  g.lineJoin = 'miter';
  g.beginPath();
  g.moveTo(N / 2, 16); g.lineTo(N - 16, N / 2); g.lineTo(N / 2, N - 16); g.lineTo(16, N / 2);
  g.closePath();
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build the marks and the arrows. Call once. */
export function buildThreats() {
  const diamond = diamondTexture();
  for (let i = 0; i < THREATS.ore.max; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: diamond, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false
    }));
    s.visible = false;
    // Under the hostile marks: a chunk is never more urgent than a drifter.
    s.renderOrder = 6;
    scene.add(s);
    oreMarks.push(s);
  }

  const tex = bracketTexture();
  for (let i = 0; i < THREATS.max; i++) {
    // A material each, so each can have its own colour and strength. They
    // share the one texture and none is ever thrown away.
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false
    }));
    s.visible = false;
    s.renderOrder = 7;
    scene.add(s);
    marks.push(s);
  }

  const hud = typeof document !== 'undefined' ? document.getElementById('hud') : null;
  if (!hud) return;
  for (let i = 0; i < THREATS.arrows; i++) {
    const el = document.createElement('div');
    // Inline, like the damage line in ui/hud.js: this is the only module that
    // knows these exist, so their whole look lives beside the code that moves
    // them. A triangle made of borders, pointing right until it is turned.
    el.style.cssText =
      'position:absolute;left:50%;top:50%;width:0;height:0;display:none;' +
      'border-top:15px solid transparent;border-bottom:15px solid transparent;' +
      'border-left:27px solid #fff;margin:-15px 0 0 -13px;pointer-events:none;' +
      'filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 7px rgba(0,0,0,.8))';
    hud.appendChild(el);
    arrows.push({ el, left: -1, top: -1, turn: 999, kind: '', on: false });
  }

  // The ore arrow: smaller than a hostile's, so the two are never confused.
  const el = document.createElement('div');
  el.style.cssText =
    'position:absolute;left:50%;top:50%;width:0;height:0;display:none;' +
    'border-top:9px solid transparent;border-bottom:9px solid transparent;' +
    'border-left:15px solid #fff;margin:-9px 0 0 -7px;pointer-events:none;opacity:.85;' +
    'filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 5px rgba(0,0,0,.7))';
  hud.appendChild(el);
  oreArrow.el = el;
}

/**
 * The diamonds on the ore, and the arrow to the nearest when none is in view.
 * Uses the camera frame `updateThreats` has just worked out.
 */
function markOre() {
  const O = THREATS.ore;
  let used = 0, anyOnGlass = false;
  let nearest = -1, nearestDist = Infinity, nx = 0, ny = 0;

  for (let i = 0; i < rocks.length; i++) {
    const r = rocks[i];
    const dist = r.position.distanceTo(camera.position);

    if (used < oreMarks.length) {
      const m = oreMarks[used++];
      // One on a collision line is already glowing red and needs no diamond.
      m.visible = !r.userData.danger;
      m.position.copy(r.position);
      const size = Math.max(O.sizeMin, Math.min(O.sizeMax, dist * O.sizePerUnit));
      m.scale.set(size, size, 1);
      const far = Math.max(0, Math.min(1, (dist - O.nearRange) / (O.farRange - O.nearRange)));
      m.material.opacity = O.opacityNear + (O.opacityFar - O.opacityNear) * far;
      m.material.color.setHex(ORE[r.userData.ore] ? ORE[r.userData.ore].col : 0xffffff);
    }

    _p.copy(r.position).applyMatrix4(_inv);
    const behind = _p.z > 0;
    let dx = _p.x, dy = _p.y;
    if (!behind) {
      _p.applyMatrix4(camera.projectionMatrix);
      dx = _p.x; dy = _p.y;
      if (Math.abs(dx) < THREATS.edgeX && Math.abs(dy) < THREATS.edgeY) anyOnGlass = true;
    }
    if (dist < nearestDist) { nearestDist = dist; nearest = i; nx = dx; ny = dy; }
  }
  for (let i = used; i < oreMarks.length; i++) oreMarks[i].visible = false;

  const a = oreArrow;
  if (!a.el) return;
  if (anyOnGlass || nearest < 0) {
    if (a.on) { a.on = false; a.el.style.display = 'none'; }
    return;
  }
  const len = Math.hypot(nx, ny) || 1;
  nx /= len; ny /= len;
  const reach = 0.93 / Math.max(Math.abs(nx) / THREATS.edgeX, Math.abs(ny) / THREATS.edgeY, 1e-4);
  const left = Math.round((nx * reach * 0.5 + 0.5) * 200) / 2;
  const top = Math.round((-ny * reach * 0.5 + 0.5) * 200) / 2;
  const turn = Math.round(Math.atan2(-ny, nx) * 180 / Math.PI / 3) * 3;
  const ore = rocks[nearest].userData.ore;
  if (!a.on) { a.on = true; a.el.style.display = 'block'; }
  if (left !== a.left) { a.left = left; a.el.style.left = left + '%'; }
  if (top !== a.top) { a.top = top; a.el.style.top = top + '%'; }
  if (turn !== a.turn) { a.turn = turn; a.el.style.transform = 'rotate(' + turn + 'deg)'; }
  if (ore !== a.ore) {
    a.ore = ore;
    a.el.style.borderLeftColor = '#' + _colour.setHex(ORE[ore] ? ORE[ore].col : 0xffffff).getHexString();
  }
}

/** Put every mark and arrow away. Call whenever she is not flying. */
export function hideThreats() {
  for (let i = 0; i < marks.length; i++) marks[i].visible = false;
  for (let i = 0; i < oreMarks.length; i++) oreMarks[i].visible = false;
  if (oreArrow.on) { oreArrow.on = false; oreArrow.el.style.display = 'none'; }
  for (let i = 0; i < arrows.length; i++) {
    if (arrows[i].on) { arrows[i].on = false; arrows[i].el.style.display = 'none'; }
  }
}

/**
 * Follow the hostiles for a frame.
 * @param {number} t elapsed seconds
 */
export function updateThreats(t) {
  if (!marks.length || !camera) return;
  const T = THREATS;

  // The camera has just been placed and has not been drawn yet, so its
  // matrices are a frame old until they are asked for.
  camera.updateMatrixWorld();
  _inv.copy(camera.matrixWorld).invert();

  const pulse = reduceMotion ? 1 : 0.75 + 0.25 * Math.sin(t * T.pulseRate);
  let used = 0, pointed = 0;

  for (let i = 0; i < foes.length; i++) {
    const o = foes[i];
    const u = o.userData;
    // One that is running away is no longer anybody's problem.
    if (u.fleeing) continue;

    const aiming = u.aiming > 0;
    const dist = o.position.distanceTo(camera.position);

    if (used < marks.length) {
      const m = marks[used++];
      m.visible = true;
      m.position.copy(o.position);
      // Sized by how far off it is, so it covers about the same piece of
      // glass at any range and never shrinks to a dot.
      const size = Math.max(T.sizeMin, Math.min(T.sizeMax, dist * T.sizePerUnit))
        * (u.kind === 'hauler' ? T.haulerScale : 1) * (aiming ? T.aimScale : 1);
      m.scale.set(size, size, 1);
      // Strong where the fog has the thing itself, faint once it is close.
      const far = Math.max(0, Math.min(1, (dist - T.nearRange) / (T.farRange - T.nearRange)));
      const base = T.opacityNear + (T.opacityFar - T.opacityNear) * far;
      m.material.opacity = aiming ? Math.min(1, T.opacityAim * pulse + 0.25) : base;
      m.material.color.setHex(aiming ? T.colours.aiming : (T.colours[u.kind] || T.colours.stinger));
    }

    // Is it on the glass? Worked out in the camera's own frame, because a
    // point behind the lens projects to a perfectly reasonable looking place
    // on the screen, mirrored.
    _p.copy(o.position).applyMatrix4(_inv);
    const behind = _p.z > 0;
    let dx = _p.x, dy = _p.y;
    let onGlass = false;
    if (!behind) {
      _p.applyMatrix4(camera.projectionMatrix);
      dx = _p.x; dy = _p.y;
      onGlass = Math.abs(dx) < T.edgeX && Math.abs(dy) < T.edgeY;
    }
    if (onGlass || pointed >= arrows.length) continue;

    // Out to the edge of the screen along the way it lies.
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const reach = 1 / Math.max(Math.abs(dx) / T.edgeX, Math.abs(dy) / T.edgeY, 1e-4);
    const left = Math.round((dx * reach * 0.5 + 0.5) * 200) / 2;
    const top = Math.round((-dy * reach * 0.5 + 0.5) * 200) / 2;
    const turn = Math.round(Math.atan2(-dy, dx) * 180 / Math.PI / 3) * 3;
    const kind = aiming ? 'aiming' : u.kind;

    const a = arrows[pointed++];
    // Written only when it has actually moved, as everything on the HUD is.
    if (!a.on) { a.on = true; a.el.style.display = 'block'; }
    if (left !== a.left) { a.left = left; a.el.style.left = left + '%'; }
    if (top !== a.top) { a.top = top; a.el.style.top = top + '%'; }
    if (turn !== a.turn) { a.turn = turn; a.el.style.transform = 'rotate(' + turn + 'deg)'; }
    if (kind !== a.kind) {
      a.kind = kind;
      a.el.style.borderLeftColor = '#' + _colour.setHex(T.colours[kind] || T.colours.stinger).getHexString();
    }
  }

  markOre();

  for (let i = used; i < marks.length; i++) marks[i].visible = false;
  for (let i = pointed; i < arrows.length; i++) {
    if (arrows[i].on) { arrows[i].on = false; arrows[i].el.style.display = 'none'; }
  }
}
