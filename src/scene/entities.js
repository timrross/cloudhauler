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
import { ORE, ORE_KEYS, ROCKS, FOES, FX, SHIP, GUN } from '../data.js';
import { world, matte } from './setup.js';
import { shipPos, shipFwd, shipRight, shipUp } from '../flight/pose.js';
import { mulberry32 } from './sky/noise.js';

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
/** @type {THREE.Mesh[]} pieces of a chunk the beam has broken up */ export const shards = [];

/* ============================================================
   SHARED ASSETS

   Built once at module load. Nothing below allocates geometry or materials
   during a leg.
   ============================================================ */

/* ---------- ore chunks ---------- */

/*
 * ORE IS ROCK, AND NO TWO PIECES OF ROCK ARE ALIKE.
 *
 * A chunk used to be one of three caltrops: twelve identical spikes on a
 * ball, every one the same from every side. They were made that way so a
 * child would not mistake them for something safe to bump, and they did that
 * job, but a sky full of them read as a sky full of the same prop. Ore that
 * has been drifting in an atmosphere should look like something that broke
 * off something bigger.
 *
 * So each one is GROWN rather than modelled. A ball is pushed in and out by
 * noise, so it is lumpy the way a stone is lumpy. A few flat cuts are taken
 * off it, so it has faces where it sheared. One or two smaller lumps are
 * fused onto its side, so it is a clump and not a pebble. And crystals of the
 * ore itself stand out of it, which is what says what it is worth: the stone
 * is stone coloured with a cast of the ore, and the crystals and the seams
 * through it are the ore's own colour at full strength.
 *
 * A set of these is grown per ore when the module loads, from a seed, so the
 * same set is grown every time and nothing is built while she is flying.
 * Every chunk in the sky is one of them, turned some way round.
 *
 * What says "do not fly into this" is no longer the silhouette. It is the
 * glow a chunk takes on when it is on a line with her (`setRockDanger`),
 * which was always the honest warning: a spike says every chunk is a danger,
 * and the glow says THIS one is.
 */

const _rv = new THREE.Vector3();
const _rq = new THREE.Quaternion();
const _rm = new THREE.Matrix4();
const _rc = new THREE.Color();

/** A number from three integers and a seed, 0 to 1. The lattice the noise sits on. */
function lattice(x, y, z, seed) {
  let h = seed | 0;
  h = Math.imul(h ^ x, 0x85EBCA6B); h ^= h >>> 15;
  h = Math.imul(h ^ y, 0xC2B2AE35); h ^= h >>> 13;
  h = Math.imul(h ^ z, 0x27D4EB2F); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise through space, 0 to 1. Only ever run at load. */
function noise3(x, y, z, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const at = (i, j, k) => lattice(x0 + i, y0 + j, z0 + k, seed);
  const mix = (p, q, t) => p + (q - p) * t;
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), sx), mix(at(0, 1, 0), at(1, 1, 0), sx), sy),
    mix(mix(at(0, 0, 1), at(1, 0, 1), sx), mix(at(0, 1, 1), at(1, 1, 1), sx), sy),
    sz);
}

/**
 * One lump of stone, as loose triangles: positions and a colour per corner.
 *
 * @param {function():number} rng
 * @param {number} seed what its particular lumpiness is rolled from
 * @param {number} detail how finely the ball is cut before it is pushed about
 * @param {THREE.Color} stone @param {THREE.Color} ore
 * @param {number[]} pos @param {number[]} col written to
 * @param {THREE.Matrix4} place where in the clump this lump sits
 */
function growLump(rng, seed, detail, stone, ore, pos, col, place) {
  const R = ROCKS.shape;
  const ball = new THREE.IcosahedronGeometry(1, detail);
  const p = ball.attributes.position;

  // Where it sheared. Anything proud of one of these planes is cut back to it.
  const cuts = [];
  const nCuts = R.cuts[0] + Math.floor(rng() * (R.cuts[1] - R.cuts[0] + 1));
  for (let i = 0; i < nCuts; i++) {
    const u = rng() * 2 - 1, t = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    cuts.push([s * Math.cos(t), u, s * Math.sin(t), R.cutDepth[0] + rng() * (R.cutDepth[1] - R.cutDepth[0])]);
  }
  // Longer one way than another, as a broken thing is.
  const sx = R.squash[0] + rng() * (R.squash[1] - R.squash[0]);
  const sy = R.squash[0] + rng() * (R.squash[1] - R.squash[0]);
  const sz = R.squash[0] + rng() * (R.squash[1] - R.squash[0]);

  const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      // Displaced by where it POINTS, so the three copies of a shared corner
      // all land in the same place and the skin has no cracks in it.
      const v = corner[k].fromBufferAttribute(p, i + k).normalize();
      let r = 1
        + (noise3(v.x * R.lumpScale + 7, v.y * R.lumpScale + 3, v.z * R.lumpScale + 5, seed) - 0.5) * R.lump
        + (noise3(v.x * R.pitScale + 1, v.y * R.pitScale + 9, v.z * R.pitScale + 4, seed + 31) - 0.5) * R.pit;
      for (let c = 0; c < cuts.length; c++) {
        const along = v.x * cuts[c][0] + v.y * cuts[c][1] + v.z * cuts[c][2];
        if (along > 0 && r * along > cuts[c][3]) r = cuts[c][3] / along;
      }
      v.multiplyScalar(r);
      v.set(v.x * sx, v.y * sy, v.z * sz);
      cx += v.x; cy += v.y; cz += v.z;
    }

    // One colour to a face. Mostly stone, a little lighter and darker from
    // face to face, with seams of the ore running through where a second
    // noise says so.
    const seam = noise3(cx * R.seamScale, cy * R.seamScale, cz * R.seamScale, seed + 77);
    const shade = R.shade[0] + rng() * (R.shade[1] - R.shade[0]);
    if (seam > R.seamAbove) _rc.copy(ore).multiplyScalar(R.oreLift);
    else _rc.copy(stone).multiplyScalar(shade);

    for (let k = 0; k < 3; k++) {
      const v = corner[k].applyMatrix4(place);
      pos.push(v.x, v.y, v.z);
      col.push(_rc.r, _rc.g, _rc.b);
    }
  }
}

/** A crystal of the ore, standing out of the stone along `dir`. */
function growCrystal(rng, dir, ore, pos, col) {
  const R = ROCKS.shape;
  const gem = new THREE.OctahedronGeometry(1, 0);
  const p = gem.attributes.position;
  const len = R.crystalLength[0] + rng() * (R.crystalLength[1] - R.crystalLength[0]);
  const wide = len * R.crystalWidth;
  _rq.setFromUnitVectors(_rv.set(0, 1, 0), dir);
  _rm.compose(dir.clone().multiplyScalar(R.crystalRoot), _rq, new THREE.Vector3(wide, len, wide));
  for (let i = 0; i < p.count; i++) {
    _rv.fromBufferAttribute(p, i).applyMatrix4(_rm);
    pos.push(_rv.x, _rv.y, _rv.z);
    // Brighter toward the tip, which is what makes it read as a crystal.
    const lift = R.oreLift * (0.75 + 0.45 * Math.max(0, p.getY(i)));
    col.push(ore.r * lift, ore.g * lift, ore.b * lift);
  }
}

/**
 * Grow one chunk of ore: a main lump, some smaller ones fused to it, and a
 * few crystals.
 *
 * @param {function():number} rng
 * @param {number} oreColour
 * @returns {THREE.BufferGeometry}
 */
function growRock(rng, oreColour) {
  const R = ROCKS.shape;
  const ore = new THREE.Color(oreColour);
  // Stone with a cast of the ore in it, so the kind can be told from the body
  // of the thing as well as from its crystals.
  const stone = new THREE.Color(R.stone).lerp(ore, R.stoneTint);
  const pos = [], col = [];

  _rm.identity();
  growLump(rng, (rng() * 1e9) | 0, 2, stone, ore, pos, col, _rm);

  let extra = 0;
  for (let i = 0; i < R.fused.length; i++) if (rng() < R.fused[i]) extra++;
  for (let i = 0; i < extra; i++) {
    const u = rng() * 2 - 1, t = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const size = R.fusedSize[0] + rng() * (R.fusedSize[1] - R.fusedSize[0]);
    const out = R.fusedOut[0] + rng() * (R.fusedOut[1] - R.fusedOut[0]);
    _rq.setFromEuler(new THREE.Euler(rng() * 6.28, rng() * 6.28, rng() * 6.28));
    const place = new THREE.Matrix4().compose(
      new THREE.Vector3(s * Math.cos(t) * out, u * out, s * Math.sin(t) * out),
      _rq, new THREE.Vector3(size, size, size));
    growLump(rng, (rng() * 1e9) | 0, 1, stone, ore, pos, col, place);
  }

  const gems = R.crystals[0] + Math.floor(rng() * (R.crystals[1] - R.crystals[0] + 1));
  for (let i = 0; i < gems; i++) {
    const u = rng() * 2 - 1, t = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    growCrystal(rng, new THREE.Vector3(s * Math.cos(t), u, s * Math.sin(t)), ore, pos, col);
  }

  /*
   * Brought to a known size. What collides is a ball of the chunk's own
   * scale, so the stone is centred on its own middle and fitted so its
   * furthest point is `extent` scales out: it may poke a little past the ball
   * that hits, never far, and never the three quarters of a length the old
   * spikes did.
   */
  let mx = 0, my = 0, mz = 0;
  const n = pos.length / 3;
  for (let i = 0; i < pos.length; i += 3) { mx += pos[i]; my += pos[i + 1]; mz += pos[i + 2]; }
  mx /= n; my /= n; mz /= n;
  let far = 0;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] -= mx; pos[i + 1] -= my; pos[i + 2] -= mz;
    far = Math.max(far, Math.hypot(pos[i], pos[i + 1], pos[i + 2]));
  }
  const fit = R.extent / far;
  for (let i = 0; i < pos.length; i++) pos[i] *= fit;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** The grown set, by ore: `ROCKS.shape.variants` different chunks of each. */
const rockGeos = {};
{
  const rng = mulberry32(ROCKS.shape.seed);
  ORE_KEYS.forEach(k => {
    rockGeos[k] = [];
    for (let i = 0; i < ROCKS.shape.variants; i++) rockGeos[k].push(growRock(rng, ORE[k].col));
  });
}

/** Normal chunk, one per ore type. */
const rockMats = {};
/** Same chunk lit up because it is on a collision line with the ship. */
const rockDangerMats = {};

ORE_KEYS.forEach(k => {
  // White, because the colour is in the stone itself now, corner by corner.
  // The ore's own glow is kept, lower, so a chunk still carries through the
  // murk in its colour and can be told for what it is a long way off.
  rockMats[k] = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.12, flatShading: true,
    emissive: ORE[k].col, emissiveIntensity: ROCKS.shape.glow
  });
  // Keeps the stone's own colours so it is still identifiable, but glows hot.
  // The emissive intensity is pulsed once per frame for the whole set.
  rockDangerMats[k] = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.6, metalness: 0.12, flatShading: true,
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

/*
 * SHOTS ARE LIGHT, NOT LUMPS. A shot used to be a solid cylinder, and a
 * hostile's a solid pink ball half a unit across, which is a paint pellet.
 * Each is now a thin white hot streak lying along the way it is going, inside
 * a soft sheath of its own colour that adds to whatever is behind it: a bolt
 * of energy, with a bright core and a glow. Both geometries lie along y, and
 * the shot is turned to point y down its line of flight.
 *
 * How big a shot HITS is nothing to do with any of this.
 */
const LASER = FOES.bolt.laser;
const energyCore = colour => new THREE.MeshBasicMaterial({ color: colour, fog: false });
const energyGlow = colour => new THREE.MeshBasicMaterial({
  color: colour, transparent: true, opacity: LASER.glowOpacity,
  blending: THREE.AdditiveBlending, depthWrite: false, fog: false
});

const slugGeo = new THREE.CylinderGeometry(GUN.laser.core, GUN.laser.core, GUN.laser.length, 6);
const slugMat = energyCore(GUN.laser.coreColour);
const slugGlowGeo = new THREE.CylinderGeometry(GUN.laser.glow, GUN.laser.glow, GUN.laser.length * 1.15, 8);
const slugGlowMat = energyGlow(GUN.laser.colour);

// Drawn bigger than it hits, and never fogged. See FOES.bolt.drawRadius.
const boltGeo = new THREE.CylinderGeometry(LASER.core, LASER.core, LASER.length, 6);
const boltMat = energyCore(LASER.coreColour);
const boltGlowGeo = new THREE.CylinderGeometry(LASER.glow, LASER.glow * 0.55, LASER.length * 1.2, 8);
const boltGlowMat = energyGlow(FOES.bolt.colour);

/* ---------- hostiles ---------- */

/*
 * THE HOSTILES A CHILD HAS TO TELL APART IN A GLANCE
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
 *
 * And, now and then, the thing both of them work for:
 *
 *   barge    long and low under two gas bags, with a heap of ore on show
 *            and three lit engines. It carries. See FOES.barge.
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

/*
 * THE BARGE, AS A SHAPE
 *
 * It was a box with a ball on it, which from any distance was a slice of
 * toast. A boss is looked at for longer than anything else in the sky, from
 * every side, by somebody deciding whether to go after it, so it has to say
 * what it is from all of them:
 *
 *   two long gas bags, side by side      it is an airship, and a big one
 *   an open hopper slung beneath them    it carries
 *   ore heaped above the hopper's rim    and THAT is what it carries
 *   a toothed rim over an iron prow      whose it is
 *   three lit engines out on their own   and where to shoot it
 *
 * Built nose to minus z like the other two. The numbers that the flying and
 * the shooting depend on (where the engines and the gun are) come from
 * FOES.barge; the rest are how it looks and live here beside the other
 * hostiles' shapes.
 */

/** How long a gas bag is and how fat, and how far along it is fattest. */
const BAG = { length: 16.5, radius: 2.1, fullest: 0.36, squash: 0.92, x: 2.35, y: 3.7 };
/** The hopper: its rim, its floor, how deep, and where its middle is along her. */
const HOPPER = { topW: 4.8, topL: 8.8, botW: 2.8, botL: 7.0, depth: 2.65, top: 0.35, z: -0.8 };

/** A bag's radius, 0 to 1 of its fattest, at `u` of the way from nose to tail. */
function bagRadius(u) {
  const f = BAG.fullest;
  if (u < f) {
    // A blunt round nose.
    const k = (f - u) / f;
    return Math.sqrt(Math.max(0, 1 - k * k));
  }
  // And a long run aft to a point.
  const k = (u - f) / (1 - f);
  return Math.pow(Math.max(0, Math.cos(k * Math.PI / 2)), 0.85);
}

/** One gas bag, nose to minus z. */
function bagGeometry() {
  const pts = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    pts.push(new THREE.Vector2(Math.max(0.001, bagRadius(u) * BAG.radius), (u - 0.5) * BAG.length));
  }
  const g = new THREE.LatheGeometry(pts, 14);
  // The lathe turns about y. Lay it down so its low end is the nose.
  g.rotateX(Math.PI / 2);
  return g;
}

/** A hoop round a bag at `u` of the way along it. */
function bagBand(u) {
  return new THREE.TorusGeometry(bagRadius(u) * BAG.radius + 0.03, 0.08, 5, 18);
}

/**
 * The hopper: four sloping walls and a floor, wide at the rim and narrow at
 * the bottom, like a mine cart. Open on top, where the cargo is.
 */
function hopperGeometry() {
  const H = HOPPER;
  const t = [], b = [];
  for (let i = 0; i < 4; i++) {
    const sx = i === 0 || i === 3 ? -1 : 1, sz = i < 2 ? -1 : 1;
    t.push(new THREE.Vector3(sx * H.topW / 2, 0, sz * H.topL / 2));
    b.push(new THREE.Vector3(sx * H.botW / 2, -H.depth, sz * H.botL / 2));
  }
  const pos = [];
  const mid = new THREE.Vector3(0, -H.depth / 2, 0);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), c = new THREE.Vector3();
  // Two triangles a face, wound so the face looks outward whichever way the
  // corners happened to be handed over.
  const face = (p, q, r, w) => {
    e1.copy(q).sub(p); e2.copy(r).sub(p); e1.cross(e2);
    c.copy(p).add(q).add(r).add(w).multiplyScalar(0.25).sub(mid);
    const order = e1.dot(c) >= 0 ? [p, q, r, p, r, w] : [p, r, q, p, w, r];
    for (const v of order) pos.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(t[i], t[j], b[j], b[i]);
  }
  face(b[0], b[1], b[2], b[3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}

/** A raked tail fin standing in the plane she flies in, root along z. */
function bargeFinGeometry() {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0); sh.lineTo(2.5, 0); sh.lineTo(2.8, 1.75); sh.lineTo(1.6, 1.75); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false });
  g.translate(0, 0, -0.07);
  // The outline was drawn across and up. Turn it so across is astern.
  g.rotateY(-Math.PI / 2);
  return g;
}

const bargeGeo = {
  bag: bagGeometry(),
  bands: [0.2, 0.47, 0.74].map(u => ({ u, geo: bagBand(u) })),
  fin: bargeFinGeometry(),
  hopper: hopperGeometry(),
  /** what the cargo is heaped on, just under the rim */
  bed: new THREE.BoxGeometry(HOPPER.topW - 0.3, 0.25, HOPPER.topL - 0.3),
  rimSide: new THREE.BoxGeometry(0.3, 0.3, HOPPER.topL + 0.3),
  rimEnd: new THREE.BoxGeometry(HOPPER.topW + 0.3, 0.3, 0.3),
  rib: new THREE.BoxGeometry(0.16, HOPPER.depth + 0.2, 0.26),
  /** the posts the bags stand on */
  post: new THREE.BoxGeometry(0.16, 1.9, 0.16),
  tooth: new THREE.ConeGeometry(0.22, 0.95, 5),
  keel: new THREE.BoxGeometry(0.8, 0.6, 17),
  /** four sided, and turned so a flat of it is uppermost */
  prow: new THREE.ConeGeometry(1.75, 3.2, 4).rotateY(Math.PI / 4),
  house: new THREE.BoxGeometry(2.6, 2.0, 2.6),
  window: new THREE.BoxGeometry(0.08, 0.36, 1.9),
  funnel: new THREE.CylinderGeometry(0.24, 0.32, 1.5, 8),
  boom: new THREE.BoxGeometry(0.45, 0.45, 2.4),
  bracket: new THREE.BoxGeometry(0.5, 1.3, 0.5),
  strut: new THREE.BoxGeometry(3.4, 0.28, 0.5),
  /** an engine: the lit core, the cage round it, its nozzle and its flame */
  pod: new THREE.SphereGeometry(1.15, 14, 10),
  cage: new THREE.TorusGeometry(1.35, 0.11, 6, 18),
  nozzle: new THREE.CylinderGeometry(0.5, 0.82, 0.9, 9),
  flame: new THREE.ConeGeometry(0.5, 2.2, 8),
  /** the gun: its mounting, its two barrels and the eye that lights */
  mount: new THREE.CylinderGeometry(0.55, 0.7, 0.7, 9),
  barrel: new THREE.CylinderGeometry(0.1, 0.1, 1.4, 6),
  eye: new THREE.SphereGeometry(0.42, 10, 8)
};

/** A matte material lifted a little out of its own shadow. */
function lifted(col, by) {
  const m = matte(col, col);
  m.emissiveIntensity = by;
  return m;
}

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
    color: 0xffd9fb,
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
  grabberEye: matte(FOES.grabber.eyeColour, FOES.grabber.eyeColour),
  grabberHopper: matte(0x24123a),
  claw: matte(FOES.grabber.clawColour, FOES.grabber.clawColour),
  /** claws swap to this while the grabber is latched, so it screams shoot me */
  clawLatched: new THREE.MeshStandardMaterial({
    color: FOES.grabber.latchColour,
    emissive: FOES.grabber.latchColour,
    emissiveIntensity: 1.6,
    roughness: 0.35
  }),
  /*
   * The barge is far bigger than the others and is seen side on, so half of
   * it is always in its own shade, and in this sky shade is close to black.
   * Each of its paints carries a little light of its own, enough to keep its
   * shape and not enough to look lit.
   */
  bargeHull: lifted(FOES.barge.colour, 0.28),
  bargeBag: lifted(FOES.barge.bagColour, 0.3),
  bargeIron: lifted(FOES.barge.ironColour, 0.25),
  bargeTrim: lifted(FOES.barge.trimColour, 0.45),
  bargeWindow: new THREE.MeshBasicMaterial({ color: 0x9ff2e4, fog: true }),
  /** the only part of a barge that can be hurt */
  bargeWeak: new THREE.MeshStandardMaterial({
    color: FOES.barge.weakColour,
    emissive: FOES.barge.weakColour,
    emissiveIntensity: 0.9,
    roughness: 0.3
  }),
  /** and what one looks like once it has been shot out */
  bargeDead: matte(0x15101c),
  bargeFlame: new THREE.MeshBasicMaterial({
    color: 0xff9ad0, transparent: true, opacity: 0.6, depthWrite: false
  })
};

/**
 * Pulse the barge's engines so the places worth shooting are the things on
 * it that move. One material between the three, so they beat together.
 * @param {number} t elapsed seconds
 * @param {number} frac how much of the engines is left, 0 to 1
 */
export function pulseBargeWeak(t, frac) {
  // The closer it is to going, the harder it flickers.
  const rate = 4 + (1 - frac) * 10;
  // Kept low enough to stay the colour it is. Any brighter and it burns out
  // to white, and white is the cloud.
  foeMats.bargeWeak.emissiveIntensity = 0.55 + 0.75 * (0.5 + 0.5 * Math.sin(t * rate));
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

  const grown = rockGeos[key];
  const m = new THREE.Mesh(grown[(Math.random() * grown.length) | 0], rockMats[key]);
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
    /** slugs it can take before the gun breaks it. The beam does not use this. */
    hp: ROCKS.gunHits,
    /** its full scale, before the mining beam has taken any of it off */
    size: r,
    /** seconds of beam it has had so far. Kept if the beam slips off. */
    cut: 0,
    /** how many times it has shed pieces on the way through. See ROCKS.shards. */
    broke: 0,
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

/** @type {THREE.Mesh[]} */ const shardPool = [];

/**
 * Break pieces off a chunk.
 *
 * A CHUNK COMES APART, IT DOES NOT VANISH. Under the beam it sheds a few
 * pieces as it is cut, and when it finally gives the whole of it flies to
 * bits. Some of those pieces are rubble and tumble away into the sky. The
 * rest are the ore, and they turn and stream back to the ship, which is what
 * says the hold has it: mining is breaking a thing up AND gathering it in,
 * and both halves ought to be seen.
 *
 * Each piece is one of the grown chunk shapes at a fraction of the size, in
 * the same stone, so the bits look like bits of the thing they came from.
 * Pooled: a leg breaks up a great many chunks and builds nothing for it.
 *
 * @param {THREE.Vector3} at where the chunk is
 * @param {string} ore what it was
 * @param {number} size the chunk's own scale
 * @param {number} count how many pieces
 * @param {number} home how many of them are ore coming aboard, 0 to 1
 */
export function spawnShards(at, ore, size, count, home) {
  const R = ROCKS.shards;
  const grown = rockGeos[ore] || rockGeos[ORE_KEYS[0]];
  for (let i = 0; i < count; i++) {
    let m = shardPool.pop();
    if (!m) {
      m = new THREE.Mesh(grown[0], rockMats[ore] || rockMats[ORE_KEYS[0]]);
      m.userData = { shard: true, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, ttl: 1, size: 1, home: false };
    }
    m.geometry = grown[(Math.random() * grown.length) | 0];
    m.material = rockMats[ore] || rockMats[ORE_KEYS[0]];

    const u = m.userData;
    // Thrown off in every direction, from somewhere inside the chunk.
    const a = Math.random() * Math.PI * 2, y = Math.random() * 2 - 1, s = Math.sqrt(1 - y * y);
    u.vel.set(s * Math.cos(a), y, s * Math.sin(a));
    m.position.copy(at).addScaledVector(u.vel, size * 0.45);
    u.vel.multiplyScalar(R.speed[0] + Math.random() * (R.speed[1] - R.speed[0]));
    u.spin.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
    u.size = size * (R.size[0] + Math.random() * (R.size[1] - R.size[0]));
    u.life = 0;
    u.ttl = R.ttl[0] + Math.random() * (R.ttl[1] - R.ttl[0]);
    u.home = i < count * home;
    m.scale.setScalar(u.size);
    m.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);

    world.add(m);
    shards.push(m);
  }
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

/** Scratch for laying a barge's course. */
const _level = new THREE.Vector3();
const _abeam = new THREE.Vector3();

/**
 * Spawn a hostile.
 * @param {'stinger'|'grabber'|'barge'} type
 * @param {THREE.Vector3} [from] cast off from here, not from out of the murk
 * @returns {THREE.Group}
 */
export function spawnFoe(type, from) {
  const g = new THREE.Group();
  const cfg = FOES[type];
  /** the course a barge holds. Only a barge has one that is not "at her". */
  let course = null;

  if (type === 'grabber') buildGrabber(g);
  else if (type === 'barge') buildBarge(g);
  else buildStinger(g);

  if (type === 'barge') {
    /*
     * Off one bow, above her line, and already going somewhere.
     *
     * Laid out ON THE LEVEL, from where her nose points over the ground and
     * not from where it points. A barge is a ship with a horizon of its own,
     * and one spawned in the frame of a pilot who happened to be diving would
     * come out of the cloud standing on its tail.
     */
    const B = FOES.barge;
    _level.set(shipFwd.x, 0, shipFwd.z);
    if (_level.lengthSq() < 1e-6) _level.set(0, 0, -1);
    _level.normalize();
    _abeam.set(-_level.z, 0, _level.x);
    const side = Math.random() < 0.5 ? -1 : 1;
    g.position.copy(shipPos)
      .addScaledVector(_level, B.spawnAhead)
      .addScaledVector(_abeam, side * B.spawnAside);
    g.position.y += B.spawnUp;
    // Along her road and across her bow, so she comes up on its quarter.
    course = new THREE.Vector3().copy(_level).multiplyScalar(B.courseAlong)
      .addScaledVector(_abeam, -side * B.courseAcross).normalize();
  } else if (from) {
    // An escort, casting off from the barge it came with.
    const spread = FOES.barge.escortSpread;
    g.position.copy(from);
    g.position.x += (Math.random() - 0.5) * 2 * spread;
    g.position.y += (Math.random() - 0.5) * spread;
    g.position.z += (Math.random() - 0.5) * 2 * spread;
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
    // A barge's is the slugs its engines will take between them.
    hp: type === 'barge' ? FOES.barge.pods.length * FOES.barge.podHits : cfg.hp,
    hpMax: type === 'barge' ? FOES.barge.pods.length * FOES.barge.podHits : cfg.hp,
    /** its own body radius. Every collision adds SHIP.hitRadius to this. */
    r: cfg.hitRadius || 0,
    cool: FOES.stinger.firstCoolMin + Math.random() * (FOES.stinger.firstCoolMax - FOES.stinger.firstCoolMin),
    /**
     * Seconds of held aim left before a stinger's shot, or 0 when it is not
     * winding up. See `stingerGun` in flight/update.js: this is the warning
     * that makes a bolt something a child can get out of the way of.
     */
    aiming: 0,
    /**
     * Seconds left of swinging wide, for a stinger that has broken off its
     * run, and the heading it chose to go out on. See `updateFoes`.
     */
    breaking: 0,
    breakDir: new THREE.Vector3(),
    /** how many times it has broken off, so one that has had its pass can give up */
    passes: 0,
    /**
     * The way it is actually flying, as opposed to the way the ship happens
     * to be. It steers this toward her at its own limited rate, so a drifter
     * has momentum and can be thrown wide by a hard turn.
     */
    dir: course || born,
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
    /** the height a barge came in at, which it heaves about */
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
 * The barge. See the note on its shape beside `bargeGeo`, and FOES.barge for
 * what it is for.
 * @param {THREE.Group} g
 */
function buildBarge(g) {
  const B = FOES.barge;
  const M = foeMats;
  const H = HOPPER;
  const put = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };

  /* ---------- the bags, and what holds them up off the hopper ---------- */
  for (let s = -1; s <= 1; s += 2) {
    const bag = put(bargeGeo.bag, M.bargeBag, s * BAG.x, BAG.y, 0);
    bag.scale.y = BAG.squash;
    for (const band of bargeGeo.bands) {
      const hoop = put(band.geo, M.bargeIron, s * BAG.x, BAG.y, (band.u - 0.5) * BAG.length);
      hoop.scale.y = BAG.squash;
    }
    // A fin on top of each tail and one out to the side of it.
    const aft = 0.79;
    const girth = bagRadius(aft) * BAG.radius;
    const finZ = (aft - 0.5) * BAG.length - 0.4;
    put(bargeGeo.fin, M.bargeHull, s * BAG.x, BAG.y + girth * BAG.squash - 0.15, finZ);
    const side = put(bargeGeo.fin, M.bargeHull, s * (BAG.x + girth - 0.15), BAG.y, finZ);
    side.rotation.z = -s * Math.PI / 2;

    for (const z of [-3.8, -1.0, 1.8, 3.1]) put(bargeGeo.post, M.bargeIron, s * (H.topW / 2), H.top + 0.95, H.z + z - 0.3);
  }

  /* ---------- the hopper ---------- */
  put(bargeGeo.hopper, M.bargeHull, 0, H.top, H.z);
  put(bargeGeo.bed, M.bargeIron, 0, H.top - 0.2, H.z);
  for (let s = -1; s <= 1; s += 2) {
    put(bargeGeo.rimSide, M.bargeTrim, s * H.topW / 2, H.top, H.z);
    put(bargeGeo.rimEnd, M.bargeTrim, 0, H.top, H.z + s * H.topL / 2);
    // Frames down the sloping walls, leaning with them.
    const lean = Math.atan2((H.topW - H.botW) / 2, H.depth);
    for (const z of [-3.0, 0, 3.0]) {
      const rib = put(bargeGeo.rib, M.bargeIron, s * ((H.topW + H.botW) / 4 + 0.07), H.top - H.depth / 2, H.z + z);
      rib.rotation.z = -s * lean;
    }
  }
  // Teeth along the front of the rim, over the prow. Whose barge it is.
  for (let i = 0; i < 5; i++) {
    const tooth = put(bargeGeo.tooth, M.bargeTrim, (i - 2) * 0.95, H.top - 0.1, H.z - H.topL / 2 - 0.5);
    tooth.rotation.x = -Math.PI / 2 - 0.35;
  }

  /*
   * THE CARGO, ON SHOW. Real chunks, in the real stone, heaped above the
   * rim where they can be seen from any side: this is what she is being
   * offered. There is one for every chunk the barge will give up, and each
   * goes out of the heap as it goes over the side.
   */
  const heap = [], heapOre = [];
  const count = B.cargoPerPod * (B.pods.length - 1) + B.cargoAtEnd;
  for (let i = 0; i < count; i++) {
    const ore = ORE_KEYS[(Math.random() * ORE_KEYS.length) | 0];
    const grown = rockGeos[ore];
    const row = i % 2 ? 1 : -1;
    const along = ((i >> 1) + 0.5) / Math.ceil(count / 2) - 0.5;
    const size = 0.95 + Math.random() * 0.3;
    const chunk = put(grown[(Math.random() * grown.length) | 0], rockMats[ore],
      row * (0.95 + Math.random() * 0.25), H.top + 0.55 + Math.random() * 0.2, H.z + along * (H.topL - 1.6));
    chunk.scale.setScalar(size);
    chunk.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    heap.push(chunk);
    heapOre.push(ore);
  }

  /* ---------- keel, prow, wheelhouse ---------- */
  put(bargeGeo.keel, M.bargeIron, 0, H.top - H.depth - 0.3, 0.3);
  const prow = put(bargeGeo.prow, M.bargeIron, 0, H.top - H.depth / 2, H.z - H.topL / 2 - 1.4);
  // Laid over to point ahead, and wider than it is deep.
  prow.rotation.x = -Math.PI / 2;
  prow.scale.set(1.3, 1, 0.8);

  put(bargeGeo.house, M.bargeHull, 0, -0.9, 5.4);
  for (let s = -1; s <= 1; s += 2) put(bargeGeo.window, M.bargeWindow, s * 1.31, -0.45, 5.3);
  const funnel = put(bargeGeo.funnel, M.bargeIron, 0.7, 0.6, 6.1);
  funnel.rotation.x = 0.3;

  /* ---------- the engines ---------- */
  const pods = [];
  for (let i = 0; i < B.pods.length; i++) {
    const at = B.pods[i];
    const core = put(bargeGeo.pod, M.bargeWeak, at.x, at.y, at.z);
    // Two hoops crossed, so there is a cage round it from every side.
    const ring = put(bargeGeo.cage, M.bargeTrim, at.x, at.y, at.z);
    const ring2 = put(bargeGeo.cage, M.bargeTrim, at.x, at.y, at.z);
    ring2.rotation.y = Math.PI / 2;
    const nozzle = put(bargeGeo.nozzle, M.bargeIron, at.x, at.y, at.z + 1.25);
    nozzle.rotation.x = -Math.PI / 2;
    const flame = put(bargeGeo.flame, M.bargeFlame, at.x, at.y, at.z + 2.7);
    flame.rotation.x = Math.PI / 2;

    if (at.x !== 0) {
      // Out on a strut from the keel, and down.
      const s = Math.sign(at.x);
      const strut = put(bargeGeo.strut, M.bargeIron, s * 2.1, (at.y + H.top - H.depth - 0.3) / 2, at.z);
      strut.rotation.z = -s * Math.atan2(H.top - H.depth - 0.3 - at.y, Math.abs(at.x) - 0.9);
    } else {
      // The main drive, on a boom off the back of the wheelhouse.
      put(bargeGeo.boom, M.bargeIron, 0, at.y, at.z - 1.9);
      put(bargeGeo.bracket, M.bargeIron, 0, at.y - 1.2, at.z - 1.0);
    }

    pods.push({
      core, flame,
      /** slugs it will still take */
      hp: B.podHits,
      /** which side it is on, for the list she takes when it goes */
      side: Math.sign(at.x),
      /** where it is in her frame, and in the world this frame */
      at: new THREE.Vector3(at.x, at.y, at.z),
      pos: new THREE.Vector3()
    });
  }

  /* ---------- the gun ---------- */
  const T = B.turret;
  const mount = put(bargeGeo.mount, M.bargeIron, T.x, T.y + 0.4, T.z);
  mount.rotation.y = 0.3;
  for (let s = -1; s <= 1; s += 2) {
    const barrel = put(bargeGeo.barrel, M.bargeIron, T.x + s * 0.3, T.y, T.z - 0.7);
    barrel.rotation.x = Math.PI / 2;
  }
  const eye = put(bargeGeo.eye, M.stingerEye, T.x, T.y - 0.15, T.z - 0.35);

  const armour = [];
  for (const a of B.armour) {
    armour.push({ r: a.r, at: new THREE.Vector3(a.x, a.y, a.z), pos: new THREE.Vector3() });
  }

  g.userData = {
    pods, armour, heap, heapOre, eye,
    podsLeft: pods.length,
    /** chunks still aboard. The heap shows exactly this many. */
    cargo: count,
    /** how far she has heeled over, radians, and is heeling toward */
    list: 0,
    /** where the gun is in the world this frame, in the shape `spawnBolt` takes */
    muzzle: { position: new THREE.Vector3() },
    gunAt: new THREE.Vector3(T.x, T.y, T.z)
  };
}

/**
 * An engine has been shot out: put its light out and leave the dead lump in
 * its cage, so the barge wears what has been done to it.
 * @param {THREE.Group} g @param {number} i which engine
 */
export function killBargePod(g, i) {
  const pod = g.userData.pods[i];
  pod.core.material = foeMats.bargeDead;
  pod.core.scale.setScalar(0.82);
  pod.flame.visible = false;
}

/**
 * Take one chunk off the heap, and say what it was.
 * @param {THREE.Group} g
 * @returns {string|null} the ore, or null if the hopper is empty
 */
export function takeBargeCargo(g) {
  const u = g.userData;
  if (u.cargo <= 0) return null;
  u.cargo--;
  u.heap[u.cargo].visible = false;
  return u.heapOre[u.cargo];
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
 * The barge's gun has the same eye and lights the same way, because it means
 * the same thing.
 *
 * @param {THREE.Group} g
 * @param {boolean} on
 */
export function setFoeAiming(g, on) {
  const kind = g.userData.kind;
  if (kind !== 'stinger' && kind !== 'barge') return;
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
function takeProjectile(pool, geo, mat, glowGeo, glowMat) {
  const m = pool.pop();
  if (m) return m;
  const fresh = new THREE.Mesh(geo, mat);
  // The glow rides inside the shot and is pooled with it.
  if (glowGeo) fresh.add(new THREE.Mesh(glowGeo, glowMat));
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
  const m = takeProjectile(slugPool, slugGeo, slugMat, slugGlowGeo, slugGlowMat);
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
  const m = takeProjectile(boltPool, boltGeo, boltMat, boltGlowGeo, boltGlowMat);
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
  // Lying along its line of flight, like the pilot's own shots.
  m.quaternion.setFromUnitVectors(UP, u.dir);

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
const PUFF_CAP = Math.max(FX.puffFoeDie, FX.puffRockMine, FOES.barge.dieBurst);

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
  else if (o.userData.shard) shardPool.push(o);
  else if (o.geometry === slugGeo) slugPool.push(o);
  else if (o.geometry === boltGeo) boltPool.push(o);
}

/** Empty every list. Used when a leg begins or ends. */
export function clearWorld() {
  const lists = [rocks, foes, bolts, slugs, puffs, shards];
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    for (let j = 0; j < list.length; j++) despawn(list[j]);
    list.length = 0;
  }
}
