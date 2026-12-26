/* Headless harness. Real gameplay modules, stubbed renderer. */

/* ---- minimal DOM so input.js can wire itself ---- */
const listeners = {};
globalThis.window = {
  innerWidth: 1280, innerHeight: 720,
  addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
  matchMedia: () => ({ matches: false })
};
globalThis.document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ getContext: () => null, style: {} }) };
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { S, resetState } = await import('../src/state.js');
const { on, emit } = await import('../src/bus.js');
const D = await import('../src/data.js');
const { leg, currentLeg, startLeg, endLeg } = await import('../src/flight/leg.js');
const U = await import('../src/flight/update.js');
const E = await import('../src/scene/entities.js');
const I = await import('../src/flight/input.js');
const { world } = await import('../src/scene/setup.js');
const P = await import('../src/flight/pose.js');
const PL = await import('../src/flight/places.js');
/*
 * The copy of three the GAME is using. The bundle inlines its own, so a check
 * that imports 'three' for itself is holding a different set of classes and
 * anything it patches on them is never called by the modules under test.
 */
export const THREE = await import('three');

I.initInput();

/* ---- counters ---- */
export const M = {};
function bump(k, n) { M[k] = (M[k] || 0) + (n === undefined ? 1 : n); }
function reset() { for (const k of Object.keys(M)) delete M[k]; }

const EV = ['grabber:latch', 'grabber:steal', 'grabber:shakeoff', 'foe:spawn', 'foe:die',
  'foe:escape', 'rock:crash', 'rock:near', 'ship:damage', 'ship:system', 'wave:start',
  'wave:clear', 'hold:full', 'foe:hit', 'ship:abort', 'rock:mine', 'gun:fire'];
for (const e of EV) on(e, p => {
  bump('ev:' + e);
  if (e === 'foe:spawn') bump('spawn:' + p.kind);
  if (e === 'foe:die') bump('die:' + p.kind);
  if (e === 'foe:escape') bump('escape:' + p.kind);
  if (e === 'rock:crash') bump(p.damaged ? 'rock:bite' : 'rock:clang');
  if (e === 'grabber:steal') bump('steal:' + p.kind);
  if (e === 'ship:damage') bump('dmg:' + p.source, p.amount);
});

let ended = null;
/**
 * Watch the leg end.
 *
 * Re-armed by `flyLeg` on every call, not just once at import. A trial that
 * wants to watch a leg itself calls `setEnd`, which REPLACES this, and until
 * this was re-armed the replacement outlived the trial that installed it: from
 * that point on `ended` was never assigned, every subsequent `flyLeg` ran to
 * the twenty thousand frame cap instead of finishing, and the exit was read as
 * a clean arrival. The fuzz trial ran its hundred and fifty legs that way and
 * reported them as passes.
 */
function watchLeg() { U.setLegEndHandler(crashed => { ended = crashed; }); }
watchLeg();

/** How much ore the bot stops for in a leg before it gets on with the run. */
const BOT_ORE_PER_LEG = 6;
/** And how long into a leg it goes on looking for ore, seconds. */
const BOT_MINES_UNTIL = 150;
/** How long the bot flies before it calls for a tow, seconds. */
const BOT_CALLS_TOW = 600;

/* ---- a bot that plays roughly like a child: chase the nearest thing, hold fire ---- */
function bot(rng, skill) {
  const keys = I.keys;
  keys.a = keys.d = keys.w = keys.s = false;

  // Full ahead the whole way. A leg ends by ARRIVING now, so a bot that never
  // opens up just hangs in the sky until the safety valve.
  keys.arrowup = true;
  keys.arrowdown = false;
  // The mining beam, held the whole way. It cuts only what it is pointed at,
  // so holding it is what a child who has found the button does.
  keys.f = true;

  /*
   * SHE FLIES TO THE DOCK. That is the whole job, and it is what the old bot
   * got for free when the only thing a ship could do was go forward. On a
   * helm it has to be steered for, so the bearing to the destination is the
   * thing the bot answers, and shooting is opportunistic on top of it.
   */
  const L = currentLeg();
  if (!L) return;

  /*
   * Where it is going. The dock by default, but ore pockets now sit OFF the
   * nose on purpose, so a bot that only ever flew the straight line mined
   * nothing at all and reported an empty hold as if the field were broken.
   * A pilot detours; so does this. Only for ore that is roughly ahead and not
   * far, so it never wanders off and forgets the run.
   */
  // With no course set it makes for whatever dock is nearest that is not the
  // one it has just left.
  let mark = L.dest || PL.berthOf(PL.nearestTo(P.shipPos, L.from).name);
  const berth = mark;
  // Only while there is room for it. The beam leaves a chunk whole when the
  // hold is full, so a bot that went on steering for ore it could not take
  // drew up in front of the first chunk after filling up and sat there until
  // the safety valve called the run in.
  let aboard = 0;
  for (const k of D.ORE_KEYS) aboard += S.ore[k];
  // And only a few chunks' worth. Mining is a stop and a few seconds' hold
  // per chunk now, so a bot that filled its hold every leg before going on
  // spent the whole leg mining and ran out the safety valve. A pilot on a
  // contract takes some ore on the way and gets on with the delivery.
  // Nor for ever. Past a couple of minutes she has had her chance at the
  // ore and gets on with the delivery whatever she has aboard.
  if (S.hold > aboard && (L.oreMined || 0) < BOT_ORE_PER_LEG && L.t < BOT_MINES_UNTIL) {
    let best = null, bd = 1e9;
    for (const r of E.rocks) {
      const d = r.position.distanceTo(P.shipPos);
      if (d > bd || d > 260) continue;
      const off = r.position.clone().sub(P.shipPos);
      if (off.dot(P.shipFwd) <= 0) continue;          // behind her
      bd = d; best = r;
    }
    if (best) {
      mark = best.position; M.botChoseRock = (M.botChoseRock||0)+1;
      /*
       * She draws up in front of it. Mining is a beam held on the stone for
       * a few seconds now, not a spray of slugs that cleared everything near
       * her path from a hundred units out, so a pilot who wants a chunk stops
       * for it. Flat out the whole way, the bot simply flew into every chunk
       * it was trying to mine and reported eight plates a leg of damage that
       * no child steering for ore would take.
       */
      if (bd < 62) keys.arrowup = false;
      if (bd < 44) keys.arrowdown = true;
    }
  }

  M.botFrames = (M.botFrames||0)+1;
  const aim = mark.clone().sub(P.shipPos);
  const ahead = Math.max(1, aim.dot(P.shipFwd));
  // skill 1 flies it straight, lower values wander like a child.
  const slop = (1 - skill) * 0.35 * aim.length();
  const right = aim.dot(P.shipRight) + (rng() - 0.5) * slop;
  const up = aim.dot(P.shipUp) + (rng() - 0.5) * slop;

  // A swings the nose to port, D to starboard, so a mark off the starboard
  // bow wants D. Getting this backwards flies her away from the dock.
  // Tighter when lining up a chunk than when merely heading for the dock: the
  // dock is a barn door and a chunk is not.
  const tol = mark === berth ? 0.05 : 0.02;
  // Lead with the turn she already has on, or a bang bang helm on a ship with
  // momentum simply oscillates across the mark and never settles on it.
  const lead = 0.22;
  const rightErr = right / ahead + U.vx * lead;
  const upErr = up / ahead - U.vy * lead;
  if (rightErr > tol) keys.d = true;
  else if (rightErr < -tol) keys.a = true;
  if (upErr > tol) keys.w = true;
  else if (upErr < -tol) keys.s = true;

  // The gun only when there is something to shoot. It breaks ore and wastes
  // it now, so a bot that held the trigger the whole way shot every chunk
  // to rubble before its own beam could cut it. The dice are still rolled
  // every frame, so a leg with no hostiles in it flies the same as it did.
  const wantsToFire = rng() < 0.4 + skill * 0.5;
  // And only with one more or less in front of her. With a wave merely
  // somewhere about, a bot stopped at a chunk kept shooting straight ahead,
  // broke the chunk it was cutting three slugs in, and with the hostiles
  // circling a stationary ship for ever it never mined a thing or moved on.
  let target = false;
  for (const f of E.foes) {
    const off = f.position.clone().sub(P.shipPos);
    const d = off.length();
    if (d < 220 && off.dot(P.shipFwd) > d * 0.9) { target = true; break; }
  }
  keys[' '] = wantsToFire && target;
}

function mulberry(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * Fly one leg.
 *
 * `onFrame` is called after every simulated frame with the live leg, and
 * returning true stops flying there. With `keepLeg` the leg is then left
 * standing rather than torn down, which is how the check imitates a tab
 * closing in mid air: the ore is in `S`, the leg is still live, and nothing
 * has had a chance to tidy up.
 *
 * @param {{seed:number, dtMode:string, runs:number, hullMax:number, hold:number,
 *          gunLevel:number, ore:number, fire:boolean, view:string,
 *          onFrame:function, keepLeg:boolean}} o
 */
export const SOLID = await import('../src/flight/solid.js');

/*
 * THE SCENE STANDS THE DOCK, and headless there is no scene. So it is stood
 * here, the way scene/station.js stands it: astern of her at cast off, and
 * facing her as she comes within sight of one. Not turned again behind her
 * back, which is a matter of where the camera is looking.
 */
let stood = '';
const _berth = new THREE.Vector3(), _out = new THREE.Vector3();
export function standNear(L, castOff) {
  if (!L) return;
  if (!castOff && L.nearGap > D.DOCK.approachDistance) { stood = ''; SOLID.noDock(); return; }
  if (!castOff && stood === L.near) return;
  stood = L.near;
  PL.berthOf(L.near, _berth);
  if (castOff) _out.copy(P.shipFwd).setY(0);
  else {
    _out.subVectors(P.shipPos, _berth).setY(0);
    if (_out.lengthSq() < 144) _out.copy(P.shipFwd).setY(0).negate();
  }
  if (_out.lengthSq() < 1e-4) _out.set(0, 0, 1);
  _out.normalize();
  SOLID.standDock(stood, _berth.addScaledVector(_out, -D.DOCK.holdOff), _out);
}

export function flyLeg(o) {
  const rng = mulberry(o.seed);
  const realRandom = Math.random;
  Math.random = rng;

  /*
   * HANDS OFF THE CONTROLS.
   *
   * `bot` leaves whatever it was last holding pressed, and a leg flown without
   * it inherited that rudder. A trial that asked for a straight run down the
   * line got the tail end of the previous leg's turn instead, flew in a circle
   * and never arrived, and the only clue was a leg that timed out for no
   * visible reason.
   */
  for (const k of Object.keys(I.keys)) I.keys[k] = false;

  resetState();
  S.mode = 'flight';
  S.view = o.view || 'cockpit';
  S.hullMax = o.hullMax || D.START.hullMax;
  S.hull = S.hullMax;
  S.hold = o.hold || 24;
  S.gunLevel = o.gunLevel || 1;
  S.runs = o.runs || 0;
  for (const k of D.ORE_KEYS) S.ore[k] = o.ore || 0;
  if (o.goods) for (const k of Object.keys(o.goods)) S.goods[k] = o.goods[k];
  // Moored at `at`, bound for `to`. With `to` null she is out for a look round.
  S.at = o.at || D.START.at;
  // Which trip this is, which decides what there is to meet on it.
  S.stats.legsFlown = o.trip || 0;
  const to = o.to === undefined ? (o.mission ? o.mission.station : 'Vaneport') : o.to;
  S.missions = o.missions || (o.mission ? [o.mission] : to ? [{ good: 'valve', qty: 1, station: to, pay: 50 }] : []);
  S.course = to;

  // You can only lose the contract crate if you cast off carrying it. Without
  // this the empty hold scenarios reported every leg as a lost crate, which
  // read as a grabber tearing off cargo that was never aboard.
  const sailedWithMission = !!(S.missions[0] && S.goods[S.missions[0].good] >= S.missions[0].qty);

  U.resetFlight();
  startLeg();
  watchLeg();
  ended = null;
  standNear(currentLeg(), true);

  let t = 0, frames = 0, stopped = false;
  const trace = { bossOn: -1, bossReady: -1, bossGone: -1, litFrames: 0, rockFrames: 0 };

  // Given up on by the CLOCK, not by counting frames, or a leg flown at the
  // fast frame rate would be cut off long before a slow one.
  const giveUpAt = o.giveUpAt || BOT_CALLS_TOW;
  while (ended === null && t < giveUpAt) {
    let dt;
    if (o.dtMode === 'slow') dt = 0.05;
    else if (o.dtMode === 'fast') dt = 1 / 120;
    else dt = 0.008 + rng() * 0.042;
    t += dt; frames++;

    // The mid flight bench eating everything the moment it is mined, which is
    // the exact case that made the crate steal dangerous.
    if (o.drainOre) for (const k of D.ORE_KEYS) S.ore[k] = 0;
    if (o.fire !== false) bot(rng, o.skill === undefined ? 1 : o.skill);
    else { I.keys[' '] = false; I.keys.arrowup = true; }   // still flies, holds fire

    const L = currentLeg();
    if (L && L.boss && trace.bossOn < 0) trace.bossOn = L.t;
    if (L && L.boss && L.bossReady && trace.bossReady < 0) trace.bossReady = L.t;

    standNear(L);
    U.stepFlight(dt, t);

    for (const r of E.rocks) { trace.rockFrames++; if (r.userData.danger) trace.litFrames++; }

    const L2 = currentLeg();
    if (trace.bossOn >= 0 && trace.bossGone < 0 && (!L2 || !L2.boss)) trace.bossGone = L2 ? L2.t : t;

    if (o.onFrame && L2 && o.onFrame(L2) === true) { stopped = true; break; }
  }

  const missionShort = sailedWithMission && S.goods[S.missions[0].good] < S.missions[0].qty;
  // Left standing on purpose when the caller asked to stop mid air.
  // Nothing in the game ends a trip that goes nowhere. The pilot does, with a
  // tow, so that is what a bot that has run out of patience calls for.
  const gaveUp = ended === null && !stopped;
  if (gaveUp && o.tow !== false) U.callTow();
  const res = (stopped && o.keepLeg) ? null : endLeg(!!ended);
  Math.random = realRandom;
  return {
    crashed: !!ended, stopped, frames, secs: t, trace,
    /** true if the harness gave up on a leg the game never ended */
    capped: gaveUp,
    kids: world.children.length, res, missionShort
  };
}

const BUS = { on, emit };
export { reset, world, E, D, S, U, BUS };
export * as YARD from '../src/scene/yard.js';
export const L = await import('../src/flight/leg.js');
export function setEnd(fn) { U.setLegEndHandler(fn); }
export const KEYS = I.keys;

/** A finger on the glass, the way the browser would say it. `on` is what it came down on. */
export function touch(type, x = 0, y = 0, on = null) {
  const e = { pointerType: 'touch', pointerId: 7, clientX: x, clientY: y, buttons: 0, target: { closest: () => on } };
  for (const f of listeners[type] || []) f(e);
}
export const HANDS = I;

/**
 * Persistence and the economy, for `check.mjs`.
 *
 * In the `sim` bundle SAVE resolves to the stub and every call is a no-op,
 * which is what the soaks want. In the `check` bundle it is the real module,
 * sharing this exact `S`, which is what makes a save test worth running.
 */
/** The ship's real pose, so a diagnostic reads the SAME instance the sim
 *  drives. Importing pose.js separately gets a second copy whose ship never
 *  moves, which quietly invalidates every measurement taken from it. */
export const POSE = P;
/** What there is to meet on the way, and how it is drawn. */
export const SIGHT = await import('../src/flight/sights.js');
export const LOOKS = await import('../src/scene/sights.js');
/** Where the stations are, and the scene's zero, from the same instance. */
export const PLACE = PL;
export const CHART = await import('../src/ui/chart.js');
/** The compass and altimeter figures, from the same instance the sim drives. */
export const NAVMOD = await import('../src/flight/nav.js');
/** What the marker, the plate and the flat HUD say about the way there. */
export const GUIDE = await import('../src/flight/guide.js');
/** What is said about the winds, drifter country and the deep. */
export const AIRMOD = await import('../src/flight/air.js');

/** The drifters' wings, to be flown by themselves. */
export const WING = await import('../src/flight/wing.js');

export const SAVE = await import('../src/save.js');
export const ECON = await import('../src/economy.js');
/** The workshop's rows as plain data, from the same economy and the same `S`. */
export const WORK = await import('../src/workshop-rows.js');
export { resetState };
