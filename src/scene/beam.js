/**
 * The mining beam, as it is seen.
 *
 * The flight step decides what the beam is doing and writes it down in
 * `beam` (flight/update.js): whether it is on, where its two ends are,
 * whether it has hold of a chunk and how far through that chunk it is. This
 * module only draws that. It changes nothing, so the beam looks exactly like
 * what it is doing and can never mine something it does not appear to touch,
 * which was the whole trouble with mining by gun.
 *
 * It is a bright thin core inside a soft wide glow, and a flare where it
 * meets the stone. Running on nothing it is faint, so a pilot can see where
 * it is pointing and line it up. On a chunk it comes up to full strength and
 * the flare swells as the chunk gives, which is the progress bar. With the
 * hold full it turns amber: on the stone, cutting nothing.
 *
 * Three objects, built once and never thrown away, on the scene and not on
 * `world`, which is emptied between legs.
 */

import * as THREE from 'three';
import { BEAM, ORE } from '../data.js';
import { scene } from './setup.js';
import { beam } from '../flight/update.js';

let core = null, glow = null, flare = null;

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _colour = new THREE.Color();
const idle = new THREE.Color(BEAM.colour);
const full = new THREE.Color(BEAM.fullColour);

/** Watched, not sampled once, so changing the setting takes effect at once. */
let reduceMotion = false;
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduceMotion = mq.matches;
  const listen = mq.addEventListener ? mq.addEventListener.bind(mq) : mq.addListener.bind(mq);
  listen('change', e => { reduceMotion = e.matches; });
}

/** A soft round spot, for the flare. */
function flareTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Light, never fogged, never hidden by cloud: the tool has to be seen. */
function lightMaterial(opts) {
  return Object.assign({
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  }, opts);
}

/** Build the beam. Call once. */
export function buildBeam() {
  // One unit long and one unit across at the far end, stood on end, so a
  // scale is a size. NARROW AT THE NEAR END: a beam of even width is a few
  // units from the lens in the cabin and a long way off at the chunk, so
  // drawn as a plain tube its near end filled a third of the windscreen with
  // white. Tapered, it is about as wide on the glass all the way along.
  const tube = new THREE.CylinderGeometry(1, BEAM.taper, 1, 8, 1, true);
  core = new THREE.Mesh(tube, new THREE.MeshBasicMaterial(lightMaterial({ color: 0xffffff })));
  glow = new THREE.Mesh(tube, new THREE.MeshBasicMaterial(lightMaterial({ color: BEAM.colour, side: THREE.DoubleSide })));
  flare = new THREE.Sprite(new THREE.SpriteMaterial(lightMaterial({ map: flareTexture(), color: BEAM.colour })));
  for (const o of [core, glow, flare]) {
    o.visible = false;
    o.frustumCulled = false;
    o.renderOrder = 5;
    scene.add(o);
  }
}

/** Put it away. Call whenever she is not flying. */
export function hideBeam() {
  if (!core) return;
  core.visible = glow.visible = flare.visible = false;
}

/**
 * Draw the beam for a frame.
 * @param {number} t elapsed seconds
 */
export function updateBeam(t) {
  if (!core) return;
  if (!beam.on) { hideBeam(); return; }

  _dir.copy(beam.to).sub(beam.from);
  const len = _dir.length();
  if (len < 1e-3) { hideBeam(); return; }
  _dir.divideScalar(len);
  _q.setFromUnitVectors(UP, _dir);
  _mid.copy(beam.from).addScaledVector(_dir, len * 0.5);

  // What colour it is saying. Its own green on nothing, the ore's colour on a
  // chunk so the kind is plain before it is aboard, amber with no room.
  if (beam.full) _colour.copy(full);
  else if (beam.hit && ORE[beam.ore]) _colour.setHex(ORE[beam.ore].col).lerp(idle, 0.35);
  else _colour.copy(idle);

  const flicker = reduceMotion ? 1 : 0.86 + 0.14 * Math.sin(t * BEAM.flickerRate);
  const strength = (beam.hit ? BEAM.opacity : BEAM.idleOpacity) * flicker;

  core.visible = glow.visible = true;
  core.position.copy(_mid); core.quaternion.copy(_q);
  core.scale.set(BEAM.coreWidth, len, BEAM.coreWidth);
  core.material.opacity = strength;
  // The core stays near white and only leans toward the colour, so it reads
  // as light with the glow round it carrying what kind.
  core.material.color.copy(_colour).lerp(_white, 0.6);

  glow.position.copy(_mid); glow.quaternion.copy(_q);
  glow.scale.set(BEAM.glowWidth, len, BEAM.glowWidth);
  glow.material.opacity = strength * 0.4;
  glow.material.color.copy(_colour);

  flare.visible = beam.hit;
  if (beam.hit) {
    const size = BEAM.flare[0] + (BEAM.flare[1] - BEAM.flare[0]) * beam.progress;
    flare.position.copy(beam.to);
    flare.scale.set(size, size, 1);
    flare.material.color.copy(_colour);
    flare.material.opacity = (0.55 + 0.45 * beam.progress) * flicker;
  }
}

const _white = new THREE.Color(0xffffff);
