/**
 * Contracts, crafting, the spot market and upgrades.
 *
 * All the rules of money live here. Callers ask a question, then perform an
 * action, and re-render. Nothing outside this file mutates the economy parts
 * of `S`.
 *
 * There is no DOM in this module and there never should be. The deck drives it
 * from `ui/dock.js`, and the workshop panel drives the same rules mid flight
 * from `ui/workshop.js`. Both go through the same guards, so a rule can never
 * be true in one place and false in the other.
 *
 * Every action re-checks its own preconditions, including the game mode, rather
 * than trusting a disabled button or a caller. A stale button, a double click,
 * a held key and a call from the wrong screen all land on the same
 * `return false`.
 *
 * On dirty numbers: reads inside this module are coerced, but `S` is read raw
 * by the HUD, the deck and the flight simulation, so masking is not enough.
 * `sanitiseState()` heals `S` in place and is called on boot and on every deck
 * render, which is every point at which a bad value could have arrived.
 *
 * Events emitted, for audio and effects:
 *
 *   ui:craft      { id, name, where }        where: 'deck' | 'flight'
 *   ui:sell       { id, name, price }        spare crate sold at the buoy
 *   ui:job        { job }                    contract accepted
 *   ui:jobreturn  { job }                    contract handed back
 *   ui:buy        { what, cost }             upgrade bought
 *   ship:heal     { amount }                 full refit on the deck
 *   ship:patch    { amount, hull, hullMax, ore, cost, left }
 *                                            ore beaten into the hull mid flight
 *   dock:star     { station, stars }         a dock knows her better than it did
 *   ui:deny       { action, reason, id, ore, need }
 *                                            an action was refused. `action` is
 *                                            craft | sell | take | return | buy |
 *                                            patch. `reason` is ore | scrip |
 *                                            full | busy | crated | spent |
 *                                            recipe | mode | none. The UI picks
 *                                            the words.
 */

import {
  RECIPES, GOOD_NAME, GOOD_KEYS, STATIONS, PLACES, JOBS, SPOT, STARS, TRIP, UPGRADES, GUN,
  BEAM, ORE_KEYS, START, FLIGHT_WORK
} from './data.js';
import { S, owedOf, leadMission } from './state.js';
import { secondsBetween, wantedAt, countryBetween } from './flight/places.js';
import { emit } from './bus.js';
import { saveGame } from './save.js';

/* ============================================================
   GUARDS

   Nothing here trusts `S` to hold clean integers. A save blob, a half applied
   upgrade or a future feature could all put a float or an undefined in there,
   and a single NaN in the hold would poison every number downstream and never
   wash out.
   ============================================================ */

/** @param {*} v @param {number} d @returns {number} a finite non negative integer */
function safeInt(v, d) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!Number.isFinite(n)) return d;
  return Math.max(0, Math.floor(n));
}

/** @param {string} k @returns {number} ore held, never NaN or negative */
function oreHeld(k) {
  return safeInt(S.ore[k], 0);
}

/** @param {string} id @returns {number} crates held, never NaN or negative */
function goodsHeld(id) {
  return safeInt(S.goods[id], 0);
}

/**
 * Heal `S` in place.
 *
 * Coercing on read only masks a bad value from this module. `state.js`,
 * `ui/hud.js` and `flight/update.js` all read `S.ore` raw, so a ferrite of -50
 * would leave `holdFree()` reporting 69 slots on a 24 slot hold. This writes
 * the clean value back, so there is one truth.
 */
export function sanitiseState() {
  S.scrip = safeInt(S.scrip, 0);

  // Ceilings, not just floors.
  //
  // A ship can only ever be fitted up to what engineering sells, so anything
  // above that came from somewhere it should not have: a logbook written
  // before the hull was rescaled to plates, a poke at the console, a hand
  // edited blob. Left alone it is a ship with a hull three times the maximum
  // and an ENGINEERING deck that says there is nothing left to buy, which
  // reads as a broken game rather than a generous one.
  S.hullMax = Math.min(UPGRADES.plate.maxHullMax,
    Math.max(1, safeInt(S.hullMax, START.hullMax)));
  S.hull = Math.min(S.hullMax, safeInt(S.hull, S.hullMax));
  S.hold = Math.min(UPGRADES.hold.max, Math.max(1, safeInt(S.hold, START.hold)));
  S.gunLevel = Math.min(GUN.maxLevel, Math.max(1, safeInt(S.gunLevel, START.gunLevel)));
  S.beamLevel = Math.min(BEAM.maxLevel, Math.max(1, safeInt(S.beamLevel, START.beamLevel)));

  for (let i = 0; i < ORE_KEYS.length; i++) S.ore[ORE_KEYS[i]] = oreHeld(ORE_KEYS[i]);
  for (let i = 0; i < GOOD_KEYS.length; i++) S.goods[GOOD_KEYS[i]] = goodsHeld(GOOD_KEYS[i]);

  // `save.js` will accept a fractional qty, and a fractional qty makes a
  // half sellable crate that the deck offers and then refuses.
  for (let i = 0; i < S.missions.length; i++) S.missions[i].qty = cleanQty(S.missions[i].qty);
  if (Array.isArray(S.jobs)) {
    for (let i = 0; i < S.jobs.length; i++) if (S.jobs[i]) S.jobs[i].qty = cleanQty(S.jobs[i].qty);
  }
}

/** @param {*} q @returns {number} */
function cleanQty(q) {
  return Math.min(JOBS.qtyMax, Math.max(JOBS.qtyMin, safeInt(q, JOBS.qtyMin)));
}

/** @param {string} id @returns {{id:string,name:string,cost:Object,basePay:number}|null} */
export function recipeById(id) {
  for (let i = 0; i < RECIPES.length; i++) if (RECIPES[i].id === id) return RECIPES[i];
  return null;
}

/** Monotonic seconds. Not `Date.now`, so a clock change cannot stick a cooldown. */
function now() {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}

/**
 * Refuse anything the player cannot legally be doing from where they are
 * standing. The workshop in the air and the deck are different screens, and a
 * free hull patch on the deck would undercut the refit entirely.
 * @param {'dock'|'flight'} mode
 * @param {string} action
 * @returns {boolean} true when the action may proceed
 */
function modeIs(mode, action) {
  if (S.mode === mode) return true;
  emit('ui:deny', { action, reason: 'mode' });
  return false;
}

/* ============================================================
   DOCKS THAT KNOW HER
   ============================================================ */

/** How many stars a dock has given her, 0 to 3. @param {string} name @returns {number} */
export function starsAt(name) {
  const done = safeInt(S.deliveries[name], 0);
  let n = 0;
  while (n < STARS.at.length && done >= STARS.at[n]) n++;
  return n;
}

/** Contracts still to sign for there before the next star, or 0 when it has given them all. */
export function toNextStar(name) {
  const n = starsAt(name);
  return n < STARS.at.length ? STARS.at[n] - safeInt(S.deliveries[name], 0) : 0;
}

/** What a dock pays against its usual price, for knowing her. @returns {number} 1 or a little over */
export function starRate(name) {
  return 1 + starsAt(name) * STARS.pays;
}

/** One more contract signed for at a dock. @param {string} name */
export function countDelivery(name) {
  const had = starsAt(name);
  S.deliveries[name] = safeInt(S.deliveries[name], 0) + 1;
  if (starsAt(name) > had) emit('dock:star', { station: name, stars: starsAt(name) });
}

/* ============================================================
   THE JOB BOARD
   ============================================================ */

/**
 * Roll a fresh board of contracts.
 *
 * The first two slots are dealt without replacement so the board is never three
 * rolls of the same crate, which reads badly and can leave a hold of the wrong
 * ore with nothing to do. The rest are free, so the board still varies from one
 * delivery to the next.
 */
export function rollJobs() {
  S.jobs = [];
  // Nobody hires a ship to carry a crate to the dock it is already at.
  const bound = STATIONS.filter(n => n !== S.at);
  const spare = bound.slice();
  const pool = RECIPES.slice();
  const easy = S.runs < JOBS.easyUntil;
  if (easy) spare.sort((a, b) => secondsBetween(S.at, a) - secondsBetween(S.at, b));
  for (let i = 0; i < JOBS.count; i++) {
    // A different dock each time, so the board is a choice of where to go.
    const station = spare.splice(easy && !i ? 0 : (Math.random() * spare.length) | 0, 1)[0] || bound[0];
    // And a dock mostly sends out for what it is short of.
    const from = i < 2 ? pool : RECIPES;
    const r = easy && !i ? easiestHere() : pickFor(from, PLACES[station].pays);
    if (i < 2) pool.splice(pool.indexOf(r), 1);
    const qty = easy ? JOBS.qtyMin : JOBS.qtyMin + ((Math.random() * (JOBS.qtyMax - JOBS.qtyMin + 1)) | 0);
    S.jobs.push({ good: r.id, qty, station, pay: jobPay(r, qty, station) });
  }
}

/** The crate that is quickest to find the ore for round the dock she is at. */
function easiestHere() {
  const ore = PLACES[S.at].ore;
  const toil = r => Object.keys(r.cost).reduce((n, k) => n + r.cost[k] / ore[ORE_KEYS.indexOf(k)], 0);
  return RECIPES.reduce((a, b) => (toil(b) < toil(a) ? b : a));
}

/** One recipe, likelier the better a dock pays for it. */
function pickFor(recipes, pays) {
  let all = 0;
  for (const r of recipes) all += pays[r.id];
  let left = Math.random() * all;
  for (const r of recipes) if ((left -= pays[r.id]) < 0) return r;
  return recipes[recipes.length - 1];
}

/** What a contract from here is worth. See JOBS. */
function jobPay(recipe, qty, station) {
  return Math.round((recipe.basePay * qty * JOBS.crateShare
    + secondsBetween(S.at, station) * JOBS.perSecond
    + (countryBetween(S.at, station) ? JOBS.risk : 0)
    + Math.random() * JOBS.payJitter) * starRate(station));
}

/**
 * The quickest way round a few docks, by trying every order. She holds three
 * contracts, so with a course and one more to look at that is five at the most.
 * @param {string[]} stops each one once
 * @param {function(string):number} [first] seconds from her to a dock, left out when moored
 * @returns {{order:string[], seconds:number}}
 */
export function bestRound(stops, first = n => secondsBetween(S.at, n)) {
  let best = { order: [], seconds: stops.length ? Infinity : 0 };
  const go = (order, left, seconds) => {
    if (seconds >= best.seconds) return;
    if (!left.length) { best = { order, seconds }; return; }
    const from = order[order.length - 1];
    for (const n of left) go([...order, n], left.filter(o => o !== n), seconds + (from ? secondsBetween(from, n) : first(n)));
  };
  go([], stops, 0);
  return best;
}

/** Everywhere she already means to go, each once: her contracts, and her course. @returns {string[]} */
export function plannedStops() {
  const out = [];
  for (const n of [...S.missions.map(m => m.station), S.course]) if (n && n !== S.at && out.indexOf(n) < 0) out.push(n);
  return out;
}

/**
 * How a job for a dock fits the trip she is already planning, from where she is
 * moored.
 * @param {string} station
 * @returns {{kind:'same'|'before'|'after', by:string, extra:number}|null} `by` is
 *   the dock it is on the way to, or just past, and `extra` the seconds it adds.
 *   Null when it does not fit, or there is no trip yet for it to fit.
 */
export function jobFit(station) {
  const stops = plannedStops();
  if (!stops.length) return null;
  if (stops.indexOf(station) >= 0) return { kind: 'same', by: station, extra: 0 };
  const round = bestRound([...stops, station]);
  const extra = round.seconds - bestRound(stops).seconds;
  if (extra > secondsBetween(S.at, station) * TRIP.fits) return null;
  const i = round.order.indexOf(station), next = round.order[i + 1];
  return next ? { kind: 'before', by: next, extra } : { kind: 'after', by: round.order[i - 1], extra };
}

/**
 * Steer for the first stop on the quickest way round everywhere she means to go.
 *
 * It used to stay on whatever she had picked first, so a job sold to her as on
 * the way was flown straight past with its crates aboard. The deck says where
 * she is steered and where after that, and the chart will take her anywhere else.
 */
function steerForNext() {
  const next = bestRound(plannedStops()).order[0] || null;
  if (next === S.course) return;
  S.course = next;
  S.byWind = false;
  emit('course:set', { station: next, flying: false });
}

/** Where she goes after the dock she is steered for, if there is anywhere. @returns {string} */
export function stopAfter() {
  if (!S.course) return '';
  return bestRound(plannedStops().filter(n => n !== S.course), n => secondsBetween(S.course, n)).order[0] || '';
}

/**
 * Accept a contract off the board.
 * @param {number} i index into S.jobs
 * @returns {boolean} did it take
 */
export function takeJob(i) {
  if (!modeIs('dock', 'take')) return false;
  const job = S.jobs[i];
  // Re-read the board rather than trusting the caller's index. A save that was
  // filtered on load, or a button rendered before a delivery rerolled the
  // board, both land here harmlessly.
  if (!job) { emit('ui:deny', { action: 'take', reason: 'none' }); return false; }
  if (S.missions.length >= JOBS.carry) { emit('ui:deny', { action: 'take', reason: 'busy' }); return false; }

  // Off the board and into her book.
  S.jobs.splice(i, 1);
  const taken = { good: job.good, qty: cleanQty(job.qty), station: job.station, pay: job.pay };
  S.missions.push(taken);
  steerForNext();
  emit('ui:job', { job: taken });
  saveGame();
  return true;
}

/**
 * Hand a contract back. It goes back on the board it came from if she is still
 * looking at one, so changing her mind costs nothing and wins nothing.
 * @param {number} [i] which of S.missions
 * @returns {boolean}
 */
export function returnJob(i = 0) {
  if (!modeIs('dock', 'return')) return false;
  const job = S.missions[i];
  if (!job) { emit('ui:deny', { action: 'return', reason: 'none' }); return false; }

  S.missions.splice(i, 1);
  if (job.station !== S.at && S.jobs.length < JOBS.count) S.jobs.push(job);
  if (S.course === job.station && !S.missions.some(m => m.station === job.station)) {
    S.course = null;
    steerForNext();
    if (!S.course) emit('course:set', { station: null, flying: false });
  }
  emit('ui:jobreturn', { job });
  saveGame();
  return true;
}

/**
 * How many more of a crate her contracts want between them.
 * @param {string} [good] left out, the crate the one she is working on wants
 * @returns {number}
 */
export function missionShortfall(good) {
  if (!good) { const m = leadMission(); if (!m) return 0; good = m.good; }
  return Math.max(0, owedOf(good) - goodsHeld(good));
}

/* ============================================================
   CRAFTING

   Crafting turns ore into crates. Ore is what `S.hold` limits, crates are not,
   so every craft also frees hold space. That is the whole reason the workshop
   is worth opening mid flight.
   ============================================================ */

/**
 * Is every ore this recipe asks for one the ship actually mines. A recipe that
 * fails this can never be built, and the workshop says so in plain words rather
 * than showing a dead button.
 * @param {{cost:Record<string,number>}} recipe
 * @returns {boolean}
 */
function recipeKnown(recipe) {
  if (!recipe || !recipe.cost) return false;
  for (const k in recipe.cost) if (ORE_KEYS.indexOf(k) < 0) return false;
  return true;
}

/**
 * Can this recipe be built from the ore in the hold right now.
 * @param {{cost:Record<string,number>}} recipe
 * @returns {boolean}
 */
export function canCraft(recipe) {
  if (!recipeKnown(recipe)) return false;
  for (const k in recipe.cost) {
    if (oreHeld(k) < recipe.cost[k]) return false;
  }
  return true;
}

/**
 * What the hold is short of for this recipe, so the workshop can say
 * "need 2 more ferrite" instead of just greying a button out.
 *
 * An ore the ship does not mine is reported too, with `known` false, because a
 * silent disabled button with no explanation is worse than an odd sentence.
 * @param {{cost:Record<string,number>}} recipe
 * @returns {Array<{ore:string, need:number, known:boolean}>} empty when buildable
 */
export function missingFor(recipe) {
  const out = [];
  if (!recipe || !recipe.cost) return out;
  for (const k in recipe.cost) {
    if (ORE_KEYS.indexOf(k) < 0) { out.push({ ore: k, need: recipe.cost[k], known: false }); continue; }
    const short = recipe.cost[k] - oreHeld(k);
    if (short > 0) out.push({ ore: k, need: short, known: true });
  }
  return out;
}

/**
 * Spend the ore and bank the crate. Assumes `canCraft` already passed.
 * @param {{id:string, cost:Record<string,number>}} recipe
 */
function consume(recipe) {
  for (const k in recipe.cost) {
    if (ORE_KEYS.indexOf(k) < 0) continue;
    S.ore[k] = Math.max(0, oreHeld(k) - recipe.cost[k]);
  }
  S.goods[recipe.id] = goodsHeld(recipe.id) + 1;
}

/**
 * Build the deny payload for a recipe that will not craft, so the UI can name
 * the ore rather than shrug.
 * @param {Object|null} rec @param {string|null} id
 */
function craftDeny(rec, id) {
  if (!rec) return { action: 'craft', id, reason: 'none' };
  if (!recipeKnown(rec)) return { action: 'craft', id, reason: 'recipe' };
  const short = missingFor(rec)[0];
  return { action: 'craft', id, reason: 'ore', ore: short ? short.ore : null, need: short ? short.need : 0 };
}

/**
 * Craft one unit, on the deck.
 * @param {string} id recipe id
 * @returns {boolean} did it craft
 */
export function craft(id) {
  if (!modeIs('dock', 'craft')) return false;
  const r = recipeById(id);
  if (!r || !canCraft(r)) { emit('ui:deny', craftDeny(r, id)); return false; }
  consume(r);
  emit('ui:craft', { id, name: GOOD_NAME[id], where: 'deck' });
  saveGame();
  return true;
}

/* ---------- mid flight, from the workshop panel ---------- */

/** Cooldown gates, in the same monotonic seconds as `now()`. */
let craftReadyAt = 0;
let denyReadyAt = 0;
let patchReadyAt = 0;
/** Patch kits used on this leg, and crates sold on this dock visit. */
let patchesUsed = 0;
let cratesSold = 0;

/**
 * Clear everything that is scoped to one trip out and back: the crafting and
 * patching cooldowns, the patch kits, and the buoy's appetite for crates.
 * Called on cast off, which is the moment a dock visit ends and a leg begins.
 */
export function resetFlightWork() {
  craftReadyAt = 0;
  denyReadyAt = 0;
  patchReadyAt = 0;
  patchesUsed = 0;
  cratesSold = 0;
}

/** Emit a refusal at most once per toast, so a held key does not chatter. */
function denyOnce(payload) {
  const t = now();
  if (t < denyReadyAt) return;
  denyReadyAt = t + FLIGHT_WORK.denyCooldown;
  emit('ui:deny', payload);
}

/**
 * Ore her contracts are still owed, by ore key. Empty once every crate they
 * ask for is aboard.
 * @returns {Record<string,number>}
 */
export function contractNeeds() {
  const need = {};
  for (let i = 0; i < RECIPES.length; i++) {
    const owed = missionShortfall(RECIPES[i].id);
    if (owed <= 0) continue;
    for (const k in RECIPES[i].cost) need[k] = (need[k] || 0) + RECIPES[i].cost[k] * owed;
  }
  return need;
}

/**
 * Craft one unit of a chosen recipe, mid flight.
 *
 * THE PILOT CHOOSES. There used to be no menu out here: one action key built
 * whatever this module picked, and to stop that one key quietly spending the
 * ore a contract was waiting on, the picker refused to build anything but the
 * contract's crate while the contract was short. That protected the leg and
 * took the decision away from the child flying it, who could see a hold full
 * of ferrite and a bench that would not touch it and had no way to find out
 * why. The workshop panel shows every recipe with what it costs and what she
 * is carrying, so the choice is theirs now, and the protection has become a
 * warning line instead of a locked door: see `workshopRows` in
 * `workshop-rows.js`.
 *
 * @param {string} id recipe id
 * @returns {boolean} did it craft
 */
export function craftNow(id) {
  if (S.mode !== 'flight') { denyOnce({ action: 'craft', reason: 'mode' }); return false; }

  const t = now();
  // A held key is not a mistake worth shouting about, so the cooldown refuses
  // silently rather than firing a deny every frame.
  if (t < craftReadyAt) return false;

  const rec = id ? recipeById(id) : null;

  if (!rec || !canCraft(rec)) {
    craftReadyAt = t + FLIGHT_WORK.craftCooldown;
    // About the recipe that was ASKED for. With a row for each one, telling
    // the pilot what the contract is short of when they pressed something
    // else answers a question nobody put.
    denyOnce(craftDeny(rec, id || null));
    return false;
  }

  craftReadyAt = t + FLIGHT_WORK.craftCooldown;
  consume(rec);
  emit('ui:craft', { id: rec.id, name: GOOD_NAME[rec.id], where: 'flight' });
  // Banked immediately, so closing the tab mid leg does not lose the crate.
  saveGame();
  return true;
}

/* ============================================================
   MAINTENANCE

   The hull is patched mid flight with ore, not scrip, because ore is the one
   number the flight HUD already shows. See FLIGHT_WORK.patch in data.js for
   why the rate and the plate count are what they are: patching has to stay
   dearer per point of hull than the refit on the deck, or nobody ever buys
   the refit again.
   ============================================================ */

/**
 * What one patch costs and gives, and how many plates are left this leg.
 * @returns {{ore:string, amount:number, hull:number, left:number}}
 */
export function repairCost() {
  const p = FLIGHT_WORK.patch;
  return { ore: p.ore, amount: p.cost, hull: p.hull, left: patchKitsLeft() };
}

/**
 * Patch kits still in the locker this leg.
 *
 * A bare number, where `repairCost` builds an object, because the workshop
 * asks this every frame to find out whether anything has changed and a frame
 * loop is no place to be making garbage.
 * @returns {number}
 */
export function patchKitsLeft() {
  return Math.max(0, FLIGHT_WORK.patch.perLeg - patchesUsed);
}

/**
 * Is a patch legal right now. The cooldown is not part of it, so a lit row
 * does not blink off and on between presses.
 * @returns {boolean}
 */
export function canRepairNow() {
  const p = FLIGHT_WORK.patch;
  if (S.mode !== 'flight') return false;
  if (patchesUsed >= p.perLeg) return false;
  if (!(S.hull < S.hullMax)) return false;
  return oreHeld(p.ore) >= p.cost;
}

/**
 * Beat some ore into the hull, mid flight.
 * @returns {boolean} did it patch
 */
export function repairNow() {
  const p = FLIGHT_WORK.patch;
  if (S.mode !== 'flight') { denyOnce({ action: 'patch', reason: 'mode' }); return false; }

  const t = now();
  if (t < patchReadyAt) return false;

  let reason = null;
  if (patchesUsed >= p.perLeg) reason = 'spent';
  else if (!(S.hull < S.hullMax)) reason = 'full';
  else if (oreHeld(p.ore) < p.cost) reason = 'ore';

  if (reason) {
    patchReadyAt = t + p.cooldown;
    denyOnce({ action: 'patch', reason, ore: p.ore, need: Math.max(0, p.cost - oreHeld(p.ore)) });
    return false;
  }

  patchReadyAt = t + p.cooldown;
  patchesUsed++;
  S.ore[p.ore] = Math.max(0, oreHeld(p.ore) - p.cost);

  const before = S.hull;
  S.hull = Math.min(S.hullMax, Math.round(S.hull + p.hull));
  emit('ship:patch', {
    amount: S.hull - before, hull: S.hull, hullMax: S.hullMax,
    ore: p.ore, cost: p.cost, left: patchKitsLeft()
  });
  saveGame();
  return true;
}

/* ============================================================
   THE SPOT MARKET

   Contracts only ever buy one to three crates. Without somewhere to put the
   rest a bigger hold would earn nothing, so spare crates go over the side at
   the buoy. The price falls with every crate sold in a visit, see SPOT in
   data.js, which is what stops a good pilot buying the whole ship in two legs.
   ============================================================ */

/**
 * What the next spare crate of this good will fetch, right now.
 *
 * The price depends on how many have already gone over the side this visit, so
 * it drops as the player sells and the button they are looking at tells them
 * the truth.
 * @param {string} id recipe id
 * @returns {number} scrip
 */
export function sellPrice(id) {
  return priceAt(id, S.at, Math.pow(SPOT.decay, cratesSold));
}

/** @param {string} id @param {string} at @param {number} left the share of the price still left */
function priceAt(id, at, left) {
  const r = recipeById(id);
  if (!r) return 0;
  return Math.max(SPOT.floor, Math.round(r.basePay * SPOT.fraction * PLACES[at].pays[id] * starRate(at) * left));
}

/**
 * What one crate would fetch on a fresh visit, here or at any other dock.
 * @param {string} id recipe id
 * @param {string} [at] station
 * @returns {number} scrip
 */
export function sellPriceFresh(id, at = S.at) {
  return priceAt(id, at, 1);
}

/**
 * Somewhere that would give a good deal more for a crate than this dock does
 * now. Only a dock she has been to has a price, because that is how she would
 * know it. Of the others she has only heard what they are short of.
 * @param {string} id recipe id
 * @returns {{station:string, price:number}|null} price 0 for hearsay
 */
export function betterElsewhere(id) {
  const enough = sellPrice(id) * SPOT.tellAt;
  let best = null, heard = null, near = Infinity;
  for (const n of STATIONS) {
    if (n === S.at) continue;
    const price = sellPriceFresh(id, n);
    if (price < enough) continue;
    if (S.visited.indexOf(n) >= 0) {
      if (!best || price > best.price) best = { station: n, price };
    } else if (wantedAt(n).indexOf(id) >= 0 && secondsBetween(S.at, n) < near) {
      near = secondsBetween(S.at, n);
      heard = { station: n, price: 0 };
    }
  }
  return best || heard;
}

/** How many crates have gone over the side this visit. @returns {number} */
export function cratesSoldThisVisit() { return cratesSold; }

/**
 * How many of a good are actually spare.
 *
 * Whatever her contracts need is held back, so a child can never sell the
 * crate they are about to be paid for.
 * @param {string} id recipe id
 * @returns {number} whole crates
 */
export function sellableCount(id) {
  return Math.max(0, goodsHeld(id) - owedOf(id));
}

/**
 * Sell one spare crate.
 * @param {string} id recipe id
 * @returns {boolean} did it sell
 */
export function sellGood(id) {
  if (!modeIs('dock', 'sell')) return false;
  if (sellableCount(id) < 1) { emit('ui:deny', { action: 'sell', id, reason: 'none' }); return false; }

  const price = sellPrice(id);
  S.goods[id] = Math.max(0, goodsHeld(id) - 1);
  S.scrip = safeInt(S.scrip, 0) + price;
  cratesSold++;
  emit('ui:sell', { id, name: GOOD_NAME[id], price });
  saveGame();
  return true;
}

/* ============================================================
   ENGINEERING
   ============================================================ */

/**
 * Current price of an upgrade.
 * @param {'repair'|'hold'|'gun'|'plate'} what
 * @returns {number} Infinity for anything unknown, so it can never be bought
 */
export function upgradeCost(what) {
  if (what === 'repair') {
    return Math.max(UPGRADES.repair.minCost,
      Math.round((S.hullMax - S.hull) * UPGRADES.repair.perMissingHull));
  }
  const u = Object.prototype.hasOwnProperty.call(UPGRADES, what) ? UPGRADES[what] : null;
  return u && Number.isFinite(u.cost) ? u.cost : Infinity;
}

/**
 * Is an upgrade meaningful right now, ignoring whether it is affordable.
 *
 * Every rung has a ceiling. Without one there is no such thing as a finished
 * ship, and the deck can never tell a child they are done.
 * @param {'repair'|'hold'|'gun'|'plate'} what
 * @returns {boolean}
 */
export function upgradeUseful(what) {
  if (what === 'repair') return S.hull < S.hullMax;
  if (what === 'gun') return S.gunLevel < GUN.maxLevel;
  if (what === 'beam') return S.beamLevel < BEAM.maxLevel;
  if (what === 'hold') return S.hold < UPGRADES.hold.max;
  if (what === 'plate') return S.hullMax < UPGRADES.plate.maxHullMax;
  return false;
}

/**
 * Has the ship every permanent upgrade there is. Repairs do not count, they
 * are not progress.
 * @returns {boolean}
 */
export function fullyKitted() {
  return !upgradeUseful('hold') && !upgradeUseful('gun') && !upgradeUseful('beam')
    && !upgradeUseful('plate');
}

/**
 * Buy an upgrade.
 * @param {'repair'|'hold'|'gun'|'plate'} what
 * @returns {boolean} did it buy
 */
export function buy(what) {
  if (!modeIs('dock', 'buy')) return false;

  const cost = upgradeCost(what);
  if (!upgradeUseful(what)) { emit('ui:deny', { action: 'buy', id: what, reason: 'full' }); return false; }
  if (!Number.isFinite(cost) || S.scrip < cost) {
    emit('ui:deny', { action: 'buy', id: what, reason: 'scrip' });
    return false;
  }

  S.scrip = safeInt(S.scrip, 0) - cost;

  if (what === 'repair') {
    const healed = S.hullMax - S.hull;
    S.hull = S.hullMax;
    emit('ship:heal', { amount: healed });
  }
  if (what === 'hold') {
    S.hold = Math.min(UPGRADES.hold.max, S.hold + UPGRADES.hold.amount);
  }
  if (what === 'gun') {
    S.gunLevel = Math.min(GUN.maxLevel, S.gunLevel + 1);
  }
  if (what === 'beam') {
    S.beamLevel = Math.min(BEAM.maxLevel, S.beamLevel + 1);
  }
  if (what === 'plate') {
    const before = S.hullMax;
    S.hullMax = Math.min(UPGRADES.plate.maxHullMax, S.hullMax + UPGRADES.plate.amount);
    // Plating adds armour, it does not repair what is already dented, so the
    // hull rises by exactly the amount of new plate and never past the max.
    S.hull = Math.min(S.hullMax, S.hull + (S.hullMax - before));
  }

  emit('ui:buy', { what, cost });
  saveGame();
  return true;
}

/* ============================================================
   FOR THE FLIGHT SIMULATION

   `flight/update.js` owns the grabber. These two exist so it can decide what a
   grabber is allowed to take without knowing anything about contracts.
   ============================================================ */

/**
 * Crates of this good that a grabber must not take, because they are the
 * accepted contract.
 * @param {string} id recipe id
 * @returns {number}
 */
export function reservedCount(id) {
  return owedOf(id);
}

/**
 * The crate a grabber should take, or null when there is nothing it may have.
 *
 * Never the contract's crates. Crating in the air drains the hold to almost nothing,
 * so the pilot who works it hardest is exactly the pilot whose only stealable
 * cargo is crates, and losing the contract crate to a coin flip loses the leg
 * outright. Cheapest crate first, so a theft stings without gutting the run.
 * @returns {string|null} recipe id
 */
export function stealableGood() {
  let pick = null, worst = Infinity;
  for (let i = 0; i < GOOD_KEYS.length; i++) {
    const id = GOOD_KEYS[i];
    if (goodsHeld(id) - reservedCount(id) < 1) continue;
    const r = recipeById(id);
    const value = r ? r.basePay : 0;
    if (value < worst) { worst = value; pick = id; }
  }
  return pick;
}
