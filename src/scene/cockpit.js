/**
 * The cockpit: a glass capsule in a brass rib cage, with three stations in it.
 *
 * This is a real object in the world, parented to the hull, not a screen
 * overlay. It parallaxes when the ship banks, it is lit by the same sun as
 * everything else, and the amber of the gas giant lands on the brass.
 *
 * The cabin is a PLACE, not a dashboard. The pilot flies looking dead ahead at
 * the flight console, turns left to the workbench and right to the maintenance
 * bay, using the free look that is already on the mouse. One key does the work
 * at whichever station the pilot is facing.
 *
 * It also wears the damage. Hull is the one number a child has to track, so it
 * is written across the canopy in cracks, across the coaming in warning lamps,
 * and in soot on the brass, not only on a gauge.
 *
 * The group origin IS the pilot's eye, so every part below is positioned in eye
 * relative coordinates. Keep it in step with CAMERA.cockpit.offset.
 *
 * CONVENTION used throughout this file: a station angle is head yaw in radians,
 * POSITIVE TO THE LEFT, matching CAMERA.look and camera.js. A point at angle a
 * and radius r sits at (-sin a * r, y, -cos a * r).
 */

import * as THREE from 'three';
import { COCKPIT, CAMERA, LEG, NAV, ORE, ORE_KEYS, RECIPES } from '../data.js';
import { nav } from '../flight/nav.js';
import { ship } from './ship.js';
import { S, oreTotal } from '../state.js';
import { on, emit } from '../bus.js';
import { headYaw, setLookLock } from './camera.js';
import { touchActive } from '../flight/input.js';
import * as economy from '../economy.js';

/** @type {THREE.Group} */
export let cockpit = null;

const DEG = Math.PI / 180;
const ST = COCKPIT.stations;
const DM = COCKPIT.damage;

const MONO = '"Share Tech Mono", ui-monospace, monospace';
const STENCIL = '"Black Ops One", Impact, sans-serif';

/** Motion that is decoration rather than information is switched off for these players. */
const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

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
const compass = { tex: null, pip: null, readCtx: null, readTex: null, lastRead: null };

/** The three stations, pilot first. @type {Array<Object>} */
const stations = [];

/** The station the pilot is turned to right now. @type {Object|null} */
let focused = null;

/** Runtime touch controls. Only ever shown to a player using a finger. */
let touchBar = null;
let touchBarOn = false;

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

/** Rivets round a drawn plate, because everything on this ship is bolted on. */
function rivets(g, w, h, inset, step) {
  g.fillStyle = 'rgba(0,0,0,0.55)';
  for (let x = inset; x <= w - inset; x += step) {
    g.beginPath(); g.arc(x, inset, 3.2, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x, h - inset, 3.2, 0, Math.PI * 2); g.fill();
  }
  for (let y = inset + step; y <= h - inset - step; y += step) {
    g.beginPath(); g.arc(inset, y, 3.2, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(w - inset, y, 3.2, 0, Math.PI * 2); g.fill();
  }
}

/** @param {number} col @returns {string} css hex */
function css(col) {
  return '#' + col.toString(16).padStart(6, '0');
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
  buildStations(brass, dark);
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
    lamp.position.copy(arc(v, (i - 1) * 5.2 * DEG, cr - 0.055, COCKPIT.consoleY + 0.036));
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
   THE THREE STATIONS
   ============================================================ */

/**
 * Build the workbench and the maintenance bay, and the two signs on the console
 * that tell the pilot they are there.
 */
function buildStations(brass, dark) {
  // The pilot station is the console, already built. It is listed here so the
  // focus logic has one shape for all three.
  stations.push({
    id: 'pilot',
    yaw: 0,
    half: ST.pilotHalfDeg * DEG,
    ease: 1,
    flash: 0,
    lit: [],
    boardMat: null,
    ctx: null,
    tex: null,
    lastKey: '',
    signMat: null
  });

  stations.push(buildWorkStation('craft', ST.craftYaw * DEG, 'WORKBENCH', brass, dark));
  stations.push(buildWorkStation('repair', ST.repairYaw * DEG, 'REPAIR BAY', brass, dark));

  // Signs at the edge of the console, pointing the way. Without these a child
  // has no reason to ever turn their head.
  stations[1].signMat = addSign(ST.signYaw * DEG, 'WORKBENCH', -1);
  stations[2].signMat = addSign(-ST.signYaw * DEG, 'REPAIR BAY', 1);
}

/**
 * One side station: a bench, a lit sign board above it, and whatever tools the
 * job needs on the bench top.
 *
 * @param {'craft'|'repair'} id
 * @param {number} yaw radians, positive to the left
 * @param {string} title stencil name on the board
 * @returns {Object} station record
 */
function buildWorkStation(id, yaw, title, brass, dark) {
  const v = new THREE.Vector3();

  const st = {
    id,
    yaw,
    half: ST.focusHalfDeg * DEG,
    ease: 0,
    flash: 0,
    title,
    lit: [],
    fade: [],
    slots: [],
    wheel: null,
    wheelSpin: 0,
    hopperMat: null,
    boardGroup: null,
    boardMat: null,
    ctx: null,
    tex: null,
    lastKey: '',
    signMat: null
  };

  /* ---------- the sign board ---------- */

  // The whole fitting lives in one group so it can be faded out and then
  // dropped from the draw entirely. A board that is merely dimmed still hangs
  // in the pilot's periphery as a wall of half legible text, which on a wide
  // window is most of what frames the forward view. See ST.boardRadius for why
  // moving it further round cannot fix that on its own.
  const board = new THREE.Group();
  board.position.copy(arc(v, yaw, ST.boardRadius, ST.boardY));
  board.visible = false;
  faceEye(board);
  cockpit.add(board);
  st.boardGroup = board;

  const { ctx, tex } = canvasTexture(512, 350);
  st.ctx = ctx;
  st.tex = tex;

  st.boardMat = new THREE.MeshStandardMaterial({
    map: tex, emissive: 0xffffff, emissiveMap: tex,
    emissiveIntensity: ST.dimEmissive, roughness: 0.7, metalness: 0.05,
    transparent: true, opacity: 0
  });

  // Boards paint themselves on a key change, so a font arriving late is dealt
  // with by forgetting the key rather than by drawing anything here.
  repaints.push(() => { st.lastKey = ''; });

  const face = new THREE.Mesh(new THREE.PlaneGeometry(ST.boardWidth, ST.boardHeight), st.boardMat);
  face.position.z = 0.009;
  board.add(face);

  // Brass surround and hoods, on one material so the whole fitting comes up
  // and goes away together.
  const trim = new THREE.MeshStandardMaterial({
    color: COCKPIT.frameColour, roughness: 0.45, metalness: 0.75,
    emissive: COCKPIT.frameColour, emissiveIntensity: 0,
    transparent: true, opacity: 0
  });
  st.lit.push(trim);
  st.fade = [st.boardMat, trim];

  // A flat backing plate rather than a box: a transparent box shows its own
  // far faces through its near ones while it fades, and the 14 mm of lip was
  // never going to be missed from three quarters of a metre away.
  const frame = new THREE.Mesh(
    new THREE.PlaneGeometry(ST.boardWidth + 0.022, ST.boardHeight + 0.022), trim
  );
  frame.position.z = 0.002;
  board.add(frame);

  // Two hooded lamps over the board, the give away that a station is live.
  const hoodGeo = new THREE.ConeGeometry(0.016, 0.024, 8, 1, true);
  for (let s = -1; s <= 1; s += 2) {
    const hood = new THREE.Mesh(hoodGeo, trim);
    hood.position.set(s * ST.boardWidth * 0.34, ST.boardHeight * 0.5 + 0.024, 0.02);
    hood.rotation.x = Math.PI * 0.62;
    board.add(hood);
  }

  /* ---------- the bench ---------- */

  const bench = new THREE.Group();
  bench.position.copy(arc(v, yaw, ST.benchRadius, ST.benchY));
  bench.rotation.y = yaw;
  cockpit.add(bench);

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(ST.benchWidth, 0.026, ST.benchDepth), dmg.panelMat
  );
  bench.add(top);

  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(ST.benchWidth + 0.016, 0.014, 0.014), brass
  );
  rail.position.set(0, 0.010, ST.benchDepth * 0.5);
  bench.add(rail);

  // Legs down to the deck, so the bench is furniture and not a floating slab.
  const legGeo = new THREE.CylinderGeometry(0.008, 0.010, 0.14, 6);
  for (let s = -1; s <= 1; s += 2) {
    const leg = new THREE.Mesh(legGeo, brass);
    leg.position.set(s * ST.benchWidth * 0.42, -0.083, 0);
    bench.add(leg);
  }

  if (id === 'craft') buildMoulds(st, bench, brass);
  else buildRepairRig(st, bench, brass, dark);

  return st;
}

/**
 * Three moulds on the workbench, one per recipe, each in the colour of the
 * good it beats out. The one the bench would build next stands lit and raised,
 * which is the whole interface: no menu, one key.
 */
function buildMoulds(st, bench, brass) {
  const padGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.018, 6);
  const ringGeo = new THREE.TorusGeometry(0.046, 0.005, 6, 18);

  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    const col = ST.goodColour[r.id] || 0xc9a227;

    // The bench top is 26 mm thick and centred on the group, so its surface is
    // 13 mm up. Everything on the bench is stacked from there.
    const holder = new THREE.Group();
    holder.position.set((i - (RECIPES.length - 1) / 2) * ST.slotOffsetX, 0.013, 0);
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

    st.slots.push({ id: r.id, holder, padMat, ringMat, baseY: 0.013 });
  }
}

/** The maintenance rig: a scarred hull plate, a patch hopper and a valve wheel. */
function buildRepairRig(st, bench, brass, dark) {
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

  // The ore hopper. Lights when there is enough of the patch ore aboard.
  const cost = safeRepairCost();
  const oreCol = (cost && ORE[cost.ore]) ? ORE[cost.ore].col : 0xe0603f;
  st.hopperMat = new THREE.MeshStandardMaterial({
    color: oreCol, emissive: oreCol, emissiveIntensity: 0, roughness: 0.5
  });
  const hopper = new THREE.Mesh(new THREE.ConeGeometry(0.030, 0.05, 8), st.hopperMat);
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
  st.wheel = wheel;
}

/**
 * Room for the word on a station sign: the plate inside its border, less the
 * arrow and a margin the other side.
 */
const SIGN_TEXT_W = 182;

/**
 * A small stencil sign on the console coaming with an arrow, pointing at a
 * station off to one side.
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

    // Arrow, drawn rather than typed so no font can lose it.
    g.beginPath();
    if (dir < 0) { g.moveTo(24, 43); g.lineTo(52, 26); g.lineTo(52, 60); }
    else { g.moveTo(232, 43); g.lineTo(204, 26); g.lineTo(204, 60); }
    g.closePath();
    g.fillStyle = '#c9a227';
    g.fill();

    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
  };
  paint();
  repaints.push(() => { paint(); tex.needsUpdate = true; });

  const mat = new THREE.MeshStandardMaterial({
    map: tex, emissive: 0xffffff, emissiveMap: tex,
    emissiveIntensity: 0.3, roughness: 0.7, metalness: 0.1
  });

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(ST.signWidth, ST.signHeight), mat);
  sign.position.copy(arc(v, yaw, ST.signRadius, ST.signY));
  faceEye(sign);
  cockpit.add(sign);
  return mat;
}

/* ---------- station boards ---------- */

/**
 * Repaint a station board, but only when the words would change. A canvas
 * upload every frame is the kind of thing that quietly costs ten frames a
 * second on a phone.
 * @param {Object} st
 * @param {string|null} pick what the bench would build next
 * @param {boolean} canPatch is a hull patch legal right now
 */
function refreshBoard(st, pick, canPatch) {
  if (!st.ctx) return;

  if (st.id === 'craft') {
    const key = 'c|' + (pick || '-');
    if (key === st.lastKey) return;
    st.lastKey = key;
    drawCraftBoard(st.ctx, pick ? RECIPES.find(x => x.id === pick) : null);
  } else {
    const key = 'r|' + S.hull + '/' + S.hullMax + '|' + (canPatch ? 1 : 0);
    if (key === st.lastKey) return;
    st.lastKey = key;
    drawRepairBoard(st.ctx, safeRepairCost(), canPatch);
  }
  st.tex.needsUpdate = true;
}

/**
 * The board is a 512 by 350 canvas mapped onto a plate that subtends about 23
 * degrees across when the pilot is turned to it, so a pixel here is roughly a
 * pixel and a half on a 1600 wide window. That is the whole reason the type is
 * this size: anything smaller stops being readable at a glance, which is the
 * only thing these boards are for.
 */
const BOARD_W = 512, BOARD_H = 350, BOARD_M = 30;
/** usable width inside the margins */
const BOARD_INNER = BOARD_W - BOARD_M * 2;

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

/** Shared board furniture: plate, bevel, rivets and the stencil eyebrow. */
function boardPlate(g, caption) {
  g.clearRect(0, 0, BOARD_W, BOARD_H);
  const bg = g.createLinearGradient(0, 0, 0, BOARD_H);
  bg.addColorStop(0, '#2c3439');
  bg.addColorStop(1, '#171d21');
  g.fillStyle = bg;
  g.fillRect(0, 0, BOARD_W, BOARD_H);
  g.strokeStyle = 'rgba(255,255,255,0.10)';
  g.lineWidth = 5;
  g.strokeRect(8, 8, BOARD_W - 16, BOARD_H - 16);
  rivets(g, BOARD_W, BOARD_H, 19, 62);

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.font = '600 28px ' + MONO;
  g.fillStyle = '#c9a227';
  g.fillText(caption, BOARD_M, 60);
  g.fillRect(BOARD_M, 74, BOARD_INNER, 3);
}

/**
 * A pill at the foot of a board carrying the one instruction.
 * @param {CanvasRenderingContext2D} g
 * @param {string} text
 * @param {boolean} ready green when the action will work, red when it will not
 */
function boardPill(g, text, ready) {
  const w = BOARD_INNER, h = 64, x = BOARD_M, y = 252;
  g.fillStyle = ready ? '#16221c' : '#241413';
  g.fillRect(x, y, w, h);
  g.strokeStyle = ready ? '#7fd1a6' : '#c4342b';
  g.lineWidth = 4;
  g.strokeRect(x, y, w, h);
  g.fillStyle = ready ? '#bdf5d8' : '#ffb3a3';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fitFont(g, text, 38, STENCIL, w - 24);
  g.fillText(text, x + w / 2, y + h / 2 + 2);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
}

/**
 * @param {CanvasRenderingContext2D} g
 * @param {Object|null} recipe the thing the bench would build next
 */
function drawCraftBoard(g, recipe) {
  boardPlate(g, 'WORKBENCH');

  if (!recipe) {
    g.font = '600 46px ' + STENCIL;
    g.fillStyle = '#8f887a';
    g.fillText('NOTHING TO', BOARD_M, 148);
    g.fillText('BUILD YET', BOARD_M, 200);
    boardPill(g, 'MINE MORE ORE', false);
    return;
  }

  const name = recipe.name.toUpperCase();
  fitFont(g, name, 48, STENCIL, BOARD_INNER);
  g.fillStyle = '#e9e2d2';
  g.fillText(name, BOARD_M, 146);

  // The bill of ore, as coloured chips a child can match to the manifest.
  // Two chips have to share the width, so the chip type is sized from the
  // longest label rather than fixed.
  const keys = Object.keys(recipe.cost);
  const labels = keys.map(k => recipe.cost[k] + ' ' + ORE[k].name.toUpperCase());
  const pad = 44, gap = 12;
  let size = 26;
  g.font = '600 ' + size + 'px ' + MONO;
  while (size > 14 && chipRun(g, labels, pad, gap) > BOARD_INNER) {
    size -= 2;
    g.font = '600 ' + size + 'px ' + MONO;
  }

  let x = BOARD_M;
  for (let i = 0; i < keys.length; i++) {
    const w = g.measureText(labels[i]).width + pad;
    g.fillStyle = '#0f1315';
    g.fillRect(x, 172, w, 44);
    g.fillStyle = css(ORE[keys[i]].col);
    g.fillRect(x + 10, 186, 16, 16);
    g.fillStyle = '#e9e2d2';
    g.fillText(labels[i], x + 34, 203);
    x += w + gap;
  }

  boardPill(g, 'PRESS E TO BUILD', true);
}

/**
 * Total width of a row of ore chips at the current font.
 * @param {CanvasRenderingContext2D} g
 * @param {string[]} labels @param {number} pad @param {number} gap
 * @returns {number}
 */
function chipRun(g, labels, pad, gap) {
  let w = -gap;
  for (let i = 0; i < labels.length; i++) w += g.measureText(labels[i]).width + pad + gap;
  return w;
}

/**
 * @param {CanvasRenderingContext2D} g
 * @param {{ore:string, amount:number, hull:number}|null} cost
 * @param {boolean} can
 */
function drawRepairBoard(g, cost, can) {
  boardPlate(g, 'REPAIR BAY');

  const frac = S.hullMax > 0 ? Math.max(0, Math.min(1, S.hull / S.hullMax)) : 0;

  const big = 'HULL ' + Math.round(S.hull);
  fitFont(g, big, 58, STENCIL, BOARD_INNER);
  g.fillStyle = frac <= COCKPIT.hullCriticalAt ? '#ff5a3c'
    : frac <= COCKPIT.hullWarnAt ? '#f0a03f' : '#e9e2d2';
  g.fillText(big, BOARD_M, 152);
  g.font = '600 26px ' + MONO;
  g.fillStyle = '#8f887a';
  g.fillText('OF ' + S.hullMax, BOARD_M, 188);

  // Hull bar.
  g.fillStyle = '#0b0e10';
  g.fillRect(BOARD_M, 204, BOARD_INNER, 28);
  g.fillStyle = frac <= COCKPIT.hullCriticalAt ? '#c4342b'
    : frac <= COCKPIT.hullWarnAt ? '#c9a227' : '#7fd1a6';
  g.fillRect(BOARD_M + 3, 207, Math.max(2, (BOARD_INNER - 6) * frac), 22);

  if (!cost) {
    boardPill(g, 'NO PATCH KIT', false);
    return;
  }
  const oreName = ORE[cost.ore] ? ORE[cost.ore].name.toUpperCase() : 'ORE';
  if (S.hull >= S.hullMax) boardPill(g, 'HULL IS SOUND', false);
  else if (!can) boardPill(g, 'NEED ' + cost.amount + ' ' + oreName, false);
  else boardPill(g, 'PRESS E, ' + cost.amount + ' ' + oreName, true);
}

/* ============================================================
   THE ECONOMY, HELD AT ARM'S LENGTH

   `economy.js` belongs to another module and grows its own way. Every call out
   of the cockpit is guarded, because a missing function must never be able to
   throw inside the frame loop.
   ============================================================ */

/** @returns {string|null} the recipe the bench would build next */
function safeNextCraft() {
  try {
    if (typeof economy.nextCraftId === 'function') return economy.nextCraftId();
    if (typeof economy.canCraftNow === 'function') {
      for (let i = 0; i < RECIPES.length; i++) {
        if (economy.canCraftNow(RECIPES[i].id)) return RECIPES[i].id;
      }
    }
  } catch (err) { /* a broken rule must not stop the ship flying */ }
  return null;
}

/** @returns {boolean} did a crate get made */
function safeCraft() {
  try {
    if (typeof economy.craftNow === 'function') return !!economy.craftNow();
    const pick = safeNextCraft();
    if (pick && typeof economy.craft === 'function') return !!economy.craft(pick);
  } catch (err) { /* ignore */ }
  return false;
}

/** @returns {{ore:string, amount:number, hull:number}|null} */
function safeRepairCost() {
  try {
    if (typeof economy.repairCost !== 'function') return null;
    const c = economy.repairCost();
    if (!c) return null;
    // Tolerate a bare number, in case the rule ever becomes a flat price.
    if (typeof c === 'number') return { ore: ORE_KEYS[0], amount: c, hull: 0 };
    return { ore: c.ore || ORE_KEYS[0], amount: c.amount || 0, hull: c.hull || 0 };
  } catch (err) { return null; }
}

/** @returns {boolean} */
function safeCanRepair() {
  try {
    if (typeof economy.canRepairNow === 'function') return !!economy.canRepairNow();
  } catch (err) { /* ignore */ }
  return false;
}

/** @returns {boolean} did the hull get patched */
function safeRepair() {
  try {
    if (typeof economy.repairNow === 'function') return !!economy.repairNow();
  } catch (err) { /* ignore */ }
  return false;
}

/* ============================================================
   BATTLE DAMAGE
   ============================================================ */

function buildDamage(brass) {
  /* ---------- cracked canopy ---------- */

  // A shell just inside the glass covering the forward hemisphere. phi runs
  // from PI at the pilot's right, through 3*PI/2 dead ahead, to 2*PI at the
  // left, so u = 0.5 on the texture is straight down the nose.
  const { ctx, tex } = canvasTexture(1024, 512);
  dmg.crackCtx = ctx;
  dmg.crackTex = tex;
  dmg.crackMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, side: THREE.BackSide
  });
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(DM.crackRadius, 24, 16, Math.PI, Math.PI, Math.PI * 0.22, Math.PI * 0.56),
    dmg.crackMat
  );
  shell.renderOrder = 6;
  shell.visible = false;
  dmg.crackShell = shell;
  cockpit.add(shell);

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

/**
 * Repaint the crack web for a damage stage. Called at most four times a leg.
 *
 * Sites are fixed, so a stage is always the same picture and a repair always
 * clears the same glass. They sit off to the sides on purpose: a ten year old
 * must still be able to see what is flying at them.
 *
 * @param {number} stage 0 to 4
 */
function drawCracks(stage) {
  const g = dmg.crackCtx;
  if (!g) return;
  g.clearRect(0, 0, 1024, 512);
  if (stage <= 0) { dmg.crackTex.needsUpdate = true; return; }

  // u = 0 is hard right, 0.5 is dead ahead, 1 is hard left.
  const sites = [
    [0.17, 0.40, 190], [0.84, 0.58, 175], [0.33, 0.71, 150], [0.67, 0.28, 165]
  ];

  for (let s = 0; s < Math.min(stage, sites.length); s++) {
    const cx = sites[s][0] * 1024;
    const cy = sites[s][1] * 512;
    const reach = sites[s][2];
    // Deterministic wobble, so no two sites look alike and none ever change.
    const seed = s * 7.13;

    g.lineCap = 'round';

    // A dark bruise first, then the bright fracture over it, so the web reads
    // against a blazing amber sky as well as against cloud.
    for (let pass = 0; pass < 2; pass++) {
      g.strokeStyle = pass === 0 ? 'rgba(10,12,14,0.55)' : 'rgba(226,244,255,0.92)';
      g.lineWidth = pass === 0 ? 7 : 2.6;

      const spokes = 7;
      for (let i = 0; i < spokes; i++) {
        const a = (i / spokes) * Math.PI * 2 + seed;
        let x = cx, y = cy, len = 0;
        const total = reach * (0.55 + ((i * 3 + s) % 5) * 0.11);
        g.beginPath();
        g.moveTo(x, y);
        while (len < total) {
          const step = total / 4;
          const jitter = (((i * 13 + s * 29 + len) % 17) / 17 - 0.5) * 0.55;
          x += Math.cos(a + jitter) * step;
          y += Math.sin(a + jitter) * step * 0.6;
          len += step;
          g.lineTo(x, y);
        }
        g.stroke();
      }

      // Two ragged rings around the impact.
      for (let r = 1; r <= 2; r++) {
        g.beginPath();
        const rad = reach * 0.16 * r;
        for (let i = 0; i <= 12; i++) {
          const a = (i / 12) * Math.PI * 2 + seed;
          const wob = 1 + (((i * 5 + r) % 4) / 4 - 0.5) * 0.35;
          const x = cx + Math.cos(a) * rad * wob;
          const y = cy + Math.sin(a) * rad * wob * 0.6;
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.closePath();
        g.stroke();
      }
    }

    // The struck point itself, milky white.
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(cx, cy, 9, 0, Math.PI * 2);
    g.fill();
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
  let stage = 0;
  for (let i = 0; i < DM.stages.length; i++) if (frac <= DM.stages[i]) stage = i + 1;

  if (stage !== dmg.stage) {
    dmg.stage = stage;
    drawCracks(stage);
  }

  dmg.crackMat.opacity = (stage / DM.stages.length) * DM.crackOpacity;
  // Sound glass is not drawn at all, rather than drawn empty.
  dmg.crackShell.visible = dmg.crackMat.opacity > 0.01;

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
      vel[i * 3 + 1] -= 1.6 * dt;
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
      dmg.smokeTimer = 0.16 + Math.random() * 0.12;
      for (let i = 0; i < dmg.smoke.length; i++) {
        const s = dmg.smoke[i];
        if (s.visible) continue;
        s.visible = true;
        s.position.set(
          (Math.random() - 0.5) * 1.4,
          -0.6 + Math.random() * 0.5,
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
 * Drive the instruments, the stations and the damage.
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

  // The stations are the mid flight economy, and they must keep working when
  // the cabin itself is not being drawn. Bailing out on `cockpit.visible` here
  // meant a player who chose the chase camera on the deck could never craft or
  // patch for the whole leg, and was told to look left or right in a view with
  // no head to turn.
  if (!cockpit.visible) {
    updateStations(dt, t, leg);
    return;
  }

  const sweep = COCKPIT.needleSweep * DEG;
  const blink = 0.5 + 0.5 * Math.sin(t * 12);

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

  updateStations(dt, t, leg);
}

/**
 * Focus, lighting and read outs for the three stations.
 * @param {number} dt @param {number} t @param {{t:number}|null} leg
 */
/**
 * Which station the pilot is at: 0 the controls, 1 the workbench, 2 the
 * repair bay. Index into `stations`.
 */
let selected = 0;

/**
 * Turn to a station, swinging the chair round to face it.
 * @param {number} i index into stations
 */
export function selectStation(i) {
  const n = (i | 0);
  if (n === selected) return;
  if (n < 0 || n >= stations.length) return;
  selected = n;

  // The camera only swings in first person. In chase view there is no head to
  // turn, so the station simply becomes the active one and its board lights.
  const st = stations[selected];
  setLookLock(selected === 0 || S.view !== 'cockpit' ? null : st.yaw);
  if (st) st.flash = 1;
  emit('station:select', { id: st ? st.id : 'pilot', index: selected });
}

/**
 * Press the key for a station you are already at and you turn back to the
 * controls. One key, two directions, which is one less thing to explain.
 * @param {number} i
 */
export function toggleStation(i) {
  selectStation(selected === i ? 0 : i);
}

/** @returns {boolean} is the pilot away from the flight controls */
export function stationActive() { return selected !== 0; }

/** @returns {string} id of the station in use */
export function activeStation() {
  const st = stations[selected];
  return st ? st.id : 'pilot';
}

function updateStations(dt, t, leg) {
  const flying = !!leg && S.mode === 'flight';

  // Which station the pilot is at is now a DECISION, not a consequence of
  // where the mouse happens to be resting. That matters three ways: turning
  // to the bench is deliberate, the boards cannot flicker as the head drifts
  // past a boundary, and it works identically in chase view and on touch,
  // neither of which can turn a head at all.
  if (!flying && selected !== 0) selectStation(0);
  focused = stations[selected] || stations[0];

  const pulse = 0.5 + 0.5 * Math.sin(t * 4.5);

  // Asked once a frame and handed round, rather than three times each.
  const pick = safeNextCraft();
  const canPatch = safeCanRepair();

  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const want = st === focused ? 1 : 0;
    // Boards leave faster than they arrive, so turning back to the flight view
    // clears the periphery promptly rather than trailing half a second of sign.
    st.ease += (want - st.ease) * Math.min(1, dt * (want > st.ease ? 9 : 16));
    if (st.flash > 0) st.flash = Math.max(0, st.flash - dt * 1.6);

    if (st.boardMat) {
      // A board only exists while the pilot is turned to it. Below the
      // threshold the whole fitting is dropped from the draw, which is what
      // keeps the forward view clean at any window aspect.
      const shown = st.ease > ST.boardShowAt;
      st.boardGroup.visible = shown;

      if (shown) {
        refreshBoard(st, pick, canPatch);
        const glow = ST.dimEmissive + (ST.litEmissive - ST.dimEmissive) * st.ease + st.flash * 1.4;
        st.boardMat.emissiveIntensity = glow;
        for (let j = 0; j < st.fade.length; j++) st.fade[j].opacity = st.ease;
        for (let j = 0; j < st.lit.length; j++) st.lit[j].emissiveIntensity = st.ease * 0.55 + st.flash;
      }
    }

    // The signs pulse when their station has something worth doing, which is
    // how a child finds out the stations exist at all.
    if (st.signMat) {
      const wants = flying && (st.id === 'craft' ? !!pick : canPatch);
      st.signMat.emissiveIntensity = wants ? 0.5 + pulse * 1.5 : 0.25 + st.ease * 0.4;
    }
  }

  // The workbench moulds: the one that is next up stands lit and raised.
  const craft = stations[1];
  if (craft.slots && craft.slots.length) {
    for (let i = 0; i < craft.slots.length; i++) {
      const slot = craft.slots[i];
      const on = slot.id === pick;
      // Banked down hard when the pilot is not turned to the bench. A bright
      // ember low in the periphery competes with the drifters for attention,
      // and the arrow signs are already carrying that job.
      slot.padMat.emissiveIntensity = on ? 0.15 + craft.ease * 0.8 + craft.flash * 2 : 0.04;
      slot.ringMat.emissiveIntensity = on ? 0.25 + craft.ease * 1.35 : 0;
      const lift = on && !reduceMotion ? 0.010 + Math.sin(t * 3) * 0.003 : 0;
      slot.holder.position.y = slot.baseY + lift;
    }
  }

  // The repair hopper lights when there is ore in it, and the wheel unwinds
  // after a patch.
  const rep = stations[2];
  if (rep.hopperMat) rep.hopperMat.emissiveIntensity = canPatch ? 0.15 + rep.ease * 0.95 : 0.05;
  if (rep.wheel && rep.wheelSpin > 0) {
    const step = Math.min(rep.wheelSpin, dt * 9);
    rep.wheel.rotation.z += step;
    rep.wheelSpin -= step;
  }

  // Attention is a zero sum thing. When the pilot turns away, the destination
  // projection steps back rather than shouting over the bench.
  if (hud.mesh) {
    const away = Math.max(stations[1].ease, stations[2].ease);
    hud.mesh.material.opacity = 1 - away * 0.7;
  }

  // A finger cannot turn the pilot's head, so touch players get the two
  // actions as buttons instead. Written only when the answer changes.
  const wantBar = flying && touchActive;
  if (touchBar && wantBar !== touchBarOn) {
    touchBarOn = wantBar;
    touchBar.style.display = wantBar ? 'flex' : 'none';
  }
}

/* ============================================================
   THE ACTION KEY
   ============================================================ */

/**
 * Do the work at whichever station the pilot is facing.
 * One key, one action, whatever you are looking at.
 * @param {'craft'|'repair'} [force] used by the touch buttons, which have no head
 */
function act(force) {
  if (S.mode !== 'flight') return;

  // Read the SELECTION, not the drawn focus. `focused` is set in the frame
  // loop, so a keypress in a frame that has not run yet, or in a view where
  // the cabin is not drawn at all, would otherwise act on a stale station.
  const st0 = stations[selected];
  const id = force || (st0 ? st0.id : 'pilot');

  if (id === 'craft') {
    const st = stations[1];
    if (safeCraft()) st.flash = 1;
    return;
  }
  if (id === 'repair') {
    const st = stations[2];
    if (safeRepair()) { st.flash = 1; st.wheelSpin = Math.PI * 2; }
    return;
  }

  // At the controls. Name the keys rather than doing nothing at all.
  emit('toast', { msg: 'Q FOR THE BENCH, E FOR REPAIRS', tone: 'info' });
}

function wire() {
  // Our own listener, because flight/input.js is another module's and these
  // are not flight controls.
  //
  //   Q  turn to the workbench, press again to turn back
  //   E  turn to the repair bay, press again to turn back
  //   SPACE  do the work, while you are at a station
  //
  // Space is the gun at the pilot station and the tool at the other two. You
  // cannot shoot while you are turned round working a bench, which is the
  // whole tension of leaving the controls mid leg.
  window.addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (S.mode !== 'flight') return;
    const k = e.key.toLowerCase();

    if (k === 'q') { e.preventDefault(); toggleStation(1); return; }
    if (k === 'e') { e.preventDefault(); toggleStation(2); return; }
    if (k === 'escape') { e.preventDefault(); selectStation(0); return; }

    // Enter still works for anyone who reaches for it, and space is the
    // natural "use it" key once the gun is out of the way.
    if ((k === ' ' || k === 'enter') && selected !== 0) {
      e.preventDefault();
      act();
    }
  });

  // A hit throws sparks off the panel wherever it landed on the hull.
  on('ship:damage', () => { if (S.mode === 'flight') fireSparks(); });

  // Anything that changes the hull re-derives the whole cabin next frame.
  on('ship:heal', () => { dmg.lastFrac = -1; });
  on('ship:patch', () => { dmg.lastFrac = -1; });
  on('leg:start', () => {
    dmg.lastFrac = -1;
    for (let i = 0; i < stations.length; i++) stations[i].lastKey = '';
  });

  // The per frame update stops when the cabin is hidden, so the bar has to be
  // put away explicitly rather than waiting for a frame that never comes.
  on('leg:end', hideTouchBar);

  buildTouchBar();
}

/**
 * Touch players steer by dragging, so the mouse free look is not available to
 * them and they can never turn to a station. They get the same two actions as
 * plain buttons instead.
 *
 * Built here rather than in the HUD because these controls belong to the
 * cockpit and only exist while the cockpit does.
 */
function buildTouchBar() {
  // On touch the two buttons are the switch AND the tool: the first tap turns
  // the chair, the second does the work. Same two step as the keyboard, with
  // no key to know about.
  if (typeof document === 'undefined') return;

  const bar = document.createElement('div');
  bar.id = 'cp_stationbar';
  // Sat above the gauges rather than beside them, because on a narrow phone
  // the bottom row is already full.
  bar.style.cssText =
    'position:fixed;left:50%;bottom:104px;transform:translateX(-50%);' +
    'display:none;gap:10px;z-index:4;pointer-events:auto';

  const make = (label, id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText =
      'font-family:"Black Ops One",Impact,sans-serif;font-size:13px;letter-spacing:.1em;' +
      'padding:12px 18px;color:#1a1206;border:2px solid #0b0d0e;border-radius:3px;' +
      'background:linear-gradient(180deg,#e2bc48,#c9a227 55%,#8a6f1c);' +
      'box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 3px 0 #4a3a10';
    // Stop the press reaching the window listeners that steer and fire.
    b.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      // First tap turns the chair to that station, second does the work.
      const want = id === 'craft' ? 1 : 2;
      if (selected !== want) selectStation(want);
      else act(id);
    });
    b.addEventListener('click', e => { e.stopPropagation(); });
    return b;
  };

  bar.appendChild(make('BUILD', 'craft'));
  bar.appendChild(make('PATCH', 'repair'));
  document.body.appendChild(bar);
  touchBar = bar;
}

/** Put the touch controls away. */
function hideTouchBar() {
  touchBarOn = false;
  if (touchBar) touchBar.style.display = 'none';
}

/** Show or hide the whole cabin. @param {boolean} v */
export function setCockpitVisible(v) {
  if (cockpit) cockpit.visible = v;
}
