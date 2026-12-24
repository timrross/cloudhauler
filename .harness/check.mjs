/**
 * npm run check — a pass or fail verdict on the save system, no browser.
 *
 * WHAT THIS ACTUALLY EXERCISES
 * The real `save.js`, `state.js`, `economy.js` and the real flight simulation,
 * sharing one `S`, with only the renderer stubbed. A leg is genuinely flown:
 * ore is mined by shooting chunks, a crate is delivered, scrip is paid. So a
 * pass here means the logbook survived real play, not a hand written blob.
 *
 * WHAT A "RELOAD" MEANS HERE
 * Booting the page throws away every module's state and reads the logbook back
 * out of storage. In node the module graph is cached, so a reload is simulated
 * the same way `main.js` boots: `resetState()` to wipe `S` back to defaults,
 * then `loadGame()`, then `sanitiseState()`. The storage between the two is a
 * real object that outlives the reset, which is the boundary being tested.
 *
 * Where a case needs the module GRAPH itself to be fresh, because the thing
 * under test happens at import time, it imports a second copy of the bundle
 * under a cache busting query. That is the only honest way to test the
 * `saveAvailable` probe, which runs once when `save.js` is first loaded.
 *
 * Cases are the acceptance criteria from spec section 8, plus the migration
 * the hull rescale needs.
 *
 * WHAT THIS DOES NOT COVER, SO NOBODY OVER TRUSTS A GREEN RUN
 * The renderer is stubbed and there is no DOM worth the name, so this says
 * nothing about the parts of the criteria that are about what a player SEES:
 * the "logbook recovered" line on the deck, the "progress will not be saved"
 * note, or the two confirmations on the wipe button. It tests that the data
 * survives, not that the deck says so. Those need a browser.
 */

import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.join(HERE, 'check.bundle.mjs');

/* ============================================================
   A LOCALSTORAGE WE CONTROL

   Defined before the bundle is imported, because `save.js` probes storage the
   moment it loads and latches the answer.
   ============================================================ */

const store = new Map();
let storageThrows = false;

function fakeStorage() {
  const guard = () => {
    if (storageThrows) throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  return {
    getItem: k => { guard(); return store.has(k) ? store.get(k) : null; },
    setItem: (k, v) => { guard(); store.set(k, String(v)); },
    removeItem: k => { guard(); store.delete(k); },
    clear: () => { guard(); store.clear(); }
  };
}
globalThis.localStorage = fakeStorage();
// Some environments have no DOMException. The probe only cares that it throws.
if (typeof DOMException === 'undefined') {
  globalThis.DOMException = class DOMException extends Error {};
}

const sim = await import(BUNDLE);
const { S, D, SAVE, ECON, flyLeg, resetState } = sim;

/* ============================================================
   REPORTING
   ============================================================ */

let failures = 0;
let current = '';

function group(name) {
  current = name;
  console.log('\n' + name);
}

/**
 * @param {string} name what is being asserted
 * @param {boolean} cond
 * @param {*} [detail] printed only on failure, so a pass stays quiet
 */
function ok(name, cond, detail) {
  if (!cond) failures++;
  const mark = cond ? '  ok  ' : '  FAIL';
  console.log(`${mark}  ${name}`);
  if (!cond && detail !== undefined) {
    console.log('        got: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)));
  }
}

/** Snapshot of everything spec section 8 says must survive a reload. */
function snapshot() {
  return {
    scrip: S.scrip,
    ore: { ...S.ore },
    goods: { ...S.goods },
    hull: S.hull,
    hullMax: S.hullMax,
    hold: S.hold,
    gunLevel: S.gunLevel,
    mission: S.missions[0] ? { ...S.missions[0] } : null,
    runs: S.runs,
    stats: { ...S.stats }
  };
}

/** Exactly what `main.js` does on boot. @returns {boolean} was a logbook found */
function reload() {
  resetState();
  const recovered = SAVE.loadGame();
  ECON.sanitiseState();
  return recovered;
}

/* ============================================================
   1. PLAY A LEG, DELIVER, RELOAD
   ============================================================ */

group('A leg flown for real, then a reload');
{
  store.clear();
  resetState();

  // Cast off carrying the contract crate, so the leg ends in a delivery, and
  // with a fixed seed so the ore mined is the same every run.
  const mission = { good: 'valve', qty: 1, station: 'Vaneport', pay: 96 };
  const res = flyLeg({
    seed: 20260814,
    dtMode: 'fuzz',
    runs: 2,
    hullMax: D.START.hullMax,
    hold: D.START.hold,
    gunLevel: 2,
    // Two crates aboard, one of them the contract, so a spare is still in the
    // hold after the delivery and `goods` is something other than all zeroes.
    goods: { valve: 2 },
    mission
  });

  ok('the leg ran to the dock rather than aborting', !res.crashed, res);
  ok('the contract was signed for', res.res.delivered, res.res.rows);

  const mined = S.ore.ferrite + S.ore.cobalt + S.ore.aetherite;
  ok('ore was actually mined on the way', mined > 0, { ore: S.ore });
  ok('the delivery was paid', S.scrip >= mission.pay, { scrip: S.scrip });

  // Back on the deck, which is where the economy is allowed to run. Without
  // this the buys and the job below silently refuse, every field stays at its
  // default, and the round trip below proves nothing at all.
  S.mode = 'dock';

  // A delivery rolls a fresh board, so take one to prove an accepted contract
  // survives too, and buy something so hold and gun have a value to keep.
  S.scrip += 500;
  ok('a contract can be taken on the deck', ECON.takeJob(0) === true, S.jobs);
  ok('the hold can be extended', ECON.buy('hold') === true, S.scrip);
  ok('the gun can be tuned', ECON.buy('gun') === true, S.scrip);

  const before = snapshot();

  /*
   * Guard against a test that proves nothing.
   *
   * Every field below has to differ from a fresh ship, or a save that quietly
   * dropped it would still "survive" the reload, because the default it came
   * back as is the value it went in with. This exact hole let a build that
   * never wrote the hold at all pass the whole suite.
   */
  ok('the ship under test is not just a default ship',
    before.hold !== D.START.hold &&
    before.gunLevel !== D.START.gunLevel &&
    before.hullMax === D.START.hullMax &&   // nothing bought plating, so this one may match
    before.scrip !== 0 &&
    before.runs !== 0 &&
    before.mission !== null &&
    before.goods.valve > 0 &&
    (before.ore.ferrite + before.ore.cobalt + before.ore.aetherite) > 0,
    before);
  // The tab going away writes at once rather than waiting out the debounce.
  SAVE.writeSave();

  const recovered = reload();
  const after = snapshot();

  ok('a logbook was recovered', recovered);
  for (const field of ['scrip', 'hull', 'hullMax', 'hold', 'gunLevel', 'runs']) {
    ok(`${field} survives the reload`, before[field] === after[field],
      { before: before[field], after: after[field] });
  }
  ok('ore survives the reload', JSON.stringify(before.ore) === JSON.stringify(after.ore),
    { before: before.ore, after: after.ore });
  ok('goods survive the reload', JSON.stringify(before.goods) === JSON.stringify(after.goods),
    { before: before.goods, after: after.goods });
  ok('the accepted contract survives the reload',
    JSON.stringify(before.mission) === JSON.stringify(after.mission),
    { before: before.mission, after: after.mission });
  ok('stats survive the reload', JSON.stringify(before.stats) === JSON.stringify(after.stats),
    { before: before.stats, after: after.stats });

  const blob = JSON.parse(store.get(D.SAVE_KEY));
  ok('mode is never serialised', !('mode' in blob), Object.keys(blob));
  ok('the leg is never serialised', !('leg' in blob) && !('dist' in blob), Object.keys(blob));
  ok('a logbook written on the deck does not say she was flying', blob.aloft === null, blob.aloft);
}

/* ============================================================
   2. THE TAB CLOSES MID FLIGHT
   ============================================================ */

group('The tab closes mid flight');
{
  store.clear();
  resetState();

  // Fly, and stop dead partway with the leg still standing, writing the way
  // `pagehide` does. Nothing gets to tidy up, which is the point.
  let banked = null;
  // Long enough to have actually mined something. Ore is in pockets off the
  // line now, so twelve seconds of flight could pass without meeting one.
  const stopAfter = 34;                       // seconds of flight, then the tab goes
  const mission = { good: 'coil', qty: 1, station: 'Low Hollow', pay: 71 };
  const res = flyLeg({
    seed: 4242, dtMode: 'slow', runs: 1, hullMax: 999, hold: D.START.hold,
    gunLevel: 3, mission, keepLeg: true,
    onFrame: (leg) => {
      if (banked !== null || leg.t < stopAfter) return false;
      SAVE.writeSave();                       // the tab going away, mid leg
      banked = { ore: { ...S.ore }, covered: leg.startToGo - leg.toGo, wave: leg.wave };
      return true;
    }
  });

  const minedInFlight = banked
    ? banked.ore.ferrite + banked.ore.cobalt + banked.ore.aetherite
    : -1;
  ok('the leg was interrupted rather than finished', res.stopped && banked !== null, res);
  ok('ore was mined before the tab closed', minedInFlight > 0, banked && banked.ore);
  ok('the leg really was still in the air', sim.L.currentLeg() !== null &&
    banked.covered > 0, { leg: !!sim.L.currentLeg(), covered: banked && banked.covered });

  const blob = JSON.parse(store.get(D.SAVE_KEY));
  ok('nothing about the leg reached storage',
    !('leg' in blob) && !('toGo' in blob) && !('dest' in blob) &&
    !('wave' in blob) && !('engineDown' in blob),
    Object.keys(blob));

  // A real reopen: a module graph that has never had a leg, reading that blob.
  const reopened = await import(BUNDLE + '?reopen=midflight');
  const found = reopened.SAVE.loadGame();
  reopened.ECON.sanitiseState();
  const oreAfter = reopened.S.ore.ferrite + reopened.S.ore.cobalt + reopened.S.ore.aetherite;

  ok('the logbook came back', found === true, found);
  ok('the ore mined so far is banked', oreAfter === minedInFlight,
    { banked: minedInFlight, afterReopen: oreAfter });
  ok('the leg itself is gone', reopened.L.currentLeg() === null, reopened.L.currentLeg());
  ok('the player is not left in flight', reopened.S.mode !== 'flight', reopened.S.mode);
  // And she is told. It used to open on the deck with no word of the flight.
  ok('the logbook says it closed in the air, and where she was bound', blob.aloft && blob.aloft.to === mission.station, blob.aloft);
  const cut = reopened.SAVE.cutShort();
  ok('so the deck can tell her the flight was cut short', !!cut && cut.to === mission.station && reopened.S.at === D.START.at, { cut, at: reopened.S.at });
  ok('and the dock she left still has her course to cast off for again', reopened.S.course === mission.station, reopened.S.course);
  ok('and they are holding the contract they cast off with',
    reopened.S.missions[0] && reopened.S.missions[0].good === mission.good, reopened.S.missions[0]);

  // Put the shared graph back to a sane place for the cases that follow.
  sim.L.endLeg(false);
}

/* ============================================================
   3. A CORRUPT LOGBOOK
   ============================================================ */

group('A corrupt logbook');
{
  store.clear();
  store.set(D.SAVE_KEY, '{{{');
  resetState();

  let threw = null, recovered = null;
  try { recovered = reload(); } catch (e) { threw = e; }

  ok('loading does not throw', threw === null, threw && String(threw));
  ok('it reports that nothing was recovered', recovered === false, recovered);
  ok('the game boots on a fresh state', S.scrip === 0 && S.runs === 0 &&
    S.hullMax === D.START.hullMax && S.missions.length === 0, snapshot());
  ok('the bad value is cleared out of storage', !store.has(D.SAVE_KEY));
}

/* ============================================================
   4. A LOGBOOK FROM AN OLDER VERSION
   ============================================================ */

group('A logbook from an older version');
{
  store.clear();
  // Equivalent to bumping SAVE_VERSION and reloading: what matters is that the
  // stored version and the code's version disagree.
  store.set(D.SAVE_KEY, JSON.stringify({
    v: D.SAVE_VERSION + 1, scrip: 5000, hull: 12, hullMax: 12, hold: 48,
    gunLevel: 3, runs: 99, ore: { ferrite: 9 }, goods: {}, jobs: [], mission: null
  }));
  resetState();

  let threw = null, recovered = null;
  try { recovered = reload(); } catch (e) { threw = e; }

  ok('loading does not throw', threw === null, threw && String(threw));
  ok('the stale logbook is refused', recovered === false, recovered);
  ok('none of it leaked into the game', S.scrip === 0 && S.runs === 0 &&
    S.gunLevel === D.START.gunLevel, snapshot());
  ok('it is discarded rather than left to rot', !store.has(D.SAVE_KEY));
}

/* ============================================================
   5. A LOGBOOK FROM BEFORE THE HULL WAS RESCALED
   ============================================================ */

group('A logbook from before the hull was rescaled');
{
  const cap = D.UPGRADES.plate.maxHullMax;
  for (const [oldHull, oldMax, plates, label] of [
    [100, 100, 0, 'never plated'],
    [78, 125, 1, 'one plate on'],
    [60, 150, 2, 'fully plated']
  ]) {
    store.clear();
    store.set(D.SAVE_KEY, JSON.stringify({
      v: D.SAVE_VERSION, scrip: 100, hull: oldHull, hullMax: oldMax, hold: 24,
      gunLevel: 1, runs: 3, ore: {}, goods: {}, jobs: [], mission: null, stats: {}
    }));
    resetState();
    reload();

    const keptPlates = Math.round((S.hullMax - D.START.hullMax) / D.UPGRADES.plate.amount);
    ok(`${label}: the plating bought is kept, not gifted or lost`, keptPlates === plates,
      { hullMax: S.hullMax, expectedPlates: plates, got: keptPlates });
    ok(`${label}: the hull stays as worn as it was`,
      Math.abs(S.hull / S.hullMax - oldHull / oldMax) < 0.03,
      { was: (oldHull / oldMax).toFixed(2), now: (S.hull / S.hullMax).toFixed(2) });
    ok(`${label}: the ship is inside what engineering can build`,
      S.hullMax <= cap && S.hull <= S.hullMax && S.hull >= 1,
      { hull: S.hull, hullMax: S.hullMax, cap });
  }
}

/* ============================================================
   5b. A LOGBOOK FROM BEFORE THE STATIONS STOOD ANYWHERE
   ============================================================ */

group('A logbook from before there was a map');
{
  for (const bound of ['Vaneport', D.START.at, null]) {
    store.clear();
    store.set(D.SAVE_KEY, JSON.stringify({
      v: D.SAVE_VERSION, scrip: 640, hull: 22, hullMax: 40, hold: 36, gunLevel: 2, runs: 9,
      ore: { ferrite: 5 }, goods: { valve: 1 }, stats: {},
      jobs: [{ good: 'coil', qty: 1, station: 'Stormhook', pay: 90 }],
      mission: bound && { good: 'valve', qty: 2, station: bound, pay: 130 }
    }));
    resetState();
    ok(`bound for ${bound}: it loads`, reload() === true);
    ok(`bound for ${bound}: nothing earned is lost`,
      S.scrip === 640 && S.hull === 22 && S.hold === 36 && S.runs === 9 && S.goods.valve === 1, snapshot());
    ok(`bound for ${bound}: she is moored somewhere real, and not where she is bound`,
      D.STATIONS.includes(S.at) && S.visited.includes(S.at) && (!bound || S.missions[0].station !== S.at), S.at);
    ok(`bound for ${bound}: and steered for it`, S.course === bound, S.course);
    ok(`bound for ${bound}: and no dock claims to know her yet`, D.STATIONS.every(n => S.deliveries[n] === 0), S.deliveries);
  }

  resetState();
  S.at = 'Low Hollow'; S.course = 'Stormhook'; S.visited = ['Cinder Dock', 'Low Hollow']; S.met = ['wind', 'deep'];
  ECON.countDelivery('Low Hollow'); ECON.countDelivery('Low Hollow'); ECON.countDelivery('Low Hollow');
  SAVE.writeSave();
  resetState();
  reload();
  ok('where she is moored, bound and has been all come back',
    S.at === 'Low Hollow' && S.course === 'Stormhook' && S.visited.length === 2, { at: S.at, course: S.course, visited: S.visited });
  ok('and what she has been told about once is not told again', S.met.join() === 'wind,deep', S.met);
  ok('and so do the stars', S.deliveries['Low Hollow'] === 3 && ECON.starsAt('Low Hollow') === 2 && ECON.starsAt('Stormhook') === 0, S.deliveries);

  for (const bad of ['banana', null, [1, 2], { 'Low Hollow': -4, Vaneport: 'x', Nowhere: 9, 'Kettle Bay': 1e99 }]) {
    const d = JSON.parse(store.get(D.SAVE_KEY));
    d.deliveries = bad;
    store.set(D.SAVE_KEY, JSON.stringify(d));
    resetState();
    ok('a spoiled count of deliveries loads as a sane one: ' + JSON.stringify(bad), reload() && Object.keys(S.deliveries).length === D.STATIONS.length
      && D.STATIONS.every(n => Number.isInteger(S.deliveries[n]) && S.deliveries[n] >= 0 && S.deliveries[n] <= 9999), S.deliveries);
  }
}

/* ============================================================
   6. A HOSTILE LOGBOOK
   ============================================================ */

group('A hand edited logbook');
{
  store.clear();
  store.set(D.SAVE_KEY, JSON.stringify({
    v: D.SAVE_VERSION, scrip: -999, hull: 'banana', hullMax: NaN, hold: -5,
    gunLevel: 99, runs: -3, ore: { ferrite: 'x', cobalt: -4 }, goods: { valve: 2.7 },
    jobs: [{ good: 'nope', qty: 99, station: 'Nowhere', pay: -1 },
           { good: 'valve', qty: 2, station: 'Vaneport', pay: 96 }],
    mission: { good: 'coil', qty: 77, station: 'Fake', pay: 10 },
    stats: { oreMined: 'lots' }
  }));
  resetState();

  let threw = null;
  try { reload(); } catch (e) { threw = e; }

  ok('loading does not throw', threw === null, threw && String(threw));
  ok('every number lands somewhere sane',
    S.scrip >= 0 && S.hullMax >= 1 && S.hullMax <= D.UPGRADES.plate.maxHullMax &&
    S.hull >= 0 && S.hull <= S.hullMax && S.hold >= 1 && S.hold <= D.UPGRADES.hold.max &&
    S.gunLevel >= 1 && S.gunLevel <= D.GUN.maxLevel && S.runs >= 0 &&
    S.ore.ferrite >= 0 && S.ore.cobalt >= 0 && Number.isInteger(S.goods.valve),
    snapshot());
  ok('the invented contract is dropped', S.missions.length === 0, S.missions);
  ok('only the believable job is kept',
    S.jobs.length === 1 && S.jobs[0].good === 'valve', S.jobs);
}

/* ============================================================
   7. STARTING A NEW LOGBOOK
   ============================================================ */

group('Starting a new logbook');
{
  store.clear();
  resetState();
  S.scrip = 700; S.runs = 9; S.gunLevel = 3;
  SAVE.writeSave();
  ok('there is something to throw away', store.has(D.SAVE_KEY));

  // What the deck's wipe does: clear, then refuse to write again, because the
  // reload that follows fires pagehide and would otherwise bank the old ship
  // straight back into storage.
  SAVE.clearSave();
  SAVE.stopSaving();
  SAVE.writeSave();                       // the pagehide that undid the wipe
  SAVE.saveGame();

  ok('storage is empty and stays empty', !store.has(D.SAVE_KEY), [...store.keys()]);

  const recovered = reload();
  ok('nothing is recovered on the way back up', recovered === false, recovered);
  ok('the ship is box fresh',
    S.scrip === 0 && S.runs === 0 && S.gunLevel === D.START.gunLevel &&
    S.hull === D.START.hull && S.hullMax === D.START.hullMax &&
    S.hold === D.START.hold && S.missions.length === 0, snapshot());
}

/* ============================================================
   8. STORAGE THAT THROWS

   Needs a module graph that has never seen working storage, because the probe
   runs once at import and latches.
   ============================================================ */

group('Storage that throws on every call');
{
  storageThrows = true;
  let threw = null, hostile = null;
  try {
    hostile = await import(BUNDLE + '?storage=throws');
  } catch (e) { threw = e; }

  ok('the game still boots', threw === null && !!hostile, threw && String(threw));

  if (hostile) {
    ok('it works out that it cannot save', hostile.SAVE.saveAvailable === false,
      hostile.SAVE.saveAvailable);

    let callThrew = null, loaded = null;
    try {
      hostile.SAVE.saveGame();
      hostile.SAVE.writeSave();
      loaded = hostile.SAVE.loadGame();
      hostile.SAVE.clearSave();
    } catch (e) { callThrew = e; }
    ok('every way into the save layer is a safe no-op',
      callThrew === null && loaded === false, callThrew && String(callThrew));

    // Playable is the actual requirement, so fly one.
    let flyThrew = null, flown = null;
    try {
      flown = hostile.flyLeg({
        seed: 77, dtMode: 'fuzz', runs: 1, hullMax: 999,
        hold: D.START.hold, gunLevel: 2
      });
    } catch (e) { flyThrew = e; }
    ok('a whole leg can still be flown', flyThrew === null && flown && !flown.crashed,
      flyThrew ? String(flyThrew) : flown);
    ok('and it still mined ore', flown &&
      hostile.S.ore.ferrite + hostile.S.ore.cobalt + hostile.S.ore.aetherite > 0,
      flown && hostile.S.ore);
  }
  storageThrows = false;
}

/* ============================================================
   VERDICT
   ============================================================ */

console.log('');
if (failures === 0) {
  console.log('SAVE SYSTEM OK');
} else {
  console.log(`SAVE SYSTEM FAILED, ${failures} assertion${failures === 1 ? '' : 's'}`);
}
process.exit(failures ? 1 : 0);
