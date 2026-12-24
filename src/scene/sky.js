/**
 * The gas giant's sky: the dome, the sun, the cloud decks, the clouds standing
 * on them, and the motes in the air around her.
 *
 * This file is the front door and the frame loop. Each part of the sky lives
 * in its own module under sky/, and what is here is the order they are built
 * in, the order they are drawn in, and the few things they all share.
 *
 *   sky/noise.js       the seeded dice, and the one baked table of noise
 *   sky/puffs.js       the ragged clumps every cloud is heaped up from
 *   sky/field.js       where the decks are, where the cloud is, and the wind
 *   sky/atmosphere.js  the dome, and the fog that matches it
 *   sky/decks.js       the floor and ceiling of cloud
 *   sky/formations.js  banks, towers, wisps, and the storm heads far off
 *   sky/weather.js     menace and wind, which the flight may turn up and down
 *   sky/rivers.js      streaks of vapour along the rivers of fast air
 *   sky/motes.js       the specks close to the eye that make speed visible
 *
 * No image assets and no network: every texture is painted or baked here.
 */

import * as THREE from 'three';
import { SKY, LEG } from '../data.js';
import { scene, camera, skyTier } from './setup.js';
import { shipPos, shipFwd } from '../flight/pose.js';
import { origin } from '../flight/places.js';
import { bakeNoise, noiseTexture } from './sky/noise.js';
import { puffTexture } from './sky/puffs.js';
import {
  shared, drift, shift, advanceWind, placeWeather, airAt, clearTheDocks,
  deckBelow, deckHeight, deckCover, deckDensity, deckThreshold, keepClear
} from './sky/field.js';
import { installFog, fogAnchorsPresent, makeDome } from './sky/atmosphere.js';
import { buildDecks, updateDecks, decksShowing } from './sky/decks.js';
import {
  buildFormations, updateFormations, formationVeil, formationDebug
} from './sky/formations.js';
import { mood, setWeather, updateWeather, darken } from './sky/weather.js';
import { buildRivers, setRivers, updateRivers, riverDebug } from './sky/rivers.js';
import { buildMotes, updateMotes, moteOffset, moteCount } from './sky/motes.js';

/**
 * WHAT MOVES WITH WHAT.
 *
 * `backdrop` is the far distance: the dome and the sun. It follows the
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
/** The dome: the high ceiling and the light. */
let giant = null;
/** The sun, which goes in behind bad weather. */
let sun = null;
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

/**
 * For the flight to drive. `setWeather({ menace, wind, dir })` may be called
 * every frame with one object kept for the purpose. `setRivers` is for when
 * the rivers change. Both do nothing until they are called.
 */
export { setWeather, setRivers };

/** Read the eye for this frame, falling back to the hull before there is one. */
function syncEye() {
  if (camera && camera.position) EYE.copy(camera.position);
  else EYE.copy(shipPos);
}

/** How fast the eye is going through the air, for the motes. */
const airVelocity = new THREE.Vector3();

/** How deep in cloud she is, 0 to 1, eased so it closes in and lifts. */
let veil = 0;

/** The fog's colour where she is, and the one it leans toward inside cloud. */
const fogBase = new THREE.Color(SKY.fogColour);
const fogCloud = new THREE.Color(SKY.veil.colour);
const scratch = new THREE.Color();
/** What cloud is shaded from, before the air she is in tints it. */
const LIT = new THREE.Color(SKY.cloud.lit).multiplyScalar(SKY.cloud.litGain);
const SHADE = new THREE.Color(SKY.cloud.shade);
const UNDER = new THREE.Color(SKY.cloud.under);
const DEEP = new THREE.Color(SKY.cloud.deep);
const HORIZON = new THREE.Color(SKY.air.lineColour);

/** Watched, not sampled once, so changing the setting takes effect at once. */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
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
    drift, shift, decks: decksShowing(), deckHeight, deckBelow, deckCover, deckDensity,
    deckThreshold, keepClear, shared, airAt,
    formations: formationDebug(), mood, rivers: riverDebug(),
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

/**
 * What the veil is made of: cloud, and not a coat of paint.
 *
 * Painted one even colour, being inside a deck was a blank page, with nothing
 * to say she was moving or even that this was cloud. So it is thick in some
 * places and thin in others. The pattern is looked up from where each spot of
 * the shell is ON THE PLANET, so the thick places go by as she does.
 */
function veilMaterial() {
  const V = SKY.veil;
  return new THREE.ShaderMaterial({
    name: 'SkyVeil',
    defines: skyTier === 'lite' ? { LITE: 1 } : {},
    uniforms: {
      uNoise: shared.uNoise,
      uShift: shared.uShift,
      uShade: shared.uShade,
      uColour: { value: new THREE.Color(V.colour) },
      uOpacity: { value: 0 },
      /** turns of the noise a unit, how uneven it is, how dark the thick of it */
      uBillow: { value: new THREE.Vector3(1 / V.billow, V.uneven, V.dark) }
    },
    vertexShader: /* glsl */`
      uniform vec3 uShift;
      varying vec3 vField;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vField = world.xyz - uShift;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uNoise;
      uniform vec3 uShade;
      uniform vec3 uColour;
      uniform float uOpacity;
      uniform vec3 uBillow;
      varying vec3 vField;
      void main() {
        vec3 p = vField * uBillow.x;
        float broad = texture2D(uNoise, vec2(p.x * 0.8 + p.z * 0.6, p.y * 1.6 + p.z * 0.2)).r;
        float lumps = broad;
        #ifndef LITE
          lumps = texture2D(uNoise, vec2(p.z * 0.9 - p.x * 0.5, p.y * 1.3 - p.x * 0.4) * 1.7 + 0.3).g;
        #endif
        float thick = smoothstep(0.25, 0.75, broad * 0.6 + lumps * 0.4);
        gl_FragColor = vec4(mix(uColour, uShade, (1.0 - thick) * uBillow.z), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = uOpacity * (1.0 - uBillow.y * (1.0 - thick));
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false
  });
}

/** Build the sky. Call once, before anything is drawn. */
export function buildSky() {
  // Before the first frame, because a shader is built from three's table of
  // parts once and then kept.
  fogDirected = installFog();

  const tier = skyTier === 'lite' ? 'lite' : 'full';

  shared.uNoise.value = noiseTexture(bakeNoise(SKY.seed), SKY.tiers[tier].sharp);
  shared.uPuffs.value = puffTexture(SKY.seed);
  shared.uSunDir.value.set(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  hazeOut(fogBase);

  syncEye();

  backdrop = new THREE.Group();
  scene.add(backdrop);

  giant = makeDome();
  backdrop.add(giant);

  sun = new THREE.Sprite(new THREE.SpriteMaterial({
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
   * Drawn back to front by hand: the storm heads on the horizon, then the
   * decks, then the far banks lying on them, then the cloud standing round
   * her, then the motes at the lens. None
   * of them writes depth, so the order they are painted in is the order they
   * are seen in, and each is far enough from the next for that to be true.
   * They go on the SCENE, never on `world`, which is emptied between legs.
   */
  const layers = buildFormations(tier);
  scene.add(layers[0]);
  const sheets = buildDecks(tier);
  for (let i = 0; i < sheets.length; i++) scene.add(sheets[i]);
  scene.add(layers[1]);
  scene.add(layers[2]);
  scene.add(buildRivers(tier));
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
    veilMaterial()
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
  const y = EYE.y - shift.y;
  const k = deckBelow(y);
  const fx = EYE.x - shift.x, fz = EYE.z - shift.z;
  let depth = 0;
  for (let i = 0; i < 2; i++) {
    const off = Math.abs(y - deckHeight(k + i));
    if (off < SKY.deck.thickness) {
      depth = Math.max(depth, (1 - off / SKY.deck.thickness) * deckCover(fx, fz, k + i));
    }
  }
  // And never at a dock, where the cloud itself is kept off.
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
  placeWeather();

  updateWeather(dt, reduceMotion);
  updateRivers(dt, mood.wind, reduceMotion);

  // The far distance keeps the VIEWER company but never turns with her.
  if (backdrop) backdrop.position.copy(EYE);

  // Clear air at whichever docks are near, whether or not she is bound there.
  clearTheDocks(EYE);

  // The high ceiling goes by overhead, very slowly, as she crosses under it.
  shared.uUnderRoof.value.set(EYE.x + origin.x, EYE.z + origin.z)
    .multiplyScalar(1 / SKY.ceiling.height);

  // The colour of the air where she is on the planet.
  const tint = shared.uTint.value;
  airAt(EYE.x + origin.x, EYE.y + origin.y, EYE.z + origin.z, fogBase, tint);
  darken(fogBase, tint);
  if (sun) sun.material.opacity = 1 - mood.menace * SKY.menace.sunLost;
  // Bad weather draws the light and the dark of a cloud apart, or a storm is
  // only everything the same colour.
  const gulf = mood.menace * SKY.menace.contrast;
  shared.uLit.value.copy(LIT).multiply(tint).multiplyScalar(1 + gulf);
  shared.uShade.value.copy(SHADE).multiply(tint);
  shared.uUnder.value.copy(UNDER).multiply(tint).multiplyScalar(1 - gulf * 0.5);
  shared.uDeep.value.copy(DEEP).multiply(tint);

  updateDecks(EYE);
  updateFormations(EYE, reduceMotion, mood.menace);

  // Eased, so cloud closes in over a moment and lifts over a moment.
  const want = Math.max(0, Math.min(1, cloudDepth()));
  veil += (want - veil) * Math.min(1, dt * SKY.veil.rate);
  if (dt === 0) veil = want;
  shared.uVeil.value = veil;

  if (veilShell) {
    veilShell.position.copy(EYE);
    const u = veilShell.material.uniforms;
    u.uOpacity.value = veil * SKY.veil.opacity;
    veilShell.visible = u.uOpacity.value > 0.004;
  }
  // The murk goes paler inside cloud. Its COLOUR, never its density.
  scratch.copy(fogBase).lerp(fogCloud, veil * SKY.veil.fogTint);
  if (scene && scene.fog) scene.fog.color.copy(scratch);
  hazeOut(scratch);
  shared.uHorizonOut.value.copy(HORIZON).multiply(tint).lerp(scratch, SKY.air.lineLean)
    .multiplyScalar(1 + mood.menace * SKY.menace.contrast)
    .convertLinearToSRGB();

  // Her way through the air, from the pose and not from how far the eye
  // moved: on arrival the eye jumps a whole leg in one frame.
  const frac = flying ? Math.max(0, Math.min(1, speedFrac || 0)) : 0;
  airVelocity.copy(shipFwd).multiplyScalar(frac * LEG.forwardSpeed);
  updateMotes(EYE, airVelocity, veil, reduceMotion, mood, dt);
}
