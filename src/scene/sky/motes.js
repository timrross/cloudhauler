/**
 * Motes: the specks of ice and dust hanging in the air around her.
 *
 * SPEED IS READ OFF WHAT IS NEAR. A cloud a kilometre away crawls across the
 * glass however fast she is going. A speck three lengths off the bow goes
 * past in a blink. So the sense of way on comes from a volume of small things
 * close to the eye, and it always has: this replaces the streaks, which did
 * the same job with one flaw. They were fixed to the SHIP. They ran down her
 * nose whichever way she was actually travelling, so they said how fast and
 * nothing else, and in a turn they turned with her and told her nothing.
 *
 * These are fixed to the WORLD. Each one hangs where it is, and she flies
 * through them. Going ahead they stream aft. In a turn they sweep across the
 * glass. In a climb they fall away below. Every motion of the ship is the
 * opposite motion of the whole field, which is exactly what an eye uses to
 * know which way it is going.
 *
 * THE BOX WRAPS. There are only a couple of thousand, in a box around the
 * eye. A mote that falls out of the back of the box comes in again at the
 * front, in step, so the field is endless and nothing is ever moved by the
 * processor: the whole thing is one sum in the vertex shader. The wrap is
 * taken on the eye's position WITHIN one box, worked out in double precision
 * here and handed down small, so the field is as steady ten kilometres out as
 * it is at the buoy.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { mulberry32 } from './noise.js';
import { drift } from './field.js';
import { origin } from '../../flight/places.js';

/** @type {THREE.Mesh|null} */
let mesh = null;

const eyeInBox = new THREE.Vector3();
const velocity = new THREE.Vector3();
/** How far fast air has carried them, folded into one box. */
const blown = new THREE.Vector3();

/** Fold a coordinate into one box length, never negative. */
function wrap(v, box) {
  return v - Math.floor(v / box) * box;
}

/**
 * @param {string} tier 'full' or 'lite'
 * @returns {THREE.Mesh}
 */
export function buildMotes(tier) {
  const M = SKY.motes;
  const count = (SKY.tiers[tier] || SKY.tiers.full).motes;

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0
  ]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);

  // Where each sits in the box, 0 to 1 on each axis, and one more number to
  // make it its own size and brightness. Seeded, like the rest of the sky.
  const rng = mulberry32(SKY.seed ^ 0x51ED270B);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rng();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    name: 'SkyMotes',
    uniforms: {
      uEyeInBox: { value: eyeInBox },
      uVelocity: { value: velocity },
      uBox: { value: M.box },
      /** how much longer than the rest the few long streaks are, in a wind */
      uGust: { value: 0 },
      /** size, shutter seconds, near fade, opacity */
      uLook: { value: new THREE.Vector4(M.size, M.shutter, M.near, M.opacity) },
      uColour: { value: new THREE.Color(M.colour) }
    },
    vertexShader: /* glsl */`
      attribute vec4 aSeed;
      uniform vec3 uEyeInBox;
      uniform vec3 uVelocity;
      uniform float uBox;
      uniform float uGust;
      uniform vec4 uLook;
      varying vec2 vP;
      varying float vAlpha;
      varying float vLong;
      void main() {
        // Where this mote is, measured from the eye, wrapped into the box.
        // Everything here is a small number: no world coordinate comes near.
        vec3 rel = (fract(aSeed.xyz - uEyeInBox / uBox + 0.5) - 0.5) * uBox;
        float dist = length(rel);
        vec3 centre = mat3(viewMatrix) * rel;

        // Smeared along the way the air is going past the lens, by how far it
        // travels while the shutter is open. At a stand that is no distance
        // and it is a speck. At full ahead it is a streak.
        vec3 smear = -(mat3(viewMatrix) * uVelocity) * uLook.y;
        float len = length(smear);
        vec3 along = len > 0.0001 ? smear / len : vec3(0.0, 1.0, 0.0);
        // In fast air a few of them are torn out into long streaks.
        float torn = uGust * step(${1 - SKY.gust.share}, aSeed.w);
        len *= 1.0 + torn;
        // In this order, or the square comes out facing away from the lens
        // and is culled: every mote was there, and none was drawn.
        vec3 across = cross(normalize(centre), along);
        float acrossLen = length(across);
        across = acrossLen > 0.0001 ? across / acrossLen : vec3(1.0, 0.0, 0.0);

        float w = uLook.x * (0.55 + aSeed.w * 0.9);
        vec3 pos = centre + along * position.y * (len + w) + across * position.x * w;
        gl_Position = projectionMatrix * vec4(pos, 1.0);
        vP = position.xy * 2.0;
        // How many times longer than wide, so the fragment can round the ends.
        vLong = (len + w) / w;

        // Fades out toward the walls of the box, so nothing is seen to wrap,
        // and before it reaches the eye, so nothing hangs inside the cabin.
        float edge = 1.0 - smoothstep(uBox * 0.32, uBox * 0.5, dist);
        float close = smoothstep(uLook.z, uLook.z * 4.0, dist);
        // A streak is the same light spread over more glass, so it is fainter
        // per pixel. Without this the field gets brighter the faster she goes.
        float spread = 1.0 / (1.0 + 0.07 * len / w / (1.0 + torn));
        vAlpha = uLook.w * edge * close * spread * (0.45 + aSeed.w * 0.55);
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColour;
      varying vec2 vP;
      varying float vAlpha;
      varying float vLong;
      void main() {
        // A round speck, drawn out into a streak with round ends: the
        // distance to a line segment down the middle of the square. As a
        // plain square it read as a dead pixel.
        float d = length(vec2(vP.x, max(abs(vP.y) * vLong - (vLong - 1.0), 0.0)));
        float a = 1.0 - smoothstep(0.3, 1.0, d);
        // Laid OVER the sky, not added to it. This sky is bright nearly
        // everywhere, and light added to a bright thing is no change at all:
        // as an additive glow these were there and could not be seen.
        gl_FragColor = vec4(uColour, a * vAlpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    // Either way round. Which side of a smear faces the lens depends on
    // which way she is going.
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false
  });

  mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  return mesh;
}

/**
 * @param {THREE.Vector3} eye
 * @param {THREE.Vector3} vel how the eye is moving through the air, units a second
 * @param {number} veil 0 to 1, how deep in cloud she is
 * @param {boolean} reduceMotion no smear for a player who asked for less
 * @param {{wind:number, blow:THREE.Vector3}} mood fast air, from sky/weather.js
 * @param {number} dt seconds
 */
export function updateMotes(eye, vel, veil, reduceMotion, mood, dt) {
  if (!mesh) return;
  const M = SKY.motes;
  blown.set(wrap(blown.x + mood.blow.x * dt, M.box), wrap(blown.y + mood.blow.y * dt, M.box),
    wrap(blown.z + mood.blow.z * dt, M.box));
  // They ride the wind, a little, so the air is alive at a dead stop. Taking
  // the drift off the eye is the same as adding it to every mote. From where
  // she is on the planet, so mooring does not shuffle them.
  eyeInBox.set(
    wrap(eye.x + origin.x - drift.x * M.windShare - blown.x, M.box),
    wrap(eye.y + origin.y - blown.y, M.box),
    wrap(eye.z + origin.z - drift.y * M.windShare - blown.z, M.box)
  );
  if (reduceMotion) velocity.set(0, 0, 0); else velocity.copy(vel).sub(mood.blow);
  mesh.material.uniforms.uGust.value = reduceMotion ? 0 : mood.wind * SKY.gust.stretch;
  // Thicker and brighter inside cloud: that is what cloud is made of.
  mesh.material.uniforms.uLook.value.w =
    M.opacity * (reduceMotion ? M.reducedShare : 1) * (1 + veil * M.veilBoost);
}

/** For the checks: where a mote sits relative to the eye, the shader's sum. */
export function moteOffset(i, out) {
  const M = SKY.motes;
  const s = mesh.geometry.attributes.aSeed.array;
  const f = v => { const t = v + 0.5; return (t - Math.floor(t)) - 0.5; };
  // Rounded to single precision first, as the graphics card will have it.
  out.set(
    f(s[i * 4] - Math.fround(eyeInBox.x) / M.box) * M.box,
    f(s[i * 4 + 1] - Math.fround(eyeInBox.y) / M.box) * M.box,
    f(s[i * 4 + 2] - Math.fround(eyeInBox.z) / M.box) * M.box
  );
  return out;
}

/** @returns {number} how many motes there are */
export function moteCount() {
  return mesh ? mesh.geometry.instanceCount : 0;
}
