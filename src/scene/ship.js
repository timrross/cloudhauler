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
import { SHIP } from '../data.js';
import { scene, matte } from './setup.js';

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

export function buildShip() {
  shipGroup = new THREE.Group();
  ship = new THREE.Group();

  // Gas envelope.
  const env = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 12), matte(0x8c6a3a));
  env.scale.set(1, 0.78, 2.5);
  env.position.y = 0.95;
  ship.add(env);
  exteriorOnly.push(env);

  // Brass banding.
  for (let b = -1; b <= 1; b++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.07, 8, 20), matte(0xc9a227));
    band.rotation.y = Math.PI / 2;
    band.position.set(0, 0.95, b * 1.5);
    band.scale.set(0.8, 0.8, 1);
    ship.add(band);
    exteriorOnly.push(band);
  }

  // Gondola. Hidden in first person, where the cockpit shell stands in for it.
  const gon = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.7, 3.1), matte(0x39434a));
  gon.position.y = -0.35;
  ship.add(gon);
  exteriorOnly.push(gon);

  // Harvest gun on the nose. Hidden in first person, where it sits directly
  // down the pilot's eyeline and reads as a disc blocking the middle of the
  // screen rather than as a gun.
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 1.5, 10), matte(0xc9a227));
  gun.rotation.x = Math.PI / 2;
  gun.position.set(0, -0.35, -2.1);
  ship.add(gun);
  exteriorOnly.push(gun);

  muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.35, -2.9);
  ship.add(muzzle);

  // Tail fins.
  const finV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.9), matte(0xc4342b));
  finV.position.set(0, 1.1, 3.2);
  ship.add(finV);
  exteriorOnly.push(finV);

  const finH = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.9), matte(0xc4342b));
  finH.position.set(0, 0.95, 3.2);
  ship.add(finH);
  exteriorOnly.push(finH);

  // Engine pods with spinning props.
  const podGeo = new THREE.CylinderGeometry(0.26, 0.3, 1.1, 10);
  const podMat = matte(0x22282c);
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
}

/**
 * Place the hull for a frame of flight.
 * @param {number} px @param {number} py
 * @param {number} vx @param {number} vy
 * @param {number} t elapsed seconds
 */
export function flyShip(px, py, vx, vy, t) {
  ship.position.set(px, py + Math.sin(t * SHIP.bobRate) * SHIP.bobAmp, 0);
  ship.rotation.z = -vx * SHIP.bankPerVx;
  ship.rotation.x = vy * SHIP.pitchPerVy;
}

/**
 * Show or hide the parts that would be inside the camera in first person.
 * @param {boolean} visible
 */
export function setExteriorVisible(visible) {
  for (let i = 0; i < exteriorOnly.length; i++) exteriorOnly[i].visible = visible;
}
