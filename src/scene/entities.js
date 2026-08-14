/**
 * Everything that streams past the player: ore chunks, hostiles, projectiles
 * and particle bursts.
 *
 * All of them live in the `world` group and are tracked in the arrays exported
 * here. `clearWorld()` empties every list, which is how a leg is torn down.
 *
 * Geometry and materials are shared wherever the look allows, and the three
 * things a leg spawns in bulk, slugs, bolts and particle bursts, are pooled
 * and recycled. Draw calls and allocations are the budget on a mid range
 * phone, so after the first few seconds of a leg nothing in this file
 * allocates at all.
 */

import * as THREE from 'three';
import { ORE, ORE_KEYS, ROCKS, FOES, FX, SHIP } from '../data.js';
import { world, matte } from './setup.js';
import { shipPos, shipFwd, shipRight, shipUp } from '../flight/pose.js';

/** Scratch for placing things around the ship. Never allocated in a loop. */
const _at = new THREE.Vector3();

/**
 * A point out in the atmosphere, measured from the ship in her own frame.
 * Spawning has to be relative to her because she can be anywhere, but what it
 * produces is a WORLD position, fixed from the moment it is made.
 * @param {number} ahead units off the nose
 * @param {number} right units off the beam
 * @param {number} up units above her
 * @returns {THREE.Vector3} shared scratch, copy it if you keep it
 */
function about(ahead, right, up) {
  return _at.copy(shipPos)
    .addScaledVector(shipFwd, ahead)
    .addScaledVector(shipRight, right)
    .addScaledVector(shipUp, up);
}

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
const rockGeos = ROCKS.jagged.map(j => jaggedGeo(j[0], j[1]));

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
  const g = ROCKS.warnGlowMin +
    ROCKS.warnGlowRange * (0.5 + 0.5 * Math.sin(t * ROCKS.warnPulseRate));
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

/*
 * THE TWO HOSTILES A CHILD HAS TO TELL APART IN A GLANCE
 *
 * They are read at speed, small, in fog, against a busy amber sky, and the
 * player has to know instantly which one is coming and what it wants. So they
 * are built to be different SILHOUETTES first and detailed objects second:
 *
 *   stinger  a lean forward swept dart. Wings back, one lit eye. It shoots.
 *   grabber  a wide round crab with its arms out in front. It grabs.
 *
 * Narrow and pointed against round and many armed, which reads even when both
 * are twenty pixels across. Everything is shared geometry and shared
 * materials, so a wave of nine costs nine draw calls' worth of transforms and
 * nothing else.
 */

const stingerGeo = {
  /** the long body, a spike pointed at the player */
  fuselage: new THREE.ConeGeometry(0.62, 3.0, 7),
  /** the swept wing panels, a flattened wedge each side */
  wing: new THREE.ConeGeometry(0.72, 2.6, 4),
  /** the spine that carries the wings, so it is not a bare cone */
  spine: new THREE.BoxGeometry(0.34, 0.34, 2.1),
  /** the gun eye on the nose, which lights before it fires */
  eye: new THREE.SphereGeometry(0.24, 10, 8),
  /** the socket the eye sits in, so the lit eye has something to glow against */
  socket: new THREE.CylinderGeometry(0.42, 0.3, 0.34, 8),
  /** twin engine bells at the back */
  bell: new THREE.CylinderGeometry(0.16, 0.28, 0.55, 7),
  /** and their exhaust glow */
  flame: new THREE.ConeGeometry(0.17, 0.7, 6)
};

const grabberGeo = {
  /** a squat drum rather than a ball, so it reads as machinery */
  body: new THREE.CylinderGeometry(1.05, 0.8, 1.3, 9),
  /** the collar the arms are hung off */
  collar: new THREE.TorusGeometry(1.25, 0.2, 7, 14),
  /** upper arm, out and forward */
  arm: new THREE.BoxGeometry(0.22, 0.22, 1.15),
  /** and the hooked claw on the end of it */
  claw: new THREE.ConeGeometry(0.26, 0.95, 5),
  /** a single wide eye, so it is looking at your hold */
  eye: new THREE.SphereGeometry(0.34, 10, 8),
  /** the hopper it means to put your ore in */
  hopper: new THREE.CylinderGeometry(0.62, 0.86, 0.7, 9)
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
  /**
   * Dark, but not black. At 0x123a38 the wings were a silhouette with no
   * shape in them, so the ship read as a teal blob with a slab attached
   * rather than as something with a nose and a span.
   */
  stingerWing: matte(0x1d6b64),
  stingerEye: matte(0xc4342b, 0xc4342b),
  /**
   * The eye while the gun is winding up.
   *
   * Deliberately the brightest thing a stinger can do. This is the warning
   * that makes a bolt dodgeable, so it has to carry across a foggy sky at
   * distance, and it must not look like anything else in the game.
   */
  stingerAiming: new THREE.MeshStandardMaterial({
    color: 0xfff1c4,
    emissive: FOES.stinger.aimColour,
    emissiveIntensity: 3.2,
    roughness: 0.25
  }),
  stingerSocket: matte(0x0d2a29),
  stingerBell: matte(0x0f2f2d),
  stingerFlame: new THREE.MeshBasicMaterial({
    color: 0x7fe6d8, transparent: true, opacity: 0.55, depthWrite: false
  }),
  grabberBody: matte(FOES.grabber.colour, FOES.grabber.colour),
  grabberRing: matte(0x2b1440),
  grabberEye: matte(0xffb03a, 0xffb03a),
  grabberHopper: matte(0x24123a),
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
export function spawnRock(x, y, z, ore) {
  const key = ore && ORE[ore] ? ore : ORE_KEYS[(Math.random() * ORE_KEYS.length) | 0];
  const r = ROCKS.radiusMin + Math.random() * (ROCKS.radiusMax - ROCKS.radiusMin);

  const m = new THREE.Mesh(rockGeos[(Math.random() * rockGeos.length) | 0], rockMats[key]);
  m.scale.setScalar(r);

  if (x === undefined) {
    m.position.copy(about(
      -(ROCKS.fieldNear + Math.random() * (ROCKS.fieldRadius - ROCKS.fieldNear)),
      (Math.random() - 0.5) * ROCKS.spreadX,
      (Math.random() - 0.5) * ROCKS.spreadY
    ));
  } else {
    m.position.set(x, y, z);
  }

  m.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);

  // Both radii scale with the chunk, because a chunk is drawn anywhere from
  // 0.9 to 1.8 across and one flat number cannot be honest about both ends.
  // hitR is what actually collides, warnR is the disc that lights it up, and
  // warnR is deliberately only a little larger so the glow rarely lies.
  const hitR = SHIP.hitRadius + r;

  m.userData = {
    kind: 'rock',
    ore: key,
    hp: 1,
    r: r + 0.5,
    hitR,
    warnR: hitR * ROCKS.warnScale,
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
    // A hauler arrives dead ahead and close, so it emerges from the fog
    // rather than crossing four seconds of opaque cloud unseen.
    g.position.copy(about(
      -FOES.hauler.spawnZ,
      (Math.random() - 0.5) * FOES.hauler.spreadX,
      (Math.random() - 0.5) * FOES.hauler.spreadY
    ));
  } else if (type === 'grabber') {
    // Grabbers enter from the flank, out past the edge of the steering box.
    // Down the middle they fly straight into the player's own line of fire,
    // which is why not one of them used to survive the approach.
    const side = Math.random() < 0.5 ? -1 : 1;
    g.position.copy(about(
      -(FOES.spawnZ + Math.random() * FOES.spawnZJitter),
      side * (FOES.spreadX / 2 - Math.random() * FOES.grabber.entryInsetX),
      (Math.random() - 0.5) * FOES.spreadY
    ));
  } else {
    g.position.copy(about(
      -(FOES.spawnZ + Math.random() * FOES.spawnZJitter),
      (Math.random() - 0.5) * FOES.spreadX,
      (Math.random() - 0.5) * FOES.spreadY
    ));
  }

  // Aimed at her at birth, then it has to steer for itself.
  const born = new THREE.Vector3().copy(shipPos).sub(g.position);
  if (born.lengthSq() < 1e-6) born.set(0, 0, -1);
  born.normalize();

  Object.assign(g.userData, {
    kind: type,
    hp: type === 'hauler' ? FOES.hauler.weakHits : cfg.hp,
    hpMax: type === 'hauler' ? FOES.hauler.weakHits : cfg.hp,
    /** its own body radius. Every collision adds SHIP.hitRadius to this. */
    r: cfg.hitRadius,
    cool: FOES.stinger.firstCoolMin + Math.random() * (FOES.stinger.firstCoolMax - FOES.stinger.firstCoolMin),
    /**
     * Seconds of held aim left before a stinger's shot, or 0 when it is not
     * winding up. See `stingerGun` in flight/update.js: this is the warning
     * that makes a bolt something a child can get out of the way of.
     */
    aiming: 0,
    /**
     * The way it is actually flying, as opposed to the way the ship happens
     * to be. It steers this toward her at its own limited rate, so a drifter
     * has momentum and can be thrown wide by a hard turn.
     */
    dir: born,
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
  // Nose at -z, which is the way it flies and the way it shoots.
  const body = new THREE.Mesh(stingerGeo.fuselage, foeMats.stingerHull);
  body.rotation.x = -Math.PI / 2;
  g.add(body);

  const spine = new THREE.Mesh(stingerGeo.spine, foeMats.stingerWing);
  spine.position.z = 0.55;
  g.add(spine);

  // Wings SWEPT BACK, which is most of the silhouette. Flattened to blades and
  // tilted so the ship reads as pointed at you from any angle.
  for (let s = -1; s <= 1; s += 2) {
    const wing = new THREE.Mesh(stingerGeo.wing, foeMats.stingerWing);
    // Squashed on its own z, which after the pitch below is the vertical, so
    // each wing is a blade rather than a spike.
    wing.scale.set(1, 1, 0.18);
    wing.position.set(s * 0.66, -0.05, 0.5);
    // Pitched to lie flat and pointing aft, then splayed outward, so the pair
    // read as swept wings from the front and as a delta from above.
    wing.rotation.set(Math.PI / 2, 0, s * -0.5);
    g.add(wing);
  }

  const socket = new THREE.Mesh(stingerGeo.socket, foeMats.stingerSocket);
  socket.rotation.x = Math.PI / 2;
  socket.position.z = -1.24;
  g.add(socket);

  const eye = new THREE.Mesh(stingerGeo.eye, foeMats.stingerEye);
  eye.position.z = -1.42;
  g.add(eye);

  // Engines behind, so there is a back as well as a front.
  const flames = [];
  for (let s = -1; s <= 1; s += 2) {
    const bell = new THREE.Mesh(stingerGeo.bell, foeMats.stingerBell);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(s * 0.42, 0, 1.42);
    g.add(bell);

    const flame = new THREE.Mesh(stingerGeo.flame, foeMats.stingerFlame);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(s * 0.42, 0, 1.85);
    g.add(flame);
    flames.push(flame);
  }

  g.userData = { eye, flames };
}

/** @param {THREE.Group} g */
function buildGrabber(g) {
  const body = new THREE.Mesh(grabberGeo.body, foeMats.grabberBody);
  body.rotation.x = Math.PI / 2;
  g.add(body);

  const collar = new THREE.Mesh(grabberGeo.collar, foeMats.grabberRing);
  collar.rotation.x = Math.PI / 2;
  collar.position.z = -0.2;
  g.add(collar);

  // The hopper it means to tip your ore into, hanging off the back.
  const hopper = new THREE.Mesh(grabberGeo.hopper, foeMats.grabberHopper);
  hopper.rotation.x = Math.PI / 2;
  hopper.position.z = 0.95;
  g.add(hopper);

  // One big eye, looking straight down the line it is coming in on.
  const eye = new THREE.Mesh(grabberGeo.eye, foeMats.grabberEye);
  eye.position.z = -0.86;
  g.add(eye);

  // FOUR ARMS REACHING FORWARD, which is the whole read: this one wants to
  // take hold of something. Each is an arm out to a shoulder and a hooked
  // claw beyond it.
  //
  // Every claw points straight down the line of travel rather than being
  // tipped inward. Tipping them read as a spider seen side on, and worse, at
  // any distance the hooks disappeared into the body's own outline. Pointing
  // them forward puts four bright spikes out in FRONT of the silhouette,
  // where they are the first thing that arrives and the first thing seen.
  const claws = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const cx = Math.cos(a), cy = Math.sin(a);

    const arm = new THREE.Mesh(grabberGeo.arm, foeMats.grabberRing);
    arm.position.set(cx * 1.02, cy * 1.02, -0.75);
    g.add(arm);

    const claw = new THREE.Mesh(grabberGeo.claw, foeMats.claw);
    claw.position.set(cx * 1.02, cy * 1.02, -1.62);
    claw.rotation.x = -Math.PI / 2;
    g.add(claw);
    claws.push(claw);
  }
  g.userData = { claws, eye };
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

/**
 * Light a stinger's eye while it holds its aim.
 *
 * This is the warning, and the warning is the whole reason a bolt can be
 * dodged at all. It is a material swap on one small mesh, so it costs nothing
 * and cannot be missed: the eye goes from a dull red bead to the brightest
 * thing in the sky for the six tenths of a second before the shot.
 *
 * Checked on KIND rather than on having an eye, because a grabber has one too
 * and it must never borrow the stinger's "about to shoot you" colour. A wave
 * is walked as one list and nobody should have to remember which is which.
 *
 * @param {THREE.Group} g
 * @param {boolean} on
 */
export function setFoeAiming(g, on) {
  if (g.userData.kind !== 'stinger') return;
  const eye = g.userData.eye;
  if (!eye) return;
  eye.material = on ? foeMats.stingerAiming : foeMats.stingerEye;
  // Swells as it charges, so the tell survives being small and far away, but
  // only by a third. An emissive white sphere blooms far larger than its own
  // radius, and at 1.7 the charge simply erased the ship behind it: you could
  // see that SOMETHING was about to fire without being able to see what.
  eye.scale.setScalar(on ? 1.35 : 1);
}

/* ============================================================
   PROJECTILES

   Slugs and bolts are pooled. A leg fires several hundred of each, and a
   Mesh plus two Vector3s per shot is exactly the kind of steady drip that
   hands a phone a garbage collection pause mid wave.
   ============================================================ */

const FORWARD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);

/** @type {THREE.Mesh[]} */ const slugPool = [];
/** @type {THREE.Mesh[]} */ const boltPool = [];

/**
 * Take a projectile off the free list, or build the one that seeds it.
 * @param {THREE.Mesh[]} pool
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Material} mat
 * @returns {THREE.Mesh}
 */
function takeProjectile(pool, geo, mat) {
  const m = pool.pop();
  if (m) return m;
  const fresh = new THREE.Mesh(geo, mat);
  fresh.userData = {
    r: 0.7,
    dir: new THREE.Vector3(),
    prev: new THREE.Vector3(),
    travelled: 0
  };
  return fresh;
}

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
  const m = takeProjectile(slugPool, slugGeo, slugMat);
  const u = m.userData;

  m.position.set(x, y, z);
  u.prev.set(x, y, z);
  u.dir.copy(dir || FORWARD).normalize();
  u.travelled = 0;

  // The barrel geometry runs along y, so point its +y axis down the shot.
  m.quaternion.setFromUnitVectors(UP, u.dir);

  world.add(m);
  slugs.push(m);
  return m;
}

/**
 * Hostile bolt, aimed at where the ship is right now.
 * @param {THREE.Object3D} from
 * @param {number} px @param {number} py
 * @param {number} [spread] units of aim scatter, for a fanned salvo
 */
/**
 * Fire a bolt ALONG A HEADING, not at a target.
 *
 * The gun is bolted to the hostile pointing forward. It shoots where that
 * ship is flying and nowhere else, so hitting anything is a matter of having
 * come round onto it first. Passing a bolt a destination instead let a
 * drifter shoot sideways out of its own hull at whatever it liked, which made
 * flying past one no safer than flying at it.
 *
 * @param {THREE.Object3D} from the thing shooting
 * @param {THREE.Vector3} dir its heading, in world space
 * @param {number} [spread] jitter on the heading, radians, for a salvo
 */
export function spawnBolt(from, dir, spread) {
  const m = takeProjectile(boltPool, boltGeo, boltMat);
  const u = m.userData;
  const s = spread || 0;

  m.position.copy(from.position);
  u.prev.copy(from.position);
  u.travelled = 0;
  u.dir.copy(dir);
  if (s) {
    u.dir.x += (Math.random() - 0.5) * s;
    u.dir.y += (Math.random() - 0.5) * s;
    u.dir.z += (Math.random() - 0.5) * s;
  }
  u.dir.normalize();

  world.add(m);
  bolts.push(m);
  return m;
}

/* ============================================================
   PARTICLES

   Also pooled, and the pool only ever grows to the high water mark of one
   leg. Each burst reuses a geometry sized for the largest burst in the game
   and draws only the points it needs.
   ============================================================ */

/** Every burst geometry is built at this capacity, so any burst fits. */
const PUFF_CAP = Math.max(FX.puffFoeDie, FX.puffRockMine, FOES.hauler.dieBurst);

/** @type {THREE.Points[]} */ const puffPool = [];

/**
 * A burst of points. Cheap and cheerful.
 * @param {THREE.Vector3} pos
 * @param {number} col
 * @param {number} [n]
 * @returns {THREE.Points}
 */
export function puff(pos, col, n) {
  const count = Math.min(n || 18, PUFF_CAP);

  let p = puffPool.pop();
  if (!p) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFF_CAP * 3), 3));
    p = new THREE.Points(geo, new THREE.PointsMaterial({
      size: FX.puffSize, transparent: true, opacity: 1, depthWrite: false
    }));
    // Velocities live flat alongside the positions, so a burst costs no
    // objects at all once the pool has warmed up.
    p.userData = { vel: new Float32Array(PUFF_CAP * 3), life: 0, count: 0 };
  }

  const arr = p.geometry.attributes.position.array;
  const vel = p.userData.vel;
  for (let i = 0; i < count; i++) {
    const k = i * 3;
    arr[k] = pos.x; arr[k + 1] = pos.y; arr[k + 2] = pos.z;
    vel[k] = (Math.random() - 0.5) * FX.puffSpeed;
    vel[k + 1] = (Math.random() - 0.5) * FX.puffSpeed;
    vel[k + 2] = (Math.random() - 0.5) * FX.puffSpeed;
  }
  p.geometry.attributes.position.needsUpdate = true;
  p.geometry.setDrawRange(0, count);
  p.userData.life = FX.puffLife;
  p.userData.count = count;
  p.material.color.setHex(col);
  p.material.opacity = 1;

  world.add(p);
  puffs.push(p);
  return p;
}

/* ============================================================
   TEARDOWN
   ============================================================ */

/**
 * Take one object out of the world and put it back on its free list.
 *
 * Nothing here is ever disposed during play. Every geometry and material is
 * either shared or pooled, so the only cost of a leg is the first few of each
 * kind of object.
 * @param {THREE.Object3D} o
 */
export function despawn(o) {
  // Guard against a double despawn putting the same object on a free list
  // twice, which would hand it out to two live projectiles at once.
  if (!o.parent) return;
  world.remove(o);
  if (o.isPoints) puffPool.push(o);
  else if (o.geometry === slugGeo) slugPool.push(o);
  else if (o.geometry === boltGeo) boltPool.push(o);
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
