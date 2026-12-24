/**
 * Everything a leg can show, shown to the graphics card before the leg.
 *
 * THE FIRST OF ANYTHING USED TO COST A STUMBLE. There is nothing to fetch in
 * a game that is one file, and the shapes are unpacked before the title is
 * up, but the card is told about a thing only when it is first drawn: its
 * shape and its textures are sent over, and the program that paints it is
 * built. So the first drifter out of the murk, the first chunk to break and
 * the first look into the sun each held a frame up, and always in a fight.
 *
 * So it is done while she is being read a list of jobs. A piece at a time,
 * one a frame: the program is built on another thread where the browser has
 * one to spare, and once it is ready the piece is drawn, onto a single pixel
 * that the real picture goes over the top of in the same frame.
 *
 * It has to be drawn, and drawn to the screen. A program is made to measure
 * for how many lights there are and what it is drawing on, so one built in a
 * different scene, or for a texture, is the wrong one.
 *
 * `?warm=off` in the address leaves it out, for timing the difference.
 */

import * as THREE from 'three';
import { ORE_KEYS, STATIONS } from '../data.js';
import { shellOf } from '../flight/solid.js';
import { renderer, scene, camera, world } from './setup.js';
import { rockGeos, bitGeos, rockMats, rockDangerMats } from './ore.js';
import {
  spawnFoe, spawnSlug, spawnBolt, setFoeAiming, setGrabberLatched, killBargePod, clearWorld
} from './entities.js';
import { showpieces, shelve } from './sights.js';
import { warmPost } from './post.js';

const AHEAD = new THREE.Vector3(0, 0, -1);

/** One ore: every shape its chunks and pieces come in, plain and lit up. */
function oreOf(key) {
  const g = new THREE.Group();
  for (const geo of [...rockGeos[key], ...bitGeos[key]]) g.add(new THREE.Mesh(geo, rockMats[key]));
  g.add(new THREE.Mesh(rockGeos[key][0], rockDangerMats[key]));
  world.add(g);
  return g;
}

/** A hostile, and then again as it looks with something changed about it. */
function foe(type, change) {
  const g = spawnFoe(type);
  if (change) change(g);
  return g;
}

/**
 * What there is to do. Each makes a thing and hands it back.
 * @returns {Array<() => THREE.Object3D|null>}
 */
function everything() {
  const jobs = [];
  // What is always there, some of it put away until it is wanted: the beam,
  // the bursts, the marks, the cracks in the glass.
  for (const o of scene.children) if (!o.isLight && o !== world) jobs.push(() => o);
  for (const k of ORE_KEYS) jobs.push(() => oreOf(k));
  jobs.push(
    () => foe('stinger'), () => foe('stinger', g => setFoeAiming(g, true)),
    () => foe('grabber'), () => foe('grabber', g => setGrabberLatched(g, true)),
    () => foe('barge'), () => foe('barge', g => { setFoeAiming(g, true); killBargePod(g, 0); }),
    () => spawnSlug(0, 0, 0, AHEAD),
    () => spawnBolt(camera, AHEAD, 0),
    ...showpieces().map(piece => () => { const o = piece(); shelved.add(o); return o; }),
    () => { warmPost(); return null; },
    // Not for the card, but as well done here: how far out each dock reaches,
    // which is a few hundredths of a second of sums each. See flight/solid.js.
    ...STATIONS.map(name => () => { shellOf(name); return null; })
  );
  return jobs;
}

/** Things that have to go back on a shelf when they have been shown. */
const shelved = new Set();

/** @type {Array<() => THREE.Object3D|null>|null} */
let jobs = null;
/** The thing in hand, and whether its programs are built. */
let held = null, ready = false;

function holdsLight(o) {
  let any = false;
  o.traverse(c => { any = any || c.isLight; });
  return any;
}

/** Draw one thing on one pixel, all of it, wherever it is and hidden or not. */
function drawOnce(thing) {
  const put = [];
  const set = (o, visible, culled) => {
    put.push([o, o.visible, o.frustumCulled]);
    o.visible = visible;
    o.frustumCulled = culled;
  };
  // The rest is put away, except what has a lamp in it. See the top of this.
  for (const o of scene.children) {
    if (!o.isLight && o !== world && o !== thing && !holdsLight(o)) set(o, false, o.frustumCulled);
  }
  thing.traverse(o => { if (!o.isLight) set(o, true, false); });

  const was = renderer.getViewport(new THREE.Vector4());
  renderer.setViewport(0, 0, 1, 1);
  renderer.render(scene, camera);
  renderer.setViewport(was);

  // Backwards, so anything put away twice ends as it began.
  for (let i = put.length - 1; i >= 0; i--) [, put[i][0].visible, put[i][0].frustumCulled] = put[i];
}

/** Take up the next thing. */
function take(wait) {
  held = jobs.shift()();
  ready = !wait;
  if (!held || !wait) return;
  const mine = held;
  // One that is not part of the furniture is kept out of the picture.
  if (mine.parent === world) mine.visible = false;
  const done = () => { if (held === mine) ready = true; };
  // Something with a lamp of its own would have it counted twice.
  if (holdsLight(mine)) { ready = true; return; }
  renderer.compileAsync(mine, camera, scene).then(done, done);
}

/** Draw what is in hand and put it down. */
function finish() {
  if (held) {
    drawOnce(held);
    if (held.parent === world) {
      world.remove(held);
      clearWorld();
      if (shelved.delete(held)) { held.visible = true; shelve(held); }
    }
  }
  held = null;
}

/** Do a little. Called every frame she is not flying, before the picture. */
export function warmStep() {
  if (!jobs) {
    let off = false;
    try { off = new URLSearchParams(window.location.search).get('warm') === 'off'; } catch (e) { /* no address */ }
    jobs = off ? [] : everything();
  }
  if (held) { if (ready) finish(); }
  else if (jobs.length) take(true);
}

/**
 * Do all that is left, at once. Called as she casts off, for somebody who was
 * quicker than the card: one wait on a button beats a dozen in the air.
 */
export function finishWarming() {
  if (!jobs) return;
  if (held) finish();
  while (jobs.length) { take(false); finish(); }
}

/** How much there is still to do, for the checks. */
export function warmLeft() { return (jobs ? jobs.length : -1) + (held ? 1 : 0); }
