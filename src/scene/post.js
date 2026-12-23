/**
 * Sun shafts and bloom: light added to the finished picture.
 *
 * THE GAME IS DRAWN EXACTLY AS IT ALWAYS WAS, AND THEN THIS IS LAID ON TOP.
 *
 * The usual way to do this is to draw the whole scene into a high range
 * buffer and tone map it at the end. three will do that for the asking, and
 * it was the plan. It also moves where the fog is mixed, from after tone
 * mapping to before it, and that changes how quickly a drifter fades into the
 * murk. How far a pilot can see is a gameplay number that the spawn distances
 * and warning ranges are tuned against, and nothing about the look of the sky
 * is worth quietly retuning it.
 *
 * So nothing upstream of this file changes. The frame is drawn to the screen
 * as before. Then it is copied back off the screen, the bright parts of it
 * are kept and shrunk to a quarter size, and from that small bright picture
 * two things are made:
 *
 *   BLOOM is the bright parts blurred, so the sun and the lit tops of the
 *   cloud glow a little past their own edges.
 *
 *   SHAFTS are the bright parts round the sun smeared outward along lines
 *   from where the sun is on the glass. Wherever something darker stands in
 *   the way, a cloud, the hull, a window frame, the smear has a gap in it,
 *   and the gaps are what the eye reads as beams of light coming past an
 *   edge. They always point back at the sun, which makes them one more thing
 *   in the sky that says which way she is facing.
 *
 * Both are added to what is already on the screen. Add nothing and the
 * picture is untouched, which is exactly what happens on the lite tier, with
 * `?post=off` in the address, and for any machine that cannot do it.
 *
 * Five small passes at a quarter and an eighth of the screen, and one copy.
 * All of it is built once. Only a change in the size of the window makes
 * anything new.
 */

import * as THREE from 'three';
import { POST, SKY } from '../data.js';
import { renderer, camera, skyTier } from './setup.js';

let enabled = false;

/** One triangle that covers the screen, and a camera that does nothing. */
let quad = null;
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

/** The picture as drawn, copied back off the screen each frame. */
let frame = null;
/** Quarter size: the bright parts, then blurred. Eighth size: blurred wider. */
let bright = null, blurA = null, blurB = null, wideA = null, wideB = null, shaft = null;

let mats = null;
const size = new THREE.Vector2();
const built = new THREE.Vector2();

const sunDir = new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
const _p = new THREE.Vector3();
const _fwd = new THREE.Vector3();

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** A material for one pass: no depth, no tone mapping, no fog, just the sum. */
function pass(fragmentShader, uniforms, additive) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    transparent: !!additive,
    blending: additive ? THREE.AdditiveBlending : THREE.NoBlending
  });
}

function target(w, h) {
  const rt = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
    depthBuffer: false, stencilBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
  });
  rt.texture.generateMipmaps = false;
  return rt;
}

/** Make, or remake, everything that is the size of the window. */
function fit() {
  renderer.getDrawingBufferSize(size);
  if (size.x === built.x && size.y === built.y) return;
  built.copy(size);

  // The only disposal in the file, and only when the window changes size.
  if (frame) {
    frame.dispose();
    for (const rt of [bright, blurA, blurB, wideA, wideB, shaft]) rt.dispose();
  }
  frame = new THREE.FramebufferTexture(size.x, size.y);
  frame.minFilter = frame.magFilter = THREE.LinearFilter;

  const q = POST.scale, w = Math.floor(size.x / q), h = Math.floor(size.y / q);
  bright = target(w, h); blurA = target(w, h); blurB = target(w, h); shaft = target(w, h);
  wideA = target(w >> 1, h >> 1); wideB = target(w >> 1, h >> 1);
}

/** Build the passes. Call once, after the renderer exists. */
export function buildPost() {
  let asked = '';
  try { asked = new URLSearchParams(window.location.search).get('post') || ''; } catch (e) { /* no address */ }
  // WebGL2 only: reading the screen back into a texture this way needs it.
  const able = renderer && renderer.capabilities && renderer.capabilities.isWebGL2 !== false;
  enabled = able && skyTier === 'full' && asked !== 'off';
  if (!enabled) return;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  quad = new THREE.Mesh(geo, null);
  quad.frustumCulled = false;

  mats = {
    // Keep what is bright, and let it in gently over a knee so the edge of
    // the glow is not a contour. Four taps, because this is also the step
    // down to a quarter size and one tap would shimmer.
    bright: pass(/* glsl */`
      uniform sampler2D tFrame;
      uniform vec2 uTexel;
      uniform vec2 uKnee;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tFrame, vUv + uTexel * vec2(-1.0, -1.0)).rgb
               + texture2D(tFrame, vUv + uTexel * vec2( 1.0, -1.0)).rgb
               + texture2D(tFrame, vUv + uTexel * vec2(-1.0,  1.0)).rgb
               + texture2D(tFrame, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
        c *= 0.25;
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        float keep = smoothstep(uKnee.x, uKnee.x + uKnee.y, lum);
        gl_FragColor = vec4(c * keep, 1.0);
      }
    `, { tFrame: { value: null }, uTexel: { value: new THREE.Vector2() }, uKnee: { value: new THREE.Vector2(POST.threshold, POST.knee) } }),

    // One direction of a soft blur. Run across, then down.
    blur: pass(/* glsl */`
      uniform sampler2D tSrc;
      uniform vec2 uStep;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
        c += (texture2D(tSrc, vUv + uStep * 1.384615).rgb + texture2D(tSrc, vUv - uStep * 1.384615).rgb) * 0.316216;
        c += (texture2D(tSrc, vUv + uStep * 3.230769).rgb + texture2D(tSrc, vUv - uStep * 3.230769).rgb) * 0.070270;
        gl_FragColor = vec4(c, 1.0);
      }
    `, { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } }),

    // The smear. Each pixel looks back along the line to the sun and adds up
    // what bright there is on the way, fading with distance. Only the bright
    // that is near the sun counts, or every lit cloud in the sky would throw
    // rays of its own.
    shaft: pass(/* glsl */`
      uniform sampler2D tSrc;
      uniform vec2 uSun;
      uniform float uAspect;
      uniform vec3 uShape;
      varying vec2 vUv;
      void main() {
        vec2 step = (uSun - vUv) * (uShape.x / float(SAMPLES));
        vec2 uv = vUv;
        float weight = 1.0;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < SAMPLES; i++) {
          uv += step;
          vec2 d = (uv - uSun) * vec2(uAspect, 1.0);
          float near = 1.0 - smoothstep(uShape.z * 0.35, uShape.z, length(d));
          sum += texture2D(tSrc, uv).rgb * weight * near;
          weight *= uShape.y;
        }
        gl_FragColor = vec4(sum / float(SAMPLES), 1.0);
      }
    `, {
      tSrc: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 },
      uShape: { value: new THREE.Vector3(POST.shaftReach, POST.shaftDecay, POST.shaftRadius) }
    }),

    // Laid on top of the picture that is already there.
    lay: pass(/* glsl */`
      uniform sampler2D tBloom;
      uniform sampler2D tWide;
      uniform sampler2D tShaft;
      uniform vec4 uGain;
      uniform vec3 uShaftTint;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tBloom, vUv).rgb * uGain.x
               + texture2D(tWide, vUv).rgb * uGain.y
               + texture2D(tShaft, vUv).rgb * uShaftTint * uGain.z * uGain.w;
        gl_FragColor = vec4(c, 1.0);
      }
    `, {
      tBloom: { value: null }, tWide: { value: null }, tShaft: { value: null },
      uGain: { value: new THREE.Vector4(POST.bloom, POST.bloomWide, POST.shafts, 0) },
      uShaftTint: { value: new THREE.Color(POST.shaftTint) }
    }, true)
  };
  mats.shaft.defines = { SAMPLES: POST.shaftSamples };
}

function draw(material, into) {
  quad.material = material;
  renderer.setRenderTarget(into);
  renderer.render(quad, quadCamera);
}

/**
 * Add the light. Call straight after the scene has been drawn to the screen.
 */
export function renderPost() {
  if (!enabled) return;
  fit();

  // Where the sun is on the glass, and whether it is in front of her at all.
  camera.getWorldDirection(_fwd);
  const facing = _fwd.dot(sunDir);
  _p.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
  const off = Math.max(Math.abs(_p.x), Math.abs(_p.y));
  // Fades as the sun leaves the glass and is gone when it is abeam, so the
  // shafts never snap on or off as she turns.
  const sunOn = Math.max(0, Math.min(1, (facing - POST.shaftFacing[0]) / (POST.shaftFacing[1] - POST.shaftFacing[0])))
    * (1 - Math.max(0, Math.min(1, (off - POST.shaftEdge[0]) / (POST.shaftEdge[1] - POST.shaftEdge[0]))));

  renderer.copyFramebufferToTexture(frame);

  const autoClear = renderer.autoClear;
  mats.bright.uniforms.tFrame.value = frame;
  mats.bright.uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
  draw(mats.bright, bright);

  const b = mats.blur.uniforms;
  b.tSrc.value = bright.texture; b.uStep.value.set(1 / bright.width, 0); draw(mats.blur, blurA);
  b.tSrc.value = blurA.texture; b.uStep.value.set(0, 1 / bright.height); draw(mats.blur, blurB);
  b.tSrc.value = blurB.texture; b.uStep.value.set(1 / wideA.width, 0); draw(mats.blur, wideA);
  b.tSrc.value = wideA.texture; b.uStep.value.set(0, 1 / wideA.height); draw(mats.blur, wideB);

  if (sunOn > 0.003) {
    const s = mats.shaft.uniforms;
    s.tSrc.value = blurB.texture;
    s.uSun.value.set(_p.x * 0.5 + 0.5, _p.y * 0.5 + 0.5);
    s.uAspect.value = size.x / size.y;
    draw(mats.shaft, shaft);
  }

  const l = mats.lay.uniforms;
  l.tBloom.value = blurB.texture;
  l.tWide.value = wideB.texture;
  l.tShaft.value = shaft.texture;
  l.uGain.value.w = sunOn > 0.003 ? sunOn : 0;
  renderer.autoClear = false;
  draw(mats.lay, null);
  renderer.autoClear = autoClear;
}

/**
 * Have the sun's shafts ready. They are the one pass that is left out until
 * the sun is on the glass, so without this the first look at it is late.
 */
export function warmPost() {
  if (!enabled) return;
  fit();
  mats.shaft.uniforms.tSrc.value = blurB.texture;
  draw(mats.shaft, shaft);
  renderer.setRenderTarget(null);
}

/** Whether the light is being added on this machine, for the checks. */
export function postEnabled() { return enabled; }
