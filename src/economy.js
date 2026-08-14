/**
 * Contracts, crafting, the spot market and upgrades.
 *
 * All the rules of money live here. Callers ask a question, then perform an
 * action, and re-render. Nothing outside this file mutates the economy parts
 * of `S`.
 *
 * There is no DOM in this module and there never should be. The deck drives it
 * from `ui/dock.js`, and the cockpit's crafting and maintenance stations drive
 * the same rules mid flight from `scene/cockpit.js`. Both go through the same
 * guards, so a rule can never be true in one place and false in the other.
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
 *   ui:deny       { action, reason, id, ore, need }
 *                                            an action was refused. `action` is
 *                                            craft | sell | take | return | buy |
 *                                            patch. `reason` is ore | scrip |
 *                                            full | busy | crated | spent |
 *                                            recipe | mode | none. The UI picks
 *                                            the words.
 */

import {
  RECIPES, GOOD_NAME, GOOD_KEYS, STATIONS, JOBS, SPOT, UPGRADES, GUN,
  ORE_KEYS, START, FLIGHT_WORK
} from './data.js';
import { S, holdFree } from './state.js';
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

  for (let i = 0; i < ORE_KEYS.length; i++) S.ore[ORE_KEYS[i]] = oreHeld(ORE_KEYS[i]);
  for (let i = 0; i < GOOD_KEYS.length; i++) S.goods[GOOD_KEYS[i]] = goodsHeld(GOOD_KEYS[i]);

  // `save.js` will accept a fractional qty, and a fractional qty makes a
  // half sellable crate that the deck offers and then refuses.
  if (S.mission) S.mission.qty = cleanQty(S.mission.qty);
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

/** Total ore one unit of a recipe costs. @param {Object} rec @returns {number} */
function oreCost(rec) {
  let n = 0;
  for (const k in rec.cost) n += rec.cost[k];
  return n || 1;
}

/** Monotonic seconds. Not `Date.now`, so a clock change cannot stick a cooldown. */
function now() {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
}

/**
 * Refuse anything the player cannot legally be doing from where they are
 * standing. The cockpit stations and the deck are different screens, and a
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
  let pool = RECIPES.slice();
  for (let i = 0; i < JOBS.count; i++) {
    let r;
    if (i < 2 && pool.length) r = pool.splice((Math.random() * pool.length) | 0, 1)[0];
    else r = RECIPES[(Math.random() * RECIPES.length) | 0];
    const qty = JOBS.qtyMin + ((Math.random() * (JOBS.qtyMax - JOBS.qtyMin + 1)) | 0);
    S.jobs.push({
      good: r.id,
      qty,
      station: STATIONS[(Math.random() * STATIONS.length) | 0],
      pay: r.basePay * qty + ((Math.random() * JOBS.payJitter) | 0)
    });
  }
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
  if (S.mission) { emit('ui:deny', { action: 'take', reason: 'busy' }); return false; }

  // Copied, not referenced. The accepted contract must not be the same object
  // as the board row, or handing it back would hand back a shared mutable.
  S.mission = { good: job.good, qty: cleanQty(job.qty), station: job.station, pay: job.pay };
  emit('ui:job', { job: S.mission });
  saveGame();
  return true;
}

/**
 * Can the accepted contract be handed back.
 *
 * Only while nothing has been crated for it. Once there are crates in the hold
 * the pilot is committed, which is what stops handing a run back from being a
 * way to unlock the crates it reserved and sell them. Handing back is for
 * "I took the wrong run", and you know that before you build anything.
 * @returns {boolean}
 */
export function canReturnJob() {
  return !!S.mission && goodsHeld(S.mission.good) === 0;
}

/**
 * Hand the accepted contract back.
 *
 * The board is deliberately not rerolled, so this is never a way to fish for a
 * better job.
 * @returns {boolean}
 */
export function returnJob() {
  if (!modeIs('dock', 'return')) return false;
  if (!S.mission) { emit('ui:deny', { action: 'return', reason: 'none' }); return false; }
  if (!canReturnJob()) { emit('ui:deny', { action: 'return', reason: 'crated' }); return false; }

  const job = S.mission;
  S.mission = null;
  if (!S.jobs.length) rollJobs();
  emit('ui:jobreturn', { job });
  saveGame();
  return true;
}

/** The recipe the accepted contract is asking for. @returns {Object|null} */
export function missionRecipe() {
  return S.mission ? recipeById(S.mission.good) : null;
}

/** How many more of the contracted crate are still owed. @returns {number} */
export function missionShortfall() {
  if (!S.mission) return 0;
  return Math.max(0, cleanQty(S.mission.qty) - goodsHeld(S.mission.good));
}

/* ============================================================
   CRAFTING

   Crafting turns ore into crates. Ore is what `S.hold` limits, crates are not,
   so every craft also frees hold space. That is the whole reason the workbench
   is worth walking to mid flight.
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

/* ---------- mid flight, at the cockpit workbench ---------- */

/** Cooldown gates, in the same monotonic seconds as `now()`. */
let craftReadyAt = 0;
let denyReadyAt = 0;
let patchReadyAt = 0;
/** Patch plates used on this leg, and crates sold on this dock visit. */
let patchesUsed = 0;
let cratesSold = 0;

/**
 * Clear everything that is scoped to one trip out and back: the workbench and
 * maintenance cooldowns, the patch plates, and the buoy's appetite for crates.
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
 * Can this recipe be built at the workbench right now.
 *
 * Deliberately identical to the deck rule. The cooldown is not part of it, so
 * the station's lamp does not blink off and on between presses.
 * @param {string} id recipe id
 * @returns {boolean}
 */
export function canCraftNow(id) {
  return canCraft(recipeById(id));
}

/**
 * Ore the accepted contract is still owed, by ore key.
 * @returns {Record<string,number>}
 */
function contractNeeds() {
  const need = {};
  const m = missionRecipe();
  const owed = missionShortfall();
  if (!m || owed <= 0) return need;
  for (const k in m.cost) need[k] = m.cost[k] * owed;
  return need;
}

/** Best value spare, measured in pay per ore rather than pay per crate. */
function bestValueCraft() {
  let best = null, bestValue = 0;
  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    if (!canCraft(r)) continue;
    const value = r.basePay / oreCost(r);
    if (!best || value > bestValue) { best = r; bestValue = value; }
  }
  return best;
}

/**
 * The one thing the workbench should build if the pilot presses the action key.
 *
 * While the contract is short, the bench builds the contract's crate or it
 * builds NOTHING. There is no menu out here and no way to decline, so falling
 * through to a different recipe would quietly spend the exact ore the contract
 * needs and lose the leg. A hold of 4 ferrite with a valve owing is a hold that
 * is waiting for cobalt, not a hold that wants a ballast charge.
 *
 * The one exception is a jammed hold. Ore arrives in equal parts and the
 * recipes do not want it in equal parts, so a contract for lamp coils leaves
 * ferrite with nowhere to go, and left alone that ferrite fills the hold and
 * stops mining outright, which loses the contract anyway. With almost no space
 * left the bench crates whatever costs the contract least per slot it frees.
 *
 * Once the contract is covered it simply makes the best value spare.
 *
 * @returns {string|null} recipe id, or null when the bench should stay still
 */
export function nextCraftId() {
  const m = missionRecipe();
  if (!m || missionShortfall() <= 0) {
    const best = bestValueCraft();
    return best ? best.id : null;
  }

  if (canCraft(m)) return m.id;
  if (holdFree() > FLIGHT_WORK.relieveHoldAt) return null;

  // Jammed. Take the recipe that dips least into what the contract still wants,
  // and among equals the one that frees the most space.
  const need = contractNeeds();
  let pick = null, pickCost = Infinity, pickFreed = 0;
  for (let i = 0; i < RECIPES.length; i++) {
    const r = RECIPES[i];
    if (!canCraft(r)) continue;
    let taken = 0;
    for (const k in r.cost) taken += Math.min(r.cost[k], need[k] || 0);
    const freed = oreCost(r);
    if (taken < pickCost || (taken === pickCost && freed > pickFreed)) {
      pick = r; pickCost = taken; pickFreed = freed;
    }
  }
  return pick ? pick.id : null;
}

/**
 * Craft one unit at the cockpit workbench, mid flight.
 *
 * Pass no id to build whatever `nextCraftId` picks, which is the single obvious
 * action the crafting station is meant to be. There is no menu here on purpose.
 *
 * @param {string} [id] recipe id, defaults to `nextCraftId()`
 * @returns {boolean} did it craft
 */
export function craftNow(id) {
  if (S.mode !== 'flight') { denyOnce({ action: 'craft', reason: 'mode' }); return false; }

  const t = now();
  // A held key is not a mistake worth shouting about, so the cooldown refuses
  // silently rather than firing a deny every frame.
  if (t < craftReadyAt) return false;

  const pick = id || nextCraftId();
  const rec = pick ? recipeById(pick) : null;

  if (!rec || !canCraft(rec)) {
    craftReadyAt = t + FLIGHT_WORK.craftCooldown;
    // With a contract still owing, the thing the pilot needs told is what the
    // CONTRACT is short of, not that some other recipe was unavailable.
    const m = missionRecipe();
    denyOnce(m && missionShortfall() > 0 ? craftDeny(m, m.id) : craftDeny(rec, pick));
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
  return { ore: p.ore, amount: p.cost, hull: p.hull, left: Math.max(0, p.perLeg - patchesUsed) };
}

/**
 * Is a patch legal right now. Ignores the cooldown, for the same reason
 * `canCraftNow` does.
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
 * Beat some ore into the hull at the maintenance station, mid flight.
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
    ore: p.ore, cost: p.cost, left: Math.max(0, p.perLeg - patchesUsed)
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
  const r = recipeById(id);
  if (!r) return 0;
  const full = r.basePay * SPOT.fraction * Math.pow(SPOT.decay, cratesSold);
  return Math.max(SPOT.floor, Math.round(full));
}

/**
 * What one crate would fetch on a fresh visit, for the workshop's price line.
 * @param {string} id recipe id
 * @returns {number} scrip
 */
export function sellPriceFresh(id) {
  const r = recipeById(id);
  return r ? Math.max(SPOT.floor, Math.round(r.basePay * SPOT.fraction)) : 0;
}

/** How many crates have gone over the side this visit. @returns {number} */
export function cratesSoldThisVisit() { return cratesSold; }

/**
 * How many of a good are actually spare.
 *
 * Whatever the accepted contract needs is held back, so a child can never sell
 * the crate they are about to be paid for. The contract cannot be handed back
 * while crates for it are aboard either, see `canReturnJob`, so there is no way
 * around this.
 * @param {string} id recipe id
 * @returns {number} whole crates
 */
export function sellableCount(id) {
  const reserved = S.mission && S.mission.good === id ? cleanQty(S.mission.qty) : 0;
  return Math.max(0, goodsHeld(id) - reserved);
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
  return !upgradeUseful('hold') && !upgradeUseful('gun') && !upgradeUseful('plate');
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
  return S.mission && S.mission.good === id ? cleanQty(S.mission.qty) : 0;
}

/**
 * The crate a grabber should take, or null when there is nothing it may have.
 *
 * Never the contract's crates. The workbench drains the hold to almost nothing,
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
