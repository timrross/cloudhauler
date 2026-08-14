/*
 * The sky, checked outside a browser.
 *
 * Everything here is about whether the atmosphere behaves like a place. The
 * look of it can only be judged on a screen, but the things that make it
 * READ as a place are all arithmetic: clouds that stay where they are put,
 * decks that sit at altitudes rather than in a ball, a deck that stays stocked
 * however far she flies, and a backdrop that never takes her heading. Every
 * one of those was broken at some point and none of them was catchable,
 * because no check outside Chrome ever loaded this module at all.
 */
import { installCanvas2D } from './canvas2d.js';
installCanvas2D();

const Sky = await import('./sky.bundle.mjs');
const { THREE, scene, P, D, buildSky, updateSky, weatherRig, dome } = Sky;

let fails = 0;
const ok = (name, cond, extra) => {
  if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};

/* ---- it builds at all ---- */
let threw = null;
try { buildSky(); } catch (e) { threw = e; }
ok('the sky builds headlessly', threw === null, threw ? threw.message : '');
if (threw) { console.log('\n1 TRIAL(S) FAILED'); process.exit(1); }

const weather = weatherRig();
const giant = dome();
ok('there is a banded dome', !!giant && giant.material.map != null);
ok('and it is the size the data says', giant.geometry.parameters.radius === D.SKY.domeRadius);
ok('and there is a cloud deck', !!weather && weather.children.length > 8,
  weather ? `${weather.children.length} clouds` : 'none');
ok('every cloud carries its own material, so it can be faded alone',
  new Set(weather.children.map(c => c.material)).size === weather.children.length);

/* ---- clouds are PLACES: flying past one must not carry it along ---- */
{
  P.resetPose();
  updateSky(0, true, 1);
  /*
   * WORLD positions, not local ones. A cloud's local position is meaningless
   * on its own: parent the deck to the ship and every local position holds
   * perfectly still while every cloud in the sky travels along with her, which
   * is the exact bug this is here to catch. What the player sees is the world
   * position, so that is what gets measured.
   */
  const wp = c => c.getWorldPosition(new THREE.Vector3());
  scene.updateMatrixWorld(true);
  const before = weather.children.map(wp);
  // Flown, not teleported: short steps, well inside the jump threshold.
  const from = P.shipPos.clone();
  const step = D.SKY.cloudCull * 0.2;
  for (let i = 0; i < 4; i++) { P.shipPos.z -= step; updateSky(1 / 60, true, 1); }
  scene.updateMatrixWorld(true);
  const shipMoved = P.shipPos.clone().sub(from);

  /*
   * Carried is not the same as merely moved. A cloud that falls out of range
   * is recycled to the far side of her, which is a large move and a perfectly
   * correct one, so a test on distance alone counts every recycled cloud as a
   * failure. What a carried cloud does instead is travel by EXACTLY the
   * ship's own displacement, because that is what being parented to her means.
   * Nothing recycled to a random bearing lands within a unit of that.
   */
  const moved = new THREE.Vector3();
  let carried = 0;
  for (let i = 0; i < weather.children.length; i++) {
    moved.copy(wp(weather.children[i])).sub(before[i]);
    if (moved.distanceTo(shipMoved) < 1) carried++;
  }
  ok('clouds stay where they are put while she flies past them', carried === 0,
    `${carried} of ${weather.children.length} travelled with her`);
}

/* ---- the deck is layered, not a ball ---- */
{
  P.resetPose();
  for (let i = 0; i < 3; i++) updateSky(1 / 60, true, 1);
  const drop = (x, z) => (x * x + z * z) / (2 * D.SKY.planetRadius);
  const offDeck = weather.children.map(c => {
    const alt = c.position.y + drop(c.position.x, c.position.z);
    const k = Math.round(alt / D.SKY.cloudLayerGap);
    return Math.abs(alt - k * D.SKY.cloudLayerGap);
  });
  const worst = Math.max(...offDeck);
  ok('every cloud sits on a deck rather than anywhere in a ball',
    worst <= D.SKY.cloudLayerJitter + 0.001, `worst ${worst.toFixed(1)} off`);
  const decks = new Set(weather.children.map(c =>
    Math.round((c.position.y + drop(c.position.x, c.position.z)) / D.SKY.cloudLayerGap)));
  ok('and there is more than one deck to see', decks.size >= 3, `${decks.size} decks`);
}

/* ---- being PUT somewhere re-lays the deck, being flown does not ---- */
{
  P.resetPose();
  updateSky(1 / 60, true, 1);
  const half = D.SKY.cloudCull * 0.5;
  const nearCount = () => weather.children.filter(c =>
    Math.hypot(c.position.x - P.shipPos.x, c.position.z - P.shipPos.z) < half).length;

  P.shipPos.set(0, 0, -4000);        // castoff: a jump, not a flight
  updateSky(1 / 60, true, 1);
  ok('a ship put somewhere new gets weather around her at once', nearCount() > 5,
    `${nearCount()} clouds inside half the dressed radius`);
}

/* ---- and it stays stocked over a whole leg ---- */
{
  P.resetPose();
  const half = D.SKY.cloudCull * 0.5;
  let worst = 1e9;
  for (let i = 0; i < 6000; i++) {
    P.advanceShip(1.2);
    updateSky(1 / 60, true, 1);
    if (i % 200 === 0) {
      const n = weather.children.filter(c =>
        Math.hypot(c.position.x - P.shipPos.x, c.position.z - P.shipPos.z) < half).length;
      if (n < worst) worst = n;
    }
  }
  ok('the deck stays stocked for a whole leg of flying', worst > 4,
    `thinnest sample ${worst} clouds`);
  const far = weather.children.filter(c =>
    Math.hypot(c.position.x - P.shipPos.x, c.position.z - P.shipPos.z) > D.SKY.cloudCull + 1);
  ok('and nothing is left stranded outside the cull radius', far.length === 0,
    `${far.length} stranded`);
}

/* ---- aerial perspective: further away is fainter ---- */
{
  const pairs = weather.children
    .map(c => ({ d: Math.hypot(c.position.x - P.shipPos.x, c.position.z - P.shipPos.z),
      o: c.material.opacity }))
    .sort((a, b) => a.d - b.d);
  const nearThird = pairs.slice(2, Math.floor(pairs.length / 3));
  const farThird = pairs.slice(Math.floor(pairs.length * 2 / 3));
  const mean = a => a.reduce((s, p) => s + p.o, 0) / Math.max(1, a.length);
  ok('distant cloud is fainter than near cloud', mean(nearThird) > mean(farThird) + 0.1,
    `near ${mean(nearThird).toFixed(2)} vs far ${mean(farThird).toFixed(2)}`);
}

/* ---- the backdrop follows her position and never her heading ---- */
{
  const rig = giant.parent;
  P.resetPose();
  P.turnShip(1.1, 0.4);
  P.shipPos.set(120, -30, -900);
  updateSky(1 / 60, true, 1);
  ok('the backdrop sits on the ship', rig.position.distanceTo(P.shipPos) < 1e-6);
  const q = rig.quaternion;
  ok('and never takes her heading, so turning changes the view',
    Math.abs(q.x) < 1e-6 && Math.abs(q.y) < 1e-6 && Math.abs(q.z) < 1e-6,
    `[${q.x.toFixed(3)}, ${q.y.toFixed(3)}, ${q.z.toFixed(3)}]`);
  ok('the deck is not parented to her either', weather.position.lengthSq() === 0
    && weather.quaternion.x === 0 && weather.quaternion.y === 0 && weather.quaternion.z === 0);
}

console.log(fails === 0 ? '\nSKY OK' : `\n${fails} SKY CHECK(S) FAILED`);
process.exit(fails ? 1 : 0);
