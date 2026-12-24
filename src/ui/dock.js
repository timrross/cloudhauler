/**
 * The deck. The chart, hold summary, workshop, job board, engineering.
 *
 * The deck is a place, not a menu. Copy is short, concrete and in the world's
 * voice, and every control keeps a visible keyboard focus ring.
 *
 * The reader is ten. Nothing here is allowed to be a greyed out button with no
 * explanation: if a thing cannot be done, the deck says what is missing and how
 * much of it. Numbers are always shown next to the thing they price, with their
 * unit.
 *
 * Spec section 5 bug 8: this still rebuilds each card with innerHTML on every
 * interaction. That is cheap enough at this size, but it destroys focus, so
 * every control carries a `data-focus` key and `renderDock` puts the keyboard
 * back where it was. Without that, tabbing to MAKE and pressing enter drops
 * focus to the body, which is unusable without a mouse.
 *
 * Buttons are wired with addEventListener rather than inline onclick, so that
 * nothing has to live on `window`.
 */

import { ORE, ORE_KEYS, GOOD_NAME, RECIPES, JOBS, LEG, STARS, STATIONS, UPGRADES, GUN, BEAM, CLICK_GUARD_SEC } from '../data.js';
import { S, oreTotal } from '../state.js';
import {
  sanitiseState, canCraft, craft, missingFor,
  takeJob, returnJob, missionShortfall, jobFit, stopAfter, starsAt,
  sellPrice, sellableCount, sellGood, cratesSoldThisVisit, betterElsewhere,
  buy, upgradeCost, upgradeUseful, fullyKitted
} from '../economy.js';
import { saveAvailable, saveGame } from '../save.js';
import { deliverHere } from '../flight/leg.js';
import { on } from '../bus.js';
import { wantedAt, countryBetween } from '../flight/places.js';
import { createChart, farText, timeText } from './chart.js';
import { goodMark, oreDot } from './marks.js';
import { $ } from './screens.js';

/** Set by main so the deck can start a leg. @type {Function} */
let castOffHandler = null;

/** @param {Function} fn */
export function setCastOffHandler(fn) { castOffHandler = fn; }

/** Built the first time the deck is drawn. @type {{draw:Function, look:Function}|null} */
let chart = null;

/** What was last signed for on this deck, until she casts off. */
let paid = [];
/** The star that dock gave her for it, if it did. @type {{station:string, stars:number}|null} */
let star = null;
on('leg:start', () => { paid = []; star = null; });
on('dock:star', p => { star = p; });
/** When this deck came up, for the guard on cast off. See CLICK_GUARD_SEC. */
let shownAt = 0;
// A deck come back to is read from the top.
on('mode', p => {
  if (p.to !== 'dock') return;
  shownAt = performance.now();
  $('d_scroll').scrollTop = 0;
});

export function renderDock() {
  // The deck is the one screen every path leads back to, so it is the right
  // place to heal anything a save or a rounding error left dirty.
  sanitiseState();

  const key = focusKey();

  $('d_scrip').textContent = S.scrip + ' scrip';
  $('d_eyebrow').textContent = 'MOORED AT ' + S.at.toUpperCase();

  if (!chart) chart = createChart($('d_chart'), renderDock);
  chart.look(null);
  chart.draw();
  renderFound();
  renderHold();
  renderCraft();
  renderJobs();
  renderUpgrades();
  renderCastOff();
  renderSaveNote();

  if (key) restoreFocus(key);
}

/* ---------- keyboard focus across a rebuild ---------- */

/** @returns {string|null} the focus key of whatever the player was on */
function focusKey() {
  const root = $('s_dock');
  const active = document.activeElement;
  if (!root || !active || !root.contains(active) || !active.dataset) return null;
  return active.dataset.focus || null;
}

/**
 * Put the keyboard back on the control the player used.
 *
 * If that control has gone, which happens when the last spare crate is sold and
 * its SELL button disappears, land on the nearest control in the same group so
 * the player is not thrown back to the top of the deck.
 * @param {string} key
 */
function restoreFocus(key) {
  const root = $('s_dock');
  if (!root) return;

  const all = Array.prototype.slice.call(root.querySelectorAll('[data-focus]'));
  if (!all.length) return;

  let i = all.findIndex(n => n.dataset.focus === key);
  if (i < 0) {
    const group = key.split(':')[0];
    i = all.findIndex(n => n.dataset.focus.split(':')[0] === group);
  }
  if (i < 0) return;

  for (let j = i; j < all.length; j++) if (!all[j].disabled) { all[j].focus(); return; }
  for (let j = i - 1; j >= 0; j--) if (!all[j].disabled) { all[j].focus(); return; }
}

/* ---------- how much of the planet knows her ---------- */

function renderFound() {
  const all = STATIONS.length * STARS.at.length;
  const won = STATIONS.reduce((n, name) => n + starsAt(name), 0);
  $('d_found').innerHTML = won === all
    ? 'Every dock on the planet knows you. Well flown.'
    : 'Pick any dock. Found <b>' + S.visited.length + ' of ' + STATIONS.length + '</b>, stars <b>' + won + ' of ' + all + '</b>.';
}

/* ---------- hold ---------- */

function renderHold() {
  let h = '';
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const k = ORE_KEYS[i];
    h += '<div class="ledger"><span>' + oreDot(k) + ORE[k].name + '</span><span>' + S.ore[k] + '</span></div>';
  }
  for (let i = 0; i < RECIPES.length; i++) {
    const id = RECIPES[i].id;
    if (S.goods[id] > 0) {
      h += '<div class="ledger"><span>' + goodMark(id) + GOOD_NAME[id] + '</span><span>×' + S.goods[id] + '</span></div>';
    }
  }
  h += '<div class="ledger"><span>Ore space used</span><span>' + oreTotal() + ' / ' + S.hold + '</span></div>';
  // The hold measures raw ore only. Crating it up is what buys space back,
  // which is the single most useful thing a new player can learn.
  h += '<div class="ledger"><span>Crated goods</span><span>ride free, no ore space</span></div>';
  h += '<div class="ledger"><span>Hull</span><span>' + S.hull + ' / ' + S.hullMax + '</span></div>';
  $('d_hold').innerHTML = h;
}

/* ---------- workshop ---------- */

function renderCraft() {
  const root = $('d_craft');
  root.innerHTML = '';

  if (cratesSoldThisVisit() > 0) {
    const glut = el('div', 'sub');
    glut.textContent = 'This dock is filling up. Each spare crate you sell fetches a little less.';
    root.appendChild(glut);
  }

  for (let i = 0; i < RECIPES.length; i++) {
    const rec = RECIPES[i];
    const ok = canCraft(rec);
    const short = missingFor(rec);
    const wanted = missionShortfall(rec.id);
    const spare = sellableCount(rec.id);

    // The contract's crate is marked the same way the accepted job is, so the
    // thing to make is the same colour wherever the eye lands.
    const row = el('div', 'item' + (wanted > 0 ? ' accepted' : ''));

    const info = el('div');
    // Let the description take the slack so the buttons sit together on the
    // right rather than being spread across the row.
    info.style.flex = '1';

    let html = '<div class="t">' + goodMark(rec.id) + rec.name
      + ' <span class="tally">×' + S.goods[rec.id] + '</span>'
      + (wantedAt(S.at).indexOf(rec.id) >= 0 ? '<span class="ctag want">WANTED HERE</span>' : '') + '</div>'
      + '<div class="d">Takes ' + costLine(rec.cost) + '.</div>'
      + '<div class="d">' + sellLine(rec.id) + '</div>';

    if (wanted > 0) {
      html += '<div class="d" style="color:var(--glass)">Your contracts want '
        + wanted + ' more.</div>';
    }
    if (short.length) {
      html += '<div class="d" style="color:var(--sulphur)">' + shortLine(short) + '</div>';
    }
    info.innerHTML = html;
    row.appendChild(info);

    const make = el('button', 'btn mini' + (ok ? '' : ' ghost'));
    make.type = 'button';
    make.dataset.focus = 'craft:' + rec.id;
    make.textContent = 'MAKE';
    make.disabled = !ok;
    make.addEventListener('click', () => { if (craft(rec.id)) renderDock(); });
    row.appendChild(make);

    // Only offered when there is genuinely something spare. Whatever the
    // contract needs is held back by the economy, not by this button, and the
    // contract cannot be handed back while its crates are aboard.
    if (spare >= 1) {
      const sell = el('button', 'btn mini ghost');
      sell.type = 'button';
      sell.dataset.focus = 'sell:' + rec.id;
      sell.textContent = 'SELL ' + sellPrice(rec.id);
      sell.addEventListener('click', () => { if (sellGood(rec.id)) renderDock(); });
      row.appendChild(sell);
    }

    root.appendChild(row);
  }
}

/**
 * "A spare sells for 28 here. Low Hollow gives 47."
 * The second half only when it is worth holding on to the crate for.
 * @param {string} id recipe id
 */
function sellLine(id) {
  const there = betterElsewhere(id);
  return 'A spare sells for ' + sellPrice(id) + ' here.'
    + (there ? ' <b class="tip">' + (there.price ? there.station + ' gives ' + there.price : 'They say ' + there.station + ' wants these') + '.</b>' : '');
}

/**
 * "3 ferrite and 1 cobalt", with the colours of the rocks they come out of.
 * @param {Record<string,number>} cost
 * @param {number} [times] for this many of them
 * @returns {string}
 */
function costLine(cost, times = 1) {
  const parts = [];
  for (const k in cost) parts.push('<span class="cost">' + oreDot(k) + cost[k] * times + ' ' + oreName(k) + '</span>');
  return joinWords(parts);
}

/**
 * "Need 2 more ferrite."
 * @param {Array<{ore:string, need:number, known:boolean}>} short
 * @returns {string}
 */
function shortLine(short) {
  const parts = short.map(s => s.need + ' more ' + oreName(s.ore));
  return 'Need ' + joinWords(parts) + '.';
}

/** An ore the ship does not mine still gets named, never silently hidden. */
function oreName(k) {
  return ORE[k] ? ORE[k].name.toLowerCase() : k;
}

/** @param {string[]} parts @returns {string} */
function joinWords(parts) {
  if (parts.length < 2) return parts[0] || '';
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

/* ---------- job board ---------- */

function renderJobs() {
  const root = $('d_jobs');
  root.innerHTML = '';

  if (paid.length) {
    const note = el('div', 'paidnote');
    note.setAttribute('role', 'status');
    note.textContent = 'Signed for. ' + paid[0].station + ' paid you '
      + paid.reduce((n, m) => n + m.pay, 0) + ' scrip for '
      + joinWords(paid.map(m => m.qty + ' × ' + GOOD_NAME[m.good])) + '.'
      + (star ? ' It gave you a star, and will pay you a little more from now on.' : '');
    root.appendChild(note);
  }

  // What can be handed over right now, as one button for the lot.
  let due = 0;
  for (let i = 0; i < S.missions.length; i++) {
    const m = S.missions[i];
    const have = Math.min(m.qty, S.goods[m.good]);
    const ready = have >= m.qty;
    // Already where the crates are wanted, so this is a counter and not a trip.
    const here = m.station === S.at;
    if (ready && here) due += m.pay;

    const row = el('div', 'item accepted' + (ready ? ' ready' : ''));
    const info = el('div');
    info.style.flex = '1';
    info.innerHTML = '<div class="t">' + goodMark(m.good) + 'YOURS. ' + m.qty + ' × ' + GOOD_NAME[m.good] + '</div>'
      + '<div class="d">' + (here ? 'This is the dock that wants it' : 'Bound for <b>' + m.station + '</b>, ' + farText(m.station))
      + '. ' + (ready ? 'Crated and aboard.' : have + ' of ' + m.qty + ' made.')
      + '<span class="worth"> Pays ' + m.pay + '.</span></div>';
    row.appendChild(info);

    const back = el('button', 'quiet');
    back.type = 'button';
    back.dataset.focus = 'back:' + i;
    back.textContent = 'HAND BACK';
    back.addEventListener('click', () => { paid = []; star = null; if (returnJob(i)) renderDock(); });
    row.appendChild(back);
    if (!here) lights(row, m.station);
    root.appendChild(row);
  }

  if (due > 0) {
    const hand = el('button', 'btn handover');
    hand.type = 'button';
    hand.dataset.focus = 'handover';
    hand.textContent = 'HAND IT OVER FOR ' + due + ' SCRIP';
    hand.addEventListener('click', () => {
      star = null;
      const done = deliverHere();
      if (!done.length) return;
      paid = done;
      saveGame();
      renderDock();
    });
    root.appendChild(hand);
  }

  const full = S.missions.length >= JOBS.carry;
  if (S.missions.length) {
    const more = el('div', 'sub room');
    more.textContent = full
      ? 'That is all the contracts one ship can hold. Fly some of them.'
      : 'Room for ' + (JOBS.carry - S.missions.length) + ' more. Look for one that is on your way.';
    root.appendChild(more);
  }

  for (let i = 0; i < S.jobs.length; i++) {
    const job = S.jobs[i];
    const fit = full ? null : jobFit(job.station);
    const row = el('div', 'item' + (fit ? ' fits' : ''));

    const info = el('div');
    info.style.flex = '1';
    info.innerHTML = '<div class="t">' + goodMark(job.good) + job.qty + ' × ' + GOOD_NAME[job.good] + '</div>'
      + '<div class="d">Deliver to <b>' + job.station + '</b>, ' + farText(job.station) + '. ' + jobOreLine(job) + '</div>'
      + riskLine(job.station)
      + (fit ? '<div class="d fit">' + fitLine(fit) + '</div>' : '');
    row.appendChild(info);
    lights(row, job.station);

    const btn = el('button', 'btn mini');
    btn.type = 'button';
    btn.dataset.focus = 'job:' + i;
    btn.textContent = 'TAKE · ' + job.pay;
    btn.disabled = full;
    btn.addEventListener('click', () => { paid = []; star = null; if (takeJob(i)) renderDock(); });
    row.appendChild(btn);
    root.appendChild(row);
  }
}

/**
 * Light a dock on the chart while the mouse or the keyboard is on the job for
 * it, so that where two jobs lie from each other can be seen and not worked out.
 * @param {HTMLElement} row @param {string} station
 */
function lights(row, station) {
  row.addEventListener('pointerenter', () => chart.look(station));
  row.addEventListener('pointerleave', () => chart.look(null));
  row.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) chart.look(station); });
  row.addEventListener('focusout', () => chart.look(null));
}

/** Which drifter country the straight way there crosses, and that the pay allows for it. */
function riskLine(station) {
  const country = countryBetween(S.at, station);
  return country ? '<div class="d risk">Straight through ' + country + ', so it pays ' + JOBS.risk + ' more.</div>' : '';
}

/** "On the way to Stormhook. Adds 20 s." @param {{kind:string, by:string, extra:number}} fit */
function fitLine(fit) {
  if (fit.kind === 'same') return 'You are going there already.';
  return (fit.kind === 'before' ? 'On the way to ' : 'Just past ') + fit.by + '. Adds ' + timeText(fit.extra * LEG.forwardSpeed) + '.';
}

/**
 * What the whole contract will cost in ore, counting anything already crated.
 * @param {{good:string, qty:number}} job
 * @returns {string}
 */
function jobOreLine(job) {
  const rec = RECIPES.find(r => r.id === job.good);
  if (!rec) return '';
  // Crates that are spoken for already are no use to this one.
  const owed = Math.max(0, job.qty - sellableCount(job.good));
  if (owed === 0) return 'Already crated and ready.';
  return 'Takes ' + costLine(rec.cost, owed) + '.';
}

/* ---------- engineering ---------- */

function renderUpgrades() {
  const root = $('d_upgrades');
  root.innerHTML = '';

  const ups = [
    ['repair',
      'Patch the hull',
      'Back to ' + S.hullMax + ' hull',
      'Hull is sound',
      'SOUND'],
    ['hold',
      'Extend the hold',
      '+' + UPGRADES.hold.amount + ' ore space, now ' + S.hold + '. Worth most if you are not crating much in the air.',
      'Hold is as big as it goes, ' + S.hold,
      'FULL'],
    ['gun',
      'Tune the gun',
      'Level ' + S.gunLevel + ' of ' + GUN.maxLevel + ', fires faster',
      'Gun is tuned right up, level ' + S.gunLevel,
      'MAXED'],
    ['beam',
      'Tune the mining beam',
      'Level ' + S.beamLevel + ' of ' + BEAM.maxLevel + ', cuts ore loose faster',
      'Beam is tuned right up, level ' + S.beamLevel,
      'MAXED'],
    ['plate',
      'Bolt on plating',
      '+' + UPGRADES.plate.amount + ' max hull, now ' + S.hullMax,
      'Plating is as thick as it goes, ' + S.hullMax,
      'MAXED']
  ];

  for (let i = 0; i < ups.length; i++) {
    const [key, title, desc, doneDesc, doneLabel] = ups[i];
    const cost = upgradeCost(key);
    const useful = upgradeUseful(key);
    const afford = useful && S.scrip >= cost;

    const row = el('div', 'item');

    const info = el('div');
    info.style.flex = '1';
    info.innerHTML = '<div class="t">' + title + '</div>'
      + '<div class="d">' + (useful ? desc : doneDesc) + '</div>'
      + (useful && !afford
        ? '<div class="d" style="color:var(--sulphur)">Need ' + (cost - S.scrip) + ' more scrip.</div>'
        : '');
    row.appendChild(info);

    const btn = el('button', 'btn mini' + (afford ? '' : ' ghost'));
    btn.type = 'button';
    btn.dataset.focus = 'up:' + key;
    btn.textContent = useful ? String(cost) : doneLabel;
    btn.disabled = !afford;
    btn.addEventListener('click', () => { if (buy(key)) renderDock(); });
    row.appendChild(btn);
    root.appendChild(row);
  }

  if (fullyKitted()) {
    const done = el('div', 'sub');
    done.textContent = 'She is fully kitted. Nothing left to bolt on, so it is all contracts from here.';
    root.appendChild(done);
  }
}

/* ---------- cast off ---------- */

function renderCastOff() {
  const btn = $('d_castoff');
  btn.dataset.focus = 'castoff';
  const after = stopAfter();
  btn.textContent = S.course ? 'CAST OFF FOR ' + S.course.toUpperCase() : 'CAST OFF AND EXPLORE';
  if (after || S.byWind) {
    const then = el('small', 'then');
    then.textContent = [S.byWind && 'by the wind', after && 'then ' + after].filter(Boolean).join(', ');
    btn.appendChild(then);
  }
  btn.onclick = () => { if (castOffHandler && performance.now() - shownAt > CLICK_GUARD_SEC * 1000) castOffHandler(); };
}

/* ---------- the not saving note ---------- */

function renderSaveNote() {
  const note = $('d_savenote');
  if (!note) return;
  note.style.display = saveAvailable ? 'none' : 'block';
}

/* ---------- helpers ---------- */

function el(tag, cls) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
}
