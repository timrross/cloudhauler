/**
 * Everything that streams past the player: ore chunks, hostiles, projectiles
 * and particle bursts.
 *
 * All of them live in the `world` group and are tracked in the arrays exported
 * here. `clearWorld()` empties every list, which is how a leg is torn down.
 *
 * Geometry and materials are shared wherever the look allows. Draw calls and
 * allocations are the budget on a mid range phone, and a leg spawns hundreds
 * of these, so nothing here builds geometry per spawn.
 */

import * as THREE from 'three';
import { ORE, ORE_KEYS, ROCKS, FOES, FX } from '../data.js';
import { world, matte } from './setup.js';

/** @type {THREE.Mesh[]} */ export const rocks = [];
/** @type {THREE.Group[]} */ export const foes = [];
/** @type {THREE.Mesh[]} */ export const bolts = [];
/** @type {THREE.Mesh[]} */ export const slugs = [];
/** @type {THREE.Points[]} */ export const puffs = [];

/* ============================================================
   SHARED ASSETS

   Built once at module load. Nothing below allocates geometry or materials
   during a leg.
   ============================================================ */

/* ---------- ore chunks ---------- */

/**
 * Build a spiked chunk.
 *
 * The old chunk was a smooth twenty sided pebble, which is exactly what a
 * child reads as "safe to bump into". These are caltrops: twelve sharp points
 * on a pulled in body, so the silhouette says do not touch before anyone has
 * to be told.
 *
 * @param {number} spike how far the points are pushed out
 * @param {number} body  how far the faces between them are pulled in
 * @returns {THREE.BufferGeometry}
 */
function jaggedGeo(spike, body) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;

  // The twelve points of the parent icosahedron. Subdivision leaves vertices
  // sitting exactly on these directions, so they can be picked out by dot
  // product and pushed outward while the midpoints between them pull in.
  const t = (1 + Math.sqrt(5)) / 2;
  const spikes = [];
  const seed = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]
  ];
  for (let i = 0; i < seed.length; i++) {
    spikes.push(new THREE.Vector3(seed[i][0], seed[i][1], seed[i][2]).normalize());
  }

  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let len = body;
    for (let s = 0; s < spikes.length; s++) {
      if (v.dot(spikes[s]) > 0.999) { len = spike; break; }
    }
    pos.setXYZ(i, v.x * len, v.y * len, v.z * len);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

// Three silhouettes so a field of chunks does not read as one repeated prop.
const rockGeos = [
  jaggedGeo(1.55, 0.78),
  jaggedGeo(1.30, 0.86),
  jaggedGeo(1.75, 0.70)
];

/** Normal chunk, one per ore type. */
const rockMats = {};
/** Same chunk lit up because it is on a collision line with the ship. */
const rockDangerMats = {};

ORE_KEYS.forEach(k => {
  rockMats[k] = new THREE.MeshStandardMaterial({
    color: ORE[k].col, roughness: 0.55, metalness: 0.5, flatShading: true,
    emissive: ORE[k].col, emissiveIntensity: 0.28
  });
  // Keeps the ore's own colour so it is still identifiable, but glows hot.
  // The emissive intensity is pulsed once per frame for the whole set.
  rockDangerMats[k] = new THREE.MeshStandardMaterial({
    color: ORE[k].col, roughness: 0.4, metalness: 0.5, flatShading: true,
    emissive: 0xff4d2e, emissiveIntensity: 1.0
  });
});

/**
 * Pulse the hazard glow. One material write per ore type per frame, shared
 * across every lit chunk in the sky.
 * @param {number} t elapsed seconds
 */
export function pulseRockDanger(t) {
  const g = 0.55 + 0.75 * (0.5 + 0.5 * Math.sin(t * ROCKS.warnPulseRate));
  for (let i = 0; i < ORE_KEYS.length; i++) {
    rockDangerMats[ORE_KEYS[i]].emissiveIntensity = g;
  }
}

/* ---------- projectiles ---------- */

const slugGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.6, 6);
const slugMat = new THREE.MeshBasicMaterial({ color: 0xbdf5d8 });

const boltGeo = new THREE.SphereGeometry(0.36, 8, 6);
const boltMat = new THREE.MeshBasicMaterial({ color: 0xff5a3c });

/* ---------- hostiles ---------- */

const stingerGeo = {
  hull: new THREE.ConeGeometry(0.9, 2.4, 8),
  wing: new THREE.BoxGeometry(3.2, 0.16, 0.7),
  eye: new THREE.SphereGeometry(0.34, 10, 8)
};

const grabberGeo = {
  body: new THREE.SphereGeometry(1.0, 10, 8),
  ring: new THREE.TorusGeometry(1.5, 0.16, 8, 16),
  claw: new THREE.ConeGeometry(0.18, 1.2, 6)
};

const haulerGeo = {
  hull: new THREE.BoxGeometry(9.0, 2.6, 5.4),
  envelope: new THREE.SphereGeometry(3.1, 14, 10),
  fin: new THREE.BoxGeometry(0.4, 3.0, 2.0),
  pod: new THREE.SphereGeometry(1.15, 12, 10),
  cage: new THREE.TorusGeometry(1.35, 0.13, 6, 16)
};

const foeMats = {
  stingerHull: matte(FOES.stinger.colour, FOES.stinger.colour),
  stingerWing: matte(0x123a38),
  stingerEye: matte(0xc4342b, 0xc4342b),
  grabberBody: matte(FOES.grabber.colour, FOES.grabber.colour),
  grabberRing: matte(0x2b1440),
  claw: matte(0xe8c27a),
  /** claws swap to this while the grabber is latched, so it screams shoot me */
  clawLatched: new THREE.MeshStandardMaterial({
    color: FOES.grabber.latchColour,
    emissive: FOES.grabber.latchColour,
    emissiveIntensity: 1.6,
    roughness: 0.35
  }),
  haulerHull: matte(FOES.hauler.colour),
  haulerEnvelope: matte(0x3c2b46),
  haulerFin: matte(0x241830),
  /** the only part of a hauler that can be hurt */
  haulerWeak: new THREE.MeshStandardMaterial({
    color: FOES.hauler.weakColour,
    emissive: FOES.hauler.weakColour,
    emissiveIntensity: 1.5,
    roughness: 0.3
  }),
  haulerCage: matte(0xc9a227)
};

/**
 * Pulse the hauler's drive pod so the one place worth shooting is the one
 * thing on it that moves.
 * @param {number} t elapsed seconds
 * @param {number} frac weak point health left, 0 to 1
 */
export function pulseHaulerWeak(t, frac) {
  // The closer it is to going, the harder it flickers.
  const rate = 4 + (1 - frac) * 10;
  foeMats.haulerWeak.emissiveIntensity = 1.0 + 1.4 * (0.5 + 0.5 * Math.sin(t * rate));
}

/* ============================================================
   ORE CHUNKS
   ============================================================ */

/**
 * Spawn an ore chunk.
 *
 * With no position it seeds one at the far end of the stream, which is the
 * normal case. A position is passed when a wreck sheds its cargo.
 *
 * @param {number} [x] @param {number} [y] @param {number} [z]
 * @returns {THREE.Mesh}
 */
export function spawnRock(x, y, z) {
  const key = ORE_KEYS[(Math.random() * ORE_KEYS.length) | 0];
  const r = ROCKS.radiusMin + Math.random() * (ROCKS.radiusMax - ROCKS.radiusMin);

  const m = new THREE.Mesh(rockGeos[(Math.random() * rockGeos.length) | 0], rockMats[key]);
  m.scale.setScalar(r);

  if (x === undefined) {
    m.position.set(
      (Math.random() - 0.5) * ROCKS.spreadX,
      (Math.random() - 0.5) * ROCKS.spreadY,
      ROCKS.spawnZ - Math.random() * ROCKS.spawnZJitter
    );
  } else {
    m.position.set(x, y, z);
  }

  m.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
  m.userData = {
    kind: 'rock',
    ore: key,
    hp: 1,
    r: r + 0.5,
    yield: ROCKS.yieldMin + ((Math.random() * (ROCKS.yieldMax - ROCKS.yieldMin + 1)) | 0),
    spin: new THREE.Vector3(Math.random() * 0.9, Math.random() * 0.9, Math.random() * 0.9),
    /** is this chunk currently lit as a hazard, so the material only swaps on change */
    danger: false
  };
  world.add(m);
  rocks.push(m);
  return m;
}

/**
 * Light a chunk up, or put it out. Swaps a shared material, so it costs
 * nothing but a pointer write.
 * @param {THREE.Mesh} rock
 * @param {boolean} on
 */
export function setRockDanger(rock, on) {
  const u = rock.userData;
  if (u.danger === on) return;
  u.danger = on;
  rock.material = on ? rockDangerMats[u.ore] : rockMats[u.ore];
}

/* ============================================================
   HOSTILES
   ============================================================ */

/**
 * Spawn a hostile.
 * @param {'stinger'|'grabber'|'hauler'} type
 * @returns {THREE.Group}
 */
export function spawnFoe(type) {
  const g = new THREE.Group();
  const cfg = FOES[type];

  if (type === 'grabber') buildGrabber(g);
  else if (type === 'hauler') buildHauler(g);
  else buildStinger(g);

  if (type === 'hauler') {
    // A hauler arrives dead ahead. It is the thing the whole run has been
    // building to, so it is not allowed to turn up off in a corner.
    g.position.set(
      (Math.random() - 0.5) * 6,
      (Math.random() - 0.5) * 4,
      FOES.spawnZ - FOES.spawnZJitter
    );
  } else {
    g.position.set(
      (Math.random() - 0.5) * FOES.spreadX,
      (Math.random() - 0.5) * FOES.spreadY,
      FOES.spawnZ - Math.random() * FOES.spawnZJitter
    );
  }

  Object.assign(g.userData, {
    kind: type,
    hp: type === 'hauler' ? FOES.hauler.weakHits : cfg.hp,
    hpMax: type === 'hauler' ? FOES.hauler.weakHits : cfg.hp,
    r: type === 'hauler' ? FOES.hauler.hitRadius : 1.7,
    cool: FOES.stinger.firstCoolMin + Math.random() * (FOES.stinger.firstCoolMax - FOES.stinger.firstCoolMin),
    phase: Math.random() * 6.28,
    fleeing: false,
    /**
     * Grabber wind up. Seconds remaining before it takes something, or 0 when
     * it has not latched on. While this is above zero the grabber is riding
     * the hull and can be shot off, which is the counterplay.
     */
    latched: 0,
    /** angle around the nose it clings at, chosen on contact */
    latchAngle: 0,
    /** where it entered the lane, so a station keeping hauler can drift about it */
    baseX: g.position.x,
    baseY: g.position.y
  });

  world.add(g);
  foes.push(g);
  return g;
}

/** @param {THREE.Group} g */
function buildStinger(g) {
  const hull = new THREE.Mesh(stingerGeo.hull, foeMats.stingerHull);
  hull.rotation.x = -Math.PI / 2;
  g.add(hull);

  const wing = new THREE.Mesh(stingerGeo.wing, foeMats.stingerWing);
  wing.position.z = 0.3;
  g.add(wing);

  const eye = new THREE.Mesh(stingerGeo.eye, foeMats.stingerEye);
  eye.position.z = -1.0;
  g.add(eye);
  g.userData = { eye };
}

/** @param {THREE.Group} g */
function buildGrabber(g) {
  g.add(new THREE.Mesh(grabberGeo.body, foeMats.grabberBody));

  const ring = new THREE.Mesh(grabberGeo.ring, foeMats.grabberRing);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);

  const claws = [];
  for (let i = 0; i < 4; i++) {
    const claw = new THREE.Mesh(grabberGeo.claw, foeMats.claw);
    const a = i * Math.PI / 2;
    claw.position.set(Math.cos(a) * 1.0, Math.sin(a) * 1.0, -1.0);
    claw.rotation.x = -Math.PI / 2;
    g.add(claw);
    claws.push(claw);
  }
  g.userData = { claws };
}

/**
 * The hauler: a freight hulk under a bruised envelope, with one drive pod
 * hanging exposed on its flank.
 * @param {THREE.Group} g
 */
function buildHauler(g) {
  const hull = new THREE.Mesh(haulerGeo.hull, foeMats.haulerHull);
  g.add(hull);

  const env = new THREE.Mesh(haulerGeo.envelope, foeMats.haulerEnvelope);
  env.scale.set(1.7, 0.85, 1.0);
  env.position.y = 2.6;
  g.add(env);

  for (let i = 0; i < 2; i++) {
    const fin = new THREE.Mesh(haulerGeo.fin, foeMats.haulerFin);
    fin.position.set(i ? 4.2 : -4.2, 0.4, 2.2);
    g.add(fin);
  }

  // The drive pod. Big, lit, and hung out where a slug can reach it.
  const w = FOES.hauler.weakOffset;
  const pod = new THREE.Mesh(haulerGeo.pod, foeMats.haulerWeak);
  pod.position.set(w.x, w.y, w.z);
  g.add(pod);

  const cage = new THREE.Mesh(haulerGeo.cage, foeMats.haulerCage);
  cage.position.set(w.x, w.y, w.z);
  cage.rotation.y = Math.PI / 2;
  g.add(cage);

  g.userData = {
    weak: pod,
    /** world position of the pod, refreshed once per frame, never allocated */
    weakPos: new THREE.Vector3()
  };
}

/**
 * Dress a grabber for the latch: claws light up and the body spins hard, so
 * the player can see there is a thing on the hull and a second to shift it.
 * @param {THREE.Group} g
 * @param {boolean} on
 */
export function setGrabberLatched(g, on) {
  const claws = g.userData.claws;
  if (!claws) return;
  const mat = on ? foeMats.clawLatched : foeMats.claw;
  for (let i = 0; i < claws.length; i++) claws[i].material = mat;
}

/* ============================================================
   PROJECTILES
   ============================================================ */

/** Scratch, so firing does not allocate. */
const _slugAim = new THREE.Vector3();

/**
 * Player harvest slug.
 *
 * The slug carries its own direction, because in the cockpit the gun fires
 * along the pilot's line of sight rather than straight down the hull, and its
 * own previous position, because collision is swept along the segment it
 * covered this frame rather than sampled at a point.
 *
 * @param {number} x @param {number} y @param {number} z
 * @param {THREE.Vector3} [dir] unit direction, defaults to straight ahead
 */
export function spawnSlug(x, y, z, dir) {
  const m = new THREE.Mesh(slugGeo, slugMat);
  m.position.set(x, y, z);

  const d = _slugAim.copy(dir || FORWARD).normalize().clone();
  m.userData = { r: 0.7, dir: d, travelled: 0, prev: new THREE.Vector3(x, y, z) };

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
 * @param {number} [spread] units of aim scatter, for a fanned salvo
 */
export function spawnBolt(from, px, py, spread) {
  const m = new THREE.Mesh(boltGeo, boltMat);
  m.position.copy(from.position);
  const s = spread || 0;
  const dir = new THREE.Vector3(
    px + (Math.random() - 0.5) * s - from.position.x,
    py + (Math.random() - 0.5) * s - from.position.y,
    6 - from.position.z
  ).normalize();
  m.userData = { dir, prev: m.position.clone() };
  world.add(m);
  bolts.push(m);
  return m;
}

/* ============================================================
   PARTICLES
   ============================================================ */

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

/* ============================================================
   TEARDOWN
   ============================================================ */

/**
 * Remove one object from the world and dispose anything unique to it.
 *
 * Everything except a particle burst draws on shared geometry and materials,
 * so there is nothing else here to free.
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
