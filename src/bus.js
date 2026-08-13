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
 *
 * Waves
 *   wave:warn           { wave }                         klaxon, a beat before they arrive
 *   wave:start          { wave, total }
 *   wave:clear          { wave, last }
 *
 * Player
 *   gun:fire            { x, y, z, level }
 *   ship:damage         { amount, hull, hullMax, source } source: rock | bolt | ram | grab
 *   ship:heal           { amount }
 *   ship:abort          { }                              hull hit zero
 *
 * Ore
 *   rock:mine           { ore, amount, pos }
 *   rock:crash          { ore, pos }                     flew into a chunk
 *   hold:full           { ore, pos }
 *
 * Hostiles
 *   foe:spawn           { kind }
 *   foe:hit             { kind, pos, hp }
 *   foe:die             { kind, pos }
 *   foe:escape          { kind }
 *   bolt:fire           { pos }
 *   grabber:latch       { pos }                          wind up begins, shootable
 *   grabber:steal       { kind, amount, pos }            wind up completed
 *   grabber:shakeoff    { pos }                          shot off before it took anything
 *
 * Economy and UI
 *   ui:click            { }
 *   ui:deny             { }                              pressed something unaffordable
 *   ui:craft            { id }
 *   ui:job              { job }
 *   ui:buy              { what, cost }
 *   deliver             { good, qty, pay, station }
 *   toast               { msg, tone }                    tone: info | good | bad
 */
export const EVENTS = Object.freeze([
  'boot', 'mode',
  'leg:start', 'leg:end', 'dock:approach', 'dock:moor',
  'wave:warn', 'wave:start', 'wave:clear',
  'gun:fire', 'ship:damage', 'ship:heal', 'ship:abort',
  'rock:mine', 'rock:crash', 'hold:full',
  'foe:spawn', 'foe:hit', 'foe:die', 'foe:escape', 'bolt:fire',
  'grabber:latch', 'grabber:steal', 'grabber:shakeoff',
  'ui:click', 'ui:deny', 'ui:craft', 'ui:job', 'ui:buy',
  'deliver', 'toast'
]);
