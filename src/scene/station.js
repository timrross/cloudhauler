/**
 * The floating dock at the far end of the leg.
 *
 * The player flies at this place for over a minute and, until now, never saw
 * it: the ledger screen simply appeared over empty sky. That is the biggest
 * missed beat in the loop.
 *
 * So the dock is a real object. It is put into the world for the last stretch
 * of the leg and comes at the ship at exactly the speed everything else in the
 * world does, which means it emerges from the fog on its own, gets bigger, and
 * ends up parked dead ahead with the mooring lines across. The arrival ledger
 * then reads over the moored view.
 *
 * The leg lifecycle lives in flight/leg.js, which this module does not own, so
 * everything here is driven from the leg's own clock and the bus.
 */

import * as THREE from 'three';
import { DOCK, SHIP } from '../data.js';
import { scene, camera, renderer } from './setup.js';
import { dress } from './surface.js';
import { modelPiece } from './models.js';
import { ship } from './ship.js';
import { shipPos } from '../flight/pose.js';
import { S } from '../state.js';
import { on, emit } from '../bus.js';
import { currentLeg } from '../flight/leg.js';

/** @type {THREE.Group|null} */
export let station = null;

/** Parts that need driving each frame. */
const parts = { beacon: null, halo: null, glows: null, lines: null, boardCtx: null, boardTex: null };

/**
 * 'away' the dock is not in the world, 'run' it is closing, 'moor' it is
 * parked and the ledger is up.
 * @type {'away'|'run'|'moor'}
 */
let phase = 'away';

/** Name currently painted on the board, so it is repainted only on a change. */
let boardName = '';

/** Has the pilot been told the dock is in sight, this leg. */
let hailed = false;

/** Has the graphics card been shown what it is made of. Once is enough. */
let warmed = false;

const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

/**
 * What the air does to the dock, and the clock its lamps breathe by.
 *
 * THE AIR IS THINNER IN FRONT OF THE DOCK than in front of anything else.
 * SKY.fogDensity is set by how soon a rock or a drifter ought to be seen, and
 * at that density three hundred units is a wall: the place she has flown a
 * minute and a half to reach was a stain on the sky until she was nearly in
 * it. So each distance is counted short before the fog is worked out, the
 * lamps' shorter still, because light carries further than paint does. Both
 * start from nothing off at the range she first sees it, so it still comes up
 * out of the murk and does not appear all at once.
 */
const air = { solid: { value: 1 }, lamp: { value: 1 }, time: { value: 0 } };

/**
 * Hang a material in that air.
 * @template {THREE.Material} M
 * @param {M} mat
 * @param {{value:number}} thin which of the two distances it is seen through
 * @param {{pulse?:boolean, streaks?:boolean}} [how]
 *   `pulse` breathes as the ring's lamps do. `streaks` is what a decade of rain
 *   does to a painted wall: the grain it already wears, drawn out downward.
 *   It is done here and not in the model because it is finer than the corners
 *   a wall has to carry it on.
 * @returns {M}
 */
function hang(mat, thin, how = {}) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.uThin = thin;
    shader.uniforms.uClock = air.time;
    let v = 'uniform float uThin;\nuniform float uClock;\n' + shader.vertexShader
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n#ifdef USE_FOG\n vFogDepth *= uThin;\n#endif');
    if (how.pulse) {
      // Each lamp a step behind the one before it, going round by its bearing.
      v = v.replace('#include <color_vertex>', `#include <color_vertex>
        vColor.rgb *= 1.0 + 0.45 * sin(uClock * 2.4 + floor(atan(position.z, position.x) * ${(DOCK.lampCount / 2 / Math.PI).toFixed(4)} + 0.5));`);
    }
    if (how.streaks) {
      v = v.replace('void main() {', 'varying vec3 vWallAt;\nvarying vec3 vWallOut;\nvoid main() {\n vWallAt = position; vWallOut = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'varying vec3 vWallAt;\nvarying vec3 vWallOut;\nvoid main() {')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 facing = abs(vWallOut);
          float along = facing.x > facing.z ? vWallAt.z : vWallAt.x;
          float run = texture2D(map, vec2(along * 0.19, vWallAt.y * 0.013)).r * 0.6 + texture2D(map, vec2(along * 0.61, vWallAt.y * 0.05)).r * 0.4;
          float stain = clamp((run - 0.80) / 0.13, 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, mix(0.66, 1.14, stain), 1.0 - smoothstep(0.35, 0.8, facing.y));`);
    }
    shader.vertexShader = v;
  };
  mat.customProgramCacheKey = () => 'dock' + (how.pulse ? 'P' : '') + (how.streaks ? 'S' : '');
  return mat;
}

/**
 * Build the dock. Call once at boot. It sits hidden until a leg needs it.
 *
 * IT IS A MODEL NOW, like the ships: models/station.py builds it in Blender
 * from the numbers in DOCK, and it comes in as one mesh for each thing it is
 * made of. What is left here is what moves, gives light, or has to be written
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
  }), how), air.solid, wear);
  const M = {
    canvas: made(0.95, 0, { grain: 'cloth', bump: 0.35, sky: 0.9 }),
    coat: made(0.72, 0.08, { grain: 'metal', bump: 0.3, sky: 0.9 }, { streaks: true }),
    brass: made(0.36, 0.9, { sky: 1.4 }),
    iron: made(0.55, 0.55, { sky: 1.15 }),
    glow: hang(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.35, 1.25, 1.15) }), air.lamp)
  };
  layGrain(modelPiece('station', 'dock.coat'));
  for (const k in M) station.add(new THREE.Mesh(modelPiece('station', 'dock.' + k), M[k]));
  station.add(new THREE.Mesh(modelPiece('station', 'lamps.glow'),
    hang(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.5, 1.4, 1.3) }), air.lamp, { pulse: true })));

  parts.glows = lampGlows();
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
  drawBoard('DOCK');

  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(DOCK.boardWidth, DOCK.boardHeight),
    hang(new THREE.MeshStandardMaterial({
      map: parts.boardTex,
      emissive: 0xffffff,
      emissiveMap: parts.boardTex,
      // The board has to punch through a lot of fog, so it is lit from within.
      emissiveIntensity: 1.1,
      roughness: 0.6
    }), air.lamp)
  );
  board.position.set(0, DOCK.boardY, DOCK.boardZ);
  station.add(board);

  /* ---------- the beacon ---------- */

  parts.beacon = new THREE.Mesh(beamGeometry(), new THREE.MeshBasicMaterial({
    color: 0x7fd1a6, vertexColors: true, transparent: true, opacity: 0.26,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  }));
  parts.beacon.position.y = DOCK.beaconY;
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
  })), air.solid));
  parts.lines.visible = false;
  // It is rewritten as the ship and the dock drift, so its bounds are never right.
  parts.lines.frustumCulled = false;
  station.add(parts.lines);

  scene.add(station);
  return station;
}

/**
 * Coordinates for the grain on whatever is painted, worked out from where each
 * corner is. The model carries none: see `put` in models/station.py.
 */
function layGrain(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    // Leaned over on all three, so no wall and no floor has it drawn out into lines.
    uv[i * 2] = (p.getX(i) + p.getZ(i)) * 0.31;
    uv[i * 2 + 1] = p.getY(i) * 0.31 + (p.getX(i) - p.getZ(i)) * 0.07;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

let blob = null;

/** Soft warm blob, for the halo. */
function softBlob() {
  return blob = blob || blobOf('rgba(255,226,180,0.85)', 'rgba(240,160,63,0.35)', 'rgba(200,110,40,0)');
}

/** A soft round spot, from its middle to its edge. */
function blobOf(middle, part, edge) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  rg.addColorStop(0, middle);
  rg.addColorStop(0.3, part);
  rg.addColorStop(1, edge);
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The glow round each lamp on the ring, each signal and the beacon: one set of
 * points, so one thing to draw. It is these that are seen first, a string of
 * lights with a gap in the middle, while the girder is still only a shade.
 */
function lampGlows() {
  const at = [], col = [], c = new THREE.Color();
  const put = (x, y, z, hex, k) => { at.push(x, y, z); c.setHex(hex).multiplyScalar(k); col.push(c.r, c.g, c.b); };
  for (let i = 0; i < DOCK.lampCount; i++) {
    const a = i / DOCK.lampCount * Math.PI * 2, r = DOCK.ringRadius + DOCK.lampOut;
    put(Math.cos(a) * r, DOCK.lampY, Math.sin(a) * r, 0xffb860, 0.8);
  }
  for (const q of DOCK.signals) put(q.x, q.y, q.z, q.col, 0.55);
  put(0, DOCK.beaconY, 0, 0xa8ffd4, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Points(g, hang(new THREE.PointsMaterial({
    // White, so each is the colour of its own lamp and the green one is green.
    map: blobOf('rgba(255,255,255,0.8)', 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0)'), size: DOCK.lampGlow, vertexColors: true, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false
  }), air.lamp, { pulse: true }));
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
  boardName = name;

  const { w, h } = DOCK.boardCanvas;
  const back = g.createLinearGradient(0, 0, 0, h);
  back.addColorStop(0, '#1a2226');
  back.addColorStop(1, '#10161a');
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#c9a227';
  g.lineWidth = 7;
  g.strokeRect(15, 15, w - 30, h - 30);
  g.lineWidth = 2;
  g.strokeRect(27, 27, w - 54, h - 54);

  g.textAlign = 'center';
  g.textBaseline = 'middle';

  g.fillStyle = '#c9a227';
  g.font = '600 42px "Share Tech Mono", ui-monospace, monospace';
  g.fillText('ORDO DEEP FREIGHT', w / 2, 62);

  // As big as the plate will take, since it is what she is looking for, and a
  // long name must not run off the end.
  g.fillStyle = '#ffdf9c';
  let size = DOCK.boardNameSize;
  g.font = '600 ' + size + 'px "Black Ops One", Impact, sans-serif';
  while (g.measureText(name.toUpperCase()).width > DOCK.boardNameMaxWidth && size > DOCK.boardNameMin) {
    size -= 4;
    g.font = '600 ' + size + 'px "Black Ops One", Impact, sans-serif';
  }
  g.fillText(name.toUpperCase(), w / 2, 168);

  g.fillStyle = '#7fd1a6';
  g.font = '600 38px "Share Tech Mono", ui-monospace, monospace';
  g.fillText('MOORING BERTH OPEN', w / 2, 266);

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

/**
 * Bring the dock in, park it, and put it away again.
 *
 * Reads the leg's own clock rather than waiting to be told, so no new event is
 * needed in flight/leg.js. Safe to call in every mode.
 *
 * @param {number} t elapsed seconds
 */
export function updateStation(t) {
  if (!station) return;

  if (S.mode === 'flight') {
    const leg = currentLeg();
    if (leg) runIn(leg);
  } else if (S.mode !== 'arrival' && phase !== 'away') {
    // Back on the deck. Put it away.
    phase = 'away';
    station.visible = false;
  }

  if (!station.visible) return;

  // The beacon sweeps, the lamps breathe. Both are decoration, so both stop
  // for a player who asked for less movement.
  if (phase === 'moor') station.position.y = DOCK.moor.y + DOCK.tallLift * THREE.MathUtils.clamp((1 - camera.aspect) / 0.5, 0, 1);
  if (!reduceMotion) {
    parts.beacon.rotation.y = t * DOCK.beaconRate;
    air.time.value = t;
    if (phase === 'moor') {
      station.position.y += Math.sin(t * DOCK.driftRate) * DOCK.driftAmp;
      station.rotation.y = Math.sin(t * DOCK.driftRate * 0.6) * DOCK.driftYaw;
    }
  }
  if (parts.lines.visible) layLines();

  // The halo is the reveal. It blooms in the band of distance where the fog
  // has swallowed the structure but not the light, then fades out again once
  // the dock itself is doing the work.
  if (parts.halo) {
    // How far off she actually is. This used to read the dock's own world z,
    // which was the range back when the dock came down a rail at a ship that
    // never moved. Now the dock is a fixed place a leg's length away, so that
    // figure sat at about 2652 for the whole run: the halo never lit and the
    // hail below never went out.
    //
    // Once she is moored it is measured from the origin, because that is where
    // the arrival screen has her. Her place in the world is still a leg away.
    const d = phase === 'moor' ? station.position.length() : station.position.distanceTo(shipPos);
    const k = 1 - Math.abs(d - DOCK.haloPeak) / DOCK.haloFalloff;
    // Not once she is alongside, or the arrival screen is seen through it.
    const o = phase === 'moor' ? 0 : THREE.MathUtils.clamp(k, 0, 1) * DOCK.haloOpacity;
    parts.halo.material.opacity = o;
    parts.halo.visible = o > 0.01;

    // The air clears in front of it over the first stretch. See `air`.
    const near = THREE.MathUtils.smoothstep(phase === 'moor' ? 1e4 : DOCK.approachDistance + DOCK.holdOff - d, 0, DOCK.clearOver);
    air.solid.value = 1 + (DOCK.haze - 1) * near;
    air.lamp.value = 1 + (DOCK.lampHaze - 1) * near;
    parts.glows.material.opacity = near;
    // Fog spreads a light out as well as dimming it.
    parts.glows.material.size = DOCK.lampGlow * (1 + d / 220);

    // Call it out the moment there is actually something to look at, not when
    // the dock is still a rumour four hundred units off in the fog.
    if (!hailed && phase === 'run' && d <= DOCK.hailDistance) {
      hailed = true;
      emit('toast', { msg: 'THE DOCK, DEAD AHEAD', tone: 'good' });
    }
  }
}

/**
 * Place the dock for a frame of the run in.
 *
 * Measured in GROUND LEFT, not time left. Everything else about a leg has
 * been measured that way since she got a throttle, and a dock that went on
 * reading the clock appeared on schedule for a pilot who was still miles
 * away, then sat parked at the berth while the marker in the sky insisted
 * the place was a kilometre off.
 *
 * @param {{dist:number}} leg
 */
function runIn(leg) {
  const left = leg.toGo;
  if (left > DOCK.approachDistance) {
    if (phase !== 'away') { phase = 'away'; station.visible = false; }
    return;
  }

  if (phase === 'away') {
    phase = 'run';
    hailed = false;
    station.visible = true;
    parts.lines.visible = false;
    station.rotation.set(0, 0, 0);
    const name = S.mission ? S.mission.station : 'Dock';
    if (name !== boardName) drawBoard(name);
    emit('dock:approach', { station: name });
  }

  // It IS somewhere. The dock stands at the place this leg is aimed at and she
  // flies up to it, so it grows on the approach with no code to grow it, and
  // coming at it from an angle looks like coming at it from an angle.
  //
  // And it stands a little way BEYOND that place. The berth is the clear air in
  // front of the ring. With the dock right on it, a ship still carrying way
  // when she arrived finished up inside the tower.
  station.position.copy(leg.dest);
  station.position.z -= DOCK.holdOff;
}

/* ============================================================
   WIRING
   ============================================================ */

/**
 * Moor, or clear away. A crashed leg never reaches the dock, so it gets no
 * mooring view and the ledger falls back to plain sky.
 */
on('leg:end', result => {
  if (!station) return;

  if (result && result.crashed) {
    phase = 'away';
    station.visible = false;
    return;
  }

  phase = 'moor';
  station.visible = true;
  // The arrival screen is staged back at the origin, with the ship on it, a
  // whole leg from where she flew to. So the dock is brought to her: left
  // where it was, the ledger went up over empty sky.
  station.position.set(DOCK.moor.x, DOCK.moor.y, DOCK.moor.z);
  station.rotation.set(0, 0, 0);
  parts.lines.visible = true;
  emit('dock:moor', { station: result && result.station ? result.station : boardName });
});

/** A fresh leg always starts with the dock a long way off. */
on('leg:start', () => {
  if (!station) return;
  phase = 'away';
  station.visible = false;
  if (parts.lines) parts.lines.visible = false;
  // Made ready while nothing is happening, or the graphics card meets every
  // material it is made of in the one frame that it first comes into sight.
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
