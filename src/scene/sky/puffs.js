/**
 * The puffs every cloud is built from, painted once at boot.
 *
 * WHY THERE IS A PICTURE AT ALL. A cloud here is a heap of soft squares, and
 * each square used to be a round disc with a frayed rim, shaded as a ball. A
 * heap of balls looks like a heap of balls, however many there are: every one
 * had its own bright side and its own dark crescent, and a stray three puffs
 * wide looked like cotton wool. So a puff is not a ball any more. It is a
 * small cauliflower: a clump of lobes of all sizes, some tall, some flat, some
 * nearly torn in half, and there are sixteen different ones.
 *
 * What is kept for each spot is how thick the clump is there, which the edge
 * is cut from, and which way its surface leans, which is only ever used as
 * RELIEF. Which side of a cloud is lit is worked out for the whole heap at
 * once, in sky/formations.js. The lobes just roughen it.
 */

import * as THREE from 'three';
import { mulberry32, sampleNoise } from './noise.js';

/** Sixteen puffs, four by four. */
export const PUFF_TILES = 4;
/** Texels along one side of one of them. */
const TILE = 128;

/** The least of its square a puff may cover, or a heap of them has holes in. */
const LEAST = 0.27;

/**
 * How thick one clump is over a grid, as a field of heights.
 * @returns {number} how much of the grid it covers, 0 to 1
 */
function clump(rng, field) {
  // A few big lobes make the body and a crowd of small ones the outline.
  const lobes = [];
  const wide = 0.85 + rng() * 0.33, tilt = rng() * Math.PI;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const add = (u, v, r) => {
    const x = u * wide, y = v / wide;
    lobes.push(x * c - y * s, x * s + y * c, r);
  };
  const body = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < body; i++) {
    const a = rng() * Math.PI * 2, d = 0.12 + rng() * 0.26;
    add(Math.cos(a) * d, Math.sin(a) * d, 0.36 + rng() * 0.18);
  }
  const fringe = 14 + Math.floor(rng() * 8);
  for (let i = 0; i < fringe; i++) {
    const a = rng() * Math.PI * 2, d = 0.4 + rng() * 0.34;
    add(Math.cos(a) * d, Math.sin(a) * d, 0.12 + rng() * 0.17);
  }
  const ou = rng() * 7, ov = rng() * 7;
  let covered = 0;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const px = (x + 0.5) / TILE * 2 - 1, py = (y + 0.5) / TILE * 2 - 1;
      // Pushed about by noise first, or every lobe is a perfect circle.
      const qx = px + (sampleNoise(px * 0.16 + ou, py * 0.16 + ov, 1) - 0.5) * 0.34;
      const qy = py + (sampleNoise(px * 0.16 + ov, py * 0.16 + ou, 1) - 0.5) * 0.34;
      // Lobes run together at the seams instead of meeting in a crease.
      let sum = 0;
      for (let i = 0; i < lobes.length; i += 3) {
        const dx = qx - lobes[i], dy = qy - lobes[i + 1], r = lobes[i + 2];
        const h = r * r - dx * dx - dy * dy;
        if (h > 0) { const t = Math.sqrt(h); sum += t * t * t * t; }
      }
      let h = Math.sqrt(Math.sqrt(sum));
      h += (sampleNoise(px * 0.32 + ov, py * 0.32 - ou, 2) - 0.5) * 0.12 * Math.min(1, h * 6);
      // Nothing may reach the edge of the square, or the square shows.
      const rim = Math.max(0, Math.min(1, (0.99 - Math.hypot(px, py)) / 0.22));
      const thick = Math.max(0, h) * rim * rim * (3 - 2 * rim);
      field[y * TILE + x] = thick;
      if (thick > 0.26) covered++;
    }
  }
  return covered / (TILE * TILE);
}

/**
 * Paint the sheet of puffs.
 *
 * Red is thickness. Green and blue are the lean of the surface, across and
 * up, with a half meaning level. Needs the noise table, so after `bakeNoise`.
 *
 * @param {number} seed
 * @returns {THREE.DataTexture}
 */
export function puffTexture(seed) {
  const N = TILE * PUFF_TILES, data = new Uint8Array(N * N * 4);
  const rng = mulberry32(seed ^ 0x2545F491);
  const field = new Float32Array(TILE * TILE);
  const at = (x, y) => field[Math.max(0, Math.min(TILE - 1, y)) * TILE + Math.max(0, Math.min(TILE - 1, x))];
  const byte = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let t = 0; t < PUFF_TILES * PUFF_TILES; t++) {
    // Rolled again if it comes out a wisp. It hardly ever does twice.
    for (let go = 0; go < 8 && clump(rng, field) < LEAST; go++);
    const ox = (t % PUFF_TILES) * TILE, oy = Math.floor(t / PUFF_TILES) * TILE;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const i = ((oy + y) * N + ox + x) * 4;
        // Over a few texels each way, for the lobes and not the grain.
        const gx = (at(x + 4, y) - at(x - 4, y)) * TILE / 16;
        const gy = (at(x, y + 4) - at(x, y - 4)) * TILE / 16;
        const k = 1 / Math.sqrt(1 + gx * gx + gy * gy);
        // Thin at the rim for longer than a lobe is, or every cloud has the
        // hard outline of something cut out of card.
        data[i] = byte(Math.pow(field[y * TILE + x] * 1.6, 1.6));
        data[i + 1] = byte(0.5 - gx * k * 0.5);
        data[i + 2] = byte(0.5 - gy * k * 0.5);
        data[i + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
