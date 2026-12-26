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
import { ORE, ORE_KEYS, ROCKS, FOES, SHIP, GUN } from '../data.js';
import { world } from './setup.js';
import { dress } from './surface.js';
import { modelPiece } from './models.js';
import { shipPos, shipFwd, shipRight, shipUp } from '../flight/pose.js';
import { giveWings } from '../flight/wing.js';
import { clearFx } from './fx.js';
import { rockGeos, bitGeos, rockMats, rockDangerMats } from './ore.js';
export { pulseRockDanger } from './ore.js';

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
/** @type {THREE.Mesh[]} pieces of a chunk the beam has broken up */ export const shards = [];

/* ============================================================
   SHARED ASSETS

   Built once at module load. Nothing below allocates geometry or materials
   during a leg.
   ============================================================ */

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

/*
 * The two fighters are modelled in Blender, by models/drifters.py, and arrive
 * as one mesh for each thing they are made of. What is built here is only
 * what changes in flight: the eyes and the flames.
 */
const stingerGeo = {
  shell: modelPiece('stinger', 'body.shell'),
  frame: modelPiece('stinger', 'body.frame'),
  /** the gun eye on the nose, which lights before it fires */
  eye: new THREE.SphereGeometry(0.24, 24, 16),
  /** the engines' exhaust glow */
  flame: new THREE.ConeGeometry(0.19, 0.95, 12)
};

const grabberGeo = {
  shell: modelPiece('grabber', 'body.shell'),
  frame: modelPiece('grabber', 'body.frame'),
  /** all four, in one: they light together */
  claws: modelPiece('grabber', 'claws.claw'),
  /** a single wide eye, so it is looking at your hold */
  eye: new THREE.SphereGeometry(0.36, 26, 18)
};

/*
 * THE BARGE, AS A SHAPE
 *
 * A boss is looked at for longer than anything else in the sky, from every
 * side, by somebody deciding whether to go after it, so it has to say what it
 * is from all of them:
 *
 *   two long gas bags, side by side      it is an airship, and a big one
 *   an open hopper slung beneath them    it carries
 *   ore heaped above the hopper's rim    and THAT is what it carries
 *   a toothed rim over an iron prow      whose it is
 *   three lit engines out on their own   and where to shoot it
 *
 * Modelled in Blender, by models/barge.py, nose to minus z like the other
 * two. The numbers that the flying and the shooting depend on (where the
 * engines and the gun are) come from FOES.barge, there as here. What is put
 * together here is what changes: the engines, the heap, the flames, the eye.
 */
const bargeGeo = {
  shell: modelPiece('barge', 'body.shell'),
  frame: modelPiece('barge', 'body.frame'),
  cloth: modelPiece('barge', 'bag.canvas'),
  windows: modelPiece('barge', 'body.glow'),
  /** an engine, about its own middle: the claw it sits in, its light, and what is left of one */
  engine: modelPiece('barge', 'engine.shell'),
  core: modelPiece('barge', 'core.glow'),
  dead: modelPiece('barge', 'dead.shell'),
  flame: bargeFlameGeometry(),
  eye: new THREE.SphereGeometry(0.42, 16, 12)
};

/**
 * An engine's flame: as long and as wide as it ever was, but going out to
 * nothing at its tip, with a shorter and whiter one inside it.
 */
function bargeFlameGeometry() {
  const g = new THREE.LatheGeometry([[0.001, 0.2], [0.16, -0.5], [0.27, -1.1], [0.5, -1.1], [0.36, -0.5], [0.2, 0.25], [0.001, 1.1]]
    .map(([r, z]) => new THREE.Vector2(r, z)), 12).rotateX(Math.PI / 2);
  const p = g.attributes.position, c = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const inner = i % 7 < 3;
    // 0 at the nozzle, 1 at the tip.
    const t = Math.min(1, Math.max(0, (p.getZ(i) + 1.1) / (inner ? 1.3 : 2.2)));
    c.set([1, inner ? 1.35 : 1 - 0.35 * t, inner ? 1.1 : 1 - 0.15 * t, Math.pow(1 - t, 0.8)], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 4));
  return g;
}

/** Where the heap lies: the rim's height, the middle of the hopper along her, and how long it is. */
const HEAP = { top: 0.35, z: -0.8, length: 7.2 };

/**
 * Several shapes drawn as one, any of which can still be taken out.
 *
 * The heap is eight chunks and their rubble, and the engines are three of
 * everything. As a mesh each they were most of what a barge cost to draw. So
 * they are laid into one buffer, and one that goes has its triangles folded
 * up to nothing, which happens a few times in a fight and not every frame.
 *
 * The buffer can be filled again with other shapes, up to the most it has
 * room for, so the next barge uses this one's and nothing is thrown away.
 *
 * @typedef {{geo:THREE.BufferGeometry, at:THREE.Matrix4, mats:THREE.Material[], lot:number}} Part
 *   `lot` is what it goes with: everything in a lot is taken out together
 * @param {number} verts @param {number} corners the most it will ever hold
 * @param {number} [wide] numbers to a colour: 3, or 4 if some of it is clear
 * @param {number} [sunk] faces that look down from below this height are left
 *   out: they are down inside something and nobody can get under them to see
 * @returns {THREE.Mesh} with `userData.fill(parts)` and `userData.show(lot, on)`
 */
function clump(verts, corners, wide = 3, sunk = -Infinity) {
  const out = new THREE.BufferGeometry();
  const sizes = { position: 3, normal: 3, color: wide, uv: 2 };
  for (const key in sizes) out.setAttribute(key, new THREE.BufferAttribute(new Float32Array(verts * sizes[key]), sizes[key]));
  const index = new Uint32Array(corners);
  out.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(out);
  const turn = new THREE.Matrix3(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  // One run of triangles for each part of each shape, sorted by what it wears,
  // so that each material is one draw however many shapes wear it.
  let runs = [];

  mesh.userData.fill = parts => {
    const mats = [];
    let base = 0;
    runs = [];
    for (const p of parts) {
      const from = p.geo.index.array, pos = p.geo.attributes.position;
      const groups = p.geo.groups.length ? p.geo.groups : [{ start: 0, count: from.length, materialIndex: 0 }];
      for (const g of groups) {
        const mat = p.mats[g.materialIndex], faces = [];
        for (let k = g.start; k < g.start + g.count; k += 3) {
          A.fromBufferAttribute(pos, from[k]).applyMatrix4(p.at);
          if (A.y < sunk) {
            B.fromBufferAttribute(pos, from[k + 1]).applyMatrix4(p.at).sub(A);
            C.fromBufferAttribute(pos, from[k + 2]).applyMatrix4(p.at).sub(A);
            if (B.cross(C).normalize().y < -0.5) continue;
          }
          faces.push(from[k] + base, from[k + 1] + base, from[k + 2] + base);
        }
        if (!mats.includes(mat)) mats.push(mat);
        runs.push({ lot: p.lot, base, mat: mats.indexOf(mat), faces });
      }
      turn.getNormalMatrix(p.at);
      for (const key in sizes) {
        const a = p.geo.attributes[key], to = out.attributes[key].array, n = sizes[key];
        for (let i = 0; i < pos.count; i++) {
          if (key === 'position') A.fromBufferAttribute(a, i).applyMatrix4(p.at).toArray(to, (base + i) * 3);
          else if (key === 'normal') A.fromBufferAttribute(a, i).applyMatrix3(turn).normalize().toArray(to, (base + i) * 3);
          else for (let k = 0; k < n; k++) to[(base + i) * n + k] = a ? a.getComponent(i, k) : 0;
        }
      }
      base += pos.count;
    }
    // What is left over from last time is put where the first corner is.
    const pos = out.attributes.position.array;
    for (let i = base * 3; i < pos.length; i++) pos[i] = pos[i % 3];

    runs.sort((a, b) => a.mat - b.mat);
    out.clearGroups();
    let at = 0;
    for (const r of runs) {
      r.at = at;
      index.set(r.faces, at);
      at += r.faces.length;
      const last = out.groups[out.groups.length - 1];
      if (last && last.materialIndex === r.mat) last.count += r.faces.length;
      else out.addGroup(r.at, r.faces.length, r.mat);
    }
    mesh.material = mats;
    for (const key in sizes) out.attributes[key].needsUpdate = true;
    out.index.needsUpdate = true;
    out.computeBoundingSphere();
    return mesh;
  };

  mesh.userData.show = (lot, on) => {
    for (const r of runs) {
      if (r.lot !== lot) continue;
      if (on) index.set(r.faces, r.at);
      else index.fill(r.base, r.at, r.at + r.faces.length);
    }
    out.index.needsUpdate = true;
  };
  return mesh;
}

/** A material whose colour is in the model, glowing faintly in its own. */
function painted(glow, by, roughness, metalness) {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness, metalness, emissive: glow, emissiveIntensity: by
  });
}

/**
 * What a barge is made of. As `painted`, but each paint on it glows faintly
 * in its own colour and not all in one: it is far bigger than the others and
 * is seen side on, so half of it is always in its own shade, and in this sky
 * shade is close to black.
 *
 * `worn` is what shows where it is worn, and `dirt` what has run down it. Its
 * plates are too big for their corners to say so, so both are looked up in
 * the metal's own grain: broad patches, broken at the edges, and the long
 * scratches stretched out into streaks.
 */
function hulk(by, roughness, metalness, worn, dirt) {
  const m = painted(0xffffff, by, roughness, metalness);
  m.onBeforeCompile = shader => {
    let f = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb;');
    if (worn) {
      shader.uniforms.hulkWorn = { value: new THREE.Color(worn) };
      shader.uniforms.hulkDirt = { value: new THREE.Color(dirt) };
      f = 'uniform vec3 hulkWorn, hulkDirt;\n' + f.replace('#include <color_fragment>', `
#include <color_fragment>
float hulkRun = texture2D(roughnessMap, vMapUv * vec2(0.11, 0.13) + 0.31).g;
float hulkChip = texture2D(map, vMapUv * 0.47).g * 0.7 + texture2D(map, vMapUv * 1.9 + 0.4).g * 0.3;
diffuseColor.rgb = mix(diffuseColor.rgb, hulkDirt, 0.6 * smoothstep(0.80, 0.93, hulkRun));
diffuseColor.rgb = mix(diffuseColor.rgb, hulkWorn * (0.4 + 0.6 * vColor.g / max(0.05, max(vColor.r, vColor.b))), 0.7 * smoothstep(0.925, 0.94, hulkChip));`);
    }
    shader.fragmentShader = throughHaze(shader, f);
  };
  m.customProgramCacheKey = () => 'hulk' + !!worn;
  return m;
}

/** How much of what the haze would take a barge keeps, just now. See FOES.barge.haze and `pulseBargeWeak`. */
const bargeKeeps = { value: 0 };

/** Let a barge's paint keep that much of itself, in a fragment shader that has the fog in it. */
function throughHaze(shader, f) {
  const H = FOES.barge.haze;
  shader.uniforms.bargeKeeps = bargeKeeps;
  return 'uniform float bargeKeeps;\n' + f.replace('#include <fog_fragment>', `vec3 bargeClear = gl_FragColor.rgb;
#include <fog_fragment>
#ifdef USE_FOG
gl_FragColor.rgb = mix(gl_FragColor.rgb, bargeClear, bargeKeeps * (1.0 - smoothstep(${H.from.toFixed(1)}, ${H.gone.toFixed(1)}, vFogDepth)));
#endif`);
}

/** Lit windows, which are seen through the haze as far as the hull they are in. */
function lit(m) {
  m.onBeforeCompile = shader => { shader.fragmentShader = throughHaze(shader, shader.fragmentShader); };
  m.customProgramCacheKey = () => 'bargeLit';
  return m;
}

/**
 * Something burning behind glass. A ball lit all over alike is a flat pink
 * disc from every side, so this one is hottest where it is looked straight
 * into, deeper in colour round its edge, and marbled like slag. On the whole
 * it is as bright as it would have been without.
 */
function molten(m) {
  m.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vCoreAt;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoreAt = position;');
    shader.fragmentShader = 'varying vec3 vCoreAt;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
#include <emissivemap_fragment>
vec3 coreP = vCoreAt * 3.0;
coreP += 0.9 * sin(coreP.yzx * 1.3 + 0.7);
coreP += 0.5 * sin(coreP.zxy * 2.9);
coreP += 0.16 * sin(coreP.yzx * 6.1 + 1.9);
float coreVein = abs(sin(coreP.x) + sin(coreP.y * 1.1) + sin(coreP.z * 0.9)) / 2.2;
float coreFace = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
// A hot thing and not a sweet: deep at its edge, dark crust over it, and the
// light coming through the cracks. Never paler than this, or it is lost on cloud.
float coreCrust = smoothstep(0.22, 0.52, coreVein);
float coreDeep = smoothstep(0.10, 0.85, coreFace);
vec3 coreCol = mix(vec3(0.34, 0.004, 0.09), emissive, coreDeep);
// Never drawn thinner than a pixel and a half, only fainter, or it breaks into dots.
float coreLine = max(0.09, 1.5 * fwidth(coreVein));
coreCol = mix(coreCol, vec3(1.0, 0.36, 0.42), 0.7 * 0.09 / coreLine * (1.0 - smoothstep(0.0, coreLine, coreVein)) * coreDeep);
coreCol *= mix(1.25, 0.18, coreCrust);
totalEmissiveRadiance = coreCol * (0.75 + 0.5 * totalEmissiveRadiance.r);
diffuseColor.rgb *= 0.12;`)
      // It keeps half of its colour through the haze. At 150 units the air had
      // turned the only thing worth shooting the colour of the hull behind it.
      .replace('#include <fog_fragment>', `vec3 coreClear = gl_FragColor.rgb;
#include <fog_fragment>
gl_FragColor.rgb = mix(gl_FragColor.rgb, coreClear, 0.5);`);
  };
  m.customProgramCacheKey = () => 'molten';
  return m;
}

/** A flame that thins out toward its own outline, and is whitest where it is deepest. */
function soft(m) {
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vFlameN, vFlameV;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vFlameN = normalMatrix * normal;
vFlameV = -mvPosition.xyz;`);
    sh.fragmentShader = 'varying vec3 vFlameN, vFlameV;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
float flameFace = abs(dot(normalize(vFlameN), normalize(vFlameV)));
diffuseColor.a *= smoothstep(0.05, 0.9, flameFace);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.9), 0.7 * smoothstep(0.6, 1.0, flameFace) * vColor.a);`);
  };
  m.customProgramCacheKey = () => 'flame-soft';
  return m;
}

/** An eye: glossy, and glowing. */
function eyeball(col, by) {
  return new THREE.MeshStandardMaterial({
    color: col, emissive: col, emissiveIntensity: by, roughness: 0.12, metalness: 0
  });
}

const foeMats = {
  /*
   * The colour is in the models. Each shell also gives off a little of its
   * own colour, which is what lets a drifter be told for what it is through
   * the murk: that is a gameplay number as much as a look, so it is a glow
   * and does not depend on where the sun is.
   */
  stingerShell: painted(FOES.stinger.colour, 0.22, 0.38, 0.35),
  stingerFrame: painted(0x1d6b64, 0.22, 0.5, 0.6),
  // Eyes are wet and round, so they take a highlight, and lit from within.
  stingerEye: eyeball(0xc4342b, 0.5),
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
  stingerFlame: new THREE.MeshBasicMaterial({
    color: 0x8ffff0, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending
  }),
  grabberShell: painted(FOES.grabber.colour, 0.3, 0.4, 0.35),
  grabberFrame: painted(0x2c2450, 0.3, 0.5, 0.45),
  grabberEye: eyeball(FOES.grabber.eyeColour, 0.4),
  claw: painted(FOES.grabber.clawColour, 0.45, 0.35, 0.2),
  /** claws swap to this while the grabber is latched, so it screams shoot me */
  clawLatched: new THREE.MeshStandardMaterial({
    color: FOES.grabber.latchColour,
    emissive: FOES.grabber.latchColour,
    emissiveIntensity: 1.6,
    roughness: 0.35
  }),
  bargeShell: hulk(0.42, 0.55, 0.25, 0x5b5262, 0x4a2c20),
  bargeFrame: hulk(0.4, 0.75, 0.35, 0x74431f, 0x2a1a16),
  bargeCloth: hulk(0.4, 0.95, 0),
  bargeWindow: lit(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: true })),
  /** the only part of a barge that can be hurt */
  bargeWeak: molten(new THREE.MeshStandardMaterial({
    color: FOES.barge.weakColour,
    emissive: FOES.barge.weakColour,
    emissiveIntensity: 0.9,
    roughness: 0.6
  })),
  bargeFlame: soft(new THREE.MeshBasicMaterial({
    color: 0xff7cc0, vertexColors: true, transparent: true, opacity: 1, depthWrite: false
  }))
};

// All of them metal, and all of them with the sky to reflect. The lit ones
// are left alone: they are lamps.
for (const k in foeMats) {
  if (foeMats[k].isMeshStandardMaterial && !/Aiming|Latched|Weak/.test(k)) {
    dress(foeMats[k], /Shell|Frame/.test(k) ? { grain: 'metal', bump: 0.4 } : /Cloth/.test(k) ? { grain: 'cloth', bump: 0.6, sky: 0.5 } : undefined);
  }
}

/**
 * Pulse the barge's engines so the places worth shooting are the things on
 * it that move. One material between the three, so they beat together.
 * @param {number} t elapsed seconds
 * @param {number} frac how much of the engines is left, 0 to 1
 * @param {boolean} [road] it is one about its own business, to be seen from further off
 */
export function pulseBargeWeak(t, frac, road) {
  bargeKeeps.value = road ? FOES.barge.haze.keeps : 0;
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
    /** how far it has come up out of the haze, 0 to 1. One laid down in plain sight starts whole. */
    grow: 1,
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
 * The pieces have shapes of their own, broken out of the same stone with a
 * few crystals still in them, so the bits look like bits of what they were.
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
  const grown = bitGeos[ore] || bitGeos[ORE_KEYS[0]];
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
export function spawnFoe(type, from, way) {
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
     * The way its nose points. Where it is GOING is `vel`, which is not the
     * same thing in a turn: see flight/wing.js.
     */
    dir: course || born,
    phase: Math.random() * 6.28,
    /** How bad the country was where it came at her: 0 to 1, and less than nothing until it has looked. See flight/tactics.js. */
    skill: -1,
    /** Which side of her it works from, and whether it comes round over or under. */
    hand: 0,
    high: 1,
    /** What is left of a slip sideways, which way, and of a roll. */
    slip: 0,
    slipWay: new THREE.Vector3(),
    rolling: 0,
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

  // Under way already, and one that has cast off from something has that thing's way on it.
  giveWings(g.userData, type === 'barge' ? cfg.speed : cfg.wing.push / cfg.wing.along);
  if (way) g.userData.vel.copy(way);

  world.add(g);
  foes.push(g);
  return g;
}

/**
 * A stinger to look at and nothing more: it is on no list and does nothing.
 * For the ones that are busy with somebody else. See scene/sights.js.
 * @returns {THREE.Group}
 */
export function stingerShape() {
  const g = new THREE.Group();
  buildStinger(g);
  return g;
}

/** @param {THREE.Group} g */
function buildStinger(g) {
  // Nose at -z, which is the way it flies and the way it shoots.
  g.add(new THREE.Mesh(stingerGeo.shell, foeMats.stingerShell));
  g.add(new THREE.Mesh(stingerGeo.frame, foeMats.stingerFrame));

  const eye = new THREE.Mesh(stingerGeo.eye, foeMats.stingerEye);
  eye.position.z = -1.42;
  g.add(eye);

  // Engines behind, so there is a back as well as a front.
  const flames = [];
  for (let s = -1; s <= 1; s += 2) {
    const flame = new THREE.Mesh(stingerGeo.flame, foeMats.stingerFlame);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(s * 0.56, 0.02, 2.05);
    g.add(flame);
    flames.push(flame);
  }

  g.userData = { eye, flames };
}

/**
 * FOUR ARMS REACHING FORWARD is the whole read: this one wants to take hold
 * of something. The claws point straight down the line of travel. Tipped
 * inward they read as a spider seen side on, and at any distance the hooks
 * were lost in the body's own outline.
 * @param {THREE.Group} g
 */
function buildGrabber(g) {
  g.add(new THREE.Mesh(grabberGeo.shell, foeMats.grabberShell));
  g.add(new THREE.Mesh(grabberGeo.frame, foeMats.grabberFrame));
  const claws = new THREE.Mesh(grabberGeo.claws, foeMats.claw);
  g.add(claws);

  // One big eye, looking straight down the line it is coming in on.
  const eye = new THREE.Mesh(grabberGeo.eye, foeMats.grabberEye);
  eye.position.z = -0.86;
  g.add(eye);

  g.userData = { claws: [claws], eye };
}

/** The parts of a barge that change, waiting for the next one to come along. */
const bargeRigs = [];

/** @param {number} chunks how many are in the heap */
function bargeRig(chunks) {
  const M = foeMats;
  const most = f => geos => Math.max(...ORE_KEYS.flatMap(k => geos[k].map(f)));
  const verts = most(g => g.attributes.position.count), corners = most(g => g.index.count);
  const stand = (geo, mat, back, wide) => {
    const pods = FOES.barge.pods;
    return clump(geo.attributes.position.count * pods.length, geo.index.count * pods.length, wide).userData.fill(
      pods.map((at, lot) => ({ geo, mats: [mat], lot, at: new THREE.Matrix4().makeTranslation(at.x, at.y, at.z + back) })));
  };
  return {
    // Two pieces of rubble go with each chunk.
    heapMesh: clump(chunks * (verts(rockGeos) + 2 * verts(bitGeos)), chunks * (corners(rockGeos) + 2 * corners(bitGeos)), 3, HEAP.top),
    engines: {
      lit: [stand(bargeGeo.engine, M.bargeShell, 0), stand(bargeGeo.core, M.bargeWeak, 0), stand(bargeGeo.flame, M.bargeFlame, 2.7, 4)],
      dead: stand(bargeGeo.dead, M.bargeShell, 0)
    }
  };
}

/**
 * The barge. See the note on its shape beside `bargeGeo`, and FOES.barge for
 * what it is for.
 * @param {THREE.Group} g
 */
function buildBarge(g) {
  const B = FOES.barge;
  const M = foeMats;
  const put = mesh => { g.add(mesh); return mesh; };
  put(new THREE.Mesh(bargeGeo.shell, M.bargeShell));
  put(new THREE.Mesh(bargeGeo.frame, M.bargeFrame));
  put(new THREE.Mesh(bargeGeo.cloth, M.bargeCloth));
  put(new THREE.Mesh(bargeGeo.windows, M.bargeWindow));

  /*
   * THE CARGO, ON SHOW. Real chunks, in the real stone, heaped above the
   * rim where they can be seen from any side: this is what she is being
   * offered. There is one for every chunk the barge will give up, and each
   * goes out of the heap as it goes over the side, with the rubble it lay in.
   */
  const heap = [], heapOre = [], lots = [];
  const count = B.cargoPerPod * (B.pods.length - 1) + B.cargoAtEnd;
  const spot = new THREE.Vector3(), turn = new THREE.Quaternion(), roll = new THREE.Euler(), size = new THREE.Vector3();
  const lay = (lot, ore, geos, x, y, z, s) => {
    roll.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    lots.push({
      geo: geos[(Math.random() * geos.length) | 0], mats: rockMats[ore], lot,
      at: new THREE.Matrix4().compose(spot.set(x, y, z), turn.setFromEuler(roll), size.setScalar(s))
    });
  };
  for (let i = 0; i < count; i++) {
    const ore = ORE_KEYS[(Math.random() * ORE_KEYS.length) | 0];
    const row = i % 2 ? 1 : -1;
    const along = HEAP.z + (((i >> 1) + 0.5) / Math.ceil(count / 2) - 0.5) * HEAP.length;
    lay(i, ore, rockGeos[ore], row * (0.95 + Math.random() * 0.25), HEAP.top + 0.55 + Math.random() * 0.2, along, 0.95 + Math.random() * 0.3);
    // Broken stuff packed in round it: against the wall, and down the middle.
    for (let k = 0; k < 2; k++) {
      lay(i, ore, bitGeos[ore], row * ((k ? 1.5 : 0.25) + Math.random() * 0.15), HEAP.top + Math.random() * 0.15,
        along + (k ? 0.75 : 0.9) + (Math.random() - 0.5) * 0.3, 0.3 + Math.random() * 0.14);
    }
    heap.push({ visible: true });
    heapOre.push(ore);
  }
  const rig = bargeRigs.pop() || bargeRig(count);
  const { heapMesh, engines } = rig;
  put(heapMesh.userData.fill(lots));

  /* ---------- the engines, all of them lit ---------- */
  for (const m of [...engines.lit, engines.dead]) put(m);
  for (let i = 0; i < B.pods.length; i++) {
    for (const m of engines.lit) m.userData.show(i, true);
    engines.dead.userData.show(i, false);
  }
  engines.dead.visible = false;
  const pods = B.pods.map(at => ({
    /** slugs it will still take */
    hp: B.podHits,
    /** which side it is on, for the list she takes when it goes */
    side: Math.sign(at.x),
    /** where it is in her frame, and in the world this frame */
    at: new THREE.Vector3(at.x, at.y, at.z),
    pos: new THREE.Vector3()
  }));

  /* ---------- the gun's eye, which lights before it fires ---------- */
  const T = B.turret;
  const eye = put(new THREE.Mesh(bargeGeo.eye, M.stingerEye));
  eye.position.set(T.x, T.y - 0.15, T.z - 0.35);

  // Handed on to the next one when this one goes. See `despawn`.
  g.addEventListener('removed', () => bargeRigs.push(rig));

  const armour = [];
  for (const a of B.armour) {
    armour.push({ r: a.r, at: new THREE.Vector3(a.x, a.y, a.z), pos: new THREE.Vector3() });
  }

  g.userData = {
    pods, armour, heap, heapOre, heapMesh, engines, eye,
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
 * An engine has been shot out: put its light out and leave a cinder in a
 * sprung claw, so the barge wears what has been done to it.
 * @param {THREE.Group} g @param {number} i which engine
 */
export function killBargePod(g, i) {
  const { lit, dead } = g.userData.engines;
  for (const m of lit) m.userData.show(i, false);
  dead.visible = true;
  dead.userData.show(i, true);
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
  u.heapMesh.userData.show(u.cargo, false);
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
 * A stinger's flames, by how hard it is burning: long with the boost in, and
 * next to nothing on the brakes.
 * @param {THREE.Group} g @param {number} burn as `flyOn` had it @param {number} dt
 */
export function setFoeBurn(g, burn, dt) {
  const flames = g.userData.flames;
  if (!flames || g.userData.kind !== 'stinger') return;
  const long = Math.max(0.25, 0.45 + burn * 0.9);
  for (let i = 0; i < flames.length; i++) {
    flames[i].scale.y += (long - flames[i].scale.y) * (1 - Math.exp(-12 * dt));
    flames[i].position.z = 1.575 + 0.475 * flames[i].scale.y;
  }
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
 * WHERE IT IS AND WHERE IT IS DRAWN ARE TWO THINGS, as with the mining beam.
 * `at` runs down the line of sight and is what hits, so the cross tells the
 * truth. The mesh leaves the mouth of the barrel and closes on that line.
 *
 * @param {number} x @param {number} y @param {number} z
 * @param {THREE.Vector3} [dir] unit direction, defaults to straight ahead
 * @param {THREE.Vector3} [mouth] where it is seen to leave from, defaults to where it starts
 */
export function spawnSlug(x, y, z, dir, mouth) {
  const m = takeProjectile(slugPool, slugGeo, slugMat, slugGlowGeo, slugGlowMat);
  const u = m.userData;

  u.prev.set(x, y, z);
  u.dir.copy(dir || FORWARD).normalize();
  u.travelled = 0;
  if (!u.at) { u.at = new THREE.Vector3(); u.mouth = new THREE.Vector3(); u.join = new THREE.Vector3(); }
  u.at.set(x, y, z);
  u.mouth.copy(mouth || u.at);
  u.join.copy(u.at).addScaledVector(u.dir, GUN.joinSight);
  drawSlug(m, 0);

  world.add(m);
  slugs.push(m);
  return m;
}

const _tip = new THREE.Vector3(), _tail = new THREE.Vector3();

/** A point on the way a slug is seen to go, `far` along: straight to the line of sight, then along it. */
function slugPath(u, far, out) {
  return far < GUN.joinSight
    ? out.lerpVectors(u.mouth, u.join, Math.max(0, far) / GUN.joinSight)
    : out.copy(u.join).addScaledVector(u.dir, far - GUN.joinSight);
}

/**
 * Put a slug where it is seen to be.
 *
 * It covers three units in a frame, so placed by its middle it was first seen
 * already clear of the gun. It is a streak from where it was to where it is,
 * so the first time it is drawn its tail is still in the barrel, and it is
 * never any of it behind the barrel.
 * @param {THREE.Object3D} m
 * @param {number} from how far it had gone when it was last drawn
 */
export function drawSlug(m, from) {
  const u = m.userData, half = GUN.laser.length / 2;
  slugPath(u, u.travelled + half, _tip);
  slugPath(u, from > 0 ? u.travelled - half : 0, _tail);
  m.position.addVectors(_tip, _tail).multiplyScalar(0.5);
  _tip.sub(_tail);
  const length = _tip.length();
  // The barrel geometry runs along y, so point its +y axis down the shot.
  m.quaternion.setFromUnitVectors(UP, _tip.divideScalar(length));
  m.scale.set(1, length / GUN.laser.length, 1);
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
  if (o.userData.shard) shardPool.push(o);
  else if (o.geometry === slugGeo) slugPool.push(o);
  else if (o.geometry === boltGeo) boltPool.push(o);
}

/** Empty every list. Used when a leg begins or ends. */
export function clearWorld() {
  const lists = [rocks, foes, bolts, slugs, shards];
  clearFx();
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    for (let j = 0; j < list.length; j++) despawn(list[j]);
    list.length = 0;
  }
}
