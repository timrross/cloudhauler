/**
 * Renderer, scene, camera and lights.
 *
 * Owns the WebGL context and nothing else. Everything that lives in the world
 * is added by other modules.
 */

import * as THREE from 'three';
import { CAMERA, SKY } from '../data.js';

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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.78;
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
  scene.add(new THREE.HemisphereLight(0xffd9a0, 0x5a2f16, 1.15));

  const sun = new THREE.DirectionalLight(0xffe6bd, 1.35);
  sun.position.set(-30, 40, 25);
  scene.add(sun);

  // Rim from the deep, separates silhouettes from the sky.
  const rim = new THREE.DirectionalLight(0xff7a3d, 0.55);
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
