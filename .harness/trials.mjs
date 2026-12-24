/* Targeted trials. Each one drives the real modules and asserts a fact. */
import { THREE, flyLeg, M, reset, world, E, D, S, U, BUS, L, setEnd, KEYS, POSE, NAVMOD, PLACE, CHART, HANDS, GUIDE } from './sim.bundle.mjs';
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
  st.mission = { good: 'coil', qty: 1, station: 'Vaneport', pay: 80 };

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
  st.mission = { good: 'coil', qty: 1, station: 'Vaneport', pay: 80 };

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
  st.mission = { good: 'coil', qty: 1, station: 'Vaneport', pay: 80 };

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
  ok('and the contract is still hers', S.mission && S.mission.good === 'coil');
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
  ok('and the wrong dock does not pay the contract', S.scrip === 0 && S.mission && S.mission.station === 'Vaneport');
  ok('which is still where she is steered for next', S.course === 'Vaneport', `${S.course}`);

  // At the right dock without the crates: made on the deck, handed over there.
  S.at = 'Vaneport';
  S.goods.valve = 0;
  ok('nothing is signed for without the crates', L.deliverHere() === null && !!S.mission);
  S.goods.valve = 1;
  ok('and with them made on the deck, it is', !!L.deliverHere() && S.scrip > 0 && !S.mission && S.at === 'Vaneport');
}

/* ---- WHAT THE CHART SAYS ABOUT A DOCK ---- */
{
  const said = n => CHART.stationRows(n).map(r => r.text).join('; ');
  hands(); setEnd(() => {}); moorHome();
  S.mode = 'dock'; S.visited = ['Cinder Dock'];
  ok('the chart knows where she is moored', said('Cinder Dock') === 'You are moored here', said('Cinder Dock'));
  // 400 across, 2500 north and 300 up is 2550 units, which is 75 seconds at 34.
  ok('and how far, how long and how high another dock is',
    said('Vaneport') === '2.5 km, 1 min 15 s; 300 m higher; new to you', said('Vaneport'));
  S.visited.push('Vaneport');
  ok('and that she has been there', said('Vaneport').endsWith('been there'));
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
  const says = leg => { const g = readGuide(leg); return [g.name, distanceWords(g.gap), climbWords(g.up)].join(' ').trim(); };
  S.at = 'Cinder Dock'; S.course = null; S.mode = 'flight';
  U.resetFlight();
  L.startLeg();
  let leg = L.currentLeg();
  ok('with no course the guide names the nearest dock', !readGuide(leg).bound && says(leg) === 'Cinder Dock 0 m', says(leg));
  ok('and never says infinity', !/Inf|NaN|null|undefined/.test(says(leg) + distanceWords(Infinity) + distanceWords(NaN) + climbWords(NaN)));
  L.setCourse('Vaneport');
  ok('a course set in flight changes it at once', readGuide(leg).bound && says(leg) === 'Vaneport 2.5 km \u25B2 CLIMB 300 m', says(leg));
  L.setCourse('Low Hollow');
  ok('and a dock below her says to dive', says(leg) === 'Low Hollow 2.2 km \u25BC DIVE 300 m', says(leg));
  L.setCourse('Kettle Bay');
  ok('one at about her height says neither', climbWords(readGuide(leg).up) === '', says(leg));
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
  const reach = D.DOCK.ringRadius + D.DOCK.ringTube;
  ok('nothing solid is inside the berth she moors in', D.DOCK.holdOff - reach > D.LEG.arriveWithin, `${D.DOCK.holdOff - reach}`);
  ok('nor where the camera is at cast off', D.DOCK.holdOff - reach > D.CAMERA.chase.distance);
  U.resetFlight();
  L.endLeg(true);
  S.course = null;
  ok('moored, it is where she is', !readGuide(null).flying && says(null) === S.at + ' 0 m', says(null));
}

/* ---- THE WORKSHOP: four rows, and every one of them says why ---- */
import { ECON, WORK, resetState } from './sim.bundle.mjs';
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
    S.mission = mission || null;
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
    st.mission = { good: 'coil', qty: 1, station: 'Vaneport', pay: 80 };
    U.resetFlight();
    moorHome(); L.startLeg();
    L.leg.wave = L.leg.maxWaves - 1;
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

console.log(fails === 0 ? '\nALL TRIALS PASS' : `\n${fails} TRIAL(S) FAILED`);
process.exit(fails ? 1 : 0);
