/**
 * The gas giant and its clouds.
 *
 * The dome is a single inward facing sphere with a procedurally banded
 * texture, so there are no image assets and no network dependency.
 * Clouds are sprites that stream past and recycle.
 */

import * as THREE from 'three';
import { SKY } from '../data.js';
import { scene } from './setup.js';

let giant = null;
/** @type {THREE.Sprite[]} */
const clouds = [];

/** Banded gas giant sky dome. */
function makeGiant() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 512;
  const g = c.getContext('2d');

  const bands = [
    [0.00, '#2a1608'], [0.10, '#5c2f12'], [0.20, '#8c4a1c'], [0.28, '#c07636'],
    [0.36, '#e8c27a'], [0.44, '#b96a2c'], [0.52, '#e0a75a'], [0.60, '#8c4a1c'],
    [0.70, '#c98a3c'], [0.80, '#6d3616'], [0.90, '#3b2416'], [1.00, '#150b04']
  ];
  const grad = g.createLinearGradient(0, 0, 0, 512);
  for (let i = 0; i < bands.length; i++) grad.addColorStop(bands[i][0], bands[i][1]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 512);

  // Turbulence streaks, so the bands are not perfectly flat.
  for (let j = 0; j < 160; j++) {
    g.globalAlpha = 0.06 + Math.random() * 0.08;
    g.fillStyle = Math.random() > 0.5 ? '#ffe0ad' : '#3a1c0a';
    g.fillRect(0, Math.random() * 512, 16, 1 + Math.random() * 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  return new THREE.Mesh(
    new THREE.SphereGeometry(SKY.domeRadius, 24, 20),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
  );
}

/** Soft radial blob used for every cloud. One texture, shared. */
function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  rg.addColorStop(0, 'rgba(255,226,180,0.55)');
  rg.addColorStop(0.45, 'rgba(226,168,102,0.28)');
  rg.addColorStop(1, 'rgba(180,110,50,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build the sky. Call once. */
export function buildSky() {
  giant = makeGiant();
  scene.add(giant);

  const tex = cloudTexture();
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
  for (let i = 0; i < SKY.cloudCount; i++) {
    const s = new THREE.Sprite(mat);
    const sc = SKY.cloudScaleMin + Math.random() * (SKY.cloudScaleMax - SKY.cloudScaleMin);
    s.scale.set(sc, sc * 0.65, 1);
    s.position.set(
      (Math.random() - 0.5) * SKY.cloudSpreadX,
      (Math.random() - 0.5) * SKY.cloudSpreadY,
      -Math.random() * SKY.cloudDepth
    );
    scene.add(s);
    clouds.push(s);
  }
}

/**
 * Stream the sky. Runs in every mode, so the world is alive behind the menus.
 * @param {number} dt
 * @param {boolean} flying
 */
export function updateSky(dt, flying) {
  if (giant) giant.rotation.y += dt * SKY.spinRate;

  const speed = flying ? SKY.cloudSpeedFlight : SKY.cloudSpeedIdle;
  for (let i = 0; i < clouds.length; i++) {
    const cl = clouds[i];
    cl.position.z += speed * dt;
    if (cl.position.z > SKY.cloudRecycleZ) {
      cl.position.z = -SKY.cloudDepth - Math.random() * 60;
      cl.position.x = (Math.random() - 0.5) * SKY.cloudSpreadX;
      cl.position.y = (Math.random() - 0.5) * SKY.cloudSpreadY;
    }
  }
}
