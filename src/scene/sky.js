/**
 * The gas giant's sky: the dome, the sun, the cloud decks, the clouds standing
 * on them, and the motes in the air around her.
 *
 * This file is the front door and the frame loop. Each part of the sky lives
 * in its own module under sky/, and what is here is the order they are built
 * in, the order they are drawn in, and the few things they all share.
 *
 *   sky/noise.js       the seeded dice, and the one baked table of noise
 *   sky/field.js       where the decks are, where the cloud is, and the wind
 *   sky/atmosphere.js  the dome, and the fog that matches it
 *   sky/decks.js       the floor and ceiling of cloud
 *   sky/formations.js  banks, towers, wisps, and the storm heads far off
 *   sky/motes.js       the specks close to the eye that make speed visible
 *
 * No image assets and no network: every texture is painted or baked here.
 */

import * as THREE from 'three';
import { SKY, LEG } from '../data.js';
import { scene, camera, skyTier } from './setup.js';
import { shipPos, shipFwd } from '../flight/pose.js';
import { currentLeg } from '../flight/leg.js';
import { bakeNoise, noiseTexture } from './sky/noise.js';
import {
  shared, drift, advanceWind, deckBelow, deckHeight, deckCover, deckDensity, keepClear
} from './sky/field.js';
import { installFog, fogAnchorsPresent, makeDome } from './sky/atmosphere.js';
import { buildDecks, updateDecks, decksShowing } from './sky/decks.js';
import {
  buildFormations, updateFormations, formationVeil, formationDebug
} from './sky/formations.js';
import { buildMotes, updateMotes, moteOffset, moteCount } from './sky/motes.js';

/**
 * WHAT MOVES WITH WHAT.
 *
 * `backdrop` is the far distance: the banded dome and the sun. It follows the
 * eye's POSITION, so she can never fly out of her own sky, but it never takes
 * her heading. A sky that turns with the ship looks the same whichever way
 * she points and tells her nothing.
 *
 * Everything else, the decks, the clouds and the motes, is fixed to the WORLD
 * and she flies through it. Not one of them is parented to the ship or moved
 * to keep up with her. That is the entire difference between a sky you can
 * navigate by and wallpaper.
 *
 * @type {THREE.Group|null}
 */
let backdrop = null;
/** The dome. Still called the giant, which is what it is a picture of. */
let giant = null;
/** The wash that closes in when she is inside cloud. */
let veilShell = null;
/** Whether three's fog was given a direction. */
let fogDirected = false;

/**
 * WHERE THE EYE IS, refreshed once a frame.
 *
 * The sky is hung on the viewer, not on the hull, and the difference only
 * shows up when the two part company. They do exactly that at the dock: the
 * moored scene is staged at the world origin while the flight pose is left
 * wherever the last leg finished, thousands of units away. Centred on the ship
 * the dome went with it, the camera was left outside a six hundred unit sphere
 * drawn on its back faces, and the arrival screen came up against pure black.
 *
 * @type {THREE.Vector3}
 */
const EYE = new THREE.Vector3();

/** Read the eye for this frame, falling back to the hull before there is one. */
function syncEye() {
  if (camera && camera.position) EYE.copy(camera.position);
  else EYE.copy(shipPos);
}

/** How fast the eye is going through the air, for the motes. */
const airVelocity = new THREE.Vector3();

/** How deep in cloud she is, 0 to 1, eased so it closes in and lifts. */
let veil = 0;

/** The fog's own colour, and the one it leans toward inside cloud. */
const fogBase = new THREE.Color(SKY.fogColour);
const fogCloud = new THREE.Color(SKY.veil.colour);
const scratch = new THREE.Color();

/** Watched, not sampled once, so changing the setting takes effect at once. */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
}

/**
 * The map the sky dome wears.
 *
 * Painted as a real two dimensional map rather than a vertical gradient. That
 * distinction is the whole difference between weather and wallpaper: a
 * gradient is by definition identical at every longitude, so a ship could turn
 * through a full circle and the sky behind it would not change by one pixel.
 * There has to be something up there that differs between one heading and the
 * next, or there is nothing to navigate by.
 *
 * So the belts are warped along their length by a few wrapping harmonics, each
 * at a different rate with latitude, which is what gives the shear and the
 * ragged edges that a banded planet actually has. The amplitude is scaled by
 * `sin(latitude)^2` so it falls to nothing at both poles, where any detail at
 * all would converge into a pinwheel overhead.
 *
 * @returns {THREE.CanvasTexture} the map, for the dome in sky/atmosphere.js
 */
function paintBands() {
  const W = 1024, H = 512;

  /*
   * The palette, as alternating pale zones and rusty belts rather than one
   * long slide from light to dark. Alternation is what makes a band read as a
   * band; a monotonic ramp just looks like a vignette. The two ends stay flat
   * on purpose, bright haze above and darkness below, both because that is
   * true of an atmosphere lit from outside and because it leaves the poles
   * with nothing to swirl.
   */
  const bands = [
    [0.00, '#f7e8c8'], [0.18, '#f0d9a6'],   // polar haze, flat
    [0.24, '#cf9a52'], [0.30, '#ecd8a8'],
    [0.36, '#a8632c'], [0.43, '#d8b477'],
    [0.50, '#8e4a1c'], [0.57, '#b98a52'],
    [0.64, '#6b3413'], [0.71, '#8a5c30'],
    [0.78, '#42210e'], [0.86, '#1a0e06'],
    [1.00, '#0b0603']                       // the depths, flat
  ];

  // Painted once down a one pixel strip and read back, so the warp below can
  // look up a latitude colour per pixel without re-running the gradient.
  const strip = document.createElement('canvas');
  strip.width = 1; strip.height = H;
  const sg = strip.getContext('2d');
  const grad = sg.createLinearGradient(0, 0, 0, H);
  for (let i = 0; i < bands.length; i++) grad.addColorStop(bands[i][0], bands[i][1]);
  sg.fillStyle = grad;
  sg.fillRect(0, 0, 1, H);
  const lut = sg.getImageData(0, 0, 1, H).data;

  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const out = img.data;

  /*
   * Three harmonics of longitude. Integer multiples of a full turn, so the map
   * meets itself exactly at the seam and there is no join to spot.
   *
   * Each is written out as sin(ku)cos(mv) + cos(ku)sin(mv) so the longitude and
   * latitude halves can both be tabulated and the inner loop is multiplies
   * instead of half a million trig calls.
   */
  const K = [3, 5, 8];            // waves around the planet
  const Mv = [26, 15, 37];        // how fast each shears with latitude
  const AMP = [9.5, 5.0, 2.5];    // pixels of displacement
  const sinKU = [], cosKU = [];
  for (let n = 0; n < K.length; n++) {
    sinKU.push(new Float32Array(W));
    cosKU.push(new Float32Array(W));
    for (let x = 0; x < W; x++) {
      const a = K[n] * (x / W) * Math.PI * 2;
      sinKU[n][x] = Math.sin(a);
      cosKU[n][x] = Math.cos(a);
    }
  }
  const sinMV = [], cosMV = [];
  for (let n = 0; n < Mv.length; n++) {
    sinMV.push(new Float32Array(H));
    cosMV.push(new Float32Array(H));
    for (let y = 0; y < H; y++) {
      const a = Mv[n] * (y / H) * Math.PI * 2;
      sinMV[n][y] = Math.sin(a);
      cosMV[n][y] = Math.cos(a);
    }
  }

  // Latitude weight: full effect around the equator, nothing at either pole.
  const wLat = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const sl = Math.sin((y / H) * Math.PI);
    wLat[y] = sl * sl;
  }

  for (let y = 0; y < H; y++) {
    const w = wLat[y];
    for (let x = 0; x < W; x++) {
      let d = 0;
      for (let n = 0; n < K.length; n++) {
        d += AMP[n] * (sinKU[n][x] * cosMV[n][y] + cosKU[n][x] * sinMV[n][y]);
      }
      d *= w;

      // Sampled with a linear blend between the two neighbouring latitudes, or
      // the warp would stair-step and put a visible contour on every belt.
      const fy = Math.min(H - 1.001, Math.max(0, y + d));
      const y0 = fy | 0;
      const f = fy - y0;
      const i0 = y0 * 4, i1 = (y0 + 1) * 4;

      // Fine zonal streaking, following the warp rather than cutting across
      // it, so it reads as flow within a belt instead of as scratches.
      const sh = 1 + 0.055 * w * Math.sin(fy * 1.15 + d * 0.6);

      const o = (y * W + x) * 4;
      out[o]     = Math.min(255, (lut[i0]     + (lut[i1]     - lut[i0])     * f) * sh);
      out[o + 1] = Math.min(255, (lut[i0 + 1] + (lut[i1 + 1] - lut[i0 + 1]) * f) * sh);
      out[o + 2] = Math.min(255, (lut[i0 + 2] + (lut[i1 + 2] - lut[i0 + 2]) * f) * sh);
      out[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  /*
   * Storms. A handful of soft ovals sitting in the belts, which are the one
   * feature big enough to serve as a landmark: a pilot who can see the same
   * oval off the port bow knows they are pointing the same way as last time.
   * Kept off the poles and off the seam, and any that stray near the left or
   * right edge are drawn a second time a full turn away so they wrap cleanly.
   */
  const storms = [
    [0.14, 0.34, 86, 34, '#fff4d8', 0.72], [0.42, 0.52, 122, 38, '#6d3410', 0.66],
    [0.63, 0.29, 70, 28, '#fffaea', 0.62], [0.78, 0.62, 104, 34, '#4e260c', 0.62],
    [0.29, 0.68, 78, 26, '#d8974c', 0.52], [0.90, 0.44, 64, 26, '#ffeec4', 0.58]
  ];
  for (let i = 0; i < storms.length; i++) {
    const [fx, fv, rx, ry, col, alpha] = storms[i];
    for (let pass = -1; pass <= 1; pass++) {
      const cx = fx * W + pass * W;
      if (cx < -rx * 2 || cx > W + rx * 2) continue;
      const cy = fv * H;
      g.save();
      g.translate(cx, cy);
      g.scale(1, ry / rx);
      const rg = g.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
      rg.addColorStop(0, col);
      rg.addColorStop(0.55, col);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = alpha;
      g.fillStyle = rg;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  /*
   * The default flip is the RIGHT one here, which is worth a note because it
   * reads backwards. A sphere's v runs 0 at the bottom pole to 1 at the top,
   * and the default flip puts the first row of the canvas at v = 1. So the
   * top of the table above ends up overhead, which is what it says it is.
   * Turning the flip off puts the bright haze under the keel and the depths
   * over the canopy, and a pilot pitching up flies into the dark.
   */

  return tex;
}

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
 * The moving parts of the sky, for the checks.
 *
 * The headless check used to find these by SHAPE: any group holding more than
 * eight sprites was the cloud deck, any sphere wider than two hundred units
 * was the dome. That worked until the sky was built some other way. Handing
 * the parts over by name means the checks are about what the sky DOES and
 * survive a change in what it is made of.
 *
 * Not for the game. Nothing in the game should need to reach in here.
 */
export function skyDebug() {
  return {
    backdrop, giant, veil, veilShell, fogDirected,
    fogAnchorsPresent: fogAnchorsPresent(),
    drift, decks: decksShowing(), deckHeight, deckBelow, deckCover, deckDensity, keepClear,
    formations: formationDebug(),
    moteOffset, moteCount
  };
}

/**
 * The fog colour as it reaches the screen.
 *
 * three lays its fog on after tone mapping, in the screen's own colours. The
 * sky's shaders haze their clouds into the same colour at the same stage, so
 * they need it in that form too.
 */
function hazeOut(colour) {
  return shared.uHazeOut.value.copy(colour).convertLinearToSRGB();
}

/** Build the sky. Call once, before anything is drawn. */
export function buildSky() {
  // Before the first frame, because a shader is built from three's table of
  // parts once and then kept.
  fogDirected = installFog();

  const tier = skyTier === 'lite' ? 'lite' : 'full';

  shared.uNoise.value = noiseTexture(bakeNoise(SKY.seed));
  shared.uSunDir.value.set(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  hazeOut(fogBase);

  syncEye();

  backdrop = new THREE.Group();
  scene.add(backdrop);

  giant = makeDome(paintBands());
  backdrop.add(giant);

  const sun = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTexture(),
    color: SKY.sunColour,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  sun.scale.set(SKY.sunSize, SKY.sunSize, 1);
  sun.position.set(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z);
  // After the dome and before every cloud, so cloud passes in front of it.
  sun.renderOrder = -9;
  backdrop.add(sun);

  /*
   * Drawn back to front by hand: the storm heads on the horizon, then the two
   * decks, then the cloud standing on them, then the motes at the lens. None
   * of them writes depth, so the order they are painted in is the order they
   * are seen in, and each is far enough from the next for that to be true.
   * They go on the SCENE, never on `world`, which is emptied between legs.
   */
  const layers = buildFormations(tier);
  scene.add(layers[0]);
  const sheets = buildDecks(tier);
  for (let i = 0; i < sheets.length; i++) scene.add(sheets[i]);
  scene.add(layers[1]);
  scene.add(buildMotes(tier));

  /*
   * THE VEIL. Inside cloud the world should close in, but how far she can see
   * a rock is a gameplay number and the fog that sets it is not to be touched.
   * So the whiteness is a shell around the eye, set out at the same range the
   * clouds themselves thin to: everything nearer than that, which is
   * everything she has to react to, is in front of it and untouched, and only
   * what is beyond is washed out.
   */
  veilShell = new THREE.Mesh(
    new THREE.SphereGeometry(SKY.puff.clearRange, 20, 12),
    new THREE.MeshBasicMaterial({
      color: SKY.veil.colour,
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    })
  );
  veilShell.renderOrder = -2;
  veilShell.visible = false;
  veilShell.frustumCulled = false;
  scene.add(veilShell);

  updateSky(0, false, 0);
}

/**
 * How deep in cloud the eye is right now.
 *
 * Two ways to be in cloud. Passing through a deck, which is a layer
 * `deck.thickness` deep wherever the deck is not a hole, and that is asked of
 * the same noise the deck is drawn from. Or inside one of the heaps standing
 * on it.
 */
function cloudDepth() {
  const k = deckBelow(EYE.y);
  const fx = EYE.x - drift.x, fz = EYE.z - drift.y;
  let depth = 0;
  for (let i = 0; i < 2; i++) {
    const off = Math.abs(EYE.y - deckHeight(k + i));
    if (off < SKY.deck.thickness) {
      depth = Math.max(depth, (1 - off / SKY.deck.thickness) * deckCover(fx, fz, k + i));
    }
  }
  // And never at the buoy or the dock, where the cloud itself is kept off.
  return Math.max(depth, formationVeil(EYE)) * keepClear(EYE.x, EYE.y, EYE.z, 0);
}

/**
 * Step the sky. Runs in every mode, so the world is alive behind the menus,
 * and runs LAST in the frame, after the camera has been placed.
 *
 * @param {number} dt
 * @param {boolean} flying
 * @param {number} [speedFrac] airspeed as a fraction of full ahead, 0 to 1
 */
export function updateSky(dt, flying, speedFrac) {
  syncEye();
  shared.uTime.value += dt;
  advanceWind(dt);

  // The far distance keeps the VIEWER company but never turns with her.
  if (backdrop) backdrop.position.copy(EYE);
  if (giant && SKY.spinRate) {
    giant.material.uniforms.uSpin.value += dt * SKY.spinRate / (Math.PI * 2);
  }

  // Clear air over the buoy always, and over the dock while there is a leg
  // to end at it. See `keepClear` in sky/field.js.
  shared.uKeepA.value.set(0, 0, 0, SKY.keepClear.buoy);
  const leg = currentLeg();
  if (leg && leg.dest) {
    shared.uKeepB.value.set(leg.dest.x, leg.dest.y, leg.dest.z, SKY.keepClear.dock);
  } else {
    shared.uKeepB.value.w = 0;
  }

  updateDecks(EYE);
  updateFormations(EYE, reduceMotion);

  // Eased, so cloud closes in over a moment and lifts over a moment.
  const want = Math.max(0, Math.min(1, cloudDepth()));
  veil += (want - veil) * Math.min(1, dt * SKY.veil.rate);
  if (dt === 0) veil = want;
  shared.uVeil.value = veil;

  if (veilShell) {
    veilShell.position.copy(EYE);
    veilShell.material.opacity = veil * SKY.veil.opacity;
    veilShell.visible = veilShell.material.opacity > 0.004;
  }
  // The murk goes paler inside cloud. Its COLOUR, never its density.
  scratch.copy(fogBase).lerp(fogCloud, veil * SKY.veil.fogTint);
  if (scene && scene.fog) scene.fog.color.copy(scratch);
  hazeOut(scratch);

  // Her way through the air, from the pose and not from how far the eye
  // moved: on arrival the eye jumps a whole leg in one frame.
  const frac = flying ? Math.max(0, Math.min(1, speedFrac || 0)) : 0;
  airVelocity.copy(shipFwd).multiplyScalar(frac * LEG.forwardSpeed);
  updateMotes(EYE, airVelocity, veil, reduceMotion);
}
