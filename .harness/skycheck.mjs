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
const { THREE, scene, P, D, origin, setOrigin, buildSky, updateSky, skyDebug, setWeather, setRivers } = Sky;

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
  ok('there is a dome, and it has the noise its ceiling is read from',
    !!giant && giant.material.uniforms.uNoise.value != null);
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

/* ---- the world is flat ---- */
{
  // How far under the eye line a floor's edge is, and how far that bows from
  // the middle of a 1080 line screen to its side. It used to bow by 64.
  const lens = 540 / Math.tan(D.CAMERA.chase.fov * Math.PI / 360);
  const drop = -D.SKY.deckOffset / D.SKY.deck.radius;
  const bow = lens * drop * (Math.hypot(1, 960 / lens) - 1);
  ok('the horizon is straight, to a pixel', bow < 1, `${bow.toFixed(2)} px`);
  ok('and as near level as a real one', drop * 180 / Math.PI < 0.15,
    `${(drop * 180 / Math.PI).toFixed(2)} degrees down`);
  ok('the lens sees all the way to it', D.CAMERA.far > D.SKY.deck.radius);
  let bent = 0;
  scene.traverse(o => { if (o.material && /skyCurve/.test(o.material.vertexShader || '')) bent++; });
  ok('nothing in the sky is bent on its way to the screen', bent === 0);
}

/* ---- the weather belongs to the planet ---- */
{
  const berth = n => D.PLACES[n];
  const uniformsAt = () => {
    const s = dbg().shared, d = dbg();
    return [eye().x - s.uShift.value.x, eye().y - s.uShift.value.y, eye().z - s.uShift.value.z,
      eye().x - s.uStill.value.x, eye().z - s.uStill.value.z, d.decks[0], d.veil,
      s.uHazeOut.value.getHex(), s.uTint.value.getHex()];
  };
  let worst = 0, same = true, decksSame = true;
  for (const n of D.STATIONS) {
    const b = berth(n);
    // The last of the trip in, with the scene's zero still at the berth left.
    setOrigin(D.START.at);
    place(b.x - origin.x + 12, b.y - origin.y + 4, b.z - origin.z + 30); settle();
    const near = canon(F().local), far = canon(F().far), heads = canon(F().giants), was = uniformsAt();
    const floorY = scene.children.filter(o => o.material && o.material.name === 'SkyDeck')
      .map(o => o.material.uniforms.uDeckY.value - eye().y);
    // Moored: the same place, but it is the scene's zero now.
    setOrigin(n);
    place(12, 4, 30); settle();
    const now = uniformsAt();
    for (let i = 0; i < now.length; i++) worst = Math.max(worst, Math.abs(now[i] - was[i]));
    same = same && canon(F().local).join() === near.join() && canon(F().far).join() === far.join()
      && canon(F().giants).join() === heads.join();
    decksSame = decksSame && scene.children.filter(o => o.material && o.material.name === 'SkyDeck')
      .every((o, i) => Math.abs(o.material.uniforms.uDeckY.value - eye().y - floorY[i]) < 1e-6);
  }
  ok('mooring at any of the seven moves no weather', same && worst < 1e-6, `worst ${worst}`);
  ok('and no deck', decksSame);

  // Every berth is in clear air, between decks and with no cloud on it.
  let tight = Infinity, wet = 0;
  for (const n of D.STATIONS) {
    setOrigin(n); place(0, 0, 0); settle();
    const y = berth(n).y, k = dbg().deckBelow(y);
    tight = Math.min(tight, y - dbg().deckHeight(k), dbg().deckHeight(k + 1) - y);
    wet = Math.max(wet, dbg().veil);
  }
  ok('every berth is in clear air between two decks', wet === 0
    && tight > Math.max(D.SKY.deck.thickness, D.SKY.deck.nearFade), `${tight} from a deck at the nearest`);
  setOrigin(D.START.at);

  // Two docks are kept clear at a time. Handing one over must show nothing,
  // so nowhere may a third be near enough to have any clearing at all.
  let third = Infinity;
  const all = D.STATIONS.map(berth);
  for (let x = -4500; x <= 5500; x += 50) for (let z = -6500; z <= 3500; z += 50) for (let y = -600; y <= 900; y += 300) {
    let a = Infinity, b = Infinity, c = Infinity;
    for (const p of all) {
      const g = Math.hypot(x - p.x, y - p.y, z - p.z);
      if (g < a) { c = b; b = a; a = g; } else if (g < b) { c = b; b = g; } else if (g < c) c = g;
    }
    third = Math.min(third, c);
  }
  ok('a clearing is shut before it is handed to another dock', third > D.SKY.keepClear.gone + 30,
    `third dock never nearer than ${third.toFixed(0)}, shut by ${D.SKY.keepClear.gone}`);
  ok('and wide open well before the dock is in sight', D.SKY.keepClear.whole > D.DOCK.approachDistance * 2);

  // Every storm head stands well off every station, wherever she looks from.
  let close = Infinity;
  for (const n of D.STATIONS) {
    const b = berth(n);
    setOrigin(n); place(0, 0, 0); settle();
    const L = F().giants;
    for (let i = 0; i < L.count; i++) {
      close = Math.min(close, Math.hypot(L.array[i * STRIDE] - b.x, L.array[i * STRIDE + 2] - b.z));
    }
  }
  ok('no storm head stands over a station', close > 2500, `nearest puff ${close.toFixed(0)}`);
  setOrigin(D.START.at);
}

/* ---- going up and down: nothing taken away while it can be seen ---- */
{
  const d = dbg(), gap = D.SKY.cloudLayerGap;
  // What a sheet or a cloud on a deck shows at, the shaders' own sums.
  const sheets = () => {
    const m = new Map();
    scene.children.filter(o => o.material && o.material.name === 'SkyDeck')
      .forEach((o, i) => m.set(dbg().decks[i], o.material.uniforms.uCover.value.z));
    return m;
  };
  const cloudOn = layer => {
    const m = new Map();
    for (let i = 0; i < layer.count; i++) {
      const y = layer.array[i * STRIDE + 9];
      const u = layer.mesh.material.uniforms.uDecks.value, below = eye().y + origin.y - y;
      let t = Math.max(0, Math.min(1, (Math.abs(below) - u.x) / (u.y - u.x)));
      let w = 1 - t * t * (3 - 2 * t);
      if (layer === F().far) {
        t = Math.max(0, Math.min(1, (below + D.SKY.far.riseFrom) / (D.SKY.far.riseFrom - D.SKY.far.riseTo)));
        w *= t * t * (3 - 2 * t);
      }
      m.set(y, w);
    }
    return m;
  };
  const jump = (a, b) => {
    let j = 0;
    for (const k of new Set([...a.keys(), ...b.keys()])) j = Math.max(j, Math.abs((a.get(k) || 0) - (b.get(k) || 0)));
    return j;
  };
  P.resetPose(); place(1700, -700, -900); settle();
  let was = [sheets(), cloudOn(F().local), cloudOn(F().far)], worst = [0, 0, 0], dropped = 0;
  for (let y = -699; y < 1000; y += 1) {
    place(1700, y, -900); settle();
    const now = [sheets(), cloudOn(F().local), cloudOn(F().far)];
    for (let i = 0; i < 3; i++) worst[i] = Math.max(worst[i], jump(was[i], now[i]));
    was = now;
    dropped = Math.max(dropped, F().local.dropped, F().far.dropped, F().giants.dropped);
  }
  ok('climbing through six decks nothing jumps by more than a thirtieth',
    Math.max(...worst) < 1 / 30, worst.map(w => w.toFixed(3)).join(' '));
  ok('and the budget holds with three decks dressed', dropped === 0, `${dropped} dropped`);
  ok('the deep is darker than the heights', (() => {
    const lum = y => { const f = new THREE.Color(), t = new THREE.Color(); d.airAt(0, y, 0, f, t); return f.r + f.g + f.b; };
    return lum(-900) < lum(-300) && lum(-300) < lum(0) && lum(0) < lum(600) && lum(600) < lum(1500);
  })());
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

  // Height nought is where the first berth is, and the idle camera is a few
  // units above it. Neither may be inside a deck.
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
  ok('cloud stays where it is while she flies past it', kept.length > 30 && lost.length === 0,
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
      const x = L.array[i * STRIDE] + drift.x - origin.x, z = L.array[i * STRIDE + 2] + drift.y - origin.z;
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
      dropped = Math.max(dropped, F().local.dropped, F().far.dropped, F().giants.dropped);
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
  place(0, 0, 0); settle();
  ok('no cloud is allowed at the buoy', d.keepClear(0, 0, 0, 0) === 0);
  ok('or within its radius, even for a big puff',
    d.keepClear(D.SKY.keepClear.dock * 0.5, 0, 0, 40) === 0);
  ok('and all of it is allowed a long way off', d.keepClear(4000, 0, 4000, 0) === 1);
  ok('the dock\'s clearing covers its whole approach',
    D.SKY.keepClear.dock > D.DOCK.approachDistance);
}

/* ---- a cloud is lit as one heap, out of ragged puffs ---- */
{
  P.resetPose(); place(300, 20, -700); settle();
  // Every puff knows where it sits in its heap. Far outside it, it would be
  // lit as something else's edge.
  let far = 0, bad = 0;
  for (const L of [F().local, F().far, F().giants]) {
    for (let i = 0; i < L.count; i++) {
      const o = i * STRIDE, r = Math.hypot(L.array[o + 4], L.array[o + 5], L.array[o + 6]);
      if (!Number.isFinite(r) || !(L.array[o + 7] > 0) || !(L.array[o + 8] > 0)) bad++;
      far = Math.max(far, r);
    }
  }
  ok('every puff sits in the heap it is lit as part of', bad === 0 && far < 2.6, `furthest out ${far.toFixed(2)}`);

  // A wisp must hang together. Strung out in separate clumps it was taken
  // for a string of ore.
  let wisps = 0, gap = 0;
  const L = F().local;
  for (let i = 0; i < L.count; i++) {
    const o = i * STRIDE;
    if (L.array[o + 8] < 0.03) continue;
    wisps++;
    let next = Infinity;
    for (let j = Math.max(0, i - 12); j < Math.min(L.count, i + 13); j++) {
      const p = j * STRIDE;
      if (j === i || L.array[p + 8] < 0.03) continue;
      next = Math.min(next, Math.hypot(L.array[o] - L.array[p], L.array[o + 1] - L.array[p + 1], L.array[o + 2] - L.array[p + 2])
        / Math.min(L.array[o + 3], L.array[p + 3]));
    }
    gap = Math.max(gap, next);
  }
  ok('a wisp is one thing, its puffs well over one another', wisps > 5 && gap < 0.95, `${wisps} puffs, ${gap.toFixed(2)} of one apart at most`);

  // Nothing painted on a tile may touch its edge, or the square shows.
  const img = dbg().shared.uPuffs.value.image, N = img.width, tile = N / 4;
  let edge = 0, full = 1;
  for (let t = 0; t < 16; t++) {
    const ox = (t % 4) * tile, oy = Math.floor(t / 4) * tile;
    let covered = 0;
    for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) {
      const v = img.data[((oy + y) * N + ox + x) * 4];
      if (x < 1 || y < 1 || x >= tile - 1 || y >= tile - 1) edge = Math.max(edge, v);
      if (v > 60) covered++;
    }
    full = Math.min(full, covered / (tile * tile));
  }
  ok('no puff touches the edge of its square', edge === 0, `${edge}`);
  ok('and none of the sixteen is a wisp', full > 0.25, `least covers ${(full * 100).toFixed(0)}%`);

  const G = F().giants;
  let sorted = true, top = 0;
  for (let i = 0; i < G.count; i++) {
    const o = i * STRIDE, d = Math.hypot(G.array[o] - eye().x - origin.x, G.array[o + 2] - eye().z - origin.z);
    if (i && d > sorted + 1) top = -Infinity;
    sorted = d; top = Math.max(top, G.array[o + 1]);
  }
  ok('storm heads are painted back to front, and one is a colossus', top > 3500, `tallest ${top.toFixed(0)}`);
}

/* ---- weather the flight can turn up and down ---- */
{
  P.resetPose(); place(300, 20, -700); settle();
  const s = dbg().shared, fair = [scene.fog.color.getHex(), s.uTint.value.getHex()];
  ok('nobody has asked for weather and there is none', dbg().mood.menace === 0 && dbg().mood.wind === 0);
  const lum = c => c.r + c.g + c.b;
  const was = lum(s.uTint.value);
  setWeather({ menace: 1, wind: 1, dir: { x: 3, y: 0, z: 0 } });
  updateSky(1 / 60, true, 1);
  ok('it comes over by degrees', dbg().mood.menace < 0.05);
  let strikes = 0, lit = false, brightest = 0;
  for (let i = 0; i < 60 * 60; i++) {
    updateSky(1 / 60, true, 1);
    const w = s.uBolt.value.w;
    if (w > 0.01 && !lit) strikes++;
    lit = w > 0.01; brightest = Math.max(brightest, w);
  }
  ok('drifter country is darker', lum(s.uTint.value) < was * 0.75, `${(lum(s.uTint.value) / was).toFixed(2)} of the light`);
  ok('and no harder to see through', scene.fog.density === D.SKY.fogDensity);
  ok('with lightning now and then and never a strobe', strikes > 8 && strikes < 90, `${strikes} swells in a minute`);
  ok('the wind blows the way it was told', dbg().mood.blow.x > D.SKY.gust.speed * 0.95 && Math.abs(dbg().mood.blow.z) < 1e-6);
  setWeather({ menace: 0, wind: 0 });
  for (let i = 0; i < 60 * 20; i++) updateSky(1 / 60, true, 1);
  settle();
  ok('and it all goes away again', dbg().mood.menace === 0 && dbg().mood.wind === 0 && s.uBolt.value.w === 0
    && scene.fog.color.getHex() === fair[0] && s.uTint.value.getHex() === fair[1]);

  const R = () => dbg().rivers;
  ok('there are no rivers until there are', !R().mesh.visible);
  const course = [[-900, 50, -2900], [200, -10, -2300], [1200, 40, -2000]].map(p => new THREE.Vector3(...p));
  setRivers([course, [course[0]], []]);
  const { mesh, array, stride } = R(), n = mesh.geometry.index.array.slice(0, mesh.geometry.drawRange.count);
  let worst = 0;
  const curve = new THREE.CatmullRomCurve3(course, false, 'centripetal').getSpacedPoints(400);
  for (let i = 0; i < n.length; i += 97) {
    const o = n[i] * stride;
    worst = Math.max(worst, Math.min(...curve.map(p => Math.hypot(p.x - array[o], p.y - array[o + 1], p.z - array[o + 2]))));
  }
  ok('a river lies along the course it was given', mesh.visible && worst < D.SKY.rivers.radius + 10, `${worst.toFixed(0)} off at most`);
  // Seven good long ones have to fit.
  const long = Array.from({ length: 7 }, (_, i) => [0, 1, 2, 3].map(j => new THREE.Vector3(j * 1800, 0, i * 900)));
  setRivers(long);
  ok('there is room for seven rivers of five kilometres', R().dropped === 0, `${R().dropped} strands dropped`);
  setRivers(null);
  ok('and they can be taken away', !R().mesh.visible);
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
  ok('the sky is drawn by shaders this check can see', shaders >= 9, `${shaders} materials`);
  ok('every chunk they include exists and every uniform they declare is set',
    problems.length === 0, problems.join('; '));
}

ok('nothing in the sky was ever thrown away', disposals === 0, `${disposals} disposals`);

console.log(fails === 0 ? '\nSKY OK' : `\n${fails} SKY CHECK(S) FAILED`);
process.exit(fails ? 1 : 0);
