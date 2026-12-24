/**
 * Tiny synchronous event bus.
 *
 * This is the seam that lets audio, visual effects and gameplay evolve
 * independently. Gameplay code emits facts about what happened. It never
 * knows or cares who is listening.
 *
 * Rules:
 *  - Emitters describe the world, they do not request effects.
 *    emit('foe:die', ...) yes. emit('play:explosion') no.
 *  - Listeners must never throw. A broken listener must not stop the game.
 *  - Payloads are plain objects. Vector positions are cloned by the emitter
 *    when the listener might outlive the frame.
 *
 * @typedef {Object} BusEvents
 * See EVENTS below for the full catalogue.
 */

/** @type {Map<string, Function[]>} */
const listeners = new Map();

/**
 * Subscribe to an event.
 * @param {string} name
 * @param {Function} fn
 * @returns {Function} unsubscribe
 */
export function on(name, fn) {
  let list = listeners.get(name);
  if (!list) { list = []; listeners.set(name, list); }
  list.push(fn);
  return () => off(name, fn);
}

/**
 * Unsubscribe.
 * @param {string} name
 * @param {Function} fn
 */
export function off(name, fn) {
  const list = listeners.get(name);
  if (!list) return;
  const i = list.indexOf(fn);
  if (i >= 0) list.splice(i, 1);
}

/**
 * Emit an event. Never throws, whatever the listeners do.
 * @param {string} name
 * @param {Object} [payload]
 */
export function emit(name, payload) {
  const list = listeners.get(name);
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    try {
      list[i](payload || EMPTY);
    } catch (err) {
      // A listener must never be able to take the game down.
      if (typeof console !== 'undefined') console.error('bus listener failed on "' + name + '"', err);
    }
  }
}

const EMPTY = Object.freeze({});

/**
 * The event catalogue. Documented here so audio and effects can be built
 * against it without reading gameplay code.
 *
 * Lifecycle
 *   boot                {}                              once, after first frame is possible
 *   mode                { from, to }                    title | dock | flight | arrival
 *   leg:start           { mission, station }
 *   leg:end             { crashed, delivered, pay }
 *   dock:approach       { station }                      final run in, station is visible
 *   dock:moor           { station }                      mooring lines across
 *   dock:bump           { pos, hard, station }           she flew into the dock and was fended off,
 *                                                        `hard` 0 to 1 by how fast and how square
 *
 * Waves
 *   wave:warn           { wave }                         klaxon, a beat before they arrive
 *   wave:start          { wave, total, last, boss, raid }  raid: trap | rescue | barge, if she went to them
 *   wave:clear          { wave, last }
 *
 * Player
 *   gun:fire            { x, y, z, level, jammed }
 *
 *   ship:damage         { amount, hull, hullMax, frac, source, severity, system, pos }
 *                       The one event the visible battle damage is built on,
 *                       so this shape is a contract. Fields:
 *                         amount    hull points taken
 *                         hull      hull after the hit, never below zero
 *                         hullMax
 *                         frac      hull / hullMax after the hit, 0 to 1
 *                         source    rock | bolt | ram | grab | pressure
 *                         severity  graze | hit | heavy
 *                         system    engine | gun | null, knocked out by this hit
 *                         pos       THREE.Vector3 in world space, or null
 *
 *   ship:system         { system, down, seconds }
 *                       system: engine | gun. down true when it breaks, false
 *                       when the crew get it back. Engine trouble halves
 *                       steering, a jammed gun fires slowly. Always temporary,
 *                       never both at once, never carried off the leg.
 *
 *   ship:heal           { amount }                       full refit on the deck
 *   ship:patch          { amount, hull, hullMax, ore, cost, left }
 *                       ore beaten into the hull mid flight, from the
 *                       workshop. amount is plates put back, left is patch
 *                       kits still aboard this leg.
 *   ship:abort          { }                              hull hit zero
 *
 * Ore
 *   rock:mine           { ore, amount, pos }
 *   rock:near           { ore, pos }                     first chunk of the leg
 *                                                        lined up with the ship
 *   rock:crash          { ore, pos, damaged }            flew into a chunk.
 *                       damaged is false when it only clanged off, because a
 *                       strike inside the grace window costs nothing.
 *   hold:full           { ore, pos }
 *
 * Hostiles
 *   foe:spawn           { kind }                         kind: stinger | grabber | barge
 *   foe:hit             { kind, pos, hp, blocked }       blocked: hit a barge's
 *                                                        armour, no damage done
 *   foe:die             { kind, pos }
 *   foe:escape          { kind }
 *   barge:pod           { pos, left }                    one of a barge's engines
 *                       has been shot out, with `left` still running. The last
 *                       one is a foe:die instead.
 *   foe:aim             { kind, pos, seconds }         a stinger has begun its
 *                       wind up and will fire in `seconds`. The eye is already
 *                       lit. This is the warning that makes a bolt dodgeable,
 *                       so anything that helps a player notice it belongs here
 *   bolt:fire           { kind, pos }
 *   grabber:latch       { pos, seconds }                 on the hull, shootable,
 *                                                        seconds until it steals
 *   grabber:steal       { kind, amount, pos }            wind up completed.
 *                       kind: ore | good | nothing. Ore first, then the
 *                       cheapest crate that is NOT reserved by the accepted
 *                       contract, and if there is nothing it may carry off it
 *                       takes it out on the hull instead. A grabber can never
 *                       cost a player the contract they are flying.
 *   grabber:shakeoff    { pos }                          shot off before it took anything
 *
 * Things met on the way (flight/sights.js). kind: wreck | distress | lode | barge
 *   sight:near          { kind, pos }                    near enough to see what it is
 *   sight:take          { good, ore, amount, scrip, left, pos }
 *                       a wreck's crate is aboard. One of good, ore and scrip
 *                       is what was in it, and `left` is how many are adrift yet.
 *   sight:trap          { pos }                          there was somebody behind it
 *   sight:done          { kind, pay, pos }               nothing more to be had. pay is scrip, already paid.
 *   sight:hail          { from, words, pos }             another hauler, out of `from`, says something true
 *
 * The air she is in. Each is said once on the way in and once on the way out,
 * with a gap between the two levels, so none of them chatters on an edge. A leg
 * can end without the way out ever being said.
 *   wind:in, wind:out   { river }                        a river of wind has
 *                       hold of her, or has let go
 *   wind:off            { station }                      she was shown the way by
 *                       a wind, and this is where to leave it for the dock
 *   country:in          { name }                         into drifter country.
 *                       Straight from one to the next there is no way out
 *                       between them, only the next way in.
 *   country:out         { name }
 *   deep:in             { }                              low enough to creak,
 *                       and before anything is lost
 *   deep:out            { }
 *
 * Economy and UI
 *   ui:click            { }
 *   ui:deny             { action, reason, id, ore, need }
 *                       something was asked for and refused. action is
 *                       craft | sell | take | return | buy | patch. reason is
 *                       ore | scrip | full | busy | crated | spent | recipe |
 *                       mode | none. For ore, `ore` is the one that is short
 *                       and `need` is how many more of it. The UI picks the
 *                       words. See economy.js, which is the only emitter.
 *   ui:craft            { id, name, where }              a crate was made.
 *                       where: deck | flight
 *   ui:sell             { id, name, price }              spare crate sold at the buoy
 *   ui:job              { job }                          contract accepted
 *   ui:jobreturn        { job }                          contract handed back
 *   ui:buy              { what, cost }
 *   course:set          { station, flying }              she is steering for
 *                       somewhere else now. station is null for nowhere in
 *                       particular.
 *   chart:toggle        { open }                         the chart was opened
 *                       or shut over the flight, which is held still while it
 *                       is up. The card on the deck does not send this.
 *   workshop:toggle     { open }                         the workshop panel was
 *                       opened or shut, by E, by its chip, by Escape or by the
 *                       leg ending. A fact about the screen, not a request: to
 *                       open or shut it, call ui/workshop.js.
 *   deliver             { good, qty, pay, station }
 *   toast               { msg, tone }                    tone: info | good | bad
 *
 * Flight school
 *   tutorial:add        { lesson }                       another module teaching
 *                       something of its own. See ui/tutorial.js for the shape.
 *   tutorial:step       { id, where }                    an instruction went up
 *   tutorial:reward     { id }                           the player did the thing
 *   tutorial:done       { }                              training finished or skipped
 */
export const EVENTS = Object.freeze([
  'boot', 'mode',
  'leg:start', 'leg:end', 'dock:approach', 'dock:moor', 'dock:bump',
  'wave:warn', 'wave:start', 'wave:clear',
  'gun:fire', 'ship:damage', 'ship:system', 'ship:heal', 'ship:patch', 'ship:abort',
  'rock:mine', 'rock:near', 'rock:crash', 'hold:full', 'beam:start', 'beam:stop', 'rock:chip', 'rock:shatter',
  'foe:spawn', 'foe:hit', 'foe:die', 'foe:escape', 'foe:aim', 'bolt:fire',
  'grabber:latch', 'grabber:steal', 'grabber:shakeoff', 'barge:pod',
  'sight:near', 'sight:take', 'sight:trap', 'sight:done', 'sight:hail',
  'wind:in', 'wind:out', 'wind:off', 'country:in', 'country:out', 'deep:in', 'deep:out',
  'ui:click', 'ui:deny', 'ui:craft', 'ui:sell', 'ui:job', 'ui:jobreturn', 'ui:buy',
  'view:toggle', 'course:set', 'chart:toggle', 'workshop:toggle',
  'deliver', 'toast',
  'tutorial:add', 'tutorial:step', 'tutorial:reward', 'tutorial:done'
]);
