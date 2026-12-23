/**
 * What the ships are made of, and the sky they reflect.
 *
 * METAL HAD NOTHING TO REFLECT. Every brass and steel in the game was painted
 * as metal and lit by four lamps, and a metal is seen almost entirely by what
 * is mirrored in it: with nothing there to mirror it comes out as dull paint,
 * and black wherever the lamps do not reach. So there is a sky for it now.
 *
 * It is a small picture of the one outside, worked out from a few colours and
 * not photographed: pale above, brightest along the cloud tops at the
 * horizon, the hot dark deep below, and the sun where SKY.sunPos has it.
 *
 * It is handed to the materials that ask for it and is NOT set on the scene.
 * On the scene it would light everything, and the cabin's instruments, the
 * dock and the ore are all tuned for the light they already had.
 *
 * Nothing here needs a canvas or a graphics card until `lightSurfaces` is
 * called, because entities.js builds its materials at load, and the test
 * harness loads entities.js.
 */

import * as THREE from 'three';
import { SKY, SURFACE } from '../data.js';

/** Every material that wants the sky, including ones made before there was one. */
const dressed = [];
let skyTexture = null;

/* ---------- a repeating noise, for the grain ---------- */

const N = 256;

/** Noise that joins up with itself at the edges, 0 to 1. `fx`, `fy` are lumps across. */
function tileNoise(seed, fx, fy) {
  const lattice = new Float32Array(fx * fy);
  let s = seed >>> 0;
  for (let i = 0; i < lattice.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    lattice[i] = s / 4294967296;
  }
  const out = new Float32Array(N * N);
  const ease = t => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    const gy = y / N * fy, y0 = gy | 0, ty = ease(gy - y0), y1 = (y0 + 1) % fy;
    for (let x = 0; x < N; x++) {
      const gx = x / N * fx, x0 = gx | 0, tx = ease(gx - x0), x1 = (x0 + 1) % fx;
      const a = lattice[y0 * fx + x0], b = lattice[y0 * fx + x1];
      const c = lattice[y1 * fx + x0], d = lattice[y1 * fx + x1];
      out[y * N + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

function repeating(data, mips) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mips;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Height into a normal map. `depth` is how steep it reads. */
function normalsFrom(height, depth) {
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const at = (dx, dy) => height[((y + dy + N) % N) * N + (x + dx + N) % N];
      const nx = (at(-1, 0) - at(1, 0)) * depth, ny = (at(0, -1) - at(0, 1)) * depth;
      const l = 1 / Math.hypot(nx, ny, 1), i = (y * N + x) * 4;
      px[i] = (nx * l * 0.5 + 0.5) * 255;
      px[i + 1] = (ny * l * 0.5 + 0.5) * 255;
      px[i + 2] = (l * 0.5 + 0.5) * 255;
      px[i + 3] = 255;
    }
  }
  return repeating(px, true);
}

/** One grey picture, used for roughness (which reads green) and for grime. */
function greyFrom(value) {
  const px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = Math.max(0, Math.min(1, value(i))) * 255;
    px[i * 4 + 3] = 255;
  }
  return repeating(px, true);
}

const grains = {};

/**
 * The grain of a surface: its bumps, where it is worn smooth, and its dirt.
 * Made the first time it is asked for, and shared by everything that wears it.
 * @param {'metal'|'cloth'|'wood'|'brushed'} kind
 */
function grain(kind) {
  if (grains[kind]) return grains[kind];
  const broad = tileNoise(11, 5, 5), mid = tileNoise(23, 17, 17), fine = tileNoise(37, 61, 61);
  const height = new Float32Array(N * N);
  if (kind === 'cloth') {
    // A plain weave, over and under, on cloth that has been out in weather.
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x, over = ((x >> 2) + (y >> 2)) & 1;
        const thread = over ? Math.sin((x % 4 + 0.5) / 4 * Math.PI) : Math.sin((y % 4 + 0.5) / 4 * Math.PI);
        height[i] = thread * 0.22 + mid[i] * 0.9 + broad[i] * 2.2;
      }
    }
    grains[kind] = {
      normalMap: normalsFrom(height, 1.1),
      roughnessMap: greyFrom(i => 0.86 + mid[i] * 0.14),
      map: greyFrom(i => 0.80 + broad[i] * 0.13 + mid[i] * 0.09)
    };
  } else if (kind === 'wood') {
    // Long streaks and nothing else, running along u. Wood used to borrow the
    // hammered plate below and looked like leather.
    const streak = tileNoise(61, 3, 96), band = tileNoise(67, 2, 31), pore = tileNoise(73, 9, 128);
    const dark = i => Math.max(0, Math.min(1, (streak[i] * 0.55 + band[i] * 0.45 - 0.22) / 0.56));
    for (let i = 0; i < height.length; i++) height[i] = streak[i] * 0.7 + band[i] * 0.4 + pore[i] * 0.5;
    grains[kind] = {
      normalMap: normalsFrom(height, 0.8),
      roughnessMap: greyFrom(i => 0.98 - dark(i) * 0.22),
      map: greyFrom(i => 0.60 + dark(i) * 0.40 - (pore[i] < 0.24 ? 0.10 : 0))
    };
  } else if (kind === 'brushed') {
    // Brass that is polished every week: hairlines the way the rag goes, and a
    // little tarnish. Any more than this, seen from a foot away, is pine.
    const hair = tileNoise(59, 4, 128);
    for (let i = 0; i < height.length; i++) height[i] = hair[i] * 0.6 + broad[i] * 0.5;
    grains[kind] = {
      normalMap: normalsFrom(height, 0.6),
      roughnessMap: greyFrom(i => 0.78 + hair[i] * 0.05 + broad[i] * 0.17),
      map: greyFrom(i => 0.88 + broad[i] * 0.11)
    };
  } else {
    // Plate that has been hammered, and scratched along its length since.
    const drag = tileNoise(53, 7, 128);
    for (let i = 0; i < height.length; i++) height[i] = mid[i] * 1.1 + fine[i] * 0.25 + drag[i] * 0.22;
    grains[kind] = {
      normalMap: normalsFrom(height, 0.85),
      roughnessMap: greyFrom(i => 0.62 + broad[i] * 0.26 + drag[i] * 0.16),
      map: greyFrom(i => 0.78 + broad[i] * 0.16 + fine[i] * 0.07)
    };
  }
  return grains[kind];
}

let stone = null;

/**
 * The grain of broken stone, for laying on from three sides: which way it
 * leans in red and green, how high it stands in the alpha, and in the blue a
 * slow cloudiness, for blotches and for the flaws in a crystal.
 */
export function stoneGrain() {
  if (stone) return stone;
  const broad = tileNoise(101, 4, 4), mid = tileNoise(113, 11, 11), small = tileNoise(127, 29, 29), fine = tileNoise(131, 71, 71);
  const crack = tileNoise(149, 7, 7), veil = tileNoise(151, 6, 9), wisp = tileNoise(163, 15, 23);
  const height = new Float32Array(N * N), px = new Uint8Array(N * N * 4);
  for (let i = 0; i < height.length; i++) {
    // Cracks run where a noise crosses its middle.
    const line = Math.min(1, Math.abs(crack[i] + (small[i] - 0.5) * 0.25 - 0.5) / 0.035);
    const pit = Math.min(1, small[i] / 0.28);
    height[i] = broad[i] * 0.20 + mid[i] * 0.26 + small[i] * 0.22 + fine[i] * 0.14 + line * 0.05 + pit * 0.13;
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const at = (dx, dy) => height[((y + dy + N) % N) * N + (x + dx + N) % N];
      const i = y * N + x;
      px[i * 4] = Math.max(0, Math.min(1, 0.5 + (at(-1, 0) - at(1, 0)) * 3.2)) * 255;
      px[i * 4 + 1] = Math.max(0, Math.min(1, 0.5 + (at(0, -1) - at(0, 1)) * 3.2)) * 255;
      px[i * 4 + 2] = Math.min(1, veil[i] * 0.65 + wisp[i] * 0.35) * 255;
      px[i * 4 + 3] = Math.max(0, Math.min(1, (height[i] - 0.5) * 1.7 + 0.5)) * 255;
    }
  }
  stone = repeating(px, true);
  return stone;
}

/* ---------- the sky, as seen in a brass rail ---------- */

function skyPicture() {
  const W = 128, H = 64;
  const E = SURFACE.sky;
  const c = hex => new THREE.Color(hex);
  const zenith = c(E.zenith), cloud = c(E.cloud), haze = c(E.haze), deep = c(E.deep), sun = c(E.sun);
  const toSun = new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
  const px = new Float32Array(W * H * 4);
  const dir = new THREE.Vector3(), col = new THREE.Color();
  const lumps = tileNoise(71, 14, 9);
  for (let y = 0; y < H; y++) {
    const lat = ((y + 0.5) / H - 0.5) * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.5) * Math.PI * 2;
      dir.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
      const up = dir.y;
      if (up >= 0) col.copy(cloud).lerp(zenith, Math.min(1, up * 1.7));
      else col.copy(haze).lerp(deep, Math.min(1, -up * 2.2));
      // Banks of cloud, so a curved thing has something to slide across it.
      const lump = lumps[(y * 4) * N + x * 2];
      if (up > -0.15) col.multiplyScalar(0.72 + 0.62 * lump);
      const near = Math.max(0, dir.dot(toSun));
      const hot = Math.pow(near, 220) * E.sunStrength + Math.pow(near, 9) * E.glow;
      const i = (y * W + x) * 4;
      px[i] = col.r + sun.r * hot; px[i + 1] = col.g + sun.g * hot; px[i + 2] = col.b + sun.b * hot; px[i + 3] = 1;
    }
  }
  const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/**
 * Work out the reflected sky and hand it to everything waiting for it. Call
 * once, as soon as there is a renderer.
 * @param {THREE.WebGLRenderer} renderer
 */
export function lightSurfaces(renderer) {
  const flat = skyPicture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  skyTexture = pmrem.fromEquirectangular(flat).texture;
  pmrem.dispose();
  flat.dispose();
  for (const m of dressed) { m.envMap = skyTexture; m.needsUpdate = true; }
}

/**
 * Give a material the sky to reflect and, if it has the coordinates for one,
 * a grain.
 * @template {THREE.MeshStandardMaterial} M
 * @param {M} mat
 * @param {{sky?:number, grain?:'metal'|'cloth'|'wood'|'brushed', bump?:number}} [how]
 *   `sky` is how strongly it takes the reflected light, 1 being SURFACE.strength
 * @returns {M}
 */
export function dress(mat, how = {}) {
  mat.envMapIntensity = SURFACE.strength * (how.sky === undefined ? 1 : how.sky);
  if (how.grain) {
    Object.assign(mat, grain(how.grain));
    const b = how.bump === undefined ? 1 : how.bump;
    mat.normalScale = new THREE.Vector2(b, b);
  }
  dressed.push(mat);
  if (skyTexture) mat.envMap = skyTexture;
  return mat;
}
