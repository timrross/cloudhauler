/**
 * The gas giant and its clouds.
 *
 * The dome is a single inward facing sphere with a procedurally banded
 * texture, so there are no image assets and no network dependency.
 * Clouds are sprites that stream past and recycle.
 *
 * Speed is mostly a lie told by things close to the camera. The clouds are
 * hundreds of units out and barely move across the eye, so the sense of a heavy
 * ship shoving through weather comes from the streaks: thin bright scratches of
 * vapour whipping past the canopy, drawn as one LineSegments and therefore one
 * draw call for the lot.
 */

import * as THREE from 'three';
import { SKY } from '../data.js';
import { scene, framebufferPixels } from './setup.js';
import { shipPos, shipQuat } from '../flight/pose.js';

/**
 * Everything in this file hangs off one group that rides the ship.
 *
 * The sky is not a PLACE. The dome, the sun, the cloud deck and the vapour are
 * the atmosphere she is inside, and an atmosphere is everywhere. Ore and docks
 * are fixed points in the world and stay where they were put; weather is not,
 * so it travels with her, and the whole of it costs one transform a frame.
 *
 * The rig takes her heading as well as her position, so the cloud deck always
 * streams toward her and the vapour always runs down the line she is flying,
 * whichever way she has turned.
 * @type {THREE.Group|null}
 */
let rig = null;
let giant = null;
/** @type {THREE.Sprite[]} */
const clouds = [];

/** One geometry holding every streak, two vertices each. */
let streaks = null;
let streakPos = null;

/** Watched, not sampled once, so changing the setting takes effect at once. */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
}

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

/** The sun, seen through the cloud deck. A hard core inside a wide bloom. */
function sunTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 2, 64, 64, 63);
  rg.addColorStop(0, 'rgba(255,250,235,0.95)');
  rg.addColorStop(0.10, 'rgba(255,226,180,0.62)');
  rg.addColorStop(0.36, 'rgba(240,160,63,0.20)');
  rg.addColorStop(1, 'rgba(200,110,40,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Seed one streak, both of its vertices.
 * @param {number} i streak index
 * @param {boolean} spread true to scatter it anywhere in the tunnel, which is
 *   what the first frame wants, false to send it right to the far end
 */
function seedStreak(i, spread) {
  const z = spread
    ? SKY.streakRecycleZ - Math.random() * (SKY.streakDepth + SKY.streakRecycleZ)
    : -SKY.streakDepth - Math.random() * 30;
  const x = (Math.random() - 0.5) * SKY.streakSpreadX;
  const y = (Math.random() - 0.5) * SKY.streakSpreadY;
  const len = SKY.streakLength * (0.5 + Math.random());
  streakPos[i * 6] = x;
  streakPos[i * 6 + 1] = y;
  streakPos[i * 6 + 2] = z;
  streakPos[i * 6 + 3] = x;
  streakPos[i * 6 + 4] = y;
  streakPos[i * 6 + 5] = z - len;
}

/** Build the sky. Call once. */
export function buildSky() {
  rig = new THREE.Group();
  scene.add(rig);

  giant = makeGiant();
  rig.add(giant);

  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTexture(),
    color: SKY.sunColour,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  sun.scale.set(SKY.sunSize, SKY.sunSize, 1);
  sun.position.set(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z);
  sun.renderOrder = -2;
  rig.add(sun);

  const tex = cloudTexture();
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
  // Every cloud is a large alpha blended quad, so on a small framebuffer they
  // are almost pure fill rate. Thin them where the GPU is likely small.
  const count = framebufferPixels() <= SKY.smallScreenPixels ? SKY.cloudCountSmall : SKY.cloudCount;
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat);
    const sc = SKY.cloudScaleMin + Math.random() * (SKY.cloudScaleMax - SKY.cloudScaleMin);
    s.scale.set(sc, sc * 0.65, 1);
    s.position.set(
      (Math.random() - 0.5) * SKY.cloudSpreadX,
      (Math.random() - 0.5) * SKY.cloudSpreadY,
      -Math.random() * SKY.cloudDepth
    );
    rig.add(s);
    clouds.push(s);
  }

  // Built whatever the motion preference is, and simply never faded up while
  // that preference is set, so a player who changes their mind mid game gets
  // the change without a reload.
  streakPos = new Float32Array(SKY.streakCount * 6);
  for (let i = 0; i < SKY.streakCount; i++) seedStreak(i, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  streaks = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: SKY.streakColour,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  streaks.frustumCulled = false;
  rig.add(streaks);
}

/**
 * Stream the sky. Runs in every mode, so the world is alive behind the menus.
 *
 * @param {number} dt
 * @param {boolean} flying
 * @param {number} [speedFrac] airspeed as a fraction of full ahead, 0 to 1.
 *   The streaks and the cloud stream are both driven off this, so a ship at a
 *   standstill has still air outside the glass and opening the throttle is
 *   what puts vapour on it.
 */
export function updateSky(dt, flying, speedFrac) {
  if (rig) {
    rig.position.copy(shipPos);
    rig.quaternion.copy(shipQuat);
  }
  if (giant) giant.rotation.y += dt * SKY.spinRate;

  const frac = flying ? Math.max(0, Math.min(1, speedFrac || 0)) : 0;

  // Weather drifts past whatever the ship is doing, and is carried faster the
  // harder she is driven. Interpolated from the idle drift rather than taking
  // the larger of the two: with a max() the two curves only cross at about a
  // third throttle, so the whole bottom of the range read as identical to
  // sitting on the dock and the sky ignored the first second of acceleration.
  const speed = SKY.cloudSpeedIdle + (SKY.cloudSpeedFlight - SKY.cloudSpeedIdle) * frac;
  for (let i = 0; i < clouds.length; i++) {
    const cl = clouds[i];
    cl.position.z += speed * dt;
    if (cl.position.z > SKY.cloudRecycleZ) {
      cl.position.z = -SKY.cloudDepth - Math.random() * 60;
      cl.position.x = (Math.random() - 0.5) * SKY.cloudSpreadX;
      cl.position.y = (Math.random() - 0.5) * SKY.cloudSpreadY;
    }
  }

  if (!streaks) return;

  // Streaks are speed made visible. Below the floor there are none at all,
  // and they come in over the band above it rather than switching on.
  const ramp = SKY.streakFullSpeed > SKY.streakFromSpeed
    ? (frac - SKY.streakFromSpeed) / (SKY.streakFullSpeed - SKY.streakFromSpeed)
    : (frac >= SKY.streakFromSpeed ? 1 : 0);
  const strength = Math.max(0, Math.min(1, ramp));

  const want = reduceMotion ? 0 : SKY.streakOpacity * strength;
  const m = streaks.material;

  if (!flying) {
    // The leg is over. Fading here would leave a second of vapour hanging
    // motionless in the air behind the ledger, which is the same lie about
    // speed as showing it at a standstill, so it goes at once. The fade below
    // is for easing off the throttle, which is a thing that happens in flight.
    m.opacity = 0;
    streaks.visible = false;
    return;
  }

  m.opacity += (want - m.opacity) * Math.min(1, dt * SKY.streakFade);
  streaks.visible = m.opacity > 0.01;
  if (!streaks.visible) return;

  // PROPORTIONAL to the ship's speed, not equal to it. These are close to the
  // eye and the ship is not, so they have to run several times faster to read
  // as the same motion. Setting this to the ship's own speed would leave the
  // canopy looking becalmed at full ahead.
  const step = SKY.streakSpeed * frac * dt;
  // Negated on purpose. `frac` is already NaN proofed above, so this cannot
  // fire today, but a NaN reaching the loop would be written into every
  // vertex and no streak would ever recycle again, which is a silent kill for
  // the rest of the session. Cheap insurance against a future caller.
  if (!(step > 0)) return;
  for (let i = 0; i < SKY.streakCount; i++) {
    streakPos[i * 6 + 2] += step;
    streakPos[i * 6 + 5] += step;
    if (streakPos[i * 6 + 5] > SKY.streakRecycleZ) seedStreak(i, false);
  }
  streaks.geometry.attributes.position.needsUpdate = true;
}
