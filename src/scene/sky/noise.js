/**
 * Noise, and the dice the sky is rolled with.
 *
 * THE SKY IS SEEDED. Every cloud in it comes out of a hash of where it is, so
 * the same piece of atmosphere holds the same weather every time she flies
 * through it, on every machine, and a pilot who turns back finds the tower
 * she passed where she left it. Nothing in here touches Math.random.
 *
 * ONE TABLE, READ TWICE. The noise is baked once into a small tileable
 * texture. The shaders sample it to draw the cloud decks, and `sampleNoise`
 * reads the very same bytes with the very same blend, so when the game asks
 * "is there cloud at this spot" the answer is the one on the screen. Two
 * separate noise functions, one in GLSL and one in JavaScript, agree only
 * until somebody tunes one of them.
 */

import * as THREE from 'three';

/** Texels along one side of the baked table. A power of two. */
export const NOISE_SIZE = 256;

/**
 * A small fast generator with a seed.
 * @param {number} seed
 * @returns {function():number} values in 0 to 1
 */
export function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * Mix three integers and a seed into one. The same four always give the same
 * answer, which is the whole of what makes a cell of sky a place.
 * @param {number} a @param {number} b @param {number} c @param {number} seed
 * @returns {number} an unsigned 32 bit integer
 */
export function hash3(a, b, c, seed) {
  let h = seed | 0;
  h = Math.imul(h ^ (a | 0), 0x85EBCA6B); h ^= h >>> 15;
  h = Math.imul(h ^ (b | 0), 0xC2B2AE35); h ^= h >>> 13;
  h = Math.imul(h ^ (c | 0), 0x27D4EB2F); h ^= h >>> 16;
  h = Math.imul(h, 0x165667B1); h ^= h >>> 15;
  return h >>> 0;
}

/*
 * A generator with its state in the module, for the places that roll a great
 * many dice per frame and must not make a closure to do it. `reseed` then
 * `roll`; nothing is allocated by either.
 */
let rollState = 1;

/** @param {number} seed */
export function reseed(seed) { rollState = seed | 0; }

/** @returns {number} 0 to 1 */
export function roll() {
  rollState = rollState + 0x6D2B79F5 | 0;
  let t = Math.imul(rollState ^ rollState >>> 15, 1 | rollState);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
}

/** The baked table, RGBA bytes, row by row. Null until `bakeNoise` has run. */
let table = null;

/**
 * Value noise that meets itself at the edges.
 *
 * A lattice of random values, `period` cells across, smoothed between. The
 * lattice wraps at the period, and every period used divides the table, so
 * the texture can be repeated for ever with no seam to find.
 */
function tileValue(lattice, period, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % period) + period) % period, xb = (xa + 1) % period;
  const ya = ((y0 % period) + period) % period, yb = (ya + 1) % period;
  const a = lattice[ya * period + xa], b = lattice[ya * period + xb];
  const c = lattice[yb * period + xa], d = lattice[yb * period + xb];
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * Bake one channel: several octaves of tiling value noise, stretched to use
 * the whole 0 to 255 range so a threshold in the shader means what it says.
 */
function bakeChannel(out, channel, basePeriod, octaves, rng) {
  const N = NOISE_SIZE;
  const field = new Float32Array(N * N);
  let amp = 1, period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const lattice = new Float32Array(period * period);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rng();
    const k = period / N;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        field[y * N + x] += amp * tileValue(lattice, period, x * k, y * k);
      }
    }
    amp *= 0.5;
    period *= 2;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < field.length; i++) {
    if (field[i] < lo) lo = field[i];
    if (field[i] > hi) hi = field[i];
  }
  const span = Math.max(1e-6, hi - lo);
  for (let i = 0; i < field.length; i++) {
    out[i * 4 + channel] = Math.round((field[i] - lo) / span * 255);
  }
}

/**
 * Bake the table. Four channels of noise at four scales:
 * red is the broad shape of a cloud deck, green its lumps, blue the fine
 * tatter at the edge of a puff, and alpha the very large pattern that decides
 * where the sky is clear and where it is banked up.
 *
 * @param {number} seed
 * @returns {Uint8Array} the table, which is also kept for `sampleNoise`
 */
export function bakeNoise(seed) {
  const rng = mulberry32(seed);
  table = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
  bakeChannel(table, 0, 4, 5, rng);
  bakeChannel(table, 1, 8, 4, rng);
  bakeChannel(table, 2, 16, 3, rng);
  bakeChannel(table, 3, 2, 4, rng);
  return table;
}

/**
 * The table as a texture the shaders can repeat.
 * @param {Uint8Array} data from `bakeNoise`
 * @param {number} [sharp] how well it is read at a slant, 1 for not at all.
 *   A deck running to the horizon is nearly all slant.
 * @returns {THREE.DataTexture}
 */
export function noiseTexture(data, sharp) {
  const tex = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = sharp || 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Read the table the way the graphics card does: wrapped, and blended between
 * the four nearest texels.
 *
 * @param {number} u @param {number} v texture coordinates, any range
 * @param {number} channel 0 to 3
 * @returns {number} 0 to 1
 */
export function sampleNoise(u, v, channel) {
  if (!table) return 0.5;
  const N = NOISE_SIZE;
  // Texel centres sit on the half, which is where the hardware puts them.
  const x = (u - Math.floor(u)) * N - 0.5;
  const y = (v - Math.floor(v)) * N - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const xa = (x0 + N) % N, xb = (xa + 1) % N;
  const ya = (y0 + N) % N, yb = (ya + 1) % N;
  const a = table[(ya * N + xa) * 4 + channel], b = table[(ya * N + xb) * 4 + channel];
  const c = table[(yb * N + xa) * 4 + channel], d = table[(yb * N + xb) * 4 + channel];
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) / 255;
}
