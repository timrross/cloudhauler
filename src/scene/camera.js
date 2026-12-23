/**
 * Camera rigs and the switch between them.
 *
 * Two flight views:
 *   cockpit  first person, eye inside the glass capsule, free look on the mouse
 *   chase    third person, trailing the hull, and carried round her by the mouse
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
import { camera, bounceLight } from './setup.js';
import { shipPos, shipQuat } from '../flight/pose.js';
import { ship, setExteriorVisible } from './ship.js';
import { setCockpitVisible, setFittings, setCabinView } from './cockpit.js';
import { S } from '../state.js';
import { on } from '../bus.js';

/** Scratch rigs, reused. Allocating in the frame loop is a sin. */
const rigCockpit = new THREE.Camera();
const rigChase = new THREE.Camera();
const eyeLocal = new THREE.Vector3();
const eyeWorld = new THREE.Vector3();
const _orbit = new THREE.Vector3();
/** The pilot's head, turned within the ship rather than within the world. */
const _head = new THREE.Euler(0, 0, 0, 'YXZ');
const _headQ = new THREE.Quaternion();
const forward = new THREE.Vector3();

/** 0 means fully chase, 1 means fully cockpit. */
let blend = S.view === 'cockpit' ? 1 : 0;
let blendTarget = blend;

/**
 * Which of the two outside views, eased: 0 is close alongside, 1 is the long
 * view from astern. The chase rig is one rig that slides between the two, so
 * stepping from one to the other is a pull back and not a cut.
 */
let reach = S.view === 'close' ? 0 : 1;
let reachTarget = reach;

/** Current smoothed head angles, radians. */
let yaw = 0, pitch = 0;

/** How far round her, and over or under, the outside camera is. Smoothed, radians. */
let orbitYaw = 0, orbitPitch = 0;
/** The angle between that and dead astern, 0 to about pi. */
let turned = 0;

/**
 * How hard the cabin is still rattling from the last hit, decaying to zero.
 * Applied to the camera only, never to the smoothed head angles, so a hit
 * shakes the view without walking the pilot's gaze off what they were aiming at.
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
 * Switch view. Safe to call at any time, including mid flight.
 * @param {'cockpit'|'close'|'chase'} v
 */
export function setView(v) {
  S.view = (v === 'chase' || v === 'close') ? v : 'cockpit';
  blendTarget = S.view === 'cockpit' ? 1 : 0;
  if (S.view !== 'cockpit') {
    reachTarget = S.view === 'close' ? 0 : 1;
    // Coming out of the cabin there is no outside view on screen to slide
    // from, so the rig is simply put where it is wanted.
    if (blend > 0.98) reach = reachTarget;
  }
}

/** What each view steps to: out of the cabin to close alongside, back to the long view, and in again. */
const NEXT_VIEW = { cockpit: 'close', close: 'chase', chase: 'cockpit' };

/** Step to the next view. @returns {'cockpit'|'close'|'chase'} the new view */
export function toggleView() {
  setView(NEXT_VIEW[S.view] || 'cockpit');
  return S.view;
}

/** @returns {number} 0 chase, 1 cockpit, fractional while blending */
export function viewBlend() { return blend; }

/** Recentre the head and settle the cabin. Used when a leg starts. */
export function resetLook() { yaw = 0; pitch = 0; kick = 0; orbitYaw = 0; orbitPitch = 0; turned = 0; }

/** Has the outside camera been carried round far enough that she is no longer being flown along the view. */
export function lookedAway() { return blend < 0.5 && turned > CAMERA.orbit.awayDeg * DEG; }

/**
 * The direction the pilot is looking, in world space. The harvest gun fires
 * along this, so where you look is where you shoot.
 * @returns {THREE.Vector3} shared vector, copy it if you need to keep it
 */
export function lookDirection() {
  /*
   * From the camera's own turn, not from its world matrix. The matrix is only
   * brought up to date when the picture is drawn, so read during the flight
   * step it is the way she was looking a frame ago, and the beam was cut
   * along a line the pilot had already looked away from.
   */
  return forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
}

/**
 * Where the pilot's eye is, in world space. The line of sight starts here.
 * @returns {THREE.Vector3} the camera's own position, do not write to it
 */
export function eyePosition() {
  return camera.position;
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
 * @param {{yaw:number, pitch:number, orbitYaw:number, orbitPitch:number}} look
 *   where the head and the outside camera are asked to look, radians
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

  // Ease the head toward where the mouse is pointing. Nothing else ever owns
  // it: the pilot's chair used to swing round to a bench and lock the view
  // there, which left a child staring sideways at a wall while the ship flew
  // on, and the workshop is a panel now for exactly that reason.
  const k = Math.min(1, dt * CAMERA.look.smoothing);
  yaw += (look.yaw - yaw) * k;
  pitch += (look.pitch - pitch) * k;
  const ko = Math.min(1, dt * CAMERA.orbit.smoothing);
  orbitYaw += (look.orbitYaw - orbitYaw) * ko;
  orbitPitch += (look.orbitPitch - orbitPitch) * ko;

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
  if (reach !== reachTarget) {
    const step = dt / CAMERA.switchBlend;
    reach = reachTarget > reach ? Math.min(reachTarget, reach + step)
                                : Math.max(reachTarget, reach - step);
  }
  // Eased at both ends, so the pull back starts and stops gently.
  const far = reach * reach * (3 - 2 * reach);
  const cl = CAMERA.close, ch = CAMERA.chase;
  const between = (a, b) => a + (b - a) * far;
  /*
   * Astern of her and a little above, wherever she is and whichever way she
   * is pointing, looking on past her at the way ahead. Close in, it is also
   * off her starboard quarter: see CAMERA.close.
   *
   * The mouse carries that round her. It is worked out as angles in her own
   * frame, about a point in the middle of her: where the lens sits (`az` round
   * from astern, `el` up from level, `r` out) and which way it faces. Not
   * turned at all, both come out as the plain view from astern. Turned, the
   * lens comes round off the way ahead and on to her, because by then she is
   * what is being looked at.
   */
  const O = CAMERA.orbit;
  const ox = between(cl.side, 0), oy = between(cl.height, ch.height) - O.pivotY, oz = between(cl.distance, ch.distance);
  const r = Math.hypot(ox, oy, oz);
  const el0 = Math.asin(oy / r);
  const over = orbitPitch / (O.pitchMax * DEG);
  const az = Math.atan2(ox, oz) + orbitYaw;
  // Whatever height the view starts from is used up by the ends of the swing,
  // so the top and the bottom are the same for both views and neither sticks.
  const el = el0 * (1 - Math.abs(over)) - orbitPitch;
  _orbit.set(Math.sin(az) * Math.cos(el) * r, O.pivotY + Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r);
  rigChase.position.copy(_orbit).applyQuaternion(shipQuat).add(shipPos);

  const ax = -ox, ay = -O.pivotY - oy, az0 = between(cl.aimZ, ch.aimZ) - oz;
  turned = Math.hypot(Math.atan2(Math.sin(orbitYaw), Math.cos(orbitYaw)), orbitPitch);
  const onHer = THREE.MathUtils.smoothstep(turned, 0, O.centreBy * DEG);
  const aheadYaw = Math.atan2(-ax, -az0) + orbitYaw, aheadPitch = Math.atan2(ay, Math.hypot(ax, az0)) + orbitPitch;
  _head.set(aheadPitch + (-el - aheadPitch) * onHer, aheadYaw + (az - aheadYaw) * onHer, 0, 'YXZ');
  rigChase.quaternion.copy(shipQuat).multiply(_headQ.setFromEuler(_head));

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
    between(cl.fov, ch.fov) + (ck.fov - between(cl.fov, ch.fov)) * blend,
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
  setFittings(true);
  // Seen from the deck, so the projections on the glass are put away.
  setCabinView(false);
  bounceLight(0);
}

/**
 * Hide the parts of the hull that would be inside the lens, but only once
 * the blend is far enough in that the pop is invisible.
 */
function applyVisibility() {
  setExteriorVisible(blend < 0.85);
  /*
   * THE CABIN IS PART OF THE SHIP, so it is always drawn. It used to be
   * switched off the moment the camera left it, and the ship seen from astern
   * was a gas bag with a plain steel box under it: the glazed pod the pilot
   * had just been sitting in was simply gone. What does go, from outside, is
   * the light projected on the inside of the glass, which is drawn over
   * everything and from astern would hang in the air in front of the hull.
   */
  setCockpitVisible(true);
  // What is inside it is not worth drawing from right astern, a long way off.
  setFittings(blend > 0 || reach < 1 || turned > 0.2);
  setCabinView(blend > 0.02);
  bounceLight(blend);
}
