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

/** The blur a turning propeller leaves, one a side. @type {THREE.Mesh[]} */
const discs = [];

/**
 * How big round the gas bag is, a given share of the way from nose to tail.
 *
 * It was a ball stretched to two and a half times its length, which is the
 * same at both ends: an egg, or a lozenge. An airship is not. She is blunt
 * and full forward, fullest well ahead of her middle, and then draws out to
 * a long fine tail, because that is the shape that goes through air. So the
 * nose is a quarter of an ellipse out to `fullest`, and from there aft she
 * falls away along a curve that `tail` sharpens.
 *
 * @param {number} u 0 at the nose, 1 at the tail
 * @returns {number} radius, before she is squashed
 */
function envelopeRadius(u) {
  const V = SHIP.envelope;
  if (u <= V.fullest) {
    const s = 1 - u / V.fullest;
    return V.radius * Math.sqrt(Math.max(0, 1 - s * s));
  }
  const s = (u - V.fullest) / (1 - V.fullest);
  return V.radius * Math.pow(Math.max(0, 1 - s * s), V.tail);
}

/**
 * A length of the gas bag, skinned smooth.
 *
 * CLOTH OVER RIBS. The bag is cut into `gores`, the long panels a real one
 * is sewn from. Along each seam the skin is held down to the frame and
 * between seams it swells a little under the gas, and the seam itself is
 * shaded darker. That swell is real geometry, so the light catches each
 * panel separately and the bag reads as fabric drawn tight, where one smooth
 * surface read as a polished pebble and a faceted one as a cut stone.
 *
 * The same function makes the brass caps on her nose and tail, as short
 * lengths of the same shape stood a little proud of it and without seams.
 *
 * @param {number[]} us where to cut her, as shares of her length, in order
 * @param {number} proud how far outside the true shape to stand
 * @param {boolean} sewn whether to cut the gores into it
 * @returns {THREE.BufferGeometry}
 */
function envelopeGeometry(us, proud, sewn) {
  const V = SHIP.envelope;
  const around = SHIP.envelopeSegments[0];
  const perGore = around / V.gores;
  const pos = [], col = [], idx = [];
  for (let i = 0; i < us.length; i++) {
    const r0 = envelopeRadius(us[i]);
    for (let j = 0; j < around; j++) {
      const a = j / around * Math.PI * 2;
      const across = (j % perGore) / perGore;         // 0 on a seam, to 1 at the next
      const swell = sewn ? Math.sin(across * Math.PI) : 1;
      const r = r0 * (1 + (sewn ? V.pillow * swell : 0)) + (r0 > 0 ? proud : 0);
      pos.push(Math.cos(a) * r, Math.sin(a) * r * V.squash, (us[i] - 0.5) * V.length);
      const shade = sewn && across === 0 ? V.seam : 1;
      col.push(shade, shade, shade);
    }
  }
  for (let i = 0; i < us.length - 1; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * around + j, b = i * around + (j + 1) % around;
      const c = a + around, d = b + around;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A flat plate cut to an outline, standing fore and aft: a fin.
 *
 * The outline is given as [how far aft, how far out] pairs. It comes back
 * lying along the ship with its thickness across her, so turning it about her
 * long axis stands it up, lays it flat, or hangs it underneath.
 *
 * @param {number[][]} outline
 * @param {number} thick
 * @returns {THREE.BufferGeometry}
 */
function plateGeometry(outline, thick) {
  const shape = new THREE.Shape(outline.map(([aft, out]) => new THREE.Vector2(aft, out)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, -thick / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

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

  /*
   * PAINTED BY THE FACE. One steel grey all over, and a dark one, she was a
   * silhouette from every side but the sunlit one. A hull is three colours:
   * the deck she is walked on, the topsides, and the bottom, which on
   * anything that floats is red lead. The eight faces of the section go
   * round from the deck, so which colour a face takes is which face it is.
   */
  const P = SHIP.paint;
  const paint = [P.deck, P.side, P.side, P.belly, P.belly, P.belly, P.side, P.side]
    .map(hex => new THREE.Color(hex));
  const pos = [], col = [];
  let ink = paint[1];
  const tri = (a, b, c) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) col.push(ink.r, ink.g, ink.b);
  };
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r], B = rings[r + 1];
    for (let i = 0; i < A.length; i++) {
      const j = (i + 1) % A.length;
      ink = paint[i];
      // Wound so the outside faces out, with the bow at the lower z.
      tri(A[i], B[i], A[j]);
      tri(A[j], B[i], B[j]);
    }
  }
  ink = paint[1];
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
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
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

  // Frames. A rib standing a little proud of the plating between each pair
  // of portholes, shoulder to chine, so the side is plates on a frame and
  // not one sheet. And a landing skid each side under the bilge, on short
  // legs, because she has to be put down on something.
  const ribMat = scorchable(matte(SHIP.paint.rib), SHIP.paint.rib);
  const K = H.skid;
  for (let s = -1; s <= 1; s += 2) {
    for (const z of H.ribs) {
      const l = at(z), h = l[2] - l[3];
      const top = l[2] - h * H.shoulder, foot = l[3] + h * H.chine;
      const rib = add(new THREE.Mesh(new THREE.BoxGeometry(0.035, top - foot, 0.055), ribMat));
      rib.position.set(s * (l[1] + 0.006), (top + foot) / 2, z);
    }

    const y = at(K.from)[3] - K.drop;
    const runner = add(new THREE.Mesh(new THREE.CylinderGeometry(K.radius, K.radius, K.to - K.from, 8), brassMat));
    runner.rotation.x = Math.PI / 2;
    runner.position.set(s * K.x, y, (K.from + K.to) / 2);
    // Turned up at the toe, like a sledge.
    const toe = add(new THREE.Mesh(new THREE.CylinderGeometry(K.radius, K.radius, 0.2, 8), brassMat));
    toe.rotation.x = Math.PI / 2 + 0.7;
    toe.position.set(s * K.x, y + 0.06, K.from - 0.07);
    for (const z of K.legs) {
      const keel = at(z)[3];
      const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, keel - y + 0.08, 6), steelMat));
      leg.position.set(s * K.x, (keel + 0.08 + y) / 2, z);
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
  const V = SHIP.envelope;
  // Cloth, so not shiny, and SMOOTH: it is the one thing aboard that is not
  // made of flat plate. The seams are in its vertex colours.
  const canvasMat = scorchable(new THREE.MeshStandardMaterial({
    color: V.colour, roughness: 0.88, metalness: 0.04, vertexColors: true
  }), V.colour);
  const brassMat = scorchable(matte(0xc9a227), 0xc9a227);
  const steelMat = scorchable(matte(SHIP.paint.steel), SHIP.paint.steel);
  // The wings are painted with the topsides, so they are part of her and
  // not two dark planks.
  const wingMat = scorchable(matte(SHIP.paint.side), SHIP.paint.side);
  // Painted through its vertex colours, so the material itself is white and
  // only carries the soot.
  const hullMat = scorchable(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.72, metalness: 0.3, flatShading: true, vertexColors: true
  }), 0xffffff);
  const capMat = scorchable(new THREE.MeshStandardMaterial({
    color: 0xc9a227, roughness: 0.6, metalness: 0.45, vertexColors: true
  }), 0xc9a227);

  /*
   * THE GAS BAG. See `envelopeRadius` for her shape and `envelopeGeometry`
   * for how she is skinned.
   *
   * Cut along her length by angle and not by distance, so the slices crowd
   * together where she curves hardest, at the nose and into the tail, and
   * spread out along her flanks where there is nothing for them to describe.
   */
  const along = SHIP.envelopeSegments[1];
  const fore = Math.max(4, Math.round(along * 0.4)), aft = Math.max(4, along - fore);
  const us = [];
  for (let i = 0; i <= fore; i++) us.push(V.fullest * (1 - Math.cos(i / fore * Math.PI / 2)));
  for (let i = 1; i <= aft; i++) us.push(V.fullest + (1 - V.fullest) * Math.sin(i / aft * Math.PI / 2));
  const env = new THREE.Mesh(envelopeGeometry(us, 0, true), canvasMat);
  env.position.y = SHIP.envelopeY;
  ship.add(env);
  // Deliberately NOT exterior only. The gas bag is what the cab is slung
  // under, so from the cockpit it is the ceiling of the world: look up past
  // the deckhead and there it is.

  // A brass cap on her nose with a mooring spike in it, and one on her tail.
  const span = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n);
  // Squared, so the slices fall evenly down the round of the nose.
  const noseCap = new THREE.Mesh(
    envelopeGeometry(span(0, 1, 7).map(t => V.noseCap * t * t), 0.02, false), capMat);
  const tailCap = new THREE.Mesh(envelopeGeometry(span(V.tailCap, 1, 5), 0.02, false), capMat);
  const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.05, 0.5, 8), brassMat);
  spike.rotation.x = -Math.PI / 2;
  spike.position.set(0, SHIP.envelopeY, -V.length / 2 - 0.2);
  for (const part of [noseCap, tailCap]) part.position.y = SHIP.envelopeY;
  for (const part of [noseCap, tailCap, spike]) { ship.add(part); exteriorOnly.push(part); }

  /*
   * Girth bands. Each is a hoop ROUND her, sized to her at the place it
   * sits. They were three rings of one size stood on edge along her length,
   * which is why all that could be seen of them was an arc of brass poking
   * out of the top and bottom of the bag.
   */
  for (const u of V.bands) {
    const r = envelopeRadius(u) * (1 + V.pillow) + 0.004;
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(r, V.bandTube, 6, SHIP.envelopeSegments[0]), brassMat);
    band.scale.y = V.squash;
    band.position.set(0, SHIP.envelopeY, (u - 0.5) * V.length);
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
  const gon = new THREE.Mesh(hullGeometry(), hullMat);
  ship.add(gon);
  exteriorOnly.push(gon);
  dressHull(brassMat, steelMat);

  /*
   * THE GUN AND THE BEAM, slung under the cabin's chin.
   *
   * It was one brass cylinder a third as thick as the pod, which from astern
   * was a log she was carrying. It is a mounting now: a pylon down from the
   * pod's belly to a breech block, a slim barrel out of the top of the block
   * for the gun, and under it a shorter, fatter tube with a lit lens in its
   * mouth, which is the mining beam and exactly where the beam is drawn
   * from (BEAM.emitter). Two tools, and it can be seen which is which.
   *
   * Hidden in first person, where it sits under the deck anyway.
   */
  const G = SHIP.gun;
  const gun = new THREE.Group();
  gun.position.set(0, G.y, G.z);
  const lay = (mesh, x, y, z, alongShip) => {
    if (alongShip) mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    gun.add(mesh);
    return mesh;
  };
  lay(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.46), steelMat), 0, 0.14, 0.42);
  lay(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.6), steelMat), 0, -0.03, 0.42);
  lay(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.64), brassMat), 0, -0.03, 0.42);
  // The gun: a barrel, a sleeve where it leaves the block, a brake on the end.
  lay(new THREE.Mesh(new THREE.CylinderGeometry(G.barrel, G.barrel, G.barrelLength, 10), brassMat),
    0, G.barrelY, 0.15 - G.barrelLength / 2, true);
  lay(new THREE.Mesh(new THREE.CylinderGeometry(G.barrel * 1.7, G.barrel * 1.7, 0.3, 10), steelMat),
    0, G.barrelY, 0.0, true);
  lay(new THREE.Mesh(new THREE.CylinderGeometry(G.barrel * 1.6, G.barrel * 1.6, 0.14, 10), steelMat),
    0, G.barrelY, 0.15 - G.barrelLength + 0.07, true);
  // The beam: a tube, two brass rings round it, and the lens.
  const mouth = -(BEAM.emitter.ahead + G.z);
  const lensY = -(BEAM.emitter.below + G.y);
  const tubeLength = 0.15 - mouth;
  lay(new THREE.Mesh(new THREE.CylinderGeometry(G.emitter, G.emitter * 0.9, tubeLength, 12), steelMat),
    0, lensY, 0.15 - tubeLength / 2, true);
  for (const back of [0.05, 0.3]) {
    lay(new THREE.Mesh(new THREE.TorusGeometry(G.emitter * 1.02, 0.018, 6, 14), brassMat), 0, lensY, mouth + back);
  }
  const lens = lay(new THREE.Mesh(new THREE.CircleGeometry(G.emitter * 0.82, 14),
    new THREE.MeshBasicMaterial({ color: BEAM.colour, fog: false })), 0, lensY, mouth - 0.004);
  lens.rotation.y = Math.PI;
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

  /*
   * TAIL FINS. Four of them, in a cross on her tail: up, down and out to
   * either side. Each is a plate cut to a fin's outline, raked back along
   * its leading edge and square at the trailing one, with its root buried in
   * the bag. They were two planks pushed through the back of her.
   */
  const F = SHIP.fin;
  const finMat = scorchable(matte(F.colour), F.colour);
  const finGeo = plateGeometry([
    [0, F.rootIn], [F.sweep, F.span], [F.sweep + F.tipChord, F.span], [F.rootChord, F.rootIn]
  ], F.thick);
  // The hinge of the rudder, as a strip of brass down each fin.
  const hingeGeo = plateGeometry([
    [F.hinge, F.rootIn + 0.2], [F.hinge, F.span - 0.02],
    [F.hinge + 0.04, F.span - 0.02], [F.hinge + 0.04, F.rootIn + 0.2]
  ], F.thick + 0.02);
  for (let k = 0; k < 4; k++) {
    for (const [geo, mat] of [[finGeo, finMat], [hingeGeo, brassMat]]) {
      const fin = new THREE.Mesh(geo, mat);
      fin.position.set(0, SHIP.envelopeY, F.rootZ);
      fin.rotation.z = k * Math.PI / 2;
      ship.add(fin);
      exteriorOnly.push(fin);
    }
  }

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
   *
   * The wing is cut to a wing's outline, raked back and narrower at the tip.
   * The pod is one streamlined body from the propeller's boss back to the
   * nozzle, so the propeller, the engine and the burner are plainly one
   * machine. And the propeller is a propeller: three blades with a twist in
   * them on a pointed boss, and a faint disc where they blur at speed.
   */
  const TH = SHIP.thruster;
  const N = SHIP.nacelle;
  const PR = SHIP.prop;

  // Laid out flat as [how far out, how far aft], then turned to lie level.
  const wingShape = new THREE.Shape([
    [0, -TH.wingChord / 2], [TH.wingSpan, -TH.wingChord / 2 + TH.wingSweep],
    [TH.wingSpan, -TH.wingChord / 2 + TH.wingSweep + TH.wingTipChord], [0, TH.wingChord / 2]
  ].map(([out, aftward]) => new THREE.Vector2(out, aftward)));
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: TH.wingThick, bevelEnabled: false });
  wingGeo.rotateX(Math.PI / 2);
  const tipMid = -TH.wingChord / 2 + TH.wingSweep + TH.wingTipChord / 2;
  const tipGeo = plateGeometry([
    [-TH.wingTipChord * 0.5, -0.1], [TH.wingTipChord * 0.5, -0.1],
    [TH.wingTipChord * 0.62, 0.32], [TH.wingTipChord * 0.1, 0.32]
  ], 0.06);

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

  // The pod: a body of revolution, drawn as [how far aft, how big round].
  const podGeo = new THREE.LatheGeometry(N.profile.map(([z, r]) => new THREE.Vector2(r, z)), 14);
  const podMat = scorchable(matte(N.colour), N.colour);
  podMat.side = THREE.DoubleSide;
  const cowlGeo = new THREE.TorusGeometry(N.profile[1][1] + 0.012, 0.022, 6, 16);

  // One blade: a plate that narrows to its tip, set at an angle to the disc
  // it sweeps so it would bite the air.
  const bladeLength = PR.radius - PR.hub * 0.5;
  const bladeGeo = new THREE.BoxGeometry(PR.chord, bladeLength, PR.thick, 1, 4, 1);
  bladeGeo.translate(0, bladeLength / 2, 0);
  const bp = bladeGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const out = bp.getY(i) / bladeLength;
    // Fullest a third of the way out, like a paddle, and fine at the tip.
    const wide = out < 0.33 ? 0.7 + 0.3 * (out / 0.33) : 1 - (1 - PR.tip) * ((out - 0.33) / 0.67);
    bp.setX(i, bp.getX(i) * wide);
  }
  bladeGeo.rotateY(PR.pitch);
  bladeGeo.translate(0, PR.hub * 0.5, 0);
  bladeGeo.computeVertexNormals();
  const bladeMat = matte(PR.colour);
  const spinnerGeo = new THREE.ConeGeometry(PR.hub, PR.spinner, 12);
  const discGeo = new THREE.CircleGeometry(PR.radius, 28);
  const bossZ = N.profile[0][0];

  for (let s = -1; s <= 1; s += 2) {
    // The wing, from the gondola's shoulder out past the pod, and a fin on
    // its tip in the tail's own red so the two read as one set of surfaces.
    const wing = new THREE.Mesh(wingGeo, wingMat);
    wing.position.set(s * 0.6, N.y + TH.wingThick / 2, TH.wingZ);
    wing.scale.x = s;
    ship.add(wing);
    exteriorOnly.push(wing);

    const tip = new THREE.Mesh(tipGeo, finMat);
    tip.position.set(s * (0.6 + TH.wingSpan), N.y, TH.wingZ + tipMid);
    ship.add(tip);
    exteriorOnly.push(tip);

    // The burner, on the wing's trailing edge and in line with the pod.
    const aft = TH.wingZ + TH.wingChord / 2;
    const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(s * N.x, N.y, aft + TH.nozzleLength / 2 - 0.08);
    ship.add(nozzle);
    exteriorOnly.push(nozzle);

    const throat = new THREE.Mesh(throatGeo, throatMat);
    throat.position.set(s * N.x, N.y, aft + TH.nozzleLength * 0.55);
    ship.add(throat);
    exteriorOnly.push(throat);

    // Two flames, one inside the other: a pale core and a wider, redder
    // sheath. Turned so the point trails aft.
    for (const [colour, wide] of [[TH.sheathColour, 1], [TH.coreColour, 0.5]]) {
      const flame = new THREE.Mesh(flameGeo, light(colour));
      flame.rotation.x = Math.PI / 2;
      flame.position.set(s * N.x, N.y, aft + TH.nozzleLength - 0.1);
      flame.userData.wide = wide * TH.nozzleRadius * 0.8;
      flame.userData.phase = s * 1.7 + wide * 2.3;
      flame.renderOrder = 4;
      ship.add(flame);
      flames.push(flame);
      exteriorOnly.push(flame);
    }

    const pod = new THREE.Mesh(podGeo, podMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(s * N.x, N.y, 0);
    ship.add(pod);
    exteriorOnly.push(pod);

    const cowl = new THREE.Mesh(cowlGeo, brassMat);
    cowl.position.set(s * N.x, N.y, N.profile[1][0]);
    ship.add(cowl);
    exteriorOnly.push(cowl);

    // The propeller. One group, so one thing turns.
    const prop = new THREE.Group();
    prop.position.set(s * N.x, N.y, bossZ - 0.03);
    for (let k = 0; k < PR.blades; k++) {
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.rotation.z = k / PR.blades * Math.PI * 2;
      prop.add(blade);
    }
    const spinner = new THREE.Mesh(spinnerGeo, brassMat);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.z = -PR.spinner / 2 + 0.04;
    prop.add(spinner);
    ship.add(prop);
    props.push(prop);
    exteriorOnly.push(prop);

    const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({
      color: PR.colour, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
    }));
    disc.position.copy(prop.position);
    ship.add(disc);
    discs.push(disc);
    exteriorOnly.push(disc);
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
