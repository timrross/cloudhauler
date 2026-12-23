/**
 * The reticle, put where the tools are pointing.
 *
 * THE CROSS IS DRAWN ON A PLACE IN THE WORLD, NOT ON A PLACE ON THE SCREEN.
 *
 * It used to be a fixed mark in the stylesheet, a little above the middle of
 * the window, and the beam and the gun were aimed by quite separate sums that
 * came out in the middle. Two things worked out two ways agree only until
 * somebody looks closely, and a pilot holding a beam on a chunk is looking
 * very closely: the cross sat above the end of the beam, by the same amount
 * wherever she pointed it.
 *
 * So there is one sum now. The flight step says where the tools point as a
 * point in the world (`sight.at` in flight/update.js): the far end of the
 * beam while it is on, the end of its reach along the line of sight when it
 * is not. This module asks the camera where on the glass that point falls and
 * puts the cross there. The end of the beam and the middle of the cross are
 * the same point through the same lens, in the cabin, outside it, and half
 * way through changing between the two.
 *
 * From the cabin that point is always dead ahead of the eye, so the cross
 * comes to rest in the middle of the window and is never written again. From
 * outside the tools point down the hull, which the camera looks along from
 * above and behind, so the cross rides wherever that line ends: further up
 * the screen on nothing, lower when the beam stops short on a near chunk.
 * Carried round to look at her from the side or from ahead, that line is off
 * the glass or behind the lens, and there is no cross.
 */

import * as THREE from 'three';
import { RETICLE } from '../data.js';
import { camera } from './setup.js';
import { lookedAway } from './camera.js';
import { sight } from '../flight/update.js';

let el = null;
/** The way back, written up while she is being looked at and not along. */
let back = null, backOn = false;
/** What was last written, so the style is only touched when it changes. */
let left = '', top = '', shown = true;

const _p = new THREE.Vector3();

/** Find the cross. Call once, after the page exists. */
export function buildReticle() {
  el = document.getElementById('reticle');
  back = document.getElementById('lookback');
}

/** Back to the middle. Call when a leg starts, before its first frame. */
export function resetReticle() {
  show(true);
  place(0, 0);
}

function show(on) {
  if (on === shown) return;
  shown = on;
  el.style.visibility = on ? '' : 'hidden';
}

function place(x, y) {
  // Percent of the window, to a hundredth: a fifth of a pixel on a big
  // screen, and the same answer after the window is resized.
  const l = (50 + x * 50).toFixed(2) + '%';
  const t = (50 - y * 50).toFixed(2) + '%';
  if (l !== left) { left = l; el.style.left = l; }
  if (t !== top) { top = t; el.style.top = t; }
}

/**
 * Put the cross on the sight point for a frame. Call after the flight step
 * and after the camera has been placed, before the picture is drawn.
 */
export function updateReticle() {
  if (!el || !camera) return;
  const away = lookedAway();
  if (away !== backOn) back.classList.toggle('on', backOn = away);

  // Placed this frame and not yet drawn, so its matrices are a frame old
  // until they are asked for.
  camera.updateMatrixWorld();
  _p.copy(sight.at).project(camera);

  // Behind the lens, or off the glass altogether: there is nowhere honest to
  // put it, and a cross in the middle would say the gun points there.
  const m = RETICLE.margin;
  if (_p.z > 1 || _p.z < -1 || Math.abs(_p.x) > m || Math.abs(_p.y) > m) { show(false); return; }
  show(true);
  place(_p.x, _p.y);
}
