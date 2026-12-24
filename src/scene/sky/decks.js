/**
 * The cloud decks: the floor under her and the ceiling over her.
 *
 * Weather in a gas giant settles into layers, and a pilot between two of them
 * is flying down a corridor with a floor and a roof. That corridor is most of
 * what was missing from this sky. A floor that slides back under the keel is
 * a ground speed. Its far edge, dropping below the eye line, is a horizon.
 * Tilt the ship and the sheets tilt the other way, so a turn and a climb
 * can both be read off the window with nothing else in view.
 *
 * Each deck is one large sheet that travels with the eye, so there is always
 * deck out to the horizon, but the PATTERN on it is fixed to the world: it is
 * looked up from where each fragment actually is. So the sheet goes with her
 * and the cloud on it does not, the same way a torch beam goes with you and
 * the floor it lights stays put.
 *
 * FOUR ARE DRAWN: the floor and roof of the corridor she is in, and one more
 * beyond each. The outer pair are what is seen through the holes, another
 * whole country of cloud a long way down, and they are what makes a climb
 * through a deck seamless. The stack goes on for ever, so as she passes
 * through a deck all four move up one, and the outer pair have faded to
 * nothing by the height at which that happens.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { shared, commonGLSL, deckHeight, deckBelow, deckThreshold } from './field.js';
import { origin } from '../../flight/places.js';

/** The sheets, in the order of WHICH. @type {THREE.Mesh[]} */
const sheets = [];

/** Which deck each sheet is, counted from the one under her. */
const WHICH = [0, 1, -1, 2];

/** Which deck each sheet is being at the moment. */
const showing = [0, 1, -1, 2];

const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));

/**
 * A disc drawn as rings, finer near the middle.
 *
 * One huge square would be just as flat, but a triangle forty kilometres long
 * passing under the lens is hard on the graphics card's arithmetic, and the
 * pattern on it shivers. The rings crowd toward the centre and stretch toward
 * the rim.
 */
function discGeometry(radius, rings, spokes) {
  const pos = new Float32Array((rings * spokes + 1) * 3);
  const index = [];
  // Vertex 0 is the centre; the rest are ring by ring.
  for (let r = 0; r < rings; r++) {
    const rad = radius * Math.pow((r + 1) / rings, 4);
    for (let s = 0; s < spokes; s++) {
      const a = s / spokes * Math.PI * 2;
      const i = (1 + r * spokes + s) * 3;
      pos[i] = Math.cos(a) * rad;
      pos[i + 2] = Math.sin(a) * rad;
    }
  }
  for (let s = 0; s < spokes; s++) {
    index.push(0, 1 + s, 1 + (s + 1) % spokes);
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < spokes; s++) {
      const a = 1 + r * spokes + s, b = 1 + r * spokes + (s + 1) % spokes;
      const c = a + spokes, d = b + spokes;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}

/**
 * Build the sheets.
 * @param {string} tier 'full' or 'lite'
 * @returns {THREE.Mesh[]}
 */
export function buildDecks(tier) {
  const D = SKY.deck;
  const geo = discGeometry(D.radius, D.rings, D.spokes);

  for (let i = 0; i < WHICH.length; i++) {
    const material = new THREE.ShaderMaterial({
      name: 'SkyDeck',
      defines: tier === 'lite' ? { LITE: 1 } : {},
      uniforms: {
        uNoise: shared.uNoise,
        uKeepA: shared.uKeepA,
        uKeepB: shared.uKeepB,
        uShift: shared.uShift,
        uSunDir: shared.uSunDir,
        uHazeOut: shared.uHazeOut,
        uHorizonOut: shared.uHorizonOut,
        uBolt: shared.uBolt,
        uDeckY: { value: 0 },
        uDeckK: { value: 0 },
        uShape: { value: new THREE.Vector4(D.scale, D.detail, D.varyScale, D.vary) },
        uSecond: { value: D.second },
        /** the threshold, how soft, and how strongly this sheet shows */
        uCover: { value: new THREE.Vector3(0.4, D.soft, 1) },
        uRelief: { value: new THREE.Vector2(D.lightStep, D.relief) },
        uRoof: { value: new THREE.Vector2(D.roofFrom, D.roofTo) },
        uFade: { value: new THREE.Vector4(D.closeFrom, D.closeTo, 1 / D.hazeLength, D.nearFade) },
        uOpacity: { value: D.opacity },
        uLit: shared.uLit,
        uShade: shared.uShade,
        uUnder: shared.uUnder,
        uDeep: shared.uDeep,
        /** the close layer: turns a unit, how strong, and where it fades */
        uFine: { value: new THREE.Vector4(D.fineScale, D.fine, D.fineFrom, D.fineTo) }
      },
      vertexShader: /* glsl */`
        uniform float uDeckY;
        varying vec3 vWorld;
        void main() {
          // The sheet rides with the eye. Where a vertex IS in the world is
          // what the pattern is looked up from, so the cloud stays put.
          vec3 world = vec3(cameraPosition.x + position.x, uDeckY, cameraPosition.z + position.z);
          vWorld = world;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform sampler2D uNoise;
        uniform vec3 uShift;
        uniform vec3 uSunDir;
        uniform vec3 uHazeOut;
        uniform float uDeckY;
        uniform float uDeckK;
        uniform vec4 uShape;
        uniform float uSecond;
        uniform vec3 uCover;
        uniform vec2 uRoof;
        uniform vec2 uRelief;
        uniform vec4 uFade;
        uniform float uOpacity;
        uniform vec3 uLit;
        uniform vec3 uShade;
        uniform vec3 uUnder;
        uniform vec3 uDeep;
        uniform vec4 uFine;
        varying vec3 vWorld;
        ${commonGLSL()}

        // MUST MIRROR deckDensity IN sky/field.js. Same taps, same weights.
        float deckDensity(vec2 f) {
          vec2 uv = f * uShape.x + uDeckK * vec2(0.37, 0.61);
          float broad = texture2D(uNoise, uv).r;
          vec2 uv2 = vec2(uv.x * 0.8 - uv.y * 0.6, uv.x * 0.6 + uv.y * 0.8) * uSecond;
          float wide = texture2D(uNoise, uv2 + vec2(0.13, 0.71)).r;
          vec2 uvl = vec2(uv.x * 0.6 + uv.y * 0.8, uv.y * 0.6 - uv.x * 0.8) * uShape.y * 0.57;
          float lumps = 0.5 * (texture2D(uNoise, uv * uShape.y + vec2(0.31, 0.17)).g
                             + texture2D(uNoise, uvl + vec2(0.59, 0.43)).g);
          float vary = texture2D(uNoise, uv * uShape.z + 0.5).a;
          return broad * 0.32 + wide * 0.36 + lumps * 0.32 + (vary - 0.5) * uShape.w;
        }

        void main() {
          vec3 rel = vWorld - cameraPosition;
          float dist = length(rel);
          float fromAbove = step(uDeckY, cameraPosition.y);

          // How strongly this sheet shows here at all. A floor runs to the
          // horizon. A roof does not: it dissolves into the light well before
          // that, or floor and roof would close on each other like a letter
          // box and there would be no open sky for the storm heads to stand
          // in. The two agree wherever they swap, because she is then level
          // with the sheet and the far part of it is thinner than a pixel.
          float show = uCover.z * mix(1.0 - smoothstep(uRoof.x, uRoof.y, dist), 1.0, fromAbove);
          if (show < 0.004) discard;

          vec2 f = vWorld.xz - uShift.xz;
          float dens = deckDensity(f);

          // Close under her the pattern is blown up so far that it is only a
          // smear, so near by there is a finer one worked into it, which is
          // gone before it is far enough off to shimmer or to repeat. Two
          // readings, turned against each other, for the same reason the
          // broad ones are. Its slopes are taken out here because they have to
          // be, and the reading itself is only paid for close to.
          vec2 fa = vec2(f.x * 0.8 + f.y * 0.6, f.y * 0.8 - f.x * 0.6) * uFine.x;
          vec2 fb = vec2(f.x * 0.28 - f.y * 0.96, f.x * 0.96 + f.y * 0.28) * uFine.x * 0.43;
          vec2 fax = dFdx(fa), fay = dFdy(fa), fbx = dFdx(fb), fby = dFdy(fb);
          float close = 1.0 - smoothstep(uFine.z, uFine.w, dist);
          float fine = 0.0;
          if (close > 0.0) {
            #ifdef LITE
              fine = (textureGrad(uNoise, fb, fbx, fby).r - 0.5) * close;
            #else
              fine = (textureGrad(uNoise, fa, fax, fay).g * 0.45
                    + textureGrad(uNoise, fb, fbx, fby).r * 0.55 - 0.5) * close;
            #endif
            dens += fine * uFine.y;
          }
          float a = smoothstep(uCover.x, uCover.x + uCover.y, dens);
          // Real cloud has thickness, so a floor full of holes closes up as
          // it runs away: at a slant one heap hides the gap behind it.
          float shut = smoothstep(uFade.x, uFade.y, dist) * fromAbove;
          a = mix(a, 1.0, shut);
          if (a < 0.004) discard;

          // Relief. The sheet is flat, but thicker cloud stands taller, so a
          // step toward the sun says whether this spot is on a face turned
          // to the light or one turned away. Two more taps buy the difference
          // between a deck and a stain.
          float light = 0.55;
          #ifndef LITE
            vec2 sunward = normalize(uSunDir.xz) * uRelief.x;
            light = clamp(0.55 + (dens - fine * uFine.y - deckDensity(f + sunward)) * uRelief.y, 0.0, 1.0);
          #endif

          light = clamp(light + fine * uFine.y * 7.0, 0.0, 1.0);

          // Seen from above it is sunlit cloud top. Seen from below it is the
          // underside, which is in its own shade and lit only by the glow
          // coming up from the depths.
          // Thick cloud is bright cloud. The middle of a bank stands in full
          // sun; its thin edge is mostly the shade showing through.
          float thick = smoothstep(uCover.x, uCover.x + uCover.y * 3.0, dens);
          float bright = light * (0.35 + 0.65 * thick);
          vec3 top = mix(uUnder, uShade, smoothstep(-0.12, 0.34, bright));
          top = mix(top, uLit, smoothstep(0.26, 0.85, bright) * ${glsl(D.brightest)});
          // A deck far under her is down where the light hardly gets. What is
          // seen through a hole in the floor is an abyss and not more floor.
          top = mix(top, top * 0.42 + uDeep * 0.5, smoothstep(${glsl(D.sinkFrom)}, ${glsl(D.sinkTo)}, cameraPosition.y - uDeckY));
          vec3 below = mix(uUnder, uShade, light * 0.6);
          gl_FragColor = vec4(mix(below, top, fromAbove), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>

          // Air between here and there. It goes the colour of the haze, which
          // is the colour of the dome along the horizon, so by the time the
          // sheet ends there is nothing left of it to have an edge.
          float haze = 1.0 - exp(-dist * uFade.z);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, farHaze(uHazeOut, rel / dist, dist), haze);
          a *= mix(uOpacity, 1.0, shut) * show;

          // A sheet has no thickness, so flying through it would be flying
          // through a sheet of paper. The part of it near her thins away as
          // she comes up to its height and the veil takes over; the far part
          // stays, because that is still her horizon.
          float clear = smoothstep(0.0, uFade.w, abs(cameraPosition.y - uDeckY));
          a *= max(clear, smoothstep(uFade.w * 4.0, uFade.w * 10.0, dist));

          gl_FragColor.a = a;
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false
    });

    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    // The outer pair first, because the inner pair are in front of them.
    mesh.renderOrder = i < 2 ? -6 : -7;
    sheets.push(mesh);
  }
  return sheets;
}

/**
 * Put the sheets either side of the eye.
 * @param {THREE.Vector3} eye world position
 */
export function updateDecks(eye) {
  const D = SKY.deck, gap = SKY.cloudLayerGap;
  const y = eye.y + origin.y;
  const floor = deckBelow(y);
  for (let i = 0; i < sheets.length; i++) {
    const k = floor + WHICH[i];
    showing[i] = k;
    const u = sheets[i].material.uniforms;
    u.uDeckY.value = deckHeight(k) - origin.y;
    // Folded down, so a deck a thousand layers up still has a small number to
    // offset its pattern by and the offset survives single precision.
    u.uDeckK.value = ((k % 64) + 64) % 64;
    u.uCover.value.x = deckThreshold(k);
    // Gone by two gaps off, which is how far off an outer one is when the
    // four of them move up or down.
    const off = Math.abs(deckHeight(k) - y) / gap;
    const t = Math.max(0, Math.min(1, (2 - off) / (2 - D.outerFull)));
    u.uCover.value.z = t * t * (3 - 2 * t);
    sheets[i].visible = u.uCover.value.z > 0.004;
  }
}

/** @returns {number[]} which decks are being drawn, floor and roof first */
export function decksShowing() { return showing; }
