/**
 * Camera rigs and the switch between them.
 *
 * Two flight views:
 *   cockpit  first person, eye inside the glass capsule, free look on the mouse
 *   chase    third person, trailing the hull
 *
 * Both are computed every frame into scratch rigs, then blended, so switching
 * mid flight is a smooth move rather than a cut.
 *
 * The rigs are THREE.Camera instances on purpose. `Object3D.lookAt` points the
 * object's +z axis at the target, while a camera looks down its -z axis. Using
 * a plain Object3D as a camera rig points the view backwards.
 */

import * as THREE from 'three';
import { CAMERA } from '../data.js';
import { camera } from './setup.js';
import { shipPos, shipQuat, shipFwd, shipUp } from '../flight/pose.js';
import { ship, setExteriorVisible } from './ship.js';
import { setCockpitVisible } from './cockpit.js';
import { S } from '../state.js';
import { on } from '../bus.js';

/** Scratch rigs, reused. Allocating in the frame loop is a sin. */
const rigCockpit = new THREE.Camera();
const rigChase = new THREE.Camera();
const eyeLocal = new THREE.Vector3();
const eyeWorld = new THREE.Vector3();
const lookAt = new THREE.Vector3();
/** The pilot's head, turned within the ship rather than within the world. */
const _head = new THREE.Euler(0, 0, 0, 'YXZ');
const _headQ = new THREE.Quaternion();
const forward = new THREE.Vector3();

/** 0 means fully chase, 1 means fully cockpit. */
let blend = S.view === 'cockpit' ? 1 : 0;
let blendTarget = blend;

/** Current smoothed head angles, radians. */
let yaw = 0, pitch = 0;

/**
 * How hard the cabin is still rattling from the last hit, decaying to zero.
 * The cockpit stations read `headYaw` and the hit shake must not move them, so
 * this is applied to the camera only.
 */
let kick = 0;

/**
 * How far the lens is open for speed, 0 to 1, eased so that it follows the
 * airspeed rather than snapping to it.
 */
let rush = 0;

/**
 * Decoration that moves is switched off for players who asked for that.
 * Watched rather than sampled once, because a player can change the setting
 * without reloading and a game that ignores that is ignoring the request.
 */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; if (reduceMotion) kick = 0; });
}

on('ship:damage', () => { if (!reduceMotion) kick = CAMERA.cockpit.damageKick; });

const DEG = Math.PI / 180;

/**
 * The vertical field of view to actually use, given the window.
 *
 * `fov` in three.js is vertical, so on a narrow window the horizontal field
 * collapses and everything placed by yaw walks off the sides. This opens the
 * vertical field until the horizontal one reaches CAMERA.minHalfHFovDeg, and
 * stops at CAMERA.maxVFovDeg before the picture turns into a fish eye.
 *
 * Widening only ever pulls things toward the centre, so nothing framed against
 * the base field can be pushed out of shot by it.
 *
 * @param {number} baseFov vertical degrees the shot was designed at
 * @returns {number} vertical degrees to set
 */
export function adaptFov(baseFov) {
  const aspect = camera.aspect || 1;
  const halfH = Math.atan(Math.tan(baseFov * 0.5 * DEG) * aspect);
  const wantH = CAMERA.minHalfHFovDeg * DEG;
  if (halfH >= wantH) return baseFov;
  const halfV = Math.atan(Math.tan(wantH) / aspect);
  return Math.min(CAMERA.maxVFovDeg, halfV * 2 / DEG);
}

/**
 * Set the camera's field of view, adapted to the window, without touching the
 * projection matrix unless it actually moved.
 * @param {number} baseFov
 * @param {number} [extra] degrees to open it by on top, for speed
 */
function applyFov(baseFov, extra) {
  // Added AFTER the window has had its say. Added before, a narrow window
  // that has already opened the lens for its own reasons throws the base away
  // and the speed term goes with it.
  const fov = Math.min(CAMERA.maxVFovDeg, adaptFov(baseFov) + (extra || 0));
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/**
 * Where the pilot's head is pointing, in radians, positive to the left.
 * The cockpit uses this to work out which station is being looked at.
 * @returns {number}
 */
export function headYaw() { return yaw; }

/**
 * Switch view. Safe to call at any time, including mid flight.
 * @param {'cockpit'|'chase'} v
 */
export function setView(v) {
  S.view = (v === 'chase') ? 'chase' : 'cockpit';
  blendTarget = S.view === 'cockpit' ? 1 : 0;
}

/** Flip between the two views. @returns {'cockpit'|'chase'} the new view */
export function toggleView() {
  setView(S.view === 'cockpit' ? 'chase' : 'cockpit');
  return S.view;
}

/** @returns {number} 0 chase, 1 cockpit, fractional while blending */
export function viewBlend() { return blend; }

/**
 * A station the view has been swung to, in radians, or null when the pilot
 * has the con. While locked the mouse does not turn the head: turning to the
 * workbench is a deliberate act, like changing seats, not something you drift
 * into by resting the mouse.
 * @type {number|null}
 */
let lookLock = null;

/**
 * Swing the view to a fixed bearing, or hand it back to the mouse.
 * @param {number|null} yawRadians
 */
export function setLookLock(yawRadians) {
  lookLock = (typeof yawRadians === 'number') ? yawRadians : null;
}

/** @returns {boolean} is the view swung to something other than ahead */
export function isLookLocked() { return lookLock !== null; }

/** How far through the swing we are, 0 settled at the target. @returns {number} */
export function lookSettle() {
  return lookLock === null ? 0 : Math.abs(yaw - lookLock);
}

/** Recentre the head and settle the cabin. Used when a leg starts. */
export function resetLook() { yaw = 0; pitch = 0; kick = 0; lookLock = null; }

/**
 * The direction the pilot is looking, in world space. The harvest gun fires
 * along this, so where you look is where you shoot.
 * @returns {THREE.Vector3} shared vector, copy it if you need to keep it
 */
export function lookDirection() {
  return camera.getWorldDirection(forward);
}

/**
 * Position the camera for a frame of flight.
 *
 * @param {number} dt
 * @param {number} t   elapsed seconds
 * @param {number} px  ship x
 * @param {number} py  ship y
 * @param {number} vx  ship lateral velocity
 * @param {number} vy  ship vertical velocity
 * @param {{yaw:number, pitch:number}} look target head angles, radians
 * @param {number} [speedFrac] airspeed as a fraction of full ahead, 0 to 1.
 *   Passed in by the simulation that owns it: importing it back from there
 *   would make a cycle of the two modules.
 */
export function updateFlightCamera(dt, t, vx, vy, look, speedFrac) {
  // Ease the blend toward its target.
  if (blend !== blendTarget) {
    const step = dt / CAMERA.switchBlend;
    blend = blendTarget > blend ? Math.min(blendTarget, blend + step)
                                : Math.max(blendTarget, blend - step);
  }

  // Ease the head toward where the mouse is pointing, unless the pilot has
  // turned to a station, in which case the swing owns the head until they
  // turn back. The swing is slower than free look so it reads as the chair
  // coming round rather than a cut.
  const free = lookLock === null;
  const k = Math.min(1, dt * (free ? CAMERA.look.smoothing : CAMERA.look.swingSpeed));
  yaw += ((free ? look.yaw : lookLock) - yaw) * k;
  pitch += ((free ? look.pitch : 0) - pitch) * k;

  /* ---------- cockpit rig ---------- */
  const ck = CAMERA.cockpit;
  /*
   * The eye is worked out from the POSE, not from the hull's world matrix.
   *
   * A matrix is only brought up to date when the scene is drawn, so reading
   * one here gets wherever the ship was on the previous frame. That was
   * harmless when she never moved. Now that she does, it put the pilot's head
   * where the ship used to be, several hundred units astern, and the cockpit
   * view showed the cabin from outside like a diagram of itself.
   */
  eyeLocal.set(ck.offset.x, ck.offset.y, ck.offset.z).applyQuaternion(shipQuat);
  eyeWorld.copy(shipPos).add(eyeLocal);

  // Head sway under acceleration, and a light engine vibration.
  eyeWorld.x += -vx * ck.swayX + Math.sin(t * ck.shakeRate) * ck.shakeAmp;
  eyeWorld.y += -vy * ck.swayY + Math.cos(t * ck.shakeRate * 1.3) * ck.shakeAmp;

  // A hit throws the whole cabin about for a moment. Decays fast, so it never
  // turns into a camera that is permanently hard to aim.
  if (kick > 0) {
    kick = Math.max(0, kick - dt * CAMERA.cockpit.damageKick / CAMERA.cockpit.damageKickSettle);
    const r = t * CAMERA.cockpit.damageKickRate;
    eyeWorld.x += Math.sin(r) * kick;
    eyeWorld.y += Math.cos(r * 1.7) * kick;
  }

  rigCockpit.position.copy(eyeWorld);
  // The head turns WITHIN the ship, so her heading comes first and the pilot
  // looking about is applied on top of it. Setting this as a world rotation
  // would have the pilot staring at a fixed compass bearing while the ship
  // turned underneath them.
  _head.set(
    pitch + (kick > 0 ? Math.sin(t * CAMERA.cockpit.damageKickRate * 0.8) * kick : 0),
    yaw,
    ship.rotation.z * ck.leanScale,
    'YXZ'
  );
  rigCockpit.quaternion.copy(shipQuat).multiply(_headQ.setFromEuler(_head));

  /* ---------- chase rig ---------- */
  const ch = CAMERA.chase;
  // Astern of her and a little above, wherever she is and whichever way she
  // is pointing, looking at the hull rather than at a fixed spot in the sky.
  rigChase.position.copy(shipPos)
    .addScaledVector(shipFwd, -ch.distance)
    .addScaledVector(shipUp, ch.height);
  lookAt.copy(shipPos).addScaledVector(shipFwd, -ch.aimZ);
  rigChase.up.copy(shipUp);
  rigChase.lookAt(lookAt);

  /* ---------- blend ---------- */
  camera.position.lerpVectors(rigChase.position, rigCockpit.position, blend);
  camera.quaternion.slerpQuaternions(rigChase.quaternion, rigCockpit.quaternion, blend);

  // The lens opens as she gathers way. Not for a player who asked for less
  // movement: the picture breathing in and out with the throttle is exactly
  // the sort of thing that setting exists to stop.
  const sf = CAMERA.speedFov;
  const want = reduceMotion ? 0 : Math.max(0, Math.min(1, speedFrac || 0));
  rush += (want - rush) * Math.min(1, dt * sf.smoothing);

  applyFov(
    ch.fov + (ck.fov - ch.fov) * blend,
    rush * (sf.chase + (sf.cockpit - sf.chase) * blend)
  );

  applyVisibility();
}

/**
 * Deck and title camera. Slow drift around the moored ship.
 * @param {number} t elapsed seconds
 */
export function updateIdleCamera(t) {
  const id = CAMERA.idle;
  camera.position.set(Math.sin(t * id.driftRate) * id.driftAmp, id.height, id.distance);
  camera.lookAt(0, 0, -4);
  // Moored, so there is no speed for the lens to be open for.
  rush = 0;
  applyFov(id.fov);
  // Always show the whole ship while moored, whichever view is selected.
  setExteriorVisible(true);
  setCockpitVisible(true);
}

/**
 * Hide the parts of the hull that would be inside the lens, but only once
 * the blend is far enough in that the pop is invisible.
 */
function applyVisibility() {
  setExteriorVisible(blend < 0.85);
  setCockpitVisible(blend > 0.02);
}
