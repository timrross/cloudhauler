/**
 * The flight HUD: wave bar, hull and hold dials, ore manifest.
 *
 * Reads state, writes DOM. Called once per frame during flight, so it must
 * stay cheap: it only touches nodes whose value actually changed.
 */

import { ORE_KEYS } from '../data.js';
import { S, oreTotal } from '../state.js';
import { $ } from './screens.js';

/** Last written values, so we can skip no-op DOM writes. */
const last = {
  hull: -1, hold: -1, ore: {}, wavelab: '', waveval: '', wavefill: -1, legfill: -1, calm: null
};

/**
 * @param {{t:number,len:number,wave:number,maxWaves:number,active:boolean,alive:number,total:number,countdown:number,gap:number}|null} leg
 */
export function syncHUD(leg) {
  /* ---------- gauges ---------- */
  const hullFrac = S.hullMax > 0 ? S.hull / S.hullMax : 0;
  const hullRounded = Math.round(S.hull);
  if (hullRounded !== last.hull) {
    last.hull = hullRounded;
    $('hullneedle').style.transform = 'rotate(' + (-120 + hullFrac * 240) + 'deg)';
    $('hullnum').textContent = hullRounded;
    $('hullgauge').classList.toggle('warn', hullFrac <= 0.35);
    $('hullgauge').classList.toggle('critical', hullFrac <= 0.15);
  }

  const total = oreTotal();
  const holdFrac = S.hold > 0 ? total / S.hold : 0;
  if (total !== last.hold) {
    last.hold = total;
    $('holdneedle').style.transform = 'rotate(' + (-120 + Math.min(1, holdFrac) * 240) + 'deg)';
    $('holdnum').textContent = total + '/' + S.hold;
    $('holdgauge').classList.toggle('warn', holdFrac >= 1);
  }

  for (let i = 0; i < ORE_KEYS.length; i++) {
    const k = ORE_KEYS[i];
    if (S.ore[k] !== last.ore[k]) {
      last.ore[k] = S.ore[k];
      $('c_' + k).textContent = S.ore[k];
    }
  }

  if (!leg) return;

  /* ---------- wave bar ---------- */
  let lab, val, fill, calm;
  if (leg.active) {
    calm = false;
    lab = 'WAVE ' + leg.wave + ' — HOSTILES';
    val = leg.alive + ' LEFT';
    fill = leg.total > 0 ? (leg.alive / leg.total) * 100 : 0;
  } else if (leg.wave >= leg.maxWaves) {
    calm = true;
    lab = 'CLEAR SKIES';
    val = 'RUN IT IN';
    fill = 0;
  } else {
    calm = true;
    lab = 'NEXT WAVE IN';
    val = Math.ceil(Math.max(0, leg.countdown)) + 's';
    fill = (1 - leg.countdown / leg.gap) * 100;
  }

  if (lab !== last.wavelab) { last.wavelab = lab; $('wavelab').textContent = lab; }
  if (val !== last.waveval) { last.waveval = val; $('waveval').textContent = val; }
  if (Math.abs(fill - last.wavefill) > 0.5) {
    last.wavefill = fill;
    $('wavefill').style.width = Math.max(0, Math.min(100, fill)) + '%';
  }
  if (calm !== last.calm) {
    last.calm = calm;
    $('wavetrack').classList.toggle('calm', calm);
  }

  const legPct = Math.min(100, (leg.t / leg.len) * 100);
  if (Math.abs(legPct - last.legfill) > 0.3) {
    last.legfill = legPct;
    $('legfill').style.width = legPct + '%';
  }
}

/** Force the next sync to write everything. Call when a leg starts. */
export function resetHUD() {
  last.hull = -1;
  last.hold = -1;
  last.ore = {};
  last.wavelab = '';
  last.waveval = '';
  last.wavefill = -1;
  last.legfill = -1;
  last.calm = null;
}
