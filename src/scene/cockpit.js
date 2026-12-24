/**
 * The cockpit: a glass capsule in a brass rib cage, slung under the gas bag.
 *
 * This is a real object in the world, parented to the hull, not a screen
 * overlay. It parallaxes when the ship banks, it is lit by the same sun as
 * everything else, and the amber of the gas giant lands on the brass.
 *
 * The cabin SHOWS things and does nothing. The pilot flies looking dead ahead
 * at the flight console, with a workbench to the left and a repair rig to the
 * right, and none of it takes a key. It used to: Q and E swung the chair round
 * to a bench and a second key did the work there. That is a panel on the HUD
 * now, `ui/workshop.js`, for the reasons given at the top of that file, and
 * what the benches do instead is light up when the panel has something ready.
 *
 * It also wears the damage. Hull is the one number a child has to track, so it
 * is written across the canopy in cracks, across the coaming in warning lamps,
 * and in soot on the brass, not only on a gauge.
 *
 * The furniture is one model, built in Blender by models/cabin.py: the board,
 * the frames, the deck, the roof and the benches. What is made here is what
 * moves, what lights, and what has words on it.
 *
 * The group origin IS the pilot's eye, so every part below is positioned in eye
 * relative coordinates. Keep it in step with CAMERA.cockpit.offset.
 *
 * CONVENTION used throughout this file: an angle round the cabin is a yaw in
 * radians, POSITIVE TO THE LEFT, matching CAMERA.look and camera.js. A point at
 * angle a and radius r sits at (-sin a * r, y, -cos a * r).
 */

import * as THREE from 'three';
import { AIR, COCKPIT, CAMERA, LEG, NAV, ORE, ORE_KEYS, RECIPES, FLIGHT_WORK } from '../data.js';
import { nav } from '../flight/nav.js';
import { readGuide, distanceWords } from '../flight/guide.js';
import { FASTEST, kmh, onDial, squeeze } from '../flight/air.js';
import { ship } from './ship.js';
import { dress } from './surface.js';
import { modelPiece } from './models.js';
import { S, oreTotal } from '../state.js';
import { on } from '../bus.js';
import { workshopState, PATCH_ROW } from '../workshop-rows.js';
import { mulberry32 } from './sky/noise.js';

/** @type {THREE.Group} */
export let cockpit = null;

/** What is on the board and the benches. @type {THREE.Group} */
let fittings = null;

const DEG = Math.PI / 180;
const BN = COCKPIT.benches;
const MO = COCKPIT.motion;
const DM = COCKPIT.damage;

const MONO = '"Share Tech Mono", ui-monospace, monospace';
const STENCIL = '"Black Ops One", Impact, sans-serif';

/**
 * Motion that is decoration rather than information is switched off for the
 * players who asked for that. Kept up to date by `watchReducedMotion`.
 */
let reduceMotion = false;

/** Instruments that need per frame updates. */
const inst = {
  hullNeedle: null,
  holdNeedle: null,
  speedNeedle: null,
  climbNeedle: null,
  hullLamp: null,
  holdLamp: null,
  oreLamps: [],
  legBar: null,
  yoke: null,
  lever: null
};

/** The projected head up display. */
const hud = { canvas: null, ctx: null, tex: null, mesh: null, full: 1, lastText: '' };

/** The compass card, its dock pip and the height readout under it. */
const compass = { tape: null, tex: null, pip: null, readCtx: null, readTex: null, lastRead: null, glass: [] };

/**
 * The parts of the two benches that light up or move when the workshop has
 * work on. `slots` are the recipe moulds, one per recipe.
 */
const work = {
  /** @type {Array<{id:string, holder:THREE.Group, padMat:THREE.Material, ringMat:THREE.Material, baseY:number, flash:number}>} */
  slots: [],
  hopperMat: null,
  wheel: null,
  wheelSpin: 0,
  rigFlash: 0
};

/** Everything that shows battle damage. */
const dmg = {
  crackCtx: null,
  crackTex: null,
  crackMat: null,
  crackShell: null,
  stage: -1,
  lastFrac: -1,
  lamps: [],
  sparks: null,
  sparkVel: null,
  sparkLife: 0,
  sparkGap: 0,
  smoke: [],
  smokeTimer: 0,
  /** what soot settles on */
  sooted: []
};

/** Canvases that must be repainted once the display fonts have loaded. */
const repaints = [];

/** Seconds since the last updateCockpit, derived because the caller has no dt. */
let lastT = -1;

/* ============================================================
   SMALL GEOMETRY HELPERS
   ============================================================ */

/**
 * Place a vector on the arc in front of the pilot.
 * @param {THREE.Vector3} v out
 * @param {number} a angle in radians, positive to the left
 * @param {number} r radius from the eye
 * @param {number} y height relative to the eye
 * @returns {THREE.Vector3} v
 */
function arc(v, a, r, y) {
  return v.set(-Math.sin(a) * r, y, -Math.cos(a) * r);
}

/**
 * Turn an object so its local +z points straight back at the pilot's eye, which
 * sits at the cockpit group's origin. Anything flat placed with this reads dead
 * on, which is what a ten year old needs from a label or a gauge face.
 * @param {THREE.Object3D} obj already positioned in cockpit space
 */
function faceEye(obj) {
  const p = obj.position;
  const len = Math.hypot(p.x, p.y, p.z) || 1;
  const dx = -p.x / len, dy = -p.y / len, dz = -p.z / len;
  obj.rotation.set(
    -Math.asin(THREE.MathUtils.clamp(dy, -1, 1)),
    Math.atan2(dx, dz),
    0,
    'YXZ'
  );
}

/**
 * A canvas backed texture, sized for a panel of the given aspect.
 * @param {number} w pixels @param {number} h pixels
 * @returns {{canvas:HTMLCanvasElement, ctx:CanvasRenderingContext2D, tex:THREE.CanvasTexture}}
 */
function canvasTexture(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { canvas, ctx, tex };
}

/* ============================================================
   THE MODEL
   ============================================================ */

/** What the cabin is made of. The colour is in the model, all but the lamps'. */
const mats = {};

function makeMaterials() {
  const painted = (roughness, metalness, grain, bump, sky) => dress(
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness, metalness }),
    { grain, bump, sky });
  mats.brass = painted(0.46, 0.85, 'brushed', 0.05, 0.85);
  // Sprayed steel, so no grain. Nearly all of its shine is taken off as well: the
  // key lamp comes over her shoulder straight on to the fascia, and at full
  // strength its gleam covered the whole board and turned teal paint to cream.
  mats.enamel = dress(new THREE.MeshPhysicalMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.36, metalness: 0, specularIntensity: 0.25
  }), { sky: 0.15 });
  mats.iron = painted(0.62, 0.55, undefined, 0, 0.7);
  mats.wood = painted(0.7, 0, 'wood', 0.35, 0.45);
  mats.leather = painted(0.8, 0, 'cloth', 0.3, 0.4);
  mats.glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  // The brass goes black and the paint chars as the hull goes.
  dmg.sooted.push([mats.brass, 1], [mats.enamel, 0.8]);
}

/** The materials each part of the model is in. */
const MADE_OF = {
  cab: ['brass', 'enamel', 'iron', 'wood', 'leather', 'glow'],
  yoke: ['wood', 'brass'], lever: ['brass', 'wood'], boss: ['brass'], valve: ['iron', 'brass'],
  // The bare metal of each good. Its painted part is `lit`, in the recipe's colour.
  valve0: ['brass'], coil0: ['brass'], ballast0: ['iron']
};

/** A part of the cabin, brought down to life size. */
function piece(node) {
  const g = new THREE.Group();
  for (const m of MADE_OF[node]) g.add(new THREE.Mesh(modelPiece('cabin', node + '.' + m), mats[m]));
  g.scale.setScalar(1 / COCKPIT.modelScale);
  return g;
}

/** A part that is lit from here, in a material of its own. `size` is its size, for one modelled a unit big. */
function lit(node, material, size) {
  const m = new THREE.Mesh(modelPiece('cabin', node + '.lit'), material);
  m.scale.setScalar((size === undefined ? 1 : size) / COCKPIT.modelScale);
  return m;
}

/** Coloured glass with a lamp behind it. */
function lampGlass(colour, glow) {
  // Dark until it is lit. In this light a lens in its full colour looks on
  // when it is off, and a red one that looks on is a false alarm.
  return dress(new THREE.MeshStandardMaterial({
    color: new THREE.Color(colour).multiplyScalar(0.22), emissive: glow === undefined ? colour : glow, emissiveIntensity: 0, roughness: 0.16, metalness: 0
  }), { sky: 0.7 });
}

const OUT = new THREE.Vector3(0, 0, 1);

/**
 * Fit a lamp to the fascia, facing square out of it.
 * @param {number} a yaw in radians, positive to the left
 * @param {number} y how high
 * @param {number} proud how far it stands off
 */
function seat(lamp, a, y, proud) {
  const [tr, ty] = COCKPIT.board.top, [fr, fy] = COCKPIT.board.foot;
  const run = Math.hypot(fr - tr, fy - ty), inward = (fy - ty) / run, up = (tr - fr) / run;
  const r = tr + (fr - tr) * (y - ty) / (fy - ty);
  arc(lamp.position, a, r + inward * proud, y + up * proud);
  lamp.quaternion.setFromUnitVectors(OUT, new THREE.Vector3(-Math.sin(a) * inward, up, -Math.cos(a) * inward));
  cockpit.add(lamp);
  return lamp;
}

/* ============================================================
   BUILD
   ============================================================ */

/**
 * Build the whole cabin. Call once, after the ship exists.
 * @returns {THREE.Group}
 */
export function buildCockpit() {
  cockpit = new THREE.Group();
  cockpit.position.set(
    CAMERA.cockpit.offset.x,
    CAMERA.cockpit.offset.y,
    CAMERA.cockpit.offset.z
  );

  makeMaterials();
  buildCapsule();
  // All of it that stands still, one mesh to a material.
  cockpit.add(piece('cab'));
  const shell = cockpit.children.length;
  buildConsole();
  buildHud();
  buildCompass();
  buildBenches();
  buildDamage();

  // Everything on the board and the benches, together, so it can be left out
  // from far enough off that nobody could see it. See `setFittings`.
  fittings = new THREE.Group();
  fittings.add(...cockpit.children.slice(shell));
  cockpit.add(fittings);

  // Without this the console is a black silhouette against a bright sky,
  // which is exactly what we do not want.
  const cabinLight = new THREE.PointLight(0xffc98a, 0.5, 2.1, 2);
  cabinLight.position.set(0, 0.10, -0.10);
  cockpit.add(cabinLight);

  wire();

  // The display fonts arrive over the network, so anything drawn at boot is
  // drawn in a fallback face. Paint it again once the real ones land.
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { for (let i = 0; i < repaints.length; i++) repaints[i](); });
  }

  ship.add(cockpit);
  return cockpit;
}

/* ---------- the glass capsule ---------- */

/**
 * The cabin shell.
 *
 * THE CAB IS SLUNG UNDER THE GAS BAG. That one fact decides the whole shape:
 * there is a roof over the pilot's head, not sky, because seven tonnes of
 * envelope is sitting on top of them. Glass wraps the front, the sides and
 * well below the floor line, which is where a hauler pilot actually needs to
 * see, and stops at the roof line. Look up and you get the deckhead, the
 * hanging rails, and the belly of the bag through the roof lights.
 */
function buildCapsule() {
  const R = COCKPIT.capsuleRadius;
  const G = COCKPIT.glazing;

  // Glass from a little above the eye line all the way down under the floor.
  // thetaStart is measured from straight up, so starting at roofAngle leaves
  // the crown of the sphere open for the roof to fill.
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(R, 28, 18, 0, Math.PI * 2, G.roofAngle, G.sweep),
    new THREE.MeshPhysicalMaterial({
      color: COCKPIT.glassColour,
      transparent: true,
      opacity: COCKPIT.glassOpacity,
      roughness: 0.06,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  cockpit.add(glass);

  buildOuterSkin(R, G);
}

/** The lining behind the pilot, for outside views only. @type {THREE.Mesh} */
let backWall = null;

/**
 * The cabin as it is seen from OUTSIDE.
 *
 * Everything above was built to be sat in. The deckhead is drawn on its
 * inside face only, the glass is five parts in a hundred of a tint so as not
 * to dim the world, and under the deck there is nothing at all, because from
 * the seat there is nothing there to see. That was fine while the cabin was
 * switched off whenever the camera left it. Drawn from the chase seat it was
 * a brass cage with no roof, no belly and no glass in it.
 *
 * So it gets an outer skin, and every piece of it is drawn on its OUTSIDE
 * face only. From outside it is a pod with a plated roof, a plated belly, a
 * solid back where it meets the gondola, and glass that looks like glass.
 * From the pilot's seat every one of those faces is turned away and is not
 * drawn at all, so the view out is exactly what it was.
 *
 * @param {number} R the capsule's radius
 * @param {{roofAngle:number, sweep:number}} G where the glazing runs
 */
function buildOuterSkin(R, G) {
  const O = COCKPIT.outer;
  const out = R * O.standoff;
  const plate = dress(new THREE.MeshStandardMaterial({
    color: O.plateColour, roughness: 0.6, metalness: 0.25
  }));
  const belly = dress(new THREE.MeshStandardMaterial({
    color: O.bellyColour, roughness: 0.6, metalness: 0.25
  }));

  // How far down the sphere the deck sits, as an angle from straight up.
  const deckAngle = Math.acos(Math.max(-1, Math.min(1, COCKPIT.deckY / R)));
  // Outside faces only, so none of this can put a shadow in the cabin.
  const skin = mesh => { mesh.castShadow = mesh.receiveShadow = true; cockpit.add(mesh); };

  // The roof, over the deckhead.
  skin(new THREE.Mesh(
    new THREE.SphereGeometry(out, 24, 8, 0, Math.PI * 2, 0, G.roofAngle), plate));

  // The belly, from the deck down and closed underneath.
  skin(new THREE.Mesh(
    new THREE.SphereGeometry(out, 24, 8, 0, Math.PI * 2, deckAngle, Math.PI - deckAngle), belly));

  // The back, between the two, either side of dead astern, where the cabin
  // meets the gondola. On a sphere built this way a quarter turn is astern.
  const half = O.backHalfDeg * DEG;
  skin(new THREE.Mesh(
    new THREE.SphereGeometry(out, 12, 8, Math.PI / 2 - half, half * 2, G.roofAngle, deckAngle - G.roofAngle),
    plate));

  // The inside of that back wall. Without it, someone looking in at the front
  // sees past the pilot into the hull, whose plates are drawn from outside
  // only, and out at the sky. Put away when the pilot is the one looking.
  backWall = new THREE.Mesh(
    new THREE.SphereGeometry(R * 0.99, 14, 4, Math.PI / 2 - half, half * 2, G.roofAngle, deckAngle - G.roofAngle),
    dress(new THREE.MeshStandardMaterial({ color: O.liningColour, roughness: 0.85, metalness: 0.05, side: THREE.BackSide })));
  backWall.visible = false;
  cockpit.add(backWall);

  // And glass in the windows that can be seen to be glass.
  cockpit.add(new THREE.Mesh(
    new THREE.SphereGeometry(out * 0.998, 28, 10, Math.PI / 2 + half, Math.PI * 2 - half * 2, G.roofAngle, deckAngle - G.roofAngle),
    new THREE.MeshPhysicalMaterial({
      color: O.glassColour, transparent: true, opacity: O.glassOpacity,
      roughness: 0.08, metalness: 0.1, depthWrite: false
    })));
}

/* ---------- the pilot station ---------- */

function buildConsole() {
  const spread = COCKPIT.consoleSpreadDeg * DEG;
  const B = COCKPIT.board;

  // Four gauges, standing proud of the board either side of centre so the
  // forward view stays clear. Angles are positive to the left, so the hull
  // gauge takes +spread. Left to right the order is the same as the flat
  // dials in the corner, so there is one arrangement to learn.
  inst.hullNeedle = addDial(spread, 'HULL', 0xe0503c, 'hull');
  inst.holdNeedle = addDial(-spread, 'HOLD', 0x7fd1a6, 'hold');

  // The speedo's scale is derived rather than written down, so tuning the top
  // speed in data.js repaints the face instead of making it a lie. Full ahead
  // is not the end of it: past that is what a wind can give her.
  const SD = COCKPIT.speedDial;
  inst.speedNeedle = addDial(
    spread * SD.angleScale, 'SPEED', SD.colour, 'speed',
    {
      labels: [String(kmh(LEG.forwardSpeed)), String(kmh(LEG.forwardSpeed * FASTEST))],
      radiusScale: SD.radiusScale,
      lift: SD.lift
    }
  );

  // And the climb gauge is the speedo's opposite number, outboard of the hull.
  const CD = COCKPIT.climbDial;
  inst.climbNeedle = addDial(
    spread * CD.angleScale, 'CLIMB', CD.colour, 'climb',
    { radiusScale: CD.radiusScale, lift: CD.lift }
  );

  // Hull and hold each have a lamp of their own, under their pair of dials.
  const side = B.sideLampDeg * DEG;
  inst.hullLamp = seat(lit('lens', lampGlass(0xc4342b), B.sideLamp), side, B.sideLampY, 0);
  inst.holdLamp = seat(lit('lens', lampGlass(0xe8a23a), B.sideLamp), -side, B.sideLampY, 0);

  // Three ore lamps on the centre panel, one per ore type.
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const lamp = lit('lens', lampGlass(ORE[ORE_KEYS[i]].col), B.oreLamp);
    seat(lamp, (i - (ORE_KEYS.length - 1) / 2) * COCKPIT.oreLampSpreadDeg * DEG, B.oreY, 0);
    inst.oreLamps.push(lamp);
  }

  // How far along the leg she is: a glass tube under the ore lamps that fills.
  const [tr, ty] = B.top, [fr, fy] = B.foot;
  const barZ = -(tr + (fr - tr) * (B.barY - ty) / (fy - ty) - 0.012);
  const tube = r => new THREE.CylinderGeometry(r, r, 1, 12, 1, true).rotateZ(Math.PI / 2);
  const glass = new THREE.Mesh(tube(0.0066), dress(new THREE.MeshStandardMaterial({
    color: 0x000000, roughness: 0.08, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false
  }), { sky: 1.6 }));
  glass.scale.x = B.barWidth;
  glass.position.set(0, B.barY, barZ);
  cockpit.add(glass);

  inst.legBar = new THREE.Mesh(
    tube(0.0050),
    new THREE.MeshStandardMaterial({
      color: 0x7fd1a6, emissive: 0x7fd1a6, emissiveIntensity: 0.9, roughness: 0.3
    })
  );
  inst.legBar.position.set(-B.barWidth / 2, B.barY, barZ);
  inst.legBar.scale.x = 0.001;
  cockpit.add(inst.legBar);

  // Her wheel. Small, and set low, so it sits under the board rather than
  // filling the bottom of the screen.
  const yoke = piece('yoke');
  yoke.position.set(0, COCKPIT.deckY + 0.18, -0.348);
  yoke.rotation.x = Math.PI / 2 + 0.20;
  cockpit.add(yoke);
  inst.yoke = yoke;

  // The throttle, which follows how fast she is going. On the shelf, square
  // to it, half way from the back of it to the front.
  const a = -45.5 * DEG, er = B.edge[0] + 0.008, ey = B.edge[1] + 0.007;
  const quadrant = new THREE.Group();
  arc(quadrant.position, a, (fr + er) / 2, (fy + 0.002 + ey) / 2 + 0.004);
  quadrant.rotation.set(Math.atan2(fy + 0.002 - ey, fr - er), a, 0, 'YXZ');
  cockpit.add(quadrant);
  inst.lever = piece('lever');
  quadrant.add(inst.lever);
}

/**
 * A gauge standing on a short barrel, its face turned dead on to the eye.
 *
 * The face is a real drawn dial: a scale, tick marks, numerals and a danger
 * arc. A sphere with a stick through it is not a gauge, and a child reads a
 * clock face faster than they read anything else on the ship.
 *
 * @param {number} angle radians on the console arc, positive to the left
 * @param {string} caption stencil label under the spindle
 * @param {number} colour needle colour
 * @param {string} faceKey key into COCKPIT.dialFaces
 * @param {{labels?:string[], radiusScale?:number, lift?:number}} [opts]
 *   labels fill in any mark the face leaves null. radiusScale sizes the whole
 *   instrument, for a secondary gauge that should not shout as loud as the two
 *   the run depends on. lift raises it up the console face.
 * @returns {THREE.Object3D} the needle pivot, rotated about its own z
 */
function addDial(angle, caption, colour, faceKey, opts) {
  const o = opts || {};
  const labels = o.labels;
  const cr = COCKPIT.consoleRadius;
  const tilt = COCKPIT.consoleTilt;
  const RD = COCKPIT.dialRadius * (o.radiusScale === undefined ? 1 : o.radiusScale);
  const lift = o.lift || 0;
  const v = new THREE.Vector3();

  // Stand the gauge 45 mm off the panel face along the panel's own normal.
  // That normal is (sin t sin a, cos t, sin t cos a) for a panel placed on the
  // arc and leaned back by t, so the offset just pulls the radius in a little
  // and lifts the height, which is all `arc` needs.
  const OUT = 0.045;
  const g = new THREE.Group();
  g.position.copy(arc(v, angle,
    cr - Math.sin(tilt) * OUT,
    COCKPIT.consoleY + Math.cos(tilt) * OUT + lift));
  faceEye(g);
  cockpit.add(g);

  const { ctx, tex } = canvasTexture(512, 512);
  const paint = () => drawDialFace(ctx, caption, faceKey, labels);
  paint();
  repaints.push(() => { paint(); tex.needsUpdate = true; });

  const face = new THREE.Mesh(
    new THREE.CircleGeometry(RD, 40),
    new THREE.MeshStandardMaterial({
      map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35,
      roughness: 0.7, metalness: 0
    })
  );
  // At the bottom of the bezel, so there is a depth to it.
  face.position.z = -0.0035;
  g.add(face);

  // Rotating this about its own z swings the needle across the drawn face.
  const pivot = new THREE.Object3D();
  pivot.position.z = 0.0005;
  g.add(pivot);
  pivot.add(lit('needle', new THREE.MeshStandardMaterial({
    color: colour, emissive: colour, emissiveIntensity: 0.75, roughness: 0.4
  }), RD * 0.82));

  const boss = piece('boss');
  boss.position.z = 0.0015;
  g.add(boss);

  // The glass over it, a little domed. It adds the sky it reflects and takes
  // nothing away, so it can never make a gauge harder to read.
  const bow = 2.4;
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(RD * bow, 24, 4, 0, Math.PI * 2, 0, Math.asin(1 / bow)).rotateX(Math.PI / 2),
    dialGlass || (dialGlass = skyOnly(dress(new THREE.MeshStandardMaterial({
      color: 0x000000, roughness: 0.06, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false
    }), { sky: 1.1 }))));
  glass.position.z = 0.0035 - RD * Math.sqrt(bow * bow - 1);
  g.add(glass);

  return pivot;
}

/** The glass every dial shares. */
let dialGlass = null;

/**
 * Leave the lamps out of what a glass reflects, and keep the sky. Each lamp in
 * the cabin put a white hot dot on every dial, brighter than the needle.
 */
function skyOnly(mat) {
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>',
      'reflectedLight.directSpecular = vec3(0.0);\n#include <lights_fragment_maps>');
  };
  return mat;
}

/**
 * Paint a gauge face: scale arc, ticks, numerals and a caption.
 *
 * The needle sweeps COCKPIT.needleSweep either side of straight up, empty at
 * the lower left and full at the lower right, so the drawn scale has to run the
 * same way. For a value v the needle sits at sweep - 2*sweep*v.
 *
 * The bands and numerals come from COCKPIT.dialFaces rather than from a flag,
 * so adding an instrument is a table entry instead of another branch here.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {string} caption
 * @param {string} faceKey key into COCKPIT.dialFaces
 * @param {string[]} [labels] fills in any mark whose label is null, in order
 */
function drawDialFace(g, caption, faceKey, labels) {
  // Drawn at twice the size its numbers are in, so it is sharp up close.
  g.setTransform(2, 0, 0, 2, 0, 0);
  const C = 128, R = 116;
  const sweep = COCKPIT.needleSweep * DEG;

  /** Canvas point for a value along the scale, at a given radius. */
  const at = (v, r) => {
    const phi = sweep - 2 * sweep * v;
    return [C - Math.sin(phi) * r, C - Math.cos(phi) * r];
  };
  /** Canvas angle for a value, for arc(). Canvas angles run clockwise from +x. */
  const ang = v => {
    const phi = sweep - 2 * sweep * v;
    return Math.atan2(-Math.cos(phi), -Math.sin(phi));
  };

  g.clearRect(0, 0, 256, 256);

  const bg = g.createRadialGradient(C - 30, C - 40, 8, C, C, R);
  bg.addColorStop(0, '#39434a');
  bg.addColorStop(0.65, '#171d21');
  bg.addColorStop(1, '#0b0e10');
  g.fillStyle = bg;
  g.beginPath(); g.arc(C, C, R, 0, Math.PI * 2); g.fill();

  const face = COCKPIT.dialFaces[faceKey] || COCKPIT.dialFaces.hull;

  // Coloured band on the scale, so the bad end of the gauge is bad on sight.
  g.lineWidth = 13;
  g.lineCap = 'butt';
  for (let i = 0; i < face.bands.length; i++) {
    const [from, to, colour] = face.bands[i];
    g.strokeStyle = colour;
    g.beginPath(); g.arc(C, C, R - 20, ang(from), ang(to)); g.stroke();
  }

  // Ticks. Twenty minor, five major.
  for (let i = 0; i <= 20; i++) {
    const v = i / 20;
    const major = i % 5 === 0;
    const a = at(v, R - 10);
    const b = at(v, R - (major ? 32 : 22));
    g.strokeStyle = major ? '#f0e2bd' : 'rgba(240,226,189,0.55)';
    g.lineWidth = major ? 5 : 2.5;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
  }

  // Numerals sit inside the ticks.
  g.fillStyle = '#e9e2d2';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 22px ' + MONO;
  // A null label is one the caller supplies, for a scale that reads off a
  // tuning number rather than off the table.
  let supplied = 0;
  for (let i = 0; i < face.marks.length; i++) {
    // The two end ones go past the ends of the scale, where no needle reaches.
    const end = face.marks[i][0] === 0 ? 1 : face.marks[i][0] === 1 ? -1 : 0;
    const p = end ? [C - end * Math.sin(142 * DEG) * 84, C - Math.cos(142 * DEG) * 84]
      : at(face.marks[i][0], R - 52);
    const label = face.marks[i][1] === null
      ? String((labels && labels[supplied++]) || '')
      : face.marks[i][1];
    g.fillText(label, p[0], p[1]);
  }

  // Caption below the spindle, and a maker's line under it.
  g.font = '600 25px ' + STENCIL;
  g.fillStyle = '#d9b545';
  g.fillText(caption, C, C + 42);
  g.font = '600 9px ' + MONO;
  g.fillStyle = 'rgba(160,152,136,0.85)';
  g.fillText('ORDO DEEP No 7', C, C + 92);

  // The bezel's shadow, all round and heavier under the top of it.
  const sh = g.createRadialGradient(C, C + 7, R - 22, C, C + 3, R + 8);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.75)');
  g.fillStyle = sh;
  g.beginPath(); g.arc(C, C, 128, 0, Math.PI * 2); g.fill();

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
}

/* ============================================================
   PROJECTED HUD
   ============================================================ */

/**
 * A glass projection floating just inside the canopy, showing where you are
 * going, how far is left to run, and whether to climb or dive for it. With no
 * course set it says so, and names the nearest dock instead. Drawn to a canvas and laid on the glass by
 * `glassMaterial`, which has the why of how it is blended.
 */
function buildHud() {
  const { canvas, ctx, tex } = canvasTexture(512, 128);

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(COCKPIT.hud.width, COCKPIT.hud.height),
    glassMaterial({ map: tex })
  );
  mesh.position.set(0, COCKPIT.hud.y, COCKPIT.hud.z);
  mesh.rotation.x = COCKPIT.hud.tilt;
  mesh.renderOrder = 10;
  cockpit.add(mesh);

  hud.canvas = canvas;
  hud.ctx = ctx;
  hud.tex = tex;
  hud.mesh = mesh;
  hud.full = mesh.material.opacity;
  updateHud(null);
  repaints.push(() => { hud.lastText = ''; updateHud(null); });
}

/**
 * Repaint the projection.
 * @param {typeof guide} to   what she is steering for, or the nearest dock
 * @param {string} range      how far off that is, in words
 * @param {string} climb      what to do about her height, or nothing
 * @param {number} progress   0 to 1 of the way there
 */
function drawHud(to, range, climb, progress) {
  const g = hud.ctx;
  if (!g) return;

  g.clearRect(0, 0, 512, 128);

  // A breath of dark behind the writing. It is pale green and so, half the
  // time, is the cloud behind it.
  g.shadowBlur = 0;
  g.fillStyle = GLASS_BACK;
  g.beginPath(); g.roundRect(10, 8, 492, to.bound ? 112 : 92, 10); g.fill();
  shade(g, 5);

  const GLASS = GLASS_GREEN, DIM = 'rgba(178,246,212,0.85)';

  /*
   * SMALL. This is a readout, not a headline.
   *
   * It was set at 38 and filled the middle of the glass, which is the one
   * place a pilot has to be able to see through: a name in letters that size
   * competes with the drifter behind it. Cut to two thirds, and the labels
   * with it, so the whole plate reads as etched into the canopy rather than
   * projected onto it.
   */
  g.font = '600 15px ' + MONO;
  g.fillStyle = DIM;
  g.textBaseline = 'alphabetic';
  const by = to.bound && to.mark !== to.name;
  g.fillText(!to.flying ? 'MOORED AT' : by ? 'FOR ' + to.name.toUpperCase() : to.bound ? 'DESTINATION' : 'NO COURSE SET', 50, 30);

  // The lamp by it, lit only when there is somewhere she is bound for.
  g.beginPath();
  g.arc(30, 24, 7, 0, Math.PI * 2);
  g.fillStyle = GLASS;
  if (to.bound) g.fill();
  g.beginPath();
  g.arc(30, 24, 11, 0, Math.PI * 2);
  g.strokeStyle = DIM;
  g.lineWidth = 1.5;
  g.stroke();

  g.font = '400 25px ' + STENCIL;
  g.fillStyle = GLASS;
  g.fillText(to.flying && !to.bound ? 'OPEN SKY' : (by ? to.mark : to.name).toUpperCase(), 48, 60);

  if (to.flying) {
    // How far, or with no course which dock is nearest, right aligned.
    g.textAlign = 'right';
    g.font = '600 15px ' + MONO;
    g.fillStyle = DIM;
    g.fillText(to.bound ? 'TO RUN' : 'NEAREST DOCK', 490, 30);
    g.font = '400 25px ' + STENCIL;
    g.fillStyle = GLASS;
    g.fillText(to.bound ? range : to.name.toUpperCase(), 490, 60);

    // Up or down. Amber, because it is the one thing here that is asking her
    // to do something, and nothing if she is at the right height already.
    g.font = '600 20px ' + MONO;
    const wide = climb ? g.measureText(climb).width : 0;
    if (climb) {
      if (to.lit) {
        // Lit up solid. Flying on level she will miss the place altogether.
        g.shadowBlur = 0;
        g.fillStyle = '#ffd36b';
        g.fillRect(490 - wide - 8, 67, wide + 16, 25);
        g.fillStyle = '#1b1406';
        g.fillText(climb, 490, 86);
        shade(g, 5);
      } else {
        g.fillStyle = '#ffd36b';
        g.fillText(climb, 490, 86);
      }
    }
    if (!to.bound) {
      g.fillStyle = GLASS;
      g.fillText(range, 490 - (climb ? wide + 22 : 0), 86);
    }
    g.textAlign = 'left';
  }

  // Progress rule along the bottom.
  if (to.bound) {
    g.fillStyle = 'rgba(143,240,189,0.45)';
    g.fillRect(30, 104, 452, 3);
    g.fillStyle = GLASS;
    g.fillRect(30, 102, Math.max(2, 452 * progress), 7);
  }

  hud.tex.needsUpdate = true;
}

/**
 * Repaint the projection only when the words would actually change.
 * A canvas upload every frame is the kind of thing that quietly costs you
 * ten frames a second on a phone.
 *
 * HOW FAR THE DOCK IS, not how much ground is left to cover. It counts UP when
 * she turns away from it: a destination readout on a ship that can go anywhere
 * has to be able to tell her that she is making things worse.
 *
 * @param {import('../flight/leg.js').Leg|null} leg
 */
function updateHud(leg) {
  if (!hud.ctx) return;
  // With the dock itself coming up in the glass, the plate stands back from it.
  const back = leg && leg.away ? Math.max(0.3, Math.min(1, (leg.nearGap - 90) / 200)) : 1;
  hud.mesh.material.opacity = hud.full * back;
  // The compass goes altogether, being right across the foot of the place.
  const card = leg && leg.away ? Math.max(0, Math.min(1, (leg.nearGap - 200) / 200)) : 1;
  for (const m of compass.glass) m.mat.opacity = m.full * card;
  const to = readGuide(leg);
  // Shown the way by a wind, it says what the mark ahead of her is, as the
  // mark has no name on it in here.
  const by = to.bound && to.mark !== to.name;
  const range = distanceWords(to.markGap), climb = to.words;
  const text = (to.flying ? to.bound ? 'C' : 'O' : 'M') + to.name + (by ? to.mark : '') + '|' + range + '|' + climb + (to.lit ? '!' : '');
  if (text === hud.lastText) return;
  hud.lastText = text;
  drawHud(to, range, climb, legProgress(leg));
}

/** How much of the way to her course she has made, 0 to 1, and nought with none. */
function legProgress(leg) {
  return leg && leg.dest && leg.startToGo > 0 ? Math.max(0, Math.min(1, 1 - leg.toGo / leg.startToGo)) : 0;
}

/* ============================================================
   THE COMPASS ON THE GLASS
   ============================================================ */

const GLASS_GREEN = '#8ff0bd';
const GLASS_DIM = 'rgba(143,240,189,0.62)';
const GLASS_BACK = 'rgba(6,20,16,0.34)';

/** A soft dark edge to whatever is drawn next, so it stands off a pale cloud. */
function shade(g, blur) {
  g.shadowColor = 'rgba(10,26,20,0.85)';
  g.shadowBlur = blur;
}

/**
 * Writing on the glass: never occluded, never fogged.
 *
 * It was added to the sky, as light would be, and the sky is a bright one. Over
 * a cloud in the sun, green light added to nearly white is white: the letters
 * lost their colour, then went over the top and glowed until they had filled
 * in. So it is laid over the sky, a little under full, with a dark edge.
 */
function glassMaterial(opts) {
  return new THREE.MeshBasicMaterial(Object.assign({
    color: new THREE.Color().setScalar(COCKPIT.hud.glow),
    transparent: true,
    depthWrite: false,
    depthTest: false,
    fog: false
  }, opts));
}

/**
 * The compass strip, the dock pip and the height readout.
 *
 * The card is a full turn painted once into a texture that repeats, and the
 * strip shows a third of it. Turning the ship slides the texture, which is a
 * number in a uniform, so the instrument that changes every single frame of a
 * turn costs nothing to keep true.
 */
function buildCompass() {
  const K = COCKPIT.compass;

  const card = canvasTexture(K.card.w, K.card.h);
  card.tex.wrapS = THREE.RepeatWrapping;
  card.tex.repeat.x = NAV.compassSpan / 360;
  const paint = () => drawCompassCard(card.ctx, K.card.w, K.card.h);
  paint();
  repaints.push(() => { paint(); card.tex.needsUpdate = true; });
  compass.tex = card.tex;

  const tape = new THREE.Mesh(
    new THREE.PlaneGeometry(K.width, K.height),
    glassMaterial({ map: card.tex })
  );
  tape.position.set(0, K.y, COCKPIT.hud.z);
  tape.rotation.x = COCKPIT.hud.tilt;
  tape.renderOrder = 10;
  cockpit.add(tape);
  compass.tape = tape;

  // The line she reads against. Everything else on the strip moves; this is
  // the one thing that does not.
  // A notch on the top edge, not a bar down the whole strip: a bar sits
  // straight through whatever letter she happens to be heading for.
  const lubber = new THREE.Mesh(
    new THREE.PlaneGeometry(K.lubberWidth, K.height * 0.34),
    glassMaterial({ color: 0xe6fff2 })
  );
  lubber.position.set(0, K.height * 0.58, 0.001);
  lubber.renderOrder = 10;
  tape.add(lubber);

  // Where the dock lies. A triangle on the lower edge of the card, pointing
  // up at the bearing, which lies over on its side when the dock is off the
  // end of the strip and so always says which way to come round.
  const s = K.pipSize;
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -s / 2, -s * 0.45, 0, s / 2, -s * 0.45, 0, 0, s * 0.45, 0
  ]), 3));
  const pip = new THREE.Mesh(tri, glassMaterial({ color: 0x8ff0bd, side: THREE.DoubleSide }));
  pip.position.set(0, -K.height / 2 - s * 0.5, 0.001);
  pip.renderOrder = 10;
  tape.add(pip);
  compass.pip = pip;

  const read = canvasTexture(K.read.w, K.read.h);
  compass.readCtx = read.ctx;
  compass.readTex = read.tex;
  const readout = new THREE.Mesh(
    new THREE.PlaneGeometry(K.readWidth, K.readHeight),
    glassMaterial({ map: read.tex })
  );
  readout.position.set(0, -K.height / 2 - s - K.readHeight / 2 - 0.004, 0);
  readout.renderOrder = 10;
  tape.add(readout);
  for (const m of [tape, lubber, pip, readout]) compass.glass.push({ mat: m.material, full: m.material.opacity });
  repaints.push(() => { compass.lastRead = null; updateCompass(false); });

  updateCompass(false);
}

/**
 * Paint the whole card, once round.
 * @param {CanvasRenderingContext2D} g @param {number} W @param {number} H
 */
function drawCompassCard(g, W, H) {
  g.clearRect(0, 0, W, H);
  // The same breath of dark as the plate above has, for the same reason.
  g.fillStyle = GLASS_BACK;
  g.fillRect(0, 0, W, H);
  shade(g, 8);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';

  const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
  for (let d = 0; d < 360; d += 10) {
    const x = d / 360 * W;
    const major = d % 30 === 0;
    g.fillStyle = major ? GLASS_GREEN : GLASS_DIM;
    const tall = major ? 26 : 14;
    g.fillRect(x - (major ? 3 : 1.5), H - tall, major ? 6 : 3, tall);
    if (!major) continue;

    // Big, because the whole strip is a hand's width of glass and a numeral
    // has to survive being drawn a dozen pixels high.
    const card = names[d];
    g.font = card ? '600 56px ' + STENCIL : '600 40px ' + MONO;
    g.fillStyle = card ? GLASS_GREEN : GLASS_DIM;
    const label = card || (d < 100 ? '0' : '') + d;
    g.fillText(label, x, 56);
    // North sits on the join, half of it at each end of the canvas, so it is
    // drawn at both and the repeat puts the two halves back together.
    if (d === 0) {
      g.fillRect(W - 3, H - tall, 6, tall);
      g.fillText(label, W, 56);
    }
  }
  g.textAlign = 'left';
}

/**
 * Slide the card, move the pip and reprint the height if it has changed.
 * @param {boolean} flying false at the mooring, where there is no rate of climb
 */
function updateCompass(flying) {
  if (!compass.tex) return;
  const K = COCKPIT.compass;
  const span = NAV.compassSpan * DEG;

  // Centre of the strip on her heading.
  compass.tex.offset.x = nav.heading / (Math.PI * 2) - compass.tex.repeat.x / 2;

  const half = span * 0.47;
  // Nothing to point at with no course set, so nothing points.
  compass.pip.visible = flying && nav.hasDest;
  const off = Math.max(-half, Math.min(half, nav.dockOff));
  compass.pip.position.x = off / span * K.width;
  compass.pip.rotation.z = nav.dockOff > half ? -Math.PI / 2
    : (nav.dockOff < -half ? Math.PI / 2 : 0);

  const climb = flying ? nav.climb : 0;
  const alt = Math.round(nav.altitude / NAV.altitudeStep) * NAV.altitudeStep;
  const text = 'HEIGHT ' + alt + ' m'
    + (climb > NAV.climbDeadband ? ' \u25B2' : (climb < -NAV.climbDeadband ? ' \u25BC' : ''));
  if (text === compass.lastRead) return;
  compass.lastRead = text;

  const g = compass.readCtx;
  if (!g) return;
  g.clearRect(0, 0, K.read.w, K.read.h);
  g.shadowBlur = 0;
  g.fillStyle = GLASS_BACK;
  g.beginPath(); g.roundRect(18, 4, K.read.w - 36, K.read.h - 8, 8); g.fill();
  shade(g, 5);
  g.font = '600 26px ' + MONO;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = GLASS_GREEN;
  g.fillText(text, K.read.w / 2, K.read.h / 2 + 1);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  compass.readTex.needsUpdate = true;
}

/* ============================================================
   THE WORKBENCH AND THE REPAIR RIG
   ============================================================ */

/**
 * The two benches either side of the pilot.
 *
 * SET DRESSING, and on purpose. The work used to be done here, with the chair
 * swung round and a lit board over each bench, and it moved to the workshop
 * panel because a child could not get at it. The furniture stayed. It is what
 * makes the cabin a place somebody works in, and it still tells the truth:
 * `updateBenches` lights it from the same rows the panel draws.
 */
function buildBenches() {
  buildMoulds(benchAt(BN.craftYaw * DEG));
  buildRepairRig(benchAt(BN.repairYaw * DEG));

  /*
   * NO SIGNS. There were two stencilled plates on the coaming, one pointing
   * at each bench, from when a bench was a seat she turned to. Relabelled
   * BUILD CARGO and PATCH HULL they were a pair of labels stuck on the
   * windscreen sill, saying what the workshop chip on the HUD already says,
   * and they looked like labels and not like part of a ship. The benches
   * light up on their own when there is work for them, which is enough.
   */
}

/**
 * Where a bench stands. The bench is in the model: this is for what is on it.
 * @param {number} yaw radians, positive to the left
 * @returns {THREE.Group} with the bench's top surface at benchThickness / 2
 */
function benchAt(yaw) {
  const bench = new THREE.Group();
  arc(bench.position, yaw, BN.benchRadius, BN.benchY);
  bench.rotation.y = yaw;
  cockpit.add(bench);
  return bench;
}

/**
 * Three moulds on the workbench, one per recipe, each holding the good it
 * beats out, in that good's colour. One whose recipe can be built right now
 * stands lit and raised, so a glance left says the same thing the workshop
 * panel does.
 */
function buildMoulds(bench) {
  const ringGeo = new THREE.TorusGeometry(BN.mouldRadius * 1.02, 0.0016, 6, 28).rotateX(Math.PI / 2);
  // Everything on the bench is stacked from its top surface.
  const baseY = BN.benchThickness * 0.5;

  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    const col = BN.goodColour[r.id] || 0xc9a227;

    const holder = new THREE.Group();
    holder.position.set((i - (RECIPES.length - 1) / 2) * BN.slotOffsetX, baseY, 0);
    bench.add(holder);

    const padMat = dress(new THREE.MeshStandardMaterial({
      color: col, vertexColors: true, emissive: col, emissiveIntensity: 0, roughness: 0.4, metalness: 0.55
    }), { sky: 0.9 });
    const pad = new THREE.Group();
    pad.add(lit(r.id + '0', padMat), piece(r.id + '0'));
    pad.position.y = 0.0025;
    pad.rotation.y = 0.5;
    holder.add(pad);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xc9a227, emissive: 0xc9a227, emissiveIntensity: 0, roughness: 0.4, metalness: 0.8
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.003;
    holder.add(ring);

    work.slots.push({ id: r.id, holder, padMat, ringMat, baseY, flash: 0 });
  }
}

/** What lights and turns on the repair bench: the ore in its hopper, and the valve wheel. */
function buildRepairRig(bench) {
  // In the colour of the ore a patch is beaten out of. Lights when one would work.
  const ore = ORE[FLIGHT_WORK.patch.ore];
  const oreCol = ore ? ore.col : ORE[ORE_KEYS[0]].col;
  work.hopperMat = dress(new THREE.MeshStandardMaterial({
    color: oreCol, vertexColors: true, emissive: oreCol, emissiveIntensity: 0, roughness: 0.4, metalness: 0.4
  }));
  const charge = lit('charge', work.hopperMat);
  charge.position.fromArray(BN.hopperAt);
  bench.add(charge);

  // A valve wheel that spins a turn every time a patch goes on.
  const wheel = piece('valve');
  wheel.position.fromArray(BN.valveAt);
  wheel.rotation.x = Math.PI / 2;
  bench.add(wheel);
  work.wheel = wheel;
}

/* ============================================================
   BATTLE DAMAGE
   ============================================================ */

function buildDamage() {
  buildCracks();

  /* ---------- warning lamp bank ---------- */

  const step = DM.lampSpreadDeg / (DM.lampCount - 1);
  for (let i = 0; i < DM.lampCount; i++) {
    const a = (i - (DM.lampCount - 1) / 2) * step * DEG;
    dmg.lamps.push(seat(lit('lens', lampGlass(0x6a2418, 0xff4a2c), DM.lampSize), a, DM.lampY, 0.007));
  }

  /* ---------- sparks off the panel ---------- */

  const pos = new Float32Array(DM.sparkCount * 3);
  dmg.sparkVel = new Float32Array(DM.sparkCount * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dmg.sparks = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffd8a0, size: DM.sparkSize, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  }));
  dmg.sparks.frustumCulled = false;
  dmg.sparks.visible = false;
  cockpit.add(dmg.sparks);

  /* ---------- smoke past the canopy ---------- */

  const smokeTex = smokeTexture();
  for (let i = 0; i < DM.smokeCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: smokeTex, transparent: true, opacity: 0, depthWrite: false, fog: false
    });
    const s = new THREE.Sprite(mat);
    s.visible = false;
    cockpit.add(s);
    dmg.smoke.push(s);
  }
}

/** Soft grey blob, shared by every smoke puff. */
function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  rg.addColorStop(0, 'rgba(40,36,34,0.85)');
  rg.addColorStop(0.5, 'rgba(60,52,46,0.42)');
  rg.addColorStop(1, 'rgba(70,60,52,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------- the cracked canopy ---------- */

/*
 * Cracked GLASS, which is to say hairlines.
 *
 * Read COCKPIT.damage in data.js first: it says what was wrong with the web
 * this replaced and gives the reason for every number used below. In short:
 *
 *   The shell covers only the glass a crack can be on, and its canvas is laid
 *   out at one scale both ways, so a pixel of canvas is very nearly a pixel of
 *   screen and a line is the same width whichever way it runs.
 *
 *   A crack is GROWN, once, at build, from a fixed seed: a line that wanders,
 *   forks into thinner and shorter children, and is tied to its neighbours by
 *   short breaks across near the strike. Every point on it remembers how far
 *   it is from the strike, so a stage of damage is drawn by stopping at a
 *   distance, and the same cracks lengthen as the hull goes.
 *
 *   A crack belongs to its pane. Each site is drawn through a clip the shape
 *   of the pane it is in, so nothing is ever painted across a brass frame or
 *   up onto the roof, and nothing can stray into the glass she aims through.
 */

/** Canvas pixels to a degree of glass. The same across and down, by design. */
const CRACK_PPD = DM.crackCanvas.w / DM.crackSpanDeg;
/** Polar angle of the top edge of the shell, degrees: the roof line. */
const CRACK_TOP_DEG = COCKPIT.glazing.roofAngle / DEG;

/**
 * Canvas x for a yaw in degrees, positive to the left like every other angle
 * in this file. The shell is seen from inside, so the canvas is mirrored: more
 * x is further LEFT on the screen.
 */
function crackX(yawDeg) { return (0.5 + yawDeg / DM.crackSpanDeg) * DM.crackCanvas.w; }

/** Canvas y for a pitch in degrees, positive up. Eye level is 90 from straight up. */
function crackY(pitchDeg) { return (90 - pitchDeg - CRACK_TOP_DEG) * CRACK_PPD; }

/**
 * One line of a fracture.
 * @typedef {Object} CrackLine
 * @property {Float32Array} pts  x, y, d for each point: canvas pixels, and how
 *                               far that point is from the strike along the glass
 * @property {number} n          points in it
 * @property {number} width      canvas pixels at its root
 * @property {boolean} taper     thins toward its tip, in thirds
 * @property {boolean} glints    long enough to be worth catching the light
 */

/**
 * @typedef {Object} CrackSite
 * @property {number} reach  canvas pixels its longest crack runs
 * @property {number[]} clip x, y, w, h of the pane it is in
 * @property {CrackLine[]} lines
 * @property {Float32Array} chip  x, y pairs round the chipped core
 */

/** @type {CrackSite[]} grown once in buildCracks, only ever read after that */
const crackSites = [];

/** The eraser for the clear cone, made once. */
let crackHole = null;

function buildCracks() {
  // The forward arc of the glazed band and no more. `phi` is three's own
  // angle round the sphere: 3*PI/2 is dead ahead and it grows to the left, so
  // u = 0.5 on the canvas is straight down the nose. The band starts at the
  // roof line, which keeps the whole shell off the deckhead, and is as tall
  // as the canvas makes it at the same scale it has across.
  const W = DM.crackCanvas.w, H = DM.crackCanvas.h;
  const span = DM.crackSpanDeg * DEG;
  const { ctx, tex } = canvasTexture(W, H);
  dmg.crackCtx = ctx;
  dmg.crackTex = tex;
  // Normal blending, not additive. COCKPIT.damage.crackInk says why.
  dmg.crackMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.BackSide
  });
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(
      DM.crackRadius, 28, 14,
      Math.PI * 1.5 - span / 2, span,
      COCKPIT.glazing.roofAngle, span * H / W
    ),
    dmg.crackMat
  );
  shell.renderOrder = 6;
  shell.visible = false;
  dmg.crackShell = shell;
  cockpit.add(shell);

  for (let i = 0; i < DM.crackSites.length; i++) crackSites.push(growSite(DM.crackSites[i], i));

  if (ctx) {
    const r0 = DM.clearConeDeg * CRACK_PPD;
    const r1 = (DM.clearConeDeg + DM.clearConeFadeDeg) * CRACK_PPD;
    crackHole = ctx.createRadialGradient(crackX(0), crackY(0), r0, crackX(0), crackY(0), r1);
    crackHole.addColorStop(0, 'rgba(0,0,0,1)');
    crackHole.addColorStop(1, 'rgba(0,0,0,0)');
  }
}

/**
 * Grow every crack of one impact, out to its full reach.
 *
 * Seeded per site, so each one is a different break and none of them ever
 * changes. This is the only place the dice are rolled.
 *
 * @param {{yaw:number, pitch:number, reach:number}} site degrees
 * @param {number} index
 * @returns {CrackSite}
 */
function growSite(site, index) {
  const F = DM.fracture;
  const rnd = mulberry32(DM.crackSeed + index * 7919);
  const pick = pair => pair[0] + rnd() * (pair[1] - pair[0]);

  const cx = crackX(site.yaw), cy = crackY(site.pitch);
  const reach = site.reach * CRACK_PPD;
  const lines = [];

  /* The pane this strike is in. Frame members stand every `step` degrees,
     half a step off dead ahead, so the pane is the step that contains it. */
  const step = 360 / COCKPIT.meridians;
  const lo = Math.floor((site.yaw - step / 2) / step) * step + step / 2;
  const x0 = crackX(lo + DM.paneMarginDeg), x1 = crackX(lo + step - DM.paneMarginDeg);
  const y0 = DM.headerMarginDeg * CRACK_PPD, y1 = crackY(DM.crackFloorDeg);
  const clip = [x0, y0, x1 - x0, y1 - y0];

  /* ---------- the spokes, and everything that forks off them ---------- */

  const spokes = Math.round(pick(F.spokes));
  const turn = rnd() * Math.PI * 2;
  const mains = [];
  for (let i = 0; i < spokes; i++) {
    const a = turn + (i + (rnd() - 0.5) * F.spokeJitter) * (Math.PI * 2 / spokes);
    mains.push(growLine(lines, rnd, pick, cx, cy, a, reach * pick(F.spokeLength), F.width, 0, 0));
  }

  /* ---------- breaks across, between neighbouring spokes ---------- */

  for (let r = 0; r < F.linkRings.length; r++) {
    const ring = F.linkRings[r];
    for (let i = 0; i < spokes; i++) {
      // Rolled whether or not it is used, so one ring's luck does not shift
      // every roll after it.
      const chance = rnd(), at = ring[0] + rnd() * (ring[1] - ring[0]), skew = 0.8 + rnd() * 0.4;
      const bow = (rnd() - 0.5) * 0.3;
      if (chance > ring[2]) continue;
      const a = pointAlong(mains[i], reach * at, _linkA);
      const b = pointAlong(mains[(i + 1) % spokes], reach * at * skew, _linkB);
      if (!a || !b) continue;
      // Three points: both ends, and a middle pushed off the straight line so
      // the break is not ruled.
      const d = reach * at * Math.max(1, skew);
      const mx = (a.x + b.x) / 2 + (b.y - a.y) * bow, my = (a.y + b.y) / 2 - (b.x - a.x) * bow;
      lines.push({
        pts: new Float32Array([a.x, a.y, d, mx, my, d, b.x, b.y, d]),
        n: 3, width: F.linkWidth, taper: false, glints: false
      });
    }
  }

  /* ---------- the strike: a few short broken arcs round a chipped core ---------- */

  const arcs = Math.round(pick(F.arcs));
  for (let i = 0; i < arcs; i++) {
    const rad = pick(F.arcRadiusDeg) * CRACK_PPD;
    const from = rnd() * Math.PI * 2;
    const sweep = pick(F.arcSweepDeg) * DEG;
    const n = 5;
    const pts = new Float32Array(n * 3);
    for (let j = 0; j < n; j++) {
      const a = from + sweep * j / (n - 1);
      const rr = rad * (0.93 + rnd() * 0.14);
      pts[j * 3] = cx + Math.cos(a) * rr;
      pts[j * 3 + 1] = cy + Math.sin(a) * rr;
      pts[j * 3 + 2] = rad;
    }
    lines.push({ pts, n, width: F.arcWidth, taper: false, glints: false });
  }

  const chipR = pick(F.chipRadiusDeg) * CRACK_PPD;
  const chip = new Float32Array(F.chipPoints * 2);
  for (let i = 0; i < F.chipPoints; i++) {
    const a = turn + i * Math.PI * 2 / F.chipPoints;
    const rr = chipR * (0.6 + rnd() * 0.8);
    chip[i * 2] = cx + Math.cos(a) * rr;
    chip[i * 2 + 1] = cy + Math.sin(a) * rr;
  }

  return { reach, clip, lines, chip };
}

const _linkA = { x: 0, y: 0 }, _linkB = { x: 0, y: 0 };

/**
 * One crack: walk outward a step at a time, wandering, and now and then throw
 * a child off to one side. The children are grown the same way, thinner and
 * shorter, which is all a branching crack is.
 *
 * @param {CrackLine[]} lines every line grown is pushed here
 * @param {function():number} rnd
 * @param {function(number[]):number} pick a roll between a [least, most] pair
 * @param {number} x @param {number} y where it starts
 * @param {number} heading radians
 * @param {number} length canvas pixels
 * @param {number} width canvas pixels at the root
 * @param {number} depth 0 for a spoke, 1 for its children, and so on
 * @param {number} d0 distance from the strike at its root
 * @returns {CrackLine}
 */
function growLine(lines, rnd, pick, x, y, heading, length, width, depth, d0) {
  const F = DM.fracture;
  const step = F.stepDeg * CRACK_PPD;
  // The shortest step is three quarters of one, so this is always room enough.
  const room = Math.ceil(length / (step * 0.75)) + 2;
  const pts = new Float32Array(room * 3);
  pts[0] = x; pts[1] = y; pts[2] = d0;

  let n = 1, run = 0, a = heading;
  while (run < length - 0.5 && n < room) {
    const s = Math.min(length - run, step * (0.75 + rnd() * 0.5));
    a += (rnd() - 0.5) * F.wander;
    if (rnd() < F.kinkChance) a += (rnd() < 0.5 ? -1 : 1) * pick(F.kink);
    x += Math.cos(a) * s;
    y += Math.sin(a) * s;
    run += s;
    pts[n * 3] = x; pts[n * 3 + 1] = y; pts[n * 3 + 2] = d0 + run;
    n++;

    // Not from the very root, where the strike mark is, nor from the last of
    // it, where there is no crack left to fork from.
    if (depth < F.depth && run > step && run < length * 0.85 && rnd() < F.branchChance) {
      const side = rnd() < 0.5 ? -1 : 1;
      growLine(lines, rnd, pick, x, y,
        a + side * pick(F.branchAngle),
        (length - run) * pick(F.branchLength),
        width * F.branchWidth, depth + 1, d0 + run);
    }
  }

  const line = { pts, n, width, taper: true, glints: depth < 2 };
  lines.push(line);
  return line;
}

/**
 * The point a given distance along a spoke from the strike.
 * @param {CrackLine} line @param {number} d canvas pixels from the strike
 * @param {{x:number,y:number}} out
 * @returns {{x:number,y:number}|null} null when the spoke does not run that far
 */
function pointAlong(line, d, out) {
  const p = line.pts;
  for (let i = 1; i < line.n; i++) {
    const d0 = p[(i - 1) * 3 + 2], d1 = p[i * 3 + 2];
    if (d > d1) continue;
    const k = d1 > d0 ? (d - d0) / (d1 - d0) : 0;
    out.x = p[(i - 1) * 3] + (p[i * 3] - p[(i - 1) * 3]) * k;
    out.y = p[(i - 1) * 3 + 1] + (p[i * 3 + 1] - p[(i - 1) * 3 + 1]) * k;
    return out;
  }
  return null;
}

/**
 * Stroke one line as far as `limit` from the strike, shifted by (ox, oy).
 *
 * In thirds, each thinner than the last, when the line tapers. The thirds are
 * cut from the WHOLE line and not from the part showing, so a stretch of crack
 * stays the width it was when the crack grows on past it.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {CrackLine} line
 * @param {number} limit canvas pixels from the strike
 * @param {number} ox @param {number} oy
 */
function strokeLine(g, line, limit, ox, oy) {
  const p = line.pts;
  let last = 0;
  while (last + 1 < line.n && p[(last + 1) * 3 + 2] <= limit) last++;
  if (last < 1) return;

  const parts = line.taper ? DM.fracture.taper.length : 1;
  for (let c = 0; c < parts; c++) {
    const i0 = Math.floor((line.n - 1) * c / parts);
    const i1 = Math.min(last, Math.floor((line.n - 1) * (c + 1) / parts));
    if (i1 <= i0) continue;
    g.lineWidth = line.width * (line.taper ? DM.fracture.taper[c] : 1);
    g.beginPath();
    g.moveTo(p[i0 * 3] + ox, p[i0 * 3 + 1] + oy);
    for (let i = i0 + 1; i <= i1; i++) g.lineTo(p[i * 3] + ox, p[i * 3 + 1] + oy);
    g.stroke();
  }
}

/**
 * Lay the glint over the stretches of a line that lie near the catching angle.
 * @param {CanvasRenderingContext2D} g
 * @param {CrackLine} line
 * @param {number} limit canvas pixels from the strike
 */
function glintLine(g, line, limit) {
  const K = DM.crackInk;
  const p = line.pts;
  const want = K.glintAngleDeg * DEG, spread = K.glintSpreadDeg * DEG;
  const parts = DM.fracture.taper.length;
  for (let i = 1; i < line.n && p[i * 3 + 2] <= limit; i++) {
    const dx = p[i * 3] - p[(i - 1) * 3], dy = p[i * 3 + 1] - p[(i - 1) * 3 + 1];
    // A crack has no direction, so fold the angle onto half a turn.
    let off = Math.abs(Math.atan2(dy, dx) - want) % Math.PI;
    if (off > Math.PI / 2) off = Math.PI - off;
    if (off > spread) continue;
    const third = Math.min(parts - 1, Math.floor((i - 1) * parts / Math.max(1, line.n - 1)));
    g.lineWidth = line.width * DM.fracture.taper[third] + K.glintGain;
    g.beginPath();
    g.moveTo(p[(i - 1) * 3], p[(i - 1) * 3 + 1]);
    g.lineTo(p[i * 3], p[i * 3 + 1]);
    g.stroke();
  }
}

/**
 * Repaint the canopy for a damage stage. Called only when the stage changes,
 * which is a handful of times a leg.
 *
 * Site `i` appears at stage `i + 1`, part grown, and has run its full reach by
 * the last stage. Nothing here rolls a die: the cracks were grown at build, so
 * a stage is always the same picture and a repair always clears the same glass.
 *
 * @param {number} stage 0 to DM.stages.length
 */
function drawCracks(stage) {
  const g = dmg.crackCtx;
  if (!g) return;
  const K = DM.crackInk;
  const last = DM.stages.length;
  g.clearRect(0, 0, DM.crackCanvas.w, DM.crackCanvas.h);

  g.lineCap = 'butt';
  g.lineJoin = 'round';

  for (let s = 0; s < crackSites.length && s < stage; s++) {
    const site = crackSites[s];
    const born = s + 1;
    const grown = born >= last ? 1
      : DM.crackFirstReach + (1 - DM.crackFirstReach) * (stage - born) / (last - born);
    const limit = site.reach * grown;

    g.save();
    g.beginPath();
    g.rect(site.clip[0], site.clip[1], site.clip[2], site.clip[3]);
    g.clip();

    // The hair of shadow first, off to one side, then the fracture over it.
    g.strokeStyle = K.edge;
    for (let i = 0; i < site.lines.length; i++) {
      strokeLine(g, site.lines[i], limit, K.edgeOffset[0], K.edgeOffset[1]);
    }
    g.strokeStyle = K.body;
    for (let i = 0; i < site.lines.length; i++) strokeLine(g, site.lines[i], limit, 0, 0);

    g.strokeStyle = K.glint;
    for (let i = 0; i < site.lines.length; i++) {
      if (site.lines[i].glints) glintLine(g, site.lines[i], limit);
    }

    // The chipped core, where the glass has actually gone.
    const c = site.chip;
    g.beginPath();
    g.moveTo(c[0], c[1]);
    for (let i = 2; i < c.length; i += 2) g.lineTo(c[i], c[i + 1]);
    g.closePath();
    g.fillStyle = K.chip;
    g.fill();
    g.lineWidth = DM.fracture.arcWidth;
    g.strokeStyle = K.body;
    g.stroke();

    g.restore();
  }

  // Nothing across the glass she aims through, whatever the sites say.
  if (crackHole && stage > 0) {
    const r = (DM.clearConeDeg + DM.clearConeFadeDeg) * CRACK_PPD;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = crackHole;
    g.fillRect(crackX(0) - r, crackY(0) - r, r * 2, r * 2);
    g.globalCompositeOperation = 'source-over';
  }

  dmg.crackTex.needsUpdate = true;
}

/**
 * Push a hull fraction through everything that shows damage.
 *
 * Idempotent, and derived only from the fraction, so a repair anywhere in the
 * game cleans the cabin up without any bookkeeping of its own.
 * @param {number} frac 0 to 1
 */
function applyDamage(frac) {
  const stages = DM.stages.length;
  let stage = 0;
  for (let i = 0; i < stages; i++) if (frac <= DM.stages[i]) stage = i + 1;

  if (stage !== dmg.stage) {
    dmg.stage = stage;
    drawCracks(stage);
  }

  // Sound glass is not drawn at all, rather than drawn empty. Cracked glass is
  // most of its full strength from the first stage: see crackOpacityFirst.
  dmg.crackShell.visible = stage > 0;
  dmg.crackMat.opacity = stage > 0
    ? DM.crackOpacityFirst + (DM.crackOpacity - DM.crackOpacityFirst)
      * (stages > 1 ? (stage - 1) / (stages - 1) : 1)
    : 0;

  // Soot. The brass goes black and the paint goes charred, in step with the hull.
  const soot = (1 - frac) * DM.scorchMax;
  for (const [mat, share] of dmg.sooted) mat.color.setScalar(1 - soot * share);

  // A lamp bank that fills up as the hull empties, read left to right.
  const lit = Math.round((1 - frac) * DM.lampCount);
  for (let i = 0; i < dmg.lamps.length; i++) {
    dmg.lamps[i].userData.lit = i < lit;
  }
}

/** Throw a handful of sparks off the console. */
function fireSparks() {
  if (reduceMotion || !dmg.sparks) return;
  const pos = dmg.sparks.geometry.attributes.position.array;
  const vel = dmg.sparkVel;
  // Break out of a random panel each time, so it is never the same fault twice.
  const a = (Math.random() - 0.5) * COCKPIT.consoleSpreadDeg * 2 * DEG;
  const ox = -Math.sin(a) * (COCKPIT.consoleRadius - 0.03);
  const oz = -Math.cos(a) * (COCKPIT.consoleRadius - 0.03);
  const oy = COCKPIT.consoleY + 0.05;

  for (let i = 0; i < DM.sparkCount; i++) {
    pos[i * 3] = ox;
    pos[i * 3 + 1] = oy;
    pos[i * 3 + 2] = oz;
    vel[i * 3] = (Math.random() - 0.5) * DM.sparkSpeed;
    vel[i * 3 + 1] = Math.random() * DM.sparkSpeed;
    vel[i * 3 + 2] = (Math.random() - 0.5) * DM.sparkSpeed * 0.6 + 0.15;
  }
  dmg.sparks.geometry.attributes.position.needsUpdate = true;
  dmg.sparkLife = DM.sparkLife;
  dmg.sparks.visible = true;
}

/** @param {number} dt */
function stepDamageFx(dt) {
  /* sparks */
  if (dmg.sparkLife > 0) {
    dmg.sparkLife -= dt;
    const pos = dmg.sparks.geometry.attributes.position.array;
    const vel = dmg.sparkVel;
    for (let i = 0; i < DM.sparkCount; i++) {
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      vel[i * 3 + 1] -= DM.sparkGravity * dt;
    }
    dmg.sparks.geometry.attributes.position.needsUpdate = true;
    dmg.sparks.material.opacity = Math.max(0, dmg.sparkLife / DM.sparkLife);
    if (dmg.sparkLife <= 0) dmg.sparks.visible = false;
  }

  // A badly hurt ship sparks on its own, which is the loudest possible warning.
  if (dmg.stage >= DM.stages.length) {
    dmg.sparkGap -= dt;
    if (dmg.sparkGap <= 0) { fireSparks(); dmg.sparkGap = DM.sparkIdleGap; }
  }

  /* smoke */
  if (reduceMotion) return;
  const smoking = dmg.stage >= DM.smokeFromStage;
  if (smoking) {
    dmg.smokeTimer -= dt;
    if (dmg.smokeTimer <= 0) {
      dmg.smokeTimer = DM.smokeGapMin + Math.random() * DM.smokeGapJitter;
      for (let i = 0; i < dmg.smoke.length; i++) {
        const s = dmg.smoke[i];
        if (s.visible) continue;
        s.visible = true;
        // Born out to one side or the other and never down the middle, for
        // the same reason no crack is: she has to see what is coming.
        const side = DM.smokeSideMin + Math.random() * (DM.smokeSideMax - DM.smokeSideMin);
        s.position.set(
          Math.random() < 0.5 ? -side : side,
          DM.smokeLowY + Math.random() * (DM.smokeHighY - DM.smokeLowY),
          DM.smokeStartZ
        );
        break;
      }
    }
  }

  const span = DM.smokeEndZ - DM.smokeStartZ;
  for (let i = 0; i < dmg.smoke.length; i++) {
    const s = dmg.smoke[i];
    if (!s.visible) continue;
    s.position.z += DM.smokeSpeed * dt;
    const k = (s.position.z - DM.smokeStartZ) / span;
    if (k >= 1) { s.visible = false; continue; }
    const size = DM.smokeSize * (0.35 + k * 1.5);
    s.scale.set(size, size, 1);
    s.material.opacity = Math.min(1, k * 4) * (1 - k) * 0.85;
  }
}

/* ============================================================
   PER FRAME
   ============================================================ */

/**
 * Drive the instruments, the benches and the damage.
 *
 * Cheap by design: a handful of rotations and material writes, no geometry
 * churn and no allocation. Canvases are repainted only when their words change.
 *
 * @param {number} t elapsed seconds
 * @param {{t:number,dist:number}|null} leg
 * @param {number} vx lateral velocity, for the yoke
 * @param {number} [speedFrac] speed over the ground as a share of full ahead,
 *   which in a wind is more than one, for the speedo. Passed in by the simulation that owns it rather than imported
 *   back, which would make a cycle of it. Absent reads as stopped.
 */
export function updateCockpit(t, leg, vx, speedFrac) {
  if (!cockpit) return;

  // The caller has no delta to give us, so derive one. Clamped for the same
  // reason the main loop clamps: a backgrounded tab must not teleport anything.
  const dt = lastT < 0 ? 0 : Math.min(0.05, Math.max(0, t - lastT));
  lastT = t;

  // Nothing in here does anything but draw, so a cabin that is not being
  // drawn has nothing to do. That was not always safe to say: the benches
  // used to BE the mid flight economy, and bailing out here meant a player in
  // the chase camera could not craft or patch for a whole leg. The work is on
  // the HUD now and does not care which camera is up.
  if (!cockpit.visible) return;

  const sweep = COCKPIT.needleSweep * DEG;
  const blink = 0.5 + 0.5 * Math.sin(t * MO.lampBlinkRate);

  const hullFrac = S.hullMax > 0 ? Math.max(0, Math.min(1, S.hull / S.hullMax)) : 0;
  const holdFrac = S.hold > 0 ? Math.max(0, Math.min(1, oreTotal() / S.hold)) : 0;

  // Airspeed comes from the simulation that owns it rather than being worked
  // out again here, so the needle can never disagree with the ship.
  const speed = Math.max(0, Math.min(1, speedFrac || 0));

  // The deep has hold of the cabin. The cabin moves and the eye does not, so
  // she shakes round the pilot and what they are aiming at stays put.
  const grip = leg && leg.deep && !reduceMotion ? squeeze(leg.pressure) * AIR.shake : 0;
  const rest = CAMERA.cockpit.offset;
  cockpit.position.set(
    rest.x + Math.sin(t * AIR.shakeRate) * grip,
    rest.y + Math.sin(t * AIR.shakeRate * 1.37 + 1) * grip,
    rest.z
  );

  inst.hullNeedle.rotation.z = sweep - hullFrac * sweep * 2;
  inst.holdNeedle.rotation.z = sweep - holdFrac * sweep * 2;
  inst.speedNeedle.rotation.z = sweep - onDial(speedFrac) * sweep * 2;

  // Straight up is level. Moored, there is no rate of climb to show, whatever
  // the last leg left behind.
  const climb = leg ? Math.max(-1, Math.min(1, nav.climb / NAV.climbFull)) : 0;
  inst.climbNeedle.rotation.z = -climb * sweep;

  // Warning lamps. Steady glow when warning, urgent blink when critical.
  let hullGlow = 0;
  if (hullFrac <= COCKPIT.hullCriticalAt) hullGlow = 0.4 + blink * 2.4;
  else if (hullFrac <= COCKPIT.hullWarnAt) hullGlow = 0.5 + blink * 0.5;
  inst.hullLamp.material.emissiveIntensity = hullGlow;

  inst.holdLamp.material.emissiveIntensity =
    holdFrac >= 1 ? 0.5 + blink * 1.8 : (holdFrac >= COCKPIT.holdWarnAt ? 0.7 : 0);

  // Ore lamps glow in proportion to how much of that ore is aboard.
  for (let i = 0; i < inst.oreLamps.length; i++) {
    const share = S.ore[ORE_KEYS[i]] / Math.max(1, S.hold);
    inst.oreLamps[i].material.emissiveIntensity = 0.2 + Math.min(1.6, share * 5);
  }

  // Leg progress.
  const prog = Math.max(0.001, legProgress(leg));
  const bar = COCKPIT.board.barWidth;
  inst.legBar.scale.x = prog * bar;
  inst.legBar.position.x = (prog - 1) * bar / 2;

  // The wheel turns with the steering and the throttle stands where the speed
  // is. Small, but it sells the ship as a machine.
  inst.yoke.rotation.y = -vx * 0.014;
  inst.lever.rotation.x = 0.6 - speed * 1.2;

  updateHud(leg);
  updateCompass(!!leg);

  if (Math.abs(hullFrac - dmg.lastFrac) > 0.004) {
    dmg.lastFrac = hullFrac;
    applyDamage(hullFrac);
  }
  for (let i = 0; i < dmg.lamps.length; i++) {
    const on = dmg.lamps[i].userData.lit;
    dmg.lamps[i].material.emissiveIntensity =
      on ? (hullFrac <= COCKPIT.hullCriticalAt ? 0.6 + blink * 2.2 : 1.5) : 0.02;
  }
  stepDamageFx(dt);

  updateBenches(dt, t, leg);
}

/**
 * Light the benches from what the workshop can do right now.
 *
 * The same rows the panel draws, asked for through `workshopState`, which
 * hands back what it already worked out unless something has changed. So a
 * mould is lit in the frame its row lights, and neither can be lit alone.
 *
 * @param {number} dt @param {number} t @param {{t:number}|null} leg
 */
function updateBenches(dt, t, leg) {
  const flying = !!leg && S.mode === 'flight';
  const ws = workshopState();
  const canPatch = flying && ws.ready[PATCH_ROW] === true;

  // The moulds: every recipe that can be built stands lit and raised, and the
  // one that has just been struck flares.
  for (let i = 0; i < work.slots.length; i++) {
    const slot = work.slots[i];
    if (slot.flash > 0) slot.flash = Math.max(0, slot.flash - dt * MO.flashDecay);
    const on = flying && ws.ready[slot.id] === true;
    slot.padMat.emissiveIntensity = (on ? BN.mouldGlow : BN.mouldIdle) + slot.flash * BN.flashGain;
    slot.ringMat.emissiveIntensity = on ? BN.mouldRingGlow : 0;
    const bob = reduceMotion ? 0 : Math.sin(t * BN.mouldBobRate) * BN.mouldBobAmp;
    slot.holder.position.y = slot.baseY + (on ? BN.mouldLift + bob : 0);
  }

  // The hopper lights when a patch would work, and the wheel unwinds after one.
  if (work.rigFlash > 0) work.rigFlash = Math.max(0, work.rigFlash - dt * MO.flashDecay);
  work.hopperMat.emissiveIntensity =
    (canPatch ? BN.hopperGlow : BN.hopperIdle) + work.rigFlash * BN.flashGain;
  if (work.wheelSpin > 0) {
    const step = Math.min(work.wheelSpin, dt * BN.wheelSpinRate);
    work.wheel.rotation.z += step;
    work.wheelSpin -= step;
  }
}

/* ============================================================
   WIRING
   ============================================================ */

/**
 * The cabin listens and never acts. It has no keys of its own any more: the
 * work is done from the workshop panel, and all the cabin does is show it.
 */
function wire() {
  // A hit throws sparks off the panel wherever it landed on the hull.
  on('ship:damage', () => { if (S.mode === 'flight') fireSparks(); });

  // Anything that changes the hull re-derives the whole cabin next frame.
  on('ship:heal', () => { dmg.lastFrac = -1; });
  on('leg:start', () => { dmg.lastFrac = -1; });

  // The bench answers the panel: the mould that was struck flares, and a
  // patch spins the valve wheel a turn. Only while the cabin is being drawn,
  // or the flare would sit waiting and go off late when the view came back.
  on('ui:craft', p => {
    if (!cockpit.visible || !p || p.where !== 'flight') return;
    for (let i = 0; i < work.slots.length; i++) {
      if (work.slots[i].id === p.id) work.slots[i].flash = 1;
    }
  });
  on('ship:patch', () => {
    dmg.lastFrac = -1;
    if (!cockpit.visible) return;
    work.rigFlash = 1;
    if (!reduceMotion) work.wheelSpin = Math.PI * 2;
  });

  watchReducedMotion();
}

/**
 * Follow the player's reduced motion setting, rather than reading it once.
 *
 * It can be changed without reloading, and a game that only looked at boot is
 * ignoring the request. Turning it on also clears away whatever was already
 * in the air: the smoke only moves while the setting is off, so a puff caught
 * mid flight would otherwise hang in front of the glass for the rest of the leg.
 */
function watchReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => {
    reduceMotion = e.matches;
    if (!reduceMotion) return;
    for (let i = 0; i < dmg.smoke.length; i++) dmg.smoke[i].visible = false;
    if (dmg.sparks) dmg.sparks.visible = false;
    dmg.sparkLife = 0;
    work.wheelSpin = 0;
  });
}

/**
 * Draw the dials, the wheel and the benches, or leave them out.
 *
 * From the far view they are a few hundred pixels behind glass and cost fifty
 * odd calls to the graphics card. The pod itself, its frames and its glass
 * stay, because without them she is a bag over a box. So does the lamp: take
 * a light away and every program in the game is built again.
 * @param {boolean} v
 */
export function setFittings(v) {
  if (fittings) fittings.visible = v;
}

/** Show or hide the whole cabin. @param {boolean} v */
export function setCockpitVisible(v) {
  if (cockpit) cockpit.visible = v;
}

/**
 * Say whether the cabin is being looked at from the pilot's seat.
 *
 * The destination plate and the compass are light thrown on the INSIDE of the
 * glass. They are drawn over everything, so that a window frame can never
 * hide the one thing that says where she is going, and for the same reason
 * they have to be put away when the cabin is seen from outside: from the
 * chase seat they would be floating words in front of the hull.
 *
 * @param {boolean} inside
 */
export function setCabinView(inside) {
  if (hud.mesh) hud.mesh.visible = inside;
  if (compass.tape) compass.tape.visible = inside;
  if (backWall) backWall.visible = !inside;
}
