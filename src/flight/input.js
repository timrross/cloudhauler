/**
 * Input: keyboard, mouse and touch.
 *
 * Exposes a read model that the flight simulation samples each frame. Nothing
 * here knows about the game, it only reports what the hands are doing.
 *
 * The mouse means different things in the two views, which is the right call
 * for each:
 *   cockpit  the mouse turns the pilot's head, the keys fly the ship
 *   chase    the mouse steers the ship, as it always did
 *
 * Touch always steers by dragging, in both views, because a finger cannot do
 * two jobs at once.
 */

import * as THREE from 'three';
import { emit } from '../bus.js';
import { S } from '../state.js';
import { BOUNDS, CAMERA } from '../data.js';

const DEG = Math.PI / 180;

/** Raw key state, lowercased. @type {Record<string, boolean>} */
export const keys = {};

/** Is a pointer button or finger currently down. */
export let pointerDown = false;

/** Normalised steering aim in -1..1, or null when the pointer is not steering. */
export let pointerAim = null;

/** Is the player using touch right now. Re-evaluated on every pointer event. */
export let touchActive = false;

/** Where the mouse is, normalised to -1..1, for free look. */
const lookNorm = { x: 0, y: 0 };

/** Smoothed target head angles, radians. Consumed by the camera. */
const look = { yaw: 0, pitch: 0 };

/**
 * Convert a pointer event to a normalised position, with a little gain so the
 * player does not have to drag to the very edge of the screen.
 * @param {PointerEvent} e
 */
function normPos(e) {
  const x = (e.clientX / window.innerWidth) * 2 - 1;
  const y = -((e.clientY / window.innerHeight) * 2 - 1);
  return {
    x: THREE.MathUtils.clamp(x * 1.35, -1, 1),
    y: THREE.MathUtils.clamp(y * 1.6, -1, 1)
  };
}

/** Recompute the look angles from the mouse position. */
function updateLookTarget() {
  const L = CAMERA.look;
  // Mouse right turns the head right, which is a negative yaw about world up.
  look.yaw = -lookNorm.x * L.yawMax * DEG;
  look.pitch = lookNorm.y >= 0
    ? lookNorm.y * L.pitchUpMax * DEG
    : lookNorm.y * L.pitchDownMax * DEG;
}

/** Wire every listener. Call once at boot. */
export function initInput() {
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (e.key === ' ') e.preventDefault();
    if (k === 'c' || k === 'v') emit('view:toggle');
  });

  window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

  // A window that loses focus must not leave a key stuck down.
  window.addEventListener('blur', releaseAll);

  window.addEventListener('pointerdown', e => {
    touchActive = e.pointerType === 'touch';
    if (S.mode !== 'flight') return;
    pointerDown = true;
    if (steersWithPointer(e.pointerType)) pointerAim = normPos(e);
  });

  window.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') touchActive = true;
    if (S.mode !== 'flight') return;

    const p = normPos(e);
    if (steersWithPointer(e.pointerType)) {
      if (pointerDown || e.pointerType === 'mouse') pointerAim = p;
    } else {
      // Free look. The head follows the mouse across the whole window,
      // no button and no pointer lock, so a child can never get stuck.
      lookNorm.x = p.x;
      lookNorm.y = p.y;
      updateLookTarget();
    }
  });

  window.addEventListener('pointerup', () => { pointerDown = false; });
  window.addEventListener('pointercancel', () => { pointerDown = false; });

  window.addEventListener('touchmove', e => {
    if (S.mode === 'flight') e.preventDefault();
  }, { passive: false });
}

/**
 * Does this pointer type steer the ship, rather than turn the head.
 * @param {string} type
 */
function steersWithPointer(type) {
  if (type === 'touch') return true;
  return S.view !== 'cockpit';
}

/** Drop every held input. Used on focus loss and when a leg ends. */
export function releaseAll() {
  Object.keys(keys).forEach(k => { keys[k] = false; });
  pointerDown = false;
}

/** Clear the pointer's claim on steering, and recentre the head. */
export function clearPointerAim() {
  pointerAim = null;
  lookNorm.x = 0;
  lookNorm.y = 0;
  updateLookTarget();
}

/**
 * The steering axes the simulation should use this frame.
 * @param {number} px current ship x
 * @param {number} py current ship y
 * @returns {{ax:number, ay:number}} each in -1..1
 */
export function readSteering(px, py) {
  let ax = 0, ay = 0;
  if (keys['a'] || keys['arrowleft']) ax -= 1;
  if (keys['d'] || keys['arrowright']) ax += 1;
  if (keys['w'] || keys['arrowup']) ay += 1;
  if (keys['s'] || keys['arrowdown']) ay -= 1;

  // The pointer only overrides the keys when it is actually steering, and
  // only when the player is not already pressing something.
  if (pointerAim && ax === 0 && ay === 0) {
    ax = THREE.MathUtils.clamp((pointerAim.x * BOUNDS.x - px) * 0.16, -1, 1);
    ay = THREE.MathUtils.clamp((pointerAim.y * BOUNDS.y - py) * 0.16, -1, 1);
  }
  return { ax, ay };
}

/** @returns {{yaw:number, pitch:number}} target head angles this frame */
export function readLook() {
  // In chase view the head is always straight ahead.
  if (S.view !== 'cockpit') return ZERO_LOOK;
  return look;
}

const ZERO_LOOK = { yaw: 0, pitch: 0 };

/** @returns {boolean} does the player want to fire this frame */
export function readFire() {
  return !!keys[' '] || pointerDown || touchActive;
}
