/**
 * The little drawings that stand for things: a crate's picture, a dock's stars,
 * and what the rock round a dock is made of.
 *
 * The same picture is on the chart, the job board and the workshop, so that a
 * child learns it once and can then read the map without reading a word.
 */

import { ORE, ORE_KEYS, PLACES, STARS } from '../data.js';

/** Drawn round zero, about sixteen across, in the colour of whatever holds them. */
const GOODS = {
  // A hand wheel.
  valve: '<circle r="6" fill="none" stroke="currentColor" stroke-width="2"/>'
    + '<path d="M-6 0H6M0 -6V6" stroke="currentColor" stroke-width="1.6"/><circle r="2.1" fill="currentColor"/>',
  // A lamp, lit, with its coil inside it.
  coil: '<circle cy="-1.8" r="5" fill="none" stroke="currentColor" stroke-width="1.8"/>'
    + '<path d="M-2.4 -1L-0.9 -3.6L0.9 -1L2.4 -3.6" fill="none" stroke="currentColor" stroke-width="1.3"/>'
    + '<path d="M-2.8 4.2H2.8M-1.9 6.8H1.9" stroke="currentColor" stroke-width="1.8"/>',
  // A weight with a ring to lift it by.
  ballast: '<path d="M-3.8 -1.6H3.8L6.4 7H-6.4Z" fill="currentColor"/>'
    + '<circle cy="-4.3" r="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/>'
};

/** A crate's picture, to put inside a drawing. @param {string} id recipe id */
export function goodShape(id) { return GOODS[id] || ''; }

/** The same, to put in a line of words. @param {string} id recipe id */
export function goodMark(id) {
  return '<svg class="gmark" viewBox="-8 -8 16 16" width="16" height="16" aria-hidden="true">' + goodShape(id) + '</svg>';
}

/** Stars won, and the ones still to win. @param {number} n */
export function starMarks(n) {
  let s = '<span class="stars" role="img" aria-label="' + n + ' of ' + STARS.at.length + ' stars">';
  for (let i = 0; i < STARS.at.length; i++) s += i < n ? '\u2605' : '<i>\u2606</i>';
  return s + '</span>';
}

/** @param {string} k ore key */
export function oreDot(k) {
  return '<span class="dot" style="background:' + (ORE[k] ? ORE[k].ui : '#888') + '"></span>';
}

/** The rock round a dock, as ten lumps in the colours they would be. @param {string} name */
export function oreLumps(name) {
  const ore = PLACES[name].ore;
  let s = '<span class="lumps" aria-hidden="true">';
  for (let k = 0; k < ore.length; k++) for (let i = 0; i < ore[k]; i++) s += '<i style="background:' + ORE[ORE_KEYS[k]].ui + '"></i>';
  return s + '</span>';
}
