/**
 * Contracts, crafting and upgrades.
 *
 * All the rules of money live here. UI calls these and re-renders, it never
 * mutates `S` itself.
 */

import { RECIPES, GOOD_NAME, STATIONS, JOBS, UPGRADES, GUN, ORE_KEYS } from './data.js';
import { S } from './state.js';
import { emit } from './bus.js';
import { saveGame } from './save.js';

/** Roll a fresh board of contracts. */
export function rollJobs() {
  S.jobs = [];
  for (let i = 0; i < JOBS.count; i++) {
    const r = RECIPES[(Math.random() * RECIPES.length) | 0];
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
 * @param {{cost:Record<string,number>}} recipe
 * @returns {boolean}
 */
export function canCraft(recipe) {
  for (const k in recipe.cost) {
    if (S.ore[k] < recipe.cost[k]) return false;
  }
  return true;
}

/** @param {string} id @returns {boolean} did it craft */
export function craft(id) {
  const r = RECIPES.find(x => x.id === id);
  if (!r || !canCraft(r)) { emit('ui:deny'); return false; }
  for (const k in r.cost) S.ore[k] -= r.cost[k];
  S.goods[id]++;
  emit('ui:craft', { id, name: GOOD_NAME[id] });
  saveGame();
  return true;
}

/** @param {number} i index into S.jobs @returns {boolean} */
export function takeJob(i) {
  const job = S.jobs[i];
  if (!job || S.mission) { emit('ui:deny'); return false; }
  S.mission = job;
  emit('ui:job', { job });
  saveGame();
  return true;
}

/**
 * Current price of an upgrade.
 * @param {'repair'|'hold'|'gun'|'plate'} what
 * @returns {number}
 */
export function upgradeCost(what) {
  if (what === 'repair') {
    return Math.max(UPGRADES.repair.minCost,
      Math.round((S.hullMax - S.hull) * UPGRADES.repair.perMissingHull));
  }
  return UPGRADES[what].cost;
}

/**
 * Is an upgrade meaningful right now, ignoring whether it is affordable.
 * @param {'repair'|'hold'|'gun'|'plate'} what
 * @returns {boolean}
 */
export function upgradeUseful(what) {
  if (what === 'repair') return S.hull < S.hullMax;
  if (what === 'gun') return S.gunLevel < GUN.maxLevel;
  return true;
}

/** @param {'repair'|'hold'|'gun'|'plate'} what @returns {boolean} did it buy */
export function buy(what) {
  const cost = upgradeCost(what);
  if (!upgradeUseful(what) || S.scrip < cost) { emit('ui:deny'); return false; }

  S.scrip -= cost;
  if (what === 'repair') {
    const healed = S.hullMax - S.hull;
    S.hull = S.hullMax;
    emit('ship:heal', { amount: healed });
  }
  if (what === 'hold') S.hold += UPGRADES.hold.amount;
  if (what === 'gun') S.gunLevel = Math.min(GUN.maxLevel, S.gunLevel + 1);
  if (what === 'plate') {
    S.hullMax += UPGRADES.plate.amount;
    S.hull += UPGRADES.plate.amount;
  }

  emit('ui:buy', { what, cost });
  saveGame();
  return true;
}
