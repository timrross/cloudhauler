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

/** Banded gas giant sky dome. */
function makeGiant() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 512;
  const g = c.getContext('2d');

  /*
   * A gas giant seen from inside its weather.
   *
   * The map runs from the ZENITH at the top of the canvas to the depths at the
   * bottom, and the two ends are deliberately flat colour. Latitude bands all
   * meet at a sphere's poles, so a banded texture run to the very top puts a
   * pinwheel directly overhead, which is what a pilot sees the moment they
   * look up. Above the top band it is simply bright haze, below the last one
   * it is simply dark, and both of those are true of a real atmosphere: light
   * comes from above and it gets black underneath you.
   *
   * That flat top and bottom is also the orientation cue. Bands tell you your
   * heading, but light above and dark below tell you which way is up, which is
   * the thing you actually need when you can point anywhere.
   */
  const bands = [
    [0.00, '#f6e4bd'], [0.20, '#f2dcae'],   // zenith haze, flat
    [0.28, '#e8c27a'], [0.35, '#c98a3c'],
    [0.42, '#e0a75a'], [0.49, '#b96a2c'],
    [0.56, '#c07636'], [0.63, '#8c4a1c'],
    [0.70, '#6d3616'], [0.76, '#4a2c18'],
    [0.82, '#221407'], [1.00, '#0b0603']    // the depths, flat
  ];

  const grad = g.createLinearGradient(0, 0, 0, 512);
  for (let i = 0; i < bands.length; i++) grad.addColorStop(bands[i][0], bands[i][1]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 512);

  /*
   * Turbulence, kept well off the top and the bottom.
   *
   * Every latitude band on a sphere meets its neighbours at the poles, so any
   * detail carried up there turns into a pinwheel centred exactly overhead,
   * and a pilot looking up gets a spinning drain instead of a sky. There is no
   * texture trick that avoids it. The cure is to have nothing there to
   * converge: flat haze above, flat dark below, and all the weather in the
   * latitudes between, which is also how the real thing looks.
   */
  for (let j = 0; j < 160; j++) {
    g.globalAlpha = 0.06 + Math.random() * 0.08;
    g.fillStyle = Math.random() > 0.5 ? '#ffe0ad' : '#3a1c0a';
    g.fillRect(0, 112 + Math.random() * 298, 16, 1 + Math.random() * 3);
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

/** Her height above the local shell rather than above the world origin. */
function shipAltitude() {
  return shipPos.y + shellDrop(shipPos.x, shipPos.z);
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

  // sqrt, not the raw random, or an even scatter over a disc piles up in the
  // middle and the deck is dense overhead and bare at the rim.
  const r = anywhere
    ? Math.sqrt(Math.random()) * SKY.cloudCull
    : SKY.cloudCull * (0.86 + Math.random() * 0.12);
  const a = Math.random() * Math.PI * 2;
  const x = shipPos.x + Math.cos(a) * r;
  const z = shipPos.z + Math.sin(a) * r;

  // Which deck. They are stacked for ever, so there is always one above her
  // and one below wherever she has got to.
  const here = Math.round(shipAltitude() / SKY.cloudLayerGap);
  const span = SKY.cloudLayerSpan;
  const deck = here + Math.round((Math.random() * 2 - 1) * span);
  const alt = deck * SKY.cloudLayerGap
            + (Math.random() * 2 - 1) * SKY.cloudLayerJitter;

  cl.position.set(x, alt - shellDrop(x, z), z);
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

  const tex = cloudTexture();
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
  // Every cloud is a large alpha blended quad, so on a small framebuffer they
  // are almost pure fill rate. Thin them where the GPU is likely small.
  const count = framebufferPixels() <= SKY.smallScreenPixels ? SKY.cloudCountSmall : SKY.cloudCount;
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat);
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
  // The far distance keeps her company but never turns with her. The cloud
  // deck is left exactly where it is: `weather` is never touched.
  if (backdrop) backdrop.position.copy(shipPos);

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
    lastPos = shipPos.clone();
  } else {
    if (lastPos.distanceToSquared(shipPos) > SKY.cloudCull * SKY.cloudCull) {
      for (let i = 0; i < clouds.length; i++) seedCloud(clouds[i], true);
    }
    lastPos.copy(shipPos);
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
    const dx = cl.position.x - shipPos.x;
    const dz = cl.position.z - shipPos.z;
    const off = Math.abs(cl.position.y + shellDrop(cl.position.x, cl.position.z)
                         - shipAltitude());
    if (dx * dx + dz * dz > SKY.cloudCull * SKY.cloudCull ||
        off > (SKY.cloudLayerSpan + 1) * SKY.cloudLayerGap) {
      seedCloud(cl, false);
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
