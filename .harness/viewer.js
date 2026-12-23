/*
 * The real models, in the real light, from any side.
 *
 * Built from the game's own modules, so what it shows is what the game draws.
 * `npm run shots` photographs a fixed set of views with it. By hand, run
 * `npm run dev` and open /.harness/viewer.html?what=ship&yaw=40&pitch=10&dist=12
 *
 *   what    ship | stinger | grabber | barge | ferrite | cobalt | aetherite | ores
 *   yaw     degrees round from dead astern, pitch above it, dist away
 *   way     throttle, 0 to 1      aim=1 a stinger winding up, latch=1 a grabber on
 *   v       which chunk of an ore, 0 to 1, and turn, degrees it is turned round
 *   n       that many different ones in a row, danger=1 lit up, bits=1 broken up
 *   ores    is one of each, side by side
 */
import * as THREE from 'three';
import { initScene, renderer, scene, camera } from '../src/scene/setup.js';
import { buildSky, updateSky } from '../src/scene/sky.js';
import { buildShip, shipGroup, spinProps, setThrust, setExteriorVisible } from '../src/scene/ship.js';
import { buildCockpit, setCabinView } from '../src/scene/cockpit.js';
import { ORE_KEYS } from '../src/data.js';
import { buildPost, renderPost } from '../src/scene/post.js';
import { spawnFoe, setFoeAiming, setGrabberLatched, spawnRock, setRockDanger, spawnShards } from '../src/scene/entities.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => q.has(k) ? Number(q.get(k)) : d;
const what = q.get('what') || 'ship';

initScene(document.body);
buildSky(); buildShip(); buildCockpit(); buildPost();
setCabinView(false);
setExteriorVisible(true);

/** Do something with the dice loaded, so the same picture is taken every time. */
function fixed(roll, fn) {
  const real = Math.random;
  Math.random = typeof roll === 'function' ? roll : () => roll;
  try { return fn(); } finally { Math.random = real; }
}

/** A chunk of ore: `v` says which of its shapes, 0 to 1. */
function showRock(ore, v, x) {
  const rock = fixed(Math.min(0.999, v), () => spawnRock(x, 0, 0, ore));
  rock.scale.setScalar(num('size', 1.35));
  rock.rotation.set(0.35, num('turn', 0) * Math.PI / 180 + v * 5, 0.2);
  if (q.get('danger')) setRockDanger(rock, true);
}

let look = new THREE.Vector3(0, 0.6, 0);
if (what === 'ores' || ORE_KEYS.includes(what)) {
  shipGroup.visible = false;
  look.set(0, 0, 0);
  const n = what === 'ores' ? 3 : num('n', 1), gap = num('gap', 3.6);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * gap;
    const ore = what === 'ores' ? ORE_KEYS[i] : what;
    if (q.get('bits')) {
      let s = 7;
      // Thrown out from the middle, held still, and big enough to look at.
      fixed(() => (s = (s * 16807) % 2147483647) / 2147483647, () => spawnShards(new THREE.Vector3(x, 0, 0), ore, 3, 12, 0.6));
    } else showRock(ore, n > 1 && what !== 'ores' ? (i + 0.5) / n : num('v', 0.1), x);
  }
} else if (what !== 'ship') {
  shipGroup.visible = false;
  const foe = spawnFoe(what);
  foe.position.set(0, 0, 0);
  foe.rotation.set(0, 0, 0);
  if (q.get('aim')) setFoeAiming(foe, true);
  if (q.get('latch')) setGrabberLatched(foe, true);
  look.set(0, 0, 0);
}
look.set(num('x', look.x), num('y', look.y), num('z', look.z));

const yaw = num('yaw', 35) * Math.PI / 180, pitch = num('pitch', 12) * Math.PI / 180;
const dist = num('dist', what === 'ship' ? 11 : what === 'barge' ? 32 : what === 'ores' ? 11 : 7);
let last = performance.now(), frames = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const way = num('way', 0.6);
  spinProps(dt, way * 20);
  setThrust(way, now / 1000);
  camera.position.set(
    look.x + Math.sin(yaw) * Math.cos(pitch) * dist,
    look.y + Math.sin(pitch) * dist,
    look.z + Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.fov = num('fov', 45);
  camera.updateProjectionMatrix();
  camera.lookAt(look);
  updateSky(dt, false, 0);
  renderer.render(scene, camera);
  window.SHOT = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  renderPost();
  if (++frames === 12) window.READY = true;
});
