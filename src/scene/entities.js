/**
 * Everything that streams past the player: ore chunks, hostiles, projectiles
 * and particle bursts.
 *
 * All of them live in the `world` group and are tracked in the arrays exported
 * here. `clearWorld()` empties every list, which is how a leg is torn down.
 *
 * Geometry and materials are shared wherever the look allows. Draw calls and
 * allocations are the budget on a mid range phone.
 */

import * as THREE from 'three';
import { ORE, ORE_KEYS, ROCKS, FOES, GUN, FX } from '../data.js';
import { world, matte } from './setup.js';

/** @type {THREE.Mesh[]} */ export const rocks = [];
/** @type {THREE.Group[]} */ export const foes = [];
/** @type {THREE.Mesh[]} */ export const bolts = [];
/** @type {THREE.Mesh[]} */ export const slugs = [];
/** @type {THREE.Points[]} */ export const puffs = [];

/* ---------- shared assets ---------- */

const rockGeo = new THREE.IcosahedronGeometry(1, 0);
const rockMats = {};
ORE_KEYS.forEach(k => {
  rockMats[k] = new THREE.MeshStandardMaterial({
    color: ORE[k].col, roughness: 0.55, metalness: 0.5, flatShading: true,
    emissive: ORE[k].col, emissiveIntensity: 0.28
  });
});

const slugGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.6, 6);
const slugMat = new THREE.MeshBasicMaterial({ color: 0xbdf5d8 });

const boltGeo = new THREE.SphereGeometry(0.36, 8, 6);
const boltMat = new THREE.MeshBasicMaterial({ color: 0xff5a3c });

/* ---------- ore chunks ---------- */

/**
 * Spawn an ore chunk somewhere ahead.
 * @returns {THREE.Mesh}
 */
export function spawnRock() {
  const key = ORE_KEYS[(Math.random() * ORE_KEYS.length) | 0];
  const r = ROCKS.radiusMin + Math.random() * (ROCKS.radiusMax - ROCKS.radiusMin);

  const m = new THREE.Mesh(rockGeo, rockMats[key]);
  m.scale.setScalar(r);
  m.position.set(
    (Math.random() - 0.5) * ROCKS.spreadX,
    (Math.random() - 0.5) * ROCKS.spreadY,
    ROCKS.spawnZ - Math.random() * ROCKS.spawnZJitter
  );
  m.userData = {
    kind: 'rock',
    ore: key,
    hp: 1,
    r: r + 0.5,
    yield: ROCKS.yieldMin + ((Math.random() * (ROCKS.yieldMax - ROCKS.yieldMin + 1)) | 0),
    spin: new THREE.Vector3(Math.random() * 0.9, Math.random() * 0.9, Math.random() * 0.9)
  };
  world.add(m);
  rocks.push(m);
  return m;
}

/* ---------- hostiles ---------- */

/**
 * Spawn a hostile.
 * @param {'stinger'|'grabber'} type
 * @returns {THREE.Group}
 */
export function spawnFoe(type) {
  const g = new THREE.Group();
  const cfg = FOES[type];

  if (type === 'grabber') {
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1.0, 10, 8), matte(cfg.colour, cfg.colour)));

    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.16, 8, 16), matte(0x2b1440));
    ring.rotation.x = Math.PI / 2;
    g.add(ring);

    const clawGeo = new THREE.ConeGeometry(0.18, 1.2, 6);
    const clawMat = matte(0xe8c27a);
    const claws = [];
    for (let i = 0; i < 4; i++) {
      const claw = new THREE.Mesh(clawGeo, clawMat);
      const a = i * Math.PI / 2;
      claw.position.set(Math.cos(a) * 1.0, Math.sin(a) * 1.0, -1.0);
      claw.rotation.x = -Math.PI / 2;
      g.add(claw);
      claws.push(claw);
    }
    g.userData = { claws };
  } else {
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.4, 8), matte(cfg.colour, cfg.colour));
    hull.rotation.x = -Math.PI / 2;
    g.add(hull);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 0.7), matte(0x123a38));
    wing.position.z = 0.3;
    g.add(wing);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), matte(0xc4342b, 0xc4342b));
    eye.position.z = -1.0;
    g.add(eye);
    g.userData = { eye };
  }

  g.position.set(
    (Math.random() - 0.5) * FOES.spreadX,
    (Math.random() - 0.5) * FOES.spreadY,
    FOES.spawnZ - Math.random() * FOES.spawnZJitter
  );

  Object.assign(g.userData, {
    kind: type,
    hp: cfg.hp,
    r: 1.7,
    cool: FOES.stinger.firstCoolMin + Math.random() * (FOES.stinger.firstCoolMax - FOES.stinger.firstCoolMin),
    phase: Math.random() * 6.28,
    fleeing: false,
    // Grabber wind up. `latched` is the seconds remaining before it takes
    // something, or 0 when it has not latched on.
    latched: 0
  });

  world.add(g);
  foes.push(g);
  return g;
}

/* ---------- projectiles ---------- */

/** Scratch, so firing does not allocate. */
const _slugAim = new THREE.Vector3();

/**
 * Player harvest slug.
 *
 * The slug carries its own direction, because in the cockpit the gun fires
 * along the pilot's line of sight rather than straight down the hull.
 *
 * @param {number} x @param {number} y @param {number} z
 * @param {THREE.Vector3} [dir] unit direction, defaults to straight ahead
 */
export function spawnSlug(x, y, z, dir) {
  const m = new THREE.Mesh(slugGeo, slugMat);
  m.position.set(x, y, z);

  const d = _slugAim.copy(dir || FORWARD).normalize().clone();
  m.userData = { r: 0.7, dir: d, travelled: 0 };

  // The barrel geometry runs along y, so point its +y axis down the shot.
  m.quaternion.setFromUnitVectors(UP, d);

  world.add(m);
  slugs.push(m);
  return m;
}

const FORWARD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Hostile bolt, aimed at where the ship is right now.
 * @param {THREE.Object3D} from
 * @param {number} px @param {number} py
 */
export function spawnBolt(from, px, py) {
  const m = new THREE.Mesh(boltGeo, boltMat);
  m.position.copy(from.position);
  const dir = new THREE.Vector3(
    px - from.position.x,
    py - from.position.y,
    6 - from.position.z
  ).normalize();
  m.userData = { dir, prev: m.position.clone() };
  world.add(m);
  bolts.push(m);
  return m;
}

/* ---------- particles ---------- */

/**
 * A burst of points. Cheap and cheerful.
 * @param {THREE.Vector3} pos
 * @param {number} col
 * @param {number} [n]
 */
export function puff(pos, col, n) {
  const count = n || 18;
  const arr = new Float32Array(count * 3);
  const vel = [];
  for (let i = 0; i < count; i++) {
    arr[i * 3] = pos.x; arr[i * 3 + 1] = pos.y; arr[i * 3 + 2] = pos.z;
    vel.push(new THREE.Vector3(
      (Math.random() - 0.5) * FX.puffSpeed,
      (Math.random() - 0.5) * FX.puffSpeed,
      (Math.random() - 0.5) * FX.puffSpeed
    ));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));

  const p = new THREE.Points(geo, new THREE.PointsMaterial({
    color: col, size: FX.puffSize, transparent: true, opacity: 1, depthWrite: false
  }));
  p.userData = { vel, life: FX.puffLife };
  world.add(p);
  puffs.push(p);
  return p;
}

/* ---------- teardown ---------- */

/**
 * Remove one object from the world and dispose anything unique to it.
 * @param {THREE.Object3D} o
 */
export function despawn(o) {
  world.remove(o);
  if (o.isPoints) {
    o.geometry.dispose();
    o.material.dispose();
  }
}

/** Empty every list. Used when a leg begins or ends. */
export function clearWorld() {
  const lists = [rocks, foes, bolts, slugs, puffs];
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    for (let j = 0; j < list.length; j++) despawn(list[j]);
    list.length = 0;
  }
}
