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
import { DOCK, LEG } from '../data.js';
import { scene } from './setup.js';
import { shipPos } from '../flight/pose.js';
import { S } from '../state.js';
import { on, emit } from '../bus.js';
import { currentLeg } from '../flight/leg.js';

/** @type {THREE.Group|null} */
export let station = null;

/** Parts that need driving each frame. */
const parts = { beacon: null, halo: null, lamps: [], lines: null, board: null, boardCtx: null, boardTex: null };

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

const reduceMotion =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

/**
 * Build the dock. Call once at boot. It sits hidden until a leg needs it.
 * @returns {THREE.Group}
 */
export function buildStation() {
  if (station) return station;

  station = new THREE.Group();
  station.visible = false;

  const hull = new THREE.MeshStandardMaterial({
    color: 0x4a545b, roughness: 0.85, metalness: 0.3, flatShading: true
  });
  const brass = new THREE.MeshStandardMaterial({
    color: 0xc9a227, roughness: 0.45, metalness: 0.8, flatShading: true
  });
  const canvasMat = new THREE.MeshStandardMaterial({
    color: 0x8c6a3a, roughness: 0.95, metalness: 0.05, flatShading: true
  });

  /* ---------- the mooring ring the ship flies into ---------- */

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(DOCK.ringRadius, DOCK.ringTube, 8, 30),
    hull
  );
  ring.rotation.x = Math.PI / 2;
  station.add(ring);

  const inner = new THREE.Mesh(
    new THREE.TorusGeometry(DOCK.ringRadius * 0.72, DOCK.ringTube * 0.4, 6, 26),
    brass
  );
  inner.rotation.x = Math.PI / 2;
  station.add(inner);

  /* ---------- central drum ---------- */

  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(DOCK.drumRadius, DOCK.drumRadius * 1.1, DOCK.drumHeight, 12),
    hull
  );
  station.add(drum);

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(DOCK.drumRadius * 1.06, 0.8, 6, 14), brass
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = DOCK.drumHeight * 0.32;
  station.add(collar);

  // Radial gantries out to the ring. Four of them, so the ring is held up by
  // something rather than floating on its own.
  const armGeo = new THREE.BoxGeometry(DOCK.ringRadius - DOCK.drumRadius, 1.1, 2.4);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    const arm = new THREE.Mesh(armGeo, hull);
    const r = (DOCK.drumRadius + DOCK.ringRadius) / 2;
    arm.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    arm.rotation.y = -a;
    station.add(arm);
  }

  /* ---------- gas bags ---------- */

  // Two fat envelopes above, so it reads as a thing floating in a sky rather
  // than a thing standing on a floor.
  const bagGeo = new THREE.SphereGeometry(DOCK.bagRadius, 14, 10);
  for (let s = -1; s <= 1; s += 2) {
    const bag = new THREE.Mesh(bagGeo, canvasMat);
    bag.scale.set(1, 0.72, 1.7);
    bag.position.set(s * DOCK.bagSpread, DOCK.bagY, 0);
    station.add(bag);

    const band = new THREE.Mesh(new THREE.TorusGeometry(DOCK.bagRadius * 0.99, 0.5, 6, 16), brass);
    band.rotation.y = Math.PI / 2;
    band.scale.set(0.74, 0.74, 1);
    band.position.set(s * DOCK.bagSpread, DOCK.bagY, 0);
    station.add(band);

    // Cables down to the drum.
    const cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, DOCK.bagY - DOCK.drumHeight * 0.4, 5), hull
    );
    cable.position.set(s * DOCK.bagSpread * 0.6, (DOCK.bagY + DOCK.drumHeight * 0.4) / 2, 0);
    cable.rotation.z = Math.atan2(s * DOCK.bagSpread * 0.4, DOCK.bagY);
    station.add(cable);
  }

  /* ---------- the name board ---------- */

  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 1024;
  boardCanvas.height = 320;
  parts.boardCtx = boardCanvas.getContext('2d');
  parts.boardTex = new THREE.CanvasTexture(boardCanvas);
  parts.boardTex.colorSpace = THREE.SRGBColorSpace;
  drawBoard('DOCK');

  parts.board = new THREE.Mesh(
    new THREE.PlaneGeometry(DOCK.boardWidth, DOCK.boardHeight),
    new THREE.MeshStandardMaterial({
      map: parts.boardTex,
      emissive: 0xffffff,
      emissiveMap: parts.boardTex,
      // The board has to punch through a lot of fog, so it is lit from within.
      emissiveIntensity: 1.6,
      roughness: 0.8
    })
  );
  parts.board.position.set(0, DOCK.boardY, DOCK.drumRadius + 0.6);
  station.add(parts.board);

  /* ---------- lamps round the ring ---------- */

  const lampGeo = new THREE.SphereGeometry(DOCK.lampSize, 8, 6);
  for (let i = 0; i < DOCK.lampCount; i++) {
    const a = (i / DOCK.lampCount) * Math.PI * 2;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffd9a0, emissive: 0xffd9a0, emissiveIntensity: 2.2, roughness: 0.4
    });
    const lamp = new THREE.Mesh(lampGeo, mat);
    lamp.position.set(
      Math.cos(a) * DOCK.ringRadius,
      -DOCK.ringTube - DOCK.lampSize,
      Math.sin(a) * DOCK.ringRadius
    );
    lamp.userData.phase = i;
    station.add(lamp);
    parts.lamps.push(lamp);
  }

  /* ---------- beacon mast ---------- */

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 12, 6), hull);
  mast.position.y = DOCK.drumHeight * 0.5 + 6;
  station.add(mast);

  parts.beacon = new THREE.Mesh(
    new THREE.ConeGeometry(2.2, 7, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x7fd1a6, transparent: true, opacity: 0.5,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    })
  );
  parts.beacon.position.y = DOCK.drumHeight * 0.5 + 12;
  parts.beacon.rotation.z = Math.PI / 2.4;
  station.add(parts.beacon);

  /* ---------- halo ---------- */

  // Fog eats a solid object long before it eats a light. This is what the
  // player sees first: a warm smudge in the murk that slowly becomes a dock.
  parts.halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTexture(),
    color: 0xffc98a,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false
  }));
  parts.halo.scale.set(DOCK.haloSize, DOCK.haloSize, 1);
  parts.halo.renderOrder = -1;
  station.add(parts.halo);

  /* ---------- mooring lines ---------- */

  // Two cables from the dock down to where the ship comes to rest. Built once
  // against the moor pose, and only shown once the ship is actually stopped.
  parts.lines = new THREE.Group();
  parts.lines.visible = false;
  station.add(parts.lines);
  for (let s = -1; s <= 1; s += 2) {
    parts.lines.add(cableBetween(
      s * 7, -DOCK.ringTube - 1, 6,
      s * 0.9 - DOCK.moor.x, -DOCK.moor.y + 0.2, -DOCK.moor.z - 2.2,
      0.3, brass
    ));
  }

  scene.add(station);
  return station;
}

/** Soft warm blob for the halo. */
function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  rg.addColorStop(0, 'rgba(255,226,180,0.85)');
  rg.addColorStop(0.3, 'rgba(240,160,63,0.35)');
  rg.addColorStop(1, 'rgba(200,110,40,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * A thin cylinder stretched between two points in the station's own space.
 * @returns {THREE.Mesh}
 */
function cableBetween(ax, ay, az, bx, by, bz, radius, mat) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 5), mat);
  m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  // A cylinder runs along its own +y, so aim that at the far end.
  m.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(dx / len, dy / len, dz / len)
  );
  return m;
}

/**
 * Paint the dock's name across the board.
 * @param {string} name
 */
function drawBoard(name) {
  const g = parts.boardCtx;
  if (!g) return;
  boardName = name;

  g.clearRect(0, 0, 1024, 320);
  g.fillStyle = '#171d21';
  g.fillRect(0, 0, 1024, 320);
  g.strokeStyle = '#c9a227';
  g.lineWidth = 12;
  g.strokeRect(16, 16, 992, 288);

  g.textAlign = 'center';
  g.textBaseline = 'middle';

  g.fillStyle = '#c9a227';
  g.font = '600 44px "Share Tech Mono", ui-monospace, monospace';
  g.fillText('ORDO DEEP FREIGHT', 512, 78);

  g.fillStyle = '#e8c27a';
  let size = 118;
  g.font = '600 ' + size + 'px "Black Ops One", Impact, sans-serif';
  // Long names must not run off the plate.
  while (g.measureText(name.toUpperCase()).width > 900 && size > 48) {
    size -= 6;
    g.font = '600 ' + size + 'px "Black Ops One", Impact, sans-serif';
  }
  g.fillText(name.toUpperCase(), 512, 190);

  g.fillStyle = '#7fd1a6';
  g.font = '600 40px "Share Tech Mono", ui-monospace, monospace';
  g.fillText('MOORING BERTH OPEN', 512, 262);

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
  if (!reduceMotion) {
    if (parts.beacon) parts.beacon.rotation.y = t * DOCK.beaconRate;
    for (let i = 0; i < parts.lamps.length; i++) {
      const l = parts.lamps[i];
      l.material.emissiveIntensity = 1.6 + Math.sin(t * 2.4 + l.userData.phase) * 0.8;
    }
    if (phase === 'moor') {
      station.position.y = DOCK.moor.y + Math.sin(t * DOCK.driftRate) * DOCK.driftAmp;
      station.rotation.y = Math.sin(t * DOCK.driftRate * 0.6) * 0.02;
    }
  }

  // The halo is the reveal. It blooms in the band of distance where the fog
  // has swallowed the structure but not the light, then fades out again once
  // the dock itself is doing the work.
  if (parts.halo) {
    // How far off she actually is. This used to read the dock's own world z,
    // which was the range back when the dock came down a rail at a ship that
    // never moved. Now the dock is a fixed place a leg's length away, so that
    // figure sat at about 2652 for the whole run: the halo never lit and the
    // hail below never went out.
    const d = station.position.distanceTo(shipPos);
    const k = 1 - Math.abs(d - DOCK.haloPeak) / DOCK.haloFalloff;
    const o = THREE.MathUtils.clamp(k, 0, 1) * DOCK.haloOpacity;
    parts.halo.material.opacity = o;
    parts.halo.visible = o > 0.01;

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
  station.position.copy(leg.dest);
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
  // Left exactly where it is. She flew to it, so it is already the right
  // distance off her bow, and moving it now would undo the arrival.
  parts.lines.visible = true;
  emit('dock:moor', { station: result && result.station ? result.station : boardName });
});

/** A fresh leg always starts with the dock a long way off. */
on('leg:start', () => {
  if (!station) return;
  phase = 'away';
  station.visible = false;
  if (parts.lines) parts.lines.visible = false;
});

/**
 * Is the player looking at a moored dock right now. The arrival screen uses
 * this to decide whether to lift its own backdrop off the view.
 * @returns {boolean}
 */
export function isMoored() {
  return phase === 'moor';
}
