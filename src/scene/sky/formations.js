/**
 * The clouds: banks and towers standing on the decks, wisps adrift between
 * them, great banks running away over the floor for miles, and the storm
 * heads on the horizon.
 *
 * CLOUDS ARE PLACES, AND THE SAME PLACES EVERY TIME. The atmosphere is cut
 * into cells. What stands in a cell is rolled from a hash of which cell it is,
 * so nothing has to be remembered: fly a hundred cells away and back, and the
 * cell is rolled again and comes out the same. There is no list of clouds
 * anywhere, only a rule for what a piece of sky contains, which is what lets
 * the weather be endless in every direction without ever holding more than
 * the patch around her. It is also why being PUT somewhere, at cast off or at
 * the dock, needs no special handling: wherever the eye is, the cells around
 * it are simply the cells around it.
 *
 * EVERY PUFF IS ONE INSTANCE of a single square, all drawn in one call. A
 * tower is forty ragged clumps (sky/puffs.js).
 *
 * THE HEAP IS LIT, NOT THE PUFF. Each used to be shaded as a ball of its own,
 * and they are laid down in no particular order within a heap, so a dark puff
 * from the back of it or the foot of it would land on top of a bright one and
 * show as a brown disc. Now each carries where it sits in its heap, and every
 * spot on it asks the same question: seen from here, where on the outside of
 * the WHOLE HEAP is this? Two puffs that overlap get the same answer where
 * they overlap, whichever was painted last, so the seams go and what is left
 * is one mass with a sunlit side, a shaded side and a dark foot.
 *
 * NOTHING HERE MAY HIDE WHAT SHE HAS TO SEE. Inside `puff.clearRange` every
 * puff thins to a wash, so a rock or a drifter close enough to matter is never
 * behind a wall of cloud.
 */

import * as THREE from 'three';
import { SKY, PLACES, STATIONS } from '../../data.js';
import { hash3, reseed, roll } from './noise.js';
import { PUFF_TILES } from './puffs.js';
import { origin } from '../../flight/places.js';
import {
  shared, commonGLSL, shift, deckHeight, deckBelow, deckDensity, deckThreshold
} from './field.js';

/**
 * Floats per puff: position 3, size 1, where it sits in its heap 3 (nought is
 * the middle and one the outside), one over the heap's reach and one over half
 * its height, then the height of the deck it belongs to, or for a storm head
 * which storm it is part of, and last its turn.
 */
const STRIDE = 11;

/**
 * How far past a deck she still has the one she has left behind, as a share
 * of the gap. While she is inside that, three decks are dressed and not two.
 */
const SPARE = 0.2;

const glsl = n => (Number.isInteger(n) ? n + '.0' : String(n));

/**
 * One layer of puffs: a buffer, a mesh and a count.
 * @typedef {{array:Float32Array, buffer:THREE.InstancedInterleavedBuffer,
 *            mesh:THREE.Mesh, cap:number, count:number, dropped:number}} Layer
 */

/** @type {Layer|null} the banks, towers and wisps near her */
let local = null;
/** @type {Layer|null} the great banks on the floor, out to the haze */
let far = null;
/** @type {Layer|null} the storm heads on the horizon */
let giants = null;

/** Cell offsets out to the dressed range, nearest first. */
let localOffsets = null;
let farOffsets = null;
let giantOffsets = null;

/** Which cells were last dressed, so nothing is rolled twice. */
const localKey = { x: NaN, z: NaN, k: NaN, more: NaN };
const farKey = { x: NaN, z: NaN, k: NaN, more: NaN };
const giantKey = { x: NaN, z: NaN, k: NaN, more: NaN };

/**
 * The formations close to her, for the veil: x, y, z in the field and a
 * radius, four floats each.
 */
const NEAR_MAX = 48;
const near = new Float32Array(NEAR_MAX * 4);
let nearCount = 0;

/**
 * Every cell any part of which can come within a range of an eye standing
 * anywhere in the middle one, as offsets, nearest first. Measured to the near
 * side of the cell and not its middle, or the ones on the diagonals turn up
 * late, when they are already near enough to be seen arriving.
 * @param {number} range units @param {number} cell units
 */
function ring(range, cell) {
  const out = [], reach = Math.ceil(range / cell);
  for (let dz = -reach; dz <= reach; dz++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = Math.max(0, Math.abs(dx) - 1), z = Math.max(0, Math.abs(dz) - 1);
      if (Math.hypot(x, z) * cell < range) out.push([dx, dz]);
    }
  }
  out.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
  const flat = new Int16Array(out.length * 2);
  for (let i = 0; i < out.length; i++) { flat[i * 2] = out[i][0]; flat[i * 2 + 1] = out[i][1]; }
  return flat;
}

/** The one square every puff is an instance of. */
function quad() {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0
  ]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

/**
 * @param {number} cap most puffs this layer can hold
 * @param {Object} look fades and strengths, from SKY
 * @param {string} [kind] STORM for heads that flicker with lightning and
 *   stand still on the planet, FAR for the great banks
 * @returns {Layer}
 */
function makeLayer(cap, look, kind) {
  const storm = kind === 'STORM';
  const array = new Float32Array(cap * STRIDE);
  const buffer = new THREE.InstancedInterleavedBuffer(array, STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geo = quad();
  geo.setAttribute('aPos', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geo.setAttribute('aBody', new THREE.InterleavedBufferAttribute(buffer, 3, 4));
  geo.setAttribute('aHeap', new THREE.InterleavedBufferAttribute(buffer, 4, 7));
  geo.instanceCount = 0;

  const P = SKY.puff;
  const material = new THREE.ShaderMaterial({
    name: storm ? 'SkyStorm' : kind === 'FAR' ? 'SkyFar' : 'SkyPuff',
    defines: kind ? { [kind]: 1 } : {},
    uniforms: {
      uNoise: shared.uNoise,
      uPuffs: shared.uPuffs,
      uBolt: shared.uBolt,
      uKeepA: shared.uKeepA,
      uKeepB: shared.uKeepB,
      uShift: storm ? shared.uStill : shared.uShift,
      uSunDir: shared.uSunDir,
      uHazeOut: shared.uHazeOut,
      uHorizonOut: shared.uHorizonOut,
      uTime: shared.uTime,
      uFade: { value: new THREE.Vector3(look.fadeFrom, look.fadeTo, 1 / look.hazeLength) },
      /** where this layer fades IN, taking over from the one nearer her */
      uOpen: { value: new THREE.Vector2(look.openFrom || -2, look.openTo || -1) },
      /** how far off its deck is when a cloud starts to go, and is gone */
      uDecks: { value: new THREE.Vector2(SKY.cloudLayerGap, SKY.cloudLayerGap * (1 + SPARE)) },
      uClear: { value: new THREE.Vector2(P.clearRange, P.clearAlpha) },
      uLook: { value: new THREE.Vector4(P.erode, look.relief || P.relief, P.rim, look.opacity) },
      uUnder: shared.uUnder,
      uLit: shared.uLit,
      uShade: shared.uShade,
      uFlash: { value: new THREE.Color(SKY.giant.flashColour) },
      uFlashGain: { value: 0 }
    },
    vertexShader: /* glsl */`
      attribute vec4 aPos;
      attribute vec3 aBody;
      attribute vec4 aHeap;
      uniform vec3 uShift;
      uniform vec2 uDecks;
      uniform vec3 uFade;
      uniform vec2 uOpen;
      varying vec2 vP;
      varying vec2 vUv;
      varying vec2 vTurn;
      varying vec3 vBody;
      varying vec3 vHeap;
      varying vec3 vRel;
      varying float vSize;
      varying float vSeed;
      varying float vWisp;
      varying float vKeep;
      ${commonGLSL()}
      void main() {
        // Stored in the weather's own frame. The wind carries the lot.
        vec3 centre = aPos.xyz + uShift;
        // Off the docks, whatever the wind brings.
        vKeep = keepClear(centre, aPos.w);
        #ifndef STORM
          // What stands on a deck comes and goes with how far off that deck
          // is, so none of it is still there to be missed when she has gone
          // up or down far enough for it to be taken away.
          float below = cameraPosition.y - uShift.y - aHeap.z;
          vKeep *= 1.0 - smoothstep(uDecks.x, uDecks.y, abs(below));
          #ifdef FAR
            // These lie on a floor. The same deck overhead shows none of
            // them until she has nearly come up to it.
            vKeep *= smoothstep(-${glsl(SKY.far.riseFrom)}, -${glsl(SKY.far.riseTo)}, below);
          #endif
        #endif

        // What cannot be seen is put behind the lens, here, before a single
        // spot of it is painted: too far for this
        // layer, too near for it, or not showing at all.
        float away = distance(centre, cameraPosition);
        if (vKeep < 0.004 || away - aPos.w > uFade.y || away + aPos.w < uOpen.x) {
          gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
          return;
        }

        // Faces the lens, and is turned in its own plane by its own amount,
        // so a thousand copies of one square do not all sit the same way up.
        float turn = aHeap.w * 6.2831853;
        vTurn = vec2(cos(turn), sin(turn));
        vec2 corner = vec2(
          position.x * vTurn.x - position.y * vTurn.y,
          position.x * vTurn.y + position.y * vTurn.x);

        // Known by how thin the heap is that it belongs to.
        vWisp = step(${glsl(1 / (WISP * 1.5))}, aHeap.y);
        #ifdef FAR
          vec2 squash = vec2(1.25, 0.62);
        #else
          vec2 squash = mix(vec2(1.0), vec2(1.5, 0.42), vWisp);
        #endif
        // Broad and low, as a bank miles off looks, or a wisp: squashed toward
        // the ground, which is not always the bottom of the glass.
        vec2 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy;
        float level = length(up);
        up = level > 0.001 ? up / level : vec2(0.0, 1.0);
        #ifndef STORM
          corner = vec2(up.y, -up.x) * dot(corner, vec2(up.y, -up.x)) * squash.x
            + up * dot(corner, up) * squash.y;
        #endif
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        mv.xy += corner * aPos.w;
        gl_Position = projectionMatrix * mv;

        // Where this corner of the puff is in its heap, as well as where its
        // middle is. That is what makes the light run on from puff to puff.
        vec3 out3 = vec3(corner, 0.0) * mat3(viewMatrix) * aPos.w;
        vHeap = aHeap.xyx;
        vBody = aBody + out3 * vHeap;
        vRel = centre + out3 - cameraPosition;

        vP = position.xy * 2.0;
        float tile = floor(fract(aHeap.w * 37.0) * ${glsl(PUFF_TILES * PUFF_TILES)});
        vUv = (vec2(mod(tile, ${glsl(PUFF_TILES)}), floor(tile / ${glsl(PUFF_TILES)})) + position.xy + 0.5)
          / ${glsl(PUFF_TILES)};
        vSize = aPos.w;
        #ifdef STORM
          vSeed = aHeap.z;
        #else
          vSeed = aHeap.w;
        #endif
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uNoise;
      uniform sampler2D uPuffs;
      uniform vec3 uSunDir;
      uniform vec3 uHazeOut;
      uniform float uTime;
      uniform vec3 uFade;
      uniform vec2 uOpen;
      uniform vec2 uClear;
      uniform vec4 uLook;
      uniform vec3 uLit;
      uniform vec3 uShade;
      uniform vec3 uUnder;
      uniform vec3 uFlash;
      uniform float uFlashGain;
      varying vec2 vP;
      varying vec2 vUv;
      varying vec2 vTurn;
      varying vec3 vBody;
      varying vec3 vHeap;
      varying vec3 vRel;
      varying float vSize;
      varying float vSeed;
      varying float vWisp;
      varying float vKeep;
      ${commonGLSL()}
      void main() {
        vec4 puff = texture2D(uPuffs, vUv);
        if (puff.r < 0.02) discard;

        // The edge is eaten away with a finer noise, in the puff's own frame
        // so the tear does not swim across it as she moves. It bites where
        // the puff is thin and leaves the heart of it alone.
        float torn = texture2D(uNoise, vP * 0.41 + vTurn * 3.0).b;
        float a = smoothstep(0.05, 0.62, puff.r - torn * uLook.x * (1.0 - puff.r));

        // Everything that thins it, before any of the light is worked out.
        float dist = length(vRel);
        float gone = smoothstep(uFade.x, uFade.y, dist);
        a *= vKeep * uLook.w * (1.0 - 0.45 * vWisp) * (1.0 - gone) * smoothstep(uOpen.x, uOpen.y, dist);
        // Thin near the ship, so nothing she must react to is hidden...
        a *= mix(uClear.y, 1.0, smoothstep(uClear.x * 0.55, uClear.x * 1.3, dist));
        // ...and gone before a single puff can fill the lens.
        a *= smoothstep(vSize * 0.22, vSize * 0.75, dist);
        if (a < 0.008) discard;
        vec3 dir = vRel / dist;

        // WHERE ON THE HEAP THIS IS. The heap is taken for a ball, squashed as
        // it is squashed, and this line of sight goes in through its near
        // side. How far off the line passes from the middle says which way
        // that spot of the outside faces. How deep in the heap the puff itself
        // is does not come into it, which is why no puff can be seen in it.
        vec3 sight = normalize(dir * vHeap);
        vec3 across = vBody - sight * dot(vBody, sight);
        float off = dot(across, across);
        // A puff hanging out past the edge of its heap is lit as the edge is,
        // and never as if it faced clean away.
        across *= min(1.0, 0.88 / sqrt(max(off, 0.01)));
        vec3 skin = across - sight * sqrt(max(1.0 - off, 0.22));
        vec3 normal = normalize(skin * vHeap);

        // The lobes roughen it.
        vec2 lean = (puff.gb - 0.5) * 2.0;
        vec3 rough = vec3(lean.x * vTurn.x - lean.y * vTurn.y,
                          lean.x * vTurn.y + lean.y * vTurn.x, 0.0) * mat3(viewMatrix);
        normal = normalize(normal + rough * uLook.y);

        // Up the heap, 0 at its foot and 1 at its crown. The foot stands in
        // the shadow of all the rest.
        float up = clamp(skin.y * 0.5 + 0.5, 0.0, 1.0);
        float lit = (dot(normal, uSunDir) * 0.5 + 0.5) * (0.5 + 0.5 * up);
        // A wisp is thin enough for the light to come right through it.
        lit = mix(lit, 0.55 + 0.4 * lit, vWisp);
        // Three colours, not two: a dark warm underside, a mid tone, and a
        // sunlit face. The middle one is what gives a cloud any weight.
        vec3 col = mix(uUnder, uShade, smoothstep(0.08, 0.42, lit));
        col = mix(col, uLit, smoothstep(0.42, 0.98, lit));

        // Standing between her and the sun, cloud is lit THROUGH: the thin
        // edge glows and even the body of it lifts. Without this a tower seen
        // against the light is a brown column, which reads as smoke.
        float through = pow(max(dot(dir, uSunDir), 0.0), 5.0);
        // The edge of the HEAP. By the edge of each puff, a bank against the
        // sun was a tray of soap bubbles.
        col = mix(col, uLit, clamp(through * uLook.z * (0.18 + 0.82 * smoothstep(0.25, 1.15, off)), 0.0, 1.0));

        #ifdef STORM
          // Lightning, deep in the tower. Slow and soft on purpose: a glow
          // that swells and fades in the lower half, never a flash.
          float phase = fract(uTime * 0.045 + vSeed);
          float pulse = smoothstep(0.0, 0.03, phase) * (1.0 - smoothstep(0.03, 0.16, phase));
          col += uFlash * pulse * uFlashGain * (1.0 - up) * puff.r;
        #endif

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>

        float haze = 1.0 - exp(-dist * uFade.z);
        #ifdef STORM
          // The foot of a storm is down in the murk and its head is not. By
          // the eye line and not by the storm's own height, so that it is
          // wholly gone where the floor would otherwise cut it off square.
          // And one that is fading out goes pale before it goes thin, or
          // every puff in it can be seen through every other.
          haze = mix(haze, 1.0, min(gone * 1.6, 1.0));
          haze = max(haze, 1.0 - smoothstep(0.0, ${glsl(SKY.giant.footFade)}, dir.y));
        #endif
        gl_FragColor.rgb = mix(gl_FragColor.rgb, farHaze(uHazeOut, dir, dist), haze);

        gl_FragColor.a = a;
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  return { array, buffer, mesh, cap, count: 0, dropped: 0 };
}

/** The heap being piled up: its middle, and one over how far it reaches. */
const pile = { x: 0, y: 0, z: 0, wide: 1, tall: 1 };

/**
 * Start a heap. Every puff put down until the next is lit as part of it.
 * @param {number} x @param {number} y @param {number} z its middle
 * @param {number} reach how far out it goes @param {number} half half its height
 */
function heap(x, y, z, reach, half) {
  pile.x = x; pile.y = y; pile.z = z;
  pile.wide = 1 / reach; pile.tall = 1 / half;
}

/**
 * Add one puff to a layer, on the heap last started.
 * @returns {boolean} false if the layer is full
 */
function put(layer, x, y, z, size, group) {
  if (layer.count >= layer.cap) { layer.dropped++; return false; }
  const a = layer.array;
  const i = layer.count * STRIDE;
  a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = size;
  a[i + 4] = (x - pile.x) * pile.wide;
  a[i + 5] = (y - pile.y) * pile.tall;
  a[i + 6] = (z - pile.z) * pile.wide;
  a[i + 7] = pile.wide; a[i + 8] = pile.tall;
  a[i + 9] = group; a[i + 10] = roll();
  layer.count++;
  return true;
}

/** A low heap of cloud lying on a deck. */
function bank(layer, x, y, z, scale, deckY) {
  const F = SKY.formation;
  const n = Math.round((F.bankPuffs[0] + roll() * (F.bankPuffs[1] - F.bankPuffs[0])) * scale);
  // Long one way and narrow the other, lying whichever way it likes.
  const long = F.bankRadius[0] + roll() * (F.bankRadius[1] - F.bankRadius[0]);
  const wide = long * (0.45 + roll() * 0.45);
  const turn = roll() * Math.PI, c = Math.cos(turn), s = Math.sin(turn);
  const ry = F.bankHeight[0] + roll() * (F.bankHeight[1] - F.bankHeight[0]);
  heap(x, y, z, (long + wide) * 0.5 + 30, ry + 34);
  for (let i = 0; i < n; i++) {
    // Crowded in the middle and heaped up there, and at the rim smaller and
    // lying low. A pile of one size all through has the outline of whatever
    // one of them is, and one spread evenly leaves loose ones round the edge,
    // like dropped cotton wool.
    const a = roll() * Math.PI * 2, d = Math.pow(roll(), 0.72);
    const ox = Math.cos(a) * d * long, oz = Math.sin(a) * d * wide;
    const size = (F.puffSize[0] + roll() * roll() * (F.puffSize[1] - F.puffSize[0])) * (1.25 - 0.45 * d);
    // Sunk by a share of its own size, so a big puff lies in the deck and
    // does not stand up out of it and hide the horizon.
    put(layer, x + ox * c - oz * s, y + (roll() * 1.3 - 0.2) * ry * (1 - d * d) - size * F.bankSunk,
      z + ox * s + oz * c, size, deckY);
  }
  return long;
}

/** A column of cloud standing up off a deck toward the next one. */
function tower(layer, x, y, z, scale) {
  const F = SKY.formation;
  const foot = bank(layer, x, y, z, scale * 0.6, y);
  const n = Math.round((F.towerPuffs[0] + roll() * (F.towerPuffs[1] - F.towerPuffs[0])) * scale);
  const h = F.towerHeight[0] + roll() * (F.towerHeight[1] - F.towerHeight[0]);
  const r0 = F.towerRadius[0] + roll() * (F.towerRadius[1] - F.towerRadius[0]);
  // Leans a little, downwind, because nothing in a wind grows straight.
  const lean = (roll() - 0.3) * 0.35;
  heap(x + lean * h * 0.4 * SKY.windHeading.x, y + h * 0.42, z + lean * h * 0.4 * SKY.windHeading.z,
    r0 * 0.8 + 25, h * 0.6 + 20);
  // Two or three heads at different heights, never one neat dome.
  const heads = 2 + Math.floor(roll() * 2), first = roll() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const which = i % heads, about = first + which * 2.4;
    const top = 1 - which * 0.27, stand = which * 0.55 * r0;
    const t = Math.pow(roll(), 0.8) * top;
    const a = roll() * Math.PI * 2;
    const rad = r0 * (1 - 0.66 * t / top) * Math.sqrt(roll()) * (which ? 0.6 : 0.85);
    const size = (F.puffSize[0] + roll() * (F.puffSize[1] - F.puffSize[0])) * (1.15 - 0.4 * t / top);
    put(layer,
      x + Math.cos(about) * stand + Math.cos(a) * rad + lean * t * h * SKY.windHeading.x,
      y + t * h,
      z + Math.sin(about) * stand + Math.sin(a) * rad + lean * t * h * SKY.windHeading.z,
      size, y);
  }
  return Math.max(foot, h * 0.5);
}

/** Half the height of a wisp. Nothing else is within twice of it. */
const WISP = 16;

/**
 * A wisp adrift between two decks, close enough to pass: one thin pale veil of
 * vapour drawn out along the wind.
 *
 * It must never be taken for something to steer round or mine. A string of
 * separate small clumps, dark on the side away from the sun, was exactly the
 * size and colour of a string of ore. So the puffs are set at even paces and
 * lie well over one another, the shader rolls them out flat, and they are
 * neither shaded so dark nor laid on so thick as cloud with some weight to it.
 */
function stray(layer, x, y, z, deckY) {
  const F = SKY.formation;
  const n = 6 + Math.floor(roll() * 4);
  const long = F.strayLength[0] + roll() * (F.strayLength[1] - F.strayLength[0]);
  const tilt = (roll() - 0.5) * 0.24;
  heap(x, y, z, long * 1.1, WISP);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5 + (roll() - 0.5) * 0.4) / n * 2 - 1, w = (roll() - 0.5) * 12;
    // Broadest in the middle, and as long as it takes to reach the next two.
    const size = Math.max(F.straySize[0] + roll() * (F.straySize[1] - F.straySize[0]), long * 4 / n)
      * (1.05 - 0.3 * t * t);
    put(layer, x + t * long * SKY.windHeading.x - w * SKY.windHeading.z,
      y + (roll() - 0.5) * 6 + t * long * tilt,
      z + t * long * SKY.windHeading.z + w * SKY.windHeading.x, size, deckY);
  }
  return 30;
}

/**
 * Roll what stands in one cell on one deck.
 * @param {number} cx @param {number} cz cell
 * @param {number} k deck
 * @param {boolean} close whether to note it for the veil
 * @param {number} scale puff count multiplier for the tier
 */
function fillCell(cx, cz, k, close, scale) {
  const C = SKY.cell;
  const F = SKY.formation;
  reseed(hash3(cx, cz, k, SKY.seed));
  const x = (cx + 0.15 + roll() * 0.7) * C;
  const z = (cz + 0.15 + roll() * 0.7) * C;
  const pick = roll();

  // Planted where the deck itself is thick, so a tower stands on cloud and a
  // hole in the deck is a hole all the way up.
  const over = deckDensity(x, z, k) - deckThreshold(k);
  let y, radius;
  if (over > F.towerAbove && pick < F.towerChance) {
    y = deckHeight(k);
    radius = tower(local, x, y, z, scale);
  } else if (over > F.bankAbove) {
    y = deckHeight(k);
    radius = bank(local, x, y, z, scale, y);
  } else if (pick < F.strayChance) {
    y = deckHeight(k) + SKY.cloudLayerGap * (0.2 + roll() * 0.6);
    radius = stray(local, x, y, z, deckHeight(k));
  } else {
    return;
  }

  if (close && nearCount < NEAR_MAX) {
    const i = nearCount * 4;
    near[i] = x; near[i + 1] = y; near[i + 2] = z; near[i + 3] = radius;
    nearCount++;
  }
}

/**
 * One great bank: a few very large soft heaps lying along the floor.
 *
 * Beyond the near cloud there is only the deck, which is flat, and a flat
 * thing seen edge on is a line. These are what give the distance a surface:
 * range after range of cloud top, each lower and paler than the last, out to
 * where the haze has them.
 */
function fillFar(cx, cz, k) {
  const R = SKY.far;
  reseed(hash3(cx, cz, k, SKY.seed ^ 0x3C6EF372));
  const x = (cx + roll()) * R.cell, z = (cz + roll()) * R.cell;
  if (deckDensity(x, z, k) < deckThreshold(k) + R.above) return;
  const y = deckHeight(k);
  const tall = roll();
  const h = R.height[0] + tall * tall * tall * (R.height[1] - R.height[0]);
  const long = R.length[0] + roll() * (R.length[1] - R.length[0]);
  const along = roll() * Math.PI, c = Math.cos(along), s = Math.sin(along);
  const n = Math.round((R.puffs[0] + roll() * (R.puffs[1] - R.puffs[0])) * far.scale);
  // One heap as long as the bank, so the whole length of it is lit as one.
  heap(x, y, z, long * 0.8, h * 0.55 + 90);
  for (let i = 0; i < n; i++) {
    const t = roll() * 2 - 1, w = (roll() * 2 - 1) * 0.35;
    const size = R.puffSize[0] + roll() * (R.puffSize[1] - R.puffSize[0]);
    // Highest in the middle of its length, and sunk so that only the tops
    // are out of the deck.
    const up = h * (1 - t * t) * (0.35 + 0.65 * roll());
    put(far, x + (c * t - s * w) * long, y + up - size * 0.3, z + (s * t + c * w) * long, size, y);
  }
}

/** Whether a storm head could stand at a planet position: well off every station. */
function openGround(x, z) {
  for (let i = 0; i < STATIONS.length; i++) {
    const p = PLACES[STATIONS[i]];
    if (Math.hypot(x - p.x, z - p.z) < SKY.giant.standOff) return false;
  }
  return true;
}

/**
 * One storm head: a tower two kilometres tall with a spreading top.
 *
 * These do NOT go with the wind. A great storm on a gas giant sits where it
 * is for centuries, and one that keeps its place on the chart is something to
 * steer by: the same head is always behind the same station.
 */
function fillGiant(gx, gz) {
  const G = SKY.giant;
  reseed(hash3(gx, gz, 7777, SKY.seed));
  if (roll() > G.chance) return;
  const x = (gx + 0.2 + roll() * 0.6) * G.cell;
  const z = (gz + 0.2 + roll() * 0.6) * G.cell;
  if (!openGround(x, z)) return;
  // One in a few is a COLOSSUS, half as wide again and twice the height. The
  // eye needs something in the sky to measure everything else against, and
  // six of a size are only six clouds.
  const great = roll() < G.greatChance;
  const by = great ? G.great : 1;
  const h = (G.height[0] + roll() * (G.height[1] - G.height[0])) * by;
  const r0 = (G.radius[0] + roll() * (G.radius[1] - G.radius[0])) * (great ? 1.45 : 1);
  const group = roll();
  // Most have an anvil; some have not got that far yet and are only heaped.
  const anvil = great || roll() < 0.6;
  const slant = roll() * Math.PI * 2;
  const n = Math.round((G.puffs[0] + roll() * (G.puffs[1] - G.puffs[0])) * giants.scale * (great ? 1.5 : 1));
  const flat = anvil ? Math.round(n * 0.36) : 0;
  const swell = great ? 1.35 : 1;

  // The trunk is a crowd of turrets, tall in the middle and low round the
  // foot, each with a lit side and a shaded side of its own. Lit as one
  // smooth column it was a flat pale shape with nothing in it to give a size.
  const turrets = G.turrets + (great ? 3 : 0);
  for (let j = 0; j < turrets; j++) {
    const a = slant + j * 2.4 + roll() * 0.7, d = j === 0 ? 0 : 0.35 + 0.75 * Math.sqrt(j / turrets);
    const tall = h * (anvil ? 0.96 : 1) * (j === 0 ? 1 : (1.02 - 0.62 * d) * (0.7 + roll() * 0.35));
    const r = r0 * (j === 0 ? 0.8 : 0.55 + roll() * 0.3);
    const each = Math.ceil((n - flat) * (j === 0 ? 0.36 : 0.64 / (turrets - 1)));
    const tx = x + Math.cos(a) * d * r0, tz = z + Math.sin(a) * d * r0;
    heap(tx, G.base + tall * 0.56, tz, r * 1.25, tall * 0.56);
    for (let i = 0; i < each; i++) {
      const t = Math.pow(roll(), j === 0 && anvil ? 0.85 : 1.05), b = roll() * Math.PI * 2;
      // Drawn in as it goes up, and under an anvil flaring out again to
      // meet it, or the top floats over the neck like the cap of a mushroom.
      const flare = j === 0 && anvil && t > 0.62 ? (t - 0.62) * 2.6 : 0;
      const rad = r * (1.15 - 0.7 * t + flare) * Math.sqrt(roll());
      const size = (G.puffSize[0] + roll() * (G.puffSize[1] - G.puffSize[0])) * (1.1 - 0.4 * t) * swell;
      put(giants, tx + Math.cos(b) * rad, G.base + t * tall, tz + Math.sin(b) * rad, size, group);
    }
  }

  // The anvil: where it hits the lid of the weather and can only go sideways.
  // A plate, thin, blown out much further downwind than up. It is a heap of
  // its own, so it has a bright top and a dark underside over the neck.
  const out = r0 * G.anvil, ax = x + SKY.windHeading.x * out * 0.35, az = z + SKY.windHeading.z * out * 0.35;
  heap(ax, G.base + h * 0.9, az, out * 1.1, h * 0.2);
  for (let i = 0; i < flat; i++) {
    const a = roll() * Math.PI * 2, d = Math.sqrt(roll());
    const size = (G.puffSize[0] + roll() * (G.puffSize[1] - G.puffSize[0])) * (1.15 - 0.55 * d) * swell;
    put(giants, ax + Math.cos(a) * d * out, G.base + h * (0.93 + (roll() - 0.5) * 0.15 * (1 - 0.6 * d) + d * 0.04),
      az + Math.sin(a) * d * out, size, group);
  }
}

/**
 * Turn a layer end for end.
 *
 * It is FILLED nearest first, so that if the budget runs out it is the far
 * cloud that goes missing and not the cloud beside her. It is DRAWN farthest
 * first, because soft cloud laid over soft cloud only looks right painted
 * back to front. So it is filled one way and then reversed in place.
 */
function reverse(layer) {
  const a = layer.array;
  for (let i = 0, j = layer.count - 1; i < j; i++, j--) {
    const p = i * STRIDE, q = j * STRIDE;
    for (let s = 0; s < STRIDE; s++) {
      const t = a[p + s]; a[p + s] = a[q + s]; a[q + s] = t;
    }
  }
}

/** Room to sort the storm heads in, made once. */
let order = null, depth = null, spare = null;

/**
 * Put a layer in order, farthest first, puff by puff.
 *
 * Only the storm heads get this. Their turrets are lit one by one, so one
 * behind must not be painted over one in front, and they are dressed so
 * seldom, once every five kilometres, that the sort is free.
 */
function sortFarFirst(layer, x, z) {
  const a = layer.array, n = layer.count;
  if (!order) {
    order = new Uint16Array(layer.cap); depth = new Float32Array(layer.cap);
    spare = new Float32Array(layer.cap * STRIDE);
  }
  for (let i = 0; i < n; i++) {
    const dx = a[i * STRIDE] - x, dz = a[i * STRIDE + 2] - z;
    order[i] = i; depth[i] = dx * dx + dz * dz;
  }
  order.subarray(0, n).sort((p, q) => depth[q] - depth[p]);
  spare.set(a.subarray(0, n * STRIDE));
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < STRIDE; s++) a[i * STRIDE + s] = spare[order[i] * STRIDE + s];
  }
}

function commit(layer) {
  // Only what is in use goes to the card. The spare room is for deck crossings.
  layer.buffer.clearUpdateRanges();
  layer.buffer.addUpdateRange(0, layer.count * STRIDE);
  layer.buffer.needsUpdate = true;
  layer.mesh.geometry.instanceCount = layer.count;
}

/**
 * Build the layers.
 * @param {string} tier 'full' or 'lite'
 * @returns {THREE.Mesh[]} the storm heads, the great banks, then the near cloud
 */
export function buildFormations(tier) {
  const T = SKY.tiers[tier] || SKY.tiers.full;
  local = makeLayer(T.puffs, {
    fadeFrom: T.range * 0.6, fadeTo: T.range,
    hazeLength: SKY.puff.hazeLength, opacity: SKY.puff.opacity
  });
  local.scale = T.puffScale;
  local.mesh.renderOrder = -4;
  // As far out as the edge of a formation could still be seen.
  localOffsets = ring(T.range + SKY.formation.bankRadius[1], SKY.cell);

  const R = SKY.far;
  far = makeLayer(T.farPuffs, {
    openFrom: T.range * 0.55, openTo: T.range, fadeFrom: T.farRange * 0.6, fadeTo: T.farRange,
    hazeLength: R.hazeLength, opacity: R.opacity
  }, 'FAR');
  far.scale = T.farScale;
  far.mesh.renderOrder = -5;
  farOffsets = ring(T.farRange, R.cell);

  const G = SKY.giant;
  giants = makeLayer(T.giantPuffs, {
    fadeFrom: G.fadeFrom, fadeTo: G.fadeTo, hazeLength: G.hazeLength, opacity: G.opacity, relief: G.relief
  }, 'STORM');
  giants.scale = T.giantScale;
  giants.mesh.renderOrder = -8;
  giantOffsets = ring(G.fadeTo, G.cell);

  return [giants.mesh, far.mesh, local.mesh];
}

/** Whether a layer has to be dressed again, noting what it is dressed for. */
function moved(key, x, z, k, more) {
  if (x === key.x && z === key.z && k === key.k && more === key.more) return false;
  key.x = x; key.z = z; key.k = k; key.more = more;
  return true;
}

/**
 * Dress the sky around the eye. Does nothing at all unless she has crossed
 * into a new cell or through a deck, which at full ahead is once every several
 * seconds.
 *
 * @param {THREE.Vector3} eye world position
 * @param {boolean} reduceMotion no lightning for a player who asked for less
 * @param {number} menace 0 to 1, how much livelier than usual the storms are
 */
export function updateFormations(eye, reduceMotion, menace) {
  if (!local) return;
  giants.mesh.material.uniforms.uFlashGain.value = reduceMotion ? 0
    : SKY.giant.flashGain * (1 + menace * SKY.menace.stormGain);

  // Where she is in the weather's own frame.
  const fx = eye.x - shift.x, fz = eye.z - shift.z, y = eye.y - shift.y;
  const k = deckBelow(y);
  // How far up the corridor she is, 0 on the floor to 1 at the roof. Just
  // after she has come through a deck, the far side of it is still dressed.
  const up = (y - deckHeight(k)) / SKY.cloudLayerGap;
  const more = up < SPARE ? -1 : up > 1 - SPARE ? 1 : 0;
  const extra = more < 0 ? k - 1 : k + 2;

  const cx = Math.floor(fx / SKY.cell), cz = Math.floor(fz / SKY.cell);
  if (moved(localKey, cx, cz, k, more)) {
    local.count = 0; local.dropped = 0; nearCount = 0;
    for (let i = 0; i < localOffsets.length; i += 2) {
      const dx = localOffsets[i], dz = localOffsets[i + 1];
      const close = Math.abs(dx) <= 1 && Math.abs(dz) <= 1;
      // The deck under her and the one over her. The rest of the stack is
      // behind one or other of those and would only be painted over.
      fillCell(cx + dx, cz + dz, k, close, local.scale);
      fillCell(cx + dx, cz + dz, k + 1, close, local.scale);
      if (more) fillCell(cx + dx, cz + dz, extra, false, local.scale);
    }
    reverse(local);
    commit(local);
  }

  const rx = Math.floor(fx / SKY.far.cell), rz = Math.floor(fz / SKY.far.cell);
  // The roof's banks are wanted a little before she comes up through it.
  const next = up < SPARE ? -1 : deckHeight(k + 1) - y < SKY.far.riseFrom ? 1 : 0;
  if (moved(farKey, rx, rz, k, next)) {
    far.count = 0; far.dropped = 0;
    for (let i = 0; i < farOffsets.length; i += 2) {
      fillFar(rx + farOffsets[i], rz + farOffsets[i + 1], k);
      if (next) fillFar(rx + farOffsets[i], rz + farOffsets[i + 1], k + next);
    }
    reverse(far);
    commit(far);
  }

  // The storm heads stand on the planet, not on the wind.
  const gx = Math.floor((eye.x + origin.x) / SKY.giant.cell);
  const gz = Math.floor((eye.z + origin.z) / SKY.giant.cell);
  if (moved(giantKey, gx, gz, 0, 0)) {
    giants.count = 0; giants.dropped = 0;
    for (let i = 0; i < giantOffsets.length; i += 2) {
      fillGiant(gx + giantOffsets[i], gz + giantOffsets[i + 1]);
    }
    sortFarFirst(giants, eye.x + origin.x, eye.z + origin.z);
    commit(giants);
  }
}

/**
 * How deep inside a formation the eye is.
 * @param {THREE.Vector3} eye
 * @returns {number} 0 in clear air, toward 1 in the heart of a cloud
 */
export function formationVeil(eye) {
  const fx = eye.x - shift.x, fz = eye.z - shift.z, y = eye.y - shift.y;
  let deepest = 0;
  for (let i = 0; i < nearCount; i++) {
    const j = i * 4;
    const dx = near[j] - fx, dy = (near[j + 1] - y) * 1.6, dz = near[j + 2] - fz;
    const depth = 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(1, near[j + 3]);
    if (depth > deepest) deepest = depth;
  }
  return deepest;
}

/** The layers, for the checks. */
export function formationDebug() {
  return { local, far, giants, stride: STRIDE, localKey, giantKey, nearCount };
}
