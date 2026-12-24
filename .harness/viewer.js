/*
 * The real models, in the real light, from any side.
 *
 * Built from the game's own modules, so what it shows is what the game draws.
 * `npm run shots` photographs a fixed set of views with it. By hand, run
 * `npm run dev` and open /.harness/viewer.html?what=ship&yaw=40&pitch=10&dist=12
 *
 *   what    ship | stinger | grabber | barge | station | ferrite | cobalt | aetherite | ores | cabin | fx
 *   yaw     degrees round from dead astern, pitch above it, dist away
 *   way     throttle, 0 to 1      aim=1 a stinger winding up, latch=1 a grabber on
 *   fx      kind=foeDie: a burst, seen at each of at=0.05,0.2,0.6 seconds, side by side
 *   barge   out=02: those of its engines shot out. cargo=3: only that many chunks left
 *   v       which chunk of an ore, 0 to 1, and turn, degrees it is turned round
 *   n       that many different ones in a row, danger=1 lit up, bits=1 broken up
 *   ores    is one of each, side by side
 *   cabin   from the pilot's eye: yaw is where they look, positive to the left, and
 *           pitch up. dist leans back from there, x y z move the eye. hull=0.3 is
 *           how much hull is left, work=1 lights the benches, name=Vaneport a course for
 *           there and course=none open sky
 *   station yaw 0 is the side she arrives on. name=Kettle Bay, t is the moment in
 *           seconds, moor=1 puts the lines across, off=1 hides it to count what it costs.
 *           at=150 flies up to it from that far out in the player's own view, given as
 *           view=chase, close or cockpit, and view=moored is the arrival screen's.
 *           Past 404 it is the far shape that is seen, out to 1390.
 *           from=90 comes at it from the east instead, up=80 from above. yaw goes with her.
 */
import * as THREE from 'three';
import { initScene, renderer, scene, camera, bounceLight } from '../src/scene/setup.js';
import { buildSky, updateSky } from '../src/scene/sky.js';
import { buildShip, shipGroup, spinProps, setHelm, moveFlaps, setThrust, setExteriorVisible } from '../src/scene/ship.js';
import { buildCockpit, setCabinView, updateCockpit } from '../src/scene/cockpit.js';
import { DOCK, ORE, ORE_KEYS, CAMERA, FX } from '../src/data.js';
import { S } from '../src/state.js';
import { buildPost, renderPost } from '../src/scene/post.js';
import * as entities from '../src/scene/entities.js';
import { spawnFoe, killBargePod, takeBargeCargo, setFoeAiming, setGrabberLatched, spawnRock, setRockDanger, spawnShards } from '../src/scene/entities.js';
import { buildStation, updateStation, station } from '../src/scene/station.js';
import { setView, updateFlightCamera, updateIdleCamera } from '../src/scene/camera.js';
import { startLeg, currentLeg } from '../src/flight/leg.js';
import { shipPos, faceShip } from '../src/flight/pose.js';
import { berthOf } from '../src/flight/places.js';
import { flyShip, idleFloat } from '../src/scene/ship.js';
import { emit } from '../src/bus.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => q.has(k) ? Number(q.get(k)) : d;
const what = q.get('what') || 'ship';

initScene(document.body);
buildSky(); buildShip(); buildCockpit(); buildPost();
const inside = what === 'cabin';
setCabinView(inside);
bounceLight(inside ? 1 : 0);
setExteriorVisible(!inside);
if (inside) {
  S.hull = S.hullMax * num('hull', 1);
  S.hold = 24;
  S.ore.ferrite = num('ore', 5); S.ore.cobalt = num('ore', 3); S.ore.aetherite = num('ore', 4);
  S.mode = q.get('work') ? 'flight' : 'dock';
}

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
  if (q.get('danger')) {
    setRockDanger(rock, true);
    for (const m of [].concat(rock.material)) m.emissiveIntensity = num('danger', 1);
  }
}

/** What each burst was before there was scene/fx.js, for the picture of before. */
function oldBurst(kind, pos, ore, sec) {
  const col = ORE[ore].col;
  const [c, n] = { foeDie: [0xff8a5c, 26], podDie: [0xff8a5c, 26], bargeDie: [0xff8a5c, 40], foeHit: [0xbdf5d8, 8], clang: [0xffd9a0, 8],
    boltHit: [0xff6a9a, 10], ram: [0xff8a5c, 20], rockCrash: [col, 14], rockBreak: [col, 22], rockHit: [0xe8c27a, 8], beamChip: [col, 3] }[kind];
  let s = 7;
  const p = fixed(() => (s = (s * 16807) % 2147483647) / 2147483647, () => entities.puff(pos, c, n));
  const a = p.geometry.attributes.position.array;
  for (let i = 0; i < n * 3; i++) a[i] += p.userData.vel[i] * sec;
  p.material.opacity = Math.max(0, 1 - sec / 0.7);
}

let look = new THREE.Vector3(0, 0.6, 0);
const seat = q.get('view'), moment = num('t', 1.3);
if (what === 'station') {
  // By the game's own road: a trip is started from there, she is taken a long
  // way off, and then put where she would be as she comes in.
  buildStation();
  S.at = q.get('name') || 'Stormhook';
  S.course = null;
  startLeg();
  S.mode = 'flight';
  const leg = currentLeg(), from = num('from', 180) * Math.PI / 180;
  // `at` is measured to the dock itself, which stands beyond the berth.
  const off = num('at', num('dist', 75)) - DOCK.holdOff;
  const put = gap => {
    // Never on the berth itself: which side she is on is what turns the dock.
    shipPos.set(Math.sin(from) * gap, num('up', 0), -Math.cos(from) * gap);
    leg.nearGap = shipPos.length();
    updateStation(moment);
  };
  put(DOCK.approachDistance + 60);
  put(Math.max(20, off));
  put(off);
  faceShip(from + Math.PI);
  if (seat === 'moored' || q.get('moor')) {
    emit('leg:end', { station: S.at });
    S.mode = 'arrival';
    updateStation(moment);
  }
  if (q.get('off')) station.visible = false;
  shipGroup.visible = !!seat || q.has('moor');
  // Too far off for the real one: scene/faroff.js has it, at the same place.
  if (station.visible) look.copy(station.position);
  else look.set(Math.sin(from), 0, -Math.cos(from)).multiplyScalar(-DOCK.holdOff);
  if (seat && seat !== 'moored') setView(seat);
  if (seat === 'cockpit') setExteriorVisible(false);
} else if (what === 'ores' || ORE_KEYS.includes(what)) {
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
} else if (what === 'fx') {
  shipGroup.visible = false;
  look.set(0, 0, 0);
  const at = (q.get('at') || '0.05,0.2,0.5,1,1.8').split(',').map(Number), gap = num('gap', 12);
  const ore = q.get('ore') || 'ferrite', dir = q.get('dir') ? new THREE.Vector3(0, 0.3, 1).normalize() : undefined;
  const fx = await import('../src/scene/fx.js').catch(() => null);
  if (fx) { fx.buildFx(); fx.stepFx(9); }
  at.forEach((sec, i) => {
    const pos = new THREE.Vector3((i - (at.length - 1) / 2) * gap, 0, 0);
    if (q.get('foe') && sec < 0.02) { spawnFoe(q.get('foe')).position.copy(pos); }
    if (fx) {
      const kind = q.get('kind'), how = { colour: kind === 'boltHit' ? 0xff6a9a : ORE[ore].col, stone: FX.dust[ore], dir, size: num('size', 1), delay: -sec };
      if (kind === 'bargeDie') {
        for (const [when, along, size] of FX.bargeBangs) {
          fx.burst(kind, pos.clone().add(new THREE.Vector3(along * FX.bargeBangReach, 0, 0)), { delay: when - sec, size });
        }
      } else fx.burst(kind, pos, how);
      fx.stepFx(1e-4);
    }
    else oldBurst(q.get('kind'), pos, ore, sec);
  });
} else if (what !== 'ship' && !inside) {
  shipGroup.visible = false;
  // A barge picks its cargo with the dice, so load them: the same heap every time.
  let s = 7;
  const foe = what === 'barge' ? fixed(() => (s = (s * 16807) % 2147483647) / 2147483647, () => spawnFoe(what)) : spawnFoe(what);
  if (what === 'barge') {
    for (const k of q.get('out') || '') { foe.userData.podsLeft--; killBargePod(foe, Number(k)); }
    while (foe.userData.cargo > num('cargo', 99)) takeBargeCargo(foe);
  }
  foe.position.set(0, 0, 0);
  foe.rotation.set(0, 0, 0);
  if (q.get('aim')) setFoeAiming(foe, true);
  if (q.get('latch')) setGrabberLatched(foe, true);
  look.set(0, 0, 0);
}
if (what === 'station') look.add(new THREE.Vector3(num('x', 0), num('y', 8), num('z', 0)));
else look.set(num('x', look.x), num('y', look.y), num('z', look.z));

const yaw = num('yaw', what === 'cabin' ? 0 : 35) * Math.PI / 180 + (what === 'station' && S.mode === 'flight' ? Math.PI - num('from', 180) * Math.PI / 180 : 0), pitch = num('pitch', what === 'cabin' ? 0 : 12) * Math.PI / 180;
const dist = num('dist', what === 'ship' ? 11 : what === 'barge' ? 32 : what === 'ores' ? 11 : what === 'fx' ? 55 : what === 'station' ? 75 : 7);
// A trip part way flown, for the instruments to read.
const bound = q.get('course') !== 'none' ? q.get('name') || 'Vaneport' : null;
const trip = { t: 20, course: bound, dest: bound ? berthOf(bound) : null, toGo: bound ? 1400 : Infinity,
  startToGo: bound ? 2600 : 0, near: 'Kettle Bay', nearGap: 870 };
let last = performance.now(), frames = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const way = num('way', 0.6);
  spinProps(dt, way * 20);
  setHelm(num('ax', 0), num('ay', 0));
  moveFlaps(1);
  setThrust(way, now / 1000);
  camera.position.set(
    look.x + Math.sin(yaw) * Math.cos(pitch) * dist,
    look.y + Math.sin(pitch) * dist,
    look.z + Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.fov = num('fov', inside ? CAMERA.cockpit.fov : 45);
  if (inside) {
    const E = CAMERA.cockpit.offset, back = num('dist', 0);
    camera.position.set(
      E.x + num('x', 0) + Math.sin(yaw) * Math.cos(pitch) * back,
      E.y + num('y', 0) - Math.sin(pitch) * back,
      E.z + num('z', 0) + Math.cos(yaw) * Math.cos(pitch) * back);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    updateCockpit(now / 1000, trip, 0, 0.7);
  } else camera.lookAt(look);
  if (what === 'station') {
    if (!q.get('off')) updateStation(moment);
    if (seat === 'moored') { idleFloat(moment); updateIdleCamera(moment); }
    // Ten seconds at once, so whatever eases into its place is in it.
    else if (seat) { flyShip(0, 0, moment); updateFlightCamera(10, moment, 0, 0, { yaw: 0, pitch: 0, orbitYaw: 0, orbitPitch: 0 }, 0); }
  }
  camera.updateProjectionMatrix();
  updateSky(dt, false, 0);
  renderer.render(scene, camera);
  window.SHOT = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  renderPost();
  if (++frames === 12) window.READY = true;
});
