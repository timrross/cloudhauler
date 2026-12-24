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

import { ORE, ORE_KEYS, GOOD_NAME, RECIPES, UPGRADES, GUN, BEAM } from '../data.js';
import { S, oreTotal } from '../state.js';
import {
  sanitiseState, canCraft, craft, missingFor,
  takeJob, returnJob, canReturnJob, missionShortfall,
  sellPrice, sellPriceFresh, sellableCount, sellGood, cratesSoldThisVisit,
  buy, upgradeCost, upgradeUseful, fullyKitted
} from '../economy.js';
import { saveAvailable, saveGame } from '../save.js';
import { deliverHere } from '../flight/leg.js';
import { on } from '../bus.js';
import { createChart, farText } from './chart.js';
import { $ } from './screens.js';

/** Set by main so the deck can start a leg. @type {Function} */
let castOffHandler = null;

/** @param {Function} fn */
export function setCastOffHandler(fn) { castOffHandler = fn; }

/** Built the first time the deck is drawn. @type {{draw:Function}|null} */
let chart = null;

/** What was last signed for on this deck, until she casts off. */
let paid = null;
on('leg:start', () => { paid = null; });

export function renderDock() {
  // The deck is the one screen every path leads back to, so it is the right
  // place to heal anything a save or a rounding error left dirty.
  sanitiseState();

  const key = focusKey();

  $('d_scrip').textContent = S.scrip + ' scrip';
  $('d_eyebrow').textContent = 'MOORED AT ' + S.at.toUpperCase();

  if (!chart) chart = createChart($('d_chart'), renderDock);
  chart.draw();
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

/* ---------- hold ---------- */

function renderHold() {
  let h = '';
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const k = ORE_KEYS[i];
    h += '<div class="ledger"><span><span class="dot" style="background:' + ORE[k].ui + '"></span>'
      + ORE[k].name + '</span><span>' + S.ore[k] + '</span></div>';
  }
  for (let i = 0; i < RECIPES.length; i++) {
    const id = RECIPES[i].id;
    if (S.goods[id] > 0) {
      h += '<div class="ledger"><span>' + GOOD_NAME[id] + '</span><span>×' + S.goods[id] + '</span></div>';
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
    const wanted = S.mission && S.mission.good === rec.id ? missionShortfall() : 0;
    const spare = sellableCount(rec.id);

    // The contract's crate is marked the same way the accepted job is, so the
    // thing to make is the same colour wherever the eye lands.
    const row = el('div', 'item' + (wanted > 0 ? ' accepted' : ''));

    const info = el('div');
    // Let the description take the slack so the buttons sit together on the
    // right rather than being spread across the row.
    info.style.flex = '1';

    let html = '<div class="t">' + rec.name
      + ' <span class="tally">×' + S.goods[rec.id] + '</span></div>'
      + '<div class="d">' + costLine(rec) + '. Pays ' + rec.basePay
      + ' scrip, spares fetch ' + sellPriceFresh(rec.id) + '.</div>';

    if (wanted > 0) {
      html += '<div class="d" style="color:var(--glass)">The contract wants '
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
 * "3 ferrite and 1 cobalt"
 * @param {{cost:Record<string,number>}} rec
 * @returns {string}
 */
function costLine(rec) {
  const parts = [];
  for (const k in rec.cost) parts.push(rec.cost[k] + ' ' + oreName(k));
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

  if (paid) {
    const note = el('div', 'paidnote');
    note.setAttribute('role', 'status');
    note.textContent = 'Signed for. ' + paid.station + ' paid you ' + paid.pay + ' scrip for '
      + paid.qty + ' × ' + GOOD_NAME[paid.good] + '.';
    root.appendChild(note);
  }

  if (S.mission) {
    const m = S.mission;
    const have = S.goods[m.good];
    const ready = have >= m.qty;
    // Already where the crates are wanted, so this is a counter and not a trip.
    const here = m.station === S.at;

    const row = el('div', 'item accepted' + (ready ? ' ready' : ''));
    row.innerHTML = '<div><div class="t">ACCEPTED. ' + m.qty + ' × ' + GOOD_NAME[m.good] + '</div>'
      + '<div class="d">' + (here ? 'This is the dock that wants it' : 'Bound for ' + m.station + ', ' + farText(m.station))
      + '. In the hold: ' + have + ' of ' + m.qty
      + (ready ? (here ? '. Ready to hand over.' : '. Ready to fly.') : '. Make ' + missionShortfall() + ' more.') + '</div></div>'
      + '<div class="price">' + m.pay + '</div>';
    root.appendChild(row);

    if (ready && here) {
      const hand = el('button', 'btn handover');
      hand.type = 'button';
      hand.dataset.focus = 'handover';
      hand.textContent = 'HAND IT OVER FOR ' + m.pay + ' SCRIP';
      hand.addEventListener('click', () => {
        const done = deliverHere();
        if (!done) return;
        paid = done;
        saveGame();
        renderDock();
      });
      root.appendChild(hand);
      return;
    }

    if (!here && S.course !== m.station) {
      const astray = el('div', 'sub');
      astray.textContent = S.course
        ? 'You are steering for ' + S.course + ' first. The contract will wait.'
        : 'You have no course set. The contract will wait.';
      root.appendChild(astray);
    }

    if (!ready) {
      const hint = el('div', 'sub');
      hint.textContent = here
        ? 'Make it in the workshop and hand it over right here. Short of ore? Cast off, mine some and come back.'
        : 'Cast off anyway if you like. She carries a workshop, so you can mine on the way and make it in the air.';
      root.appendChild(hint);
    }

    const canBack = canReturnJob();
    if (!canBack) {
      const why = el('div', 'sub');
      why.textContent = 'You have crates aboard for this one, so it is yours now.';
      root.appendChild(why);
    }

    const back = el('button', 'quiet');
    back.type = 'button';
    back.dataset.focus = 'back';
    back.textContent = 'HAND THE CONTRACT BACK';
    back.disabled = !canBack;
    back.addEventListener('click', () => { if (returnJob()) renderDock(); });
    root.appendChild(back);
    return;
  }

  for (let i = 0; i < S.jobs.length; i++) {
    const job = S.jobs[i];
    const row = el('div', 'item');

    const info = el('div');
    info.style.flex = '1';
    info.innerHTML = '<div class="t">' + job.qty + ' × ' + GOOD_NAME[job.good] + '</div>'
      + '<div class="d">Deliver to ' + job.station + ', ' + farText(job.station) + '. ' + jobOreLine(job) + '</div>';
    row.appendChild(info);

    const btn = el('button', 'btn mini');
    btn.type = 'button';
    btn.dataset.focus = 'job:' + i;
    btn.textContent = 'TAKE · ' + job.pay;
    btn.addEventListener('click', () => { if (takeJob(i)) renderDock(); });
    row.appendChild(btn);
    root.appendChild(row);
  }
}

/**
 * What the whole contract will cost in ore, counting anything already crated.
 * @param {{good:string, qty:number}} job
 * @returns {string}
 */
function jobOreLine(job) {
  const rec = RECIPES.find(r => r.id === job.good);
  if (!rec) return '';
  const owed = Math.max(0, job.qty - (S.goods[job.good] || 0));
  if (owed === 0) return 'Already crated and ready.';
  const parts = [];
  for (const k in rec.cost) parts.push((rec.cost[k] * owed) + ' ' + oreName(k));
  return 'Takes ' + joinWords(parts) + '.';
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
  btn.textContent = S.course
    ? 'CAST OFF FOR ' + S.course.toUpperCase()
    : 'CAST OFF AND EXPLORE';
  btn.onclick = () => { if (castOffHandler) castOffHandler(); };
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
