/**
 * The first person cockpit: a glass capsule in a brass rib cage.
 *
 * This is a real object in the world, parented to the hull, not a screen
 * overlay. It parallaxes when the ship banks, it is lit by the same sun as
 * everything else, and the amber of the gas giant lands on the brass.
 *
 * The capsule is deliberately open. A ten year old needs to see what is coming
 * at them, so the glass is nearly clear and the ribs are thin. Everything solid
 * sits below the eye line: the deck plate and the curved console.
 *
 * The group origin IS the pilot's eye, so every part below is positioned in
 * eye relative coordinates. Keep it in step with CAMERA.cockpit.offset.
 */

import * as THREE from 'three';
import { COCKPIT, CAMERA, LEG, ORE, ORE_KEYS } from '../data.js';
import { matte } from './setup.js';
import { ship } from './ship.js';
import { S, oreTotal } from '../state.js';

/** @type {THREE.Group} */
export let cockpit = null;

/** Instruments that need per frame updates. */
const inst = {
  hullNeedle: null,
  holdNeedle: null,
  hullLamp: null,
  holdLamp: null,
  oreLamps: [],
  legBar: null,
  yoke: null
};

/** The projected head up display. */
const hud = { canvas: null, ctx: null, tex: null, mesh: null, lastText: '' };

const DEG = Math.PI / 180;

export function buildCockpit() {
  cockpit = new THREE.Group();
  cockpit.position.set(
    CAMERA.cockpit.offset.x,
    CAMERA.cockpit.offset.y,
    CAMERA.cockpit.offset.z
  );

  const brass = matte(COCKPIT.frameColour);
  const panel = matte(COCKPIT.panelColour);
  const dark = matte(0x161b1e);
  const R = COCKPIT.capsuleRadius;

  /* ---------- the glass capsule ---------- */

  // Barely there. Enough to catch a highlight and read as glass, not enough
  // to fog the view.
  const glass = new THREE.Mesh(
    new THREE.SphereGeometry(R, 28, 20),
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

  /* ---------- brass rib cage ---------- */

  const ribGeo = new THREE.TorusGeometry(R, COCKPIT.ribThickness, 6, 40);

  // Meridian ribs, running front to back over the top. Offset by half a step
  // so that no rib runs straight through the middle of the forward view.
  const ribStep = Math.PI / COCKPIT.ribCount;
  for (let i = 0; i < COCKPIT.ribCount; i++) {
    const rib = new THREE.Mesh(ribGeo, brass);
    rib.rotation.y = i * ribStep + ribStep / 2;
    cockpit.add(rib);
  }

  // Canopy ring, set above the sightline. A frame member at eye level would
  // cut the horizon in half, which is the one place it must not be.
  const equator = new THREE.Mesh(new THREE.TorusGeometry(R * 0.94, 0.014, 6, 44), brass);
  equator.rotation.x = Math.PI / 2;
  equator.position.y = 0.27;
  cockpit.add(equator);

  const crown = new THREE.Mesh(new THREE.TorusGeometry(R * 0.55, 0.013, 6, 32), brass);
  crown.rotation.x = Math.PI / 2;
  crown.position.y = R * 0.80;
  cockpit.add(crown);

  /* ---------- deck plate ---------- */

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

  /* ---------- curved console ---------- */

  // A band of angled panels on an arc in front of the pilot. Faceted rather
  // than smooth, which suits the riveted look and keeps the dials flat.
  const n = COCKPIT.consolePanels;
  const spread = COCKPIT.consoleSpreadDeg * DEG;
  const cr = COCKPIT.consoleRadius;

  const panelGeo = new THREE.BoxGeometry(COCKPIT.panelWidth, COCKPIT.panelThickness, COCKPIT.panelDepth);
  const lipGeo = new THREE.BoxGeometry(COCKPIT.panelWidth + 0.012, 0.018, 0.018);

  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) * spread;
    const seg = new THREE.Mesh(panelGeo, panel);
    seg.position.set(Math.sin(a) * cr, COCKPIT.consoleY, -Math.cos(a) * cr);
    seg.rotation.y = a;
    seg.rotation.x = -0.42;
    cockpit.add(seg);

    // Brass lip along the leading edge of each panel.
    const lip = new THREE.Mesh(lipGeo, brass);
    lip.position.set(Math.sin(a) * (cr + 0.055), COCKPIT.consoleY + 0.042, -Math.cos(a) * (cr + 0.055));
    lip.rotation.y = a;
    cockpit.add(lip);
  }

  // Two dials, hull on the left, hold on the right, on the panels either side
  // of centre so the pilot's forward view stays clear.
  inst.hullNeedle = addDial(-spread, 0xc4342b);
  inst.holdNeedle = addDial(spread, 0x7fd1a6);

  inst.hullLamp = addLamp(-spread, 0xc4342b);
  inst.holdLamp = addLamp(spread, 0xe8c27a);

  // Three ore lamps on the centre panel, one per ore type.
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.021, 8, 6),
      new THREE.MeshStandardMaterial({
        color: ORE[ORE_KEYS[i]].col,
        emissive: ORE[ORE_KEYS[i]].col,
        emissiveIntensity: 0.2,
        roughness: 0.4
      })
    );
    lamp.position.set(-0.058 + i * 0.058, COCKPIT.consoleY + 0.028, -cr + 0.045);
    cockpit.add(lamp);
    inst.oreLamps.push(lamp);
  }

  // Leg progress bar across the centre panel.
  const barTrack = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.014, 0.014), dark);
  barTrack.position.set(0, COCKPIT.consoleY + 0.055, -cr + 0.020);
  cockpit.add(barTrack);

  inst.legBar = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.018, 0.018),
    new THREE.MeshStandardMaterial({
      color: 0x7fd1a6, emissive: 0x7fd1a6, emissiveIntensity: 1.4, roughness: 0.3
    })
  );
  inst.legBar.position.set(-0.15, COCKPIT.consoleY + 0.055, -cr + 0.020);
  inst.legBar.scale.x = 0.001;
  cockpit.add(inst.legBar);

  /* ---------- control column ---------- */

  // Small, and set low and forward so it sits under the console rather than
  // filling the bottom of the screen.
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.020, 0.18, 8), brass);
  column.position.set(0, COCKPIT.deckY + 0.09, -0.33);
  column.rotation.x = 0.20;
  cockpit.add(column);

  const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 8, 18), dark);
  yoke.position.set(0, COCKPIT.deckY + 0.18, -0.348);
  yoke.rotation.x = Math.PI / 2 + 0.20;
  cockpit.add(yoke);
  inst.yoke = yoke;

  /* ---------- projected head up display ---------- */

  buildHud();

  /* ---------- cabin light ---------- */

  // Without this the console is a black silhouette against a bright sky,
  // which is exactly what we do not want.
  const cabinLight = new THREE.PointLight(0xffc98a, 0.45, 1.9, 2);
  cabinLight.position.set(0, 0.10, -0.10);
  cockpit.add(cabinLight);

  ship.add(cockpit);
  return cockpit;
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
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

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

  hud.canvas = c;
  hud.ctx = c.getContext('2d');
  hud.tex = tex;
  hud.mesh = mesh;
  drawHud('—', 0, 0);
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

  g.font = '600 20px "Share Tech Mono", ui-monospace, monospace';
  g.fillStyle = DIM;
  g.textBaseline = 'alphabetic';
  g.fillText('DESTINATION', 62, 34);

  // The lit destination lamp.
  g.beginPath();
  g.arc(34, 27, 11, 0, Math.PI * 2);
  g.fillStyle = GLASS;
  g.fill();
  g.beginPath();
  g.arc(34, 27, 17, 0, Math.PI * 2);
  g.strokeStyle = DIM;
  g.lineWidth = 2;
  g.stroke();

  g.font = '600 38px "Black Ops One", Impact, sans-serif';
  g.fillStyle = GLASS;
  g.fillText(String(station).toUpperCase(), 60, 76);

  // Distance to run, right aligned.
  g.textAlign = 'right';
  g.font = '600 20px "Share Tech Mono", ui-monospace, monospace';
  g.fillStyle = DIM;
  g.fillText('TO RUN', 496, 34);

  g.font = '600 38px "Black Ops One", Impact, sans-serif';
  g.fillStyle = GLASS;
  g.fillText(formatDistance(remaining), 496, 76);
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
 * A dial face with a needle pivoted at its centre, sitting on the console arc.
 * @param {number} angle radians around the arc, 0 is dead ahead
 * @param {number} colour
 * @returns {THREE.Object3D} the needle pivot
 */
function addDial(angle, colour) {
  const TILT = -0.42;                       // matches the console panel angle
  const cr = COCKPIT.consoleRadius;
  const x = Math.sin(angle) * cr;
  const y = COCKPIT.consoleY + 0.030;
  const z = -Math.cos(angle) * cr;

  const RD = COCKPIT.dialRadius;

  const face = new THREE.Mesh(
    new THREE.CylinderGeometry(RD, RD, 0.008, 24),
    new THREE.MeshStandardMaterial({ color: 0x11161a, roughness: 0.5, metalness: 0.3 })
  );
  face.position.set(x, y, z);
  face.rotation.set(Math.PI / 2 + TILT, 0, 0);
  face.rotation.y = angle;
  cockpit.add(face);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(RD + 0.004, 0.009, 8, 24), matte(COCKPIT.frameColour));
  bezel.position.set(x, y, z);
  bezel.rotation.set(TILT, angle, 0);
  cockpit.add(bezel);

  // Pivot sits at the dial centre. Rotating it about z swings the needle.
  const pivot = new THREE.Object3D();
  pivot.position.set(x, y, z);
  pivot.rotation.set(TILT, angle, 0);
  cockpit.add(pivot);

  const needle = new THREE.Mesh(
    new THREE.BoxGeometry(0.007, 0.066, 0.007),
    new THREE.MeshStandardMaterial({
      color: colour, emissive: colour, emissiveIntensity: 1.3, roughness: 0.4
    })
  );
  // Offset so the needle sticks out from the pivot rather than through it,
  // and sits just proud of the dial face.
  needle.position.set(0, 0.033, 0.013);
  pivot.add(needle);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), matte(COCKPIT.frameColour));
  cap.position.set(0, 0, 0.015);
  pivot.add(cap);

  return pivot;
}

/**
 * A warning lamp just above a dial.
 * @param {number} angle @param {number} colour
 */
function addLamp(angle, colour) {
  const cr = COCKPIT.consoleRadius - 0.05;
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.017, 8, 6),
    new THREE.MeshStandardMaterial({
      color: colour, emissive: colour, emissiveIntensity: 0, roughness: 0.35
    })
  );
  lamp.position.set(Math.sin(angle) * cr, COCKPIT.consoleY + 0.075, -Math.cos(angle) * cr);
  cockpit.add(lamp);
  return lamp;
}

/**
 * Drive the instruments. Called every frame while the cockpit exists.
 * Cheap: a few rotations and material writes, no geometry churn.
 *
 * @param {number} t elapsed seconds
 * @param {{t:number,len:number}|null} leg
 * @param {number} vx lateral velocity, for the yoke
 */
export function updateCockpit(t, leg, vx) {
  if (!cockpit || !cockpit.visible) return;

  const sweep = COCKPIT.needleSweep * DEG;
  const blink = 0.5 + 0.5 * Math.sin(t * 12);

  // Hull needle, full sweep from empty to full.
  const hullFrac = S.hullMax > 0 ? Math.max(0, Math.min(1, S.hull / S.hullMax)) : 0;
  inst.hullNeedle.rotation.z = sweep - hullFrac * sweep * 2;

  // Hold needle.
  const holdFrac = S.hold > 0 ? Math.max(0, Math.min(1, oreTotal() / S.hold)) : 0;
  inst.holdNeedle.rotation.z = sweep - holdFrac * sweep * 2;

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
  const prog = leg ? Math.max(0.001, Math.min(1, leg.t / leg.len)) : 0.001;
  inst.legBar.scale.x = prog * 0.30;
  inst.legBar.position.x = -0.15 + (prog * 0.30) / 2;

  // The yoke turns with the steering. Small, but it sells the ship as a machine.
  if (inst.yoke) inst.yoke.rotation.y = -vx * 0.014;

  updateHud(leg);
}

/**
 * Repaint the projection only when the words would actually change.
 * A canvas upload every frame is the kind of thing that quietly costs you
 * ten frames a second on a phone.
 * @param {{t:number,len:number}|null} leg
 */
function updateHud(leg) {
  if (!hud.ctx) return;

  const station = S.mission ? S.mission.station : 'HOME BUOY';
  const progress = leg ? Math.max(0, Math.min(1, leg.t / leg.len)) : 0;
  // The leg is a fixed time, so distance to run follows straight from it.
  const total = LEG.length * LEG.forwardSpeed;
  const remaining = total * (1 - progress);

  const text = station + '|' + formatDistance(remaining);
  if (text === hud.lastText) return;
  hud.lastText = text;
  drawHud(station, remaining, progress);
}

/** @param {boolean} v */
export function setCockpitVisible(v) {
  if (cockpit) cockpit.visible = v;
}
