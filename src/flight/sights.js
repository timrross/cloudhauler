/**
 * What there is to meet between the docks, and its rules.
 *
 * A SKY WITH ITS OWN LIFE, AND NOT A QUEUE OF EVENTS. Nothing here is sent at
 * her. The whole planet is laid out as she casts off, from a seed and the
 * number of the trip, and then it is simply there: a wreck is where it is
 * whether she goes to it or not, and a hauler is where its road has got it to
 * by now. She sees a line of smoke off to one side and goes, or does not.
 * Going costs time and gains something. Not going costs nothing at all.
 *
 *   wreck      a dead hauler with crates adrift round her. In drifter country
 *              there is sometimes somebody waiting behind it.
 *   distress   a hauler with drifters on it. See them off and it pays.
 *   lode       a great rock and a ring of chunks, a hold full in one place
 *   hauler     another ship on the lane between two docks, who calls to her
 *              with something true and useful
 *   barge      the ore barge, on a road of its own
 *
 * Things that only have to be SEEN from far off are bursts of smoke and light.
 * The things themselves are drawn when she is near, by scene/sights.js.
 *
 * Runs on the bus for its beginning and end, so `leg.js` need not know of it.
 */

import { Quaternion, Vector3 } from 'three';
import {
  SIGHTS, STATIONS, PLACES, COUNTRY, FOES, SHIP, SKY, GOOD_KEYS, GOOD_NAME, ORE
} from '../data.js';
import { S } from '../state.js';
import { on, emit } from '../bus.js';
import { sellPriceFresh } from '../economy.js';
import { foes, slugs, spawnFoe, spawnRock, despawn } from '../scene/entities.js';
import { burst } from '../scene/fx.js';
import {
  takeHull, giveHull, turnProps, hullShape, takeCrate, giveCrate, takePest, givePest, takeHeart, giveHeart, dressHeart
} from '../scene/sights.js';
import { joinWave } from './leg.js';
import { shipPos } from './pose.js';
import { origin, berthOf, gapBetween, dangerAt, countryBetween, windAt, oreAt, wantedAt, nearestTo } from './places.js';
import { distanceWords } from './guide.js';
import { bearingOf } from './nav.js';

/**
 * Everything out there this trip.
 *
 * `at` is where it is now, in the WORLD. `over` is done with, one way or
 * another, and nothing more is said about it. `word` is what its mark says.
 * @type {Array<Object>}
 */
export const sights = [];

const _v = new Vector3(), _w = new Vector3(), _up = new Vector3(0, 1, 0), _turn = new Quaternion();
const how = { colour: 0, stone: 0, size: 1, dir: _up, delay: 0 };

/* ============================================================
   LAYING THE SKY OUT
   ============================================================ */

/** Dice that give the same run every time for the same square of the same trip. */
function diceFor(a, b, c) {
  let n = (SIGHTS.seed ^ Math.imul(a + 101, 73856093) ^ Math.imul(b + 1009, 19349663) ^ Math.imul(c + 5003, 83492791)) | 0;
  return () => {
    n = n + 0x6D2B79F5 | 0;
    let t = Math.imul(n ^ n >>> 15, 1 | n);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
/** For what is only pretty. The flight step's own dice are part of how a trip plays out, and this has no say in that. */
const twinkle = diceFor(1, 2, 3);
const between = (dice, r) => r[0] + (r[1] - r[0]) * dice();

/** How near a spot is to the straight line between two others. */
function offLine(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t, p.z - a.z - dz * t);
}

/** The height docks round here stand at, by how near each is. Planet figures. */
function heightAbout(x, z) {
  let sum = 0, all = 0;
  for (const n of STATIONS) {
    const p = PLACES[n], pull = 1 / ((x - p.x) ** 2 + (z - p.z) ** 2 + 9e4);
    sum += p.y * pull; all += pull;
  }
  return sum / all;
}

/** Is a WORLD spot out of everybody's way. */
function clear(at) {
  if (nearestTo(at).gap < SIGHTS.clearOfDock) return false;
  if (windAt(at).gap < SIGHTS.offWind) return false;
  for (const s of sights) if (!s.moves && s.at.distanceTo(at) < SIGHTS.apart) return false;
  _v.copy(at).add(origin);
  for (let i = 0; i < STATIONS.length; i++) for (let j = 0; j < i; j++) {
    if (offLine(_v, PLACES[STATIONS[i]], PLACES[STATIONS[j]]) < SIGHTS.offLane) return false;
  }
  return true;
}

function add(kind, at, more) {
  const s = Object.assign({
    kind, at, gap: Infinity, moves: false, over: false,
    /** has she been near enough to know what it is, and is it all done */
    known: false, word: '', markWithin: SIGHTS.seen, look: 0,
    /** when it last let off smoke, or a light, by the leg's clock */
    puffed: -1e9, next: 0,
    hull: null
  }, more);
  sights.push(s);
  return s;
}

/** One of the things that stay where they are, in a square of the planet. */
function fill(cx, cz, trip) {
  const dice = diceFor(cx, cz, trip), C = SIGHTS.cell;
  const chance = dice();
  for (let n = 0; n < SIGHTS.tries; n++) {
    const x = (cx + dice()) * C, z = (cz + dice()) * C;
    // On a clear height between two decks of cloud, or nobody would ever see it.
    const deck = Math.round(heightAbout(x, z) / SKY.cloudLayerGap) * SKY.cloudLayerGap;
    const y = Math.max(SIGHTS.lowest, deck + (dice() * 2 - 1) * SIGHTS.heightSpread);
    const at = new Vector3(x - origin.x, y - origin.y, z - origin.z);
    const wild = dangerAt(at).level >= 0.5;
    if (chance >= (wild ? SIGHTS.wild : SIGHTS.chance)) return;
    if (!clear(at)) continue;
    const W = SIGHTS.weights;
    let pick = dice() * (W.wreck + W.distress + W.lode);
    if ((pick -= W.wreck) < 0) layWreck(at, wild, dice);
    else if ((pick -= W.distress) < 0) layDistress(at, wild, dice);
    else layLode(at, dice);
    return;
  }
}

function layWreck(at, wild, dice) {
  const W = SIGHTS.wreck, crates = [];
  const n = W.crates + (wild ? 1 : 0), turn = dice() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = turn + i / n * 6.28 + dice() * 0.5, r = between(dice, W.reach);
    crates.push({
      at: new Vector3(at.x + Math.cos(a) * r, at.y + (dice() - 0.6) * 14, at.z + Math.sin(a) * r),
      // A finished crate in the first of them, and scrip and ore by turns.
      good: i === 0 ? GOOD_KEYS[dice() * GOOD_KEYS.length | 0] : '',
      scrip: i > 0 && i % 2 ? Math.round(between(dice, W.scrip)) : 0,
      ore: i > 0 && !(i % 2) ? oreAt(at, dice()) : '',
      spin: dice() - 0.5, gone: false, coming: 0, mesh: null
    });
  }
  add('wreck', at, {
    word: 'SMOKE', crates, left: n, yaw: dice() * 6.28, phase: dice() * 6.28,
    side: dice() < 0.5 ? -1 : 1, trap: wild && dice() < W.trap
  });
}

function layDistress(at, wild, dice) {
  const D = SIGHTS.distress, pests = [];
  const n = wild ? D.foesWild : D.foes;
  for (let i = 0; i < n; i++) pests.push({ r: between(dice, D.ring), a: i / n * 6.28, tilt: (dice() - 0.5) * 0.9, down: false, mesh: null, foe: null });
  add('distress', at, {
    word: 'FLARES', pests, yaw: dice() * 6.28, phase: dice() * 6.28,
    dock: STATIONS[dice() * STATIONS.length | 0], roused: false, thanks: -1, way: new Vector3()
  });
}

function layLode(at, dice) {
  const L = SIGHTS.lode, ore = oreAt(at, dice()), chunks = [];
  chunks.push({ at: at.clone(), heart: true, gone: false, rock: null });
  const turn = dice() * 6.28;
  for (let i = 0; i < L.chunks; i++) {
    // Round it on a ball, evenly, so that no two are in each other's way.
    const y = 1 - 2 * (i + 0.5) / L.chunks, r = Math.sqrt(1 - y * y), a = turn + i * 2.39996, far = between(dice, L.reach);
    chunks.push({ at: new Vector3(at.x + Math.cos(a) * r * far, at.y + y * far * 0.8, at.z + Math.sin(a) * r * far), heart: false, gone: false, rock: null });
  }
  add('lode', at, { word: 'GLINT', ore, chunks, heart: null, spin: 0.05 + dice() * 0.05 });
}

/** The other haulers, one to a lane, each on a long loop up one side of it and down the other. */
function layHaulers(trip) {
  const H = SIGHTS.hauler;
  for (let i = 0; i < STATIONS.length; i++) for (let j = i + 1; j < STATIONS.length; j++) {
    const a = STATIONS[i], b = STATIONS[j], dice = diceFor(i, j, trip + 7777);
    if (gapBetween(a, b) > H.laneMost) continue;
    if (a !== S.at && b !== S.at && dice() >= H.chance) continue;
    const A = berthOf(a), B = berthOf(b), way = B.clone().sub(A).normalize();
    // Round another dock's front door is no place for a lane.
    let busy = false;
    for (const n of STATIONS) if (n !== a && n !== b && offLine(PLACES[n], PLACES[a], PLACES[b]) < 300) busy = true;
    if (busy) continue;
    A.addScaledVector(way, H.turnAt); B.addScaledVector(way, -H.turnAt);
    const flat = new Vector3(way.x, 0, way.z).normalize(), side = new Vector3(-flat.z, 0, flat.x);
    const long = A.distanceTo(B), round = Math.PI * H.side;
    add('hauler', new Vector3(), {
      moves: true, word: 'HAULER', markWithin: H.seen, a: A, b: B, way, flat, side, long, round,
      start: dice() * 2 * (long + round), dir: new Vector3(), dock: dice() < 0.5 ? a : b, says: dice() * 4 | 0, hailed: false
    });
  }
}

/**
 * The barge, off to one side of the road she is setting out on (or of one she
 * might have, if she has not said), on a road of its own that goes near no dock.
 */
function layBarge(trip) {
  const B = SIGHTS.barge;
  const dice = diceFor(31, 17, trip);
  if (S.runs < FOES.barge.fromRun || dice() >= B.chance) return;
  const long = FOES.barge.speed * B.clearFor;
  const near = STATIONS.filter(n => n !== S.at).sort((a, b) => gapBetween(S.at, a) - gapBetween(S.at, b));
  const to = berthOf(S.course || near[dice() * 3 | 0]);
  const over = Math.hypot(to.x, to.z);
  for (let n = 0; n < 40; n++) {
    const a = between(dice, B.along), r = between(dice, B.aside) * (dice() < 0.5 ? -1 : 1) / over, c = dice() * 6.28;
    const from = new Vector3(to.x * a - to.z * r, 0, to.z * a + to.x * r), dir = new Vector3(Math.cos(c), 0, Math.sin(c));
    const deck = Math.round(heightAbout(from.x + origin.x, from.z + origin.z) / SKY.cloudLayerGap) * SKY.cloudLayerGap;
    from.y = deck - origin.y + dice() * SIGHTS.heightSpread;
    let open = true;
    for (let k = 0; k <= long && open; k += 150) open = nearestTo(_v.copy(from).addScaledVector(dir, k)).gap > SIGHTS.clearOfDock;
    if (!open) continue;
    add('barge', from.clone(), { moves: true, word: 'SMOKE', from, dir, since: 0, foe: null });
    return;
  }
}

/** Lay out the whole planet for a trip. Called as she casts off. */
export function layOut() {
  clearSights();
  const trip = S.stats.legsFlown, C = SIGHTS.cell;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const n of STATIONS) {
    const p = PLACES[n];
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  for (let cx = Math.floor((x0 - SIGHTS.margin) / C); cx * C < x1 + SIGHTS.margin; cx++) {
    for (let cz = Math.floor((z0 - SIGHTS.margin) / C); cz * C < z1 + SIGHTS.margin; cz++) fill(cx, cz, trip);
  }
  layHaulers(trip);
  layBarge(trip);
  said.clear();
  lastHail = -1e9;
}

/** Put everything away. */
export function clearSights() {
  for (const s of sights) {
    if (s.hull) { giveHull(s.hull); s.hull = null; }
    if (s.crates) for (const c of s.crates) dropCrate(c);
    if (s.pests) for (const p of s.pests) dropPest(p);
    if (s.heart) { giveHeart(s.heart); s.heart = null; }
  }
  sights.length = 0;
}
on('leg:start', layOut);
on('leg:end', clearSights);

function dropCrate(c) { if (c.mesh) { giveCrate(c.mesh); c.mesh = null; } }
function dropPest(p) { if (p.mesh) { givePest(p.mesh); p.mesh = null; } }

/* ============================================================
   A FRAME OF IT
   ============================================================ */

/**
 * Move everything on by a frame.
 * @param {import('./leg.js').Leg} leg
 * @param {number} dt @param {number} t elapsed seconds
 * @param {{hit:boolean, on:boolean, from:Vector3, to:Vector3}} beam the mining beam
 */
export function stepSights(leg, dt, t, beam) {
  let barge = false;
  for (let i = 0; i < sights.length; i++) {
    const s = sights[i];
    if (s.over) continue;
    if (s.kind === 'hauler') along(s, leg.t);
    else if (s.kind === 'barge' && !s.foe) s.at.copy(s.from).addScaledVector(s.dir, FOES.barge.speed * (leg.t - s.since));
    s.gap = s.at.distanceTo(shipPos);
    if (s.kind === 'wreck') stepWreck(s, leg, dt, t, beam);
    else if (s.kind === 'distress') stepDistress(s, leg, dt, t);
    else if (s.kind === 'lode') stepLode(s, leg, dt);
    else if (s.kind === 'hauler') stepHauler(s, leg, dt);
    else stepBarge(s, leg);
    if (s.kind === 'barge' && !s.over && s.gap < SIGHTS.seen) barge = true;
    if (s.hull) shoulder(s);
  }
  // At most one barge a trip, and not a second while this one is about.
  leg.bargeAbout = barge;
}

/** Say once what a thing turned out to be. */
function know(s, word) {
  if (s.known || s.gap > SIGHTS.known) return;
  s.known = true;
  s.word = word;
  emit('sight:near', { kind: s.kind, pos: s.at.clone() });
}

/** Bring the ship itself into the picture when she is near enough, and take it out. */
function hullOf(s, look) {
  if (!s.hull && s.gap < SIGHTS.show) { s.hull = takeHull(look); s.hull.position.copy(s.at); }
  else if (s.hull && s.gap > SIGHTS.show + 40) { giveHull(s.hull); s.hull = null; }
  return s.hull;
}

/** A light far off is drawn bigger, so that it is there to be seen, and one close to is not a wall of it. */
const lampSize = gap => Math.max(0.25, Math.min(2, gap / 420));

/**
 * A column of smoke. When she first comes near enough there has to have been
 * smoke going up all along, so what would already be there is put there.
 */
function smoke(s, leg, colour) {
  if (s.gap > SIGHTS.begin) return;
  const M = SIGHTS.smoke;
  how.stone = colour; how.size = 1; how.dir = _up;
  let at = Math.max(s.puffed + M.every, leg.t - M.past);
  for (; at <= leg.t; at += M.every) {
    how.delay = at - leg.t;
    if (s.kind === 'barge' && !s.foe) _v.copy(s.at).addScaledVector(s.dir, FOES.barge.speed * how.delay);
    else _v.copy(s.at);
    burst('plume', _v, how);
    s.puffed = at;
  }
  how.delay = 0;
}

/**
 * She cannot fly through a hull. It costs her nothing: she is shouldered off
 * it, gently, because this is somebody to visit and not a thing to crash into.
 *
 * Her shots stop on one as well, and do nothing.
 */
function shoulder(s) {
  for (let i = slugs.length - 1; i >= 0; i--) {
    _v.copy(slugs[i].position).sub(s.hull.position);
    if (_v.lengthSq() > hullShape.half * hullShape.half) continue;
    _v.applyQuaternion(_turn.copy(s.hull.quaternion).invert());
    if (Math.hypot(_v.x, _v.y - hullShape.high) > hullShape.radius) continue;
    how.dir = _w.subVectors(shipPos, slugs[i].position).normalize();
    burst('clang', slugs[i].position, how);
    despawn(slugs[i]);
    slugs.splice(i, 1);
  }
  const room = hullShape.radius + SHIP.hitRadius + SIGHTS.berth;
  if (s.gap > hullShape.half + room) return;
  for (let k = -1; k <= 1; k++) {
    _v.set(0, hullShape.high, k * hullShape.half * 0.6).applyQuaternion(s.hull.quaternion).add(s.hull.position);
    _w.subVectors(shipPos, _v);
    const d = _w.length();
    if (d < room && d > 1e-3) shipPos.addScaledVector(_w, (room - d) / d);
  }
}

/* ---------- the wreck ---------- */

function stepWreck(s, leg, dt, t, beam) {
  const W = SIGHTS.wreck;
  // Emptied, she lies where she is but burns no more, so that nobody goes a
  // long way back to one they have already been to.
  if (s.left) smoke(s, leg, SIGHTS.smoke.wreck);
  const g = hullOf(s, 'wreck');
  if (!g) { for (const c of s.crates) dropCrate(c); return; }
  g.position.y = s.at.y + Math.sin(t * 0.3 + s.phase) * 1.4;
  g.rotation.set(-W.nose, s.yaw, s.side * W.list + Math.sin(t * 0.23 + s.phase) * 0.05, 'YXZ');
  know(s, 'WRECK');

  if (s.trap && s.gap < W.springs && !leg.active && leg.nearGap > SIGHTS.clearOfDock / 2) spring(s, leg);

  for (let i = 0; i < s.crates.length; i++) {
    const c = s.crates[i];
    if (c.gone) continue;
    if (!c.mesh) { c.mesh = takeCrate(); c.mesh.position.copy(c.at); c.mesh.rotation.set(c.spin * 5, c.spin * 9, 0); }
    c.mesh.rotation.y += c.spin * dt;
    c.mesh.rotation.x += c.spin * 0.6 * dt;
    if (!c.coming) {
      c.mesh.position.y = c.at.y + Math.sin(t * 0.5 + i * 2) * 0.8;
      if (c.mesh.position.distanceTo(shipPos) < W.take || onBeam(c.mesh.position, beam, W.grip)) c.coming = 0.01;
      continue;
    }
    // Home, faster the longer it has been at it, as the ore does.
    c.coming += dt;
    c.mesh.position.lerp(shipPos, 1 - Math.exp(-W.homeRate * c.coming * dt * 4));
    const left = c.mesh.position.distanceTo(shipPos);
    c.mesh.scale.setScalar(Math.min(1, 0.3 + left / 16));
    if (left > 3 && c.coming < 4) continue;
    dropCrate(c);
    c.gone = true;
    s.left--;
    stow(c, s.left);
    if (s.left) continue;
    s.markWithin = 0;
    emit('sight:done', { kind: 'wreck', pay: 0, pos: s.at.clone() });
  }
}

/** What was in it, stowed. */
function stow(c, left) {
  let ore = '', n = 0;
  if (c.ore) {
    ore = c.ore;
    let aboard = 0;
    for (const k in S.ore) aboard += S.ore[k];
    n = Math.min(SIGHTS.wreck.ore, S.hold - aboard);
    // No room for it, so it goes for scrip. A crate with nothing in it is a swindle.
    if (n <= 0) { ore = ''; c.scrip = SIGHTS.wreck.scrip[0]; } else S.ore[ore] += n;
  }
  if (c.good) S.goods[c.good]++;
  if (c.scrip) S.scrip += c.scrip;
  emit('sight:take', { good: c.good, ore, amount: n, scrip: c.scrip, left, pos: shipPos.clone() });
}

/** Is a spot on the mining beam. */
function onBeam(p, beam, grip) {
  if (!beam.on) return false;
  _v.subVectors(beam.to, beam.from);
  _w.subVectors(p, beam.from);
  const k = Math.max(0, Math.min(1, _w.dot(_v) / Math.max(1e-6, _v.lengthSq())));
  return _w.addScaledVector(_v, -k).lengthSq() < grip * grip;
}

/** They were behind it all along. */
function spring(s, leg) {
  const W = SIGHTS.wreck;
  s.trap = false;
  _w.subVectors(s.at, shipPos).normalize();
  _w.multiplyScalar(W.behind).add(s.at);
  for (let i = 0; i < W.trapSize; i++) spawnFoe('stinger', _w);
  joinWave(W.trapSize, 'trap');
  emit('sight:trap', { pos: s.at.clone() });
}

/* ---------- the ship in trouble ---------- */

function stepDistress(s, leg, dt, t) {
  const D = SIGHTS.distress;
  if (s.thanks >= 0) { goOn(s, leg, dt, t); return; }

  if (s.gap < SIGHTS.begin && leg.t >= s.next && !s.roused) {
    s.next = leg.t + D.flareEvery;
    how.colour = SIGHTS.flare; how.delay = 0; how.dir = _up; how.size = 1;
    _v.copy(s.at); _v.y += 6;
    burst('flareUp', _v, how);
    _v.y += D.flareUp;
    how.size = lampSize(s.gap);
    burst('flare', _v, how);
  }

  if (s.roused) tally(s, leg);
  const g = hullOf(s, s.dock);
  if (!g) { for (const p of s.pests) dropPest(p); return; }
  // She cannot shake them off, and is trying to.
  g.rotation.set(Math.sin(t * 0.7 + s.phase) * 0.08, s.yaw + Math.sin(t * 0.33 + s.phase) * 0.35, Math.sin(t * 0.9 + s.phase) * 0.18, 'YXZ');
  turnProps(g, dt * SHIP.propFull);
  know(s, 'SHIP IN TROUBLE');

  if (s.roused || s.thanks >= 0) return;
  let shot = false;
  for (let i = 0; i < s.pests.length; i++) {
    const p = s.pests[i];
    if (p.down) continue;
    if (!p.mesh) p.mesh = takePest();
    const a = p.a + t * D.turn * 6.28;
    p.mesh.position.set(s.at.x + Math.cos(a) * p.r, s.at.y + 2 + Math.sin(a * 2 + i) * 4 + Math.sin(a) * p.r * p.tilt, s.at.z + Math.sin(a) * p.r);
    // Nose along the way it is going. They are built nose to minus z.
    p.mesh.lookAt(_v.set(p.mesh.position.x + Math.sin(a), p.mesh.position.y, p.mesh.position.z - Math.cos(a)));
    if (!shot) shot = slugNear(p.mesh.position);
  }
  if (s.gap < D.rouse || shot) rouse(s);
}

/**
 * They are on her now, and are drifters like any others. Count them off.
 * However far she has been led: the fight goes where it goes.
 */
function tally(s, leg) {
  const D = SIGHTS.distress;
  // Shot down, or beaten off, is all one to the ship they were on.
  let busy = false, up = false;
  for (const p of s.pests) {
    if (p.down) continue;
    if (p.foe) {
      const u = p.foe.userData;
      if (u.hp <= 0 || s.gap < D.leave && (u.fleeing || !p.foe.parent)) { p.down = true; p.foe = null; continue; }
      if (p.foe.parent && !u.fleeing) { busy = true; continue; }
      p.foe = null;
    }
    up = true;
  }
  if (busy) return;
  if (up) {
    // She has gone, and so they are back at it. Nobody comes to any harm.
    s.roused = false;
    return;
  }
  s.thanks = leg.t;
  s.word = '';
  s.markWithin = 0;
  berthOf(nearestTo(s.at).name, s.way).sub(s.at).normalize();
  S.scrip += D.pay;
  emit('sight:done', { kind: 'distress', pay: D.pay, pos: s.at.clone() });
}

/** The drifters leave the ship they were on and come for her. */
function rouse(s) {
  s.roused = true;
  let n = 0;
  for (const p of s.pests) {
    if (p.down || !p.mesh) continue;
    const f = spawnFoe('stinger', p.mesh.position);
    f.position.copy(p.mesh.position);
    f.quaternion.copy(p.mesh.quaternion);
    // It carries on the way it was going, and has to come about.
    f.userData.dir.set(0, 0, -1).applyQuaternion(f.quaternion);
    f.userData.vel.copy(f.userData.dir).multiplyScalar(p.r * SIGHTS.distress.turn * 6.28);
    p.foe = f;
    dropPest(p);
    n++;
  }
  joinWave(n, 'rescue');
}

/** Saved. It rocks from side to side to say so, and goes on its way. */
function goOn(s, leg, dt, t) {
  const D = SIGHTS.distress, since = leg.t - s.thanks;
  if (s.gap > SIGHTS.show && since > D.waveFor) {
    if (s.hull) { giveHull(s.hull); s.hull = null; }
    s.over = true;
    return;
  }
  s.at.addScaledVector(s.way, D.pace * Math.min(1, since / 5) * dt);
  const g = hullOf(s, s.dock);
  if (!g) return;
  g.position.copy(s.at);
  const want = Math.atan2(-s.way.x, -s.way.z), k = Math.min(1, dt * 0.6);
  let off = want - g.rotation.y;
  off = Math.atan2(Math.sin(off), Math.cos(off));
  const rock = since < D.waveFor ? Math.sin(since * 2.6) * D.wave * Math.sin(since / D.waveFor * Math.PI) : 0;
  g.rotation.set(g.rotation.x * (1 - k), g.rotation.y + off * k, rock, 'YXZ');
  turnProps(g, dt * SHIP.propFull);
  if (since < D.waveFor && leg.t >= s.next) {
    s.next = leg.t + 1.6;
    how.colour = SIGHTS.thanks; how.size = 0.4; how.delay = 0; how.dir = _up;
    _v.copy(s.at); _v.y += 8;
    burst('flareUp', _v, how);
    _v.y += 20;
    burst('flare', _v, how);
  }
}

/** Is one of her shots about to go by a spot. */
function slugNear(p) {
  for (let i = 0; i < slugs.length; i++) if (slugs[i].position.distanceToSquared(p) < 60) return true;
  return false;
}

/* ---------- the mother lode ---------- */

function stepLode(s, leg, dt) {
  const L = SIGHTS.lode, heart = s.chunks[0];
  if (s.gap < SIGHTS.begin && s.gap > 60 && leg.t >= s.next) {
    s.next = leg.t + between(twinkle, L.glintEvery);
    // Off one face or another of whatever is still there.
    const c = s.chunks[twinkle() * s.chunks.length | 0];
    if (!c.gone) {
      how.colour = ORE[s.ore].col; how.size = lampSize(s.gap) * (c.heart ? 1.3 : 1); how.delay = 0;
      burst('glint', _v.copy(shipPos).sub(c.at).normalize().multiplyScalar(c.heart ? L.heart : 2).add(c.at), how);
    }
  }
  know(s, 'MOTHER LODE');

  // The great rock is only a picture of itself until she is near enough to
  // work it, and then it is a chunk like any other, in the same place.
  if (!heart.gone && !heart.rock) {
    if (!s.heart && s.gap < SIGHTS.show) { s.heart = takeHeart(s.ore); s.heart.position.copy(s.at); }
    if (s.heart) s.heart.rotation.y += s.spin * dt;
  }
  if (s.heart && (s.gap > SIGHTS.show + 40 || heart.gone)) { giveHeart(s.heart); s.heart = null; }

  let left = 0;
  for (const c of s.chunks) {
    if (c.rock && !c.rock.parent) {
      // Gone from the sky: worked out, or only left behind (see `updateRocks`).
      if (!c.rock.userData.behind) c.gone = true;
      c.rock = null;
    }
    if (c.gone) continue;
    left++;
    if (!c.rock && s.gap < L.lay) lay(s, c);
  }
  if (left) return;
  s.over = true;
  emit('sight:done', { kind: 'lode', pay: 0, pos: s.at.clone() });
}

function lay(s, c) {
  const r = spawnRock(c.at.x, c.at.y, c.at.z, s.ore), u = r.userData, L = SIGHTS.lode;
  c.rock = r;
  u.lode = true;
  if (!c.heart) { u.grow = 0; r.scale.setScalar(0.001); return; }
  dressHeart(r, s.ore);
  u.heart = true;
  u.size = L.heart;
  u.yield = L.heartYield;
  u.tough = L.heartTough;
  u.hp = L.heartHits;
  u.hitR = L.heart + SHIP.hitRadius;
  u.warnR = u.hitR;
  u.spin.set(0, s.spin, 0);
  r.scale.setScalar(L.heart);
  if (s.heart) { r.rotation.copy(s.heart.rotation); giveHeart(s.heart); s.heart = null; }
  else r.rotation.set(0, 0, 0);
}

/* ---------- somebody else going about their work ---------- */

/** Where on its loop a hauler is by now. */
function along(s, t) {
  const R = SIGHTS.hauler.side;
  let u = (s.start + t * SIGHTS.hauler.pace) % (2 * (s.long + s.round));
  if (u < s.long) {
    s.at.copy(s.a).addScaledVector(s.way, u).addScaledVector(s.side, R);
    s.dir.copy(s.way);
  } else if ((u -= s.long) < s.round) {
    const a = u / R;
    s.at.copy(s.b).addScaledVector(s.side, R * Math.cos(a)).addScaledVector(s.flat, R * Math.sin(a));
    s.dir.copy(s.flat).multiplyScalar(Math.cos(a)).addScaledVector(s.side, -Math.sin(a));
  } else if ((u -= s.round) < s.long) {
    s.at.copy(s.b).addScaledVector(s.way, -u).addScaledVector(s.side, -R);
    s.dir.copy(s.way).negate();
  } else {
    const a = (u - s.long) / R;
    s.at.copy(s.a).addScaledVector(s.side, -R * Math.cos(a)).addScaledVector(s.flat, -R * Math.sin(a));
    s.dir.copy(s.flat).multiplyScalar(-Math.cos(a)).addScaledVector(s.side, Math.sin(a));
  }
}

function stepHauler(s, leg, dt) {
  const H = SIGHTS.hauler;
  if (s.gap < SIGHTS.seen && s.gap > 120 && leg.t >= s.next) {
    s.next = leg.t + H.lampEvery;
    how.colour = 0xffe2a8; how.size = lampSize(s.gap) * 0.7; how.delay = 0;
    burst('glint', _v.copy(s.at).addScaledVector(s.dir, hullShape.half), how);
  }
  const g = hullOf(s, s.dock);
  if (!g) return;
  g.position.copy(s.at);
  g.lookAt(_v.copy(s.at).sub(s.dir));
  turnProps(g, dt * SHIP.propFull);
  if (s.hailed || s.gap > H.hail || leg.active || leg.t < lastHail + H.hailGap) return;
  s.hailed = true;
  s.markWithin = 0;
  lastHail = leg.t;
  emit('sight:hail', { from: s.dock, words: tell(s, leg), pos: s.at.clone() });
}

let lastHail = -1e9;
/** What she has been told already this trip. Nobody says it twice. */
const said = new Set();

const EIGHTHS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'];
/** A direction over the ground, as a pilot says it. */
const compass = (x, z) => EIGHTHS[Math.round(bearingOf(x, z) / (Math.PI / 4)) % 8];
/** Which way a place is and how far, from her. */
function wayTo(at) {
  return distanceWords(at.distanceTo(shipPos)) + ' ' + compass(at.x - shipPos.x, at.z - shipPos.z) + ' of here';
}

/**
 * Something true and worth knowing, worked out as it is said. Each hauler has
 * a thing it would sooner talk about, and what a dock is paying is always so.
 * @returns {string}
 */
function tell(s, leg) {
  for (let i = 0; i < 4; i++) {
    const line = NEWS[(s.says + i) % NEWS.length](s, leg);
    if (line && !said.has(line.key)) { said.add(line.key); return line.words; }
  }
  return price(s.dock).words;
}

/** The nearest one of a kind she has not been to. */
function nearestOf(kind, within) {
  let best = null;
  for (const o of sights) if (o.kind === kind && !o.over && !o.known && o.markWithin && o.gap < within && (!best || o.gap < best.gap)) best = o;
  return best;
}

function price(dock) {
  const good = wantedAt(dock)[0] || GOOD_KEYS.reduce((a, b) => sellPriceFresh(b, dock) > sellPriceFresh(a, dock) ? b : a);
  return { key: 'price ' + dock, words: dock + ' gives ' + sellPriceFresh(good, dock) + ' scrip for a ' + GOOD_NAME[good] + '.' };
}

const NEWS = [
  () => {
    const o = nearestOf('lode', SIGHTS.hauler.lodeWithin);
    return o && { key: 'lode', words: 'There is a mother lode of ' + ORE[o.ore].name.toLowerCase() + ', ' + wayTo(o.at) + '.' };
  },
  s => price(s.dock),
  (s, leg) => {
    // The one on her road, or else the one she is right beside.
    let name = leg.course ? countryBetween(leg.near, leg.course) : '';
    if (!name) for (const c of COUNTRY) {
      if (Math.hypot(shipPos.x + origin.x - c.x, shipPos.z + origin.z - c.z) < c.r + 700) name = c.name;
    }
    return name && { key: 'country ' + name, words: 'Watch out in ' + name.replace(/^The /, 'the ') + '. It is thick with drifters.' };
  },
  (s, leg) => {
    const w = windAt(shipPos);
    if (leg.riding || w.gap > SIGHTS.hauler.windWithin || w.gap < 60) return null;
    const height = Math.abs(w.off.y) > 40 ? ', ' + distanceWords(Math.abs(w.off.y)) + (w.off.y > 0 ? ' up' : ' down') : '';
    const over = Math.hypot(w.off.x, w.off.z);
    return {
      key: 'wind ' + w.name,
      words: w.name + ' blows ' + compass(w.way.x, w.way.z) + '. Find it ' + (over > 40 ? distanceWords(over) + ' ' + compass(w.off.x, w.off.z) : 'right here') + height + '.'
    };
  }
];
// One in trouble comes before all of it.
const news0 = NEWS[0];
NEWS[0] = (s, leg) => {
  const o = nearestOf('distress', SIGHTS.hauler.callWithin);
  if (o && !said.has('call')) return { key: 'call', words: 'Somebody needs help, ' + wayTo(o.at) + '. Look for the flares.' };
  return news0(s, leg);
};

/* ---------- the barge, minding its own business ---------- */

function stepBarge(s, leg) {
  if (s.foe) {
    const u = s.foe.userData;
    s.at.copy(s.foe.position);
    if (u.wreck) { s.over = true; return; }
    smoke(s, leg, SIGHTS.smoke.barge);
    if (!u.fleeing && s.foe.parent) return;
    // She has let it go. It is not running from her: it goes on as it was.
    if (s.foe.parent) { foes.splice(foes.indexOf(s.foe), 1); despawn(s.foe); }
    s.foe = null;
    s.from.copy(s.at);
    s.since = leg.t;
    s.word = 'ORE BARGE';
    s.markWithin = SIGHTS.seen;
    if (u.podsLeft < FOES.barge.pods.length) s.over = true;
    return;
  }
  // Another one has come out of the cloud at her, and one is enough.
  if (leg.hadBoss && !s.known) { s.over = true; return; }
  // It has got to where it was going.
  if (leg.t - s.since > SIGHTS.barge.clearFor && s.gap > SIGHTS.seen) { s.over = true; return; }
  smoke(s, leg, SIGHTS.smoke.barge);
  if (s.gap > SIGHTS.barge.meet || leg.boss) return;

  const f = spawnFoe('barge');
  f.position.copy(s.at);
  f.userData.baseY = s.at.y;
  f.userData.dir.copy(s.dir);
  f.userData.road = true;
  s.foe = f;
  s.markWithin = 0;
  s.known = true;
  leg.boss = f;
  leg.bossReady = false;
  leg.hadBoss = true;
  emit('foe:spawn', { kind: 'barge' });
  joinWave(1, 'barge');
}
