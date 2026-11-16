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
 * The group origin IS the pilot's eye, so every part below is positioned in eye
 * relative coordinates. Keep it in step with CAMERA.cockpit.offset.
 *
 * CONVENTION used throughout this file: an angle round the cabin is a yaw in
 * radians, POSITIVE TO THE LEFT, matching CAMERA.look and camera.js. A point at
 * angle a and radius r sits at (-sin a * r, y, -cos a * r).
 */

import * as THREE from 'three';
import { COCKPIT, CAMERA, LEG, NAV, ORE, ORE_KEYS, RECIPES, FLIGHT_WORK } from '../data.js';
import { nav } from '../flight/nav.js';
import { ship } from './ship.js';
import { S, oreTotal } from '../state.js';
import { on } from '../bus.js';
import { workshopState, PATCH_ROW } from '../workshop-rows.js';
import { mulberry32 } from './sky/noise.js';

/** @type {THREE.Group} */
export let cockpit = null;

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
  yoke: null
};

/** The projected head up display. */
const hud = { canvas: null, ctx: null, tex: null, mesh: null, lastText: '' };

/** The compass card, its dock pip and the height readout under it. */
const compass = { tape: null, tex: null, pip: null, readCtx: null, readTex: null, lastRead: null };

/**
 * The parts of the two benches that light up or move when the workshop has
 * work on. `slots` are the recipe moulds, one per recipe.
 */
const work = {
  /** @type {Array<{id:string, holder:THREE.Group, padMat:THREE.Material, ringMat:THREE.Material, baseY:number, flash:number}>} */
  slots: [],
  craftSign: null,
  repairSign: null,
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
  brassMat: null,
  panelMat: null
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

  // Shared materials. Two of them are tinted by damage, so they are held on
  // `dmg` rather than rebuilt anywhere.
  dmg.brassMat = new THREE.MeshStandardMaterial({
    color: COCKPIT.frameColour, roughness: 0.5, metalness: 0.7, flatShading: true
  });
  dmg.panelMat = new THREE.MeshStandardMaterial({
    color: COCKPIT.panelColour, roughness: 0.78, metalness: 0.3, flatShading: true
  });

  const brass = dmg.brassMat;
  const panel = dmg.panelMat;
  const dark = new THREE.MeshStandardMaterial({
    color: 0x161b1e, roughness: 0.8, metalness: 0.2, flatShading: true
  });

  buildCapsule(brass, dark);
  buildConsole(brass, panel, dark);
  buildHud();
  buildCompass();
  buildBenches(brass, dark);
  buildDamage(brass);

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
function buildCapsule(brass, dark) {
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

  /*
   * How far to roll a meridian arc so it lies on the glass.
   *
   * A torus arc is drawn in the XY plane from +x toward +y, so a point at arc
   * parameter u sits at a polar angle of 90 - u - roll from straight up. Note
   * the sign: the angle FALLS as the arc is drawn, so the arc climbs. Roll it
   * to put the roof line at the start and it runs up over the crown and down
   * the back of the cabin, which is where every rib in this cabin has been
   * living, out of sight behind the deckhead, since they were written.
   *
   * So the start is pinned to the BOTTOM of the glass instead, and the arc
   * climbs from there to the roof line, covering exactly the glazed band.
   */
  const GLAZING_ROLL = Math.PI / 2 - (G.roofAngle + G.sweep);

  /*
   * The cage, and the windscreen frames, as one ring.
   *
   * Members are spaced evenly right round the bubble and offset by half a
   * step, so none of them runs down the middle of the forward view. The two
   * either side of dead ahead are drawn thick: those are the mullions.
   *
   * Dead ahead is a yaw of 90 degrees, because the arc is built on +x and the
   * pilot faces -z. Walking i from 0 puts the first member half a step to one
   * side of that and the last one half a step to the other, which is why the
   * mullions are simply the first and last of the ring.
   */
  const ribGeo = new THREE.TorusGeometry(R, COCKPIT.ribThickness, 6, 30, G.sweep);
  const mullionGeo = new THREE.TorusGeometry(R, COCKPIT.mullionThickness, 8, 30, G.sweep);

  const n = COCKPIT.meridians;
  const step = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const isMullion = i === 0 || i === n - 1;
    const member = new THREE.Mesh(isMullion ? mullionGeo : ribGeo, brass);
    member.rotation.y = Math.PI / 2 + step * (i + 0.5);
    member.rotation.z = GLAZING_ROLL;
    cockpit.add(member);
  }

  // Where the glass meets the roof. This is the top of the window, and it
  // wants to read as a hard edge, because above it is structure.
  // Thick enough to cap the mullions where they meet it. A torus arc is an
  // open shell, so a frame fatter than the header left a crescent of its
  // hollow end showing under the roof line.
  const header = new THREE.Mesh(
    new THREE.TorusGeometry(R * Math.sin(G.roofAngle), COCKPIT.mullionThickness * 1.2, 8, 44), brass
  );
  header.rotation.x = Math.PI / 2;
  header.position.y = R * Math.cos(G.roofAngle);
  cockpit.add(header);

  /* ---------- the deckhead ---------- */

  // A solid roof, very slightly domed. The gas bag is up there.
  //
  // BackSide on purpose: the pilot is inside this cap, so the faces pointing
  // at them are its back faces. With the default winding the deckhead is
  // culled and the player looks up through their own roof at open sky.
  const roof = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.005, 24, 10, 0, Math.PI * 2, 0, G.roofAngle),
    new THREE.MeshStandardMaterial({
      color: COCKPIT.deckheadColour,
      roughness: 0.85,
      metalness: 0.1,
      flatShading: true,
      side: THREE.BackSide
    })
  );
  cockpit.add(roof);

  // Hanging rails running fore and aft across the deckhead, so looking up
  // shows a built thing rather than a blank lid.
  const railGeo = new THREE.BoxGeometry(0.02, 0.02, R * 1.5);
  for (let i = -1; i <= 1; i++) {
    const rail = new THREE.Mesh(railGeo, brass);
    rail.position.set(i * R * 0.34, R * Math.cos(G.roofAngle) * 0.94, 0);
    cockpit.add(rail);
  }

  // The suspension trunks, where the cab is hung off the envelope above.
  // They pass up through the deckhead and are the reason it is over there.
  const trunkGeo = new THREE.CylinderGeometry(0.028, 0.034, 0.30, 8);
  for (let s = -1; s <= 1; s += 2) {
    for (let f = -1; f <= 1; f += 2) {
      const trunk = new THREE.Mesh(trunkGeo, brass);
      trunk.position.set(s * R * 0.44, R * Math.cos(G.roofAngle) + 0.06, f * R * 0.46);
      cockpit.add(trunk);
    }
  }

  // Solid floor, so the player is standing on something rather than floating
  // in a bubble over an abyss.
  const deck = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.92, R * 0.80, 0.05, 24),
    dark
  );
  deck.position.y = COCKPIT.deckY;
  cockpit.add(deck);

  const deckRim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.92, 0.022, 6, 32), brass);
  deckRim.rotation.x = Math.PI / 2;
  deckRim.position.y = COCKPIT.deckY + 0.025;
  cockpit.add(deckRim);

  buildOuterSkin(R, G);
}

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
  const plate = new THREE.MeshStandardMaterial({
    color: O.plateColour, roughness: 0.7, metalness: 0.4, flatShading: true
  });
  const belly = new THREE.MeshStandardMaterial({
    color: O.bellyColour, roughness: 0.75, metalness: 0.35, flatShading: true
  });

  // How far down the sphere the deck sits, as an angle from straight up.
  const deckAngle = Math.acos(Math.max(-1, Math.min(1, COCKPIT.deckY / R)));

  // The roof, over the deckhead.
  cockpit.add(new THREE.Mesh(
    new THREE.SphereGeometry(out, 24, 8, 0, Math.PI * 2, 0, G.roofAngle), plate));

  // The belly, from the deck down and closed underneath.
  cockpit.add(new THREE.Mesh(
    new THREE.SphereGeometry(out, 24, 8, 0, Math.PI * 2, deckAngle, Math.PI - deckAngle), belly));

  // The back, between the two, either side of dead astern, where the cabin
  // meets the gondola. On a sphere built this way a quarter turn is astern.
  const half = O.backHalfDeg * DEG;
  cockpit.add(new THREE.Mesh(
    new THREE.SphereGeometry(out, 12, 8, Math.PI / 2 - half, half * 2, G.roofAngle, deckAngle - G.roofAngle),
    plate));

  // And glass in the windows that can be seen to be glass.
  cockpit.add(new THREE.Mesh(
    new THREE.SphereGeometry(out * 0.998, 28, 10, Math.PI / 2 + half, Math.PI * 2 - half * 2, G.roofAngle, deckAngle - G.roofAngle),
    new THREE.MeshPhysicalMaterial({
      color: O.glassColour, transparent: true, opacity: O.glassOpacity,
      roughness: 0.08, metalness: 0.1, depthWrite: false
    })));
}

/* ---------- the pilot station ---------- */

function buildConsole(brass, panel, dark) {
  const n = COCKPIT.consolePanels;
  const spread = COCKPIT.consoleSpreadDeg * DEG;
  const cr = COCKPIT.consoleRadius;
  const tilt = COCKPIT.consoleTilt;
  const v = new THREE.Vector3();

  const panelGeo = new THREE.BoxGeometry(COCKPIT.panelWidth, COCKPIT.panelThickness, COCKPIT.panelDepth);
  const lipGeo = new THREE.BoxGeometry(COCKPIT.panelWidth + 0.014, 0.016, 0.016);

  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) * spread;

    // Yaw first, then lean back about the yawed axis. Order matters: an XYZ
    // euler here tilts about world x and skews the outer panels.
    const seg = new THREE.Mesh(panelGeo, panel);
    seg.position.copy(arc(v, a, cr, COCKPIT.consoleY));
    seg.rotation.set(tilt, a, 0, 'YXZ');
    cockpit.add(seg);

    // Brass lip along the near edge. Leaning the panel back by `tilt` swings
    // that edge in toward the pilot by depth/2 * cos(tilt) and down by
    // depth/2 * sin(tilt), which is where the lip has to land.
    const half = COCKPIT.panelDepth * 0.5;
    const lip = new THREE.Mesh(lipGeo, brass);
    lip.position.copy(arc(v, a,
      cr - Math.cos(tilt) * half,
      COCKPIT.consoleY - Math.sin(tilt) * half - 0.006));
    lip.rotation.set(tilt, a, 0, 'YXZ');
    cockpit.add(lip);
  }

  // Three gauges, hull on the left, hold on the right, speed outboard of the
  // hold, standing proud of the panels either side of centre so the forward
  // view stays clear. Angles are positive to the left, so the hull gauge
  // takes +spread. Left to right the order is the same as the flat dials in
  // the corner, hull, hold, speed, so there is one arrangement to learn.
  inst.hullNeedle = addDial(spread, 'HULL', 0xc4342b, 'hull');
  inst.holdNeedle = addDial(-spread, 'HOLD', 0x7fd1a6, 'hold');

  // The speedo's scale is derived rather than written down, so tuning the top
  // speed in data.js repaints the face instead of making it a lie.
  const SD = COCKPIT.speedDial;
  const topKmh = Math.round(LEG.forwardSpeed * LEG.kmhPerUnit);
  inst.speedNeedle = addDial(
    spread * SD.angleScale, 'SPEED', SD.colour, 'speed',
    {
      labels: [String(Math.round(topKmh / 2)), String(topKmh)],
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

  // Inboard of its old seat too, now the climb gauge stands where it sat.
  inst.hullLamp = addLamp(spread * CD.lampAngleScale, CD.lampLift, 0xc4342b, 0.017);
  // Inboard of its old seat, because the speedo now stands where it sat.
  inst.holdLamp = addLamp(spread * SD.lampAngleScale, SD.lampLift, 0xe8c27a, 0.017);

  // Three ore lamps on the centre panel, one per ore type.
  const oreGeo = new THREE.SphereGeometry(0.014, 8, 6);
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const col = ORE[ORE_KEYS[i]].col;
    const lamp = new THREE.Mesh(oreGeo, new THREE.MeshStandardMaterial({
      color: col, emissive: col, emissiveIntensity: 0.2, roughness: 0.4
    }));
    lamp.position.copy(arc(v, (i - (ORE_KEYS.length - 1) / 2) * COCKPIT.oreLampSpreadDeg * DEG, cr - 0.055, COCKPIT.consoleY + 0.036));
    cockpit.add(lamp);
    inst.oreLamps.push(lamp);
  }

  // Leg progress bar across the centre panel, under the ore lamps.
  const barY = COCKPIT.consoleY + 0.012;
  const barZ = -(cr - 0.032);
  const barTrack = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.012, 0.012), dark);
  barTrack.position.set(0, barY, barZ);
  cockpit.add(barTrack);

  inst.legBar = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.016, 0.016),
    new THREE.MeshStandardMaterial({
      color: 0x7fd1a6, emissive: 0x7fd1a6, emissiveIntensity: 1.4, roughness: 0.3
    })
  );
  inst.legBar.position.set(-0.15, barY, barZ);
  inst.legBar.scale.x = 0.001;
  cockpit.add(inst.legBar);

  // Control column. Small, and set low and forward so it sits under the console
  // rather than filling the bottom of the screen.
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.020, 0.18, 8), brass);
  column.position.set(0, COCKPIT.deckY + 0.09, -0.33);
  column.rotation.x = 0.20;
  cockpit.add(column);

  const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 8, 18), dark);
  yoke.position.set(0, COCKPIT.deckY + 0.18, -0.348);
  yoke.rotation.x = Math.PI / 2 + 0.20;
  cockpit.add(yoke);
  inst.yoke = yoke;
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

  const { ctx, tex } = canvasTexture(256, 256);
  const paint = () => drawDialFace(ctx, caption, faceKey, labels);
  paint();
  repaints.push(() => { paint(); tex.needsUpdate = true; });

  const face = new THREE.Mesh(
    new THREE.CircleGeometry(RD, 32),
    new THREE.MeshStandardMaterial({
      map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35,
      roughness: 0.55, metalness: 0.1
    })
  );
  face.position.z = 0.006;
  g.add(face);

  // The barrel behind the glass, so the gauge reads as a fitted instrument
  // rather than a sticker floating over the panel.
  const can = new THREE.Mesh(
    new THREE.CylinderGeometry(RD * 0.97, RD * 0.92, 0.055, 20),
    dmg.panelMat
  );
  can.rotation.x = Math.PI / 2;
  can.position.z = -0.024;
  g.add(can);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(RD + 0.005, 0.008, 8, 26), dmg.brassMat);
  bezel.position.z = 0.006;
  g.add(bezel);

  // Rotating this about its own z swings the needle across the drawn face.
  const pivot = new THREE.Object3D();
  pivot.position.z = 0.010;
  g.add(pivot);

  const needle = new THREE.Mesh(
    new THREE.BoxGeometry(0.008, RD * 1.02, 0.006),
    new THREE.MeshStandardMaterial({
      color: colour, emissive: colour, emissiveIntensity: 1.4, roughness: 0.4
    })
  );
  // Offset so the needle sticks out from the spindle rather than through it.
  needle.position.y = RD * 0.43;
  pivot.add(needle);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), dmg.brassMat);
  cap.position.z = 0.014;
  g.add(cap);

  return pivot;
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
    const p = at(face.marks[i][0], R - 52);
    const label = face.marks[i][1] === null
      ? String((labels && labels[supplied++]) || '')
      : face.marks[i][1];
    g.fillText(label, p[0], p[1]);
  }

  // Caption below the spindle, and a maker's line above it.
  g.font = '600 27px ' + STENCIL;
  g.fillStyle = '#c9a227';
  g.fillText(caption, C, C + 58);
  g.font = '600 14px ' + MONO;
  g.fillStyle = 'rgba(143,136,122,0.9)';
  g.fillText('ORDO DEEP', C, C - 46);

  // Glass highlight.
  const hl = g.createLinearGradient(0, 0, 0, 256);
  hl.addColorStop(0, 'rgba(255,255,255,0.16)');
  hl.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.fillStyle = hl;
  g.beginPath(); g.arc(C, C, R, 0, Math.PI * 2); g.fill();

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
}

/**
 * A warning lamp on the console coaming.
 * @param {number} angle radians, positive to the left
 * @param {number} lift height above the console
 * @param {number} colour
 * @param {number} size
 * @returns {THREE.Mesh}
 */
function addLamp(angle, lift, colour, size) {
  const v = new THREE.Vector3();
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(size, 10, 8),
    new THREE.MeshStandardMaterial({
      color: colour, emissive: colour, emissiveIntensity: 0, roughness: 0.35
    })
  );
  lamp.position.copy(arc(v, angle, COCKPIT.consoleRadius - 0.04, COCKPIT.consoleY + lift));
  cockpit.add(lamp);
  return lamp;
}

/* ============================================================
   PROJECTED HUD
   ============================================================ */

/**
 * A glass projection floating just inside the canopy, showing where you are
 * going and how far is left to run. Drawn to a canvas and additively blended,
 * so it reads as light on glass rather than a sticker.
 */
function buildHud() {
  const { canvas, ctx, tex } = canvasTexture(512, 128);

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(COCKPIT.hud.width, COCKPIT.hud.height),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      fog: false
    })
  );
  mesh.position.set(0, COCKPIT.hud.y, COCKPIT.hud.z);
  mesh.rotation.x = COCKPIT.hud.tilt;
  mesh.renderOrder = 10;
  cockpit.add(mesh);

  hud.canvas = canvas;
  hud.ctx = ctx;
  hud.tex = tex;
  hud.mesh = mesh;
  drawHud('HOME BUOY', 0, 0);
  repaints.push(() => { hud.lastText = ''; updateHud(null); });
}

/**
 * Repaint the projection.
 * @param {string} station  where we are bound
 * @param {number} remaining metres left to run
 * @param {number} progress  0 to 1 along the leg
 */
function drawHud(station, remaining, progress) {
  const g = hud.ctx;
  if (!g) return;

  g.clearRect(0, 0, 512, 128);

  // Everything is drawn in the glass green, and the additive blend does the
  // glow for us.
  const GLASS = '#8ff0bd';
  const DIM = 'rgba(143,240,189,0.35)';

  /*
   * SMALL. This is a readout, not a headline.
   *
   * It was set at 38 and filled the middle of the glass, which is the one
   * place a pilot has to be able to see through: a name in letters that size
   * competes with the drifter behind it. Cut to two thirds, and the labels
   * with it, so the whole plate reads as etched into the canopy rather than
   * projected onto it.
   */
  g.font = '600 14px ' + MONO;
  g.fillStyle = DIM;
  g.textBaseline = 'alphabetic';
  g.fillText('DESTINATION', 50, 30);

  // The lit destination lamp.
  g.beginPath();
  g.arc(30, 24, 7, 0, Math.PI * 2);
  g.fillStyle = GLASS;
  g.fill();
  g.beginPath();
  g.arc(30, 24, 11, 0, Math.PI * 2);
  g.strokeStyle = DIM;
  g.lineWidth = 1.5;
  g.stroke();

  g.font = '600 25px ' + STENCIL;
  g.fillStyle = GLASS;
  g.fillText(String(station).toUpperCase(), 48, 66);

  // Distance to run, right aligned.
  g.textAlign = 'right';
  g.font = '600 14px ' + MONO;
  g.fillStyle = DIM;
  g.fillText('TO RUN', 496, 30);

  g.font = '600 25px ' + STENCIL;
  g.fillStyle = GLASS;
  g.fillText(formatDistance(remaining), 496, 66);
  g.textAlign = 'left';

  // Progress rule along the bottom.
  g.fillStyle = DIM;
  g.fillRect(30, 100, 452, 3);
  g.fillStyle = GLASS;
  g.fillRect(30, 98, Math.max(2, 452 * progress), 7);

  hud.tex.needsUpdate = true;
}

/**
 * @param {number} m metres
 * @returns {string}
 */
function formatDistance(m) {
  if (m >= 1000) return (m / 1000).toFixed(1) + ' km';
  return Math.max(0, Math.round(m / 10) * 10) + ' m';
}

/**
 * Repaint the projection only when the words would actually change.
 * A canvas upload every frame is the kind of thing that quietly costs you
 * ten frames a second on a phone.
 * @param {{t:number,dist:number}|null} leg
 */
function updateHud(leg) {
  if (!hud.ctx) return;

  const station = S.mission ? S.mission.station : 'HOME BUOY';
  /*
   * HOW FAR THE DOCK IS. Not how much ground is left to cover.
   *
   * The dock is a place, so this is the distance between two points, and it
   * counts UP when she turns away from it. That is the whole point of a
   * destination readout on a ship that can go anywhere: it has to be able to
   * tell you that you are making things worse.
   */
  const remaining = leg ? leg.toGo : 0;
  const progress = leg && leg.startToGo > 0
    ? Math.max(0, Math.min(1, 1 - leg.toGo / leg.startToGo))
    : 0;

  const text = station + '|' + formatDistance(remaining);
  if (text === hud.lastText) return;
  hud.lastText = text;
  drawHud(station, remaining, progress);
}

/* ============================================================
   THE COMPASS ON THE GLASS
   ============================================================ */

const GLASS_GREEN = '#8ff0bd';
const GLASS_DIM = 'rgba(143,240,189,0.4)';

/** Light on glass: additive, never occluded, never fogged. */
function glassMaterial(opts) {
  return new THREE.MeshBasicMaterial(Object.assign({
    transparent: true,
    blending: THREE.AdditiveBlending,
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
  repaints.push(() => { compass.lastRead = null; updateCompass(false); });

  updateCompass(false);
}

/**
 * Paint the whole card, once round.
 * @param {CanvasRenderingContext2D} g @param {number} W @param {number} H
 */
function drawCompassCard(g, W, H) {
  g.clearRect(0, 0, W, H);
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
 * The two benches either side of the pilot, and the two signs on the coaming
 * that point at them.
 *
 * SET DRESSING, and on purpose. The work used to be done here, with the chair
 * swung round and a lit board over each bench, and it moved to the workshop
 * panel because a child could not get at it. The furniture stayed. It is what
 * makes the cabin a place somebody works in, and it still tells the truth:
 * `updateBenches` lights it from the same rows the panel draws.
 */
function buildBenches(brass, dark) {
  buildMoulds(buildBench(BN.craftYaw * DEG, brass));
  buildRepairRig(buildBench(BN.repairYaw * DEG, brass), brass, dark);

  /*
   * They used to read WORKBENCH and REPAIR BAY, with an arrow each, because
   * they pointed at a seat she could turn to. There is nothing to turn to
   * now: the work is done from the workshop panel, on E. So they say what
   * they light up FOR, and carry the key that does it. Left lights when there
   * is cargo to build, right when the hull wants patching and can be.
   */
  work.craftSign = addSign(BN.signYaw * DEG, 'BUILD CARGO', -1);
  work.repairSign = addSign(-BN.signYaw * DEG, 'PATCH HULL', 1);
}

/**
 * One bench: a top, a brass rail along its near edge, and legs to the deck.
 * @param {number} yaw radians, positive to the left
 * @returns {THREE.Group} the bench, with its top surface at benchThickness / 2
 */
function buildBench(yaw, brass) {
  const v = new THREE.Vector3();

  const bench = new THREE.Group();
  bench.position.copy(arc(v, yaw, BN.benchRadius, BN.benchY));
  bench.rotation.y = yaw;
  cockpit.add(bench);

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(BN.benchWidth, BN.benchThickness, BN.benchDepth), dmg.panelMat
  );
  bench.add(top);

  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(BN.benchWidth + 0.016, 0.014, 0.014), brass
  );
  rail.position.set(0, 0.010, BN.benchDepth * 0.5);
  bench.add(rail);

  // Legs down to the deck, so the bench is furniture and not a floating slab.
  const legGeo = new THREE.CylinderGeometry(0.008, 0.010, BN.benchLegDrop, 6);
  for (let s = -1; s <= 1; s += 2) {
    const leg = new THREE.Mesh(legGeo, brass);
    leg.position.set(s * BN.benchWidth * 0.42, -(BN.benchThickness + BN.benchLegDrop) * 0.5, 0);
    bench.add(leg);
  }

  return bench;
}

/**
 * Three moulds on the workbench, one per recipe, each in the colour of the
 * good it beats out. A mould whose recipe can be built right now stands lit
 * and raised, so a glance left says the same thing the workshop panel does.
 */
function buildMoulds(bench) {
  const padGeo = new THREE.CylinderGeometry(BN.mouldRadius, BN.mouldRadius * 1.19, 0.018, 6);
  const ringGeo = new THREE.TorusGeometry(BN.mouldRingRadius, 0.005, 6, 18);
  // Everything on the bench is stacked from its top surface.
  const baseY = BN.benchThickness * 0.5;

  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    const col = BN.goodColour[r.id] || COCKPIT.frameColour;

    const holder = new THREE.Group();
    holder.position.set((i - (RECIPES.length - 1) / 2) * BN.slotOffsetX, baseY, 0);
    bench.add(holder);

    const padMat = new THREE.MeshStandardMaterial({
      color: col, emissive: col, emissiveIntensity: 0, roughness: 0.55, metalness: 0.4
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.y = 0.009;
    holder.add(pad);

    const ringMat = new THREE.MeshStandardMaterial({
      color: COCKPIT.frameColour, emissive: COCKPIT.frameColour,
      emissiveIntensity: 0, roughness: 0.4, metalness: 0.8
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.003;
    holder.add(ring);

    work.slots.push({ id: r.id, holder, padMat, ringMat, baseY, flash: 0 });
  }
}

/** The maintenance rig: a scarred hull plate, a patch hopper and a valve wheel. */
function buildRepairRig(bench, brass, dark) {
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.016, 0.10), dark);
  plate.position.set(-0.075, 0.021, 0);
  plate.rotation.z = 0.06;
  bench.add(plate);

  // Rivets across the patch, because that is what a patch looks like.
  const rivGeo = new THREE.SphereGeometry(0.006, 6, 5);
  for (let i = -2; i <= 2; i++) {
    const riv = new THREE.Mesh(rivGeo, brass);
    riv.position.set(-0.075 + i * 0.032, 0.030, 0.030);
    bench.add(riv);
  }

  // The ore hopper, in the colour of the ore a patch is beaten out of. Lights
  // when a patch would work.
  const ore = ORE[FLIGHT_WORK.patch.ore];
  const oreCol = ore ? ore.col : ORE[ORE_KEYS[0]].col;
  work.hopperMat = new THREE.MeshStandardMaterial({
    color: oreCol, emissive: oreCol, emissiveIntensity: 0, roughness: 0.5
  });
  const hopper = new THREE.Mesh(new THREE.ConeGeometry(0.030, 0.05, 8), work.hopperMat);
  hopper.position.set(0.062, 0.038, -0.020);
  hopper.rotation.x = Math.PI;
  bench.add(hopper);

  // A valve wheel that spins a turn every time a patch goes on.
  const wheel = new THREE.Group();
  wheel.position.set(0.100, 0.040, 0.040);
  wheel.rotation.x = Math.PI / 2;
  bench.add(wheel);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.030, 0.006, 6, 16), brass));
  const spokeGeo = new THREE.BoxGeometry(0.056, 0.006, 0.006);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, brass);
    spoke.rotation.z = i * Math.PI / 3;
    wheel.add(spoke);
  }
  work.wheel = wheel;
}

/**
 * Room for the words on a bench sign: the plate inside its border, less the
 * key cap on the inboard end and the outboard end the dials stand in front of.
 */
const SIGN_TEXT_W = 138;

/**
 * Set a font at the largest size that fits the width, stepping down rather than
 * letting a substituted face run off the plate.
 * @param {CanvasRenderingContext2D} g
 * @param {string} text
 * @param {number} size starting pixel size
 * @param {string} family
 * @param {number} maxW
 */
function fitFont(g, text, size, family, maxW) {
  let s = size;
  g.font = '600 ' + s + 'px ' + family;
  while (s > 14 && g.measureText(text).width > maxW) {
    s -= 2;
    g.font = '600 ' + s + 'px ' + family;
  }
}

/**
 * A small stencil sign on the console coaming with an arrow, pointing at a
 * bench off to one side.
 * @param {number} yaw radians
 * @param {string} text
 * @param {number} dir -1 arrow points left, 1 points right
 * @returns {THREE.Material} the sign material, for pulsing
 */
function addSign(yaw, text, dir) {
  const v = new THREE.Vector3();
  const { ctx, tex } = canvasTexture(256, 86);

  const paint = () => {
    const g = ctx;
    g.clearRect(0, 0, 256, 86);
    g.fillStyle = '#12171a';
    g.fillRect(0, 0, 256, 86);
    g.strokeStyle = '#c9a227';
    g.lineWidth = 4;
    g.strokeRect(4, 4, 248, 78);

    g.fillStyle = '#e8c27a';
    /*
     * Sized to FIT, not written down and hoped for.
     *
     * The plate is 256 wide with a border at 252 and an arrow taking 28 of
     * it, which leaves 182 for the word. "WORKBENCH" set at a fixed 30 comes
     * to about 190, so the longest label in the game ran straight out through
     * its own frame and off the edge of the sign. Anything that has to sit
     * inside a box has to be measured against the box.
     */
    fitFont(g, text, 30, STENCIL, SIGN_TEXT_W);
    g.textBaseline = 'middle';
    g.textAlign = dir < 0 ? 'left' : 'right';
    g.fillText(text, dir < 0 ? 62 : 194, 45);

    // The key that opens the workshop, as a key cap. On the INBOARD end of
    // each sign: the outboard end sits behind the big dials, which is where
    // the arrow used to be and why half of it was always hidden.
    const kx = dir < 0 ? 206 : 16;
    g.fillStyle = '#c9a227';
    g.fillRect(kx, 24, 34, 38);
    g.fillStyle = '#12171a';
    g.font = '600 28px ' + STENCIL;
    g.textAlign = 'center';
    g.fillText('E', kx + 17, 45);

    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
  };
  paint();
  repaints.push(() => { paint(); tex.needsUpdate = true; });

  const mat = new THREE.MeshStandardMaterial({
    map: tex, emissive: 0xffffff, emissiveMap: tex,
    emissiveIntensity: BN.signIdle, roughness: 0.7, metalness: 0.1
  });

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(BN.signWidth, BN.signHeight), mat);
  sign.position.copy(arc(v, yaw, BN.signRadius, BN.signY));
  faceEye(sign);
  cockpit.add(sign);
  return mat;
}

/* ============================================================
   BATTLE DAMAGE
   ============================================================ */

function buildDamage(brass) {
  buildCracks();

  /* ---------- warning lamp bank ---------- */

  const v = new THREE.Vector3();
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.020, 0.020), brass);
  strip.position.copy(arc(v, 0, DM.lampRadius, DM.lampY));
  cockpit.add(strip);

  const lampGeo = new THREE.SphereGeometry(DM.lampSize, 8, 6);
  const step = DM.lampSpreadDeg / (DM.lampCount - 1);
  for (let i = 0; i < DM.lampCount; i++) {
    const a = (i - (DM.lampCount - 1) / 2) * step * DEG;
    const lamp = new THREE.Mesh(lampGeo, new THREE.MeshStandardMaterial({
      color: 0x5a2f16, emissive: 0xff5a3c, emissiveIntensity: 0, roughness: 0.35
    }));
    lamp.position.copy(arc(v, a, DM.lampRadius, DM.lampY + 0.014));
    cockpit.add(lamp);
    dmg.lamps.push(lamp);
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

  // Soot. The brass goes black and the panels go charred, in step with the hull.
  const soot = (1 - frac) * DM.scorchMax;
  dmg.brassMat.color.setHex(COCKPIT.frameColour).multiplyScalar(1 - soot);
  dmg.panelMat.color.setHex(COCKPIT.panelColour).multiplyScalar(1 - soot * 0.8);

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
 * @param {number} [speedFrac] airspeed as a fraction of full ahead, for the
 *   speedo. Passed in by the simulation that owns it rather than imported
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

  inst.hullNeedle.rotation.z = sweep - hullFrac * sweep * 2;
  inst.holdNeedle.rotation.z = sweep - holdFrac * sweep * 2;
  inst.speedNeedle.rotation.z = sweep - speed * sweep * 2;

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
  const prog = leg && leg.startToGo > 0
    ? Math.max(0.001, Math.min(1, 1 - leg.toGo / leg.startToGo)) : 0.001;
  inst.legBar.scale.x = prog * 0.30;
  inst.legBar.position.x = -0.15 + (prog * 0.30) / 2;

  // The yoke turns with the steering. Small, but it sells the ship as a machine.
  if (inst.yoke) inst.yoke.rotation.y = -vx * 0.014;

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
  const canCraft = flying && ws.craftReady;
  const canPatch = flying && ws.ready[PATCH_ROW] === true;

  // The signs pulse when there is work on their side of the cabin, which is
  // the cabin's own way of saying what the chip on the HUD says. Held steady
  // for a player who asked for less movement: lit is the information, the
  // pulse is only there to catch the eye.
  const pulse = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * MO.signPulseRate);
  const lit = BN.signPulseMin + pulse * BN.signPulseSwing;
  work.craftSign.emissiveIntensity = canCraft ? lit : BN.signIdle;
  work.repairSign.emissiveIntensity = canPatch ? lit : BN.signIdle;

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
}
