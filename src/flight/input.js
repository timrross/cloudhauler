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
 *
 * Two rules run through all of it:
 *
 *   Last input wins.  A player who reaches for the keys gets the keys. A
 *   player who then moves the mouse gets the mouse. Neither device may keep
 *   a claim on the ship after the player has stopped using it.
 *
 *   Nothing latches.  Every mode flag is recomputed from the event that just
 *   arrived, never accumulated, so a hybrid laptop cannot end up stuck in a
 *   state it can only leave by reloading.
 */

import * as THREE from 'three';
import { emit } from '../bus.js';
import { S } from '../state.js';
import { CAMERA, SHIP } from '../data.js';

const DEG = Math.PI / 180;

/** Raw key state, lowercased. @type {Record<string, boolean>} */
export const keys = {};

/** Is a pointer button or finger currently down. */
export let pointerDown = false;

/**
 * Is the mining beam's button held: the right mouse button.
 *
 * Kept apart from `pointerDown`, which is the gun. They are two tools on two
 * buttons, and a pilot may well hold both at once.
 */
export let beamDown = false;

/**
 * Read which mouse buttons are down off the event itself.
 *
 * Not from which event it was. A mouse sends `pointerdown` for the FIRST
 * button pressed and `pointerup` for the LAST one released, and nothing in
 * between: press the right button while the left is held and all that arrives
 * is a `pointermove` whose `buttons` has changed. Counting downs and ups
 * loses track the first time anyone holds both, which with a gun on one
 * button and a beam on the other is most of the time. `buttons` is always the
 * truth, so it is read on every pointer event.
 *
 * @param {PointerEvent} e
 */
function syncMouseButtons(e) {
  if (e.pointerType !== 'mouse') return;
  pointerDown = (e.buttons & 1) !== 0;
  beamDown = (e.buttons & 2) !== 0;
}

/** Normalised steering aim in -1..1, or null when the pointer is not steering. */
export let pointerAim = null;

/**
 * Is the player driving with touch right now.
 *
 * Recomputed from the pointerType of every pointer event, so picking up the
 * mouse on a hybrid machine hands control straight back to the mouse. This
 * drives autofire, and a latched version of it meant one screen tap made the
 * gun run for the rest of the session.
 */
export let touchActive = false;

/** Where the mouse is, normalised to -1..1, for free look. */
const lookNorm = { x: 0, y: 0 };

/** Smoothed target head angles, radians. Consumed by the camera. */
const look = { yaw: 0, pitch: 0 };

/**
 * Raw client pixels of the last pointer position the ship was steered from.
 * A resting mouse drifts by a pixel or two, and without a threshold that
 * drift is enough to take the ship back off the keyboard.
 */
const claim = { x: 0, y: 0, valid: false };

/** Keys that count as a steering command, and so revoke the pointer's claim. */
const STEER_KEYS = {
  w: 1, a: 1, s: 1, d: 1,
  arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1
};

/**
 * Convert a pointer event to a normalised position, with a little gain so the
 * player does not have to drag to the very edge of the screen.
 * @param {PointerEvent} e
 */
function normPos(e) {
  const x = (e.clientX / window.innerWidth) * 2 - 1;
  const y = -((e.clientY / window.innerHeight) * 2 - 1);
  return {
    x: THREE.MathUtils.clamp(x * SHIP.pointerGainX, -1, 1),
    y: THREE.MathUtils.clamp(y * SHIP.pointerGainY, -1, 1)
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

/**
 * Has the pointer moved far enough since it last held steering to take it
 * back off the keyboard.
 * @param {PointerEvent} e
 * @returns {boolean}
 */
function movedEnoughToClaim(e) {
  if (pointerAim) return true;           // it already holds the claim
  if (!claim.valid) return true;         // first movement of the session
  const dx = e.clientX - claim.x;
  const dy = e.clientY - claim.y;
  return (dx * dx + dy * dy) >= SHIP.pointerClaimPx * SHIP.pointerClaimPx;
}

/**
 * Record where the pointer was when it took or lost the steering claim.
 * @param {number} x @param {number} y
 */
function markClaim(x, y) {
  claim.x = x;
  claim.y = y;
  claim.valid = true;
}

/** Wire every listener. Call once at boot. */
export function initInput() {
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (e.key === ' ') e.preventDefault();
    if (k === 'c' || k === 'v') emit('view:toggle');

    // Last input wins, and a keyboard is not touch. Without this a hybrid
    // player who taps the screen once and then plays entirely on the keys
    // keeps autofiring until they happen to move the mouse, which is the same
    // latch bug in a different coat.
    touchActive = false;

    // Reaching for a steering key drops the pointer's claim outright rather
    // than merely outvoting it while the key is held, so letting go of the key
    // does not snap the ship back to the mouse.
    if (STEER_KEYS[k]) pointerAim = null;
  });

  window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

  // A window that loses focus must not leave a key stuck down.
  window.addEventListener('blur', releaseAll);

  window.addEventListener('pointerdown', e => {
    touchActive = e.pointerType === 'touch';
    if (S.mode !== 'flight') return;
    // A finger is the gun and the throttle. A mouse says which button.
    if (e.pointerType === 'mouse') syncMouseButtons(e);
    else pointerDown = true;
    if (steersWithPointer(e.pointerType)) {
      // A deliberate press always claims, whatever the jitter threshold says.
      pointerAim = normPos(e);
      markClaim(e.clientX, e.clientY);
    }
  });

  window.addEventListener('pointermove', e => {
    touchActive = e.pointerType === 'touch';
    if (S.mode !== 'flight') return;
    syncMouseButtons(e);

    if (steersWithPointer(e.pointerType)) {
      // A mouse steers on hover, a finger only steers while it is down.
      if (!pointerDown && e.pointerType !== 'mouse') return;
      if (!movedEnoughToClaim(e)) return;
      pointerAim = normPos(e);
      markClaim(e.clientX, e.clientY);
    } else {
      // Free look. The head follows the mouse across the whole window,
      // no button and no pointer lock, so a child can never get stuck.
      const p = normPos(e);
      lookNorm.x = p.x;
      lookNorm.y = p.y;
      updateLookTarget();
    }
  });

  window.addEventListener('pointerup', e => {
    touchActive = e.pointerType === 'touch';
    if (e.pointerType === 'mouse') syncMouseButtons(e);
    else pointerDown = false;
  });

  window.addEventListener('pointercancel', e => {
    touchActive = e.pointerType === 'touch';
    pointerDown = false;
    beamDown = false;
  });

  // A pointer leaving the window is no longer driving anything.
  window.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') { pointerDown = false; beamDown = false; touchActive = false; }
  });

  // The right button is the mining beam, so in the air it must not also open
  // the browser's menu over the game. Everywhere else it is left alone.
  window.addEventListener('contextmenu', e => {
    if (S.mode === 'flight') e.preventDefault();
  });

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
  beamDown = false;
  // Autofire is a held input like any other. It re-arms on the next touch.
  touchActive = false;
}

/** Clear the pointer's claim on steering, and recentre the head. */
export function clearPointerAim() {
  pointerAim = null;
  claim.valid = false;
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
export function readSteering() {
  let ax = 0, ay = 0;

  // A and D swing the nose. W and S bring it up and down. She is flown like a
  // ship now, not slid about like a counter on a board: these ask for a rate
  // of TURN, and the throttle decides what that heading is worth.
  if (keys['a'] || keys['arrowleft']) ax += 1;
  if (keys['d'] || keys['arrowright']) ax -= 1;
  if (keys['w']) ay += 1;
  if (keys['s']) ay -= 1;

  // Keys pressed this frame already revoked the pointer's claim on keydown.
  // This guard only covers the frame in which both arrive at once.
  //
  // How far the pointer sits from the middle IS the helm, rather than a point
  // in a box to be chased. There is no box, so there is nothing to converge
  // on: hold it over and she keeps coming round, which is what a pointer
  // ought to mean on a ship that can go anywhere.
  if (pointerAim && ax === 0 && ay === 0) {
    const g = SHIP.pointerSteerGain;
    ax = THREE.MathUtils.clamp(-pointerAim.x * g, -1, 1);
    ay = THREE.MathUtils.clamp(pointerAim.y * g, -1, 1);
  }

  // Written into a module scratch rather than returned fresh. This is read
  // once per frame for the whole of a leg.
  _steer.ax = ax;
  _steer.ay = ay;
  return _steer;
}

/**
 * What the pilot is asking the engines for.
 *
 * @returns {number} 1 ahead, -1 braking, 0 to let her coast
 */
export function readThrottle() {
  // Touch has no keys, so a finger on the glass means ahead. A child dragging
  // to steer expects to be going somewhere while they do it.
  if (touchActive && pointerDown) return 1;
  // The arrows are the engine room. W and S are the helm now, so the throttle
  // moved to its own hand: up for ahead, down to take the way off her.
  const ahead = (keys['arrowup'] || keys['shift']) ? 1 : 0;
  // Control used to brake as well. With W on the helm that made slowing down
  // while lifting the nose Ctrl+W, which closes the tab, so it had to go.
  const brake = keys['arrowdown'] ? 1 : 0;
  return ahead - brake;
}

const _steer = { ax: 0, ay: 0 };

/** @returns {{yaw:number, pitch:number}} target head angles this frame */
export function readLook() {
  // In chase view the head is always straight ahead.
  if (S.view !== 'cockpit') return ZERO_LOOK;
  return look;
}

const ZERO_LOOK = { yaw: 0, pitch: 0 };

/**
 * Does the player want to fire this frame.
 *
 * On touch the gun runs by itself, because a finger is busy steering. That
 * only holds while touch is genuinely the active device.
 * @returns {boolean}
 */
export function readFire() {
  return !!keys[' '] || pointerDown || touchActive;
}

/**
 * Is the mining beam being asked for.
 *
 * The right mouse button, or F for a hand that is on the keys. On touch there
 * is no second button to give it, so it runs by itself the way the gun does:
 * it only ever cuts a chunk it is actually pointed at, so leaving it on costs
 * nothing and mines nothing by accident.
 *
 * @returns {boolean}
 */
export function readBeam() {
  return !!keys.f || beamDown || touchActive;
}

/**
 * Is the pilot HOLDING the beam on purpose, with a button or a key.
 *
 * Not the same as the beam being on: on touch it is always on. This is what
 * tells the ship to stop bringing her own nose back to the horizon, because a
 * pilot holding the beam is trying to keep it on something.
 *
 * @returns {boolean}
 */
export function readBeamHeld() {
  return !!keys.f || beamDown;
}
