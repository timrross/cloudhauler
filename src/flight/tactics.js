/**
 * What a drifter is trying to do.
 *
 * A stinger used to steer at her and go by, once, and a stopped ship had one
 * going round and round it for ever. Now each has something in mind. It comes
 * in fast, slows to line up its shot, breaks away one of four ways, and then
 * goes to work to get back IN FRONT of her, because it may only shoot from
 * where she can see it. A grabber gets out on her flank, keeps pace with her
 * there, and goes for her when it is ready.
 *
 * NOTHING HERE MOVES ANYTHING. It says which way the nose should be and how
 * hard to burn, and wing.js finds out where that gets it. So a clever idea
 * from here is still carried out by something heavy.
 *
 * HOW GOOD THEY ARE IS WHERE SHE IS. `skill` is how bad the country was where
 * it came at her, 0 in open sky and 1 in the worst of it, and every pair in
 * FOES is [open sky, worst]. What makes a shot fair is not a pair and never
 * changes. See `stingerGun` in update.js.
 */

import * as THREE from 'three';
import { FOES, GUN } from '../data.js';
import { foes, rocks } from '../scene/entities.js';
import { shipPos, shipFwd, shipRight, shipUp } from './pose.js';

const _to = new THREE.Vector3(), _spot = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
/** Which way the nose should go. Read by update.js straight after `think`. */
export const want = new THREE.Vector3();
/** How hard to burn, and how much harder than usual it may turn. */
export const order = { burn: 1, hard: 1, leave: false };

/** Between the open sky's number and the worst country's. */
export const by = (pair, skill) => pair[0] + (pair[1] - pair[0]) * skill;

/** The first time it is thought about: who it is, and how good. */
function wake(u, danger) {
  if (!(u.skill >= 0)) u.skill = Math.max(0, Math.min(1, danger));
  const F = FOES[u.kind];
  u.tank = by(F.boostFor, u.skill);
  u.most = Math.round(by(F.passes, u.skill));
  u.stay = by(F.stay, u.skill);
  u.age = 0;
  u.road = shipFwd.clone();
  u.doing = 'close';
  u.since = 0;
  u.watched = 0;
  u.slip = 0;
  u.slipRest = 0;
  // Two of them do not come at her from the same side.
  let port = 0;
  for (let i = 0; i < foes.length; i++) if (foes[i].userData !== u && foes[i].userData.hand) port += foes[i].userData.hand;
  u.hand = port > 0 ? -1 : port < 0 ? 1 : Math.random() < 0.5 ? -1 : 1;
}

function go(u, doing) { u.doing = doing; u.since = 0; }

/**
 * Steer to be at a spot and moving with her when it gets there.
 * @param {number} most how hard it may burn
 */
function joinAt(o, u, spot, shipVel, most, W) {
  // The velocity that closes on it, and then some for what it has wrong now.
  want.copy(spot).sub(o.position);
  const far = want.length(), top = W.push * most / W.along;
  want.setLength(Math.min(far * 0.8, top)).add(shipVel);
  const pace = want.length();
  _v.copy(want).sub(u.vel);
  want.addScaledVector(_v, 0.45);
  const nose = want.lengthSq() > 1e-6 ? want.dot(u.dir) / want.length() : 1;
  // Facing the wrong way, going harder only makes it worse.
  order.burn = nose < -0.2 ? -0.5 : Math.min(most, pace * W.along / W.push) * Math.max(0.35, nose);
}

/** Where she will be when it can get to her, near enough. */
function ahead(o, u, shipVel, out, share = 1) {
  const gap = out.copy(shipPos).sub(o.position).length(), pace = Math.max(12, u.vel.length());
  return out.copy(shipPos).addScaledVector(shipVel, Math.min(2.5, gap / pace) * share);
}

/** Keep out of each other's way, and off the rocks and the barge. */
function mind(o, u, shipVel) {
  // And of her, for a stinger that is on its way round and not on its way in.
  // Not back the way it came, for she may be coming that way too: out to
  // whichever side it is going to go by her on.
  if (u.kind === 'stinger' && (u.doing === 'reset' || u.breaking > 0)) {
    _v.copy(o.position).sub(shipPos);
    _w.copy(u.vel).sub(shipVel);
    const when = -_v.dot(_w) / Math.max(1, _w.lengthSq());
    if (when > 0 && when < 2.5) {
      _v.addScaledVector(_w, when);
      const miss = _v.length();
      if (miss < FOES.clearOfHer) want.addScaledVector(miss > 0.5 ? _v : _v.copy(shipUp), (1 - miss / FOES.clearOfHer) * 2.5 / Math.max(miss, 0.5));
    }
  }
  for (let i = 0; i < foes.length; i++) {
    const f = foes[i];
    if (f === o || f.userData.latched > 0) continue;
    const clear = f.userData.kind === 'barge' ? FOES.clearOfBarge : FOES.clearOfEachOther;
    _v.copy(o.position).sub(f.position);
    const d = _v.length();
    if (d < clear && d > 1e-3) want.addScaledVector(_v, (1 - d / clear) * 1.6 / d);
  }
  const pace = u.vel.length();
  if (pace < 4) return;
  _w.copy(u.vel).divideScalar(pace);
  const look = pace * FOES.looksAhead;
  for (let i = 0; i < rocks.length; i++) {
    const r = rocks[i];
    _v.copy(r.position).sub(o.position);
    const on = _v.dot(_w);
    if (on < 0 || on > look) continue;
    _v.addScaledVector(_w, -on);
    const off = _v.length(), clear = r.scale.x + FOES.clearOfRock;
    if (off < clear) want.addScaledVector(off > 0.05 ? _v : _v.copy(shipUp), -1.3 * (1 - on / look) / Math.max(off, 0.05));
  }
}

/**
 * Slip out from under her sights. It is a shove from the side thrusters, so
 * it is soon spent, and it is on its new line afterwards.
 */
function dodge(o, u, range, dt) {
  const D = FOES.dodge;
  u.slipRest -= dt;
  if (u.slip > 0) { u.slip -= dt; u.vel.addScaledVector(u.slipWay, D.push * dt); return; }
  const on = -_to.dot(shipFwd);
  u.watched = on > D.sights && range < GUN.slugRange * 0.7 ? u.watched + dt : 0;
  if (u.watched < D.after || u.slipRest > 0) return;
  u.watched = 0;
  u.slipRest = D.rest;
  if (Math.random() > by(D.chance, u.skill)) return;
  u.slip = D.lasts;
  // Whichever way across her line it is going already, more or less.
  u.slipWay.copy(shipRight).multiplyScalar(u.vel.dot(shipRight) >= 0 ? 1 : -1).addScaledVector(shipUp, Math.random() - 0.5).normalize();
  u.rolling = (u.slipWay.dot(shipRight) > 0 ? -1 : 1) * Math.PI * 2;
}

/**
 * Think for a stinger or a grabber: fills in `want` and `order`.
 * @param {THREE.Group} o @param {number} danger how bad the country is here
 * @param {THREE.Vector3} shipVel how she is moving, wind and all
 * @param {number} dt @param {number} t
 */
export function think(o, danger, shipVel, dt, t) {
  const u = o.userData;
  if (!u.doing) wake(u, danger);
  u.age += dt; u.since += dt;
  // The way she is making on the whole, which is not every way she swings her nose.
  u.road.lerp(shipFwd, 1 - Math.exp(-dt / FOES.roadOver));
  order.burn = 1; order.hard = 1; order.leave = false;
  _to.copy(shipPos).sub(o.position);
  const range = _to.length();
  if (range > 1e-4) _to.divideScalar(range); else _to.copy(u.dir);

  if (u.kind === 'stinger') stinger(o, u, range, shipVel, dt); else grabber(o, u, range, shipVel, dt, t);
  if (!(u.aiming > 0)) { want.normalize(); mind(o, u, shipVel); dodge(o, u, range, dt); }

  // The boost comes out of a tank, which fills again when it is let alone.
  const full = by(FOES[u.kind].boostFor, u.skill);
  if (u.winded) order.burn = Math.min(1, order.burn);
  if (order.burn > 1) {
    u.tank -= dt;
    if (u.tank <= 0) { u.tank = 0; u.winded = true; }
  } else {
    u.tank = Math.min(full, u.tank + dt * FOES.boostBack);
    if (u.tank > full * FOES.boostAgain) u.winded = false;
  }
}

function stinger(o, u, range, shipVel, dt) {
  const F = FOES.stinger, boost = F.boost;
  // How fast the two of them are closing, and so how long there is.
  const closing = _v.copy(u.vel).sub(shipVel).dot(_to), left = closing > 1 ? range / closing : 99;
  const before = -_to.dot(shipFwd);      // 1 dead ahead of her, -1 dead astern

  if (u.breaking > 0) {
    u.breaking -= dt;
    want.copy(u.breakDir);
    order.burn = boost; order.hard = F.breakHard;
    if (u.breaking <= 0) {
      if (u.passes >= u.most || u.age > u.stay) order.leave = true;
      go(u, 'reset');
    }
    return;
  }
  // Too near, or soon to be. Not in the middle of a shot, unless it would hit her.
  // Going round her it may pass a good deal nearer, for it is not coming at her.
  const nearest = u.doing === 'reset' ? F.resetClear : 1;
  if ((range < F.breakRange * nearest || left < F.breakTime * nearest) && (!(u.aiming > 0) || left < F.breakTime * 0.6)) { breakOff(o, u); want.copy(u.breakDir); order.burn = boost; order.hard = F.breakHard; return; }
  // Lined up and lit. It holds as it is, which is her chance at it.
  if (u.aiming > 0) { aimOff(o, u, range, shipVel); order.burn = F.runBurn; return; }
  if (u.age > u.stay || (u.passes > 0 && range > F.giveUpRange && before < 0)) { order.leave = true; return; }

  if (u.doing === 'reset') {
    const most = by(F.resetMost, u.skill);
    /*
     * Out to one side and past her, so that it can turn in where she will see
     * it. A spot that goes along with her, on the side it is on already: the
     * short way round is through her bag.
     */
    _spot.copy(shipPos)
      .addScaledVector(u.road, F.resetAhead)
      .addScaledVector(_v.crossVectors(u.road, shipUp).normalize(), u.hand * F.resetAside)
      .addScaledVector(shipUp, F.resetAbove * u.high);
    joinAt(o, u, _spot, shipVel, boost, F.wing);
    // Will there be room for a shot, by the time it has come about and she has come on?
    _v.copy(o.position).sub(shipPos).addScaledVector(shipVel, -F.aboutFor);
    // It settles for less the longer it has been at it, for she may be turning about.
    if (_v.length() > F.runFrom && _v.dot(shipFwd) > F.runBearing * (1 - u.since / most) * _v.length()) go(u, 'run');
    // It has burnt all it had and she is still in front. She has outrun it.
    else if (u.since > most) order.leave = true;
    return;
  }
  if (u.doing === 'close') {
    ahead(o, u, shipVel, _spot);
    want.copy(_spot).sub(o.position);
    order.burn = range > F.closeRange + 40 ? boost : 1;
    if (range < F.closeRange) go(u, 'run');
    return;
  }
  // The run in. Nose on her and easing off, so there is time to line it up.
  aimOff(o, u, range, shipVel);
  const off = u.dir.dot(_to);
  order.burn = off < 0.9 ? F.aboutBurn : F.runBurn;
  if (off < 0.9) order.hard = F.aboutHard;
  // She has gone by, or it has gone on too long. Round again.
  if (before < F.seenFrom || u.since > F.runMost) {
    u.passes++;
    if (u.passes >= u.most) order.leave = true;
    go(u, 'reset');
  }
}

/**
 * Nose on her, or on where she will be when a bolt gets there: some of the
 * way, the worse the country, and never so far off that it is not on her at
 * all, for that is what makes it a shot she can see is meant for her.
 */
function aimOff(o, u, range, shipVel) {
  const F = FOES.stinger;
  want.copy(_to);
  if (u.skill <= 0) return;
  _v.copy(shipVel).addScaledVector(_to, -shipVel.dot(_to)).multiplyScalar(u.skill * F.leads / FOES.bolt.speed);
  want.addScaledVector(_v, Math.min(1, Math.tan(F.aimCone * 0.85) / Math.max(1e-6, _v.length())));
}

/** Which way out: across her beam, over the top, underneath, or rolling across. */
function breakOff(o, u) {
  const F = FOES.stinger;
  u.breaking = F.breakSeconds;
  u.passes++;
  _v.copy(o.position).sub(shipPos);
  const off = _v.dot(shipRight);
  // Whichever side it is on, or if it is on neither, whichever it has a mind to.
  if (Math.abs(off) > 1.5) u.hand = off > 0 ? 1 : -1;
  const pick = Math.floor(Math.random() * 4), out = F.breaks[pick];
  u.high = out.up >= 0 ? 1 : -1;
  u.breakDir.copy(_to).multiplyScalar(out.on)
    .addScaledVector(shipRight, u.hand * out.side)
    .addScaledVector(shipUp, out.up).normalize();
  if (out.roll) u.rolling = -u.hand * Math.PI * 2;
}

function grabber(o, u, range, shipVel, dt, t) {
  const G = FOES.grabber;
  if (u.age > u.stay) { order.leave = true; return; }
  if (u.doing === 'close') go(u, 'stalk');

  if (u.doing === 'stalk') {
    // Out on her bow, going along with her, and never quite still.
    const near = by(G.stalkFor, u.skill), sway = Math.sin(t * G.weaveRate + u.phase);
    _spot.copy(shipPos)
      .addScaledVector(u.road, G.stalkAhead)
      .addScaledVector(_v.crossVectors(u.road, shipUp).normalize(), u.hand * (G.stalkAside + sway * G.weave))
      .addScaledVector(shipUp, Math.cos(t * G.weaveRate * 0.7 + u.phase) * G.weave * 0.6);
    joinAt(o, u, _spot, shipVel, u.tank > G.keeps && o.position.distanceTo(_spot) > G.stalkNear * 1.5 ? G.boost : 1.1, G.wing);
    if (o.position.distanceTo(_spot) < G.stalkNear) u.ready = (u.ready || 0) + dt;
    // Never got near her, with all it had. She has outrun it.
    if (u.since > G.stalkMost && range > G.lungeFrom) { order.leave = true; return; }
    if (u.ready > near || u.since > G.stalkMost) { u.ready = 0; u.passes++; u.nearest = 1e9; go(u, 'lunge'); }
    return;
  }
  if (u.doing === 'lunge') {
    // Everything it has, at where she is going to be.
    ahead(o, u, shipVel, _spot);
    want.copy(_spot).sub(o.position);
    _v.copy(want).normalize().multiplyScalar(u.vel.length()).sub(u.vel);
    want.normalize().addScaledVector(_v, 0.03);
    order.burn = u.dir.dot(_to) > 0.3 ? G.boost : 0.3;
    order.hard = G.lungeHard;
    u.nearest = Math.min(u.nearest, range);
    // It has gone by her. It cannot stop, so it has to come round.
    if (range > u.nearest + G.missedBy || u.since > G.lungeMost) {
      if (u.passes >= u.most) order.leave = true;
      _v.copy(o.position).sub(shipPos);
      u.hand = _v.dot(shipRight) >= 0 ? 1 : -1;
      go(u, 'round');
    }
    return;
  }
  // Braking, and bringing its nose about.
  want.copy(_to);
  order.burn = -1;
  order.hard = 1.3;
  if (u.since > G.roundFor) go(u, 'stalk');
}

/** Gone: turned away from her and burning, from whatever way it had on. */
export function flee(o) {
  want.copy(o.position).sub(shipPos);
  if (want.lengthSq() < 1e-6) want.copy(shipFwd).negate();
  want.normalize().addScaledVector(shipUp, FOES.flee.rise);
  order.burn = 1; order.hard = 1;
}

/** How many of them have an eye lit. They take turns. */
export function lit() {
  let n = 0;
  for (let i = 0; i < foes.length; i++) if (foes[i].userData.kind === 'stinger' && foes[i].userData.aiming > 0) n++;
  return n;
}
