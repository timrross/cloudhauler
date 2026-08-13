/**
 * Renderer, scene, camera and lights.
 *
 * Owns the WebGL context and nothing else. Everything that lives in the world
 * is added by other modules.
 */

import * as THREE from 'three';
import { CAMERA, SKY, RENDER } from '../data.js';

export let renderer = null;
export let scene = null;
export let camera = null;

/**
 * Everything that streams past the player lives in this group, so a leg can be
 * torn down by emptying one container.
 * @type {THREE.Group}
 */
export let world = null;

/**
 * Create the renderer and scene. Idempotent.
 * @param {HTMLElement} mount
 */
export function initScene(mount) {
  if (renderer) return { renderer, scene, camera, world };

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance'
  });

  // A phone with a 3x screen has nine times the pixels of a 1x one and the
  // same little GPU. Capping the ratio is the single biggest thing keeping a
  // mid range handset at sixty frames.
  const coarse = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(pointer: coarse)').matches
    : false;
  renderer.setPixelRatio(Math.min(
    window.devicePixelRatio || 1,
    coarse ? RENDER.maxPixelRatioTouch : RENDER.maxPixelRatio
  ));

  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  mount.insertBefore(renderer.domElement, mount.firstChild);

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(SKY.fogColour, SKY.fogDensity);

  camera = new THREE.PerspectiveCamera(
    CAMERA.chase.fov,
    window.innerWidth / window.innerHeight,
    CAMERA.near,
    CAMERA.far
  );
  camera.position.set(0, CAMERA.chase.height, CAMERA.chase.distance);

  addLights();

  world = new THREE.Group();
  scene.add(world);

  window.addEventListener('resize', onResize);

  return { renderer, scene, camera, world };
}

function addLights() {
  // Warm sky above, hot gas below. Does most of the colour work.
  scene.add(new THREE.HemisphereLight(0xffd9a0, 0x5a2f16, RENDER.hemisphere));

  // Key light, over the pilot's left shoulder. Everything in the cabin is lit
  // by this, so it comes from behind rather than through the canopy.
  const key = new THREE.DirectionalLight(0xffe6bd, RENDER.key);
  key.position.set(-30, 40, 25);
  scene.add(key);

  // Glare off the sun the player can actually see up ahead. This is what puts
  // a bright edge on a drifter as it closes, which is worth a lot: a silhouette
  // with a lit rim reads as a thing coming at you.
  const glare = new THREE.DirectionalLight(0xfff2d8, RENDER.glare);
  glare.position.set(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z);
  scene.add(glare);

  // Bounce from the hot deep below, which separates silhouettes from the sky.
  const rim = new THREE.DirectionalLight(0xff7a3d, RENDER.rim);
  rim.position.set(20, -10, -30);
  scene.add(rim);
}

function onResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

/**
 * Shared flat-shaded material helper. Reuse where you can, draw calls are
 * the budget on a mid range phone.
 * @param {number} col
 * @param {number} [emis]
 * @returns {THREE.MeshStandardMaterial}
 */
export function matte(col, emis) {
  return new THREE.MeshStandardMaterial({
    color: col,
    roughness: 0.72,
    metalness: 0.35,
    flatShading: true,
    emissive: emis || 0x000000,
    emissiveIntensity: emis ? 0.7 : 0
  });
}
