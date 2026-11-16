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

/** The burner flames, driven by `setThrust`. @type {THREE.Mesh[]} */
const flames = [];

/**
 * The gondola's hull, as a shape and not a box.
 *
 * It was a plain steel cuboid, which is what a placeholder looks like. A hull
 * has a section and a run: flat on top where the wings and the cables land,
 * chamfered in at the shoulders, flared to a chine, then turned under to a
 * narrow flat keel, like the bottom of a boat. And it changes along its
 * length: full where it meets the cabin, fullest a little astern of that,
 * then drawn in and up to a blunt point under the tail.
 *
 * So it is LOFTED. `SHIP.hull.stations` are slices across her, bow to stern,
 * each saying how wide she is there and where her top and her keel are. The
 * same eight cornered section is drawn at every one and the slices are
 * skinned together. The corners are left hard, like everything else aboard.
 *
 * @returns {THREE.BufferGeometry}
 */
function hullGeometry() {
  const H = SHIP.hull;
  const rings = H.stations.map(([z, w, top, keel]) => {
    const h = top - keel;
    // Port shoulder round to port chine, going over the top and down the
    // starboard side: eight corners to a slice.
    return [
      [-w * H.deck, top], [w * H.deck, top],
      [w, top - h * H.shoulder], [w, keel + h * H.chine],
      [w * H.keel, keel], [-w * H.keel, keel],
      [-w, keel + h * H.chine], [-w, top - h * H.shoulder]
    ].map(([x, y]) => new THREE.Vector3(x, y, z));
  });

  const pos = [];
  const tri = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1];
    for (let i = 0; i < A.length; i++) {
      const j = (i + 1) % A.length;
      // Wound so the outside faces out, with the bow at the lower z.
      tri(A[i], B[i], A[j]);
      tri(A[j], B[i], B[j]);
    }
  }
  // Closed at both ends, as a fan from the middle of each slice.
  const cap = (ring, flip) => {
    const mid = new THREE.Vector3();
    for (const p of ring) mid.add(p);
    mid.divideScalar(ring.length);
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      if (flip) tri(mid, ring[i], ring[j]); else tri(mid, ring[j], ring[i]);
    }
  };
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * The things bolted to the hull that make it a ship's side and not a slab:
 * a brass rubbing strake along each flank, lit portholes into the engine
 * room, a hatch and a stack on the deck, and a skeg under the stern.
 */
function dressHull(brassMat, steelMat) {
  const H = SHIP.hull;
  const add = mesh => { ship.add(mesh); exteriorOnly.push(mesh); return mesh; };

  // How wide she is and where her top and keel are at a given z, read off
  // the same stations the hull was skinned from.
  const at = z => {
    const S = H.stations;
    for (let i = 0; i < S.length - 1; i++) {
      if (z >= S[i][0] && z <= S[i + 1][0]) {
        const t = (z - S[i][0]) / (S[i + 1][0] - S[i][0]);
        return S[i].map((v, k) => v + (S[i + 1][k] - v) * t);
      }
    }
    return S[S.length - 1];
  };

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x2a1c0c, emissive: H.portGlow, emissiveIntensity: 1.6, roughness: 0.3
  });
  const ringGeo = new THREE.TorusGeometry(H.portRadius, 0.022, 6, 16);
  const paneGeo = new THREE.CircleGeometry(H.portRadius * 0.92, 14);
  const strakeGeo = new THREE.BoxGeometry(0.035, 0.05, 1);

  for (let s = -1; s <= 1; s += 2) {
    // The strake, in two lengths so it follows her as she draws in aft.
    for (let k = 0; k < H.strake.length - 1; k++) {
      const z0 = H.strake[k], z1 = H.strake[k + 1];
      const a = at(z0), b = at(z1);
      const y = l => l[2] - (l[2] - l[3]) * H.shoulder - 0.03;
      const strake = add(new THREE.Mesh(strakeGeo, brassMat));
      const len = Math.hypot(z1 - z0, b[1] - a[1], y(b) - y(a));
      strake.scale.z = len;
      strake.position.set(s * (a[1] + b[1]) / 2 * 1.005, (y(a) + y(b)) / 2, (z0 + z1) / 2);
      strake.rotation.y = s * Math.atan2(b[1] - a[1], z1 - z0);
      strake.rotation.x = -Math.atan2(y(b) - y(a), z1 - z0);
    }

    // Portholes, lit from inside.
    for (const z of H.ports) {
      const l = at(z);
      const y = (l[2] + l[3]) / 2 + 0.06;
      const ring = add(new THREE.Mesh(ringGeo, brassMat));
      ring.rotation.y = Math.PI / 2;
      ring.position.set(s * (l[1] + 0.006), y, z);
      const pane = add(new THREE.Mesh(paneGeo, glassMat));
      pane.rotation.y = s * Math.PI / 2;
      pane.position.set(s * (l[1] + 0.004), y, z);
    }
  }

  // A hatch on the deck and a stack behind it.
  const deck = at(0.75);
  const hatch = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.62), steelMat));
  hatch.position.set(0, deck[2] + 0.03, 0.75);
  const coaming = add(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.68), brassMat));
  coaming.position.set(0, deck[2] + 0.005, 0.75);
  const stack = add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.34, 10), brassMat));
  stack.position.set(0.2, at(1.45)[2] + 0.15, 1.45);
  stack.rotation.x = -0.25;

  // A skeg under the stern, in the tail's red.
  const skegMat = scorchable(matte(0xc4342b), 0xc4342b);
  const skegAt = at(1.5);
  const skeg = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.62), skegMat));
  skeg.position.set(0, skegAt[3] - 0.1, 1.55);
  skeg.rotation.x = 0.22;
}

export function buildShip() {
  shipGroup = new THREE.Group();
  ship = new THREE.Group();

  // Shared skin materials. One brass, one canvas, one steel, all of which take
  // soot as the hull goes down.
  const canvasMat = scorchable(matte(0x8c6a3a), 0x8c6a3a);
  const brassMat = scorchable(matte(0xc9a227), 0xc9a227);
  const steelMat = scorchable(matte(0x39434a), 0x39434a);

  // Gas envelope. Cut fine: at sixteen by twelve every panel of it was a
  // visible flat, and the bag read as a faceted gem rather than as cloth
  // drawn tight over gas.
  const env = new THREE.Mesh(
    new THREE.SphereGeometry(1.5, SHIP.envelopeSegments[0], SHIP.envelopeSegments[1]), canvasMat);
  env.scale.set(1, 0.78, 2.5);
  env.position.y = SHIP.envelopeY;
  ship.add(env);
  // Deliberately NOT exterior only. The gas bag is what the cab is slung
  // under, so from the cockpit it is the ceiling of the world: look up past
  // the deckhead and there it is.

  // Brass banding.
  const bandGeo = new THREE.TorusGeometry(1.42, 0.07, 8, SHIP.envelopeSegments[0]);
  for (let b = -1; b <= 1; b++) {
    const band = new THREE.Mesh(bandGeo, brassMat);
    band.rotation.y = Math.PI / 2;
    band.position.set(0, SHIP.envelopeY, b * 1.5);
    band.scale.set(0.8, 0.8, 1);
    ship.add(band);
    exteriorOnly.push(band);
  }

  /*
   * The gondola, astern of the cabin. It used to run the whole length of the
   * ship, because from outside it WAS the cabin: the glazed pod was switched
   * off whenever the camera left it and this box stood in. The pod is always
   * there now, so the box starts where the pod ends and is the engine room
   * behind it, with the wings and pods on its shoulders. Hidden in first
   * person, where it would be a wall behind the pilot's head.
   */
  const gon = new THREE.Mesh(hullGeometry(), steelMat);
  ship.add(gon);
  exteriorOnly.push(gon);
  dressHull(brassMat, steelMat);

  // Harvest gun on the nose. Hidden in first person, where it sits directly
  // down the pilot's eyeline and reads as a disc blocking the middle of the
  // screen rather than as a gun.
  // Slung UNDER the cabin's chin. It was at the pilot's own height, which put
  // it straight through the middle of the pod once the pod was drawn from
  // outside. Under the chin is also where the mining beam leaves from.
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 1.5, 10), brassMat);
  gun.rotation.x = Math.PI / 2;
  gun.position.set(0, -1.14, -1.75);
  ship.add(gun);
  exteriorOnly.push(gun);

  // Suspension cables. Four of them, from the gondola shoulders up into the
  // envelope, so the ship reads as a bag with a boat hung under it rather
  // than a lump with a box stuck on.
  const cableGeo = new THREE.CylinderGeometry(0.035, 0.035, SHIP.envelopeY, 6);
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sz = -1; sz <= 1; sz += 2) {
      const cable = new THREE.Mesh(cableGeo, brassMat);
      // From the gondola's four corners, which are all astern of the cabin.
      cable.position.set(sx * 0.52, SHIP.envelopeY * 0.5 - 0.2, 0.58 + sz * 0.85);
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

  /*
   * STUB WINGS, ENGINE PODS, AND A THRUSTER BEHIND EACH.
   *
   * The pods used to hang in the air either side of the gondola with nothing
   * holding them on, and nothing about the ship said she was under power
   * from the one place she is always watched from, which is astern. The
   * propellers are at the front of the pods and turned at the same rate
   * moored as at full ahead.
   *
   * So each pod now sits on a short wing off the gondola, and on the back of
   * each wing is a burner: a brass nozzle with a flame that is a flicker at
   * a stand and a long hot tail at full ahead. From the chase seat the
   * throttle can be read off the back of the ship. See `setThrust`.
   */
  const TH = SHIP.thruster;
  const wingGeo = new THREE.BoxGeometry(TH.wingSpan, 0.09, TH.wingChord);
  const tipGeo = new THREE.BoxGeometry(0.1, 0.34, TH.wingChord * 0.9);
  const nozzleGeo = new THREE.CylinderGeometry(TH.nozzleRadius * 0.72, TH.nozzleRadius, TH.nozzleLength, 12, 1, true);
  const throatGeo = new THREE.CircleGeometry(TH.nozzleRadius * 0.7, 12);
  // Unit cones, stood on end with the point upward, so a scale is a length.
  const flameGeo = new THREE.ConeGeometry(1, 1, 12, 1, true);
  flameGeo.translate(0, 0.5, 0);
  const light = colour => new THREE.MeshBasicMaterial({
    color: colour, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false
  });
  const throatMat = new THREE.MeshBasicMaterial({ color: TH.coreColour, fog: false });
  const nozzleMat = scorchable(matte(0xc9a227), 0xc9a227);
  nozzleMat.side = THREE.DoubleSide;

  // Engine pods with spinning props.
  const podGeo = new THREE.CylinderGeometry(0.26, 0.3, 1.1, 10);
  const podMat = scorchable(matte(0x22282c), 0x22282c);
  const bladeMat = matte(0xb0b6ba);
  for (let s = -1; s <= 1; s += 2) {
    // The wing, from the gondola's shoulder out past the pod, and a fin on
    // its tip in the tail's own red so the two read as one set of surfaces.
    const wing = new THREE.Mesh(wingGeo, steelMat);
    wing.position.set(s * (0.6 + TH.wingSpan / 2), -0.2, TH.wingZ);
    ship.add(wing);
    exteriorOnly.push(wing);

    const tip = new THREE.Mesh(tipGeo, finMat);
    tip.position.set(s * (0.6 + TH.wingSpan), -0.2, TH.wingZ);
    ship.add(tip);
    exteriorOnly.push(tip);

    // The burner, on the wing's trailing edge and in line with the pod.
    const aft = TH.wingZ + TH.wingChord / 2;
    const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(s * 1.3, -0.2, aft + TH.nozzleLength / 2 - 0.08);
    ship.add(nozzle);
    exteriorOnly.push(nozzle);

    const throat = new THREE.Mesh(throatGeo, throatMat);
    throat.position.set(s * 1.3, -0.2, aft + TH.nozzleLength * 0.55);
    ship.add(throat);
    exteriorOnly.push(throat);

    // Two flames, one inside the other: a pale core and a wider, redder
    // sheath. Turned so the point trails aft.
    for (const [colour, wide] of [[TH.sheathColour, 1], [TH.coreColour, 0.5]]) {
      const flame = new THREE.Mesh(flameGeo, light(colour));
      flame.rotation.x = Math.PI / 2;
      flame.position.set(s * 1.3, -0.2, aft + TH.nozzleLength - 0.1);
      flame.userData.wide = wide * TH.nozzleRadius * 0.8;
      flame.userData.phase = s * 1.7 + wide * 2.3;
      flame.renderOrder = 4;
      ship.add(flame);
      flames.push(flame);
      exteriorOnly.push(flame);
    }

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
