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
export function framebufferPixels() { return 1280 * 720; }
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
import { shipFwd } from '../src/flight/pose.js';
export function setView() {}
export function toggleView() { return 'cockpit'; }
export function viewBlend() { return 1; }
export function adaptFov(baseFov) { return baseFov; }
export function resetLook() { lookLock = null; }
export function headYaw() { return 0; }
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
export function updateFlightCamera() {}
export function updateIdleCamera() {}

// The look lock is real state even headless, because the cockpit sets it when
// the chair swings to a bench and clears it on the way back.
let lookLock = null;
export function setLookLock(yawRadians) {
  lookLock = (typeof yawRadians === 'number') ? yawRadians : null;
}
export function isLookLocked() { return lookLock !== null; }
export function lookSettle() { return lookLock === null ? 0 : 0; }

// cockpit.js
export let cockpit = null;
export function buildCockpit() {}
export function updateCockpit() {}
export function setCockpitVisible() {}

// Which station the pilot is at decides whether the gun fires, so the stub
// keeps it rather than answering a constant. 0 is the flight controls.
const STATION_IDS = ['pilot', 'bench', 'repair'];
let selected = 0;
export function selectStation(i) {
  const n = (i | 0);
  if (n >= 0 && n < STATION_IDS.length) selected = n;
}
export function toggleStation(i) { selectStation(selected === i ? 0 : i); }
export function stationActive() { return selected !== 0; }
export function activeStation() { return STATION_IDS[selected]; }

// sky.js
export function buildSky() {}
export function updateSky() {}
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
