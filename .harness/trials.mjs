/* Targeted trials. Each one drives the real modules and asserts a fact. */
import { THREE, flyLeg, M, reset, world, E, D, S, U, BUS, L, setEnd, KEYS, POSE, NAVMOD } from './sim.bundle.mjs';
const hands = () => { for (const k of Object.keys(KEYS)) KEYS[k] = false; };

let fails = 0;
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
  L.startLeg();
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

  U.resetFlight(); L.startLeg();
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

  U.resetFlight(); L.startLeg();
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
    U.resetFlight(); L.startLeg();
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
    U.resetFlight(); L.startLeg();
    L.leg.active = true; L.leg.alive = 1; L.leg.total = 1;

    let got = null;
    const offs = [on('foe:hit', () => { got = got || 'foe'; }),
                  on('rock:mine', () => { got = got || 'rock'; })];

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
  U.resetFlight(); L.startLeg();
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
  U.resetFlight(); L.startLeg();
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
    U.resetFlight(); L.startLeg();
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
    // The harness gives up at twenty thousand frames. A leg that gets there
    // did not END, it was abandoned, and everything measured about it after
    // that point is the harness talking to itself rather than the game
    // finishing a run. Without this the whole fuzz trial once passed while not
    // a single leg of it ever reached a conclusion.
    if (r.frames >= 20000) capped++;
    if (!r.crashed) arrived++;
  }
  ok('150 fuzzed legs, no throw', bad === 0, `${bad} threw`);
  ok('150 fuzzed legs, no NaN', nan === 0);
  ok('150 fuzzed legs, world emptied every time', leak === 0, `${leak} leaked`);
  ok('150 fuzzed legs, every one of them actually ended', capped === 0,
    `${capped} ran out of frames`);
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

  ok('a ship that never reaches the berth still ends her run',
    wandered.secs >= D.LEG.maxSeconds - 1,
    `${wandered.secs.toFixed(0)}s, valve at ${D.LEG.maxSeconds}s`);
  ok('and it is called in as a turn back, not a delivery',
    wandered.crashed === true);
  ok('so the contract is still owed',
    S.goods.valve === 1 && S.scrip === 0,
    `valve=${S.goods.valve} scrip=${S.scrip}`);
  ok('and the run is not counted', S.runs === 0, `runs=${S.runs}`);

  /*
   * Taking too long is not a wreck. Running the safety valve through the abort
   * path made it one: it stamped RUN ABORTED, jettisoned half the hold and
   * cut the hull back to the limp home floor, which punishes a child for
   * exploring the one thing the open sky is inviting them to explore. Missing
   * the delivery is the whole of the penalty.
   */
  const ore = D.ORE_KEYS.reduce((a, k) => a + S.ore[k], 0);
  ok('turning back is not a wreck, so the hold comes home', ore === 27, `ore=${ore}`);
  ok('and the hull is not cut back to the limp home floor',
    S.hull === S.hullMax, `${S.hull}/${S.hullMax}`);
  ok('and it is not counted against her as an abort', S.stats.aborts === aborts,
    `aborts went ${aborts} -> ${S.stats.aborts}`);
  // The screen only has the result object to go on, so the flag has to reach it.
  ok('and the arrival screen is told, so it can say so',
    wandered.res && wandered.res.turnedBack === true);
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
  ok('and it is not a turn back either', full.res.turnedBack === false);
}

/* ---- 8b. ...and flying it properly still pays ---- */
{
  reset();
  const flown = flyLeg({
    seed: 424242, dtMode: 'slow', fire: false,
    goods: { valve: 1 },
    mission: { good: 'valve', qty: 1, station: 'Vaneport', pay: 50 }
  });

  ok('flying the same leg straight arrives well inside the valve',
    flown.crashed === false && flown.secs < D.LEG.maxSeconds,
    `${flown.secs.toFixed(0)}s`);
  ok('and that one does pay', S.scrip === 50 && S.goods.valve === 0,
    `scrip=${S.scrip} valve=${S.goods.valve}`);
  ok('and is counted as a run', S.runs === 1, `runs=${S.runs}`);
}

/* ---- THE COMPASS AND THE ALTIMETER ---- */
{
  const { nav, updateNav } = NAVMOD;
  const deg = r => r * 180 / Math.PI;
  const near = (a, b, tol) => Math.abs(a - b) <= (tol || 0.01);
  const dock = { x: 0, y: 0, z: -D.LEG.distance };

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

console.log(fails === 0 ? '\nALL TRIALS PASS' : `\n${fails} TRIAL(S) FAILED`);
process.exit(fails ? 1 : 0);
