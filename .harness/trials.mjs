/* Targeted trials. Each one drives the real modules and asserts a fact. */
import { THREE, flyLeg, M, reset, world, E, D, S, U, BUS, L, setEnd, KEYS, touch, SOLID, standNear, POSE, NAVMOD, PLACE, ECON, WORK, resetState, CHART, HANDS, GUIDE, YARD, SIGHT, AIRMOD, WING } from './sim.bundle.mjs';
const hands = () => { for (const k of Object.keys(KEYS)) KEYS[k] = false; };

let fails = 0;
/** Moored at the first dock with no course set, so she casts off facing north. */
function moorHome() { S.at = 'Cinder Dock'; S.course = null; }

const ok = (name, cond, extra) => {
  if (!cond) fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};

/* ---- 1. THE NULL STEAL PATH: zero ore, only the mission crate aboard ---- */
{
  const st = S; hands();
  const on = BUS.on;

  let threw = null, steals = [], dmg = [], legEnded = false;
  const offs = [
    on('grabber:steal', p => steals.push(p)),
    on('ship:damage', p => dmg.push(p))
  ];
  setEnd(() => { legEnded = true; });

  st.mode = 'flight';
  st.hullMax = D.START.hullMax; st.hull = st.hullMax; st.hold = 24; st.gunLevel = 1; st.runs = 0;
  for (const k of D.ORE_KEYS) st.ore[k] = 0;
  for (const k of D.GOOD_KEYS) st.goods[k] = 0;
  st.goods.coil = 1;                                   // ONLY the mission crate
  st.missions = [{ good: 'coil', qty: 1, station: 'Vaneport', pay: 80 }];

  U.resetFlight();
  moorHome(); L.startLeg();
  const g = E.spawnFoe('grabber');
  L.leg.alive = 1; L.leg.active = true; L.leg.total = 1;
  g.userData.latched = D.FOES.grabber.latchSeconds;
  g.userData.hp = D.FOES.grabber.latchHp;

  try {
    for (let i = 0; i < 60 && !legEnded; i++) U.stepFlight(0.05, i * 0.05);
  } catch (e) { threw = e; }

  ok('null steal path does not throw', !threw, threw ? String(threw) : '');
  ok('mission crate is not stolen', st.goods.coil === 1, `coil=${st.goods.coil}`);
  ok('steal reported kind "nothing"', steals.length === 1 && steals[0].kind === 'nothing',
    JSON.stringify(steals));
  ok('empty handed grab damaged the hull instead',
    dmg.length === 1 && dmg[0].source === 'grab' && dmg[0].amount === D.FOES.grabber.emptyHandedDamage,
    JSON.stringify(dmg.map(d => d.source + ':' + d.amount)));
  offs.forEach(f => f());
  L.endLeg(false);
}

/* ---- 2. THE SAME, BUT WITH A SPARE CRATE: it must take the spare ---- */
{
  const st = S; hands();
  const on = BUS.on;

  let steals = [];
  const off = on('grabber:steal', p => steals.push(p));
  setEnd(() => {});

  st.mode = 'flight'; st.hullMax = D.START.hullMax; st.hull = st.hullMax;
  for (const k of D.ORE_KEYS) st.ore[k] = 0;
  for (const k of D.GOOD_KEYS) st.goods[k] = 0;
  st.goods.coil = 1;      // the contract crate
  st.goods.valve = 1;     // a spare, and the cheapest
  st.missions = [{ good: 'coil', qty: 1, station: 'Vaneport', pay: 80 }];

  U.resetFlight(); moorHome(); L.startLeg();
  const g = E.spawnFoe('grabber');
  L.leg.alive = 1; L.leg.active = true; L.leg.total = 1;
  g.userData.latched = D.FOES.grabber.latchSeconds;
  for (let i = 0; i < 40; i++) U.stepFlight(0.05, i * 0.05);

  ok('spare crate taken, contract crate untouched',
    st.goods.coil === 1 && st.goods.valve === 0 && steals[0] && steals[0].good === 'valve',
    `coil=${st.goods.coil} valve=${st.goods.valve}`);
  off(); L.endLeg(false);
}

/* ---- 3. THE LEG-NULL DISCIPLINE ON THE NEW BRANCH ---- */
{
  const st = S; hands();

  let ended = null, threw = null;
  // Exactly what main.js does: the sim asks to end, the caller tears the leg down.
  setEnd(c => { ended = c; L.endLeg(c); });

  // Read off the constant rather than written down, so retuning the damage
  // scale cannot quietly turn this into a test of nothing.
  st.mode = 'flight';
  st.hullMax = D.START.hullMax;
  st.hull = D.FOES.grabber.emptyHandedDamage;   // exactly enough to zero it
  for (const k of D.ORE_KEYS) st.ore[k] = 0;
  for (const k of D.GOOD_KEYS) st.goods[k] = 0;
  st.goods.coil = 1;
  st.missions = [{ good: 'coil', qty: 1, station: 'Vaneport', pay: 80 }];

  U.resetFlight(); moorHome(); L.startLeg();
  const g = E.spawnFoe('grabber');
  L.leg.alive = 1; L.leg.active = true; L.leg.total = 1;
  g.userData.latched = D.FOES.grabber.latchSeconds;
  try {
    for (let i = 0; i < 60 && ended === null; i++) U.stepFlight(0.05, i * 0.05);
    // Frames after the leg has gone must be no-ops, not throws.
    for (let i = 0; i < 5; i++) U.stepFlight(0.05, 99);
  } catch (e) { threw = e; }

  ok('empty handed grab that zeroes the hull ends the leg cleanly',
    ended === true && !threw && L.currentLeg() === null,
    threw ? String(threw) : `ended=${ended} leg=${L.currentLeg()}`);
}

/* ---- 4. HAZARD GLOW HONESTY: does a lit chunk actually hit ---- */
{
  const st = S; hands();
  setEnd(() => {});

  const rows = [];
  let litTrue = 0, litFalse = 0;
  for (let off = 0; off <= 6.0; off += 0.1) {
    st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
    U.resetFlight(); moorHome(); L.startLeg();
    // Chunks hang still in the atmosphere and SHE flies at them, so the sweep
    // has to have the engines open or she never reaches it. The arrows are the
    // throttle now; W and S are the helm.
    KEYS.arrowup = true;
    // Fix the chunk scale so the sweep is comparable across offsets.
    const r = E.spawnRock(off, 0, -140);
    r.scale.setScalar(1.35);
    r.userData.hitR = D.SHIP.hitRadius + 1.35;
    r.userData.warnR = r.userData.hitR * D.ROCKS.warnScale;
    let lit = 0, crash = false;
    for (let i = 0; i < 400 && E.rocks.length; i++) {
      const before = st.hull;
      L.currentLeg().rockTimer = 1e9;   // only the chunk under test is in the sky
      U.stepFlight(1 / 60, i / 60);
      if (E.rocks[0] && E.rocks[0].userData.danger) lit++;
      if (st.hull < before) crash = true;
    }
    if (lit > 0) { if (crash) litTrue++; else litFalse++; }
    rows.push([off.toFixed(1), lit, crash]);
    L.endLeg(false);
  }
  const share = litTrue / (litTrue + litFalse);
  ok('most lit chunks really do hit', share >= 0.65,
    `${litTrue} lit-and-hit vs ${litFalse} lit-and-missed, ${(share * 100).toFixed(0)}% honest`);
  const edge = rows.filter(r => r[1] > 0).map(r => r[0]);
  console.log(`      lit from x=${edge[0]} to x=${edge[edge.length - 1]}, ` +
    `last hitting offset x=${rows.filter(r => r[2]).map(r => r[0]).pop()}`);
}

/* ---- 5. THE SHIELD BUG: a chunk BEHIND a hostile must not eat the slug ---- */
{
  const st = S; hands();
  const on = BUS.on;
  setEnd(() => {});

  for (const [name, foeZ, rockZ, want] of [
    ['chunk behind hostile', -18, -22, 'foe'],
    ['chunk in front of hostile', -22, -18, 'rock']
  ]) {
    st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999; st.hold = 999;
    for (const k of D.ORE_KEYS) st.ore[k] = 0;
    U.resetFlight(); moorHome(); L.startLeg();
    L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;

    let got = null;
    const offs = [on('foe:hit', () => { got = got || 'foe'; }),
                  // The gun breaks ore, it does not mine it: a slug that
                  // meets a chunk chips it or shatters it.
                  on('rock:chip', () => { got = got || 'rock'; }),
                  on('rock:shatter', () => { got = got || 'rock'; })];

    const f = E.spawnFoe('stinger');
    f.position.set(0, 0, foeZ);
    const r = E.spawnRock(0, 0, rockZ);
    E.spawnSlug(0, 0, -16, new THREE.Vector3(0, 0, -1));
    U.stepFlight(0.05, 0);                   // one worst case frame, 9.5 units of travel

    ok(`${name} -> slug reaches the ${want}`, got === want, `got ${got}`);
    offs.forEach(x => x());
    L.endLeg(false);
  }
}

/* ---- 5b. THE TELEGRAPH: no shot arrives without a warning first ---- */
{
  const st = S; hands();
  setEnd(() => {});

  st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
  U.resetFlight(); moorHome(); L.startLeg();
  L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
  L.currentLeg().rockTimer = 1e9;

  // One stinger, held at a fixed range well outside its shooting distance so
  // the only thing under test is the gun.
  const f = E.spawnFoe('stinger');
  // Held out beyond its shooting distance, dead ahead, so the only thing
  // under test is the gun. Distances now, not world z.
  const HOLD_RANGE = D.FOES.stinger.fireFromRange + 12;
  const HOLD_Z = -HOLD_RANGE;
  f.userData.cool = 0.05;

  let firedAt = -1, aimSeenAt = -1, aimingWhenFired = null;
  let t = 0;
  for (let i = 0; i < 600 && firedAt < 0; i++) {
    f.position.set(0, 0, HOLD_Z);        // pinned, so closing cannot confuse it
    U.stepFlight(1 / 60, t);
    t += 1 / 60;
    if (aimSeenAt < 0 && f.userData.aiming > 0) aimSeenAt = t;
    if (E.bolts.length > 0) { firedAt = t; aimingWhenFired = f.userData.aiming; }
  }

  ok('a stinger does eventually shoot', firedAt > 0, `firedAt=${firedAt}`);
  ok('it lights up before it shoots', aimSeenAt > 0 && aimSeenAt < firedAt,
    `aim at ${aimSeenAt.toFixed(2)}s, shot at ${firedAt.toFixed(2)}s`);
  ok('the warning lasts about as long as it claims',
    Math.abs((firedAt - aimSeenAt) - D.FOES.stinger.aimSeconds) < 0.05,
    `${(firedAt - aimSeenAt).toFixed(2)}s of warning vs ${D.FOES.stinger.aimSeconds}s`);
  ok('the wind up is cleared once the shot goes', aimingWhenFired === 0, aimingWhenFired);

  // How long the player has, all in: the wind up plus the bolt's flight.
  const flight = HOLD_RANGE / D.FOES.bolt.speed;
  ok('a child gets over a second to move', D.FOES.stinger.aimSeconds + flight > 1.2,
    `${(D.FOES.stinger.aimSeconds + flight).toFixed(2)}s from light to impact`);

  L.endLeg(false);
}

/* ---- 5c. NO POINT BLANK SHOTS ---- */
{
  const st = S; hands();
  setEnd(() => {});

  st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
  U.resetFlight(); moorHome(); L.startLeg();
  L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
  L.currentLeg().rockTimer = 1e9;

  // Parked right on top of the ship, where a shot would be undodgeable.
  const f = E.spawnFoe('stinger');
  f.userData.cool = 0;
  let fired = false;
  for (let i = 0; i < 600 && !fired; i++) {
    f.position.set(0, 0, -(D.FOES.stinger.fireFromRange - 10));   // inside the bar
    U.stepFlight(1 / 60, i / 60);
    if (E.bolts.length > 0) fired = true;
  }
  ok('a stinger holds its fire once it is too close to dodge', !fired);
  L.endLeg(false);
}

/* ---- 5d. A GUN HAS TO BE BROUGHT TO BEAR ---- */
{
  const st = S; hands();
  setEnd(() => {});

  const R = D.FOES.stinger.fireFromRange + 30;

  /**
   * Hold a stinger at a fixed spot with a fixed heading and see whether it
   * can get a shot away inside eight seconds.
   * @param {number[]} dir the way its nose points
   */
  const tryToShoot = (dir) => {
    st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
    U.resetFlight(); moorHome(); L.startLeg();
    L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
    L.currentLeg().rockTimer = 1e9;
    for (const b of [...E.bolts]) E.despawn(b);
    E.bolts.length = 0;

    const f = E.spawnFoe('stinger');
    f.userData.cool = 0.05;
    let fired = false;
    for (let i = 0; i < 480 && !fired; i++) {
      // Pinned in place and pointing where we say, every frame, so its own
      // steering cannot quietly bring the nose round during the test.
      f.position.set(0, 0, -R);
      f.userData.dir.set(dir[0], dir[1], dir[2]).normalize();
      U.stepFlight(1 / 60, i / 60);
      if (E.bolts.length > 0) fired = true;
    }
    L.endLeg(false);
    return fired;
  };

  // Nose on her: it shoots, which is the control.
  ok('a stinger pointed at her can shoot', tryToShoot([0, 0, 1]));
  // Flown past: its gun points across her and it can do nothing until it turns.
  ok('one pointing across her cannot', !tryToShoot([1, 0, 0]));
  // And one pointing away is harmless.
  ok('one pointing away from her cannot', !tryToShoot([0, 0, -1]));
}

/* ---- 5e. THE SAME PROMISES, WITH WAY ON ---- */
{
  /*
   * 5b pins the stinger and stands the ship still, which is the kindest case
   * there is. A child is not standing still. She is at full ahead, flying
   * straight at the thing, and that is where every one of these used to
   * fail: the wind up began at 48 units and ended at 13, the shot could not
   * miss, and if it somehow did the stinger flew into her instead. So this
   * flies the real approach, head on, hands off the helm and off the trigger,
   * sixty times over, and counts what actually happens to her.
   */
  const st = S; hands();
  setEnd(() => {});

  // Seeded, so the share of shots that miss is the same on every run.
  const realRandom = Math.random;
  let a = 5150;
  Math.random = () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let x = Math.imul(a ^ a >>> 15, 1 | a);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };

  let shots = 0, hits = 0, rams = 0, quickest = 1e9;
  let litAt = -1, clock = 0;
  const offs = [
    BUS.on('bolt:fire', () => { shots++; }),
    BUS.on('ship:damage', p => {
      if (p.source === 'ram') rams++;
      if (p.source === 'bolt') { hits++; if (litAt >= 0) quickest = Math.min(quickest, clock - litAt); }
    })
  ];

  for (let run = 0; run < 60; run++) {
    st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
    U.resetFlight(); moorHome(); L.startLeg();
    // A wave is "up" with one hostile in it, so nothing else is launched.
    L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
    L.currentLeg().rockTimer = 1e9;
    KEYS.arrowup = true;

    // Up to speed first, or this is 5b again.
    for (let i = 0; i < 300; i++) { U.stepFlight(1 / 60, clock); clock += 1 / 60; }

    // Left to choose its own moment, as it would in a wave.
    const f = E.spawnFoe('stinger');
    litAt = -1;
    for (let i = 0; i < 600 && E.foes.length > 0; i++) {
      const was = f.userData.aiming > 0;
      U.stepFlight(1 / 60, clock);
      clock += 1 / 60;
      if (!was && f.userData.aiming > 0) litAt = clock;
    }
    L.endLeg(false);
  }
  for (const off of offs) off();
  Math.random = realRandom;
  hands();

  ok('with way on, a stinger still gets its shot off', shots >= 40, `${shots} shots in 60 passes`);
  ok('and it goes by her, it does not fly into her', rams === 0, `${rams} rams`);
  ok('some of those shots miss a ship that did nothing at all',
    hits <= shots * 0.75, `${hits} of ${shots} landed`);
  ok('and some still land, or there is nothing to dodge',
    hits >= shots * 0.1, `${hits} of ${shots} landed`);
  ok('from the eye lighting to the bolt arriving is about a second, at full ahead',
    quickest > 0.9, `quickest ${quickest.toFixed(2)}s`);
}

/* ---- 5f. ONLY FROM WHERE SHE CAN SEE IT, AND ONE BLOW AT A TIME ---- */
{
  const st = S; hands();
  setEnd(() => {});
  st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
  U.resetFlight(); moorHome(); L.startLeg();
  L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
  L.currentLeg().rockTimer = 1e9;

  // Dead astern, in range, nose on her, gun ready. Everything a shot needs
  // except being somewhere she could see it from.
  const f = E.spawnFoe('stinger');
  const range = D.FOES.stinger.fireFromRange + 12;
  let aimed = false, t = 0;
  for (let i = 0; i < 480; i++) {
    f.position.set(0, 0, range);            // she faces -z, so +z is astern
    f.userData.dir.set(0, 0, -1);
    f.userData.cool = 0;
    f.userData.breaking = 0;
    U.stepFlight(1 / 60, t); t += 1 / 60;
    if (f.userData.aiming > 0) aimed = true;
  }
  ok('a stinger dead astern never winds up a shot', !aimed && E.bolts.length === 0);

  // The same stinger put dead ahead does, so it is the bearing and nothing else.
  let aimedAhead = false;
  for (let i = 0; i < 480 && !aimedAhead; i++) {
    f.position.set(0, 0, -range);
    f.userData.dir.set(0, 0, 1);
    f.userData.cool = 0;
    f.userData.breaking = 0;
    U.stepFlight(1 / 60, t); t += 1 / 60;
    if (f.userData.aiming > 0) aimedAhead = true;
  }
  ok('put dead ahead, the same one does', aimedAhead);
  L.endLeg(false);

  // Two bolts arriving together, as a barge's salvo does.
  st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
  U.resetFlight(); moorHome(); L.startLeg();
  L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
  L.currentLeg().rockTimer = 1e9;
  let blows = 0;
  const off = BUS.on('ship:damage', p => { if (p.source === 'bolt') blows++; });
  const from = { position: new THREE.Vector3(0, 0, -6) };
  E.spawnBolt(from, new THREE.Vector3(0, 0, 1));
  E.spawnBolt(from, new THREE.Vector3(0, 0, 1));
  for (let i = 0; i < 30; i++) { U.stepFlight(1 / 60, t); t += 1 / 60; }
  ok('two bolts landing together cost one blow, not two', blows === 1, `${blows} blows`);
  ok('and both are spent', E.bolts.length === 0, `${E.bolts.length} still flying`);
  off();
  L.endLeg(false);
}

/* ---- 5g. THE DRIFTERS HAVE WEIGHT ---- */
{
  hands();
  setEnd(() => {});
  const F = D.FOES, V = THREE.Vector3;
  const realRandom = Math.random;
  let a = 7;
  const dice = () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let x = Math.imul(a ^ a >>> 15, 1 | a);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
  Math.random = dice;

  // Nothing burning and nothing to turn for: it goes on the way it was going.
  const W = F.stinger.wing;
  const winged = (dir, along) => { const u = { dir: new V(...dir).normalize() }; WING.giveWings(u, along); return u; };
  {
    const u = winged([0.3, 0.1, -1], 40), at = new V(), line = u.dir.clone();
    for (let i = 0; i < 60; i++) WING.flyOn(at, u, u.dir, 0, W, 1 / 60);
    const strayed = at.clone().addScaledVector(line, -at.dot(line)).length();
    ok('with nothing burning a drifter coasts, dead straight, and only the air slows it',
      strayed < 1e-6 && Math.abs(u.vel.length() - 40 * Math.exp(-W.along)) < 1e-6, `${u.vel.length().toFixed(2)} of 40 left after a second`);
  }
  {
    // Told to go back the way it came, it goes on past first.
    const u = winged([0, 0, -1], 40), at = new V();
    let far = 0;
    for (let i = 0; i < 240; i++) { WING.flyOn(at, u, new V(0.2, 0, 1), 1, W, 1 / 60); far = Math.min(far, at.z); }
    ok('told to turn back it runs on first, and then it comes', far < -15 && at.z > far + 20, `${-far.toFixed(0)} on, then ${(at.z - far).toFixed(0)} back`);
  }
  {
    // The same orders at three frame rates.
    const ends = [30, 60, 144].map(hz => {
      const u = winged([0, 0, -1], 29), at = new V();
      for (let i = 0; i < hz * 4; i++) { const t = i / hz; WING.flyOn(at, u, t < 1.5 ? new V(1, 0.3, 0) : new V(-0.4, 0, -1), t < 2.5 ? 2 : -0.5, W, 1 / hz); }
      return at;
    });
    const apart = Math.max(ends[0].distanceTo(ends[1]), ends[2].distanceTo(ends[1])), gone = ends[1].length();
    ok('it is the same flight at 30, 60 and 144 frames a second', apart < gone * 0.05, `${apart.toFixed(2)} apart after ${gone.toFixed(0)}`);
  }

  /** One of them, or more, and a pilot. `each` is given every frame of every one. */
  const fight = (kinds, skill, helm, secs, each) => {
    S.mode = 'flight'; S.hull = S.hullMax = 9999;
    U.resetFlight(); moorHome(); L.startLeg(); hands();
    L.leg.active = true; L.leg.alive = L.leg.total = kinds.length;
    POSE.shipPos.set(0, 900, 0);
    let t = 0;
    for (let i = 0; i < 240; i++) { helm(t); L.leg.rockTimer = 1e9; U.stepFlight(1 / 60, t); t += 1 / 60; }
    const fs = kinds.map(k => { const f = E.spawnFoe(k); f.userData.skill = skill; return f; });
    let i = 0;
    for (; i < secs * 60 && L.leg.alive > 0; i++) {
      helm(t); L.leg.rockTimer = 1e9;
      const was = fs.map(f => ({ at: f.position.clone(), vel: f.userData.vel.clone(), held: f.userData.latched > 0 }));
      const she = POSE.shipPos.clone();
      U.stepFlight(1 / 60, t); t += 1 / 60;
      she.subVectors(POSE.shipPos, she).multiplyScalar(60);
      if (each) fs.forEach((f, k) => { if (E.foes.includes(f)) each(f, was[k], she, i); });
    }
    // And on for a little, for those that are leaving.
    for (let j = 0; j < 90; j++) {
      const was = fs.map(f => ({ at: f.position.clone(), vel: f.userData.vel.clone(), held: f.userData.latched > 0 }));
      U.stepFlight(1 / 60, t); t += 1 / 60;
      if (each) fs.forEach((f, k) => { if (E.foes.includes(f)) each(f, was[k], new V(), i + j); });
    }
    const left = L.leg.alive;
    L.endLeg(false); hands();
    return { secs: i / 60, left };
  };
  const HELMS = {
    stopped: () => {}, ahead: () => { KEYS.arrowup = true; },
    weaving: t => { KEYS.arrowup = true; KEYS.a = t % 6 < 3; KEYS.d = !KEYS.a; }
  };

  let slidWhen = '';
  let jump = 0, slid = 0, longest = 0, open = 0, frames = 0;
  for (const kind of ['stinger', 'grabber']) for (const skill of [0, 1]) for (const helm of Object.keys(HELMS)) for (let run = 0; run < 2; run++) {
    const G = F[kind], r = fight([kind], skill, HELMS[helm], G.stay[1] + 30, (f, was) => {
      const u = f.userData;
      if (u.latched > 0 || was.held) return;
      frames++;
      const w = u.fleeing ? F.flee : G.wing, v = was.vel.length();
      const most = w.push * (u.fleeing ? 1 : G.boost) + (w.along + w.across + w.brake) * v + F.dodge.push;
      jump = Math.max(jump, was.vel.distanceTo(u.vel) * 60 / most);
      // What it covered, against what it was doing between the two frames.
      const off = f.position.clone().sub(was.at).multiplyScalar(60).sub(was.vel.clone().add(u.vel).multiplyScalar(0.5)).length();
      if (off > slid) { slid = off; slidWhen = `${kind} ${u.doing} ${u.fleeing ? 'leaving' : ''} at ${v.toFixed(0)}`; }
    });
    longest = Math.max(longest, r.secs); if (r.left > 0) open++;
  }
  ok('nothing a drifter does changes its way faster than its engine, its brakes and the air can', jump <= 1, `at most ${(jump * 100).toFixed(0)}% of what they could, over ${frames} frames`);
  ok('and it is never moved but by the way it has on', slid < 1, `${slid.toFixed(2)} units a second out at worst, ${slidWhen}`);
  ok('every fight comes to an end, whatever she does', open === 0, `${open} still open, longest ${longest.toFixed(0)}s`);

  // Left behind, it catches her up and gets in front. And it does it on the throttle.
  let astern = 0, before = 0, slow = 1e9, fast = 0;
  fight(['stinger'], 1, HELMS.ahead, 60, (f, was, she, i) => {
    const u = f.userData, d = f.position.clone().sub(POSE.shipPos).dot(POSE.shipFwd), v = u.vel.length();
    if (u.fleeing) return;
    if (u.passes > 0) { astern = Math.min(astern, d); if (astern < -30) before = Math.max(before, d); }
    if (i > 60) { slow = Math.min(slow, v); fast = Math.max(fast, v); }
  });
  ok('one that has gone by her at full ahead catches her up and gets in front again', astern < -30 && before > 60, `${-astern.toFixed(0)} astern, then ${before.toFixed(0)} ahead`);
  ok('it goes slower than she does and faster, in the one fight', slow < 20 && fast > 45, `${slow.toFixed(0)} to ${fast.toFixed(0)}, and she makes ${D.LEG.forwardSpeed}`);

  // They take turns, and in the worst country two at a time.
  const most = [0, 0];
  for (const skill of [0, 1]) for (let run = 0; run < 4; run++) {
    fight(['stinger', 'stinger', 'stinger'], skill, HELMS.stopped, 40, () => {
      most[skill] = Math.max(most[skill], E.foes.filter(f => f.userData.aiming > 0).length);
    });
  }
  ok('in open sky one eye is lit at a time, and in the worst country two', most[0] === 1 && most[1] === 2, `${most}`);

  // A grabber that lets go has her way on it.
  let let_go = null;
  fight(['grabber'], 0, HELMS.ahead, 40, (f, was, she) => { if (was.held && !(f.userData.latched > 0) && !let_go) let_go = f.userData.vel.clone().sub(she).length(); });
  for (let i = 0; i < 6 && let_go === null; i++) fight(['grabber'], 1, HELMS.ahead, 60, (f, was, she) => { if (was.held && !(f.userData.latched > 0) && !let_go) let_go = f.userData.vel.clone().sub(she).length(); });
  ok('a grabber that lets go of her has her way on it, and a shove', let_go !== null && Math.abs(let_go - F.grabber.pushOff) < 1.5, `${let_go === null ? 'never held her' : let_go.toFixed(1)} from hers`);

  // And a slug shoves what it hits, along its own line, by what it weighs.
  for (const kind of ['stinger', 'grabber']) {
    S.mode = 'flight'; U.resetFlight(); moorHome(); L.startLeg(); hands();
    L.leg.active = true; L.leg.alive = L.leg.total = 1; L.leg.rockTimer = 1e9;
    const f = E.spawnFoe(kind), u = f.userData;
    f.position.copy(POSE.shipPos).add(new V(0, 0, -60)); u.vel.set(3, 0, 5);
    const way = new V(0.2, 0.1, -1).normalize(), hp = u.hp;
    E.spawnSlug(f.position.x, f.position.y, f.position.z, way);
    // So short a frame that it has no time to do anything of its own. The slug is put there by hand.
    E.slugs[0].userData.at.copy(f.position).addScaledVector(way, -0.5);
    U.stepFlight(1e-6, 0);
    const got = u.vel.clone().sub(new V(3, 0, 5)), due = D.GUN.slugPush / F[kind].mass;
    ok(`a slug shoves a ${kind} along its own line, by what it weighs`, u.hp === hp - 1 && got.distanceTo(way.clone().multiplyScalar(due)) < 0.01, `${got.length().toFixed(2)} of ${due.toFixed(2)}`);
    L.endLeg(false);
  }

  Math.random = realRandom;
  hands();
}

/* ---- 6. POOLING: no geometry or material churn once warm ---- */
{
  const realGeo = THREE.BufferGeometry;
  let geoNew = 0, matNew = 0;
  const RealPoints = THREE.PointsMaterial, RealMesh = THREE.MeshBasicMaterial;

  // Count constructions by patching the prototypes' constructors via a proxy
  // on the classes entities.js already captured is not possible, so count
  // disposals plus live pool size instead: a pooled build disposes nothing.
  let disposals = 0;
  const patch = (cls) => {
    const d = cls.prototype.dispose;
    cls.prototype.dispose = function () { disposals++; return d.apply(this, arguments); };
  };
  patch(THREE.BufferGeometry);
  patch(THREE.Material);

  reset();
  for (let i = 0; i < 5; i++) {
    flyLeg({ seed: 900 + i, dtMode: 'fuzz', runs: 3, hullMax: D.START.hullMax + D.UPGRADES.plate.amount, hold: 24, gunLevel: 2, skill: 0.7 });
  }
  ok('no geometry or material disposal during play', disposals === 0, `${disposals} disposals over 5 legs`);
}

/* ---- 7. FUZZ: no crash, no NaN, no leak ---- */
{
  reset();
  let bad = 0, nan = 0, leak = 0, capped = 0, arrived = 0;
  for (let i = 0; i < 150; i++) {
    let r;
    try {
      r = flyLeg({
        seed: i * 7919, dtMode: ['fuzz', 'slow', 'fast'][i % 3],
        runs: i % 5, hullMax: D.START.hullMax + (i % 3) * D.UPGRADES.plate.amount, hold: 24 + (i % 3) * 12,
        gunLevel: 1 + (i % 3), ore: (i % 4) * 7, view: i % 2 ? 'cockpit' : 'chase',
        skill: [1, 0.7, 0.45, 0.2][i % 4]
      });
    } catch (e) { bad++; console.log('  threw:', e.message); continue; }
    if (!Number.isFinite(r.secs) || !Number.isFinite(S.hull)) nan++;
    if (r.kids !== 0) leak++;
    // The harness gives up a little after the game's own safety valve. A leg
    // that gets there did not END, it was abandoned, and everything measured
    // about it after that point is the harness talking to itself rather than
    // the game finishing a run. Without this the whole fuzz trial once passed
    // while not a single leg of it ever reached a conclusion.
    if (r.capped) capped++;
    if (!r.crashed) arrived++;
  }
  ok('150 fuzzed legs, no throw', bad === 0, `${bad} threw`);
  ok('150 fuzzed legs, no NaN', nan === 0);
  ok('150 fuzzed legs, world emptied every time', leak === 0, `${leak} leaked`);
  ok('150 fuzzed legs, every one of them actually ended', capped === 0,
    `${capped} were still flying when the harness gave up`);
  ok('and most of them got there', arrived >= 120, `${arrived}/150 arrived`);
}

/* ---- 8. GETTING THERE IS THE JOB: never arriving must never pay ---- */
{
  reset();

  // Flown in a circle on a jammed helm, so she is busy for the whole run and
  // never goes anywhere near the berth. `fire: false` puts the bot aside, and
  // with it out of the way the rudder stays where onFrame leaves it.
  const wandered = flyLeg({
    seed: 424242, dtMode: 'slow', fire: false,
    ore: 9, hullMax: D.START.hullMax,
    goods: { valve: 1 },
    mission: { good: 'valve', qty: 1, station: 'Vaneport', pay: 50 },
    onFrame: () => { KEYS.d = true; return false; }
  });
  KEYS.d = false;
  const aborts = S.stats.aborts;

  ok('nothing ends a trip but a berth, a wreck or a tow', wandered.capped,
    `${wandered.secs.toFixed(0)}s`);
  ok('and a tow puts her back where she cast off', S.at === 'Cinder Dock' && wandered.res.station === 'Cinder Dock', S.at);
  ok('so the contract is still owed',
    S.goods.valve === 1 && S.scrip === 0,
    `valve=${S.goods.valve} scrip=${S.scrip}`);
  ok('and the run is not counted', S.runs === 0, `runs=${S.runs}`);

  // A tow is not a wreck. The way back is the whole of the price of it.
  const ore = D.ORE_KEYS.reduce((a, k) => a + S.ore[k], 0);
  ok('a tow is not a wreck, so the hold comes home', ore === 27, `ore=${ore}`);
  ok('and the hull is not cut back to the limp home floor',
    S.hull === S.hullMax, `${S.hull}/${S.hullMax}`);
  ok('and it is not counted against her as an abort', S.stats.aborts === aborts,
    `aborts went ${aborts} -> ${S.stats.aborts}`);
  // The screen only has the result object to go on, so the flag has to reach it.
  ok('and the arrival screen is told, so it can say so',
    wandered.res && wandered.res.towed === true);
}

/* ---- 8c. THE LEDGER MUST NOT CONTRADICT ITSELF ---- */
{
  reset();
  /*
   * A full hold and no contract crate. The screen titled this ARRIVED EMPTY,
   * directly above its own line reading "Ore in the hold 24 / 24". Missing the
   * crate is not the same as coming home with nothing, and a child who has
   * just filled the hold should not be told they arrived empty.
   */
  const full = flyLeg({
    seed: 99001, dtMode: 'slow', ore: 8,
    goods: { valve: 0 },
    mission: { good: 'coil', qty: 1, station: 'Brass Pillar', pay: 99 }
  });
  ok('a leg flown with a full hold and no crate still moors', full.crashed === false);
  ok('it is not a delivery', full.res.delivered === false);
  ok('but the screen is told there is ore aboard, so it cannot say EMPTY',
    full.res.oreAboard > 0, `oreAboard=${full.res.oreAboard}`);
  ok('and it is not a tow either', full.res.towed === false);
  ok('and the contract is still hers', S.missions[0] && S.missions[0].good === 'coil');
}

/* ---- 8b. ...and flying it properly still pays ---- */
{
  reset();
  const flown = flyLeg({
    seed: 424242, dtMode: 'slow',
    goods: { valve: 1 },
    mission: { good: 'valve', qty: 1, station: 'Vaneport', pay: 50 }
  });

  ok('flying to the dock gets there', flown.crashed === false && !flown.capped, `${flown.secs.toFixed(0)}s`);
  ok('and that is where she is moored now', S.at === 'Vaneport' && S.visited.includes('Vaneport'), S.at);
  ok('with no course left over', S.course === null, `${S.course}`);
  ok('and a board of jobs for somewhere else', S.jobs.length === D.JOBS.count && S.jobs.every(j => j.station !== 'Vaneport'));
  ok('and that one does pay', S.scrip === 50 && S.goods.valve === 0,
    `scrip=${S.scrip} valve=${S.goods.valve}`);
  ok('and is counted as a run', S.runs === 1, `runs=${S.runs}`);
}

/* ---- 8d. AN OPEN SKY: any dock, any course, or none ---- */
{
  reset();
  const names = D.STATIONS;
  const away = [];
  for (const a of names) {
    const gaps = names.filter(b => b !== a).map(b => PLACE.gapBetween(a, b)).sort((x, y) => x - y);
    away.push(gaps);
    const step = ((D.PLACES[a].y % D.SKY.cloudLayerGap) + D.SKY.cloudLayerGap) % D.SKY.cloudLayerGap;
    ok(`${a} is moored in clear air`, step < 30 || step > D.SKY.cloudLayerGap - 30, `${step}`);
  }
  ok('no two docks are on top of each other', away.every(g => g[0] > 1500), away.map(g => g[0].toFixed(0)).join(' '));
  ok('every dock has another within about a minute and a half', away.every(g => g[0] < 95 * D.LEG.forwardSpeed));

  let there = 0, tried = 0;
  for (const a of names) for (const b of names) {
    if (a === b) continue;
    tried++;
    const r = flyLeg({ seed: 7000 + tried, dtMode: 'slow', at: a, to: b, hullMax: 50 });
    if (!r.crashed && S.at === b) there++;
  }
  ok('every dock can be flown to from every other', there === tried, `${there}/${tried}`);

  const roam = flyLeg({ seed: 5, dtMode: 'slow', to: null });
  ok('with no course set she can still cast off, and moor somewhere',
    !roam.crashed && S.at !== 'Cinder Dock', S.at);

  // Halfway to one dock, a change of mind.
  let turned = false;
  const swap = flyLeg({
    seed: 6, dtMode: 'slow', to: 'Vaneport', goods: { valve: 1 },
    onFrame: l => { if (!turned && l.t > 20) { turned = true; L.setCourse('Kettle Bay'); } return false; }
  });
  ok('the course can be changed in the air', !swap.crashed && S.at === 'Kettle Bay', S.at);
  ok('and the wrong dock does not pay the contract', S.scrip === 0 && S.missions[0] && S.missions[0].station === 'Vaneport');
  ok('which is still where she is steered for next', S.course === 'Vaneport', `${S.course}`);

  // At the right dock without the crates: made on the deck, handed over there.
  S.at = 'Vaneport';
  S.goods.valve = 0;
  ok('nothing is signed for without the crates', L.deliverHere().length === 0 && S.missions.length === 1);
  S.goods.valve = 1;
  ok('and with them made on the deck, it is', L.deliverHere().length === 1 && S.scrip > 0 && !S.missions.length && S.at === 'Vaneport');
}

/* ---- WHAT THE CHART SAYS ABOUT A DOCK ---- */
{
  const said = n => CHART.stationRows(n).filter(r => !r.more).map(r => r.text).join('; ');
  const row = (n, key) => { const r = CHART.stationRows(n).find(x => x.key === key); return r ? (r.label ? r.label + ' ' : '') + r.text : ''; };
  hands(); setEnd(() => {}); moorHome();
  S.mode = 'dock'; S.visited = ['Cinder Dock'];
  ok('the chart knows where she is moored', said('Cinder Dock') === 'You are moored here', said('Cinder Dock'));
  // 400 across, 2500 north and 300 up is 2550 units, which is 75 seconds at 34.
  ok('and how far, how long and how high another dock is',
    said('Vaneport') === '2.5 km, 1 min 15 s; 300 m higher; new to you', said('Vaneport'));
  S.visited.push('Vaneport'); S.deliveries.Vaneport = 0;
  ok('and stops calling it new once she has been', !said('Vaneport').includes('new to you'));
  ok('it says what a dock wants, and what for against here', row('Vaneport', 'wants') === 'Wants Ballast Charge 52 (32 here)', row('Vaneport', 'wants'));
  ok('but only hearsay of one she has not seen', row('Low Hollow', 'wants') === 'They say it wants Lamp Coil', row('Low Hollow', 'wants'));
  ok('and what rock is round it either way', row('Low Hollow', 'ore').includes('ferrite') && row('Vaneport', 'ore').includes('aetherite'));
  S.missions = [{ good: 'valve', qty: 2, station: 'Vaneport', pay: 100 }]; S.goods.valve = 1;
  ok('and which of her contracts are bound there', row('Vaneport', 'job') === 'Job 2 × Pressure Valve for 100, 1 made' && !row('Low Hollow', 'job'), row('Vaneport', 'job'));
  S.missions = []; S.goods.valve = 0;
  ok('times read as a person would say them',
    CHART.timeText(0) === '5 s' && CHART.timeText(34 * 58) === '1 min' && CHART.timeText(34 * 134) === '2 min 15 s',
    [0, 34 * 58, 34 * 134].map(CHART.timeText).join(' / '));

  // Cast off from somewhere that is not the middle of the chart, and move.
  S.at = 'Vaneport'; S.course = null; S.mode = 'flight';
  U.resetFlight(); L.startLeg();
  ok('in the air it measures from where she is on the planet', CHART.howFar('Vaneport') < 1 && Math.abs(CHART.howFar('Cinder Dock') - 2549.5) < 1,
    `${CHART.howFar('Vaneport')} ${CHART.howFar('Cinder Dock')}`);
  POSE.shipPos.set(0, -300, 0);
  ok('and how high from there too', said('Cinder Dock').includes('level') && said('Vaneport').includes('300 m higher'), said('Vaneport'));

  // Hands off her while the chart is up, whatever was being held.
  KEYS.w = true;
  HANDS.holdHands(true);
  ok('opening the chart lets go of the helm', HANDS.readSteering().ay === 0 && !HANDS.readFire());
  HANDS.holdHands(false);
  L.endLeg(false); moorHome();
}

/* ---- 8e. REASONS TO CHOOSE: what docks pay, what the sky is made of, and the book of contracts ---- */
{
  resetState(); S.mode = 'dock';
  const names = D.STATIONS;

  // The first board of all is an easy one, wherever she is.
  let single = true, near = true, cheap = true;
  for (let i = 0; i < 300; i++) {
    S.at = names[i % names.length]; ECON.rollJobs();
    if (S.jobs.some(j => j.qty !== 1)) single = false;
    if (names.some(n => n !== S.at && PLACE.secondsBetween(S.at, n) < PLACE.secondsBetween(S.at, S.jobs[0].station) - 0.01)) near = false;
    if (S.at === 'Cinder Dock' && S.jobs[0].good !== 'valve') cheap = false;
  }
  ok('a new pilot is only asked for single crates', single);
  ok('and the first of them is for the nearest dock, and quick to make', near && cheap);
  S.runs = 9; S.at = 'Cinder Dock'; let most = 0;
  for (let i = 0; i < 100; i++) { ECON.rollJobs(); for (const j of S.jobs) most = Math.max(most, j.qty); }
  ok('later there are bigger ones', most === D.JOBS.qtyMax);

  // Every route, by what its contracts pay for a minute of a pilot's time: the
  // flying at full ahead, and a minute and a bit to mine and make the crates.
  const MAKING = 70, rates = [];
  for (const a of names) {
    const sum = {}, n = {};
    S.at = a;
    for (let i = 0; i < 1500; i++) {
      ECON.rollJobs();
      for (const j of S.jobs) { sum[j.station] = (sum[j.station] || 0) + j.pay; n[j.station] = (n[j.station] || 0) + 1; }
    }
    for (const b of names) if (b !== a) rates.push([a, b, (sum[b] / n[b]) / ((PLACE.secondsBetween(a, b) + MAKING) / 60)]);
  }
  const mean = rates.reduce((t, r) => t + r[2], 0) / rates.length;
  rates.sort((x, y) => x[2] - y[2]);
  const lo = rates[0], hi = rates[rates.length - 1];
  ok('no route pays more than a quarter over the average, for the time it takes', hi[2] < mean * 1.25,
    `best ${hi[0]} to ${hi[1]} ${hi[2].toFixed(0)}, average ${mean.toFixed(0)} scrip a minute`);
  ok('and none pays less than three quarters of it', lo[2] > mean * 0.75, `worst ${lo[0]} to ${lo[1]} ${lo[2].toFixed(0)}`);

  // Danger is paid for, and it is still a choice and not the only one worth making.
  const risky = rates.filter(r => PLACE.countryBetween(r[0], r[1])), quiet = rates.filter(r => !PLACE.countryBetween(r[0], r[1]));
  const avg = list => list.reduce((t, r) => t + r[2], 0) / list.length;
  ok('some routes cross drifter country and most do not', risky.length >= 6 && risky.length < quiet.length, `${risky.length} of ${rates.length}`);
  ok('and those pay better for the time', avg(risky) > avg(quiet) * 1.02, `${avg(risky).toFixed(0)} against ${avg(quiet).toFixed(0)} scrip a minute`);

  S.at = 'Cinder Dock';
  let choice = true;
  for (let i = 0; i < 200; i++) { ECON.rollJobs(); if (new Set(S.jobs.map(j => j.station)).size !== D.JOBS.count) choice = false; }
  ok('a board never offers the same dock twice', choice);

  ok('every dock wants something', names.every(n => PLACE.wantedAt(n).length > 0 || n === 'Cinder Dock'), names.map(n => n + ':' + PLACE.wantedAt(n).join('+')).join(' '));
  for (const g of D.GOOD_KEYS) ok(`somebody wants ${g}, and somebody does not`,
    names.some(n => D.PLACES[n].pays[g] >= D.WANTS) && names.some(n => D.PLACES[n].pays[g] < 1));
  // What a dock that knows her adds must not make its route the only one worth
  // flying. The best route there is, with all its stars, against the average.
  S.at = hi[0];
  for (let i = 0; i < 9; i++) ECON.countDelivery(hi[1]);
  let starred = 0, seenJobs = 0;
  for (let i = 0; i < 3000; i++) { ECON.rollJobs(); for (const j of S.jobs) if (j.station === hi[1]) { starred += j.pay; seenJobs++; } }
  starred = starred / seenJobs / ((PLACE.secondsBetween(hi[0], hi[1]) + MAKING) / 60);
  ok('three stars at the end of the best route still keep it within a quarter', starred > hi[2] * (1 + 3 * D.STARS.pays * 0.6) && starred < mean * 1.25,
    `${starred.toFixed(0)} against ${mean.toFixed(0)}`);
  resetState(); S.mode = 'dock'; S.runs = 9;
  const stars = [];
  for (let i = 0; i <= 7; i++) { stars.push(ECON.starsAt('Vaneport')); ECON.countDelivery('Vaneport'); }
  ok('stars come at the first delivery, the third and the sixth, and stop', stars.join('') === '01122233' && ECON.toNextStar('Vaneport') === 0, stars.join(''));
  ok('and are only that dock\u0027s', ECON.starsAt('Kettle Bay') === 0 && ECON.toNextStar('Kettle Bay') === 1);
  ok('and lift what it gives for a spare', ECON.sellPriceFresh('ballast', 'Vaneport') === Math.round(95 * D.SPOT.fraction * 1.6 * (1 + 3 * D.STARS.pays)));

  // Does one job lie on the way to another.
  resetState(); S.mode = 'dock';
  ok('with nowhere to go, nothing is on the way', ECON.jobFit('Vaneport') === null);
  S.missions = [{ good: 'coil', qty: 1, station: 'Stormhook', pay: 1 }];
  const way = ECON.jobFit('Vaneport');
  ok('Vaneport is on the way to Stormhook', way && way.kind === 'before' && way.by === 'Stormhook' && way.extra < 20, JSON.stringify(way));
  ok('Low Hollow is not', ECON.jobFit('Low Hollow') === null);
  ok('and another for Stormhook adds nothing', ECON.jobFit('Stormhook').extra === 0);
  S.missions[0].station = 'Vaneport';
  ok('Stormhook is just past Vaneport', ECON.jobFit('Stormhook').kind === 'after' && ECON.jobFit('Stormhook').by === 'Vaneport');
  let pairs = 0;
  for (let i = 0; i < 1000; i++) {
    S.missions = []; S.course = null; S.at = names[i % names.length]; ECON.rollJobs(); ECON.takeJob(0);
    if (S.jobs.some(j => ECON.jobFit(j.station))) pairs++;
  }
  ok('most boards have a second job that fits the first', pairs > 500, `${pairs} in 1000`);

  // Where else a spare would do better.
  resetState(); S.mode = 'dock';
  ok('of a dock she has not seen, only the word is out', JSON.stringify(ECON.betterElsewhere('coil')) === '{"station":"Low Hollow","price":0}', JSON.stringify(ECON.betterElsewhere('coil')));
  S.visited.push('Low Hollow');
  ok('of one she has, the price', ECON.betterElsewhere('coil').price === ECON.sellPriceFresh('coil', 'Low Hollow'));
  S.at = 'Low Hollow'; S.visited = [...names];
  ok('and nothing is said where it already sells best', ECON.betterElsewhere('coil') === null);

  S.at = 'Low Hollow'; const there = ECON.sellPrice('coil');
  S.at = 'Kettle Bay'; const here = ECON.sellPrice('coil');
  ok('the same crate is worth more where it is wanted', there > here * 2, `${there} against ${here}`);

  // The sky round a dock is mostly that dock's ore, and the way between is a blend.
  PLACE.setOrigin('Cinder Dock');
  const share = (at, ore) => { let c = 0; for (let i = 0; i < 2000; i++) if (PLACE.oreAt(at, (i + 0.5) / 2000) === ore) c++; return c / 2000; };
  const reach = PLACE.berthOf('Ochre Reach'), hook = PLACE.berthOf('Stormhook');
  ok('there is ferrite round Ochre Reach', share(reach, 'ferrite') > 0.6, share(reach, 'ferrite').toFixed(2));
  ok('and aetherite round Stormhook', share(hook, 'aetherite') > 0.55, share(hook, 'aetherite').toFixed(2));
  ok('and little of the other at either', share(reach, 'aetherite') < 0.2 && share(hook, 'ferrite') < 0.2);
  const seen = share(hook, 'aetherite');
  PLACE.setOrigin('Vaneport');
  ok('wherever she cast off from', Math.abs(share(PLACE.berthOf('Stormhook'), 'aetherite') - seen) < 1e-9);

  // The book.
  resetState(); S.mode = 'dock'; ECON.rollJobs();
  let took = 0;
  while (ECON.takeJob(0)) took++;
  ok('she can carry three contracts and no more', took === D.JOBS.carry && S.missions.length === D.JOBS.carry && S.jobs.length === D.JOBS.count - D.JOBS.carry, `${took}`);
  ok('and steers for the first stop on the quickest way round them', S.course === ECON.bestRound(S.missions.map(m => m.station)).order[0], S.course);
  // What the deck called on the way has to be flown to on the way.
  S.missions = [{ good: 'coil', qty: 1, station: 'Ochre Reach', pay: 1 }]; S.at = 'Vaneport'; S.course = 'Ochre Reach';
  S.jobs = [{ good: 'valve', qty: 1, station: 'Kettle Bay', pay: 1 }];
  const said = ECON.jobFit('Kettle Bay'); ECON.takeJob(0);
  ok('a job on the way to where she is going is steered for first', said.kind === 'before' && S.course === 'Kettle Bay' && ECON.stopAfter() === 'Ochre Reach', `${S.course}, then ${ECON.stopAfter()}`);
  ECON.returnJob(1);
  ok('and handed back, she is steered as she was', S.course === 'Ochre Reach' && ECON.stopAfter() === '', `${S.course}`);
  S.at = 'Cinder Dock';
  S.missions = [
    { good: 'valve', qty: 2, station: 'Vaneport', pay: 100 },
    { good: 'valve', qty: 1, station: 'Kettle Bay', pay: 60 },
    { good: 'coil', qty: 1, station: 'Vaneport', pay: 70 }];
  S.goods.valve = 4; S.goods.coil = 1; S.scrip = 0;
  ok('crates for all of them are held back from sale', ECON.sellableCount('valve') === 1 && ECON.sellableCount('coil') === 0);
  S.at = 'Vaneport';
  const paid = L.deliverHere();
  ok('mooring pays every contract bound for that dock', paid.length === 2 && S.scrip === 170 && S.missions.length === 1);
  ok('and leaves the crates for the others', S.goods.valve === 2 && S.missions[0].station === 'Kettle Bay');
  S.jobs = []; ECON.returnJob(0);
  ok('a contract handed back goes back on the board', S.missions.length === 0 && S.jobs.length === 1);
  resetState();
}

/* ---- 8f. SHE IS TRIMMED FOR THE DOCK, AND THE AIR IS NOT THE SAME EVERYWHERE ---- */
{
  const names = D.STATIONS;
  const cast = (at, course) => {
    resetState(); hands(); S.mode = 'flight'; S.at = at; S.course = course;
    S.hullMax = 50; S.hull = 50;
    U.resetFlight(); L.startLeg(); L.leg.rockTimer = 1e9; L.leg.countdown = 1e9;
  };
  let ended = null, clock = 0;
  setEnd(c => { ended = c; });
  const fly = (secs, each) => { for (let i = 0; i < secs * 30 && ended === null; i++) { U.stepFlight(1 / 30, (clock += 1 / 30)); if (each && L.leg) each(L.leg); } };

  let there = 0; const lost = [];
  for (const a of names) for (const b of names) {
    if (a === b) continue;
    cast(a, b); ended = null; KEYS.arrowup = true;
    fly(240);
    if (ended === false && L.leg.arrived === b) there++; else lost.push(a + ' to ' + b);
    L.endLeg(false);
  }
  // The wind may carry a ship nobody is steering off her line, which is what steering is for.
  ok('with a course set, full ahead and hands off the helm nearly always gets there', there >= 34, `${there}/42, not ${lost.join(', ')}`);

  cast('Cinder Dock', null); ended = null; KEYS.arrowup = true; KEYS.w = true;
  let top = 0;
  fly(12, () => { top = Math.max(top, Math.asin(POSE.shipFwd.y)); });
  ok('holding the climb key takes her nose up and stops short of standing on her tail', top > 0.7 && top < 1.05, `${(top * 57.3).toFixed(0)} degrees`);
  KEYS.w = false; fly(6);
  ok('and with no course she settles back to level', Math.abs(POSE.shipFwd.y) < 0.02);
  L.endLeg(false);

  cast('Cinder Dock', 'Vaneport'); ended = null;
  POSE.faceShip(Math.PI); fly(0.1);
  ok('with the dock behind her she is told to turn round', /TURN ROUND/.test(GUIDE.readGuide(L.leg).words) && GUIDE.guide.lit, GUIDE.guide.words);
  L.endLeg(false);

  // The winds: near no berth, and worth getting into.
  const gaps = names.map(n => { PLACE.setOrigin(n); return PLACE.windAt({ x: 0, y: 0, z: 0 }).gap; });
  const closest = Math.min(...gaps);
  ok('no wind blows through a berth', closest > D.WIND.edge + D.LEG.arriveWithin, names.map((n, i) => n + ' ' + gaps[i].toFixed(0)).join(', '));
  cast('Cinder Dock', null); ended = null;
  const river = PLACE.rivers[0].points;
  // Somewhere on it well out of the shelter of any dock.
  const at = river.findIndex((p, i) => i > 5 && names.every(n => Math.hypot(p.x - D.PLACES[n].x, p.z - D.PLACES[n].z) > D.WIND.shelter + 300));
  const mid = river[at], next = river[at + 1];
  POSE.shipPos.copy(mid).sub(PLACE.origin);
  POSE.faceShip(Math.atan2(next.x - mid.x, -(next.z - mid.z)));
  KEYS.arrowup = true; fly(6);
  const from = POSE.shipPos.clone(); fly(1);
  ok('in the middle of one she makes nearly twice her best', POSE.shipPos.distanceTo(from) > 55, `${POSE.shipPos.distanceTo(from).toFixed(0)} a second`);
  fly(20);
  ok('and is held in it with no hand on the helm for a while', L.leg.wind > 0.3, L.leg.wind.toFixed(2));
  KEYS.arrowup = false; KEYS.arrowdown = true; fly(5);
  const still = POSE.shipPos.clone(); fly(3);
  ok('but stopped, she is not blown off her rock', POSE.shipPos.distanceTo(still) < 0.5);
  L.endLeg(false); hands();

  // Drifter country.
  PLACE.setOrigin('Cinder Dock');
  const safe = ['Kettle Bay', 'Vaneport', 'Low Hollow', 'Ochre Reach'];
  ok('no country lies on the short runs out of Cinder Dock', safe.every(b => PLACE.countryBetween('Cinder Dock', b) === ''));
  ok('no dock stands in any', names.every(n => PLACE.dangerAt(PLACE.berthOf(n)).level === 0));
  ok('and some of it lies across the long hauls', PLACE.countryBetween('Kettle Bay', 'Stormhook') === 'The Teeth' && PLACE.countryBetween('Low Hollow', 'Brass Pillar') === 'Rust Shoals');
  const waves = where => {
    cast('Cinder Dock', null); ended = null; L.leg.countdown = D.LEG.firstWaveGap;
    let n = 0, size = 0;
    const off = BUS.on('wave:start', p => { n++; size += p.total; });
    for (let i = 0; i < 300 * 10; i++) {
      POSE.shipPos.set(where.x, 0, where.z); L.leg.rockTimer = 1e9; S.hull = 50;
      U.stepFlight(0.1, (clock += 0.1));
      if (L.leg.active) { for (const f of E.foes) E.despawn(f); E.foes.length = 0; L.waveCleared(); }
    }
    off(); L.endLeg(false);
    return [n, size / n];
  };
  const wild = waves(D.COUNTRY[0]), calm = waves({ x: 900, z: -900 });
  ok('drifters come much oftener there, and more of them', wild[0] > calm[0] * 1.6 && wild[1] > calm[1] * 1.6,
    `${wild[0]} of ${wild[1].toFixed(1)} in five minutes against ${calm[0]} of ${calm[1].toFixed(1)}`);

  // The deep.
  ok('no dock is under pressure', names.every(n => D.PLACES[n].y > D.DEEP.warn));
  const press = y => { cast('Cinder Dock', null); ended = null; const h = S.hull; let said = 0; const off = BUS.on('deep:in', () => said++);
    for (let i = 0; i < 300; i++) { POSE.shipPos.set(900, y, -900); U.stepFlight(0.1, (clock += 0.1)); } off(); const lost = h - S.hull; L.endLeg(false); return [lost, said]; };
  const shallow = press(-440), deep = press(-520), abyss = press(-760);
  ok('she is warned before the pressure costs her anything', shallow[0] === 0 && shallow[1] === 1);
  ok('then it takes a plate now and again', deep[0] >= 2 && deep[0] <= 4, `${deep[0]} in half a minute`);
  ok('and a good many further down', abyss[0] >= 9, `${abyss[0]} in half a minute`);
  resetState(); hands();
}

/* ---- 8g. SHE IS TOLD ABOUT ALL THREE, ONCE EACH, AND ONLY THE TRUTH ---- */
{
  const A = AIRMOD, KINDS = ['wind:in', 'wind:out', 'country:in', 'country:out', 'deep:in', 'deep:out'];
  let clock = 0, ended = null;
  const heard = [], offs = KINDS.map(k => BUS.on(k, () => heard.push(k)));
  const said = [];
  setEnd(c => { ended = c; L.endLeg(c); });
  const cast = (at, course) => {
    resetState(); hands(); S.mode = 'flight'; S.at = at; S.course = course; S.hullMax = 50; S.hull = 50; ended = null;
    U.resetFlight(); L.startLeg(); L.leg.rockTimer = 1e9; L.leg.countdown = 1e9; heard.length = 0; said.length = 0;
  };
  /** Hold her at a planet spot, facing a way, and take down what is said. */
  const DT = 1 / 30;
  const hold = (secs, place, room = () => true) => {
    for (let i = 0; i < secs / DT && L.leg; i++) {
      place(i * DT); S.hull = 50; L.leg.countdown = 1e9;
      U.stepFlight(DT, (clock += DT));
      const n = L.leg && A.nextNews(L.leg, DT, room);
      if (n) said.push(n.msg);
    }
  };
  const put = (x, y, z) => POSE.shipPos.set(x, y, z).sub(PLACE.origin);
  const river = PLACE.rivers[0].points;
  const at = river.findIndex((p, i) => i > 5 && D.STATIONS.every(n => Math.hypot(p.x - D.PLACES[n].x, p.z - D.PLACES[n].z) > D.WIND.shelter + 500));
  const mid = river[at], next = river[at + 1], flow = Math.atan2(next.x - mid.x, -(next.z - mid.z));
  const across = off => { put(mid.x + Math.cos(flow) * off, mid.y, mid.z + Math.sin(flow) * off); POSE.faceShip(flow); };

  // Straight through each, slowly, and out of the other side.
  cast('Cinder Dock', null); KEYS.arrowup = true;
  hold(20, t => across(-200 + t * 20));
  ok('a wind is said once going in and once coming out', heard.join() === 'wind:in,wind:out' && said.join() === 'CAUGHT THE LONG WIND,THE WIND LETS GO', said.join(', '));
  L.endLeg(false);
  const C = D.COUNTRY[2];
  cast('Cinder Dock', null);
  hold(40, t => put(C.x, 0, C.z - C.r - 100 + t * (C.r * 2 + 200) / 40));
  ok('so is drifter country', heard.join() === 'country:in,country:out' && said.join() === 'INTO RUST SHOALS, STAY SHARP,CLEAR OF RUST SHOALS', said.join(', '));
  L.endLeg(false);
  cast('Cinder Dock', null);
  hold(40, t => put(900, -380 - 200 * Math.sin(t / 40 * Math.PI), -900));
  ok('and so is the deep', heard.join() === 'deep:in,deep:out' && said.join() === 'DEEP AIR, RICH ROCK, SHE CREAKS,SHE CAN BREATHE AGAIN', said.join(', '));
  L.endLeg(false);

  // Hanging about on the edge of each. The figure is how far in the edge of the word is.
  const edge = 90.9;
  cast('Cinder Dock', null); KEYS.arrowup = true;
  hold(3, () => across(0)); heard.length = 0;
  hold(20, t => across(edge + 8 * Math.sin(t * 5)));
  const windy = heard.length;
  L.endLeg(false); cast('Cinder Dock', null); heard.length = 0;
  hold(20, t => put(C.x, 0, C.z - C.r * (0.875 + 0.02 * Math.sin(t * 5))));
  const wild = heard.length;
  hold(20, t => put(C.x, 0, C.z - C.r * (1 + 0.02 * Math.sin(t * 5))));
  const wildOut = heard.length;
  L.endLeg(false); cast('Cinder Dock', null); heard.length = 0;
  hold(20, t => put(900, D.DEEP.warn + 10 * Math.sin(t * 5), -900));
  ok('and nothing chatters on an edge', windy <= 1 && wild === 1 && wildOut === 2 && heard.join() === 'deep:in', `${windy} ${wild} ${wildOut} ${heard.length}`);
  L.endLeg(false);
  cast('Cinder Dock', null); KEYS.arrowup = true;
  hold(30, t => across(t % 6 < 3 ? 0 : 200));
  ok('nor is a wind she weaves in and out of remarked on every time', heard.length >= 8 && said.length <= 4, `${heard.length} crossings, ${said.length} lines`);
  L.endLeg(false);

  // One at a time, and nothing left over.
  cast('Cinder Dock', null);
  hold(2, () => put(C.x, -600, C.z), () => false);
  ok('a line waits while another is up', heard.length === 2 && said.length === 0, heard.join());
  hold(DT, () => put(C.x, -600, C.z));
  ok('and the deep is said first, one line at a time', said.length === 1 && /^DEEP/.test(said[0]), said.join());
  L.endLeg(false); cast('Cinder Dock', null);
  hold(2, () => put(900, 0, -900));
  ok('nothing about one trip is said on the next', said.length === 0, said.join());
  hold(1, () => put(C.x, -600, C.z), () => false);
  L.leg.arrivedAt = L.leg.t;
  ok('and at the berth there is no news and no sign', A.nextNews(L.leg, DT, () => true) === null && A.readAir(L.leg, 34).kind === '');
  ok('nor with no trip at all', A.readAir(null, 0).kind === '');
  L.leg.arrivedAt = -1;
  L.endLeg(false); cast('Cinder Dock', null);
  hold(7, () => put(C.x, 0, C.z), () => false); hold(1, () => put(C.x, 0, C.z));
  ok('and a line that has waited too long is dropped', said.length === 0, said.join());

  // The sign.
  hold(1, () => put(900, -450, -900));
  let sign = A.readAir(L.leg, 34);
  ok('creaking, the bar is short of the red and she is not yet told to climb', sign.kind === 'deep' && !sign.lit && sign.fill > 0 && sign.fill < D.AIR.barBites, sign.fill.toFixed(2));
  hold(0.1, () => put(900, -500, -900));
  sign = A.readAir(L.leg, 34);
  ok('once it costs her plates the bar is in the red and the word is CLIMB', sign.lit && /CLIMB/.test(sign.words) && sign.fill > D.AIR.barBites
    && /CLIMB/.test(GUIDE.readGuide(L.leg).words) && GUIDE.guide.lit, sign.fill.toFixed(2) + ' ' + GUIDE.guide.words);
  ok('and it is full at the bottom', A.squeeze(1) === 1 && A.squeeze(-9) === 0);
  L.endLeg(false); cast('Cinder Dock', null); KEYS.arrowup = true;
  hold(8, () => across(0));
  sign = A.readAir(L.leg, U.groundSpeed());
  ok('riding, the sign gives her true speed', sign.kind === 'wind' && sign.words === Math.round((D.LEG.forwardSpeed + D.WIND.push) * 3.6) + ' km/h', sign.name + ' ' + sign.words);
  ok('the speed needle is where the face says at full ahead, and at the end of it in a wind',
    A.onDial(1) === D.AIR.dialFull && Math.abs(A.onDial(A.FASTEST) - 1) < 1e-9 && A.onDial(0) === 0
    && D.COCKPIT.dialFaces.speed.marks[1][0] === D.AIR.dialFull && D.COCKPIT.dialFaces.speed.bands[2][0] === D.AIR.dialFull);
  L.endLeg(false);

  // What the chart says about a trip.
  let differ = 0;
  for (const a of D.STATIONS) for (const b of D.STATIONS) if (a !== b && A.countryAhead(D.PLACES[a], b) !== PLACE.countryBetween(a, b)) differ++;
  ok('the chart and the contracts agree about what is in the way', differ === 0);
  /** Fly it, turning no faster than she can, by way of some places. @returns {number} seconds */
  const time = (from, to, by) => {
    cast(from, to); KEYS.arrowup = true;
    const p = POSE.shipPos, aim = new THREE.Vector3();
    let i = 0, yaw = null, tip = 0, secs = 0;
    for (; secs < 400 && ended === null; secs += DT) {
      while (i < by.length && aim.copy(by[i]).sub(PLACE.origin).distanceTo(p) < 100) i++;
      if (i < by.length) aim.copy(by[i]).sub(PLACE.origin); else aim.copy(L.leg.dest);
      aim.sub(p);
      const want = Math.atan2(aim.x, -aim.z), up = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
      if (yaw === null) yaw = want;
      yaw += Math.max(-0.5 * DT, Math.min(0.5 * DT, NAVMOD.wrapPi(want - yaw)));
      tip += Math.max(-0.4 * DT, Math.min(0.4 * DT, Math.max(-0.7, Math.min(0.7, up)) - tip));
      POSE.faceShip(yaw); POSE.turnShip(0, tip);
      S.hull = 50; L.leg.countdown = 1e9;
      U.stepFlight(DT, (clock += DT));
    }
    const got = S.at === to; if (L.leg) L.endLeg(false);
    return got ? secs : Infinity;
  };
  const lies = [], runs = [];
  for (const a of D.STATIONS) for (const b of D.STATIONS) {
    const w = a !== b && A.windTo(D.PLACES[a], b);
    if (!w) continue;
    const straight = time(a, b, []), ridden = time(a, b, w.points);
    runs.push(`${a} to ${b} ${straight.toFixed(0)} by wind ${ridden.toFixed(0)}, said ${w.seconds.toFixed(0)}`);
    if (ridden > straight - 3 || ridden > w.seconds * 1.12 + 6) lies.push(runs[runs.length - 1]);
  }
  ok('a wind the chart says to ride really is quicker, and by about what it says', runs.length >= 5 && !lies.length, (lies.length ? lies : runs).join('; '));
  /* Shown the way by it, a pilot who only ever steers for the mark gets there sooner. */
  const byMark = (from, to, byWind) => {
    resetState(); hands(); S.mode = 'flight'; S.at = from; S.course = to; S.byWind = byWind; S.hullMax = S.hull = 50;
    U.resetFlight(); L.startLeg(); L.leg.rockTimer = 1e9;
    let secs = 0, over = null, turned = 0; const was = L.leg.via, off = []; setEnd(c => { over = c; });
    const quit = BUS.on('wind:off', p => off.push(p.station));
    KEYS.arrowup = true;
    for (; over === null && secs < 400; secs += 1 / 30) {
      const n = NAVMOD.nav.dockOff;
      KEYS.a = n < -0.06; KEYS.d = n > 0.06;
      S.hull = 50; L.leg.countdown = 1e9;
      U.stepFlight(1 / 30, (clock += 1 / 30));
      if (secs > 5 && L.leg.via && L.leg.via.on && GUIDE.readGuide(L.leg).behind) turned++;
    }
    quit(); const got = L.leg && L.leg.arrived === to; if (L.leg) L.endLeg(false); hands();
    return { secs: got ? secs : Infinity, had: !!was, off: off.join(), turned };
  };
  const shown = [], bad = [];
  for (const a of D.STATIONS) for (const b of D.STATIONS) {
    if (a === b || !A.windTo(D.PLACES[a], b)) continue;
    const plain = byMark(a, b, false), wind = byMark(a, b, true);
    shown.push(`${a} to ${b} ${plain.secs.toFixed(0)}, by the wind ${wind.secs.toFixed(0)}`);
    if (!wind.had || wind.off !== b || wind.turned || !(wind.secs < plain.secs - 5)) bad.push(shown[shown.length - 1] + JSON.stringify(wind));
  }
  ok('told to ride a wind, steering for the mark is all it takes, and she is never told to turn round', shown.length >= 5 && !bad.length, (bad.length ? bad : shown).join('; '));
  PLACE.setOrigin('Cinder Dock'); resetState(); S.mode = 'dock'; S.at = 'Ochre Reach';
  const row = n => (CHART.stationRows(n).find(r => r.key === 'way') || { text: '' }).text;
  ok('a card says when a wind helps and what is in the way', /^Ride The Long Wind, .*Crosses The Teeth$/.test(row('Stormhook')), row('Stormhook'));
  ok('says nothing about a plain run', row('Cinder Dock') === '');
  S.at = 'Cinder Dock';
  ok('and mentions the deep only where it is close', /deep/.test(row('Low Hollow')) && !/deep/.test(row('Kettle Bay')), row('Low Hollow'));
  offs.forEach(f => f()); setEnd(() => {}); resetState(); hands();
}

/* ---- TWO TOOLS: THE GUN BREAKS ORE AND WASTES IT, THE BEAM BREAKS IT AND GATHERS IT ---- */
{
  /*
   * Mining used to be done with the gun, and a slug's bite on a chunk grew
   * with range until it took anything within a dozen units of its path. So
   * these pin down the two halves of the cure: a slug goes clean through ore,
   * and the beam mines only what it is actually pointed at, for as long as it
   * is held there.
   */
  const st = S;
  const setup = () => {
    hands(); setEnd(() => {});
    st.mode = 'flight'; st.view = 'chase'; st.hull = 9999; st.hullMax = 9999; st.hold = 36;
    for (const k of D.ORE_KEYS) st.ore[k] = 0;
    U.resetFlight(); moorHome(); L.startLeg();
    L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
    L.currentLeg().rockTimer = 1e9;
    for (let i = E.rocks.length - 1; i >= 0; i--) { E.despawn(E.rocks[i]); E.rocks.splice(i, 1); }
  };
  const ore = () => D.ORE_KEYS.reduce((n, k) => n + st.ore[k], 0);
  let t = 0;
  const fly = frames => { for (let i = 0; i < frames; i++) { U.stepFlight(1 / 60, t); t += 1 / 60; } };

  // A chunk dead ahead, and the gun held on it.
  setup();
  let rock = E.spawnRock(0, 0, -30, 'ferrite');
  let mined = 0;
  const offMined = BUS.on('rock:mine', () => { mined++; });
  KEYS[' '] = true;
  fly(16);
  ok('one slug does not break a chunk', E.rocks.includes(rock) && rock.userData.hp < D.ROCKS.gunHits && rock.userData.hp > 0,
    `hp ${rock.userData.hp} of ${D.ROCKS.gunHits}`);
  fly(164); KEYS[' '] = false;
  ok('the gun breaks a chunk it is pointed at', !E.rocks.includes(rock));
  ok('and wastes it: nothing comes aboard', ore() === 0 && mined === 0 && E.shards.every(s => !s.userData.home), `ore ${ore()}`);
  offMined();

  // By finger, the gun runs by itself and must leave the rock to the beam.
  setup();
  rock = E.spawnRock(0, 0, -60, 'ferrite');
  touch('pointerdown', 300, 200);
  fly(420);
  ok('a finger mines a rock dead ahead', !E.rocks.includes(rock) && ore() > 0, `ore ${ore()}`);
  // Dragged over she comes round, and lifted she does not go on coming round.
  const face = () => Math.atan2(POSE.shipFwd.x, -POSE.shipFwd.z);
  touch('pointermove', 460, 200); let was = face(); fly(60);
  ok('a dragged finger turns her', Math.abs(face() - was) > 0.3, (face() - was).toFixed(2));
  touch('pointerup', 460, 200); fly(90); was = face(); fly(60);
  ok('and a lifted one lets her go', Math.abs(face() - was) < 0.01, (face() - was).toFixed(3));
  touch('pointerdown', 460, 200, {}); was = face(); touch('pointermove', 600, 200); fly(60);
  ok('a finger on a button is not the helm', Math.abs(face() - was) < 0.01, (face() - was).toFixed(3));
  touch('pointerup', 600, 200); HANDS.releaseAll(); HANDS.clearPointerAim(); hands();

  // And it has to HIT it. A chunk just clear of the line of fire is untouched
  // however long the trigger is held, which the old gun could not say.
  setup();
  rock = E.spawnRock(0, 0, -60, 'cobalt');
  rock.position.set(rock.userData.size + D.GUN.slugRockPad + 1.2, 0, -60);
  KEYS[' '] = true; fly(180); KEYS[' '] = false;
  ok('a chunk the gun is not pointed at is not touched', E.rocks.includes(rock) && rock.userData.hp === D.ROCKS.gunHits);

  // Both tools are SEEN to come out of the gun under her chin, and both hit
  // along the line of sight. The gun was once drawn from the cabin glass.
  for (const view of ['chase', 'cockpit']) {
    setup(); st.view = view;
    KEYS[' '] = true; KEYS.f = true;
    let shot = null;
    for (let i = 0; i < 40 && !shot; i++) { fly(1); shot = E.slugs[E.slugs.length - 1] || null; }
    KEYS[' '] = false;
    const local = v => v.clone().sub(POSE.shipPos).applyQuaternion(POSE.shipQuat.clone().invert());
    const end = way => local(shot.position.clone().add(
      shot.position.clone().set(0, way * D.GUN.laser.length / 2 * shot.scale.y, 0).applyQuaternion(shot.quaternion)));
    const G = D.GUN.muzzle, tail = shot && end(-1), at = shot && local(shot.userData.at);
    ok(`${view}: a shot is first seen with its tail in the mouth of the barrel`,
      !!shot && Math.hypot(tail.x, tail.y + G.below, tail.z + G.ahead) < 0.02, shot && tail.toArray().map(n => n.toFixed(2)).join(' '));
    ok(`${view}: and it hits along the line of sight`, !!shot && Math.hypot(at.x, at.y) < 1e-6);
    const b = local(U.beam.from), M = D.BEAM.emitter;
    ok(`${view}: the beam leaves the mouth of its tube`, U.beam.on && Math.hypot(b.x, b.y + M.below, b.z + M.ahead) < 1e-6);
    fly(12);
    const off = shot.position.clone().sub(shot.userData.at);
    ok(`${view}: and by then the shot is on the line of sight`, off.length() < 1e-3, off.length().toFixed(4));
    KEYS.f = false;
  }
  st.view = 'chase';

  // The beam on a chunk.
  setup();
  rock = E.spawnRock(0, 0, -30, 'ferrite');
  KEYS.f = true;
  let frames = 0;
  while (E.rocks.includes(rock) && frames < 300) { fly(1); frames++; }
  ok('the beam held on a chunk mines it', !E.rocks.includes(rock) && ore() > 0, `${ore()} ore after ${(frames / 60).toFixed(2)}s`);
  ok('and it takes a few seconds of holding, it does not pop',
    frames >= D.BEAM.mineSeconds[0] * D.BEAM.sizeSpan[0] * 60 * 0.95 && frames >= 120, `${(frames / 60).toFixed(2)}s`);
  KEYS.f = false;

  // A chunk two of its own widths off the line. The old slug took this easily.
  setup();
  rock = E.spawnRock(0, 0, -40, 'cobalt');
  const size = rock.userData.size;
  rock.position.set(size * 2 + D.BEAM.pad + 0.2, 0, -40);
  KEYS.f = true; fly(240);
  ok('the beam does nothing to a chunk it is not pointed at', ore() === 0 && E.rocks.includes(rock), `ore ${ore()}`);
  ok('and says it has hold of nothing', U.beam.on && !U.beam.hit);

  // Just inside the stone, it bites.
  rock.position.set(size * 0.5, 0, -40);
  fly(240);
  ok('pointed at the stone itself, it does', !E.rocks.includes(rock) && ore() > 0, `ore ${ore()}`);

  // Beyond its reach, nothing.
  setup();
  rock = E.spawnRock(0, 0, -(D.BEAM.range + 12), 'aetherite');
  KEYS.f = true; fly(120);
  ok('it has a reach, and a chunk beyond it is safe', ore() === 0 && E.rocks.includes(rock));

  /*
   * The cross is drawn on `sight.at`, so these are the promise that the cross
   * and the end of the beam are one point. It was a mark fixed on the screen
   * once, above the middle, with the beam ending in the middle under it.
   */
  for (const view of ['chase', 'cockpit']) {
    setup(); st.view = view;
    rock = E.spawnRock(0, 0, -30, 'ferrite');
    KEYS.f = true; fly(6);
    ok(`${view}: on a chunk, the sight point is the end of the beam, on the chunk`,
      U.beam.hit && U.sight.at.distanceTo(U.beam.to) === 0 &&
      U.sight.at.distanceTo(rock.position) < rock.userData.size * 2 + D.BEAM.pad,
      `${U.sight.at.distanceTo(rock.position).toFixed(2)} from its middle`);

    setup(); st.view = view;
    KEYS.f = true; fly(6);
    ok(`${view}: on nothing, it is the end of the beam, out at the end of its reach`,
      U.beam.on && !U.beam.hit && U.sight.at.distanceTo(U.beam.to) === 0 &&
      Math.abs(U.sight.at.distanceTo(POSE.shipPos) - D.BEAM.range) <= D.GUN.muzzleStandoff + 1e-6);

    KEYS.f = false; fly(6);
    const ahead = U.sight.at.clone().sub(POSE.shipPos).normalize().dot(POSE.shipFwd);
    ok(`${view}: with the beam off it is still out there, dead ahead, for the gun`,
      !U.beam.on && ahead > 0.9999 &&
      Math.abs(U.sight.at.distanceTo(POSE.shipPos) - D.BEAM.range) <= D.GUN.muzzleStandoff + 1e-6);
  }
  st.view = 'chase';

  // Work done is kept.
  setup();
  rock = E.spawnRock(0, 0, -30, 'ferrite');
  KEYS.f = true; fly(12); KEYS.f = false; fly(30);
  const kept = rock.userData.cut;
  ok('slipping off a chunk keeps the work done on it', kept > 0.15 && E.rocks.includes(rock), `${kept.toFixed(2)}s kept`);
  ok('and the beam is off when the button is up', !U.beam.on);

  // It breaks UP. Pieces on the way through, and a burst when it gives, some
  // of which are the ore coming home.
  setup();
  rock = E.spawnRock(0, 0, -30, 'ferrite');
  KEYS.f = true;
  let shed = 0, midway = 0;
  while (E.rocks.includes(rock) && shed < 600) {
    fly(1); shed++;
    if (E.rocks.includes(rock)) midway = Math.max(midway, E.shards.length);
  }
  const burst = E.shards.length;
  const homing = E.shards.filter(s => s.userData.home).length;
  ok('a chunk sheds pieces while it is being cut', midway >= D.ROCKS.shards.perBreak, `${midway} pieces before it gave`);
  ok('and flies to bits when it gives', burst >= D.ROCKS.shards.atEnd, `${burst} pieces`);
  ok('some of which are the ore, on its way to the ship', homing >= 3, `${homing} coming home`);
  KEYS.f = false; fly(300);
  ok('and every piece is gone again soon after', E.shards.length === 0, `${E.shards.length} left`);

  // A full hold: it still breaks the chunk, and nothing comes aboard.
  setup();
  st.ore.ferrite = st.hold;
  let told = 0;
  const offFull = BUS.on('hold:full', () => { told++; });
  rock = E.spawnRock(0, 0, -30, 'cobalt');
  KEYS.f = true;
  let fullFrames = 0, sawFull = false;
  while (E.rocks.includes(rock) && fullFrames < 600) { fly(1); fullFrames++; sawFull = sawFull || U.beam.full; }
  ok('with no room aboard the beam still breaks the chunk up', !E.rocks.includes(rock), `${(fullFrames / 60).toFixed(2)}s`);
  ok('but none of it comes aboard', st.ore.cobalt === 0 && E.shards.every(s => !s.userData.home));
  ok('and she is told the hold is full, by the beam and in words', sawFull && told >= 1, `told ${told}`);
  offFull();

  // A tuned beam is a faster beam, which is what makes it worth buying.
  const timeAt = level => {
    setup();
    st.beamLevel = level;
    const r = E.spawnRock(0, 0, -30, 'ferrite');
    r.userData.size = D.ROCKS.radiusMin; r.scale.setScalar(D.ROCKS.radiusMin);
    KEYS.f = true;
    let n = 0;
    while (E.rocks.includes(r) && n < 600) { fly(1); n++; }
    KEYS.f = false;
    return n / 60;
  };
  const slow = timeAt(1), mid = timeAt(2), quick = timeAt(D.BEAM.maxLevel);
  st.beamLevel = 1;
  ok('each level of beam cuts a chunk loose sooner', slow > mid && mid > quick,
    `${slow.toFixed(2)}s, ${mid.toFixed(2)}s, ${quick.toFixed(2)}s`);

  // And it is bought at the dock like the rest.
  hands(); L.endLeg(false);
  st.mode = 'dock'; st.scrip = D.UPGRADES.beam.cost + 5; st.beamLevel = 1;
  const bought = ECON.buy('beam');
  ok('the beam is tuned at the dock, for scrip', bought && st.beamLevel === 2 && st.scrip === 5,
    `level ${st.beamLevel}, scrip ${st.scrip}`);
  st.beamLevel = D.BEAM.maxLevel; st.scrip = 9999;
  ok('and not past its top level', !ECON.buy('beam') && st.beamLevel === D.BEAM.maxLevel);
  st.beamLevel = 1;

  // And it is no weapon.
  setup();
  const foe = E.spawnFoe('stinger');
  const hp = foe.userData.hp;
  for (let i = 0; i < 120; i++) { foe.position.set(0, 0, -90); foe.userData.cool = 9; U.stepFlight(1 / 60, t); t += 1 / 60; }
  ok('the beam does nothing to a hostile', foe.userData.hp === hp);
  hands();
  L.endLeg(false);
}

/* ---- SHE RIGHTS HERSELF ---- */
{
  /*
   * The helm turns her in her own frame, so a climb and a turn together leave
   * her rolled, and nothing used to take it off: a few of them and she flew
   * the rest of the leg on her ear. This flies exactly that, lets go, and
   * looks at how she is sitting a few seconds later.
   */
  const st = S; hands();
  setEnd(() => {});
  st.mode = 'flight'; st.hull = 9999; st.hullMax = 9999;
  U.resetFlight(); moorHome(); L.startLeg();
  L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;
  L.currentLeg().rockTimer = 1e9;

  let t = 0;
  const fly = secs => { for (let i = 0; i < secs * 60; i++) { U.stepFlight(1 / 60, t); t += 1 / 60; } };
  const deg = r => r * 180 / Math.PI;
  const roll = () => deg(Math.asin(Math.max(-1, Math.min(1, POSE.shipRight.y))));
  const nose = () => deg(Math.asin(Math.max(-1, Math.min(1, POSE.shipFwd.y))));

  KEYS.arrowup = true;
  // Climbing and turning at once, three times over, which is what did it.
  let worstRoll = 0;
  for (let i = 0; i < 3; i++) {
    KEYS.w = true; KEYS.d = true;
    for (let k = 0; k < 90; k++) { U.stepFlight(1 / 60, t); t += 1 / 60; worstRoll = Math.max(worstRoll, Math.abs(roll())); }
    KEYS.w = false; KEYS.d = false;
    KEYS.s = true; KEYS.a = true; fly(1.0); KEYS.s = false; KEYS.a = false;
  }
  ok('even hard over in a climbing turn she never rolls far', worstRoll < 25, `worst ${worstRoll.toFixed(1)} degrees`);

  KEYS.w = true; fly(2);
  const held = nose();
  ok('holding a climb holds it', held > 15, `nose ${held.toFixed(1)} degrees up`);
  KEYS.w = false;

  fly(4);
  ok('hands off, her wings come level', Math.abs(roll()) < 1, `${roll().toFixed(2)} degrees of roll`);
  ok('and her nose comes back to the horizon', Math.abs(nose()) < 3, `${nose().toFixed(2)} degrees`);
  ok('and she is the right way up', POSE.shipUp.y > 0.99, `up.y ${POSE.shipUp.y.toFixed(3)}`);

  // Put on her back by hand, as the top of a loop would leave her.
  POSE.shipQuat.set(0, 0, 1, 0);
  POSE.turnShip(1e-9, 0);
  fly(3);
  ok('left on her back, she comes upright again', POSE.shipUp.y > 0.99, `up.y ${POSE.shipUp.y.toFixed(3)}`);
  hands();
  L.endLeg(false);
}

/* ---- THE COMPASS AND THE ALTIMETER ---- */
{
  const { nav, updateNav } = NAVMOD;
  const deg = r => r * 180 / Math.PI;
  const near = (a, b, tol) => Math.abs(a - b) <= (tol || 0.01);
  PLACE.setOrigin('Cinder Dock');
  const dock = { x: 0, y: 0, z: -2600 };

  // Cast off: nose down the run, dock dead ahead.
  POSE.resetPose();
  updateNav(dock, 0);
  ok('at cast off the compass reads north', near(deg(nav.heading), 0), `${deg(nav.heading).toFixed(2)}`);
  ok('and the dock is dead ahead', near(deg(nav.dockOff), 0), `${deg(nav.dockOff).toFixed(2)}`);
  ok('and the altimeter reads the datum, not nought',
    nav.altitude === D.NAV.altitudeDatum, `${nav.altitude}`);

  // turnShip: positive yaw swings the nose to PORT, so a negative quarter turn
  // brings her round to starboard, which on a compass is east.
  POSE.resetPose();
  POSE.turnShip(-Math.PI / 2, 0);
  updateNav(dock, 0);
  ok('a quarter turn to starboard reads east', near(deg(nav.heading), 90), `${deg(nav.heading).toFixed(2)}`);
  ok('and the dock is then a quarter turn to port', near(deg(nav.dockOff), -90), `${deg(nav.dockOff).toFixed(2)}`);

  POSE.resetPose();
  POSE.turnShip(Math.PI / 2, 0);
  updateNav(dock, 0);
  ok('a quarter turn to port reads west', near(deg(nav.heading), 270), `${deg(nav.heading).toFixed(2)}`);

  POSE.resetPose();
  POSE.turnShip(Math.PI, 0);
  updateNav(dock, 0);
  ok('turned right round, the dock is dead astern',
    near(Math.abs(deg(nav.dockOff)), 180), `${deg(nav.dockOff).toFixed(2)}`);

  // Nose up thirty degrees at 20 units a second climbs at 10.
  POSE.resetPose();
  POSE.turnShip(0, Math.PI / 6);
  updateNav(dock, 20);
  ok('nose up at speed is a climb', near(nav.climb, 10, 0.001), `${nav.climb.toFixed(3)}`);
  ok('and pitching does not swing the compass', near(deg(nav.heading), 0), `${deg(nav.heading).toFixed(2)}`);
  updateNav(dock, 0);
  ok('nose up at a standstill is not', nav.climb === 0);

  // Standing on her tail there is no heading. The card must hold, not spin.
  POSE.resetPose();
  POSE.turnShip(-Math.PI / 2, 0);
  updateNav(dock, 0);
  POSE.turnShip(0, Math.PI / 2);
  updateNav(dock, 20);
  ok('standing on her tail the compass holds its last reading',
    near(deg(nav.heading), 90, 0.5), `${deg(nav.heading).toFixed(2)}`);
  ok('and nothing in it is NaN',
    [nav.heading, nav.dockBearing, nav.dockOff, nav.altitude, nav.climb].every(Number.isFinite));

  // Dead over the dock there is no bearing either.
  POSE.resetPose();
  POSE.shipPos.set(dock.x, 40, dock.z);
  updateNav(dock, 0);
  ok('dead over the dock the bearing is still a number', Number.isFinite(nav.dockOff));
  ok('and height is read off the buoy', nav.altitude === D.NAV.altitudeDatum + 40, `${nav.altitude}`);
  POSE.resetPose();
}

/* ---- WHAT THE INSTRUMENTS SAY ABOUT THE WAY THERE ---- */
{
  const { readGuide, distanceWords, climbWords, whereWords } = GUIDE;
  const says = leg => { const g = readGuide(leg); return [g.name, distanceWords(g.gap), g.words].join(' ').trim(); };
  S.at = 'Cinder Dock'; S.course = null; S.mode = 'flight';
  U.resetFlight();
  L.startLeg();
  let leg = L.currentLeg();
  ok('with no course the guide names the nearest dock', !readGuide(leg).bound && says(leg) === 'Cinder Dock 0 m', says(leg));
  ok('and never says infinity', !/Inf|NaN|null|undefined/.test(says(leg) + distanceWords(Infinity) + distanceWords(NaN) + climbWords(NaN)));
  L.setCourse('Vaneport');
  ok('a course set in flight changes it at once', readGuide(leg).bound && says(leg) === 'Vaneport 2.5 km \u25B2 300 m UP', says(leg));
  L.setCourse('Low Hollow');
  ok('and a dock below her says how far down it is', says(leg) === 'Low Hollow 2.2 km \u25BC 300 m DOWN', says(leg));
  L.setCourse('Kettle Bay');
  ok('one at about her height says neither', readGuide(leg).words === '', says(leg));
  ok('level with a berth is inside where she moors', D.WAYPOINT.levelWithin < D.LEG.arriveWithin);

  // Called out truly, from whichever way she comes.
  const berth = PLACE.berthOf('Vaneport');
  const called = [];
  for (const [from, turn, up, want] of [
    [0, 0, 0, 'DEAD AHEAD'], [90, 0, 0, 'DEAD AHEAD'], [180, 0, 0, 'DEAD AHEAD'], [270, 0, 0, 'DEAD AHEAD'],
    [90, 70, 0, 'ON YOUR LEFT'], [90, -70, 0, 'ON YOUR RIGHT'], [200, 180, 0, 'BEHIND YOU'],
    [30, 0, 400, 'FAR BELOW YOU'], [30, 0, -400, 'HIGH ABOVE YOU'], [30, 0, -80, 'AHEAD AND ABOVE'], [30, 0, 80, 'AHEAD AND BELOW']
  ]) {
    const a = from * Math.PI / 180;
    POSE.shipPos.set(berth.x + Math.sin(a) * 200, berth.y + up, berth.z - Math.cos(a) * 200);
    POSE.faceShip(a + Math.PI + turn * Math.PI / 180);
    if (whereWords(berth) !== want) called.push(`${from}/${turn}/${up}: ${whereWords(berth)}`);
  }
  ok('a dock is called out where it really is, from all round', called.length === 0, called.join(', '));

  // The structure must stand clear of the ball of air she is moored in, and of
  // the far camera behind her as she casts off.
  const reach = D.DOCK.front;
  ok('nothing solid is inside the berth she moors in', D.DOCK.holdOff - reach > D.LEG.arriveWithin, `${D.DOCK.holdOff - reach}`);
  ok('nor where the camera is at cast off', D.DOCK.holdOff - reach > D.CAMERA.chase.distance);

  // Only the two nearest are drawn far off, so no third may be near enough to see.
  let third = Infinity;
  const P = D.PLACES, apart = (x, z, y) => D.STATIONS.map(n => Math.hypot(P[n].x - x, P[n].z - z, P[n].y - y)).sort((a, b) => a - b)[2];
  for (let x = -3000; x <= 4000; x += 50) for (let z = -5000; z <= 2000; z += 50) for (const y of [0, 150, 300]) third = Math.min(third, apart(x, z, y));
  ok('no third dock is ever near enough to be seen', third + D.DOCK.holdOff > D.DOCK.haze.gone - 5, `${third.toFixed(0)}, gone by ${D.DOCK.haze.gone}`);

  // The seven are put together out of parts, each its own way, so each is
  // measured, corner by corner. Seen from the front they must not be mistaken
  // for each other either: `same` is how much of two outlines is shared, 1 being all.
  ok('every station has a look of its own', D.STATIONS.every(n => D.STATION_LOOKS[n]) && Object.keys(D.STATION_LOOKS).length === D.STATIONS.length);
  const near = [], outline = {};
  for (const name of D.STATIONS) {
    let least = Infinity;
    const seen = outline[name] = new Set();
    for (const made of YARD.MADE_OF) {
      const g = YARD.layOut(name, made), p = g.attributes.position.array, i = g.index.array;
      for (let v = 0; v < p.length; v += 3) least = Math.min(least, Math.hypot(p[v], p[v + 1], p[v + 2] - D.DOCK.holdOff));
      for (let t = 0; t < i.length; t += 3) {
        const [a, b, c] = [i[t] * 3, i[t + 1] * 3, i[t + 2] * 3];
        for (let u = 0; u <= 6; u++) for (let w = 0; w <= 6 - u; w++) {
          const x = (p[a] * u + p[b] * w + p[c] * (6 - u - w)) / 6, y = (p[a + 1] * u + p[b + 1] * w + p[c + 1] * (6 - u - w)) / 6;
          seen.add(Math.round(x) + ',' + Math.round(y));
        }
      }
    }
    near.push([name, least]);
  }
  const close = near.reduce((a, b) => a[1] < b[1] ? a : b);
  ok('no part of any of the seven reaches into the berth', close[1] > D.LEG.arriveWithin, `nearest is ${close[0]}, ${close[1].toFixed(1)}`);
  let alike = ['', 0];
  for (const a of D.STATIONS) for (const b of D.STATIONS) {
    if (a >= b) continue;
    const both = [...outline[a]].filter(c => outline[b].has(c)).length, same = both / (outline[a].size + outline[b].size - both);
    if (same > alike[1]) alike = [`${a} and ${b}`, same];
  }
  // The balloons are packed close, and are balls, near enough: `cloth` is one
  // out to the folds between its seams. Two whose hoops are nearer than they are
  // wide have nothing to hold them apart, so they must be touching, and pressed
  // no deeper than cloth would be. No girder, roof or rope may go through one.
  // And they pull straight up, from over the middle of the weight. What a thing
  // weighs goes by its surface.
  const cloth = D.DOCK.bagRadius + 0.35, sunk = [], leaning = [], hung = [], gaping = [], deep = [];
  let bags = 0, worst = 0, pairs = 0;
  for (const name of D.STATIONS) {
    const look = D.STATION_LOOKS[name], isBag = p => p[0].startsWith('balloon'), parts = look.parts, bars = look.bars || [];
    const balls = parts.filter(isBag).map(p => {
      const how = p[1], up = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(how.nod * Math.PI / 180, how.turn * Math.PI / 180, how.lean * Math.PI / 180, 'ZYX'));
      return { at: new THREE.Vector3(...how.at), r: how.size * cloth, up, lift: how.size ** 3, hoop: new THREE.Vector3(...how.at).addScaledVector(up, -D.DOCK.hoopDrop * how.size) };
    });
    bags += balls.length;
    const v = new THREE.Vector3(), inside = (x, y, z, what) => { v.set(x, y, z); if (balls.some(b => b.at.distanceTo(v) < b.r)) sunk.push(`${name}: ${what}`); };
    const canvas = YARD.layOut(name, 'canvas').attributes.position.array;
    balls.forEach((a, i) => {
      for (const b of balls.slice(i + 1)) {
        const [ra, rb] = [a, b].map(q => q.r / cloth * D.DOCK.bagRadius), gap = a.at.distanceTo(b.at) - ra - rb;
        if (gap < -0.1 * Math.min(ra, rb)) deep.push(`${name} by ${(-gap).toFixed(1)}`);
        if (Math.hypot(a.hoop.x - b.hoop.x, a.hoop.z - b.hoop.z) >= ra + rb) continue;
        pairs++;
        if (gap > 0) { gaping.push(`${name} by ${gap.toFixed(1)}`); continue; }
        // And the cloth as it is laid out does come to the flat place between them, from both sides.
        const out = b.at.clone().sub(a.at), far = out.length(), flat = (far * far + ra * ra - rb * rb) / (2 * far), on = [0, 0];
        out.divideScalar(far);
        for (let k = 0; k < canvas.length; k += 3) {
          v.fromArray(canvas, k).sub(a.at);
          const past = v.dot(out) - flat;
          if (Math.abs(past) < 0.03 && v.addScaledVector(out, -v.dot(out)).length() < Math.min(ra, rb) * 0.4) on[past < 0 ? 0 : 1]++;
        }
        if (Math.min(...on) < 4) gaping.push(`${name}, whose cloth stops short`);
      }
      // Only one with another right up against it, on the side it leans from.
      if (a.up.y < 0.9999 && !balls.some(b => b !== a && a.at.distanceTo(b.at) < a.r + b.r + 0.6 && v.subVectors(a.at, b.at).setY(0).normalize().dot(a.up) > 0.8 * Math.hypot(a.up.x, a.up.z))) leaning.push(name);
    });
    for (const [a, b] of bars) for (let k = 0; k <= 60; k++) inside(...a.map((c, j) => c + (b[j] - c) * k / 60), 'a line');
    const town = new THREE.Vector3(), lift = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let weight = 0, lifts = 0;
    look.parts = parts.filter(p => !isBag(p)); look.bars = [];
    for (const made of ['coat', 'brass', 'iron']) {
      const g = YARD.layOut(name, made), p = g.attributes.position.array, ix = g.index.array;
      for (let i = 0; i < p.length; i += 3) inside(p[i], p[i + 1], p[i + 2], 'the town');
      for (let i = 0; i < ix.length; i += 3) {
        a.fromArray(p, ix[i] * 3); b.fromArray(p, ix[i + 1] * 3); c.fromArray(p, ix[i + 2] * 3);
        const mid = v.copy(a).add(b).add(c).divideScalar(3).clone(), area = b.sub(a).cross(c.sub(a)).length();
        weight += area; town.addScaledVector(mid, area);
      }
    }
    look.parts = parts; look.bars = bars;
    for (const q of balls) { lifts += q.lift; lift.addScaledVector(q.hoop, q.lift); }
    const off = lift.divideScalar(lifts).sub(town.divideScalar(weight)).setY(0).length();
    worst = Math.max(worst, off);
    if (off > D.LIFT_OFF) hung.push(`${name} by ${off.toFixed(1)}`);
  }
  ok('balloons with their hoops closer than they are wide are touching', pairs > 8 && !gaping.length, gaping.join(', ') || `${pairs} pairs`);
  ok('and none is pressed in by more than a tenth', !deep.length, deep.join(', '));
  ok('nothing goes through the cloth', bags > 20 && !sunk.length, sunk.length ? [...new Set(sunk)].join(', ') : `${bags} balloons`);
  ok('every balloon pulls straight up, unless another is pushing it over', !leaning.length, leaning.join(', '));
  ok('and between them they lift from over the middle of the weight', !hung.length, hung.join(', ') || `${worst.toFixed(1)} units off at worst`);
  // Seen from below, what hangs under a town is most of its outline. All that is lower than the hull.
  // When all but one of them went down to a spike the worst two were 0.92 alike.
  const under = {};
  let twins = ['', 0];
  for (const name of D.STATIONS) under[name] = new Set([...outline[name]].filter(c => +c.split(',')[1] < -6));
  for (const a of D.STATIONS) for (const b of D.STATIONS) {
    if (a >= b) continue;
    const both = [...under[a]].filter(c => under[b].has(c)).length, same = both / (under[a].size + under[b].size - both);
    if (same > twins[1]) twins = [`${a} and ${b}`, same];
  }
  const spikes = D.STATIONS.filter(n => D.STATION_LOOKS[n].parts.some(p => p[0].split(' ').includes('taper')));
  ok('no two stations go down the same way', twins[1] < 0.65, `most alike are ${twins[0]}, ${twins[1].toFixed(2)}`);
  ok('and only one of them comes to a spike', spikes.length === 1, spikes.join(', '));
  // What moves is drawn by itself, and nowhere else.
  const movers = D.STATIONS.map(n => YARD.layMoving(n)), counted = n => YARD.layOut(n, 'coat').index.count - YARD.layOut(n, 'coat', false, true).index.count;
  ok('what moves is left out of the rest of it', movers.flat().length > 5 && D.STATIONS.every((n, i) => counted(n) === movers[i].reduce((s, m) => s + m.shape.index.count, 0)), `${movers.flat().length} moving parts`);
  ok('and no two have the same outline', alike[1] < 0.7, `most alike are ${alike[0]}, ${alike[1].toFixed(2)}`);
  U.resetFlight();
  L.endLeg(true);
  S.course = null;
  ok('moored, it is where she is', !readGuide(null).flying && says(null) === S.at + ' 0 m', says(null));
}

/* ---- THE WORKSHOP: four rows, and every one of them says why ---- */
{
  /*
   * The panel, the cockpit's benches and the training all draw from these rows,
   * so what is asserted here is what the player is shown. The rows are plain
   * data with no screen behind them, which is the only reason this can be
   * checked at all without a browser.
   */
  const P = D.FLIGHT_WORK.patch;
  const aloft = (ore, mission, hull) => {
    resetState();
    ECON.resetFlightWork();
    S.mode = 'flight';
    S.hullMax = D.START.hullMax;
    S.hull = hull === undefined ? S.hullMax : hull;
    S.ore.ferrite = ore[0]; S.ore.cobalt = ore[1]; S.ore.aetherite = ore[2];
    S.missions = mission ? [mission] : [];
  };
  const row = id => WORK.workshopRows().find(r => r.id === id);
  const said = r => `ready=${r.ready} reason="${r.reason}" mark="${r.mark}" warning="${r.warning}"`;

  // Nothing aboard, no contract, hull whole.
  aloft([0, 0, 0], null);
  let rows = WORK.workshopRows();
  ok('the workshop has a row for each recipe and one for the patch',
    rows.map(r => r.id).join() === D.RECIPES.map(r => r.id).concat('patch').join(),
    rows.map(r => r.id).join());
  ok('and the keys are 1 to 4, top to bottom', rows.map(r => r.key).join('') === '1234');
  ok('an empty hold lights nothing', rows.every(r => !r.ready));
  ok('and a row that cannot be built says what it is short of, in words',
    row('valve').reason === 'Need 3 more ferrite and 1 more cobalt', said(row('valve')));
  ok('a whole hull says so rather than asking for ferrite',
    row('patch').reason === 'Hull is sound', said(row('patch')));

  // A contract for two lamp coils, and ore for one of anything.
  aloft([5, 2, 2], { good: 'coil', qty: 2, station: 'Vaneport', pay: 160 }, 27);
  rows = WORK.workshopRows();
  ok('the contract\'s crate is the top row, on key 1',
    rows[0].id === 'coil' && rows[0].key === '1', rows.map(r => r.key + ':' + r.id).join(' '));
  ok('and is marked with how many the contract still wants',
    rows[0].mark === 'CONTRACT WANTS 2 MORE' && rows[0].contract && rows[0].contract.wanted === 2,
    said(rows[0]));
  ok('it never warns about spending the contract\'s ore on the contract',
    rows[0].ready && rows[0].warning === '', said(rows[0]));
  ok('a row shows what she has against what it takes',
    row('valve').cost.map(c => c.ore + ' ' + c.have + '/' + c.need).join(', ') === 'ferrite 5/3, cobalt 2/1');
  ok('a recipe that would eat the contract\'s ore is ready, and says so',
    row('valve').ready && row('valve').warning === 'Uses cobalt the contract needs', said(row('valve')));
  ok('and names the right ore for each', row('ballast').warning === 'Uses aetherite the contract needs',
    said(row('ballast')));
  ok('a patch that touches nothing the contract needs is not warned about',
    row('patch').ready && row('patch').warning === '', said(row('patch')));
  ok('the patch row counts the plates it gives and the kits left',
    row('patch').mark === `+${P.hull} PLATES, ${P.perLeg} KIT LEFT` && row('patch').gain === P.hull
      && row('patch').left === P.perLeg, said(row('patch')));

  // The pilot chooses. The warned row builds when asked, by its own id.
  const crafted = [];
  const offCraft = BUS.on('ui:craft', p => crafted.push(p.id + '@' + p.where));
  ok('a chosen recipe is built by id, even against the contract',
    ECON.craftNow('valve') === true && S.goods.valve === 1 && S.goods.coil === 0
      && S.ore.ferrite === 2 && S.ore.cobalt === 1,
    `goods=${JSON.stringify(S.goods)} ore=${JSON.stringify(S.ore)}`);
  ok('and is reported as built in the air', crafted.join() === 'valve@flight', crafted.join());
  offCraft();
  ok('after which the contract row is short, and says of what',
    !row('coil').ready && row('coil').reason === 'Need 1 more cobalt'
      && row('coil').cost.find(c => c.ore === 'cobalt').short === true, said(row('coil')));
  ok('and the crate just made is counted on its row', row('valve').mark === '1 ABOARD', said(row('valve')));

  // A refusal is about the recipe that was asked for, not about the contract.
  ECON.resetFlightWork();
  const denied = [];
  const offDeny = BUS.on('ui:deny', p => denied.push(p));
  ok('a row that is not ready refuses', ECON.craftNow('ballast') === false);
  ok('and the refusal names that recipe and the ore it is short of',
    denied.length === 1 && denied[0].id === 'ballast' && denied[0].reason === 'ore'
      && denied[0].ore === 'ferrite' && denied[0].need === 2, JSON.stringify(denied));
  offDeny();

  // The contract covered: the mark changes and nothing warns any more.
  aloft([8, 4, 4], { good: 'coil', qty: 2, station: 'Vaneport', pay: 160 }, 27);
  S.goods.coil = 2;
  rows = WORK.workshopRows();
  ok('a contract with its crates aboard reads as covered', rows[0].mark === 'CONTRACT COVERED', said(rows[0]));
  ok('and nothing is warned about once it is', rows.every(r => r.warning === ''));

  // The patch, before the kit is used and after.
  aloft([3, 0, 0], null, 27);
  ok('a hurt hull without the ferrite says how much more',
    !row('patch').ready && row('patch').reason === 'Need 1 more ferrite', said(row('patch')));
  aloft([4, 0, 0], { good: 'valve', qty: 1, station: 'Vaneport', pay: 60 }, 29);
  ok('a hull one plate down is promised one plate, not two',
    row('patch').ready && row('patch').gain === 1 && row('patch').mark === '+1 PLATE, 1 KIT LEFT',
    said(row('patch')));
  ok('and a patch that takes the contract\'s ferrite says so',
    row('patch').warning === 'Uses ferrite the contract needs', said(row('patch')));
  ok('the patch goes on', ECON.repairNow() === true && S.hull === 30 && S.ore.ferrite === 0,
    `hull=${S.hull} ferrite=${S.ore.ferrite}`);
  S.hull = 20; S.ore.ferrite = 12;
  ok('with the kit spent the row says so, whatever else is true',
    !row('patch').ready && row('patch').reason === 'No patch kits left' && row('patch').left === 0,
    said(row('patch')));

  // Moored, none of it works, and none of it claims to.
  S.mode = 'dock';
  rows = WORK.workshopRows();
  ok('on the deck no row is ready', rows.every(r => !r.ready && r.reason === 'Only in the air'),
    rows.map(r => r.reason).join(' | '));

  // The remembered copy, which is what the frame loop actually asks for.
  aloft([3, 1, 0], null, 30);
  const a = WORK.workshopState();
  const rowsA = a.rows, keyA = a.key;
  ok('asked twice with nothing changed, the rows are not rebuilt',
    WORK.workshopState().rows === rowsA && WORK.workshopState().key === keyA);
  ok('one recipe ready is enough for the chip to glow',
    a.anyReady === true && a.craftReady === true && a.ready.valve === true && a.ready.patch === false,
    JSON.stringify(a.ready));
  S.ore.ferrite = 2;
  const b = WORK.workshopState();
  ok('and a change in the hold rebuilds them and changes the key',
    b.rows !== rowsA && b.key !== keyA && b.anyReady === false, JSON.stringify(b.ready));
  S.hull = 25; S.ore.ferrite = 4; S.ore.cobalt = 0;
  ok('a patch that would help lights the chip on its own',
    WORK.workshopState().anyReady === true && WORK.workshopState().craftReady === false
      && WORK.workshopState().ready.patch === true);

  resetState();
  ECON.resetFlightWork();
}

/* ---- THE BARGE: a place, a prize, and something that can be left alone ---- */
{
  const st = S;
  const B = D.FOES.barge;
  const events = [];
  const offs = ['foe:hit', 'barge:pod', 'foe:die', 'foe:escape', 'wave:clear', 'ship:damage', 'foe:aim', 'bolt:fire']
    .map(n => BUS.on(n, p => events.push([n, p])));
  const seen = n => events.filter(e => e[0] === n).map(e => e[1]);
  let ended = false, clock = 0;
  setEnd(() => { ended = true; });
  const fly = n => { for (let i = 0; i < n && !ended; i++) U.stepFlight(1 / 60, (clock += 1 / 60)); };

  /** Cast off and send the barge wave. With `alone`, its escort is sent home. */
  const setup = alone => {
    hands(); events.length = 0; ended = false;
    st.mode = 'flight'; st.view = 'chase';
    st.hullMax = 40; st.hull = 40; st.hold = 24; st.gunLevel = 1; st.runs = B.fromRun;
    for (const k of D.ORE_KEYS) st.ore[k] = 0;
    for (const k of D.GOOD_KEYS) st.goods[k] = 0;
    st.missions = [{ good: 'coil', qty: 1, station: 'Vaneport', pay: 80 }];
    U.resetFlight();
    moorHome(); L.startLeg();
    L.leg.danger = 1;
    const dice = Math.random; Math.random = () => 0.3;
    L.startWave();
    Math.random = dice;
    const b = L.leg.boss;
    if (alone && b) {
      for (let i = E.foes.length - 1; i >= 0; i--) {
        if (E.foes[i] !== b) { E.despawn(E.foes[i]); E.foes.splice(i, 1); }
      }
      L.leg.alive = 1; L.leg.total = 1;
      // And its gun kept quiet, unless the trial is about the gun.
      b.userData.cool = 1e9;
    }
    return b;
  };
  /** Put the barge somewhere, in a way the next frame will not undo. */
  const place = (b, x, y, z) => { b.position.set(x, y, z); b.userData.baseY = y; b.userData.phase = 0; clock = 0; };
  /** One slug, started `from` an engine or a plate by this much and flying straight back at it. */
  const shoot = (at, dx, dy, dz) => {
    const dir = new THREE.Vector3(-dx, -dy, -dz).normalize();
    E.spawnSlug(at.x + dx, at.y + dy, at.z + dz, dir);
    fly(10);
    for (let i = E.slugs.length - 1; i >= 0; i--) { E.despawn(E.slugs[i]); E.slugs.splice(i, 1); }
  };

  let b = setup(false);
  ok('the last visit of a leg can be a barge', !!b && b.userData.kind === 'barge');
  const escorts = E.foes.filter(f => f !== b);
  ok('with its escort, cast off from the barge itself',
    escorts.length === B.escorts && escorts.every(f => f.userData.kind === 'stinger' &&
      f.position.distanceTo(b.position) <= B.escortSpread * 2) && L.leg.total === 1 + B.escorts,
    escorts.map(f => f.position.distanceTo(b.position).toFixed(1)).join(' '));
  ok('it comes out of the murk above her line, on the level, already under way',
    Math.abs(b.position.y - POSE.shipPos.y - B.spawnUp) < 1e-6 && Math.abs(b.userData.dir.y) < 1e-9 &&
    Math.abs(b.userData.dir.length() - 1) < 1e-6,
    `${b.position.distanceTo(POSE.shipPos).toFixed(0)} off`);
  ok('the heap in its hopper is its cargo, chunk for chunk',
    b.userData.heap.length === b.userData.cargo &&
    b.userData.cargo === B.cargoPerPod * (B.pods.length - 1) + B.cargoAtEnd &&
    b.userData.heap.every(m => m.visible));

  // It is a place: it goes where it is going, whatever she does.
  b = setup(true);
  const was = b.position.clone();
  KEYS.d = true; KEYS.arrowup = true; fly(120); hands();
  const went = b.position.clone().sub(was); went.y = 0;
  const run = went.length();
  ok('it holds a course of its own while she turns and runs',
    Math.abs(run - B.speed * 2) < 0.2 && went.normalize().dot(b.userData.dir) > 0.9999,
    `${run.toFixed(2)} units in two seconds`);
  const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(b.quaternion);
  ok('nose first', nose.dot(b.userData.dir) > 0.999, nose.dot(b.userData.dir).toFixed(3));

  // The plating, and the engines.
  b = setup(true); fly(1);
  const u = b.userData;
  const full = u.hp;
  shoot(u.armour[1].pos, 0, 14, 0);
  ok('a slug on the plating clangs and does nothing',
    seen('foe:hit').length === 1 && seen('foe:hit')[0].blocked === true && u.hp === full);

  events.length = 0;
  shoot(u.pods[0].pos, 0, -12, 0);
  ok('a slug on an engine counts',
    seen('foe:hit').length === 1 && seen('foe:hit')[0].blocked === false && u.hp === full - 1 &&
    u.pods[0].hp === B.podHits - 1);

  // The far engine is not to be had through the hull. Engine 1 is the
  // starboard one, so a shot at it from sixteen units off to port has the
  // whole barge in the way.
  /** Sixteen units off her port side, on the level, as she lies now. */
  const toPort = () => {
    const v = new THREE.Vector3(-1, 0, 0).applyQuaternion(b.quaternion);
    v.y = 0;
    return v.normalize().multiplyScalar(16);
  };
  events.length = 0;
  let off = toPort();
  shoot(u.pods[1].pos.clone().add(new THREE.Vector3(0, 2.2, 0)), off.x, 0, off.z);
  ok('a shot at the far engine through the hopper clangs',
    seen('foe:hit').length === 1 && seen('foe:hit')[0].blocked === true && u.pods[1].hp === B.podHits,
    JSON.stringify(seen('foe:hit').map(h => h.blocked)));

  // Shoot the near engine out.
  events.length = 0;
  const rocksBefore = E.rocks.length;
  for (let i = 0; i < B.podHits - 1; i++) shoot(u.pods[0].pos, 0, -12, 0);
  ok('an engine that has had enough goes out, and says how many are left',
    seen('barge:pod').length === 1 && seen('barge:pod')[0].left === B.pods.length - 1 &&
    u.podsLeft === B.pods.length - 1 && seen('foe:die').length === 0);
  ok('and some of the cargo goes over the side, off the heap',
    E.rocks.length === rocksBefore + B.cargoPerPod &&
    u.heap.filter(m => m.visible).length === u.cargo &&
    u.cargo === u.heap.length - B.cargoPerPod);
  const at = b.position.clone();
  fly(60);
  const made = b.position.clone().sub(at); made.y = 0;
  ok('it is slower for the loss, and heels toward it',
    made.length() < B.speed * 0.9 && made.length() > B.speed * B.crippled && Math.abs(u.list) > 0.01,
    `${made.length().toFixed(2)} units a second, list ${u.list.toFixed(3)}`);

  events.length = 0;
  shoot(u.pods[0].pos, 0, -12, 0);
  ok('an engine that is out is a hole, not a target', seen('foe:hit').length === 0 && u.hp === full - B.podHits);

  // With the near one gone, the far one can be reached along the underside.
  events.length = 0;
  off = toPort();
  shoot(u.pods[1].pos, off.x, 0, off.z);
  ok('and with it out, a shot along the underside reaches the far engine',
    seen('foe:hit').length === 1 && seen('foe:hit')[0].blocked === false && u.pods[1].hp === B.podHits - 1,
    JSON.stringify(seen('foe:hit').map(h => h.blocked)));

  // All of them. The other quarter engine from below, like the first, and
  // the main drive from astern of it, back along the barge's own course.
  events.length = 0;
  while (u.pods[1].hp > 0) shoot(u.pods[1].pos, 0, -12, 0);
  while (u.pods[2].hp > 0) {
    const astern = b.userData.dir.clone().multiplyScalar(-14);
    shoot(u.pods[2].pos, astern.x, 0, astern.z);
  }
  ok('the last engine is the end of it, once',
    seen('foe:die').length === 1 && seen('foe:die')[0].kind === 'barge' && u.wreck === true && L.leg.boss === null);
  ok('and everything left in the hopper comes out',
    u.cargo === 0 && E.rocks.length === rocksBefore + u.heap.length && u.heap.every(m => !m.visible),
    `${E.rocks.length - rocksBefore} chunks`);
  ok('with nothing else up, that clears the sky', seen('wave:clear').length === 1 && !L.leg.active);
  const high = b.position.y;
  fly(120);
  ok('the wreck goes down into the cloud', b.position.y < high - 5 && E.foes.includes(b), `${(high - b.position.y).toFixed(1)} down`);
  fly(900);
  ok('and is cleared away once it is gone', !E.foes.includes(b) && !b.parent);
  events.length = 0;
  shoot(at, 0, -12, 0);
  ok('nothing can hit a wreck', seen('foe:hit').length === 0);

  // Left alone.
  b = setup(true);
  place(b, 0, B.spawnUp, -(B.giveUpRange + 20));
  fly(2);
  ok('left far enough behind, it has got away, and the sky clears',
    seen('foe:escape').length === 1 && seen('foe:escape')[0].kind === 'barge' &&
    L.leg.boss === null && !L.leg.active && seen('wave:clear').length === 1);

  // Solid.
  b = setup(true);
  place(b, 0, 1.5, 0);
  fly(2);
  ok('flying into it costs her plates',
    seen('ship:damage').length === 1 && seen('ship:damage')[0].source === 'ram' &&
    seen('ship:damage')[0].amount === B.ramDamage, JSON.stringify(seen('ship:damage').map(d => d.source + ':' + d.amount)));
  fly(20);
  ok('one blow at a time, however long she stays in it', seen('ship:damage').length === 1);

  // Its gun.
  b = setup(true);
  place(b, 0, B.spawnUp, -90); b.userData.cool = 0;
  fly(2);
  ok('inside its reach and in front of her, the gun lights before it fires',
    seen('foe:aim').length === 1 && seen('bolt:fire').length === 0 && b.userData.aiming > 0);
  fly(Math.ceil(B.aimSeconds * 60) + 2);
  ok('and then the salvo goes, from the gun under its bow',
    seen('bolt:fire').length === 1 && E.bolts.length === B.salvo &&
    seen('bolt:fire')[0].pos.distanceTo(b.userData.muzzle.position) < 1,
    `${E.bolts.length} bolts`);

  b = setup(true);
  place(b, 0, B.spawnUp, -(B.gunRange + 30)); b.userData.cool = 0;
  fly(90);
  ok('beyond its reach it leaves her alone', seen('foe:aim').length === 0);

  b = setup(true);
  place(b, 0, B.spawnUp, -(B.fireFromRange - 20)); b.userData.cool = 0;
  fly(90);
  ok('and tucked in close under it, its gun cannot bear', seen('foe:aim').length === 0);

  b = setup(true);
  place(b, 0, B.spawnUp, 90); b.userData.cool = 0;
  fly(90);
  ok('nor does it shoot at a ship that cannot see it coming', seen('foe:aim').length === 0);

  offs.forEach(f => f());
  hands();
  L.endLeg(false);
}

/* ---- DRIFTERS FLY NOSE FIRST ---- */
{
  const st = S; hands();
  setEnd(() => {});
  st.mode = 'flight'; st.hullMax = 40; st.hull = 40; st.runs = 0;
  U.resetFlight(); moorHome(); L.startLeg();
  const out = [];
  for (const kind of ['stinger', 'grabber']) {
    const f = E.spawnFoe(kind);
    L.leg.alive++; L.leg.total++; L.leg.active = true;
    U.stepFlight(1 / 60, 1 / 60);
    f.updateMatrixWorld();
    // The eye is on the nose of both of them.
    const eye = f.userData.eye.getWorldPosition(new THREE.Vector3()).sub(f.position).normalize();
    out.push(eye.dot(f.userData.dir));
  }
  ok('a stinger and a grabber both lead with the eye, not the engines',
    out.every(d => d > 0.99), out.map(d => d.toFixed(2)).join(' '));
  L.endLeg(false);
}

/* ---- THINGS TO MEET ON THE WAY ---- */
{
  const { sights } = SIGHT, G = D.SIGHTS, dt = 1 / 60;
  let now = 0, over = null;
  /** Cast off on a given trip. */
  const sail = (trip, more = {}) => {
    hands();
    resetState();
    Object.assign(S, { mode: 'flight', runs: 5, at: 'Cinder Dock', course: 'Vaneport', hull: 9999, hullMax: 9999 }, more);
    S.stats.legsFlown = trip;
    over = null; setEnd(c => { over = c; });
    U.resetFlight(); L.startLeg();
  };
  const step = (n = 1, each) => {
    for (let i = 0; i < n && over === null; i++) {
      now += dt;
      if (L.leg.countdown > 0) L.leg.countdown = 1e9;      // no waves but the ones she walks into
      U.stepFlight(dt, now);
      if (each && each() === true) return true;
    }
    return false;
  };
  const beside = (at, d) => { POSE.shipPos.copy(at); POSE.shipPos.x += d; POSE.faceShip(-Math.PI / 2); };
  /** The first trip with one of these on it, sailed. */
  const find = (want, more) => {
    for (let trip = 0; trip < 80; trip++) {
      sail(trip, more);
      const s = sights.find(want);
      if (s) return s;
      L.endLeg(false);
    }
    return null;
  };
  const heard = [];
  const offs = ['sight:near', 'sight:take', 'sight:done', 'sight:hail', 'sight:trap', 'wave:start', 'foe:escape'].map(e => BUS.on(e, p => heard.push({ e, ...p })));
  const count = e => heard.filter(h => h.e === e).length;

  // Where they are.
  {
    const places = () => sights.filter(s => !s.moves).map(s => s.kind + s.at.toArray().map(v => v.toFixed(2)).join()).join('|');
    sail(4); const a = places(); L.endLeg(false);
    sail(4); const b = places(); step(300); const c = places(); L.endLeg(false);
    sail(5); const d = places(); L.endLeg(false);
    ok('a trip lays its sky out the same way every time, and nothing in it wanders', a === b && b === c, `${a.split('|').length} things`);
    ok('and the next trip has another', a !== d);

    let dock = 1e9, apart = 1e9, wind = 1e9, lane = 1e9, low = 1e9, near = 0, minutes = 0, kinds = {};
    const V = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), W = new THREE.Vector3();
    for (let trip = 0; trip < 24; trip++) for (const at of ['Cinder Dock', 'Vaneport', 'Low Hollow']) {
      sail(trip, { at, course: at === 'Vaneport' ? 'Cinder Dock' : 'Vaneport' });
      const still = sights.filter(s => !s.moves);
      for (const s of still) {
        dock = Math.min(dock, PLACE.nearestTo(s.at).gap); wind = Math.min(wind, PLACE.windAt(s.at).gap); low = Math.min(low, PLACE.heightOf(s.at));
        for (const o of still) if (o !== s) apart = Math.min(apart, o.at.distanceTo(s.at));
        for (const m of D.STATIONS) for (const n of D.STATIONS) if (m < n) {
          PLACE.berthOf(m, A); PLACE.berthOf(n, B); W.subVectors(B, A);
          const k = Math.max(0, Math.min(1, V.subVectors(s.at, A).dot(W) / W.lengthSq()));
          lane = Math.min(lane, V.copy(A).addScaledVector(W, k).distanceTo(s.at));
        }
      }
      // Straight there, looking ahead: what comes within sight.
      W.copy(L.leg.dest); const far = W.length(); W.normalize();
      const got = new Set();
      for (let u = 0; u < far; u += 30) for (const s of still) {
        V.copy(W).multiplyScalar(u).sub(s.at).negate();
        if (V.length() < G.seen && V.dot(W) > V.length() * 0.5) got.add(s);
      }
      for (const s of got) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
      near += got.size; minutes += far / D.LEG.forwardSpeed / 60;
      L.endLeg(false);
    }
    ok('nothing lies within 500 units of a dock, or on top of anything else', dock > 500 && apart > 500, `dock ${dock.toFixed(0)}, each other ${apart.toFixed(0)}`);
    ok('nor in the way: off the straight line between any two docks, and out of the wind', lane >= G.offLane - 1 && wind >= G.offWind - 1, `line ${lane.toFixed(0)}, wind ${wind.toFixed(0)}`);
    ok('nor down where the pressure is', low > D.DEEP.from, low.toFixed(0));
    const rate = near / minutes * 2;
    ok('two or three things come in sight in two minutes', rate > 1.8 && rate < 3.8, `${rate.toFixed(2)} ${JSON.stringify(kinds)}`);
  }

  // The wreck.
  const lone = s => s.kind === 'wreck' && !s.trap;
  {
    const w = find(lone);
    const was = { scrip: S.scrip, crates: D.GOOD_KEYS.reduce((n, k) => n + S.goods[k], 0), ore: D.ORE_KEYS.reduce((n, k) => n + S.ore[k], 0) };
    beside(w.at, 400); step(30);
    ok('a wreck smokes, and is not named until she is near', w.word === 'SMOKE' && w.puffed > -1 && !!w.hull, w.word);
    beside(w.at, 60); step(30);
    ok('and then it is', w.word === 'WRECK' && count('sight:near') === 1, w.word);
    for (const c of w.crates) { POSE.shipPos.copy(c.at); POSE.shipPos.y += 6; step(150); }
    const got = { scrip: S.scrip - was.scrip, crates: D.GOOD_KEYS.reduce((n, k) => n + S.goods[k], 0) - was.crates, ore: D.ORE_KEYS.reduce((n, k) => n + S.ore[k], 0) - was.ore };
    ok('flying close brings its crates aboard: a finished one, some scrip and some ore', got.crates === 1 && got.scrip > 0 && got.ore > 0 && w.left === 0 && count('sight:done') === 1, JSON.stringify(got));
    beside(w.at, 2000); step(20); beside(w.at, 60); heard.length = 0; const s0 = S.scrip; step(120);
    ok('one she has emptied is remembered, and has nothing more for her', S.scrip === s0 && !heard.length && !w.crates.some(c => c.mesh) && w.markWithin === 0);
    L.endLeg(false);
  }
  {
    const w = find(lone);
    beside(w.at, 90); step(5);
    const c = w.crates[1];
    POSE.shipPos.copy(c.at); POSE.shipPos.x += 40; POSE.faceShip(-Math.PI / 2);
    KEYS.f = true; step(150); KEYS.f = false;
    ok('the mining beam brings a crate in from where she cannot reach it', c.gone);
    // And the hull is a thing, not a picture.
    let nearest = 1e9;
    POSE.shipPos.copy(w.at); POSE.shipPos.x += 30; POSE.faceShip(-Math.PI / 2); KEYS.arrowup = true; const plates = S.hull;
    step(200, () => { nearest = Math.min(nearest, w.hull ? w.at.distanceTo(POSE.shipPos) : 1e9); });
    ok('she is shouldered off a hull and it costs her nothing', nearest > 2 && S.hull === plates, `nearest ${nearest.toFixed(1)}`);
    hands(); L.endLeg(false);
  }
  {
    heard.length = 0;
    const w = find(s => s.trap);
    ok('a trap is only ever set in drifter country', PLACE.dangerAt(w.at).level >= 0.5);
    beside(w.at, 300); step(60);
    const quiet = E.foes.length;
    beside(w.at, 80); step(3);
    ok('and springs when she is close, from behind it', quiet === 0 && E.foes.length === G.wreck.trapSize && L.leg.active && L.leg.alive === G.wreck.trapSize && count('sight:trap') === 1
      && E.foes.every(f => f.position.distanceTo(POSE.shipPos) > 80), `${quiet} then ${E.foes.length}`);
    L.endLeg(false);
  }

  // The ship in trouble.
  {
    heard.length = 0;
    const s = find(q => q.kind === 'distress');
    beside(s.at, 420); step(60);
    ok('a ship in trouble has drifters round it, which are none of hers yet', !E.foes.length && !L.leg.active && s.pests.every(p => p.mesh));
    beside(s.at, 200); step(5);
    ok('they come for her when she comes near', E.foes.length === s.pests.length && L.leg.alive === E.foes.length && s.pests.every(p => !p.mesh));
    // She thinks better of it.
    beside(s.at, 1500); step(5);
    ok('leaving them to it costs nothing and pays nothing', S.scrip === 0 && !s.roused && !s.over && !E.foes.length && !L.leg.active, JSON.stringify([S.scrip, s.roused, s.over, E.foes.length, L.leg.active, s.gap | 0, s.pests.map(p => [p.down, !!p.foe])]));
    beside(s.at, 200); step(5);
    for (const f of E.foes) f.userData.fleeing = true;
    step(2);
    ok('seen off, it pays there and then, once', S.scrip === G.distress.pay && count('sight:done') === 1, S.scrip);
    const from = s.at.clone(); step(600);
    ok('and goes on its way', s.at.distanceTo(from) > 50 && S.scrip === G.distress.pay, s.at.distanceTo(from).toFixed(0));
    L.endLeg(false);
  }

  // The mother lode.
  {
    const s = find(q => q.kind === 'lode');
    beside(s.at, 400); step(60);
    ok('a mother lode is a great rock from far off', !!s.heart && !E.rocks.some(r => r.userData.lode));
    beside(s.at, 120); step(60);
    const mine = E.rocks.filter(r => r.userData.lode), load = mine.reduce((n, r) => n + r.userData.yield, 0);
    ok('and near to, a hold full of one ore', mine.length === G.lode.chunks + 1 && load >= D.START.hold && mine.every(r => r.userData.ore === s.ore) && !s.heart, `${load} ${s.ore}`);
    const at = mine[2].position.clone();
    E.despawn(mine[2]); E.rocks.splice(E.rocks.indexOf(mine[2]), 1); step(2);
    beside(s.at, 1200); step(5);
    const away = E.rocks.filter(r => r.userData.lode).length;
    beside(s.at, 120); step(5);
    const back = E.rocks.filter(r => r.userData.lode);
    ok('what she worked stays worked, and what she left is there when she comes back', away === 0 && back.length === mine.length - 1 && !back.some(r => r.position.distanceTo(at) < 0.1), `${away} then ${back.length}`);
    const plates = S.hull, heart = back.find(r => r.userData.heart);
    POSE.shipPos.copy(heart.position); POSE.shipPos.x += 14; POSE.faceShip(-Math.PI / 2);
    for (const r of back) if (r !== heart) { E.despawn(r); E.rocks.splice(E.rocks.indexOf(r), 1); }
    KEYS.arrowup = true; step(180); hands();
    ok('the great rock throws her off, whole, and costs her nothing', !!heart.parent && S.hull === plates);
    L.endLeg(false);
  }

  // Everybody else.
  {
    let lines = 0, wrong = [], twice = 0;
    for (let trip = 0; trip < 12; trip++) {
      sail(trip, { at: D.STATIONS[trip % 7], course: D.STATIONS[(trip + 3) % 7] });
      heard.length = 0;
      for (const s of sights.filter(q => q.kind === 'hauler')) { beside(s.at, 60); step(1); L.leg.t += 20; step(20); }
      const words = heard.filter(h => h.e === 'sight:hail').map(h => h.words);
      if (new Set(words).size < words.length) twice++;
      for (const line of words) {
        lines++;
        const pays = line.match(/^(.+) gives (\d+) scrip for a (.+)\.$/);
        if (pays && ECON.sellPriceFresh(D.GOOD_KEYS.find(k => D.GOOD_NAME[k] === pays[3]), pays[1]) !== +pays[2]) wrong.push(line);
        if (/mother lode/.test(line) && !sights.some(q => q.kind === 'lode' && line.includes(D.ORE[q.ore].name.toLowerCase()))) wrong.push(line);
        const thick = line.match(/Watch out in (.+)\. It/);
        if (thick && !D.COUNTRY.some(c => c.name.toLowerCase() === thick[1].toLowerCase())) wrong.push(line);
        if (/undefined|NaN|Infinity|null/.test(line)) wrong.push(line);
      }
      L.endLeg(false);
    }
    ok('other haulers call to her, and what they say is so', lines > 20 && !wrong.length, `${lines} lines ${wrong.join(' / ')}`);
    ok('and no line is said twice in a trip', twice === 0, `${twice} trips`);
    const s = find(q => q.kind === 'hauler');
    beside(s.at, 60); step(1);
    const before = [S.scrip, S.stats.hostilesDowned].join();
    KEYS[' '] = true; step(200); hands();
    ok('shooting one does nothing', [S.scrip, S.stats.hostilesDowned].join() === before && !s.over);
    L.endLeg(false);
  }

  // The barge on its own road.
  {
    let early = 0, most = 0;
    for (let trip = 0; trip < 60; trip++) { sail(trip, { runs: D.FOES.barge.fromRun - 1 }); early += sights.some(s => s.kind === 'barge') ? 1 : 0; L.endLeg(false); }
    const s = find(q => q.kind === 'barge');
    most = sights.filter(q => q.kind === 'barge').length;
    ok('no barge is on the road for a new pilot, and never two', early === 0 && most === 1, `${early}`);
    beside(s.at, 250); step(3);
    ok('she can go after it, and it counts as the trip\'s one barge', !!s.foe && L.leg.boss === s.foe && L.leg.hadBoss && L.leg.alive === 1);
    const at = s.at.clone();
    beside(s.at, 900); step(5);
    ok('left alone it carries on along its road', !s.foe && !s.over && !L.leg.boss && !L.leg.active && !E.foes.length && s.at.distanceTo(at) < 20, `${s.at.distanceTo(at).toFixed(1)}`);
    L.endLeg(false);
  }

  ok('and all of it is put away at the end of a trip', world.children.length === 0 && sights.length === 0, `${world.children.length}`);
  offs.forEach(f => f());
  hands();
}

/* ============================================================
   A DOCK IS SOLID. See flight/solid.js.
   ============================================================ */
{
  const K = D.DOCK.solid, top = D.LEG.forwardSpeed;
  let bumps = 0, ended = null;
  const off = BUS.on('dock:bump', () => { bumps++; });
  setEnd(crashed => { ended = crashed; });
  const berth = new THREE.Vector3(), mid = new THREE.Vector3(), out = new THREE.Vector3();
  let t = 0;

  /**
   * In the air, with `name`'s dock stood facing south, and her put `at` in the
   * dock's own frame and pointed at `aim` there.
   */
  const set = (name, at, aim) => {
    hands(); ended = null; bumps = 0;
    resetState(); S.mode = 'flight'; S.view = 'chase'; S.hull = S.hullMax = 30;
    S.at = name === 'Cinder Dock' ? 'Kettle Bay' : 'Cinder Dock'; S.course = name;
    U.resetFlight(); L.startLeg();
    const leg = L.currentLeg(); leg.rockTimer = 1e9; leg.away = true; leg.countdown = 1e9;
    PLACE.berthOf(name, berth); out.set(0, 0, 1);
    mid.copy(berth).addScaledVector(out, -D.DOCK.holdOff);
    SOLID.standDock(name, mid, out);
    POSE.shipPos.set(mid.x + at[0], mid.y + at[1], mid.z + at[2]);
    POSE.faceShip(Math.atan2(aim[0] - at[0], -(aim[2] - at[2])));
    return leg;
  };
  /** Fly at full ahead, and say how near the middle of the dock she ever got, on the level. */
  const fly = (secs, each) => {
    let least = Infinity;
    for (let i = 0; i < secs * 60 && ended === null; i++) {
      KEYS.arrowup = true;
      if (each) each();
      for (let j = E.rocks.length - 1; j >= 0; j--) { E.despawn(E.rocks[j]); E.rocks.splice(j, 1); }
      U.stepFlight(1 / 60, t); t += 1 / 60;
      least = Math.min(least, Math.hypot(POSE.shipPos.x - mid.x, POSE.shipPos.z - mid.z));
    }
    return least;
  };
  const done = () => { hands(); if (L.currentLeg()) L.endLeg(true); };

  // Square on from behind, at the height of the ring. She used to go through
  // the tower and out of the front.
  let leg = set('Cinder Dock', [0, 0, -200], [0, 0, 0]);
  let least = fly(12);
  // How far out its hull goes behind and to the sides, piers and all left out.
  const ring = 12;
  ok('flown square at the back of a dock she is stopped by it', ended === null && least > ring && U.groundSpeed() < 0.05 * top && POSE.shipPos.z < mid.z,
    `as near as ${least.toFixed(1)}, speed ${U.groundSpeed().toFixed(1)}`);
  ok('and it is told once, and costs her nothing', bumps === 1 && S.hull === 30, `${bumps} bumps, hull ${S.hull}`);
  done();

  // The same with no dock stood there, so that the trial above is seen to be about the dock.
  leg = set('Cinder Dock', [0, 0, -200], [0, 0, 0]); SOLID.noDock();
  least = fly(10);
  ok('(with no dock stood there she goes straight through where it was)', least < 5, least.toFixed(1));
  done();

  // At a slant across its side: she slides along it and comes away with way on.
  leg = set('Cinder Dock', [-160, 0, -40], [20, 0, -22]);
  least = fly(12);
  ok('met at a slant she slides round it and goes on', ended === null && least > ring - 6 && POSE.shipPos.x > mid.x + 60 && U.groundSpeed() > 0.6 * top,
    `as near as ${least.toFixed(1)}, got to x ${(POSE.shipPos.x - mid.x).toFixed(0)}, speed ${U.groundSpeed().toFixed(1)}`);
  done();

  // Down onto the top of it. Every dock hangs from gas bags, so she is dived
  // at the cloth of each, and the line she flies must not go through any of it.
  let through = '', missed = '', faces = 0;
  const ray = new THREE.Ray(), was = new THREE.Vector3(), step = new THREE.Vector3(), hitAt = new THREE.Vector3();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (const name of D.STATIONS) {
    const g = YARD.layOut(name, 'canvas'), p = g.attributes.position.array, ix = g.index.array;
    faces += ix.length / 3;
    // The middle of the biggest balloon, which has cloth all round it. The
    // cloth is sewn from loose squares, so it is asked for by name.
    const bags = D.STATION_LOOKS[name].parts.filter(p => p[0].startsWith('balloon')), on = bags.reduce((x, y) => y[1].size > x[1].size ? y : x)[1].at;
    for (const stood of [true, false]) {
      const dive = Math.atan2(-70, 60);
      leg = set(name, [on[0], on[1] + 70, on[2] - 60], on);
      if (!stood) SOLID.noDock();
      POSE.turnShip(0, dive);
      let crossed = 0;
      was.copy(POSE.shipPos);
      fly(8, () => {
        KEYS.w = POSE.shipFwd.y < Math.sin(dive) - 0.02; KEYS.s = POSE.shipFwd.y > Math.sin(dive) + 0.02;
        step.subVectors(POSE.shipPos, was);
        const far = step.length();
        if (far > 1e-6) {
          ray.origin.copy(was).sub(mid); ray.direction.copy(step).divideScalar(far);
          for (let f = 0; f < ix.length; f += 3) {
            A.fromArray(p, ix[f] * 3); B.fromArray(p, ix[f + 1] * 3); C.fromArray(p, ix[f + 2] * 3);
            if (ray.intersectTriangle(A, B, C, false, hitAt) && hitAt.distanceTo(ray.origin) <= far) crossed++;
          }
        }
        was.copy(POSE.shipPos);
      });
      if (stood && crossed) through += ` ${name} ${crossed}`;
      if (!stood && !crossed) missed += ` ${name}`;
      done();
    }
  }
  ok('dived at the gas bags of each of the seven she never goes through the cloth', !through && faces > 1000, through || `${faces} faces of it`);
  ok('(and with no dock stood there the same dive goes through it, at all seven)', !missed, missed);

  // And the way in is as it was, at every one of them: straight in, off to
  // either side, from above and from below. Never a bump, and moored.
  let clean = 0, tried = 0, worst = '';
  for (const name of D.STATIONS) {
    for (const from of [[0, 0, 300], [150, 0, 250], [-150, 0, 250], [260, 0, 90], [-260, 0, 90], [0, 90, 260], [0, -90, 260], [120, 60, 200]]) {
      leg = set(name, from, [0, 0, D.DOCK.holdOff]);
      // Nose down or up to it as well, as the mark would have her.
      const dive = Math.atan2(-from[1], Math.hypot(from[0], from[2] - D.DOCK.holdOff));
      POSE.turnShip(0, dive);
      fly(14, () => { KEYS.w = POSE.shipFwd.y < Math.sin(dive) - 0.02; KEYS.s = POSE.shipFwd.y > Math.sin(dive) + 0.02; });
      tried++;
      if (ended === false && bumps === 0) clean++; else worst = `${name} from ${from}: ${ended === false ? 'moored' : 'not moored'}, ${bumps} bumps`;
      done();
    }
  }
  ok('steering for the berth she never touches the dock, and is moored, at all seven', clean === tried, `${clean} of ${tried}. ${worst}`);

  // Casting off, it is astern of her, and whichever way she turns she is not held in the berth.
  let held = 0;
  for (const turn of [0, 1.2, -1.2, 2.6]) {
    hands(); ended = null; bumps = 0;
    resetState(); S.mode = 'flight'; S.at = 'Cinder Dock'; S.course = 'Vaneport';
    U.resetFlight(); L.startLeg(); standNear(L.currentLeg(), true);
    L.currentLeg().rockTimer = 1e9;
    mid.copy(SOLID.stand.at);
    const key = turn > 0 ? 'd' : 'a', north = Math.atan2(POSE.shipFwd.x, -POSE.shipFwd.z);
    fly(12, () => {
      let swung = Math.atan2(POSE.shipFwd.x, -POSE.shipFwd.z) - north;
      swung = Math.abs(Math.atan2(Math.sin(swung), Math.cos(swung)));
      KEYS[key] = swung < Math.abs(turn) - 0.05;
    });
    if (POSE.shipPos.length() < 100) held++;
    done();
  }
  ok('cast off and turned any way, she gets clear of the dock she left', held === 0, `${held} held`);

  off();
  setEnd(() => {});
  hands();
}

console.log(fails === 0 ? '\nALL TRIALS PASS' : `\n${fails} TRIAL(S) FAILED`);
process.exit(fails ? 1 : 0);
