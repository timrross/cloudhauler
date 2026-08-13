/**
 * The deck. Hold summary, workshop, job board, engineering.
 *
 * The deck is a place, not a menu. Copy is short, concrete and in the world's
 * voice, and every control keeps a visible keyboard focus ring.
 *
 * Buttons are wired with addEventListener rather than inline onclick, so that
 * nothing has to live on `window`.
 */

import { ORE, ORE_KEYS, GOOD_NAME, RECIPES } from '../data.js';
import { S, oreTotal } from '../state.js';
import { canCraft, craft, takeJob, buy, upgradeCost, upgradeUseful } from '../economy.js';
import { saveAvailable } from '../save.js';
import { $, show } from './screens.js';
import { emit } from '../bus.js';

/** Set by main so the deck can start a leg. @type {Function} */
let castOffHandler = null;

/** @param {Function} fn */
export function setCastOffHandler(fn) { castOffHandler = fn; }

export function renderDock() {
  $('d_scrip').textContent = S.scrip + ' scrip';

  renderHold();
  renderCraft();
  renderJobs();
  renderUpgrades();
  renderCastOff();
  renderSaveNote();
}

/* ---------- hold ---------- */

function renderHold() {
  let h = '';
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const k = ORE_KEYS[i];
    h += '<div class="ledger"><span><span class="dot" style="background:' + ORE[k].ui + '"></span>'
      + ORE[k].name + '</span><span>' + S.ore[k] + '</span></div>';
  }
  for (const g in S.goods) {
    if (S.goods[g] > 0) {
      h += '<div class="ledger"><span>' + GOOD_NAME[g] + '</span><span>×' + S.goods[g] + '</span></div>';
    }
  }
  h += '<div class="ledger"><span>Ore space used</span><span>' + oreTotal() + ' / ' + S.hold + '</span></div>';
  h += '<div class="ledger"><span>Hull</span><span>' + S.hull + ' / ' + S.hullMax + '</span></div>';
  $('d_hold').innerHTML = h;
}

/* ---------- workshop ---------- */

function renderCraft() {
  const root = $('d_craft');
  root.innerHTML = '';

  for (let i = 0; i < RECIPES.length; i++) {
    const rec = RECIPES[i];
    const parts = [];
    for (const ck in rec.cost) parts.push(rec.cost[ck] + ' ' + ORE[ck].name);
    const ok = canCraft(rec);

    const row = el('div', 'item');
    row.innerHTML = '<div><div class="t">' + rec.name
      + ' <span class="tally">×' + S.goods[rec.id] + '</span></div>'
      + '<div class="d">' + parts.join(' + ') + '</div></div>';

    const btn = el('button', 'btn mini' + (ok ? '' : ' ghost'));
    btn.textContent = 'MAKE';
    btn.disabled = !ok;
    btn.addEventListener('click', () => { if (craft(rec.id)) renderDock(); });
    row.appendChild(btn);
    root.appendChild(row);
  }
}

/* ---------- job board ---------- */

function renderJobs() {
  const root = $('d_jobs');
  root.innerHTML = '';

  if (S.mission) {
    const m = S.mission;
    const have = S.goods[m.good];
    const ready = have >= m.qty;
    const row = el('div', 'item accepted' + (ready ? ' ready' : ''));
    row.innerHTML = '<div><div class="t">ACCEPTED — ' + m.qty + ' × ' + GOOD_NAME[m.good] + '</div>'
      + '<div class="d">Bound for ' + m.station + ' · in the hold: ' + have + ' / ' + m.qty
      + (ready ? ' · ready to fly' : ' · make ' + (m.qty - have) + ' more') + '</div></div>'
      + '<div class="price">' + m.pay + '</div>';
    root.appendChild(row);
    return;
  }

  for (let i = 0; i < S.jobs.length; i++) {
    const job = S.jobs[i];
    const row = el('div', 'item');
    row.innerHTML = '<div><div class="t">' + job.qty + ' × ' + GOOD_NAME[job.good] + '</div>'
      + '<div class="d">Deliver to ' + job.station + '</div></div>';

    const btn = el('button', 'btn mini');
    btn.textContent = 'TAKE · ' + job.pay;
    btn.addEventListener('click', () => { if (takeJob(i)) renderDock(); });
    row.appendChild(btn);
    root.appendChild(row);
  }
}

/* ---------- engineering ---------- */

function renderUpgrades() {
  const root = $('d_upgrades');
  root.innerHTML = '';

  const ups = [
    ['repair', 'Patch the hull', 'Back to ' + S.hullMax + ' hull'],
    ['hold', 'Extend the hold', '+12 ore space, now ' + S.hold],
    ['gun', 'Tune the harvest gun', 'Level ' + S.gunLevel + ' of 3, fires faster'],
    ['plate', 'Bolt on plating', '+25 max hull']
  ];

  for (let i = 0; i < ups.length; i++) {
    const [key, title, desc] = ups[i];
    const cost = upgradeCost(key);
    const useful = upgradeUseful(key);
    const afford = S.scrip >= cost && useful;

    const row = el('div', 'item');
    row.innerHTML = '<div><div class="t">' + title + '</div><div class="d">' + desc + '</div></div>';

    const btn = el('button', 'btn mini' + (afford ? '' : ' ghost'));
    btn.textContent = useful ? String(cost) : 'MAXED';
    btn.disabled = !afford;
    btn.addEventListener('click', () => { if (buy(key)) renderDock(); });
    row.appendChild(btn);
    root.appendChild(row);
  }
}

/* ---------- cast off ---------- */

function renderCastOff() {
  const btn = $('d_castoff');
  btn.textContent = S.mission
    ? 'CAST OFF FOR ' + S.mission.station.toUpperCase()
    : 'TAKE A JOB TO CAST OFF';
  btn.disabled = !S.mission;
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
