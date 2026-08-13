// Headless stand-ins for every module that needs a DOM or a GPU.
import * as THREE from 'three';

export let world = new THREE.Group();
export let scene = new THREE.Scene();
export let camera = new THREE.PerspectiveCamera();
export let renderer = null;
export function initScene() { return { renderer, scene, camera, world }; }
export function matte(col, emis) {
  return new THREE.MeshStandardMaterial({ color: col, emissive: emis || 0x000000 });
}

// ship.js
export let shipGroup = null, ship = new THREE.Group(), muzzle = new THREE.Object3D();
export const props = [], exteriorOnly = [];
export function buildShip() {}
export function spinProps() {}
export function idleFloat() {}
export function flyShip() {}
export function setExteriorVisible() {}

// camera.js
const FWD = new THREE.Vector3(0, 0, -1);
export function setView() {}
export function toggleView() { return 'cockpit'; }
export function viewBlend() { return 1; }
export function resetLook() {}
export function headYaw() { return 0; }
export function lookDirection() { return FWD; }
export function updateFlightCamera() {}
export function updateIdleCamera() {}

// cockpit.js
export let cockpit = null;
export function buildCockpit() {}
export function updateCockpit() {}
export function setCockpitVisible() {}

// save.js
export function saveGame() {}
export function writeSave() {}
export function loadGame() { return false; }
export function clearSave() {}
export const saveAvailable = false;

// economy.js
export function rollJobs() {}
export function craft() {}
export function buy() {}
