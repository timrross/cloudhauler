/**
 * The ore, as it is drawn.
 *
 * The chunks are modelled in Blender by models/ore.py. What comes from there
 * is the shape, the shade in its creases, and two facts about every corner of
 * the stone: where it lies in that ore's pattern, and how far it is from the
 * nearest crack or vein. What is finer than a triangle is drawn here.
 *
 * WHY NOT A PICTURE OF IT. A chunk turns over slowly in front of somebody
 * holding a beam on it for three seconds, so it wants detail down to the
 * grain. A picture for each would be most of a megabyte, in a game that is
 * one file, and would show a seam wherever it was cut. So the beds, the veins
 * and the agate are looked up from a strip of colour by where in the pattern
 * a spot is, and the grain is one small tile laid on from three sides.
 *
 * Each chunk is two materials on one mesh: its stone, and its crystals.
 */

import * as THREE from 'three';
import { ORE, ORE_KEYS, ROCKS } from '../data.js';
import { dress, stoneGrain } from './surface.js';
import { modelPiece } from './models.js';

/** Stone and crystals of one chunk, as one shape with a part for each. */
function chunkOf(ore, name) {
  const parts = [modelPiece(ore, name + '.stone'), modelPiece(ore, name + '.gem')];
  const g = new THREE.BufferGeometry();
  const verts = parts.map(p => p.attributes.position.count);
  const total = verts[0] + verts[1];
  for (const [key, size] of [['position', 3], ['normal', 3], ['color', 3], ['uv', 2]]) {
    const out = new Float32Array(total * size);
    parts.forEach((p, i) => {
      const a = p.attributes[key];
      // The crystals have no place in the pattern, and need none.
      if (!a) return;
      const at = i ? verts[0] * size : 0;
      for (let k = 0; k < a.count * size; k++) out[at + k] = a.normalized ? a.array[k] / 127 : a.array[k];
    });
    g.setAttribute(key, new THREE.BufferAttribute(out, size));
  }
  const n = parts.map(p => p.index.count);
  const index = new Uint16Array(n[0] + n[1]);
  index.set(parts[0].index.array);
  for (let k = 0; k < n[1]; k++) index[n[0] + k] = parts[1].index.array[k] + verts[0];
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.addGroup(0, n[0], 0);
  g.addGroup(n[0], n[1], 1);
  g.computeBoundingSphere();
  return g;
}

/** The pattern through the stone, as a strip. How much of it is ore goes in the alpha. */
function bandStrip(look) {
  const W = 512, px = new Uint8Array(W * 4), c = new THREE.Color();
  for (let i = 0; i < W; i++) {
    const band = look.bands.find(b => (i + 0.5) / W <= b[0]) || look.bands[look.bands.length - 1];
    c.setHex(band[1]).convertLinearToSRGB();
    px[i * 4] = c.r * 255; px[i * 4 + 1] = c.g * 255; px[i * 4 + 2] = c.b * 255; px[i * 4 + 3] = band[2] * 255;
  }
  const t = new THREE.DataTexture(px, W, 1, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = look.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/* ---------- what is added to three's own material ---------- */

const VERTEX_TOP = `
varying vec3 vOreAt; varying vec3 vOreOut; varying vec2 vOreFact; varying vec3 vOreEye;
`;
const VERTEX = `
#include <begin_vertex>
vOreAt = position; vOreOut = normal; vOreFact = uv;
// Which way the eye is, as the chunk sees it. Scale does not matter to a direction.
vOreEye = transpose(mat3(modelMatrix)) * (cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
`;
const FRAGMENT_TOP = `
varying vec3 vOreAt; varying vec3 vOreOut; varying vec2 vOreFact; varying vec3 vOreEye;
uniform sampler2D oreGrain, oreBands;
uniform vec4 oreHow;    // rag, bump, metal, how much of the glow is kept to the ore
uniform vec2 oreMore;   // which ore, how dull the ore in the stone is
uniform mat3 normalMatrix;
`;
const STONE_COLOUR = `
#include <color_fragment>
vec3 oreN = normalize(vOreOut);
vec3 oreW = pow(abs(oreN), vec3(5.0)); oreW /= oreW.x + oreW.y + oreW.z;
vec3 oreP = vOreAt * 0.85, oreF = vOreAt * 3.9;
// The same tile twice, broad and fine, so there is still a grain up close.
vec4 oreX = texture2D(oreGrain, oreP.zy), oreY = texture2D(oreGrain, oreP.xz + 0.37), oreZ = texture2D(oreGrain, oreP.xy + 0.71);
vec4 oreI = texture2D(oreGrain, oreF.zy), oreJ = texture2D(oreGrain, oreF.xz + 0.13), oreK = texture2D(oreGrain, oreF.xy + 0.59);
vec4 oreG = oreX * oreW.x + oreY * oreW.y + oreZ * oreW.z;
vec4 oreH = oreI * oreW.x + oreJ * oreW.y + oreK * oreW.z;
// How ragged a band's edge is. Not at all where the face lies along the bands,
// or a floor all of one band is flecked with the next like a map of islands.
float oreRag = oreHow.x;
if (oreMore.x == 2.0) oreRag *= smoothstep(0.5, 1.8, length(vec2(dFdx(vOreFact.x), dFdy(vOreFact.x))) / max(1e-6, 0.7 * (length(dFdx(vOreAt)) + length(dFdy(vOreAt)))));
float oreU = vOreFact.x + (oreG.a - 0.5) * oreRag + (oreH.a - 0.5) * oreRag * 0.4;
// How far along the face to the line, and not how far through the stone:
// where a face lies nearly along a vein the two are very different, and by the
// second the vein is a puddle.
float oreSteep = length(vec2(dFdx(vOreFact.y), dFdy(vOreFact.y))) / max(1e-6, 0.7 * (length(dFdx(vOreAt)) + length(dFdy(vOreAt))));
float oreLine = abs(vOreFact.y + (oreH.a - 0.5) * 0.010 + (oreG.a - 0.5) * 0.02) / clamp(oreSteep, 0.25, 1.5);
// A vein comes and goes. Where it has gone, the line is as good as far away.
float oreGone = smoothstep(0.52, 0.68, oreG.b);
if (oreMore.x == 1.0) oreU = (oreLine * (1.0 + 0.5 * oreH.b) + oreGone * 0.04) / 0.25;
vec4 oreB = texture2D(oreBands, vec2(oreU, 0.5));
diffuseColor.rgb *= oreB.rgb * (0.62 + 0.76 * oreG.a) * (0.85 + 0.3 * oreH.a) * (0.82 + 0.36 * oreG.b);
float oreLit = 0.0;
if (oreMore.x == 2.0) {
  float hide = 1.0 - smoothstep(0.10, 0.16, oreU);
  // Lichen in flecks on the hide, and pits in it.
  // From two broad samples that do not repeat together, or it is wallpaper.
  vec3 oreT = vOreAt * 0.315 + 0.19;
  float oreWide = texture2D(oreGrain, oreT.zy).b * oreW.x + texture2D(oreGrain, oreT.xz).b * oreW.y + texture2D(oreGrain, oreT.xy).b * oreW.z;
  float fleck = smoothstep(0.48, 0.72, oreG.b * 0.45 + oreWide * 0.43 + oreH.b * 0.12);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.37, 0.25) * (0.7 + 0.6 * oreH.a), 0.42 * fleck * hide);
  diffuseColor.rgb *= 1.0 - 0.5 * hide * smoothstep(0.35, 0.6, oreWide) * (1.0 - smoothstep(0.24, 0.40, oreH.a));
  // Where it has split: a dark crack, with a thread of light down in it.
  // Never thinner than a pixel and a half. It goes faint instead, where
  // otherwise it would break up into dots.
  float oreWee = 1.5 * fwidth(oreLine);
  float oreCrack = max(0.026, oreWee), oreThread = max(0.010, oreWee);
  diffuseColor.rgb *= 1.0 - 0.75 * hide * (0.026 / oreCrack) * (1.0 - smoothstep(oreCrack * 0.23, oreCrack, oreLine));
  oreLit = hide * (0.010 / oreThread) * (1.0 - smoothstep(oreThread * 0.3, oreThread, oreLine)) * (1.0 - 0.8 * oreGone);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.72, 0.50), oreLit);
}
`;
const STONE_NORMAL = `
#include <normal_fragment_maps>
vec2 oreA = oreX.rg * 2.0 - 1.0 + 0.7 * (oreI.rg * 2.0 - 1.0), oreC = oreY.rg * 2.0 - 1.0 + 0.7 * (oreJ.rg * 2.0 - 1.0), oreD = oreZ.rg * 2.0 - 1.0 + 0.7 * (oreK.rg * 2.0 - 1.0);
vec3 oreBend = vec3(0.0, oreA.y, oreA.x) * oreW.x + vec3(oreC.x, 0.0, oreC.y) * oreW.y + vec3(oreD.x, oreD.y, 0.0) * oreW.z;
normal = normalize(normalMatrix * normalize(oreN + oreBend * oreHow.y));
`;
const STONE_GLOW = `
#include <emissivemap_fragment>
totalEmissiveRadiance *= (0.7 + 0.6 * oreG.a) * (1.0 + oreHow.w * (oreB.a * 1.5 + oreLit * 9.0));
`;

/* Crystals of glass. */
const GEM_COLOUR = `
#include <color_fragment>
vec3 oreN = normalize(vOreOut), oreE = normalize(vOreEye);
// Look in through the face and find the flaws at two depths. They slide
// against each other and against the face as it turns, and that is what says
// there is an inside to it.
vec3 oreR = refract(-oreE, oreN, 0.66);
vec3 oreQ = vOreAt + oreR * 0.07, oreS = vOreAt + oreR * 0.2;
float oreVeil = texture2D(oreGrain, oreQ.xy * 0.9 + oreQ.z * vec2(0.53, 0.71)).b;
float oreDeep = texture2D(oreGrain, oreS.zx * 0.6 + oreS.y * vec2(0.61, 0.47)).b;
float oreIn = smoothstep(0.3, 0.75, oreVeil * 0.5 + oreDeep * 0.5);
// One sharp flaw that catches, here and there.
float oreFlaw = 1.0 - smoothstep(0.0, 0.03, abs(oreDeep - 0.56));
float oreRim = pow(1.0 - clamp(dot(oreN, oreE), 0.0, 1.0), 3.0);
diffuseColor.rgb *= mix(1.0, 0.55 + 0.8 * oreIn + 0.55 * oreFlaw, oreHow.w);
`;
const GEM_GLOW = `
#include <emissivemap_fragment>
totalEmissiveRadiance *= mix(vec3(1.0), vColor.rgb * (0.35 + 1.6 * oreIn) + 0.25 * oreRim, oreHow.w);
`;

/*
 * And cubes of metal. They have no inside, they have a face: ruled with the
 * fine grooves it grew in, gone to a dull oxide in patches and at the root, and
 * bright along the edges where the oxide has rubbed off.
 */
const CUBE_COLOUR = `
#include <color_fragment>
float oreEdge = step(1.5, vOreFact.y);
// The grooves, a whole number to a face, and gone before they are too fine to draw.
float oreGroove = (1.0 - oreEdge) * (1.0 - smoothstep(0.07, 0.20, abs(fract(vOreFact.x + 0.5) - 0.5))) * (1.0 - smoothstep(0.12, 0.24, fwidth(vOreFact.x)));
vec3 oreP = vOreAt * 1.6;
vec3 oreW = abs(normalize(vOreOut)); oreW /= oreW.x + oreW.y + oreW.z;
vec4 oreG = texture2D(oreGrain, oreP.zy) * oreW.x + texture2D(oreGrain, oreP.xz) * oreW.y + texture2D(oreGrain, oreP.xy) * oreW.z;
float oreRust = (1.0 - oreEdge) * smoothstep(0.52, 0.72, oreG.b * 0.75 + oreG.a * 0.2 + min(vOreFact.y, 1.0) * 0.34);
diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.35 * oreGroove), vec3(0.075, 0.026, 0.018) * (0.6 + 0.8 * oreG.a), oreRust);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.87, 0.42, 0.25), 0.25 * oreEdge);
`;
const CUBE_GLOW = `
#include <emissivemap_fragment>
totalEmissiveRadiance *= mix(1.0, 1.0 - oreRust, oreHow.w);
`;

/**
 * @param {string} ore @param {'stone'|'gem'} part
 * @param {{emissive:number, emissiveIntensity:number, roughness:number, metalness:number}} base
 * @param {number} keep how far the glow keeps to the ore, 1, or lies on all of it alike, 0
 */
function oreMaterial(ore, part, base, keep) {
  const look = ROCKS.looks[ore];
  const mat = new THREE.MeshStandardMaterial(Object.assign({ color: 0xffffff, vertexColors: true }, base));
  const how = {
    oreGrain: { value: stoneGrain() },
    oreBands: { value: strips[ore] },
    oreHow: { value: new THREE.Vector4(look.rag, look.bump, look.metal, keep) },
    oreMore: { value: new THREE.Vector2(ORE_KEYS.indexOf(ore), look.oreRough) }
  };
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, how);
    shader.vertexShader = VERTEX_TOP + shader.vertexShader.replace('#include <begin_vertex>', VERTEX);
    let f = FRAGMENT_TOP + shader.fragmentShader;
    if (part === 'stone') {
      f = f.replace('#include <color_fragment>', STONE_COLOUR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, oreMore.y, oreB.a) * (0.85 + 0.3 * oreH.b);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = max(metalnessFactor, oreB.a * oreHow.z);')
        .replace('#include <normal_fragment_maps>', STONE_NORMAL)
        .replace('#include <emissivemap_fragment>', STONE_GLOW);
    } else if (look.metal > 0.5) {
      f = f.replace('#include <color_fragment>', CUBE_COLOUR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor * (0.75 + 0.5 * oreG.a), 0.82, oreRust);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - oreRust;')
        .replace('#include <emissivemap_fragment>', CUBE_GLOW);
    } else {
      f = f.replace('#include <color_fragment>', GEM_COLOUR).replace('#include <emissivemap_fragment>', GEM_GLOW);
    }
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'ore-' + part + (look.metal > 0.5);
  return dress(mat, { sky: part === 'gem' ? look.gemSky : 0.7 });
}

const strips = {};
/** The chunks of each ore, and the small pieces they break into. */
export const rockGeos = {}, bitGeos = {};
/** What a chunk wears, stone and crystals: as it is, and lit because she is about to hit it. */
export const rockMats = {}, rockDangerMats = {};

const DANGER = 0xff4d2e;
ORE_KEYS.forEach(k => {
  const R = ROCKS.shape, look = ROCKS.looks[k];
  strips[k] = bandStrip(look);
  rockGeos[k] = Array.from({ length: R.variants }, (_, i) => chunkOf(k, 'rock' + i));
  bitGeos[k] = Array.from({ length: R.bits }, (_, i) => chunkOf(k, 'bit' + i));
  const stone = { roughness: 0.88, metalness: 0 };
  const gem = { roughness: look.gemRough, metalness: look.metal };
  rockMats[k] = [
    oreMaterial(k, 'stone', { ...stone, emissive: ORE[k].col, emissiveIntensity: look.glow }, 1),
    oreMaterial(k, 'gem', { ...gem, emissive: ORE[k].col, emissiveIntensity: look.gemGlow }, 1)
  ];
  // Its own colours stay underneath, so it is still itself, but glowing hot.
  rockDangerMats[k] = [
    oreMaterial(k, 'stone', { ...stone, emissive: DANGER, emissiveIntensity: 1 }, 0),
    oreMaterial(k, 'gem', { ...gem, emissive: DANGER, emissiveIntensity: 1 }, 0)
  ];
});

/**
 * Pulse the hazard glow. Two material writes per ore type per frame, shared
 * across every lit chunk in the sky.
 * @param {number} t elapsed seconds
 */
export function pulseRockDanger(t) {
  const g = ROCKS.warnGlowMin +
    ROCKS.warnGlowRange * (0.5 + 0.5 * Math.sin(t * ROCKS.warnPulseRate));
  for (const k of ORE_KEYS) for (const m of rockDangerMats[k]) m.emissiveIntensity = g;
}
