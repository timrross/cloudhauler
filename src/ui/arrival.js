/**
 * The arrival ledger.
 *
 * Shown after every leg, delivered or aborted. The ledger is the payoff beat,
 * so it names what happened in plain words a ten year old can read at a glance.
 */

import { $, show } from './screens.js';

/**
 * @param {{crashed:boolean, rows:Array<[string,string]>, delivered:boolean, station:string|null}} result
 */
export function renderArrival(result) {
  if (result.crashed) {
    $('a_title').textContent = 'LIMPED HOME';
    $('a_eyebrow').textContent = 'EMERGENCY BALLAST DROP';
  } else {
    $('a_title').textContent = result.delivered ? 'CARGO SIGNED FOR' : 'ARRIVED EMPTY';
    $('a_eyebrow').textContent = 'MOORED AT ' + (result.station ? result.station.toUpperCase() : 'DOCK');
  }

  $('a_ledger').innerHTML = result.rows.map(
    r => '<div class="ledger"><span>' + r[0] + '</span><span>' + r[1] + '</span></div>'
  ).join('');

  show('s_arrival');
}
