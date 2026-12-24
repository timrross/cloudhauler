/**
 * The arrival ledger.
 *
 * Shown after every leg, delivered or aborted. The ledger is the payoff beat,
 * so it names what happened in plain words a ten year old can read at a glance.
 *
 * When the ship actually made it, the dock is right there behind the glass, so
 * the screen lifts its own backdrop off the top of the view and lets the player
 * see the place they flew to. After a wreck or a tow she is back at the dock she
 * left, which is nothing to look at, and the screen keeps its solid plate.
 */

import { STARS, STATIONS } from '../data.js';
import { S } from '../state.js';
import { on } from '../bus.js';
import { starMarks } from './marks.js';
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

/** What was signed for on the way in, and the star it earned. Both are this trip's only. */
let signed = 0, star = null;
on('leg:start', () => { signed = 0; star = null; });
on('deliver', () => { signed++; });
on('dock:star', p => { star = p; });

/**
 * @param {{crashed:boolean, rows:Array<[string,string]>, delivered:boolean,
 *   towed:boolean, station:string, fresh:boolean, oreAboard:number}} result `station` is
 *   where she is moored now, and `fresh` that she had never been there before
 */
export function renderArrival(result) {
  const at = result.station.toUpperCase();
  // Never dressed as a new dock found if she was dragged there.
  const fresh = result.fresh && !result.crashed;
  $('a_eyebrow').textContent = (result.crashed ? 'BACK AT ' : 'MOORED AT ') + at;

  if (result.towed) {
    // Not a wreck, and it must not be dressed as one. Everything came home.
    $('a_title').textContent = 'TOWED IN';
  } else if (result.crashed) {
    $('a_title').textContent = 'LIMPED HOME';
  } else if (result.delivered) {
    $('a_title').textContent = signed > 1 ? signed + ' JOBS PAID' : 'CARGO SIGNED FOR';
  } else if (fresh) {
    $('a_title').textContent = 'A NEW DOCK';
  } else {
    /*
     * EMPTY MEANS EMPTY. Missing the contract crate is not the same as coming
     * home with nothing, and calling both of them ARRIVED EMPTY put that
     * headline directly above a ledger reading "Ore in the hold 24 / 24".
     * A child who has just filled the hold has not arrived empty and should
     * not be told they have.
     */
    $('a_title').textContent = result.oreAboard > 0 ? 'ORE ABOARD' : 'ARRIVED EMPTY';
  }

  const lines = result.rows.map(
    r => '<div class="ledger"><span>' + r[0] + '</span><span>' + r[1] + '</span></div>'
  );
  // Two at once is a trip that was planned, so it gets its sum, under the
  // deliveries it is the sum of. They are always the first lines there are.
  if (signed > 1) lines.splice(signed, 0, '<div class="ledger sum"><span>All together</span><span>+' + result.pay + ' scrip</span></div>');
  $('a_ledger').innerHTML = lines.join('');

  // The very first money she makes is what the training was for, and this says
  // so in the ledger itself. A card over the top of it hid the pay.
  $('a_first').hidden = !signed || S.runs !== signed;
  renderFresh(fresh);
  renderStar(result.delivered);
  dressScreen(!result.crashed && isMoored());
  show('s_arrival');
}

/**
 * The first time she ties up somewhere is worth a small fuss: the name of the
 * place, and a lamp lit for it in a row with one for every dock there is.
 * @param {boolean} fresh
 */
function renderFresh(fresh) {
  const box = $('a_fresh');
  box.hidden = !fresh;
  if (!fresh) return;
  const been = S.visited.length, left = STATIONS.length - been;
  box.innerHTML = '<b>FIRST TIME AT ' + S.at.toUpperCase() + '</b><div class="freshpips" aria-hidden="true">'
    + STATIONS.map((n, i) => '<i class="' + (i < been - 1 ? 'been' : i < been ? 'now' : '') + '"></i>').join('')
    + '</div><small>' + (left
      ? been + ' of ' + STATIONS.length + ' docks on your chart. ' + left + ' still to find.'
      : 'That is every dock on the planet. Well flown.') + '</small>';
}

/** A dock that has got to know her says so, and says what it is worth. @param {boolean} delivered */
function renderStar(delivered) {
  const box = $('a_star');
  box.hidden = !delivered || !star;
  if (box.hidden) return;
  box.innerHTML = '<b>' + starMarks(star.stars) + '</b><small>'
    + (star.stars < STARS.at.length ? star.station + ' knows you' : star.station + ' knows you as well as any dock can')
    + ' now, and pays you ' + Math.round(star.stars * STARS.pays * 100) + '% more.</small>';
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
