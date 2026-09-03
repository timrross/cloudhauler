/**
 * The arrival ledger.
 *
 * Shown after every leg, delivered or aborted. The ledger is the payoff beat,
 * so it names what happened in plain words a ten year old can read at a glance.
 *
 * When the ship actually made it, the dock is right there behind the glass, so
 * the screen lifts its own backdrop off the top of the view and lets the player
 * see the place they flew to. On an aborted run there is nothing out there but
 * cloud, and the screen goes back to its solid plate.
 */

import { $, show } from './screens.js';
import { isMoored } from '../scene/station.js';

/**
 * The moored backdrop: clear at the top so the dock reads, solid lower down so
 * the ledger stays legible over it.
 */
const MOORED_BG =
  'linear-gradient(180deg,' +
  'rgba(8,10,11,0) 0%,' +
  'rgba(8,10,11,0.15) 26%,' +
  'rgba(8,10,11,0.72) 44%,' +
  'rgba(8,10,11,0.93) 58%)';

/**
 * @param {{crashed:boolean, rows:Array<[string,string]>, delivered:boolean, station:string|null}} result
 */
export function renderArrival(result) {
  const moored = 'MOORED AT ' + (result.station ? result.station.toUpperCase() : 'DOCK');

  if (result.turnedBack) {
    /*
     * Ran out of daylight. Not a wreck, and it must not be dressed as one:
     * the hold and the hull both came home, and the only thing lost is the
     * delivery.
     */
    $('a_title').textContent = 'TURNED BACK';
    $('a_eyebrow').textContent = 'NEVER REACHED '
      + (result.station ? result.station.toUpperCase() : 'THE BERTH');
  } else if (result.crashed) {
    $('a_title').textContent = 'LIMPED HOME';
    $('a_eyebrow').textContent = 'EMERGENCY BALLAST DROP';
  } else if (result.delivered) {
    $('a_title').textContent = 'CARGO SIGNED FOR';
    $('a_eyebrow').textContent = moored;
  } else {
    /*
     * EMPTY MEANS EMPTY. Missing the contract crate is not the same as coming
     * home with nothing, and calling both of them ARRIVED EMPTY put that
     * headline directly above a ledger reading "Ore in the hold 24 / 24".
     * A child who has just filled the hold has not arrived empty and should
     * not be told they have.
     */
    $('a_title').textContent = result.oreAboard > 0 ? 'ORE ABOARD' : 'ARRIVED EMPTY';
    $('a_eyebrow').textContent = moored;
  }

  $('a_ledger').innerHTML = result.rows.map(
    r => '<div class="ledger"><span>' + r[0] + '</span><span>' + r[1] + '</span></div>'
  ).join('');

  dressScreen(!result.crashed && isMoored());
  show('s_arrival');
}

/**
 * Open the view up, or put it back.
 *
 * Inline styles rather than a class, because the stylesheet belongs to another
 * module and this is the only screen that ever wants to be see through.
 * @param {boolean} moored
 */
function dressScreen(moored) {
  const el = $('s_arrival');
  if (!el) return;
  if (moored) {
    el.style.background = MOORED_BG;
    el.style.backdropFilter = 'none';
    el.style.webkitBackdropFilter = 'none';
    // Push the ledger down so the top third of the screen is all dock.
    el.style.paddingTop = '32vh';
  } else {
    el.style.background = '';
    el.style.backdropFilter = '';
    el.style.webkitBackdropFilter = '';
    el.style.paddingTop = '';
  }
}
