/**
 * Persistence. Spec section 3.
 *
 * Design rules, in priority order:
 *  1. A child must never lose an hour of play. Save at every safe point.
 *  2. A corrupt, hostile or outdated save must never white screen the game.
 *     It falls back to a fresh state and says so quietly.
 *  3. The game must be fully playable with saving unavailable. localStorage
 *     throws in sandboxed iframes and Safari private browsing.
 *
 * Nothing here ever trusts the stored blob. Every field is validated and
 * coerced on the way in.
 */

import { SAVE_KEY, SAVE_VERSION, SAVE_DEBOUNCE_MS, ORE_KEYS, GOOD_KEYS, GOOD_NAME, STATIONS, JOBS, START, GUN, BEAM, UPGRADES } from './data.js';
import { S, freshStats } from './state.js';

/**
 * The hull scale a logbook may have been written on before the rescale to
 * plates. Kept here rather than in data.js because it is not tuning, it is
 * history, and nothing in the game may read it except the migration below.
 */
const OLD_SCALE = { hullMax: 100, plateAmount: 25 };

/**
 * Probed once at boot. If false, every save call is a no-op and the deck
 * shows a quiet note.
 * @type {boolean}
 */
export let saveAvailable = (function probe() {
  try {
    const k = '__ch_probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (e) {
    return false;
  }
})();

/* ---------- guards ---------- */

/**
 * Coerce to a finite number, else fall back.
 * @param {*} v
 * @param {number} d
 * @returns {number}
 */
export function num(v, d) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : d;
}

/**
 * Coerce to a finite integer within a range.
 * @param {*} v @param {number} lo @param {number} hi @param {number} d
 * @returns {number}
 */
export function intIn(v, lo, hi, d) {
  const n = Math.round(num(v, d));
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Is this a contract we are willing to load.
 * @param {*} j
 * @returns {boolean}
 */
export function validJob(j) {
  if (!j || typeof j !== 'object') return false;
  if (!Object.prototype.hasOwnProperty.call(GOOD_NAME, j.good)) return false;
  if (!Number.isFinite(j.qty) || j.qty < JOBS.qtyMin || j.qty > JOBS.qtyMax) return false;
  if (!Number.isFinite(j.pay) || j.pay <= 0) return false;
  if (STATIONS.indexOf(j.station) < 0) return false;
  return true;
}

/* ---------- writing ---------- */

let saveTimer = null;

/**
 * Latched by `stopSaving()`. Nothing may write after that point.
 *
 * This exists for exactly one situation: the logbook has been thrown away and
 * the page is about to reload. Wiping is `clearSave()` followed by a reload,
 * and a reload fires `pagehide`, whose whole job is to bank the state that is
 * still sitting in memory. So the wipe was undone a few microseconds after it
 * happened and the player got their old logbook back, which is the one thing
 * "start a new logbook" must never do.
 * @type {boolean}
 */
let stopped = false;

/**
 * Give up saving for the rest of this page's life.
 *
 * One way only. The caller is on its way to a reload, and the next page gets
 * a fresh module with a fresh flag.
 */
export function stopSaving() {
  stopped = true;
  clearTimeout(saveTimer);
  saveTimer = null;
}

/**
 * Request a save. Debounced, so calling it on every deck interaction is fine.
 */
export function saveGame() {
  if (!saveAvailable || stopped) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSave, SAVE_DEBOUNCE_MS);
}

/**
 * Write immediately. Used when the tab is going away and there is no time
 * to wait out the debounce.
 */
export function writeSave() {
  if (!saveAvailable || stopped) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: SAVE_VERSION,
      savedAt: Date.now(),
      scrip: S.scrip,
      ore: S.ore,
      goods: S.goods,
      hull: S.hull,
      hullMax: S.hullMax,
      hold: S.hold,
      gunLevel: S.gunLevel,
      beamLevel: S.beamLevel,
      jobs: S.jobs,
      missions: S.missions,
      runs: S.runs,
      at: S.at,
      course: S.course,
      visited: S.visited,
      deliveries: S.deliveries,
      stats: S.stats,
      view: S.view,
      muted: S.muted,
      tutorialDone: S.tutorialDone,
      met: S.met,
      // In the air when this was written, and for where. A flight is not kept:
      // see `cutShort`.
      aloft: S.mode === 'flight' ? { to: S.course || null } : null
    }));
  } catch (e) {
    // Quota, private browsing, or a hostile environment. Stop trying.
    saveAvailable = false;
  }
}

/* ---------- reading ---------- */

/**
 * A FLIGHT IS NOT KEPT. A logbook closed in the air opens at the dock she left,
 * with her hold and her hull as they were when it closed, which is just what a
 * tow does. It used to say nothing about it, and a pilot who had been half way
 * to Stormhook was on a deck with no word of how they came to be there.
 *
 * So the logbook says when it was written in the air, and this is what it
 * said, for the deck to tell her: where she was bound, or null for nowhere in
 * particular. Null altogether if she was not flying.
 * @type {{to: string|null}|null}
 */
let cut = null;

/** Was the logbook that was just read written in the air. See `cut`. */
export function cutShort() { return cut; }

/**
 * Load into `S` in place. Returns true if a usable logbook was recovered.
 * Never throws.
 * @returns {boolean}
 */
export function loadGame() {
  if (!saveAvailable) return false;

  let raw;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  if (!raw) return false;

  let d;
  try { d = JSON.parse(raw); } catch (e) { clearSave(); return false; }
  if (!d || typeof d !== 'object' || d.v !== SAVE_VERSION) { clearSave(); return false; }

  // Merge defensively. Never trust the blob.
  S.scrip    = Math.max(0, Math.round(num(d.scrip, 0)));

  /*
   * The hull used to be a hundred abstract points and is now thirty plates.
   *
   * A logbook written before that is unmistakable, because the old scale
   * started at a hundred and the new one stops at fifty, so anything above
   * the plating ceiling can only have come from the old game. Simply clamping
   * it would hand a player who never bought a plate a fully plated hull, tell
   * them on the deck that there is nothing left to buy, and quietly delete
   * the 560 scrip of upgrades that a player who DID buy them had paid for.
   *
   * So it is converted rather than clipped: count the plates they actually
   * bought at the old prices, buy them again at the new ones, and keep the
   * hull at the same fraction of its maximum they arrived with.
   */
  const rawMax = Math.max(1, Math.round(num(d.hullMax, START.hullMax)));
  const rawHull = Math.max(0, Math.round(num(d.hull, START.hull)));

  if (rawMax > UPGRADES.plate.maxHullMax) {
    const boughtPlates = Math.max(0, Math.round((rawMax - OLD_SCALE.hullMax) / OLD_SCALE.plateAmount));
    S.hullMax = Math.min(UPGRADES.plate.maxHullMax,
      START.hullMax + boughtPlates * UPGRADES.plate.amount);
    const wear = rawMax > 0 ? Math.min(1, rawHull / rawMax) : 1;
    S.hull = Math.max(1, Math.round(S.hullMax * wear));
  } else {
    S.hullMax = rawMax;
    S.hull = Math.min(S.hullMax, rawHull);
  }
  S.hold     = Math.max(1, Math.round(num(d.hold, START.hold)));
  S.gunLevel = intIn(d.gunLevel, 1, GUN.maxLevel, START.gunLevel);
  // A logbook from before there was a beam has no level for it. It gets the
  // one every ship starts with.
  S.beamLevel = intIn(d.beamLevel, 1, BEAM.maxLevel, START.beamLevel);
  S.runs     = Math.max(0, Math.round(num(d.runs, 0)));

  ORE_KEYS.forEach(k => { S.ore[k] = Math.max(0, Math.round(num(d.ore && d.ore[k], 0))); });
  GOOD_KEYS.forEach(k => { S.goods[k] = Math.max(0, Math.round(num(d.goods && d.goods[k], 0))); });

  S.jobs    = Array.isArray(d.jobs) ? d.jobs.filter(validJob).slice(0, JOBS.count) : [];
  // A logbook from before she could carry more than one has a single `mission`.
  S.missions = (Array.isArray(d.missions) ? d.missions : [d.mission]).filter(validJob).slice(0, JOBS.carry);

  // A logbook from before the stations stood anywhere says nothing about where
  // she is. She is put at the first dock, or, if her contract is bound for
  // that one, at the next, so that there is a trip in it.
  const known = n => STATIONS.indexOf(n) >= 0;
  S.at = known(d.at) ? d.at
    : S.missions.length && S.missions[0].station === START.at ? STATIONS.find(n => n !== START.at) : START.at;
  S.course = known(d.course) && d.course !== S.at ? d.course
    : !d.at && S.missions.length ? S.missions[0].station : null;
  S.visited = Array.isArray(d.visited) ? STATIONS.filter(n => d.visited.indexOf(n) >= 0) : [];
  if (S.visited.indexOf(S.at) < 0) S.visited.push(S.at);
  // A logbook from before the docks kept count starts with none of them knowing her.
  STATIONS.forEach(n => { S.deliveries[n] = intIn(d.deliveries && d.deliveries[n], 0, 9999, 0); });
  if (!d.at) S.jobs = S.jobs.filter(j => j.station !== S.at);

  const st = freshStats();
  if (d.stats && typeof d.stats === 'object') {
    Object.keys(st).forEach(k => { st[k] = Math.max(0, Math.round(num(d.stats[k], 0))); });
  }
  S.stats = st;

  S.view  = (d.view === 'chase' || d.view === 'close' || d.view === 'cockpit') ? d.view : START.view;
  S.muted = d.muted === true;
  // Anything other than a stored true means the training has not been finished.
  S.tutorialDone = d.tutorialDone === true;
  S.met = Array.isArray(d.met) ? d.met.filter(k => typeof k === 'string').slice(0, 8) : [];

  cut = d.aloft && typeof d.aloft === 'object' ? { to: known(d.aloft.to) && d.aloft.to !== S.at ? d.aloft.to : null } : null;

  return true;
}

/**
 * Remove the stored logbook. Never throws.
 */
export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* nothing we can do */ }
}
