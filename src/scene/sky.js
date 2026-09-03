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
import { scene, camera, framebufferPixels } from './setup.js';
import { shipPos, shipQuat } from '../flight/pose.js';

/**
 * THREE RIGS, because the sky is three different things.
 *
 * `backdrop` is the far distance: the banded dome and the sun. It follows her
 * POSITION so she can never fly out of her own weather, but it does NOT take
 * her heading. That is the whole point of it. A sky that turns with the ship
 * looks identical whichever way you point, tells you nothing, and leaves a
 * pilot with no idea which way is up. Held still, the bands stay level with
 * the world, the sun stays in one quarter of it, and every turn she makes is
 * visible in the window.
 *
 * `weather` is the cloud deck, and it does not move AT ALL. Its children hold
 * true world coordinates, the same ones the ore and the hostiles are in, so a
 * cloud is a place you fly past rather than a thing that keeps pace with you.
 * That distinction is the entire difference between a sky you can navigate by
 * and wallpaper. Anchoring the deck to the ship as well would have put every
 * cloud at a fixed offset from the canopy, and no amount of flying would ever
 * have got you past one.
 *
 * `vapour` is the streaks, which are not weather at all. They are the air
 * going past HER, so they take her heading as well as her position and always
 * run down the line she is flying.
 * @type {THREE.Group|null}
 */
let backdrop = null;
let weather = null;
let vapour = null;
let giant = null;
/** @type {THREE.Sprite[]} */
const clouds = [];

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
 * A sky dome is conceptually at infinity, so the eye is the only sensible
 * thing to centre it on, and the deck is dressed around the eye for the same
 * reason: what is worth drawing is what someone can see.
 * @type {THREE.Vector3}
 */
const EYE = new THREE.Vector3();

/** Read the eye for this frame, falling back to the hull before there is one. */
function syncEye() {
  if (camera && camera.position) EYE.copy(camera.position);
  else EYE.copy(shipPos);
}

/**
 * Where she was last frame, or null before the first one.
 *
 * Only used to tell flying from being PUT somewhere. See the jump check in
 * `updateSky`.
 * @type {THREE.Vector3|null}
 */
let lastPos = null;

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

/**
 * The banded sky dome.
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
 * @returns {THREE.Mesh}
 */
function makeGiant() {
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

  return new THREE.Mesh(
    // Enough segments to carry the map now that there is something on it to
    // carry; at 24 by 20 the warped belts came out visibly faceted.
    new THREE.SphereGeometry(SKY.domeRadius, 64, 40),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
  );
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

/** A prevailing wind, so the deck moves even when she does not. */
const WIND = new THREE.Vector3(0.82, 0.05, 0.57).normalize();

/**
 * How far the shell of the planet has dropped away beneath a point, measured
 * from the world origin, which is where the atmosphere is at its shallowest.
 *
 * The exact figure is `R - sqrt(R*R - d*d)`; this is the standard small angle
 * form of it, which is accurate to a fraction of a unit over any distance the
 * ship can see and costs a multiply instead of a square root on every cloud
 * every frame.
 *
 * @param {number} x
 * @param {number} z
 * @returns {number} units of drop, always positive
 */
function shellDrop(x, z) {
  return (x * x + z * z) / (2 * SKY.planetRadius);
}

/** The eye's height above the local shell rather than above the world origin. */
function eyeAltitude() {
  return EYE.y + shellDrop(EYE.x, EYE.z);
}

/**
 * Place a cloud on one of the decks around her.
 *
 * Positions are true WORLD coordinates. The scatter is FLAT, over the ground
 * track, and the height comes from whichever deck the cloud is assigned to,
 * because weather here is layered rather than sprinkled through a ball. Every
 * deck then bends down with the shell of the planet, so its far side sits
 * below her eye line and gives her a horizon to fly against.
 *
 * `anywhere` fills the whole patch, which is what the first frame wants;
 * otherwise the cloud goes out near the rim so a recycled one arrives from a
 * distance rather than appearing beside the canopy.
 *
 * @param {THREE.Sprite} cl
 * @param {boolean} anywhere
 */
function seedCloud(cl, anywhere) {
  const sc = SKY.cloudScaleMin + Math.random() * (SKY.cloudScaleMax - SKY.cloudScaleMin);
  cl.scale.set(sc, sc * 0.65, 1);

  // Turned and shaded a little, so three baked shapes do not read as three.
  const m = cl.material;
  m.rotation = Math.random() * Math.PI * 2;
  const tint = SKY.cloudTintMin + Math.random() * (SKY.cloudTintMax - SKY.cloudTintMin);
  m.color.setRGB(tint, tint * 0.96, tint * 0.9);
  cl.userData.baseOpacity = SKY.cloudOpacityMin
    + Math.random() * (SKY.cloudOpacityMax - SKY.cloudOpacityMin);

  // sqrt, not the raw random, or an even scatter over a disc piles up in the
  // middle and the deck is dense overhead and bare at the rim.
  const r = anywhere
    ? Math.sqrt(Math.random()) * SKY.cloudCull
    : SKY.cloudCull * (0.86 + Math.random() * 0.12);
  const a = Math.random() * Math.PI * 2;
  const x = EYE.x + Math.cos(a) * r;
  const z = EYE.z + Math.sin(a) * r;

  // Which deck. They are stacked for ever, so there is always one above her
  // and one below wherever she has got to.
  const here = Math.round(eyeAltitude() / SKY.cloudLayerGap);
  const span = SKY.cloudLayerSpan;
  const deck = here + Math.round((Math.random() * 2 - 1) * span);
  const alt = deck * SKY.cloudLayerGap
            + (Math.random() * 2 - 1) * SKY.cloudLayerJitter;

  cl.position.set(x, alt - shellDrop(x, z), z);
}

/**
 * One puff of cloud.
 *
 * Built from several offset lobes rather than a single radial gradient. One
 * gradient gives a perfect circle, and ninety-six perfect circles of identical
 * shape read as a screen of bokeh rather than as a deck of weather. Three
 * variants are baked and dealt out, and each sprite is turned and shaded a
 * little on top of that, so no two are quite the same.
 *
 * @param {number} variant 0, 1 or 2
 * @returns {THREE.CanvasTexture}
 */
function cloudTexture(variant) {
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');

  // Fixed per variant rather than random, so the three are known quantities
  // and every build comes out the same.
  const LOBES = [
    [[64, 62, 44], [42, 70, 30], [86, 68, 27], [58, 48, 22]],
    [[64, 64, 40], [38, 58, 26], [90, 74, 32], [70, 84, 24], [50, 80, 20]],
    [[62, 66, 47], [88, 58, 24], [40, 62, 22]]
  ][variant % 3];

  for (let i = 0; i < LOBES.length; i++) {
    const x = LOBES[i][0], y = LOBES[i][1], r = LOBES[i][2];
    const rg = g.createRadialGradient(x, y, r * 0.08, x, y, r);
    rg.addColorStop(0, 'rgba(255,231,190,0.40)');
    rg.addColorStop(0.42, 'rgba(228,172,108,0.19)');
    rg.addColorStop(1, 'rgba(178,108,50,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, N, N);
  }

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
  backdrop = new THREE.Group();
  weather = new THREE.Group();
  vapour = new THREE.Group();
  scene.add(backdrop);
  scene.add(weather);
  scene.add(vapour);

  syncEye();
  giant = makeGiant();
  backdrop.add(giant);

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
  backdrop.add(sun);

  const texes = [cloudTexture(0), cloudTexture(1), cloudTexture(2)];
  // Every cloud is a large alpha blended quad, so on a small framebuffer they
  // are almost pure fill rate. Thin them where the GPU is likely small.
  const count = framebufferPixels() <= SKY.smallScreenPixels ? SKY.cloudCountSmall : SKY.cloudCount;
  for (let i = 0; i < count; i++) {
    /*
     * A material each, so a cloud can be faded on its own as it recedes.
     * Sprites do not batch in any case, so this costs the memory of the
     * material and nothing in draw calls, and it buys the aerial perspective
     * that made the deck sit flat before: distance is the strongest depth cue
     * an atmosphere has, and a deck drawn at full strength right out to the
     * cull radius throws it away.
     */
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texes[i % texes.length],
      transparent: true,
      depthWrite: false,
      fog: false
    }));
    weather.add(s);
    clouds.push(s);
    seedCloud(s, true);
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
  vapour.add(streaks);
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
  syncEye();

  // The far distance keeps the VIEWER company but never turns with her. The
  // cloud deck is left exactly where it is: `weather` is never touched.
  if (backdrop) backdrop.position.copy(EYE);

  /*
   * A JUMP, not a flight.
   *
   * Casting off puts her back at the buoy from wherever the last leg finished,
   * thousands of units away. The deck cannot be flown to from there, and the
   * recycling below would deal with it one cloud at a time by pushing every
   * single one out to the rim, which is the worst of both: the second leg of
   * a game opened on a bare shell of weather sitting on the horizon with
   * nothing near enough to see.
   *
   * Anything longer than the dressed patch cannot have been flown in one
   * frame, so it is a teleport and the weather is simply laid out afresh
   * around wherever she has appeared. Kept here rather than hung off castoff
   * so there is no call site to forget the next time something moves her.
   */
  if (lastPos === null) {
    lastPos = EYE.clone();
  } else {
    if (lastPos.distanceToSquared(EYE) > SKY.cloudCull * SKY.cloudCull) {
      for (let i = 0; i < clouds.length; i++) seedCloud(clouds[i], true);
    }
    lastPos.copy(EYE);
  }
  // Her own slipstream does both.
  if (vapour) {
    vapour.position.copy(shipPos);
    vapour.quaternion.copy(shipQuat);
  }
  if (giant) giant.rotation.y += dt * SKY.spinRate;

  const frac = flying ? Math.max(0, Math.min(1, speedFrac || 0)) : 0;

  /*
   * CLOUDS ARE PLACES. She flies past them; they do not stream past her.
   *
   * They used to be pulled backward at a speed worked out from the throttle,
   * which was the only way to fake motion when the ship could not move. Now
   * that she can, faking it is worse than useless: the deck would slide the
   * same way no matter which heading she took, so the one thing in the sky big
   * enough to tell you that you had turned told you nothing.
   *
   * So each one holds a real world coordinate on a real deck and drifts on the
   * wind, and she leaves them behind by flying. Turning now visibly sweeps the
   * decks across the glass, running full ahead overtakes them, and climbing
   * takes her up through one: three orientation cues where the sky had none.
   * They are recycled on how far off her ground track they have fallen and on
   * how many decks away they are, so the weather is endless in every direction
   * without ever holding more than a screenful.
   */
  for (let i = 0; i < clouds.length; i++) {
    const cl = clouds[i];
    // A slow prevailing wind, so the weather is alive even at a dead stop.
    cl.position.addScaledVector(WIND, SKY.windSpeed * dt);
    /*
     * Recycled on the GROUND TRACK, not on straight line range, and separately
     * on how many decks away it is. A deck two layers up is a long way off in
     * a straight line and still wants drawing, because it is the thing telling
     * her she has room above her; culling on range alone would throw away the
     * decks and keep only a doughnut of cloud at her own altitude.
     */
    const dx = cl.position.x - EYE.x;
    const dz = cl.position.z - EYE.z;
    const off = Math.abs(cl.position.y + shellDrop(cl.position.x, cl.position.z)
                         - eyeAltitude());
    if (dx * dx + dz * dz > SKY.cloudCull * SKY.cloudCull ||
        off > (SKY.cloudLayerSpan + 1) * SKY.cloudLayerGap) {
      seedCloud(cl, false);
      continue;
    }

    /*
     * AERIAL PERSPECTIVE, which was missing more than any amount of detail.
     * Air is not clear: the further through it you look the more of it is in
     * the way, so a distant cloud is paler and weaker than a near one. Without
     * it every puff arrived at full strength and the deck had no depth at all,
     * however many of them there were.
     *
     * Faded at the near end too. A sprite the ship is inside covers the whole
     * canopy with one flat wash, which looks like a broken renderer rather
     * than like flying through cloud.
     */
    const d = Math.sqrt(dx * dx + dz * dz);
    const far = 1 - Math.max(0, Math.min(1,
      (d - SKY.cloudFadeFrom) / Math.max(1, SKY.cloudCull - SKY.cloudFadeFrom)));
    const nearIn = Math.max(0, Math.min(1, d / Math.max(1, SKY.cloudFadeNear)));
    cl.material.opacity = cl.userData.baseOpacity * far * nearIn;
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
