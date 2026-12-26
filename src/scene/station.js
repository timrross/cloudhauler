/**
 * The floating dock she is nearest, whichever of them that is.
 *
 * Seven stations stand at fixed places (PLACES in data.js) and no two of them
 * are ever in sight at once, so there is one of these, and it stands at the
 * nearest, dressed as that one. It makes no odds whether she has set a course
 * for it: a dock she comes upon while looking round is as much there as one
 * she was sent to.
 *
 * EACH OF THE SEVEN IS A PLACE OF ITS OWN, put together from the one model's
 * parts by scene/yard.js as STATION_LOOKS in data.js says. They are laid out
 * ahead of time, a little a frame, and changing from one to another is only a
 * matter of handing the same few meshes a different shape. That is done when
 * a station becomes the nearest, which is long before it can be seen.
 *
 * She may come from anywhere, so it FACES THE WAY SHE COMES. From further off
 * than DOCK.approachDistance what she sees is its far shape, in
 * scene/faroff.js, and that turns with her. Within it this takes over, facing
 * as that did, and holds still. Leaving is the same thing backwards.
 *
 * It is a real object at a real place. It is put into the world for the last
 * stretch and she flies up to it, so it comes out of the fog on its own and
 * gets bigger with no code to grow it. Moored, the deck and the ledger are
 * staged back at the world's zero, and the dock is stood where that camera can
 * see it.
 */

import * as THREE from 'three';
import { DOCK, SHIP, STATIONS, STATION_LOOKS } from '../data.js';
import { scene, camera, renderer } from './setup.js';
import { dress } from './surface.js';
import { MADE_OF, layFar, layLights, layMoving, layOut } from './yard.js';
import { blobOf, clock, glowPaint, hang } from './dockair.js';
import { buildFarOff, facingOf, hideFarOff, updateFarOff } from './faroff.js';
import { ship } from './ship.js';
import { shipPos, shipFwd } from '../flight/pose.js';
import { S } from '../state.js';
import { on, emit } from '../bus.js';
import { currentLeg } from '../flight/leg.js';
import { berthOf } from '../flight/places.js';
import { standDock, noDock } from '../flight/solid.js';
import { whereWords } from '../flight/guide.js';
import { renderPost } from './post.js';

/** @type {THREE.Group|null} */
export let station = null;

/** Parts that need driving each frame. */
const parts = { made: {}, moving: [], beacon: null, halo: null, glows: null, lines: null, boardCtx: null, boardTex: null };

/**
 * 'away' the dock is not in the world, 'run' she is flying within range of it,
 * 'moor' she is alongside, on the deck or at the ledger.
 * @type {'away'|'run'|'moor'}
 */
let phase = 'away';

/** The station it is dressed as, name board and all, so that is only done on a change. */
let worn = '', look = STATION_LOOKS[STATIONS[0]];

/** The station it is standing at. */
let standing = '';

/** That station's berth, and which way from the dock it lies, level. */
const berth = new THREE.Vector3(), out = new THREE.Vector3(0, 0, 1);

/** Has the pilot been told this one is in sight, since it came into range. */
let hailed = false;

/** How strong the beacon's beam is. */
const BEAM = 0.26;

/** Has the graphics card been shown what it is made of. Once is enough. */
let warmed = false;

/** How this one's lamps breathe. See `hang` in scene/dockair.js. */
const beat = { value: new THREE.Vector3() };

const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

/**
 * Build the dock. Call once at boot. It sits hidden until a leg needs it.
 *
 * IT IS A MODEL NOW, like the ships: models/station.py builds it in Blender
 * from the numbers in DOCK, as a kit of parts, and scene/yard.js makes one mesh of them
 * for each thing it is made of, and one for each that goes round. What is left here is what moves, gives light, or has to be written
 * on: the beacon, the lamps, the halo, the name and the mooring lines.
 * @returns {THREE.Group}
 */
export function buildStation() {
  if (station) return station;

  station = new THREE.Group();
  station.visible = false;

  // The colour is in the model, corner by corner. These carry the shine.
  const made = (roughness, metalness, how, wear) => hang(dress(new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness, metalness
  }), how), 0, wear);
  const M = {
    canvas: made(0.95, 0, { grain: 'cloth', bump: 0.35, sky: 0.9 }, { thin: 0.6 }),
    coat: made(0.72, 0.08, { grain: 'metal', bump: 0.3, sky: 0.9 }, { streaks: true }),
    brass: made(0.36, 0.9, { sky: 1.4 }),
    iron: made(0.55, 0.55, { sky: 1.15 }),
    glow: hang(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.35, 1.25, 1.15) }), 1)
  };
  M.lamps = hang(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.5, 1.4, 1.3) }), 1, { beat });
  for (const k of MADE_OF) station.add(parts.made[k] = new THREE.Mesh(new THREE.BufferGeometry(), M[k]));

  // And what goes round, or up and down, or swings, each by itself.
  for (let i = 0; i < MOST_MOVING; i++) {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), M.coat);
    m.matrixAutoUpdate = m.visible = false;
    station.add(m);
    parts.moving.push(m);
  }

  parts.glows = new THREE.Points(new THREE.BufferGeometry(), glowPaint(beat));
  station.add(parts.glows);

  /* ---------- the name board ---------- */

  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = DOCK.boardCanvas.w;
  boardCanvas.height = DOCK.boardCanvas.h;
  parts.boardCtx = boardCanvas.getContext('2d');
  parts.boardTex = new THREE.CanvasTexture(boardCanvas);
  parts.boardTex.colorSpace = THREE.SRGBColorSpace;
  // Read at a slant and from far off, which is where letters turn to mush.
  parts.boardTex.anisotropy = 8;

  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(DOCK.boardWidth, DOCK.boardHeight),
    hang(new THREE.MeshStandardMaterial({
      map: parts.boardTex,
      emissive: 0xffffff,
      emissiveMap: parts.boardTex,
      // The board has to punch through a lot of fog, so it is lit from within.
      emissiveIntensity: 1.1,
      roughness: 0.6
    }), 1)
  );
  board.position.set(0, DOCK.boardY, DOCK.boardZ);
  station.add(board);

  /* ---------- the beacon ---------- */

  parts.beacon = new THREE.Mesh(beamGeometry(), new THREE.MeshBasicMaterial({
    color: 0x7fd1a6, vertexColors: true, transparent: true, opacity: BEAM,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  }));
  // Where it stands for a player who has asked for less movement: across the
  // sky as she comes in, where it can be seen for what it is.
  parts.beacon.rotation.y = 0.5;
  station.add(parts.beacon);

  /* ---------- halo ---------- */

  // Fog eats a solid object long before it eats a light. This is what the
  // player sees first: a warm smudge in the murk that slowly becomes a dock.
  parts.halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: softBlob(),
    color: 0xffc98a,
    transparent: true,
    opacity: DOCK.haloOpacity,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  parts.halo.scale.set(DOCK.haloSize, DOCK.haloSize, 1);
  parts.halo.renderOrder = -1;
  station.add(parts.halo);

  /* ---------- mooring lines ---------- */

  // Laid out from the berth's two winches once the ship is actually stopped.
  parts.lines = new THREE.Mesh(ropeGeometry(), hang(dress(new THREE.MeshStandardMaterial({
    color: 0xb59a68, roughness: 0.9, metalness: 0
  })), 0));
  parts.lines.visible = false;
  // It is rewritten as the ship and the dock drift, so its bounds are never right.
  parts.lines.frustumCulled = false;
  station.add(parts.lines);

  scene.add(station);
  wear(S.at);
  buildFarOff(shapeOf, S.at);
  // The letters may not have come yet. When they have, it is lettered again.
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => drawBoard(worn));
  // Its paint is mixed while the title is up, on another thread where there is
  // one, and it is not shown on the deck until that is done.
  const done = () => { warmed = true; };
  renderer.compileAsync(station, camera, scene).then(done, done);
  return station;
}

/* ---------- one station or another ---------- */

/** The most that any station has moving at once. */
const MOST_MOVING = Math.max(...STATIONS.map(n => STATION_LOOKS[n].parts.filter(p => DOCK.moves[p[0]]).length));

/** The shapes of each station laid out so far, by its name. */
const laid = {};

/** What is still to be laid out: [station, which of its shapes], then the lights, then all of it as seen from far off. */
const toLay = [];
for (const name of STATIONS) for (const made of MADE_OF.concat('moving', 'lights', 'far')) toLay.push([name, made]);

/** One shape of one station, laid out now if it has not been. */
function shapeOf(name, made) {
  const all = laid[name] = laid[name] || {};
  return all[made] = all[made] || (made === 'lights' ? layLights(name, reduceMotion) : made === 'far' ? layFar(name) : made === 'moving' ? layMoving(name) : layOut(name, made, false, true));
}

/** Lay out one more, if there is any left to do. About a millisecond, and five at the worst. */
function layAhead() {
  while (toLay.length) {
    const [name, made] = toLay.shift();
    if (laid[name] && laid[name][made]) continue;
    shapeOf(name, made);
    return;
  }
}

/**
 * Dress the dock as one station: its shape, its lamps, its beacon and its board.
 * @param {string} name
 */
function wear(name) {
  if (worn === name) return;
  worn = name;
  look = STATION_LOOKS[name];
  for (const made of MADE_OF) parts.made[made].geometry = shapeOf(name, made);
  moving = shapeOf(name, 'moving');
  parts.moving.forEach((m, i) => {
    m.visible = i < moving.length;
    if (m.visible) m.geometry = moving[i].shape;
  });
  move();
  parts.glows.geometry = shapeOf(name, 'lights');
  beat.value.set(...look.lamps.beat);
  parts.beacon.position.set(...look.beacon.at);
  parts.beacon.material.color.set(look.beacon.col);
  parts.halo.material.color.set(look.halo);
  drawBoard(name);
}

/** What this one has moving: see `layMoving` in scene/yard.js. */
let moving = [];

const _go = new THREE.Matrix4();

/** Put whatever moves where it is by now. */
function move() {
  moving.forEach(({ at, how, rate }, i) => {
    const t = clock.value * rate, m = parts.moving[i].matrix.copy(at);
    if (how.spin) m.multiply(_go.makeRotationZ(t * how.spin));
    else if (how.slide) m.multiply(_go.makeTranslation(0, -THREE.MathUtils.euclideanModulo(t * how.slide, DOCK.bucketPitch), 0));
    else m.multiply(_go.makeRotationZ(Math.sin(t * 0.7) * how.sway)).multiply(_go.makeRotationX(Math.sin(t * 0.43 + 1) * how.sway));
    parts.moving[i].matrixWorldNeedsUpdate = true;
  });
}

let blob = null;

/** Soft blob, for the halo. White, or nearly: the station says what colour its light is. */
function softBlob() {
  return blob = blob || blobOf('rgba(255,245,225,0.85)', 'rgba(255,225,190,0.32)', 'rgba(255,205,160,0)');
}

/** Two beams back to back out of the beacon, fading along their length. */
function beamGeometry() {
  const n = 14, at = [], col = [], index = [], rings = [];
  // Falling off fast and then slowly. Laid on evenly it reads as a solid
  // thing with an end to it.
  for (let i = 0; i <= 6; i++) rings.push([0.3 + i / 6 * DOCK.beaconReach, 0.3 + i / 6 * 2, (1 - i / 6) ** 3]);
  for (const way of [1, -1]) {
    const base = at.length / 3;
    for (const [d, r, k] of rings) {
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        at.push(way * d, Math.sin(a) * r, Math.cos(a) * r);
        col.push(k, k, k);
      }
    }
    for (let j = 0; j < 6; j++) {
      for (let i = 0; i < n; i++) {
        const a = base + j * n + i, b = base + j * n + (i + 1) % n;
        index.push(a, b, b + n, a, b + n, a + n);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

/* ---------- the mooring lines ---------- */

/** Steps along a line, and sides to it. */
const LAID = 14, STRANDS = 5;

/**
 * From where on the dock to where on the ship, and how far it hangs. One from
 * each winch by the berth: a line to the spike on her nose, which is how an
 * airship is held, and a slacker one to either side of her gondola.
 */
const MOORING = [];
for (let s = -1; s <= 1; s += 2) {
  const F = DOCK.mooringFrom, T = DOCK.mooringTo;
  const from = new THREE.Vector3(s * F.x, F.y, F.z);
  MOORING.push({ from, to: new THREE.Vector3(0, SHIP.envelopeY, -SHIP.envelope.length / 2 - 0.3), sag: 0.7 });
  MOORING.push({ from, to: new THREE.Vector3(s * T.x, T.y, T.z), sag: 1.3 });
}

function ropeGeometry() {
  const count = MOORING.length * (LAID + 1) * STRANDS, index = [];
  for (let m = 0; m < MOORING.length; m++) {
    for (let i = 0; i < LAID; i++) {
      for (let k = 0; k < STRANDS; k++) {
        const a = (m * (LAID + 1) + i) * STRANDS + k, b = (m * (LAID + 1) + i) * STRANDS + (k + 1) % STRANDS;
        index.push(a, a + STRANDS, b + STRANDS, a, b + STRANDS, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setIndex(index);
  return g;
}

const _end = new THREE.Vector3(), _across = new THREE.Vector3(), _up = new THREE.Vector3(), _run = new THREE.Vector3();

/**
 * Lay the lines from the dock to the ship as both of them are now. The dock
 * rides up and down and turns a little, and the ship bobs, so a line of a
 * fixed shape was forever coming away from her by a yard or two.
 */
function layLines() {
  const pos = parts.lines.geometry.attributes.position, nor = parts.lines.geometry.attributes.normal;
  station.updateWorldMatrix(true, false);
  ship.updateWorldMatrix(true, false);
  let v = 0;
  for (const { from, to, sag } of MOORING) {
    station.worldToLocal(ship.localToWorld(_end.copy(to)));
    _run.subVectors(_end, from);
    _across.set(_run.z, 0, -_run.x).normalize();
    _up.crossVectors(_run, _across).normalize();
    for (let i = 0; i <= LAID; i++) {
      const t = i / LAID, drop = sag * 4 * t * (1 - t);
      for (let k = 0; k < STRANDS; k++) {
        const a = k / STRANDS * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = DOCK.mooringRadius;
        const nx = _across.x * c + _up.x * s, ny = _across.y * c + _up.y * s, nz = _across.z * c + _up.z * s;
        pos.setXYZ(v, from.x + _run.x * t + nx * r, from.y + _run.y * t - drop + ny * r, from.z + _run.z * t + nz * r);
        nor.setXYZ(v++, nx, ny, nz);
      }
    }
  }
  pos.needsUpdate = nor.needsUpdate = true;
}

/**
 * Paint the dock's name across the board.
 * @param {string} name
 */
function drawBoard(name) {
  const g = parts.boardCtx;
  if (!g) return;

  const { w, h } = DOCK.boardCanvas, sign = look.sign;
  const back = g.createLinearGradient(0, 0, 0, h);
  back.addColorStop(0, sign.back);
  back.addColorStop(1, '#0b0f12');
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = sign.trim;
  g.lineWidth = 7;
  g.strokeRect(15, 15, w - 30, h - 30);
  g.lineWidth = 2;
  g.strokeRect(27, 27, w - 54, h - 54);

  g.textAlign = 'center';
  g.textBaseline = 'middle';

  g.fillStyle = sign.trim;
  g.font = '600 42px "Share Tech Mono", ui-monospace, monospace';
  g.fillText(sign.owner, w / 2, 62);

  // As big as the plate will take, since it is what she is looking for, and a
  // long name must not run off the end.
  g.fillStyle = sign.name;
  let size = DOCK.boardNameSize;
  g.font = '600 ' + size + 'px "Black Ops One", Impact, sans-serif';
  while (g.measureText(name.toUpperCase()).width > DOCK.boardNameMaxWidth && size > DOCK.boardNameMin) {
    size -= 4;
    g.font = '600 ' + size + 'px "Black Ops One", Impact, sans-serif';
  }
  g.fillText(name.toUpperCase(), w / 2, 168);

  g.fillStyle = sign.low;
  g.font = '600 38px "Share Tech Mono", ui-monospace, monospace';
  g.fillText(sign.line, w / 2, 266);

  // A wall sign that has been out in the weather: streaked, and rubbed at the
  // bolts. Laid over the letters as well, thinly, or they look printed on air.
  for (let i = 0; i < 46; i++) {
    const x = (i * 397) % w, long = 60 + (i * 71) % 190, wide = 2 + (i * 13) % 9;
    const run = g.createLinearGradient(0, 0, 0, long);
    run.addColorStop(0, 'rgba(70,36,16,0.34)');
    run.addColorStop(1, 'rgba(70,36,16,0)');
    g.fillStyle = run;
    g.fillRect(x, 0, wide, long);
  }

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  parts.boardTex.needsUpdate = true;
}

/* ============================================================
   PER FRAME
   ============================================================ */

let last = 0;

/**
 * Bring the dock in, park it, and put it away again. Safe to call in every mode.
 *
 * @param {number} t elapsed seconds
 */
export function updateStation(t) {
  if (!station) return;
  layAhead();
  const dt = Math.min(0.1, Math.max(0, t - last));
  last = t;
  // The lamps breathe and the smoke drifts off. A player who asked for less
  // movement has neither, nor the beacon sweeping round.
  if (!reduceMotion) clock.value = t;

  if (S.mode === 'flight') {
    const leg = currentLeg();
    if (leg) {
      runIn(leg);
      updateFarOff(dt, phase === 'run' ? standing : '', out);
    }
  } else if (S.mode === 'dock') {
    // Moored at a place is being AT it, so it is out there behind the deck.
    if (phase !== 'moor' || standing !== S.at) moorAt(S.at);
    station.visible = warmed && camera.aspect > 1;
    if (station.visible) showByDeck(t);
  } else if (S.mode === 'title' && phase !== 'away') putAway();

  if (S.mode !== 'flight') hideFarOff();
  if (!station.visible) return;

  if (phase === 'moor' && S.mode !== 'dock') station.position.y = moorY() + DOCK.tallLift * THREE.MathUtils.clamp((1 - camera.aspect) / 0.5, 0, 1);
  if (!reduceMotion) {
    parts.beacon.rotation.y = t * look.beacon.rate;
    if (phase === 'moor' && S.mode !== 'dock') {
      station.position.y += Math.sin(t * DOCK.driftRate) * DOCK.driftAmp;
      station.rotation.y = Math.sin(t * DOCK.driftRate * 0.6) * DOCK.driftYaw;
    }
  }
  if (!reduceMotion) move();
  if (parts.lines.visible) layLines();

  // The halo is the reveal. It blooms in the band of distance where the fog
  // has swallowed the structure but not the light, then fades out again once
  // the dock itself is doing the work.
  if (parts.halo) {
    // How far off she actually is. Once she is moored it is measured from the
    // world's zero, because that is where the deck and the ledger have her.
    // Her place in the world is still wherever the trip left it.
    const d = phase === 'moor' ? station.position.length() : station.position.distanceTo(shipPos);
    const k = 1 - Math.abs(d - DOCK.haloPeak) / DOCK.haloFalloff;
    // Not once she is alongside, or the arrival screen is seen through it.
    const o = phase === 'moor' ? 0 : THREE.MathUtils.clamp(k, 0, 1) * DOCK.haloOpacity;
    parts.halo.material.opacity = o;
    parts.halo.visible = o > 0.01;

    // The beam comes up as the flash it was seen as from further off goes. See DOCK.far.
    parts.beacon.material.opacity = BEAM * (phase === 'moor' ? 1 : 1 - THREE.MathUtils.smoothstep(d, DOCK.far.lightFrom, DOCK.approachDistance + DOCK.holdOff));

    // Call it out the moment there is actually something to look at, not when
    // the dock is still a rumour four hundred units off in the fog.
    if (!hailed && phase === 'run' && d <= DOCK.hailDistance) {
      hailed = true;
      emit('toast', { msg: standing.toUpperCase() + ', ' + whereWords(berth), tone: 'good' });
    }
  }
}

const _look = new THREE.Vector3(), _to = new THREE.Vector3();

/**
 * Is the nearest dock near enough to be in the world, and if so, where.
 *
 * Measured in GROUND, never in time: a pilot can dawdle, stop, turn round or
 * never go there at all.
 *
 * @param {import('../flight/leg.js').Leg} leg
 */
function runIn(leg) {
  // Lettered as soon as it becomes the nearest, which is a thousand units off
  // and more. The board is a big picture to paint and send to the card, and in
  // the frame it came into sight it would have been felt.
  if (leg.near !== worn) {
    wear(leg.near);
    renderer.initTexture(parts.boardTex);
  }

  if (leg.nearGap > DOCK.approachDistance) {
    if (phase !== 'away') putAway();
    return;
  }

  if (phase === 'away' || standing !== leg.near) {
    phase = 'run';
    hailed = false;
    station.visible = true;
    parts.lines.visible = false;
    // Just as it has stood while she could see it from further off.
    standAt(leg.near, facingOf(leg.near));
    emit('dock:approach', { station: leg.near });
    return;
  }

  // Gone right round behind it, and not looking. See DOCK.turnBeyond.
  if (leg.nearGap < DOCK.turnClear) return;
  _to.subVectors(shipPos, berth).setY(0);
  if (_to.dot(out) > DOCK.turnBeyond * _to.length()) return;
  _look.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _to.subVectors(station.position, camera.position);
  if (_to.dot(_look) < DOCK.unseen * _to.length()) standAt(leg.near);
}

/** Out of the world. */
function putAway() {
  phase = 'away';
  standing = '';
  noDock();
  station.visible = false;
  parts.lines.visible = false;
}

/**
 * Stand the dock at a station, behind its berth as seen from where she is.
 *
 * The berth stays exactly where the chart has it. What turns is the dock,
 * about the berth, so she always has clear air in front of her and the name
 * board facing her, whatever quarter she comes from.
 *
 * @param {string} name
 * @param {THREE.Vector3|null} [facing] which way it is to face, if that is settled
 */
function standAt(name, facing) {
  standing = name;
  berthOf(name, berth);
  if (facing) out.copy(facing);
  else out.subVectors(shipPos, berth).setY(0);
  // Coming straight down on it, or up at it, or sat on the berth: there is no
  // side she is on, so it goes ahead of her, the way she is pointing.
  if (out.lengthSq() < 144) out.copy(shipFwd).setY(0).negate();
  if (out.lengthSq() < 1e-4) out.set(0, 0, 1);
  setOut();
}

/** Put the model where `berth` and `out` say. */
function setOut() {
  out.normalize();
  station.position.copy(berth).addScaledVector(out, -DOCK.holdOff);
  station.rotation.set(0, Math.atan2(out.x, out.z), 0);
  // And it is as solid as it looks. See flight/solid.js.
  standDock(standing, station.position, out);
}

/** How high it hangs once she is moored. A tall one is stood further off and lower, to be seen whole. */
function moorY() { return DOCK.moor.y - (look.moor ? look.moor.down : 0); }

/**
 * Lay her alongside, for the deck and for the ledger. Both are staged at the
 * world's zero, with a camera that looks north, so the dock is stood there.
 * @param {string} name
 */
function moorAt(name) {
  phase = 'moor';
  standing = name;
  noDock();
  wear(name);
  station.position.set(DOCK.moor.x, moorY(), DOCK.moor.z - (look.moor ? look.moor.back : 0));
  station.rotation.set(0, 0, 0);
  parts.lines.visible = true;
}

/**
 * Stand it where the deck screen leaves room to see it, turned to the lens.
 * The lines are left off: nobody can see the other end of them from there.
 * @param {number} t elapsed seconds
 */
function showByDeck(t) {
  const D = DOCK.deck, high = Math.tan(camera.fov * Math.PI / 360) * D.away;
  _to.set(D.x * high * camera.aspect, D.y * high, -D.away).applyQuaternion(camera.quaternion).add(camera.position);
  const face = Math.atan2(camera.position.x - _to.x, camera.position.z - _to.z);
  station.position.set(_to.x, _to.y - DOCK.boardY, _to.z);
  if (!reduceMotion) station.position.y += Math.sin(t * DOCK.driftRate) * DOCK.driftAmp * 0.4;
  station.rotation.set(0, face, 0);
  parts.lines.visible = false;
}

/* ============================================================
   THE LAST OF THE FLIGHT
   ============================================================ */

/** @type {HTMLCanvasElement|null} */
let still = null;

/**
 * Melt the flight into the mooring.
 *
 * The ledger is seen from another place altogether, so in one frame the pilot
 * went from their own seat to a view of the ship from astern, and it read as
 * the game being cut off rather than as getting there. The view they had is
 * drawn once more, kept as a still over the new one, and faded.
 */
function dissolve() {
  const view = renderer.domElement;
  if (!still) {
    still = document.createElement('canvas');
    still.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none';
    view.after(still);
    still.addEventListener('transitionend', () => { still.style.display = 'none'; });
  }
  still.width = view.width; still.height = view.height;
  const g = still.getContext('2d');
  if (!g) return;
  renderer.render(scene, camera);
  renderPost();
  // In the same breath as it was drawn, or the browser may have cleared it.
  g.drawImage(view, 0, 0);
  still.style.transition = 'none';
  still.style.opacity = '1';
  still.style.display = 'block';
  still.getBoundingClientRect();
  still.style.transition = 'opacity ' + DOCK.dissolve + 's ease-in-out';
  still.style.opacity = '0';
}

/* ============================================================
   WIRING
   ============================================================ */

/**
 * Moor. However a trip ends she is alongside somewhere: at the berth she
 * reached, or back at the one she left if she was towed or limped home. The
 * bell is only for having got there.
 */
on('leg:end', result => {
  if (!station) return;
  dissolve();
  moorAt(S.at);
  station.visible = true;
  if (!result || !result.crashed) emit('dock:moor', { station: S.at });
});

/**
 * Cast off. The dock she is leaving stands ASTERN of her, whichever way she is
 * headed, and nobody calls it out: she knows it is there.
 */
on('leg:start', () => {
  if (!station) return;
  phase = 'run';
  hailed = true;
  station.visible = true;
  parts.lines.visible = false;
  standing = S.at;
  wear(S.at);
  berthOf(S.at, berth);
  out.copy(shipFwd).setY(0);
  setOut();
  if (!warmed) { warmed = true; renderer.compile(station, camera, scene); }
});

/**
 * Is the player looking at a moored dock right now. The arrival screen uses
 * this to decide whether to lift its own backdrop off the view.
 * @returns {boolean}
 */
export function isMoored() {
  return phase === 'moor';
}
