/*
 * The sky, checked outside a browser.
 *
 * Everything here is about whether the atmosphere behaves like a place. The
 * look of it can only be judged on a screen, and nothing in this file compiles
 * a shader, so a typo in GLSL is invisible to it. But the things that make the
 * sky READ as a place are all arithmetic: cloud that is the same cloud every
 * time, decks that sit at heights, weather that stays stocked however far she
 * flies, a backdrop that never takes her heading, and nothing that gets in the
 * way of the game. Every one of those is checked here.
 */
import { installCanvas2D } from './canvas2d.js';
installCanvas2D();

const Sky = await import('./sky.bundle.mjs');
const { THREE, scene, P, D, buildSky, updateSky, skyDebug } = Sky;

let fails = 0;
const ok = (name, cond, extra) => {
  if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};

/*
 * The sky hangs on the EYE, so a check that moves the ship without moving the
 * camera is not simulating flight, it is simulating the ship leaving the
 * camera behind. In the air the two travel together, so `place` moves both.
 */
const cam = Sky.camera;
const place = (x, y, z) => { P.shipPos.set(x, y, z); cam.position.set(x, y, z); };
const eye = () => cam.position;
/** Step with no time passing, so the wind does not move the weather. */
const settle = () => updateSky(0, true, 1);

// The headless scene has no fog of its own. Give it the game's, so the check
// can see what the sky does to it.
scene.fog = new THREE.FogExp2(D.SKY.fogColour, D.SKY.fogDensity);

// Count every disposal from here on. A pooled sky throws nothing away.
let disposals = 0;
for (const cls of [THREE.BufferGeometry, THREE.Material, THREE.Texture]) {
  const real = cls.prototype.dispose;
  cls.prototype.dispose = function () { disposals++; return real.apply(this, arguments); };
}

/* ---- it builds at all ---- */
let threw = null;
try { buildSky(); } catch (e) { threw = e; }
ok('the sky builds headlessly', threw === null, threw ? threw.stack : '');
if (threw) { console.log('\n1 SKY CHECK(S) FAILED'); process.exit(1); }

const dbg = () => skyDebug();
const F = () => dbg().formations;
const STRIDE = F().stride;

/** Every puff in a layer as a sorted list of strings, order and all ignored. */
const canon = layer => {
  const out = [];
  for (let i = 0; i < layer.count; i++) {
    out.push(Array.from(layer.array.subarray(i * STRIDE, i * STRIDE + STRIDE)).join(','));
  }
  return out.sort();
};

/* ---- the far distance ---- */
{
  const { giant, backdrop } = dbg();
  ok('there is a banded dome', !!giant && giant.material.uniforms.map.value != null);
  ok('and it is the size the data says', giant.geometry.parameters.radius === D.SKY.domeRadius);
  ok('three\'s fog still has the shape the splice expects', dbg().fogAnchorsPresent);
  ok('and it was given a direction', dbg().fogDirected);

  P.resetPose();
  P.turnShip(1.1, 0.4);
  place(120, -30, -900);
  settle();
  ok('the backdrop sits on the eye', backdrop.position.distanceTo(eye()) < 1e-6);
  const q = backdrop.quaternion;
  ok('and never takes her heading, so turning changes the view',
    Math.abs(q.x) < 1e-6 && Math.abs(q.y) < 1e-6 && Math.abs(q.z) < 1e-6);
  ok('the dome is not spun, so its storms stay on their bearings', D.SKY.spinRate === 0);

  /*
   * At the dock the moored scene is staged at the world origin while the
   * flight pose is left wherever the last leg finished. Centred on the ship
   * the dome went with it and the arrival screen came up black.
   */
  P.resetPose();
  P.shipPos.set(0, 0, -2656);
  cam.position.set(0, D.CAMERA.idle.height, D.CAMERA.idle.distance);
  updateSky(0, false, 0);
  ok('the backdrop follows the eye, not the hull',
    backdrop.position.distanceTo(eye()) < 1e-6);
}

/* ---- the decks sit at heights ---- */
{
  const d = dbg();
  const gap = D.SKY.cloudLayerGap, off = D.SKY.deckOffset;
  P.resetPose(); place(0, 0, 0); settle();
  const [floor, roof] = dbg().decks;
  ok('there is a deck under her and one over her', roof === floor + 1
    && d.deckHeight(floor) <= 0 && d.deckHeight(roof) > 0,
    `floor at ${d.deckHeight(floor)}, roof at ${d.deckHeight(roof)}`);
  ok('every deck is at the offset plus a whole number of gaps',
    [-3, -1, 0, 1, 2, 7].every(k => d.deckHeight(k) === off + k * gap));

  place(0, gap, 0); settle();
  ok('climbing one gap moves the pair up one deck', dbg().decks[0] === floor + 1,
    `${floor} -> ${dbg().decks[0]}`);

  // Height nought is where the buoy and the dock both are, and the idle
  // camera is a few units above it. None of them may be inside a deck.
  const clearOf = y => Math.min(...[floor - 1, floor, roof].map(k => Math.abs(y - d.deckHeight(k))));
  // Clear of the deck's own depth, and far enough off that the sheet under
  // her is not being thinned away as if she were about to fly through it.
  ok('the buoy and the dock are in clear air, not inside a deck',
    clearOf(0) > Math.max(D.SKY.deck.thickness, D.SKY.deck.nearFade),
    `${clearOf(0)} from the nearest deck`);
  ok('so is the camera on the deck screen',
    clearOf(D.CAMERA.idle.height) > D.SKY.deck.thickness);
  ok('a level run from the buoy to the dock crosses no deck',
    d.deckBelow(0) === floor);
}

/* ---- cloud is the SAME cloud, every time ---- */
{
  P.resetPose(); place(300, 20, -700); settle();
  const here = canon(F().local);
  const giantsHere = canon(F().giants);
  ok('there is cloud around her', here.length > 200, `${here.length} puffs`);
  ok('and storm heads on the horizon', giantsHere.length > 50, `${giantsHere.length} puffs`);

  // A second, entirely separate copy of the whole sky.
  const Other = await import('./sky.bundle.mjs?again');
  Other.scene.fog = new Other.THREE.FogExp2(D.SKY.fogColour, D.SKY.fogDensity);
  Other.buildSky();
  Other.P.shipPos.set(300, 20, -700); Other.camera.position.set(300, 20, -700);
  Other.updateSky(0, true, 1);
  const there = canon(Other.skyDebug().formations.local);
  ok('two skies built from the same seed are the same sky',
    here.length === there.length && here.every((p, i) => p === there[i]));

  // Away, a long way, and back.
  place(9000, 400, 5000); settle();
  const away = canon(F().local);
  place(300, 20, -700); settle();
  const back = canon(F().local);
  ok('somewhere else has different cloud', away.join('|') !== here.join('|'));
  ok('and coming back finds the same cloud she left',
    back.length === here.length && back.every((p, i) => p === here[i]));
  ok('and the same storm heads',
    canon(F().giants).every((p, i) => p === giantsHere[i]));
}

/* ---- cloud is a PLACE: flying must not carry it along ---- */
{
  // Started in the middle of a cell. The origin is the corner of four.
  const mid = D.SKY.cell * 0.5;
  P.resetPose(); place(mid, 0, mid); settle();
  const before = canon(F().local);
  const array = F().local.array, buffer = F().local.buffer;

  // A short hop, well inside one cell: nothing at all should be rewritten.
  place(mid + 3, 0, mid - 4); settle();
  const after = canon(F().local);
  ok('within a cell nothing in the sky is touched',
    after.length === before.length && after.every((p, i) => p === before[i]));

  // Across several cells. Everything that was near her and still is must be
  // exactly where it was: same puff, same coordinates, to the last bit.
  const reach = D.SKY.tiers.full.range - 3 * D.SKY.cell;
  const nearBoth = (s, ex, ez) => {
    const v = s.split(',').map(Number);
    return Math.hypot(v[0] - mid, v[2] - mid) < reach && Math.hypot(v[0] - ex, v[2] - ez) < reach;
  };
  place(D.SKY.cell * 2.9, 0, -D.SKY.cell * 1.2); settle();
  const moved = new Set(canon(F().local));
  const kept = before.filter(s => nearBoth(s, eye().x, eye().z));
  const lost = kept.filter(s => !moved.has(s));
  ok('cloud stays where it is while she flies past it', kept.length > 50 && lost.length === 0,
    `${lost.length} of ${kept.length} moved`);

  ok('and the buffers are the same buffers, rewritten in place',
    F().local.array === array && F().local.buffer === buffer);
}

/* ---- the weather stays stocked over a whole leg, and at a jump ---- */
{
  P.resetPose(); place(0, 0, 0); settle();
  const half = D.SKY.tiers.full.range * 0.5;
  const countNear = () => {
    const L = F().local, drift = dbg().drift;
    let n = 0;
    for (let i = 0; i < L.count; i++) {
      const x = L.array[i * STRIDE] + drift.x, z = L.array[i * STRIDE + 2] + drift.y;
      if (Math.hypot(x - eye().x, z - eye().z) < half) n++;
    }
    return n;
  };
  let thinnest = 1e9, dropped = 0;
  for (let i = 0; i < 6000; i++) {
    P.advanceShip(0.57);
    cam.position.copy(P.shipPos);
    updateSky(1 / 60, true, 1);
    if (i % 100 === 0) {
      thinnest = Math.min(thinnest, countNear());
      dropped = Math.max(dropped, F().local.dropped, F().giants.dropped);
    }
  }
  ok('the sky stays stocked for a whole leg of flying', thinnest > 60,
    `thinnest sample ${thinnest} puffs within ${half}`);
  ok('and the budget is never overrun', dropped === 0, `${dropped} dropped`);

  place(0, 0, -40000); updateSky(1 / 60, true, 1);
  ok('a ship PUT somewhere new has weather round her at once', countNear() > 60,
    `${countNear()} puffs`);
}

/* ---- motes: a box round the eye, fixed to the world ---- */
{
  const d = dbg();
  const box = D.SKY.motes.box, n = d.moteCount();
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const worst = () => {
    let m = 0;
    for (let i = 0; i < n; i++) {
      d.moteOffset(i, v);
      m = Math.max(m, Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
    }
    return m;
  };
  P.resetPose(); place(0, 0, 0); settle();
  ok('there are motes', n > 100, `${n}`);
  ok('every mote is inside the box round the eye', worst() <= box / 2 + 1e-3, `${worst().toFixed(2)}`);
  place(100000.25, -31000.5, 73000.75); settle();
  ok('and still is a hundred kilometres out', worst() <= box / 2 + 1e-3, `${worst().toFixed(2)}`);

  // Fly half a unit north. A mote fixed in the world moves half a unit south
  // in her view, unless it has just wrapped round the box.
  const was = [];
  for (let i = 0; i < n; i++) was.push(d.moteOffset(i, new THREE.Vector3()));
  place(100000.25, -31000.5, 73000.25); settle();
  let held = 0, wrapped = 0;
  for (let i = 0; i < n; i++) {
    d.moteOffset(i, w);
    const dz = w.z - was[i].z;
    if (Math.abs(dz - 0.5) < 0.02 && Math.abs(w.x - was[i].x) < 0.02) held++;
    else if (Math.abs(Math.abs(dz) - (box - 0.5)) < 0.02) wrapped++;
  }
  ok('motes hang in the world while she flies through them', held + wrapped === n,
    `${held} held, ${wrapped} wrapped, of ${n}`);
}

/* ---- being in cloud, and the game not noticing ---- */
{
  const d = dbg();
  P.resetPose(); place(0, 0, 0); settle();
  ok('at the buoy she is in clear air', dbg().veil === 0, `veil ${dbg().veil}`);
  cam.position.set(0, D.CAMERA.idle.height, D.CAMERA.idle.distance); updateSky(0, false, 0);
  ok('and so is the camera on the deck screen', dbg().veil === 0, `veil ${dbg().veil}`);

  // Find a piece of deck that is solid cloud, well away from the buoy, and
  // sit the eye in the middle of it.
  let spot = null;
  for (let x = 2000; x < 9000 && !spot; x += 90) {
    if (d.deckCover(x - d.drift.x, 3000 - d.drift.y, 0) > 0.95) spot = x;
  }
  ok('there is solid deck to be found', spot !== null);
  place(spot, d.deckHeight(0), 3000); settle();
  ok('inside a deck the cloud closes in', dbg().veil > 0.9, `veil ${dbg().veil.toFixed(2)}`);
  ok('the wash sits at the range cloud thins to, never nearer',
    dbg().veilShell.geometry.parameters.radius === D.SKY.puff.clearRange);
  ok('and the fog is exactly as thick as it ever was',
    scene.fog.density === D.SKY.fogDensity, `${scene.fog.density}`);
  ok('only its colour has moved',
    scene.fog.color.getHex() !== new THREE.Color(D.SKY.fogColour).getHex());

  ok('cloud thins before it can hide a rock or a stinger',
    D.SKY.puff.clearRange > D.ROCKS.warnRange && D.SKY.puff.clearRange > D.FOES.stinger.fireFromRange
    && D.SKY.puff.clearAlpha < 0.35,
    `clear ${D.SKY.puff.clearRange} vs rock ${D.ROCKS.warnRange}, stinger ${D.FOES.stinger.fireFromRange}`);

  // The same solid deck, but drifted over the buoy: kept clear.
  ok('no cloud is allowed at the buoy', d.keepClear(0, 0, 0, 0) === 0);
  ok('or within its radius, even for a big puff',
    d.keepClear(D.SKY.keepClear.buoy * 0.5, 0, 0, 100) === 0);
  ok('and all of it is allowed a long way off', d.keepClear(4000, 0, 4000, 0) === 1);
  ok('the dock\'s clearing covers its whole approach',
    D.SKY.keepClear.dock > D.DOCK.approachDistance);
}

/* ---- the shaders, as far as arithmetic can read them ---- */
{
  /*
   * Nothing here can compile GLSL. What it can do is catch the two slips that
   * are easy to make and silent until a browser opens: a chunk included by a
   * name three does not have, and a uniform a shader declares that the
   * material was never given, which reads as zero and draws nothing.
   */
  const builtin = new Set(['viewMatrix', 'modelMatrix', 'modelViewMatrix', 'projectionMatrix',
    'normalMatrix', 'cameraPosition', 'isOrthographic', 'toneMappingExposure']);
  const problems = [];
  let shaders = 0;
  scene.traverse(o => {
    const m = o.material;
    if (!m || !m.isShaderMaterial) return;
    shaders++;
    const src = m.vertexShader + '\n' + m.fragmentShader;
    for (const inc of src.matchAll(/#include\s+<([\w]+)>/g)) {
      if (!(inc[1] in THREE.ShaderChunk)) problems.push(`${m.name}: no chunk <${inc[1]}>`);
    }
    for (const u of src.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)) {
      if (!builtin.has(u[1]) && !(u[1] in m.uniforms)) problems.push(`${m.name}: uniform ${u[1]} never set`);
    }
    for (const name in m.uniforms) {
      const val = m.uniforms[name].value;
      if (val === undefined || (typeof val === 'number' && !Number.isFinite(val))) {
        problems.push(`${m.name}: uniform ${name} is ${val}`);
      }
    }
  });
  ok('the sky is drawn by shaders this check can see', shaders >= 5, `${shaders} materials`);
  ok('every chunk they include exists and every uniform they declare is set',
    problems.length === 0, problems.join('; '));
}

ok('nothing in the sky was ever thrown away', disposals === 0, `${disposals} disposals`);

console.log(fails === 0 ? '\nSKY OK' : `\n${fails} SKY CHECK(S) FAILED`);
process.exit(fails ? 1 : 0);
