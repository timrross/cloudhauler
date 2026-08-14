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

I.initInput();

/* ---- counters ---- */
export const M = {};
function bump(k, n) { M[k] = (M[k] || 0) + (n === undefined ? 1 : n); }
function reset() { for (const k of Object.keys(M)) delete M[k]; }

const EV = ['grabber:latch', 'grabber:steal', 'grabber:shakeoff', 'foe:spawn', 'foe:die',
  'foe:escape', 'rock:crash', 'rock:near', 'ship:damage', 'ship:system', 'wave:start',
  'wave:clear', 'hold:full', 'foe:hit', 'ship:abort'];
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
U.setLegEndHandler(crashed => { ended = crashed; });

/* ---- a bot that plays roughly like a child: chase the nearest thing, hold fire ---- */
function bot(rng, skill) {
  let best = null, bd = 1e9;
  for (const f of E.foes) {
    if (f.userData.fleeing) continue;
    const d = -f.position.z; if (d > 0 && d < bd) { bd = d; best = f; }
  }
  if (!best) for (const r of E.rocks) {
    const d = -r.position.z; if (d > 0 && d < bd) { bd = d; best = r; }
  }
  const keys = I.keys;
  keys.a = keys.d = keys.arrowup = keys.arrowdown = false;

  // Full ahead for the whole leg. W and S are the throttle now, and the run in
  // is measured in distance, so a bot that never opens the throttle simply
  // hovers until the frame cap and reports a leg that never happened.
  keys.w = true;
  keys.s = false;

  // skill 1 tracks perfectly, lower values wander and hesitate like a child.
  const slop = (1 - skill) * 9;
  if (best && rng() < 0.35 + skill * 0.65) {
    const tx = best.position.x + (rng() - 0.5) * slop;
    const ty = best.position.y + (rng() - 0.5) * slop;
    if (tx - U.px > 0.6) keys.d = true;
    else if (tx - U.px < -0.6) keys.a = true;
    if (ty - U.py > 0.4) keys.arrowup = true;
    else if (ty - U.py < -0.4) keys.arrowdown = true;
  }
  keys[' '] = rng() < 0.4 + skill * 0.5;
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
export function flyLeg(o) {
  const rng = mulberry(o.seed);
  const realRandom = Math.random;
  Math.random = rng;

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
  S.mission = o.mission || { good: 'valve', qty: 1, station: 'Vaneport', pay: 50 };

  // You can only lose the contract crate if you cast off carrying it. Without
  // this the empty hold scenarios reported every leg as a lost crate, which
  // read as a grabber tearing off cargo that was never aboard.
  const sailedWithMission = !!(S.mission && S.goods[S.mission.good] >= S.mission.qty);

  U.resetFlight();
  startLeg();
  ended = null;

  let t = 0, frames = 0, stopped = false;
  const trace = { bossOn: -1, bossReady: -1, bossGone: -1, litFrames: 0, rockFrames: 0 };

  while (ended === null && frames < 20000) {
    let dt;
    if (o.dtMode === 'slow') dt = 0.05;
    else if (o.dtMode === 'fast') dt = 1 / 120;
    else dt = 0.008 + rng() * 0.042;
    t += dt; frames++;

    // The mid flight bench eating everything the moment it is mined, which is
    // the exact case that made the crate steal dangerous.
    if (o.drainOre) for (const k of D.ORE_KEYS) S.ore[k] = 0;
    if (o.fire !== false) bot(rng, o.skill === undefined ? 1 : o.skill);
    else { I.keys[' '] = false; I.keys.w = true; }   // still flies, just holds fire

    const L = currentLeg();
    if (L && L.boss && trace.bossOn < 0) trace.bossOn = L.t;
    if (L && L.boss && L.bossReady && trace.bossReady < 0) trace.bossReady = L.t;

    U.stepFlight(dt, t);

    for (const r of E.rocks) { trace.rockFrames++; if (r.userData.danger) trace.litFrames++; }

    const L2 = currentLeg();
    if (trace.bossOn >= 0 && trace.bossGone < 0 && (!L2 || !L2.boss)) trace.bossGone = L2 ? L2.t : t;

    if (o.onFrame && L2 && o.onFrame(L2) === true) { stopped = true; break; }
  }

  const missionShort = sailedWithMission && S.goods[S.mission.good] < S.mission.qty;
  // Left standing on purpose when the caller asked to stop mid air.
  const res = (stopped && o.keepLeg) ? null : endLeg(!!ended);
  Math.random = realRandom;
  return {
    crashed: !!ended, stopped, frames, secs: t, trace,
    kids: world.children.length, res, missionShort
  };
}

const BUS = { on, emit };
export { reset, world, E, D, S, U, BUS };
export const L = await import('../src/flight/leg.js');
export function setEnd(fn) { U.setLegEndHandler(fn); }
export const KEYS = I.keys;

/**
 * Persistence and the economy, for `check.mjs`.
 *
 * In the `sim` bundle SAVE resolves to the stub and every call is a no-op,
 * which is what the soaks want. In the `check` bundle it is the real module,
 * sharing this exact `S`, which is what makes a save test worth running.
 */
export const SAVE = await import('../src/save.js');
export const ECON = await import('../src/economy.js');
export { resetState };
