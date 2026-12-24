/**
 * What the workshop has to say for itself, as plain data.
 *
 * Four rows: the three recipes and the hull patch. For each one, can it be done
 * right now, what does it cost against what she is carrying, and if it cannot
 * be done, why not, in words a ten year old reads.
 *
 * There is no DOM in here and there never should be. `ui/workshop.js` draws the
 * panel from these rows, the cockpit lights its moulds and its signs from them,
 * the training reads them to name the right key, and the trials assert on them
 * directly. One answer, asked four ways, so the lit row, the glowing sign and
 * the lesson on screen can never disagree about what she is able to build.
 *
 * The RULES are not here either. Every yes and no below is `economy.js`
 * answering; this module only turns the answers into rows and sentences. Which
 * is also why the sentences live here rather than there: the economy emits
 * facts and lets whoever is showing them pick the words.
 */

import { JOBS, RECIPES, ORE, ORE_KEYS, GOOD_KEYS } from './data.js';
import { S, owedOf } from './state.js';
import {
  canCraft, missingFor, missionShortfall, contractNeeds,
  repairCost, canRepairNow, patchKitsLeft
} from './economy.js';

/**
 * @typedef {Object} CostLine
 * @property {string} ore    ore key
 * @property {string} name   "ferrite", for a sentence
 * @property {number} need   what one of these takes
 * @property {number} have   what is in the hold
 * @property {boolean} short true when the hold has less than it takes
 */

/**
 * @typedef {Object} WorkRow
 * @property {string} id            recipe id, or 'patch'
 * @property {'craft'|'patch'} kind
 * @property {string} key           the number key that does it, '1' to '4'
 * @property {string} name          "Pressure Valve", "Patch the hull"
 * @property {boolean} ready        pressing the key now would work
 * @property {string} reason        why not, in words. Empty when ready.
 * @property {CostLine[]} cost      what it takes against what she has
 * @property {{wanted:number, qty:number, held:number}|null} contract
 *                                  set on the row the accepted contract is
 *                                  asking for. `wanted` is crates still owed.
 * @property {string} mark          the stencil tag beside the name, or ''
 * @property {string} warning       ready, but it eats ore the contract is
 *                                  still waiting on. Empty otherwise.
 * @property {number} held          crates of this good aboard, craft rows only
 * @property {number} gain          plates one patch would put back, patch only
 * @property {number} left          patch kits left this leg, patch only
 * @property {string} sig           everything above that the panel draws,
 *                                  folded into one string to compare
 */

/** The row id of the hull patch. Not a recipe, so it cannot collide with one. */
export const PATCH_ROW = 'patch';

/** An ore the ship does not mine still gets named, never silently hidden. */
function oreWord(k) {
  return ORE[k] ? ORE[k].name.toLowerCase() : String(k);
}

/** @param {string[]} parts @returns {string} "a", "a and b", "a, b and c" */
function joinWords(parts) {
  if (parts.length < 2) return parts[0] || '';
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

/** @param {number} n @param {string} one @returns {string} "1 KIT", "2 KITS" */
function count(n, one) {
  return n + ' ' + one + (n === 1 ? '' : 'S');
}

/** @param {string} k @returns {number} ore in the hold, never NaN or negative */
function held(k) {
  const n = Number(S.ore[k]);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/**
 * The cost of a thing, set against the hold.
 * @param {Record<string,number>} cost
 * @returns {CostLine[]}
 */
function costLines(cost) {
  const out = [];
  for (const k in cost) {
    const have = held(k);
    out.push({ ore: k, name: oreWord(k), need: cost[k], have, short: have < cost[k] });
  }
  return out;
}

/**
 * Would spending this leave the accepted contract short of an ore it is still
 * waiting on. Names the ores, so the warning can.
 *
 * It asks about the hold AFTER the spend, not before. A hold already short of
 * cobalt for the contract is made no worse by a recipe that uses none, and a
 * hold with ferrite to spare can afford a ballast charge without a word said.
 *
 * @param {Record<string,number>} cost what the row would take
 * @param {Record<string,number>} need what the contract is still owed
 * @returns {string[]} ore words, empty when the contract is safe
 */
function eatsContractOre(cost, need) {
  const out = [];
  for (const k in cost) {
    if (!(need[k] > 0) || !(cost[k] > 0)) continue;
    if (held(k) - cost[k] < need[k]) out.push(oreWord(k));
  }
  return out;
}

/** "Need 2 more ferrite and 1 more cobalt" */
function shortReason(short) {
  return 'Need ' + joinWords(short.map(s => s.need + ' more ' + oreWord(s.ore)));
}

/**
 * The four rows, fresh every call.
 *
 * ORDER, AND WHY THE KEYS FOLLOW IT. The contract's crate is always the top
 * row, and the number on a row is its place in the list, so 1 is always "the
 * thing I was sent out here to build" whichever recipe that happens to be this
 * leg. A contract is fixed from cast off to mooring, so the order never moves
 * under a pilot's fingers while they are flying. The patch is always 4.
 *
 * A row that would spend ore the open contract still needs is NOT blocked. It
 * says so, in `warning`, and builds anyway if asked. See `craftNow` in
 * `economy.js` for why that became the pilot's call.
 *
 * @returns {WorkRow[]}
 */
export function workshopRows() {
  const flying = S.mode === 'flight';
  const need = contractNeeds();
  const rows = [];

  // What her contracts ask for first, in the order she took them, and the rest
  // in the order the deck lists them.
  const order = [];
  for (let i = 0; i < S.missions.length; i++) {
    const rec = RECIPES.find(r => r.id === S.missions[i].good);
    if (rec && order.indexOf(rec) < 0) order.push(rec);
  }
  for (let i = 0; i < RECIPES.length; i++) if (order.indexOf(RECIPES[i]) < 0) order.push(RECIPES[i]);

  for (let i = 0; i < order.length; i++) {
    const rec = order[i];
    const short = missingFor(rec);
    const ready = flying && canCraft(rec);
    const aboard = Math.max(0, Math.floor(Number(S.goods[rec.id]) || 0));
    const owed = owedOf(rec.id);
    const mine = owed > 0;
    const wanted = mine ? missionShortfall(rec.id) : 0;

    let reason = '';
    if (!flying) reason = 'Only in the air';
    else if (short.some(s => !s.known)) reason = 'The bench cannot build that';
    else if (short.length) reason = shortReason(short);

    let mark = '';
    if (mine) mark = wanted > 0 ? 'CONTRACT WANTS ' + wanted + ' MORE' : 'CONTRACT COVERED';
    else if (aboard > 0) mark = aboard + ' ABOARD';

    // A crate a contract still wants never warns about itself: spending the ore
    // the contract needs ON the contract is the whole idea. One more than it
    // wants is another matter, when there is a second contract waiting.
    const eats = ready && !wanted ? eatsContractOre(rec.cost, need) : [];

    rows.push(finish({
      id: rec.id,
      kind: 'craft',
      key: String(i + 1),
      name: rec.name,
      ready,
      reason,
      cost: costLines(rec.cost),
      contract: mine ? { wanted, qty: owed, held: aboard } : null,
      mark,
      warning: eats.length ? 'Uses ' + joinWords(eats) + ' the contract needs' : '',
      held: aboard,
      gain: 0,
      left: 0
    }));
  }

  /* ---------- the hull patch ---------- */

  const p = repairCost();
  const cost = {};
  cost[p.ore] = p.amount;
  const canPatch = canRepairNow();
  const missing = Math.max(0, S.hullMax - S.hull);
  // What it would really put back. A hull one plate down gets one plate for
  // its four ferrite, and the row says one, not the two on the tin.
  const gain = missing > 0 ? Math.min(p.hull, missing) : p.hull;

  // In the order `repairNow` refuses in, so the row and the toast agree.
  let why = '';
  if (!flying) why = 'Only in the air';
  else if (p.left <= 0) why = 'No patch kits left';
  else if (!(S.hull < S.hullMax)) why = 'Hull is sound';
  else if (held(p.ore) < p.amount) {
    why = 'Need ' + (p.amount - held(p.ore)) + ' more ' + oreWord(p.ore);
  }

  const patchEats = canPatch ? eatsContractOre(cost, need) : [];

  rows.push(finish({
    id: PATCH_ROW,
    kind: 'patch',
    key: String(rows.length + 1),
    name: 'Patch the hull',
    ready: canPatch,
    reason: canPatch ? '' : why,
    cost: costLines(cost),
    contract: null,
    mark: '+' + count(gain, 'PLATE') + ', ' + count(p.left, 'KIT') + ' LEFT',
    warning: patchEats.length ? 'Uses ' + joinWords(patchEats) + ' the contract needs' : '',
    held: 0,
    gain,
    left: p.left
  }));

  return rows;
}

/**
 * Fold everything a row shows into one string, so the panel can tell whether a
 * row needs redrawing by comparing two strings rather than nine fields.
 * @param {WorkRow} row
 * @returns {WorkRow}
 */
function finish(row) {
  let sig = row.id + '|' + row.key + '|' + (row.ready ? 1 : 0) + '|' + row.reason
    + '|' + row.mark + '|' + row.warning;
  for (let i = 0; i < row.cost.length; i++) {
    sig += '|' + row.cost[i].ore + ':' + row.cost[i].have + '/' + row.cost[i].need;
  }
  row.sig = sig;
  return row;
}

/* ============================================================
   THE SAME ANSWER, WITHOUT ASKING TWICE

   The panel, the hint chip and the cockpit all want to know this every frame,
   and `workshopRows` builds a dozen small objects every time it is called.
   Nothing it reads changes on most frames, so the inputs are remembered as
   bare numbers and the rows are only rebuilt on a frame where one of them has
   moved. Comparing fifteen numbers allocates nothing.
   ============================================================ */

/**
 * @typedef {Object} WorkshopState
 * @property {WorkRow[]} rows      replaced, never mutated, when anything changes
 * @property {string} key          every row's `sig`, joined. Changes exactly
 *                                 when something the panel draws has changed.
 * @property {Record<string,boolean>} ready  by row id, 'patch' included
 * @property {boolean} craftReady  at least one recipe can be built
 * @property {boolean} anyReady    something can be built, or a patch would help
 */

/** @type {WorkshopState} */
const state = { rows: [], key: '', ready: {}, craftReady: false, anyReady: false };

/** The inputs as last seen. Sized once, and only ever written into. */
const seen = {
  fresh: false,
  ore: ORE_KEYS.map(() => -1),
  goods: GOOD_KEYS.map(() => -1),
  hull: -1,
  hullMax: -1,
  kits: -1,
  flying: false,
  owed: GOOD_KEYS.map(() => -1),
  taken: new Array(JOBS.carry).fill(undefined)
};

/**
 * Note a value, and say whether it had moved.
 * `Object.is`, so a NaN that has got into the hold is not "changed" forever.
 */
function moved(list, i, v) {
  if (Object.is(list[i], v)) return false;
  list[i] = v;
  return true;
}

/** @returns {boolean} has anything the rows are built from changed */
function inputsMoved() {
  let ch = !seen.fresh;
  seen.fresh = true;

  for (let i = 0; i < ORE_KEYS.length; i++) if (moved(seen.ore, i, S.ore[ORE_KEYS[i]])) ch = true;
  for (let i = 0; i < GOOD_KEYS.length; i++) if (moved(seen.goods, i, S.goods[GOOD_KEYS[i]])) ch = true;

  const flying = S.mode === 'flight';
  const kits = patchKitsLeft();

  if (!Object.is(seen.hull, S.hull)) { seen.hull = S.hull; ch = true; }
  if (!Object.is(seen.hullMax, S.hullMax)) { seen.hullMax = S.hullMax; ch = true; }
  if (seen.kits !== kits) { seen.kits = kits; ch = true; }
  if (seen.flying !== flying) { seen.flying = flying; ch = true; }
  // What her contracts want, and the order she took them in.
  for (let i = 0; i < GOOD_KEYS.length; i++) if (moved(seen.owed, i, owedOf(GOOD_KEYS[i]))) ch = true;
  for (let i = 0; i < seen.taken.length; i++) if (moved(seen.taken, i, S.missions[i] ? S.missions[i].good : null)) ch = true;

  return ch;
}

/**
 * The rows as they stand, rebuilt only if something they depend on has moved
 * since the last call. Safe to call every frame from as many places as like.
 *
 * The object returned is the same one every time, so hold on to nothing in it
 * but `rows`, which is swapped whole rather than edited.
 *
 * @returns {WorkshopState}
 */
export function workshopState() {
  if (!inputsMoved()) return state;

  const rows = workshopRows();
  let key = '', craftReady = false, anyReady = false;
  for (const id in state.ready) state.ready[id] = false;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    key += r.sig + '\n';
    state.ready[r.id] = r.ready;
    if (r.ready) {
      anyReady = true;
      if (r.kind === 'craft') craftReady = true;
    }
  }
  state.rows = rows;
  state.key = key;
  state.craftReady = craftReady;
  state.anyReady = anyReady;
  return state;
}

/** How many number keys the workshop answers to, for whoever wires them. */
export const WORK_ROW_COUNT = RECIPES.length + 1;
