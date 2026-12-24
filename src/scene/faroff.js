/**
 * The docks as they are seen from a long way off.
 *
 * A pilot chooses where to go by looking, so a dock can be found from more
 * than a thousand units away: a pale shape on the haze with its own outline,
 * its own lamps, and its own beacon coming round. Two are kept, because half
 * way between two docks they are both about that far, and with one it would
 * have had to jump from the one to the other.
 *
 * IT IS THE SAME DOCK, at its true place and height. The shape is the real
 * one's own corners in the real one's paint, without the small things nobody
 * could see from there, and without the lighting. Within DOCK.approachDistance
 * the real one takes over, standing just as this one stood, in the same haze
 * (scene/dockair.js), which by then lets four tenths of either through. So
 * nothing is seen to change.
 *
 * IT ALWAYS FACES HER. The real one is turned about its berth to face the way
 * she comes, so this one follows her round, and has nothing left to turn when
 * she gets there.
 *
 * Two things to draw for each, and no lights.
 */

import * as THREE from 'three';
import { DOCK, STATION_LOOKS } from '../data.js';
import { scene } from './setup.js';
import { hang, glowPaint } from './dockair.js';
import { shipPos } from '../flight/pose.js';
import { berthOf, nearestTo } from '../flight/places.js';

/** One dock a long way off: which it is, where, and which way it faces. */
const seen = [];

const berth = new THREE.Vector3(), way = new THREE.Vector3();

/**
 * Put the two there ready, out of sight.
 * @param {(name:string, made:string) => THREE.BufferGeometry} shapeOf
 * @param {string} name a station to have them wear until they are wanted
 */
export function buildFarOff(shapeOf, name) {
  // The colour is in the corners, and the last part of it says which are lit.
  const paint = hang(new THREE.MeshBasicMaterial({ vertexColors: true }), 'corner');
  for (let i = 0; i < 2; i++) {
    const beat = { value: new THREE.Vector3() }, group = new THREE.Group();
    const it = { name: '', shapeOf, beat, group, out: new THREE.Vector3(0, 0, 1),
      shape: new THREE.Mesh(shapeOf(name, 'far'), paint), lights: new THREE.Points(shapeOf(name, 'lights'), glowPaint(beat)) };
    group.add(it.shape, it.lights);
    group.visible = false;
    scene.add(group);
    seen.push(it);
  }
}

/** Dress one as a station, facing her. `berth` is its berth. */
function wear(it, name) {
  it.name = name;
  it.shape.geometry = it.shapeOf(name, 'far');
  it.lights.geometry = it.shapeOf(name, 'lights');
  it.beat.value.set(...STATION_LOOKS[name].lamps.beat);
  it.out.subVectors(shipPos, berth).setY(0);
  if (it.out.lengthSq() < 1) it.out.set(0, 0, 1);
  it.out.normalize();
}

/** See that one of the two is this station, if it is not already. */
function want(name) {
  if (!name || seen[0].name === name || seen[1].name === name) return;
  berthOf(name, berth);
  wear(seen[0].name ? seen[1] : seen[0], name);
}

/**
 * Show whichever docks are far off but not too far. Every frame she is flying.
 * @param {number} dt seconds
 * @param {string} here the one the real dock is standing at, '' if at none
 * @param {THREE.Vector3} facing which way that one faces, for when it is let go
 */
export function updateFarOff(dt, here, facing) {
  // The two nearest. There is nowhere that a third is near enough to be missed:
  // see DOCK.haze.gone.
  const first = nearestTo(shipPos), a = first.gap < DOCK.haze.gone ? first.name : '';
  const next = nearestTo(shipPos, first.name), b = next.gap < DOCK.haze.gone ? next.name : '';
  for (const it of seen) if (it.name !== a && it.name !== b) it.name = '';
  want(a); want(b);
  for (const it of seen) {
    it.group.visible = !!it.name && it.name !== here;
    if (!it.name) continue;
    if (it.name === here) { it.out.copy(facing); continue; }
    berthOf(it.name, berth);
    way.subVectors(shipPos, berth).setY(0);
    if (way.lengthSq() > 1) {
      // As fast as she can go round it, and no faster, so that one let go of
      // facing some other way comes round and does not jump.
      const was = Math.atan2(it.out.x, it.out.z), turn = Math.atan2(way.x, way.z) - was;
      const least = Math.atan2(Math.sin(turn), Math.cos(turn)), most = DOCK.far.turn * dt;
      const now = was + THREE.MathUtils.clamp(least, -most, most);
      it.out.set(Math.sin(now), 0, Math.cos(now));
    }
    it.group.position.copy(berth).addScaledVector(it.out, -DOCK.holdOff);
    it.group.rotation.y = Math.atan2(it.out.x, it.out.z);
  }
}

/** Which way the far one faces, if there is one at that station. @returns {THREE.Vector3|null} */
export function facingOf(name) {
  for (const it of seen) if (it.name === name) return it.out;
  return null;
}

/** All of them out of the world: she is moored, or on the title. */
export function hideFarOff() {
  for (const it of seen) { it.name = ''; it.group.visible = false; }
}
