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
import { SHIP, COCKPIT, BEAM } from '../data.js';
import { scene, followLight } from './setup.js';
import { dress } from './surface.js';
import { modelPiece } from './models.js';
import { shipPos, shipQuat } from '../flight/pose.js';
import { S } from '../state.js';
import { on } from '../bus.js';

/** Anchor. Stays at the origin. @type {THREE.Group} */
export let shipGroup = null;

/** The hull. Banks, pitches and translates with the player. @type {THREE.Group} */
export let ship = null;

/** Spinning propellers. @type {THREE.Object3D[]} */
export const props = [];

/**
 * What steers her, each hung on its own hinge. `axis` is the hinge, in the
 * piece's own frame, and `yaw`, `pitch` how far it goes over, in radians, for
 * full helm to port and for full nose up.
 * @type {Array<{mesh:THREE.Object3D, rest:THREE.Quaternion, axis:THREE.Vector3, yaw:number, pitch:number}>}
 */
const flaps = [];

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
 * @param {object} [how] its grain and shine, see `dress`
 * @returns {THREE.MeshStandardMaterial} mat
 */
function scorchable(mat, base, how) {
  skin.push({ mat, base });
  return dress(mat, how);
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

/** The burner flames, driven by `setThrust`. @type {THREE.Mesh[]} */
const flames = [];

/** The blur a turning propeller leaves, one a side. @type {THREE.Mesh[]} */
const discs = [];

/**
 * What she is made of. The names are the materials' names in Blender, and the
 * colour is in the model, corner by corner, so each is white here and only
 * carries the shine, the grain and the soot.
 */
function shipMaterials() {
  const made = (roughness, metalness, how) => scorchable(new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness, metalness
  }), 0xffffff, how);
  return {
    canvas: made(0.95, 0, { grain: 'cloth', bump: 0.5, sky: 0.9 }),
    paint: made(0.62, 0.12, { grain: 'metal', bump: 0.35 }),
    // Two brasses: one that is polished, and one left out in the weather.
    brass: made(0.3, 0.94, { sky: 1.5 }),
    bronze: made(0.5, 0.82, { sky: 1.3 }),
    iron: made(0.46, 0.7, { sky: 1.25 }),
    // Lamps and portholes. Lit from inside, so no soot and no sky.
    // The colour is in the model, pale in the middle and amber at the rim.
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    lens: new THREE.MeshBasicMaterial({ color: BEAM.colour, fog: false })
  };
}

/**
 * Put her together.
 *
 * SHE IS A MODEL NOW. She was a hundred and ten boxes, cones and cylinders
 * added one at a time in this file, and every one of them was a separate
 * thing for the graphics card to be told about. She is built in Blender by
 * models/airship.py, from the same numbers in SHIP that the flying uses, and
 * comes in as one mesh for each thing she is made of.
 *
 * What is left here is what moves or gives light: the propellers, the flaps
 * and the flames.
 */
export function buildShip() {
  shipGroup = new THREE.Group();
  ship = new THREE.Group();
  const M = shipMaterials();

  const add = (mesh, outsideOnly) => {
    ship.add(mesh);
    if (outsideOnly) exteriorOnly.push(mesh);
    return mesh;
  };

  // Deliberately NOT exterior only. The gas bag is what the cab is slung
  // under, so from the cockpit it is the ceiling of the world: look up past
  // the deckhead and there it is.
  add(new THREE.Mesh(modelPiece('airship', 'bag.canvas'), M.canvas), false);
  for (const k of ['canvas', 'paint', 'brass', 'bronze', 'iron', 'glow', 'lens']) {
    add(new THREE.Mesh(modelPiece('airship', 'trim.' + k), M[k]), true);
  }

  muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.35, -2.9);
  ship.add(muzzle);

  const TH = SHIP.thruster, N = SHIP.nacelle, PR = SHIP.prop;
  const throatGeo = new THREE.CircleGeometry(TH.nozzleRadius * 0.7, 16);
  // Unit cones, stood on end with the point upward, so a scale is a length.
  const flameGeo = new THREE.ConeGeometry(1, 1, 16, 1, true);
  flameGeo.translate(0, 0.5, 0);
  const light = colour => new THREE.MeshBasicMaterial({
    color: colour, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false
  });
  const throatMat = new THREE.MeshBasicMaterial({ color: TH.coreColour, fog: false });
  const discGeo = new THREE.CircleGeometry(PR.radius, 28);
  const aft = TH.wingZ + TH.wingChord / 2;

  for (let s = -1; s <= 1; s += 2) {
    const throat = add(new THREE.Mesh(throatGeo, throatMat), true);
    throat.position.set(s * N.x, N.y, aft + TH.nozzleLength * 0.55);

    // Two flames, one inside the other: a pale core and a wider, redder
    // sheath. Turned so the point trails aft.
    for (const [colour, wide] of [[TH.sheathColour, 1], [TH.coreColour, 0.5]]) {
      const flame = add(new THREE.Mesh(flameGeo, light(colour)), true);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(s * N.x, N.y, aft + TH.nozzleLength - 0.1);
      flame.userData.wide = wide * TH.nozzleRadius * 0.8;
      flame.userData.phase = s * 1.7 + wide * 2.3;
      flame.renderOrder = 4;
      flames.push(flame);
    }

    // The propeller. One group, so one thing turns.
    const prop = new THREE.Group();
    prop.position.set(s * N.x, N.y, N.front - 0.03);
    prop.add(new THREE.Mesh(modelPiece('airship', 'prop.paint'), M.paint));
    prop.add(new THREE.Mesh(modelPiece('airship', 'prop.brass'), M.brass));
    add(prop, true);
    props.push(prop);

    const disc = add(new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({
      color: PR.colour, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
    })), true);
    disc.position.copy(prop.position);
    discs.push(disc);
  }

  hangFlaps(add, M.paint);

  // Everything solid throws a shadow and takes one. Light does neither.
  ship.traverse(o => {
    if (o.isMesh && o.material.isMeshStandardMaterial) o.castShadow = o.receiveShadow = true;
  });

  shipGroup.add(ship);
  scene.add(shipGroup);

  return ship;
}

/**
 * Hang the rudders, elevators, ailerons and winglet rudders on their hinges.
 *
 * WHICH WAY EACH GOES. She turns about her middle and these are all astern of
 * it, so a flap pushes the TAIL, and the nose goes the other way. To bring
 * the nose to port the rudders go over to port: the air throws the tail to
 * starboard. To lift it the elevators go up, and the tail is pushed down. And
 * she leans into a turn, so the aileron on the inside goes up and the one on
 * the outside goes down.
 *
 * @param {(mesh:THREE.Mesh, outsideOnly:boolean) => THREE.Mesh} add
 * @param {THREE.Material} paint
 */
function hangFlaps(add, paint) {
  const FL = SHIP.flaps, F = SHIP.fin, rad = Math.PI / 180;
  const hang = (piece, axis, yaw, pitch) => {
    const mesh = add(new THREE.Mesh(modelPiece('airship', piece + '.paint'), paint), true);
    const flap = { mesh, rest: new THREE.Quaternion(), axis, yaw, pitch };
    flaps.push(flap);
    return flap;
  };

  // The tail, a quarter turn at a time from the top one round by port. Each
  // is modelled standing up, so the one hinge serves for all.
  const upright = new THREE.Vector3(0, 1, 0), astern = new THREE.Vector3(0, 0, 1);
  const r = FL.rudderDeg * rad, e = FL.elevatorDeg * rad;
  [['rudder', -r, 0], ['elevator', 0, e], ['rudder', r, 0], ['elevator', 0, -e]].forEach(([piece, yaw, pitch], k) => {
    const flap = hang(piece, upright, yaw, pitch);
    flap.mesh.position.set(0, SHIP.envelopeY, F.rootZ + F.hinge);
    flap.rest.setFromAxisAngle(astern, k * Math.PI / 2);
    flap.mesh.quaternion.copy(flap.rest);
  });

  // The wings. Port is starboard in a mirror, hinge and all, so the same turn
  // about a mirrored hinge sends one aileron up as the other goes down.
  for (let s = -1; s <= 1; s += 2) {
    for (const [piece, yaw] of [['aileron', FL.aileronDeg * rad], ['winglet', -FL.wingletDeg * rad]]) {
      const { at, along } = FL[piece];
      const { mesh } = hang(piece, new THREE.Vector3(along[0] * s, along[1], along[2]).normalize(), yaw, 0);
      mesh.position.set(at[0] * s, at[1], at[2]);
      mesh.scale.x = s;
    }
  }
}

/** Where the helm is, and where the flaps have got to on their way there. */
const helm = { yaw: 0, pitch: 0 }, over = { yaw: 0, pitch: 0 };
const _swing = new THREE.Quaternion();

/**
 * Tell the flaps where the helm is.
 * @param {number} yaw -1 to 1, positive for the nose to port
 * @param {number} pitch -1 to 1, positive for the nose up
 */
export function setHelm(yaw, pitch) {
  helm.yaw = yaw;
  helm.pitch = pitch;
}

/**
 * Move the flaps towards the helm. Called every frame in every mode, so they
 * come back to the middle when a leg ends with a key still down.
 * @param {number} dt
 */
export function moveFlaps(dt) {
  const k = 1 - Math.exp(-SHIP.flaps.quick * dt);
  over.yaw += (helm.yaw - over.yaw) * k;
  over.pitch += (helm.pitch - over.pitch) * k;
  for (let i = 0; i < flaps.length; i++) {
    const f = flaps[i];
    _swing.setFromAxisAngle(f.axis, f.yaw * over.yaw + f.pitch * over.pitch);
    f.mesh.quaternion.copy(f.rest).multiply(_swing);
  }
}

/**
 * Spin the propellers. Called every frame in every mode.
 * @param {number} dt
 * @param {number} [rate]
 */
export function spinProps(dt, rate) {
  const turn = rate === undefined ? 24 : rate;
  const r = turn * dt;
  for (let i = 0; i < props.length; i++) props[i].rotation.z += r;
  // Turning fast, the blades are a blur: a faint disc that comes up with the
  // revs. It is what the eye sees of a propeller at speed, and it hides the
  // way three blades drawn sixty times a second seem to stand still or run
  // backwards.
  const blur = Math.max(0, Math.min(1, (turn - SHIP.propIdle) / (SHIP.propFull - SHIP.propIdle))) * SHIP.prop.blur;
  for (let i = 0; i < discs.length; i++) discs[i].material.opacity = blur;
}

/** Watched, not sampled once, so changing the setting takes effect at once. */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
}

/**
 * Set the burners for a frame.
 *
 * The flame is the throttle, drawn. A flicker at the nozzle when she is
 * stopped, a tail several times as long at full ahead, and it trembles the
 * way a flame does unless the player has asked for less movement.
 *
 * @param {number} frac airspeed as a fraction of full ahead, 0 to 1
 * @param {number} t elapsed seconds
 */
export function setThrust(frac, t) {
  const TH = SHIP.thruster;
  const f = Math.max(0, Math.min(1, frac || 0));
  for (let i = 0; i < flames.length; i++) {
    const m = flames[i];
    const u = m.userData;
    const tremble = reduceMotion ? 1
      : 1 + TH.flicker * (Math.sin(t * TH.flickerRate + u.phase) * 0.6 + Math.sin(t * TH.flickerRate * 2.7 + u.phase * 3) * 0.4);
    const len = (TH.flameIdle + (TH.flameFull - TH.flameIdle) * f) * tremble;
    // Geometry is a unit cone lying along the mesh's own y, which the
    // rotation has turned aft: y is its length, x and z how wide it is.
    m.scale.set(u.wide, len, u.wide);
    m.material.opacity = (TH.opacityIdle + (TH.opacityFull - TH.opacityIdle) * f) * (0.85 + 0.15 * tremble);
  }
}

/**
 * Idle float, used on the deck and title where there is no player input.
 * @param {number} t elapsed seconds
 */
export function idleFloat(t) {
  setHelm(0, 0);
  ship.position.set(0, Math.sin(t * 0.8) * 0.25, 0);
  ship.rotation.set(0, 0, Math.sin(t * 0.6) * 0.05);
  shipGroup.position.set(0, 0, 0);
  shipGroup.quaternion.identity();
  followLight(shipGroup.position);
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
  followLight(shipGroup.position);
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
