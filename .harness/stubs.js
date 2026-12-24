// Headless stand-ins for every module that needs a DOM or a GPU.
//
// This file must export every name the real stubbed modules export, not just
// the ones something happens to import today. Otherwise the harness only
// breaks later, when a gameplay module reaches for a name that was added
// weeks ago, and the failure looks like a harness bug rather than drift.
// `build.mjs` checks the coverage on every build.
import * as THREE from 'three';

// setup.js
export let world = new THREE.Group();
export let scene = new THREE.Scene();
export let camera = new THREE.PerspectiveCamera();
export let renderer = null;
export let skyTier = 'full';
export function initScene() { return { renderer, scene, camera, world }; }
export function followLight() {}
export function bounceLight() {}
export function framebufferPixels() { return 1280 * 720; }
export function matte(col, emis) {
  return new THREE.MeshStandardMaterial({ color: col, emissive: emis || 0x000000 });
}

// ship.js
export let shipGroup = null, ship = new THREE.Group();
export const props = [], exteriorOnly = [];
export function buildShip() {}
export function spinProps() {}
export function setThrust() {}
export function setHelm() {}
export function moveFlaps() {}
export function idleFloat() {}
export function flyShip() {}
export function setExteriorVisible() {}

// camera.js
import { shipFwd, shipPos } from '../src/flight/pose.js';
export function setView() {}
export function toggleView() { return 'cockpit'; }
export function viewBlend() { return 1; }
export function adaptFov(baseFov) { return baseFov; }
export function resetLook() {}
export function lookedAway() { return false; }
/**
 * Where the pilot is looking, which headless means straight down the nose.
 *
 * This used to answer world -z, which was the same thing back when the ship
 * could only ever point that way. She can point anywhere now, so a constant
 * here sent every shot the bot fired off along a fixed bearing regardless of
 * her heading, and a harness that cannot hit anything reports a game that
 * cannot mine.
 */
export function lookDirection() { return shipFwd; }
/** Headless she has no head, so the eye is the ship. */
export function eyePosition() { return shipPos; }
export function updateFlightCamera() {}
export function updateIdleCamera() {}

// cockpit.js
export let cockpit = null;
export function buildCockpit() {}
export function updateCockpit() {}
export function setCockpitVisible() {}
export function setFittings() {}
export function setCabinView() {}

// sky.js
export function buildSky() {}
export function updateSky() {}
export function setWeather() {}
export function setRivers() {}
export function skyDebug() { return null; }

// station.js
export let station = null;
export function buildStation() {}
export function updateStation() {}
export function isMoored() { return false; }

// save.js
export function saveGame() {}
export function writeSave() {}
export function loadGame() { return false; }
export function clearSave() {}
export function stopSaving() {}
export function cutShort() { return null; }
export const saveAvailable = false;
export function num(v, d) { return Number.isFinite(v) ? v : d; }
export function intIn(v, lo, hi, d) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
}
export function validJob() { return false; }

// economy.js
export function rollJobs() {}
export function craft() {}
export function buy() {}
