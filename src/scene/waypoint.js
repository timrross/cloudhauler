/**
 * The destination marker.
 *
 * The console tells you the dock is 2.1 km away, which is a number. This is
 * the thing that number is about: a real point out in the sky, sitting where
 * the dock actually is, that slides across the glass as you turn your head
 * and grows as you close on it. Look left and it goes right. Fly for a minute
 * and it is visibly nearer.
 *
 * It lives in the scene rather than in the cabin, because it is a place in the
 * world and not a sticker on the window. When the dock itself finally comes up
 * out of the murk the marker is already sitting on it, so the two read as the
 * same thing rather than as a label and a building.
 */

import * as THREE from 'three';
import { LEG, WAYPOINT } from '../data.js';
import { scene, camera } from './setup.js';

/** Scratch for the bearing to the dock. */
const _dir = new THREE.Vector3();
import { S } from '../state.js';
import { currentLeg } from '../flight/leg.js';
import { shipPos } from '../flight/pose.js';

/** @type {THREE.Group|null} */
let mark = null;
let ring = null;
let core = null;
let label = null;
let labelTex = null;
let labelCtx = null;
let lastLabel = '';

/** Reticle brackets, so it reads as something being tracked, not a decoration. */
const arms = [];

/**
 * A soft dot with a hard centre, drawn once and shared by the core and ring.
 * @param {number} inner @param {number} outer
 */
function beaconTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, inner, 32, 32, outer);
  rg.addColorStop(0, 'rgba(198,255,226,0.95)');
  rg.addColorStop(0.45, 'rgba(127,209,166,0.45)');
  rg.addColorStop(1, 'rgba(127,209,166,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build the marker. Call once, after the scene exists. */
export function buildWaypoint() {
  if (mark) return mark;

  mark = new THREE.Group();
  mark.visible = false;
  mark.renderOrder = 8;

  const beacon = beaconTexture(1, 30);

  core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: beacon,
    transparent: true,
    depthWrite: false,
    // Seen through cloud and fog, so it has to add light rather than sit in
    // front of the sky like a cut out.
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  core.scale.setScalar(WAYPOINT.coreSize);
  mark.add(core);

  ring = new THREE.Mesh(
    new THREE.RingGeometry(WAYPOINT.ringInner, WAYPOINT.ringOuter, 28),
    new THREE.MeshBasicMaterial({
      color: WAYPOINT.colour,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
      fog: false
    })
  );
  mark.add(ring);

  // Four brackets around the ring. They pull in as you close, which is the
  // cheapest possible way of saying "nearly there" without a word of text.
  const armGeo = new THREE.PlaneGeometry(WAYPOINT.armLength, WAYPOINT.armThick);
  const armMat = new THREE.MeshBasicMaterial({
    color: WAYPOINT.colour, transparent: true, opacity: 0.9,
    depthWrite: false, depthTest: false, fog: false
  });
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Mesh(armGeo, armMat);
    arm.rotation.z = i * Math.PI / 2;
    mark.add(arm);
    arms.push(arm);
  }

  // The name and the range, hung under the marker so they travel with it.
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  labelCtx = c.getContext('2d');
  labelTex = new THREE.CanvasTexture(c);
  labelTex.colorSpace = THREE.SRGBColorSpace;

  label = new THREE.Sprite(new THREE.SpriteMaterial({
    map: labelTex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  label.scale.set(WAYPOINT.labelWidth, WAYPOINT.labelWidth * (96 / 512), 1);
  label.position.y = -WAYPOINT.labelDrop;
  mark.add(label);

  scene.add(mark);
  return mark;
}

/**
 * @param {string} station
 * @param {number} metres
 */
function drawLabel(station, metres) {
  if (!labelCtx) return;
  const g = labelCtx;
  g.clearRect(0, 0, 512, 96);

  g.textAlign = 'center';
  g.fillStyle = '#bdf5d8';
  g.font = '600 44px "Black Ops One", Impact, sans-serif';
  g.fillText(String(station).toUpperCase(), 256, 44);

  g.fillStyle = 'rgba(189,245,216,0.75)';
  g.font = '600 30px "Share Tech Mono", ui-monospace, monospace';
  g.fillText(metres >= 1000 ? (metres / 1000).toFixed(1) + ' km' : Math.round(metres) + ' m', 256, 84);

  labelTex.needsUpdate = true;
}

/**
 * Put the marker where the dock is and size it for the range.
 *
 * @param {number} t elapsed seconds
 */
export function updateWaypoint(t) {
  if (!mark) return;

  const leg = currentLeg();
  if (!leg || S.mode !== 'flight') { mark.visible = false; return; }

  const remaining = leg.toGo;

  // Out along the REAL bearing to the dock, held at arm's length while it is
  // far off so it stays a readable size, then closing for the last stretch.
  // She can point anywhere, so this is a direction in the world and not a
  // spot on the z axis: turn away and it slides off the glass and behind her,
  // which is exactly what being lost should look like.
  _dir.copy(leg.dest).sub(shipPos);
  if (_dir.lengthSq() < 1e-6) _dir.set(0, 0, -1);
  _dir.normalize();
  mark.position.copy(shipPos).addScaledVector(_dir, Math.min(remaining, WAYPOINT.holdAt));
  mark.position.y += WAYPOINT.height;
  mark.visible = true;

  // Square on to the pilot wherever she is looking.
  mark.quaternion.copy(camera.quaternion);

  // Brackets close in as the dock nears, and the whole marker swells a little.
  const near = 1 - Math.min(1, remaining / Math.max(1, leg.startToGo));
  const spread = WAYPOINT.armSpreadFar + (WAYPOINT.armSpreadNear - WAYPOINT.armSpreadFar) * near;
  for (let i = 0; i < arms.length; i++) {
    const a = i * Math.PI / 2;
    arms[i].position.set(Math.cos(a) * spread, Math.sin(a) * spread, 0);
  }

  const pulse = 1 + Math.sin(t * WAYPOINT.pulseRate) * WAYPOINT.pulseAmp;
  const scale = (WAYPOINT.baseScale + near * WAYPOINT.growth) * pulse;
  mark.scale.setScalar(scale);

  const station = S.mission ? S.mission.station : 'THE DOCK';
  const key = station + '|' + Math.round(remaining / 50);
  if (key !== lastLabel) {
    lastLabel = key;
    drawLabel(station, remaining);
  }
}

/** Put it away. */
export function hideWaypoint() {
  if (mark) mark.visible = false;
}
