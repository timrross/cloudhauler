/**
 * Input: keyboard, mouse and touch.
 *
 * Exposes a read model that the flight simulation samples each frame. Nothing
 * here knows about the game, it only reports what the hands are doing.
 *
 * The keys fly the ship and the mouse looks about, in every view:
 *   cockpit  the mouse turns the pilot's head
 *   outside  the mouse carries the camera round her, as far round as you like
 *
 * Touch always steers by dragging, in every view, because a finger cannot do
 * two jobs at once.
 *
 * Two rules run through all of it:
 *
 *   Last input wins.  A player who reaches for the keys gets the keys. A
 *   finger then put on the glass gets the ship. Neither may keep a claim on
 *   her after the player has stopped using it.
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

/** Normalised steering aim in -1..1, or null when no finger is steering. */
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

/** Where the mouse is, normalised to -1..1, for turning the pilot's head. */
const lookNorm = { x: 0, y: 0 };

/**
 * Where the camera is asked to look, radians. Consumed by the camera, which
 * does the smoothing. `yaw` and `pitch` are the pilot's head; the orbit pair
 * is how far the outside camera has been carried round her, 0 being astern.
 */
const look = { yaw: 0, pitch: 0, orbitYaw: 0, orbitPitch: 0 };

/** The mouse while it is over the open sky, in client pixels. */
const mouse = { x: 0, y: 0, over: false };

/** Keys that count as a steering command, and so revoke the pointer's claim. */
const STEER_KEYS = {
  w: 1, a: 1, s: 1, d: 1,
  arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1
};

/** Are the hands off her, because the chart is up. See `holdHands`. */
let handsOff = false;

/** Is anything the hands do meant for the ship right now. */
function flying() { return S.mode === 'flight' && !handsOff; }

/**
 * Take the hands off her, or give her back.
 *
 * While they are off nothing is heard, and whatever was held is let go. The
 * mouse is forgotten both ways, so that wherever it went in between does not
 * come out as one great swing of the camera.
 * @param {boolean} off
 */
export function holdHands(off) {
  handsOff = off;
  releaseAll();
  pointerAim = null;
  mouse.over = false;
}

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

/** The finger that has the helm, and where on the glass it came down, pixels. */
const finger = { id: -1, x: 0, y: 0 };

/** Which way and how far it has been dragged since, as a share of full helm. */
function dragOf(e) {
  const F = SHIP.finger;
  const reach = Math.max(F.reachMin, Math.min(F.reachMax, Math.min(window.innerWidth, window.innerHeight) * F.reach));
  return { x: THREE.MathUtils.clamp((e.clientX - finger.x) / reach, -1, 1), y: THREE.MathUtils.clamp((finger.y - e.clientY) / reach, -1, 1) };
}

/** The finger is off the glass, and with it the helm. */
function letGo(e) {
  if (e.pointerId !== finger.id) return;
  finger.id = -1;
  pointerDown = false;
  pointerAim = null;
}

/** A place on the glass as a share of full helm, soft in the middle. */
function helmOf(v, dead, curve) {
  const past = (Math.min(1, Math.abs(v)) - dead) / (1 - dead);
  return past <= 0 ? 0 : Math.sign(v) * Math.pow(past, curve);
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
 * Carry the outside camera round her by however far the mouse has moved.
 *
 * By movement and not by position, unlike the head: a head has an end to its
 * turn and the edge of the window can be it, but the way round a ship does
 * not. There is still no pointer lock, so a child can never get stuck in one.
 * @param {PointerEvent} e
 */
function moveOrbit(e) {
  // On its way to a button, or on one. That is not looking about.
  const over = !(e.target && e.target.closest && e.target.closest('button, .plate, #tut_card'));
  if (over && mouse.over) turnOrbit((e.clientX - mouse.x) * CAMERA.orbit.perPixel, (mouse.y - e.clientY) * CAMERA.orbit.perPixel);
  mouse.x = e.clientX;
  mouse.y = e.clientY;
  mouse.over = over;
}

/** @param {number} right degrees @param {number} up degrees */
function turnOrbit(right, up) {
  const top = CAMERA.orbit.pitchMax * DEG;
  look.orbitYaw -= right * DEG;
  look.orbitPitch = THREE.MathUtils.clamp(look.orbitPitch + up * DEG, -top, top);
}

/**
 * Which edge of the window a mouse is held against, -1, 1 or 0 for neither.
 * Beyond it is neither: dragged out with a button down and let go out there,
 * nothing more is heard of it, and the camera would turn for ever.
 */
function against(at, size, near) {
  if (at < 0 || at > size) return 0;
  return at <= near ? -1 : (at >= size - 1 - near ? 1 : 0);
}

/** Back astern of her, looking ahead, by the shorter way round. */
function lookAhead() {
  look.orbitYaw = Math.round(look.orbitYaw / (Math.PI * 2)) * Math.PI * 2;
  look.orbitPitch = 0;
}

/** Wire every listener. Call once at boot. */
export function initInput() {
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (handsOff) return;
    keys[k] = true;
    if (e.key === ' ') e.preventDefault();
    if (k === 'c' || k === 'v') emit('view:toggle');
    if (k === 'r') lookAhead();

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

  // Nor may a mouse that has left the window go on turning the camera from
  // the edge it left by, or jump it when it comes back in by another.
  window.addEventListener('mouseout', e => { if (!e.relatedTarget) mouse.over = false; });

  window.addEventListener('pointerdown', e => {
    if (handsOff) return;
    touchActive = e.pointerType === 'touch';
    if (S.mode !== 'flight') return;
    // A finger is the gun, the throttle and the helm. A mouse says which button.
    if (e.pointerType === 'mouse') syncMouseButtons(e);
    else if (e.pointerType !== 'touch') pointerDown = true;
    // The first one down has her until it is lifted, and one that has come down
    // on a button is pressing the button.
    else if (finger.id < 0 && !(e.target.closest && e.target.closest('button'))) {
      finger.id = e.pointerId; finger.x = e.clientX; finger.y = e.clientY;
      pointerDown = true;
      pointerAim = dragOf(e);
    }
  });

  window.addEventListener('pointermove', e => {
    if (handsOff) return;
    touchActive = e.pointerType === 'touch';
    if (S.mode !== 'flight') return;
    syncMouseButtons(e);

    if (e.pointerType === 'touch') {
      if (e.pointerId === finger.id) pointerAim = dragOf(e);
    } else if (S.view !== 'cockpit') {
      moveOrbit(e);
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
    if (e.pointerType === 'touch') letGo(e);
    if (handsOff) return;
    touchActive = e.pointerType === 'touch';
    if (e.pointerType === 'mouse') syncMouseButtons(e);
    else if (e.pointerType !== 'touch') pointerDown = false;
  });

  window.addEventListener('pointercancel', e => {
    touchActive = e.pointerType === 'touch';
    if (touchActive) { letGo(e); return; }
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
    if (flying()) e.preventDefault();
  }, { passive: false });
}

/** Drop every held input. Used on focus loss and when a leg ends. */
export function releaseAll() {
  Object.keys(keys).forEach(k => { keys[k] = false; });
  finger.id = -1;
  pointerAim = null;
  pointerDown = false;
  beamDown = false;
  // Autofire is a held input like any other. It re-arms on the next touch.
  touchActive = false;
}

/** Clear the pointer's claim on steering, and look dead ahead again. */
export function clearPointerAim() {
  pointerAim = null;
  look.orbitYaw = 0;
  look.orbitPitch = 0;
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
    const F = SHIP.finger;
    ax = -helmOf(pointerAim.x, F.dead, F.curve) * F.mostX;
    ay = helmOf(pointerAim.y, F.dead, F.curve) * F.mostY;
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

/**
 * Where the camera should be looking this frame.
 *
 * A mouse resting on the edge of the window has nowhere further to go, so it
 * goes on turning the camera from there for as long as it is held against it.
 * @param {number} dt
 * @returns {{yaw:number, pitch:number, orbitYaw:number, orbitPitch:number}} targets, radians
 */
export function readLook(dt) {
  if (S.view === 'cockpit') {
    // So she is seen from astern again the next time the pilot steps outside.
    lookAhead();
    mouse.over = false;
    return look;
  }
  if (mouse.over && !touchActive) {
    const O = CAMERA.orbit, step = O.edgeRate * dt;
    const right = against(mouse.x, window.innerWidth, O.edgePx), up = -against(mouse.y, window.innerHeight, O.edgePx);
    if (right || up) turnOrbit(right * step, up * step);
  }
  return look;
}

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
