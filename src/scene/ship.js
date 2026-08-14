/**
 * The player's airship.
 *
 * Built as a single group so that both camera modes can use it. In chase view
 * you see the whole thing. In cockpit view the camera sits inside the cabin,
 * which is an open shell rather than a solid box, so the nose, the harvest gun
 * and the engine pods stay visible through the canopy.
 *
 * `shipGroup` is the anchor that never moves. `ship` is the hull that banks,
 * bobs and translates. Camera rigs read `ship` directly.
 */

import * as THREE from 'three';
import { SHIP, COCKPIT } from '../data.js';
import { scene, matte } from './setup.js';
import { shipPos, shipQuat } from '../flight/pose.js';
import { S } from '../state.js';
import { on } from '../bus.js';

/** Anchor. Stays at the origin. @type {THREE.Group} */
export let shipGroup = null;

/** The hull. Banks, pitches and translates with the player. @type {THREE.Group} */
export let ship = null;

/** Spinning propellers. @type {THREE.Object3D[]} */
export const props = [];

/** Parts hidden while the camera is inside the cabin. @type {THREE.Object3D[]} */
export const exteriorOnly = [];

/** Muzzle anchor, so effects can find the gun barrel tip. @type {THREE.Object3D} */
export let muzzle = null;

/**
 * Skin materials that scorch as the hull goes down, paired with the colour they
 * started at. The cockpit does the same job on the inside, and this is what a
 * player flying in chase view sees instead.
 * @type {Array<{mat:THREE.MeshStandardMaterial, base:number}>}
 */
const skin = [];

/**
 * Register a material as part of the visible skin.
 * @param {THREE.MeshStandardMaterial} mat
 * @param {number} base the colour it is painted
 * @returns {THREE.MeshStandardMaterial} mat
 */
function scorchable(mat, base) {
  skin.push({ mat, base });
  return mat;
}

/**
 * Push the current hull through the paintwork. Idempotent, and derived only
 * from `S.hull`, so a repair anywhere cleans the ship up on its own.
 */
function applyHullWear() {
  const frac = S.hullMax > 0 ? Math.max(0, Math.min(1, S.hull / S.hullMax)) : 0;
  const soot = (1 - frac) * COCKPIT.damage.scorchMax;
  for (let i = 0; i < skin.length; i++) {
    skin[i].mat.color.setHex(skin[i].base).multiplyScalar(1 - soot);
  }
}

on('ship:damage', applyHullWear);
on('ship:heal', applyHullWear);
on('ship:patch', applyHullWear);
on('leg:start', applyHullWear);
// An abort restores the hull to a fraction of max without emitting a heal, so
// without this the deck showed a charred hull over a gauge reading 40 percent
// while the player decided whether to buy the refit.
on('leg:end', applyHullWear);
on('ship:abort', applyHullWear);
// Boot fires after the logbook has been read, so a ship that was put away
// battered comes back out of the shed battered.
on('boot', applyHullWear);

export function buildShip() {
  shipGroup = new THREE.Group();
  ship = new THREE.Group();

  // Shared skin materials. One brass, one canvas, one steel, all of which take
  // soot as the hull goes down.
  const canvasMat = scorchable(matte(0x8c6a3a), 0x8c6a3a);
  const brassMat = scorchable(matte(0xc9a227), 0xc9a227);
  const steelMat = scorchable(matte(0x39434a), 0x39434a);

  // Gas envelope.
  const env = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 12), canvasMat);
  env.scale.set(1, 0.78, 2.5);
  env.position.y = SHIP.envelopeY;
  ship.add(env);
  // Deliberately NOT exterior only. The gas bag is what the cab is slung
  // under, so from the cockpit it is the ceiling of the world: look up past
  // the deckhead and there it is.

  // Brass banding.
  const bandGeo = new THREE.TorusGeometry(1.42, 0.07, 8, 20);
  for (let b = -1; b <= 1; b++) {
    const band = new THREE.Mesh(bandGeo, brassMat);
    band.rotation.y = Math.PI / 2;
    band.position.set(0, SHIP.envelopeY, b * 1.5);
    band.scale.set(0.8, 0.8, 1);
    ship.add(band);
    exteriorOnly.push(band);
  }

  // Gondola. Hidden in first person, where the cockpit shell stands in for it.
  const gon = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.7, 3.1), steelMat);
  gon.position.y = -0.35;
  ship.add(gon);
  exteriorOnly.push(gon);

  // Harvest gun on the nose. Hidden in first person, where it sits directly
  // down the pilot's eyeline and reads as a disc blocking the middle of the
  // screen rather than as a gun.
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 1.5, 10), brassMat);
  gun.rotation.x = Math.PI / 2;
  gun.position.set(0, -0.35, -2.1);
  ship.add(gun);
  exteriorOnly.push(gun);

  // Suspension cables. Four of them, from the gondola shoulders up into the
  // envelope, so the ship reads as a bag with a boat hung under it rather
  // than a lump with a box stuck on.
  const cableGeo = new THREE.CylinderGeometry(0.035, 0.035, SHIP.envelopeY, 6);
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sz = -1; sz <= 1; sz += 2) {
      const cable = new THREE.Mesh(cableGeo, brassMat);
      cable.position.set(sx * 0.52, SHIP.envelopeY * 0.5 - 0.2, sz * 1.15);
      cable.rotation.z = -sx * 0.11;
      ship.add(cable);
      exteriorOnly.push(cable);
    }
  }

  muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.35, -2.9);
  ship.add(muzzle);

  // Tail fins.
  const finMat = scorchable(matte(0xc4342b), 0xc4342b);
  const finV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.9), finMat);
  finV.position.set(0, SHIP.envelopeY + 0.15, 3.2);
  ship.add(finV);
  exteriorOnly.push(finV);

  const finH = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.9), finMat);
  finH.position.set(0, SHIP.envelopeY, 3.2);
  ship.add(finH);
  exteriorOnly.push(finH);

  // Engine pods with spinning props.
  const podGeo = new THREE.CylinderGeometry(0.26, 0.3, 1.1, 10);
  const podMat = scorchable(matte(0x22282c), 0x22282c);
  const bladeMat = matte(0xb0b6ba);
  for (let s = -1; s <= 1; s += 2) {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(s * 1.3, -0.2, 0.9);
    ship.add(pod);
    exteriorOnly.push(pod);

    const bladeA = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.09, 0.12), bladeMat);
    bladeA.position.set(s * 1.3, -0.2, 0.3);
    ship.add(bladeA);
    props.push(bladeA);
    exteriorOnly.push(bladeA);

    const bladeB = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.7, 0.09), bladeMat);
    bladeB.position.set(s * 1.3, -0.2, 0.3);
    ship.add(bladeB);
    props.push(bladeB);
    exteriorOnly.push(bladeB);
  }

  shipGroup.add(ship);
  scene.add(shipGroup);

  return ship;
}

/**
 * Spin the propellers. Called every frame in every mode.
 * @param {number} dt
 * @param {number} [rate]
 */
export function spinProps(dt, rate) {
  const r = (rate === undefined ? 24 : rate) * dt;
  for (let i = 0; i < props.length; i++) props[i].rotation.z += r;
}

/**
 * Idle float, used on the deck and title where there is no player input.
 * @param {number} t elapsed seconds
 */
export function idleFloat(t) {
  ship.position.set(0, Math.sin(t * 0.8) * 0.25, 0);
  ship.rotation.set(0, 0, Math.sin(t * 0.6) * 0.05);
  shipGroup.position.set(0, 0, 0);
  shipGroup.quaternion.identity();
}

/**
 * Place the hull for a frame of flight.
 * @param {number} px @param {number} py
 * @param {number} vx @param {number} vy
 * @param {number} t elapsed seconds
 */
export function flyShip(bank, tilt, t) {
  // The anchor carries her through the world; the hull leans and bobs inside
  // it. Keeping the two apart means the lean never leaks into her heading.
  shipGroup.position.copy(shipPos);
  shipGroup.quaternion.copy(shipQuat);
  ship.position.set(0, Math.sin(t * SHIP.bobRate) * SHIP.bobAmp, 0);
  ship.rotation.set(tilt, 0, bank);
}

/**
 * Show or hide the parts that would be inside the camera in first person.
 * @param {boolean} visible
 */
export function setExteriorVisible(visible) {
  for (let i = 0; i < exteriorOnly.length; i++) exteriorOnly[i].visible = visible;
}
