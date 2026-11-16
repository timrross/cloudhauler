/**
 * Audio.
 *
 * Every sound is synthesised at runtime with the Web Audio API. There are no
 * asset files, no decoding and no network, so sound costs nothing to load and
 * the game stays a pile of static files.
 *
 * ARCHITECTURE
 * This module is a pure subscriber. It imports the bus, the state, the tuning
 * table and the save helper, and nothing else. No gameplay module imports it.
 * Deleting this file and the one call to `initAudio()` in main.js must leave a
 * working, silent game.
 *
 * The one thing it needs that the bus cannot give it is a number it has to
 * read continuously rather than be told about: how fast the ship is actually
 * going. That is HANDED IN at `initAudio`, not imported. An event per frame
 * would be a poor way to carry a continuous quantity, and importing the
 * flight simulation would turn the dependency around and make audio something
 * gameplay has to think about. If you find yourself wanting another such
 * number, add it to that options object rather than reaching for an import.
 *
 * It is also defensive to the point of paranoia. Browsers refuse to start
 * audio before a gesture, some environments have no AudioContext at all, and
 * other people are adding events to the bus while this is being written. A
 * missing payload field, an unknown ore type or a dead audio context must
 * never throw, because a listener that throws is a listener that ruins a
 * ten year old's afternoon.
 *
 * MIXING
 * The engine is a bed, everything else sits on top of it. Important sounds
 * duck the bed rather than shouting over it. Every one shot passes a cooldown
 * gate and a voice budget, so twenty gunshots in one frame become two.
 */

import { on } from './bus.js';
import { S } from './state.js';
import { AUDIO } from './data.js';
import { saveGame } from './save.js';

/* ============================================================
   CONTEXT AND GRAPH
   ============================================================ */

/** @type {AudioContext|null} */
let ctx = null;

/** Set once if audio can never work here. After this, everything is a no-op. */
let unavailable = false;

/** Guard against initAudio being called twice. */
let booted = false;

/* Master chain: [voices] -> tame -> limiter -> master -> destination */
let masterGain = null;
let sfxBus = null;
let engineBus = null;
let engineDuck = null;

/** Feature detected once. Old Safari has no StereoPannerNode. */
let canPan = false;

/** The single shared noise buffer. One allocation for the whole game. */
let noiseBuf = null;

const NOOP = function () {};

/** @returns {number} the audio clock, or 0 when there is no clock */
function now() { return ctx ? ctx.currentTime : 0; }

/** Is it worth scheduling anything at all right now. @returns {boolean} */
function live() {
  return !!ctx && !unavailable && !S.muted && ctx.state !== 'closed';
}

/**
 * Keep a filter frequency inside the range a biquad will accept. Nyquist is
 * the hard ceiling and zero is illegal, and both are reachable by accident
 * when a sweep is scaled by an ore pitch.
 * @param {number} hz
 * @returns {number}
 */
function safeHz(hz) {
  const max = ctx ? ctx.sampleRate * 0.45 : 20000;
  if (!(hz > 0)) return 20;
  return hz > max ? max : hz;
}

/** Exponential ramps cannot touch zero, so this is the floor for every gain. */
const TINY = 0.0001;

/**
 * Build the master chain. Called once, the first time a context exists.
 */
function buildGraph() {
  masterGain = ctx.createGain();
  masterGain.gain.value = S.muted ? 0 : AUDIO.master;

  // A limiter rather than a compressor in spirit: it exists to catch the one
  // frame where a wave lands, the klaxon fires and the hull takes a bolt.
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = AUDIO.limiter.threshold;
  lim.knee.value = AUDIO.limiter.knee;
  lim.ratio.value = AUDIO.limiter.ratio;
  lim.attack.value = AUDIO.limiter.attack;
  lim.release.value = AUDIO.limiter.release;

  // Everything synthesised is a little fizzy at the top. This takes the edge
  // off the whole mix at once, which is the difference between a game you can
  // hear for an hour and one you cannot.
  const tame = ctx.createBiquadFilter();
  tame.type = 'highshelf';
  tame.frequency.value = safeHz(AUDIO.tame.hz);
  tame.gain.value = AUDIO.tame.gainDb;

  sfxBus = ctx.createGain();
  sfxBus.gain.value = 1;

  engineDuck = ctx.createGain();
  engineDuck.gain.value = 1;

  engineBus = ctx.createGain();
  engineBus.gain.value = 1;

  engineBus.connect(engineDuck);
  engineDuck.connect(tame);
  sfxBus.connect(tame);
  tame.connect(lim);
  lim.connect(masterGain);
  masterGain.connect(ctx.destination);

  canPan = typeof ctx.createStereoPanner === 'function';
  noiseBuf = makeNoise();
}

/**
 * White noise, generated once and reused by every noise voice. White rather
 * than pink because every voice here runs through a filter anyway, and a
 * filter is the right place to decide how bright a sound is.
 * @returns {AudioBuffer|null}
 */
function makeNoise() {
  try {
    const len = Math.max(1, Math.floor(ctx.sampleRate * AUDIO.noiseSeconds));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  } catch (e) {
    return null;
  }
}

/**
 * Create the context on demand. Safe to call as often as you like.
 * @returns {AudioContext|null}
 */
function ensure() {
  if (ctx || unavailable) return ctx;
  const Ctor = (typeof window !== 'undefined') &&
    (window.AudioContext || window.webkitAudioContext);
  if (!Ctor) { unavailable = true; return null; }
  try {
    ctx = new Ctor();
    buildGraph();
    buildEngine();
    startTicker();
  } catch (e) {
    unavailable = true;
    ctx = null;
  }
  return ctx;
}

/**
 * Autoplay policy.
 *
 * No browser will let audio start before the player has touched something, and
 * a context created too early is born suspended. So the context is not built
 * until the first gesture, and every subsequent gesture re-checks that it is
 * still running, because a browser may suspend it again when the tab is hidden
 * or the device sleeps. The listeners stay attached for the whole session.
 * There is nothing to fail loudly here: if it never resumes, the game is silent
 * and completely playable.
 */
function onGesture() {
  if (S.muted) return;
  const c = ensure();
  if (!c) return;
  if (c.state !== 'running') {
    try { const p = c.resume(); if (p && p.catch) p.catch(NOOP); } catch (e) { /* nothing to do */ }
  }
}

/* ============================================================
   VOICE BUDGET AND REPEAT GATES
   ============================================================ */

/**
 * Priorities.
 *  LOW     dropped as soon as the mix is busy
 *  HIGH    gets the bigger share of the budget
 *  ALWAYS  never refused, but still counted, so it pushes the small stuff out
 *
 * ALWAYS is for the handful of sounds a leg is actually about: the klaxon, the
 * docking bell, getting paid, the run being aborted. Silence at those moments
 * would be a worse bug than a busy mix.
 */
const PRI_LOW = 0;
const PRI_HIGH = 1;
const PRI_ALWAYS = 2;

/** Audio clock time at which each currently sounding source finishes. */
const voiceEnds = [];

/**
 * Claim `cost` source slots, or refuse.
 *
 * The cost is the number of oscillators and buffer sources the sound will
 * actually start, not the number of times this is called. Booking one slot for
 * a sound that starts five sources means the cap is a polite fiction: ten
 * concurrent ore shatters is fifty oscillators while a soft cap of ten
 * believes it is at capacity.
 *
 * @param {number} priority
 * @param {number} dur seconds this voice will sound for
 * @param {number} [cost] sources started, default 1
 * @returns {boolean}
 */
function budget(priority, dur, cost) {
  const t = now();
  for (let i = voiceEnds.length - 1; i >= 0; i--) {
    if (voiceEnds[i] <= t) voiceEnds.splice(i, 1);
  }

  const n = (cost > 0) ? cost : 1;
  // A NaN expiry would never satisfy `<= t` and would sit in the array for the
  // rest of the session, permanently eating a slot. Nothing computes a
  // duration here today, but one future caller that does must not be able to
  // poison the mix forever.
  const until = t + (dur > 0 ? dur : AUDIO.voices.fallbackDur);

  if (priority < PRI_ALWAYS) {
    const cap = priority >= PRI_HIGH ? AUDIO.voices.hard : AUDIO.voices.soft;
    if (voiceEnds.length + n > cap) return false;
  }
  for (let i = 0; i < n; i++) voiceEnds.push(until);
  return true;
}

/** Last time each gated sound was allowed through, by key. */
const lastAt = Object.create(null);

/**
 * Drop a repeat that is too soon after the last one.
 * @param {string} key
 * @param {number} cooldown seconds
 * @returns {boolean} true if this one may play
 */
function gate(key, cooldown) {
  const t = now();
  const prev = lastAt[key];
  if (prev !== undefined && t - prev < cooldown) return false;
  lastAt[key] = t;
  return true;
}

/**
 * How long ago a gated sound last played, in seconds. Used to decide whether
 * a fallback is needed, for instance ringing the docking bell when no other
 * module has claimed the arrival.
 * @param {string} key
 * @returns {number}
 */
function since(key) {
  const prev = lastAt[key];
  return prev === undefined ? Infinity : now() - prev;
}

/* ============================================================
   PRIMITIVES
   ============================================================ */

/**
 * Where a voice ends up. Optionally panned by the x of whatever happened.
 * @param {AudioNode} node
 * @param {number} [pan] -1..1, already scaled
 * @returns {AudioNode} the node the caller should connect into
 */
function outlet(node, pan) {
  if (canPan && pan) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan < -1 ? -1 : (pan > 1 ? 1 : pan);
    node.connect(p);
    p.connect(sfxBus);
    return p;
  }
  node.connect(sfxBus);
  return null;
}

/**
 * Tear a finished voice out of the graph. Variadic and null tolerant, so a
 * caller can hand it every node it made without checking which ones exist.
 * @param {...(AudioNode|null)} nodes
 */
function release(...nodes) {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) { try { nodes[i].disconnect(); } catch (e) { /* already gone */ } }
  }
}

/**
 * Shape a gain node into a percussive envelope: fast attack, exponential decay.
 * @param {GainNode} g
 * @param {number} t0
 * @param {number} peak
 * @param {number} attack
 * @param {number} dur
 */
function envelope(g, t0, peak, attack, dur) {
  const p = peak > TINY ? peak : TINY;
  const a = attack > 0 ? attack : 0.003;
  g.gain.setValueAtTime(TINY, t0);
  g.gain.exponentialRampToValueAtTime(p, t0 + a);
  g.gain.exponentialRampToValueAtTime(TINY, t0 + Math.max(a + 0.01, dur));
  // Exponential decay never quite reaches zero, so stop it dead at the end.
  g.gain.setValueAtTime(0, t0 + Math.max(a + 0.01, dur) + 0.001);
}

/**
 * A pitched one shot: one oscillator, an optional glide, an optional filter.
 *
 * @param {Object} o
 * @param {string} [o.type] oscillator type
 * @param {number} o.hz starting frequency
 * @param {number} [o.to] frequency to glide to
 * @param {number} [o.glide] seconds of glide, defaults to the whole duration
 * @param {number} o.dur
 * @param {number} o.gain
 * @param {number} [o.attack]
 * @param {number} [o.delay]
 * @param {number} [o.detune]
 * @param {number} [o.pan]
 * @param {string} [o.filter] biquad type
 * @param {number} [o.fhz] filter frequency
 * @param {number} [o.fto] filter frequency to sweep to
 * @param {number} [o.q] filter Q
 */
function tone(o) {
  if (!live()) return;
  try {
    const t0 = now() + (o.delay || 0);
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(safeHz(o.hz), t0);
    if (o.to && o.to !== o.hz) {
      osc.frequency.exponentialRampToValueAtTime(safeHz(o.to), t0 + (o.glide || o.dur));
    }
    if (o.detune) osc.detune.setValueAtTime(o.detune, t0);

    const g = ctx.createGain();
    envelope(g, t0, o.gain, o.attack, o.dur);

    let tail = osc;
    let filt = null;
    if (o.filter) {
      filt = ctx.createBiquadFilter();
      filt.type = o.filter;
      filt.frequency.setValueAtTime(safeHz(o.fhz), t0);
      if (o.fto) filt.frequency.exponentialRampToValueAtTime(safeHz(o.fto), t0 + o.dur);
      if (o.q) filt.Q.value = o.q;
      tail.connect(filt);
      tail = filt;
    }
    tail.connect(g);
    const pan = outlet(g, o.pan);

    osc.start(t0);
    osc.stop(t0 + o.dur + 0.05);
    // The whole chain, not just the gain. A filter or a panner left connected
    // is a node the graph keeps walking every render quantum until the source
    // upstream is finally collected.
    osc.onended = () => release(osc, filt, g, pan);
  } catch (e) { /* a voice that will not build is a voice we do without */ }
}

/**
 * A noise one shot through a filter. Every crack, hiss, crunch and explosion
 * in the game is this function with different filter settings.
 *
 * @param {Object} o
 * @param {number} o.dur
 * @param {number} o.gain
 * @param {string} [o.filter] defaults to bandpass
 * @param {number} o.fhz
 * @param {number} [o.fto] sweep target
 * @param {number} [o.q]
 * @param {number} [o.attack]
 * @param {number} [o.delay]
 * @param {number} [o.pan]
 */
function noise(o) {
  if (!live() || !noiseBuf) return;
  try {
    const t0 = now() + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    // A random read offset, so two identical bursts are not literally identical.
    const off = Math.random() * Math.max(0.01, noiseBuf.duration - 0.05);

    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(safeHz(o.fhz), t0);
    if (o.fto) f.frequency.exponentialRampToValueAtTime(safeHz(o.fto), t0 + o.dur);
    if (o.q) f.Q.value = o.q;

    const g = ctx.createGain();
    envelope(g, t0, o.gain, o.attack, o.dur);

    src.connect(f);
    f.connect(g);
    const pan = outlet(g, o.pan);

    src.start(t0, off);
    src.stop(t0 + o.dur + 0.05);
    src.onended = () => release(src, f, g, pan);
  } catch (e) { /* silence is an acceptable failure mode */ }
}

/**
 * A struck bell, by frequency modulation.
 *
 * A bell is a carrier modulated by a partial at an inharmonic ratio, where the
 * modulation depth dies away much faster than the note does. That is what
 * gives the bright metallic strike followed by a pure ring, and it is why
 * bells cannot be made out of a plain oscillator.
 *
 * @param {Object} o
 * @param {number} o.hz carrier
 * @param {number} o.ratio modulator as a multiple of the carrier
 * @param {number} o.index modulation depth, in multiples of the carrier
 * @param {number} o.dur
 * @param {number} o.gain
 * @param {number} [o.indexDecay] seconds for the strike to fade, defaults to a third of dur
 * @param {number} [o.delay]
 * @param {number} [o.pan]
 * @param {number} [o.lowpassHz] rolls the strike off, for a distant bell
 */
function bell(o) {
  if (!live()) return;
  try {
    const t0 = now() + (o.delay || 0);
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(safeHz(o.hz), t0);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(safeHz(o.hz * o.ratio), t0);

    const modDepth = ctx.createGain();
    const peak = Math.max(1, o.hz * o.index);
    const decay = o.indexDecay || o.dur / 3;
    modDepth.gain.setValueAtTime(peak, t0);
    // Down to one hertz of deviation, which is inaudible but legal.
    modDepth.gain.exponentialRampToValueAtTime(1, t0 + decay);

    mod.connect(modDepth);
    modDepth.connect(carrier.frequency);

    const g = ctx.createGain();
    envelope(g, t0, o.gain, 0.004, o.dur);

    let tail = carrier;
    let filt = null;
    if (o.lowpassHz) {
      filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = safeHz(o.lowpassHz);
      tail.connect(filt);
      tail = filt;
    }
    tail.connect(g);
    const pan = outlet(g, o.pan);

    carrier.start(t0); mod.start(t0);
    carrier.stop(t0 + o.dur + 0.05); mod.stop(t0 + o.dur + 0.05);
    carrier.onended = () => release(carrier, mod, modDepth, filt, g, pan);
  } catch (e) { /* no bell today */ }
}

/**
 * Duck the engine bed so something important can be heard over it.
 * @param {number} depth 0..1
 * @param {number} hold seconds at the bottom
 */
function duck(depth, hold) {
  if (!live() || !engineDuck) return;
  const D = AUDIO.duck;
  const t = now();
  const wantFloor = Math.max(D.minFloor, 1 - depth);
  const wantUntil = t + D.attack + hold;

  // Arrival fires deliver, leg:end and dock:moor in one frame, and the old
  // code let whichever landed last cancel the others outright. Merge instead:
  // a duck already running keeps the deeper floor and the later release, so a
  // small sound can never cut short a big one's hold on the bed.
  const running = t < duckUntil;
  const floor = running ? Math.min(duckFloor, wantFloor) : wantFloor;
  const until = running ? Math.max(duckUntil, wantUntil) : wantUntil;
  if (running && floor === duckFloor && until === duckUntil) return;
  duckFloor = floor;
  duckUntil = until;

  try {
    const p = engineDuck.gain;
    const current = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(current, t);
    p.linearRampToValueAtTime(floor, t + D.attack);
    p.setValueAtTime(floor, until);
    p.linearRampToValueAtTime(1, until + D.release);
  } catch (e) { /* the bed stays where it is */ }
}

/** How deep the bed is currently ducked, and until when on the audio clock. */
let duckFloor = 1;
let duckUntil = 0;

/**
 * Stereo position for a world event.
 * @param {*} pos anything with an x, or nothing at all
 * @returns {number}
 */
function panOf(pos) {
  if (!pos || typeof pos.x !== 'number' || !isFinite(pos.x)) return 0;
  const p = pos.x / AUDIO.space.divisor;
  const m = AUDIO.space.max;
  return p < -m ? -m : (p > m ? m : p);
}

/* ============================================================
   THE ENGINE BED
   ============================================================ */

let engFund = null, engBody = null, engClatter = null, engClatterBand = null;
let engHiss = null, engGrind = null, engChugLfo = null, engChugDepth = null;
let engChug = null, engLow = null, engLevel = null, engPan = null;
/** The wind over the hull: a band of noise and its level. */
let windBand = null, windLevel = null;

/** True while the drive is knocked out, so the bed misfires. */
let engineFault = false;

/** Throttle, 0 moored to 1 under way. */
let throttle = 0;
/** Steering effort, 0 to 1, smoothed. */
let strain = 0;
/** Signed steering, for the stereo lean. */
let lean = 0;

let ticker = null;

/**
 * Build the engine. It is a fixed set of nodes created once and never
 * reallocated, because it runs for the whole session.
 *
 * A diesel is a train of firing impulses, not a drone. So a harmonic stack is
 * amplitude modulated by a sawtooth at the firing rate. A sawtooth ramps up
 * then drops instantly, so inverting it gives an instant attack followed by a
 * linear decay, which is exactly the shape of a cylinder going off.
 */
function buildEngine() {
  const E = AUDIO.engine;
  const t = now();

  engChug = ctx.createGain();
  engChug.gain.setValueAtTime(E.chugBase, t);

  engLow = ctx.createBiquadFilter();
  engLow.type = 'lowpass';
  engLow.frequency.setValueAtTime(safeHz(E.lowpassHz), t);
  engLow.Q.value = E.lowpassQ;

  engLevel = ctx.createGain();
  engLevel.gain.setValueAtTime(0, t);

  engChug.connect(engLow);
  engLow.connect(engLevel);

  if (canPan) {
    engPan = ctx.createStereoPanner();
    engLevel.connect(engPan);
    engPan.connect(engineBus);
  } else {
    engLevel.connect(engineBus);
  }

  // Fundamental rumble.
  engFund = ctx.createOscillator();
  engFund.type = 'sawtooth';
  engFund.frequency.setValueAtTime(safeHz(E.hzIdle), t);
  const gFund = ctx.createGain();
  gFund.gain.value = 1;
  engFund.connect(gFund); gFund.connect(engChug);

  // Second harmonic. On a phone speaker this is the part you actually hear.
  engBody = ctx.createOscillator();
  engBody.type = 'square';
  engBody.frequency.setValueAtTime(safeHz(E.hzIdle * E.bodyMul), t);
  engBody.detune.value = E.bodyDetune;
  const gBody = ctx.createGain();
  gBody.gain.value = E.bodyGain;
  engBody.connect(gBody); gBody.connect(engChug);

  // Mechanical clatter, narrow and quiet.
  engClatter = ctx.createOscillator();
  engClatter.type = 'sawtooth';
  engClatter.frequency.setValueAtTime(safeHz(E.hzIdle * E.clatterMul), t);
  // Kept on a module variable so the ticker can sweep the band with the pitch.
  engClatterBand = ctx.createBiquadFilter();
  engClatterBand.type = 'bandpass';
  engClatterBand.frequency.setValueAtTime(safeHz(E.hzIdle * E.clatterMul), t);
  engClatterBand.Q.value = E.clatterQ;
  const gClatter = ctx.createGain();
  gClatter.gain.value = E.clatterGain;
  engClatter.connect(engClatterBand); engClatterBand.connect(gClatter); gClatter.connect(engChug);

  // The mechanical grind, and the exhaust hiss. The grind carries the engine
  // on a tablet: it is broadband, it sits at 900 Hz where a small speaker
  // actually works, and the chug chops it into chuffs.
  if (noiseBuf) {
    engGrind = noiseLoop(E.grindHz, E.grindQ, E.grindGain);
    engHiss = noiseLoop(E.hissHz, E.hissQ, E.hissGain);
  }

  // The chug itself.
  engChugLfo = ctx.createOscillator();
  engChugLfo.type = 'sawtooth';
  engChugLfo.frequency.setValueAtTime(safeHz(E.hzIdle * E.chugRatio), t);
  engChugDepth = ctx.createGain();
  engChugDepth.gain.value = -E.chugDepth;
  engChugLfo.connect(engChugDepth);
  engChugDepth.connect(engChug.gain);

  engFund.start(t);
  engBody.start(t);
  engClatter.start(t);
  engChugLfo.start(t);
  const jitter = () => Math.random() * Math.max(0.01, noiseBuf.duration - 0.05);
  if (engGrind) engGrind.start(t, jitter());
  if (engHiss) engHiss.start(t, jitter());

  buildWind(t, jitter);
}

/**
 * The wind over the hull.
 *
 * Kept OUT of the chug. Everything else in the bed goes through it, because
 * everything else is the engine and the engine fires in strokes. Air does
 * not: wind chopped at the firing rate would just be more exhaust. So this
 * joins after the engine's own filter and level, straight onto the bus, where
 * it still ducks under a hit with the rest of the bed.
 *
 * Silent until the ticker gives it a speed.
 *
 * @param {number} t context time to start at
 * @param {function():number} jitter a random offset into the noise buffer
 */
function buildWind(t, jitter) {
  if (!noiseBuf) return;
  const W = AUDIO.engine.wind;

  windBand = ctx.createBiquadFilter();
  windBand.type = 'bandpass';
  windBand.frequency.value = safeHz(W.hzStill);
  windBand.Q.value = W.q;

  windLevel = ctx.createGain();
  windLevel.gain.value = 0;

  windBand.connect(windLevel);
  windLevel.connect(engineBus);

  // Two copies of the one buffer at unrelated rates. A single loop of a
  // second and a half of noise has a repeat you can hear once it is the only
  // thing in a band; two that never line up do not.
  const rates = [1, W.secondRate];
  for (let i = 0; i < rates.length; i++) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = rates[i];
    src.connect(windBand);
    src.start(t, jitter());
  }
}

/**
 * A looping band of noise feeding the chug. Two of these make up the audible
 * body of the engine on a small speaker.
 * @param {number} hz @param {number} q @param {number} gain
 * @returns {AudioBufferSourceNode}
 */
function noiseLoop(hz, q, gain) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = safeHz(hz);
  bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(bp); bp.connect(g); g.connect(engChug);
  return src;
}

/**
 * Steering, observed rather than asked for.
 *
 * This module does not import the flight simulation, so it watches the same
 * hands the simulation does. Keys give an exact axis. For a mouse or a finger
 * it uses how fast the pointer is moving rather than where it is, because a
 * ship parked against the edge of the box is not being steered hard, it is
 * just parked, and an engine that sat at full strain there would be wrong.
 *
 * MUST MIRROR `readSteering` IN flight/input.js. A and D swing the nose, W
 * and S bring it up and down, and the arrows are the throttle. Watching the hands means
 * watching the same keys the simulation watches, and when the controls moved
 * this table did not: W and S became the THROTTLE, and they were still listed
 * here as climb and dive. Holding W is what you do for an entire leg, so the
 * engine heard full steering effort from cast off to dock and sat at maximum
 * strain the whole way, which is the one thing this model exists to avoid.
 */
const keyState = Object.create(null);
const STEER_KEYS = {
  a: [-1, 0], arrowleft: [-1, 0],
  d: [1, 0], arrowright: [1, 0],
  w: [0, 1], s: [0, -1]
};

/**
 * Where the engine gets the ship's airspeed, as a fraction of full ahead.
 *
 * Handed in at boot rather than imported, because this module imports the
 * bus, the state, the tuning table and the save helper and nothing else, and
 * reaching into `flight/update.js` for it would make audio a thing gameplay
 * has to know about. Deleting this file must leave a working, silent game.
 * @type {(() => number)|null}
 */
let airspeedSource = null;

/**
 * Ask for the airspeed, and never let a bad answer reach the audio graph.
 * @returns {number} 0 to 1, or NaN when there is nobody to ask
 */
function readAirspeed() {
  if (!airspeedSource) return NaN;
  try {
    const v = airspeedSource();
    return typeof v === 'number' ? v : NaN;
  } catch (e) {
    // A source that throws is a source we stop asking. The fallback below
    // keeps the engine running, and a silent game is not worth an exception
    // sixteen times a second.
    airspeedSource = null;
    return NaN;
  }
}

/** Normalised pointer travel accumulated since the last engine tick. */
let ptrTravelX = 0, ptrTravelY = 0;
let ptrLastX = null, ptrLastY = null;
let ptrDown = false;

/**
 * Is this pointer flying the ship, or just looking around. Mirrors the rule
 * the input module uses: a finger always steers, a mouse only steers outside
 * the cockpit, where it turns the pilot's head instead.
 * @param {string} type
 * @returns {boolean}
 */
function pointerSteers(type) {
  if (type === 'touch') return ptrDown;
  return S.view !== 'cockpit';
}

/**
 * Keyboard steering, each -1..1, written into a reused object.
 *
 * The ticker runs sixteen times a second for the whole session, including on
 * the title screen, so a fresh object here is tens of thousands of allocations
 * an hour for a value that is read once and thrown away.
 * @type {{ax:number, ay:number}}
 */
const axes = { ax: 0, ay: 0 };
function keyAxes() {
  let ax = 0, ay = 0;
  for (const k in STEER_KEYS) {
    if (keyState[k]) { ax += STEER_KEYS[k][0]; ay += STEER_KEYS[k][1]; }
  }
  axes.ax = ax < -1 ? -1 : (ax > 1 ? 1 : ax);
  axes.ay = ay < -1 ? -1 : (ay > 1 ? 1 : ay);
  return axes;
}

function startTicker() {
  if (ticker !== null) return;
  ticker = setInterval(tickEngine, AUDIO.engine.updateMs);
}

/**
 * Drive the engine model. Runs on its own slow timer rather than in the render
 * loop, so it never competes with the frame budget and never allocates.
 */
function tickEngine() {
  if (!ctx || unavailable || !engLevel) return;
  // A muted game is a suspended context. Writing to it would be work for
  // nothing, and the clock is frozen anyway.
  if (S.muted) { ptrTravelX = 0; ptrTravelY = 0; return; }
  const E = AUDIO.engine;
  const dt = E.updateMs / 1000;
  const t = now();

  const flying = S.mode === 'flight';
  // Nothing runs on the title screen. You have not boarded the ship yet.
  const boarded = S.mode !== 'title';

  /*
   * Throttle: her ACTUAL airspeed while flying, not the fact of being in
   * flight.
   *
   * This used to be one when a leg was running and zero otherwise, from
   * before she had a throttle at all, so casting off wound the engine to
   * cruise and held it there while the ship sat motionless at the buoy.
   *
   * The airspeed is taken raw and not smoothed again. The simulation already
   * spools her over several seconds and that IS the engine's inertia;
   * easing it a second time here would leave the sound trailing the speedo by
   * over a second, which is the same lie in a quieter form. The easing below
   * is kept for when there is no airspeed to read, which is the deck, the
   * title, and the moment a leg ends, so the engine dies away rather than
   * cutting out.
   */
  const reported = flying ? readAirspeed() : NaN;
  if (Number.isFinite(reported)) {
    throttle = reported < 0 ? 0 : (reported > 1 ? 1 : reported);
  } else {
    const wanted = flying ? 1 : 0;
    const tau = wanted > throttle ? E.spoolUp : E.spoolDown;
    throttle += (wanted - throttle) * (1 - Math.exp(-dt / tau));
  }

  // Steering effort. Fast to bite, slow to let go, like a real load.
  const k = keyAxes();
  const keyDemand = Math.min(1, Math.hypot(k.ax, k.ay));
  const ptrDemand = flying
    ? Math.min(1, Math.hypot(ptrTravelX, ptrTravelY) / (dt * E.pointerFullDeflection))
    : 0;
  ptrTravelX = 0; ptrTravelY = 0;

  const demand = flying ? Math.max(keyDemand, ptrDemand) : 0;
  const sTau = demand > strain ? E.strainAttack : E.strainRelease;
  strain += (demand - strain) * (1 - Math.exp(-dt / sTau));

  const wantLean = flying ? k.ax : 0;
  lean += (wantLean - lean) * (1 - Math.exp(-dt / E.panGlide));

  // Pitch. Idle to cruise with the throttle, plus strain on top.
  const fault = engineFault && flying;
  const hz = (E.hzIdle + throttle * (E.hzCruise - E.hzIdle) + strain * throttle * E.hzStrain) *
    (fault ? E.faultHzMul : 1);
  const glide = E.glide / E.glideTauDivisor;

  try {
    setSmooth(engFund.frequency, 'fund', safeHz(hz), t, glide, E.epsilonHz);
    setSmooth(engBody.frequency, 'body', safeHz(hz * E.bodyMul), t, glide, E.epsilonHz);
    setSmooth(engClatter.frequency, 'clat', safeHz(hz * E.clatterMul), t, glide, E.epsilonHz);
    setSmooth(engClatterBand.frequency, 'clatB', safeHz(hz * E.clatterMul), t, glide, E.epsilonHz);
    setSmooth(engChugLfo.frequency, 'chugHz', safeHz(hz * E.chugRatio), t, glide, E.epsilonHz);

    // The filter opens as the engine works, and sits darker at idle so the
    // deck gets a rumble underneath rather than a buzz on top.
    const cut = (E.lowpassIdleHz + throttle * (E.lowpassHz - E.lowpassIdleHz)) +
      strain * throttle * E.lowpassStrainHz;
    setSmooth(engLow.frequency, 'cut', safeHz(cut), t, E.filterGlide, E.epsilonHz);

    const level = boarded
      ? (E.levelIdle + throttle * (E.levelCruise - E.levelIdle)) * E.gain *
        (fault ? E.faultLevelMul : 1)
      : E.levelTitle;
    setSmooth(engLevel.gain, 'level', level, t, E.levelGlide, E.epsilonGain);

    // A broken drive chugs much harder. You can hear that it is broken.
    setSmooth(engChugDepth.gain, 'chug', -E.chugDepth * (fault ? E.faultChugMul : 1),
      t, E.chugGlide, E.epsilonGain);

    if (engPan) setSmooth(engPan.pan, 'pan', lean * E.pan, t, E.panSmooth, E.epsilonPan);

    // The wind follows her way through the air and nothing else. Moored, or
    // stopped dead in the sky, there is none.
    if (windLevel) {
      const W = E.wind;
      const air = flying ? throttle : 0;
      setSmooth(windLevel.gain, 'wind', Math.pow(air, W.curve) * W.gain,
        t, W.glide, E.epsilonGain);
      setSmooth(windBand.frequency, 'windHz',
        safeHz(W.hzStill + air * (W.hzFull - W.hzStill)), t, W.glide, E.epsilonHz);
    }
  } catch (e) {
    // A context that has gone away mid-tick. Stop trying to drive it.
    stopTicker();
  }
}

/**
 * Write an AudioParam only when the value has actually moved.
 *
 * Sitting on the deck every one of these targets is a constant, and the old
 * model wrote eight of them every sixty milliseconds from page load until the
 * tab closed. A moored ship is not doing anything and should not cost anything.
 *
 * @param {AudioParam} param @param {string} key @param {number} value
 * @param {number} t @param {number} tau @param {number} epsilon
 */
const lastWrite = Object.create(null);
function setSmooth(param, key, value, t, tau, epsilon) {
  const prev = lastWrite[key];
  if (prev !== undefined && Math.abs(prev - value) < epsilon) return;
  lastWrite[key] = value;
  param.setTargetAtTime(value, t, tau);
}

function stopTicker() {
  if (ticker !== null) { clearInterval(ticker); ticker = null; }
}

/* ============================================================
   SOUNDS
   ============================================================ */

const SFX = AUDIO.sfx;

/** Player gun. A mechanical thump, never a laser. */
let gunRun = 0;

function sGun(level) {
  const C = SFX.gun;
  if (!gate('gun', C.cooldown)) return;

  // Sustained fire. On touch the trigger is held for the entire leg, which is
  // three hundred shots a leg and tens of thousands a session, so a run of
  // shots thins out and drops back rather than hammering at full level.
  gunRun = since('gunrun') < C.runGap ? gunRun + 1 : 0;
  lastAt['gunrun'] = now();
  const sustain = 1 - (1 - C.runFloor) * Math.min(1, gunRun / C.runShots);
  const click = gunRun < C.runShots || (gunRun % C.runClickEvery) === 0;

  if (!budget(PRI_LOW, C.bodyDur, click ? 2 : 1)) return;

  // `level` is untrusted: an object would make this NaN, and a NaN duration
  // handed to the budget would sit in the voice array forever.
  const lvl = Number(level);
  const n = Number.isFinite(lvl) ? Math.max(0, Math.min(C.levelCap, lvl - 1)) : 0;

  // Never twice the same. A perfectly repeated thump is a metronome, and a
  // metronome is what makes a sound unbearable rather than merely frequent.
  const detune = (Math.random() * 2 - 1) * C.jitterCents;
  const vary = 1 + (Math.random() * 2 - 1) * C.jitterGain;

  tone({
    type: 'triangle', hz: C.bodyHz + n * C.levelHz, to: C.bodyDrop, detune,
    dur: Math.max(C.minDur, C.bodyDur + n * C.levelDur),
    gain: C.bodyGain * sustain * vary, attack: C.attack
  });
  if (click) {
    noise({
      fhz: C.clickHz, fto: C.clickDrop, q: C.clickQ, dur: C.clickDur,
      gain: C.clickGain * sustain * vary
    });
  }
}

/** Hostile shot. Thin and high, so you can tell it from your own gun. */
function sBolt(kind, pos) {
  const C = SFX.bolt;
  const pan = panOf(pos);
  if (kind === 'hauler') {
    // A hauler fires shells, not darts. Lower, fatter, and slower to leave.
    const H = SFX.hauler;
    if (!gate('shell', C.cooldown)) return;
    if (!budget(PRI_LOW, H.shellDur, 1)) return;
    tone({
      type: 'sawtooth', hz: H.shellHz, to: H.shellDrop, dur: H.shellDur, gain: H.shellGain,
      filter: 'lowpass', fhz: H.shellLowpassHz, q: H.shellLowpassQ, pan
    });
    return;
  }
  if (!gate('bolt', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur, 1)) return;
  tone({
    type: 'square', hz: C.hz, to: C.drop, dur: C.dur, gain: C.gain,
    filter: 'bandpass', fhz: C.bpHz, q: C.bpQ, pan
  });
}

/**
 * Hostile hit but still flying.
 * A hauler has armour, and a shot that bounces off it must sound like nothing
 * happened, otherwise a child keeps shooting the wrong part of the boss.
 * @param {Object} p
 */
function sFoeHit(p) {
  const pos = p && p.pos;
  const pan = panOf(pos);

  if (p && p.kind === 'hauler') {
    const H = SFX.hauler;
    if (p.blocked) {
      if (!gate('block', SFX.foeHit.cooldown)) return;
      if (!budget(PRI_LOW, H.blockDur, 2)) return;
      noise({ fhz: H.blockHz, q: H.blockQ, dur: H.blockDur, gain: H.blockGain, pan });
      tone({
        type: 'square', hz: H.blockPipHz, to: H.blockPipDrop,
        dur: H.blockPipDur, gain: H.blockPipGain, filter: 'lowpass', fhz: H.blockPipLowpassHz, pan
      });
      return;
    }
    // The drive pod. This one counts, so it rings.
    if (!gate('weak', SFX.foeHit.cooldown)) return;
    if (!budget(PRI_HIGH, H.weakDur, 2)) return;
    bell({ hz: H.weakHz, ratio: H.weakRatio, index: H.weakIndex, dur: H.weakDur, gain: H.weakGain, pan });
    return;
  }

  const C = SFX.foeHit;
  if (!gate('foehit', C.cooldown)) return;
  if (!budget(PRI_LOW, C.tickDur, 2)) return;
  noise({ fhz: C.tickHz, q: C.tickQ, dur: C.tickDur, gain: C.tickGain, pan });
  tone({ type: 'square', hz: C.pipHz, to: C.pipDrop, dur: C.pipDur, gain: C.pipGain, pan });
}

/** Hostile destroyed. The screech and the bang. */
function sFoeDie(kind, pos) {
  if (kind === 'hauler') { sHaulerDie(pos); return; }
  const C = SFX.foeDie;
  if (!gate('foedie', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.boomDur, 3)) return;
  const scale = kind === 'grabber' ? C.grabberScale : 1;
  const pan = panOf(pos);
  tone({
    type: 'sawtooth', hz: C.screechHz * scale, to: C.screechDrop * scale,
    dur: C.screechDur, gain: C.screechGain,
    filter: 'bandpass', fhz: C.screechHz * scale, fto: C.screechDrop * scale,
    q: C.screechQ, pan
  });
  noise({ filter: 'lowpass', fhz: C.boomHz, fto: C.boomHz > C.boomDrop ? C.boomDrop : C.boomHz, dur: C.boomDur, gain: C.boomGain, pan });
  tone({ type: 'sine', hz: C.thumpHz, to: C.thumpDrop, dur: C.thumpDur, gain: C.thumpGain, pan });
}

/** How many hostiles have screeched in quick succession. */
let spawnStreak = 0;

/** Did a wave:warn arrive for the wave that is about to land. */
let warned = false;

/** Hostile arriving. A cluster climbs in pitch so a wave reads as a swarm. */
/**
 * A stinger holding its aim.
 *
 * Pitched UP across the whole wind up so it resolves at the shot, and panned
 * to where the ship is, so a player can tell which side it is coming from
 * without having found it yet. Low priority: if the mix is busy with a wave
 * this is allowed to drop, because the eye is still lit either way.
 * @param {{pos:*, seconds:number}} p
 */
function sFoeAim(p) {
  const C = SFX.foeAim;
  if (!gate('foeaim', C.cooldown)) return;
  const dur = p && typeof p.seconds === 'number' && isFinite(p.seconds) ? p.seconds : C.dur;
  if (!budget(PRI_LOW, dur, 1)) return;
  tone({
    type: 'sawtooth', hz: C.hz, to: C.rise, glide: dur,
    dur, gain: C.gain,
    filter: 'bandpass', fhz: C.bpHz, q: C.bpQ,
    pan: panOf(p && p.pos)
  });
}

function sFoeSpawn(kind) {
  if (kind === 'hauler') { sHaulerSpawn(); return; }
  const C = SFX.foeSpawn;
  if (since('foespawn') > C.streakResetAfter) spawnStreak = 0;
  if (!gate('foespawn', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur, 1)) return;
  const mul = Math.pow(C.streakStep, Math.min(spawnStreak, C.streakMax));
  spawnStreak++;
  tone({
    type: 'sawtooth', hz: C.hz * mul, to: C.rise * mul, glide: C.glide,
    dur: C.dur, gain: C.gain,
    filter: 'bandpass', fhz: C.bpHz * mul, q: C.bpQ
  });
}

/** Hostile got past. Deliberately unremarkable. */
function sFoeEscape(kind) {
  const C = SFX.foeEscape;
  if (!gate('foeescape', C.cooldown)) return;
  if (kind === 'hauler') {
    // Something that big leaving has to sound like something leaving.
    if (!budget(PRI_HIGH, C.haulerDur, 2)) return;
    noise({ filter: 'lowpass', fhz: C.haulerHz, fto: C.haulerDrop, dur: C.haulerDur, gain: C.haulerGain });
    tone({
      type: 'sine', hz: C.haulerToneHz, to: C.haulerToneDrop,
      dur: C.haulerToneDur, gain: C.haulerToneGain
    });
    return;
  }
  if (!budget(PRI_LOW, C.dur, 1)) return;
  noise({ filter: 'lowpass', fhz: C.hz, fto: C.drop, dur: C.dur, gain: C.gain });
}

/**
 * Ore shattering. The pitch is the ore's own note, so a child learns the three
 * types by ear before they ever read the manifest.
 * @param {string} oreKey
 * @param {number} scale overall level
 * @param {*} pos
 * @param {boolean} pip play the "got it" flourish
 */
function oreVoice(oreKey) {
  const C = SFX.ore;
  // An own-property check, not `C[key] || fallback`. On a plain object literal
  // that lookup walks the prototype chain, so 'constructor', 'toString',
  // 'valueOf' and '__proto__' all return something truthy, the fallback never
  // fires, and every number derived from it comes out NaN. The `hz` guard is
  // belt and braces for a future entry that is missing a field.
  const has = typeof oreKey === 'string' &&
    Object.prototype.hasOwnProperty.call(C.byType, oreKey);
  const O = has ? C.byType[oreKey] : null;
  return (O && typeof O.hz === 'number' && isFinite(O.hz)) ? O : C.fallback;
}

/** Sources a shatter starts, so the voice budget can be told the truth. */
function shatterCost(pip) {
  return 1 + SFX.ore.partials.length + (pip ? 1 : 0);
}

function sShatter(oreKey, scale, pos, pip) {
  const C = SFX.ore;
  const O = oreVoice(oreKey);
  const pan = panOf(pos);

  noise({
    fhz: O.noiseHz, fto: O.noiseHz * C.crackSweep, q: O.noiseQ,
    dur: C.crackDur, gain: C.crackGain * scale, pan
  });

  for (let i = 0; i < C.partials.length; i++) {
    tone({
      type: 'triangle', hz: O.hz * C.partials[i],
      dur: O.ring * (1 - i * C.partialDecay), gain: C.toneGain * C.partialGains[i] * O.tone * scale,
      attack: 0.002, pan
    });
  }

  if (pip) {
    tone({
      type: 'sine', hz: O.hz, to: O.hz * C.pipMul, glide: C.pipDur,
      dur: C.pipDur, gain: C.pipGain * scale, delay: C.pipDelay, pan
    });
  }
}

/** Ore mined. */
function sMine(oreKey, pos) {
  if (!gate('mine', SFX.ore.cooldown)) return;
  // The ore's own ring, not ferrite's. Aetherite rings for 0.42s and was
  // being booked against the budget as if it lasted 0.16.
  if (!budget(PRI_LOW, oreVoice(oreKey).ring, shatterCost(true))) return;
  sShatter(oreKey, 1, pos, true);
}

/**
 * Flew into a chunk. Quiet, because the hull hit that follows carries the
 * moment. When the hit is inside the grace window there is no damage event at
 * all, so the chunk gets a bare clang off the plating instead: something
 * happened, it just did not cost anything.
 * @param {string} oreKey
 * @param {*} pos
 * @param {boolean} damaged
 */
function sRockCrash(oreKey, pos, damaged) {
  const graced = damaged === false;
  if (!budget(PRI_LOW, oreVoice(oreKey).ring, shatterCost(false) + (graced ? 1 : 0))) return;
  sShatter(oreKey, SFX.ore.crashScale, pos, false);
  if (graced) {
    const C = SFX.damage;
    tone({
      type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur * C.gracedDurMul,
      gain: C.thudGain * C.gracedGainMul, attack: C.thudAttack, pan: panOf(pos)
    });
  }
}

/** Shot ore with nowhere to put it. The shatter, then a flat refusal. */
function sHoldFull(oreKey, pos) {
  const C = SFX.holdFull;
  if (!gate('holdfull', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur * 2 + C.gap, shatterCost(false) + 2)) return;
  sShatter(oreKey, C.shatterScale, pos, false);
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz, delay: 0.04 });
  tone({ type: 'square', hz: C.drop, dur: C.dur + 0.04, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz, delay: 0.04 + C.gap });
}

/** Has the low hull warning already gone off this leg. */
let hullWarned = false;

/**
 * Hull damage. A common thud plus a layer that names the cause, so a child
 * can tell a rock from a bolt from a ram with their eyes shut.
 * @param {Object} p
 */
function sDamage(p) {
  const C = SFX.damage;
  if (!gate('damage', C.cooldown)) return;
  // Two common layers, plus up to two more for the layer that names the cause.
  if (!budget(PRI_HIGH, C.thudDur, 4)) return;

  const amount = (p && typeof p.amount === 'number' && isFinite(p.amount)) ? p.amount : C.refAmount;
  let g = amount / C.refAmount;
  if (g < C.gainMin) g = C.gainMin;
  if (g > C.gainMax) g = C.gainMax;

  tone({ type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur, gain: C.thudGain * g, attack: 0.002 });
  noise({ filter: 'lowpass', fhz: C.bedHz, dur: C.bedDur, gain: C.bedGain * g });

  const src = p && p.source;
  if (src === 'bolt') {
    tone({
      type: 'sawtooth', hz: C.bolt.hz, to: C.bolt.drop, dur: C.bolt.dur, gain: C.bolt.gain * g,
      filter: 'bandpass', fhz: C.bolt.bpHz, q: C.bolt.bpQ
    });
  } else if (src === 'ram') {
    bell({ hz: C.ram.hz, ratio: C.ram.ratio, index: C.ram.index, dur: C.ram.dur, gain: C.ram.gain * g });
  } else if (src === 'grab') {
    tone({
      type: 'square', hz: C.grab.hz, to: C.grab.drop, dur: C.grab.dur, gain: C.grab.gain * g,
      filter: 'lowpass', fhz: C.grab.lowpassHz
    });
  } else {
    // Rock, and anything a future module invents. Gravel is a safe default.
    noise({ fhz: C.rock.hz, q: C.rock.q, dur: C.rock.dur, gain: C.rock.gain * g });
  }

  // The engine stumbles as the hit lands, which is what ducking the bed under
  // the thud sounds like from inside the gondola.
  const E = AUDIO.engine;
  duck(Math.max(C.duck, E.stumbleDepth), C.duckHold + E.stumbleHold);

  // Hull running low, said once per leg and only on the way down.
  const A = SFX.hullAlarm;
  const hull = p && typeof p.hull === 'number' ? p.hull : null;
  const hullMax = p && typeof p.hullMax === 'number' && p.hullMax > 0 ? p.hullMax : null;
  if (!hullWarned && hull !== null && hullMax !== null && hull / hullMax <= A.at && hull > 0) {
    hullWarned = true;
    for (let i = 0; i < A.reps; i++) {
      tone({
        type: 'square', hz: A.hz, dur: A.dur, gain: A.gain,
        delay: A.delay + i * (A.dur + A.gap), filter: 'lowpass', fhz: A.lowpassHz
      });
    }
  }
}

/** Repairs. Warm and quiet, a nice surprise rather than an announcement. */
function sHeal() {
  const C = SFX.heal;
  if (!budget(PRI_LOW, C.dur * C.notes.length, C.notes.length)) return;
  for (let i = 0; i < C.notes.length; i++) {
    tone({ type: 'sine', hz: C.notes[i], dur: C.dur, gain: C.gain, delay: i * C.gap });
  }
}

/** Run aborted. A heavy sigh and a turn for home, not a death. */
function sAbort() {
  const C = SFX.abort;
  stopLatch();
  budget(PRI_ALWAYS, C.groanDur, 4);
  tone({
    type: 'sawtooth', hz: C.groanHz, to: C.groanDrop, dur: C.groanDur, gain: C.groanGain,
    filter: 'lowpass', fhz: C.groanLowpassHz, q: C.groanLowpassQ
  });
  noise({ filter: 'lowpass', fhz: C.boomHz, dur: C.boomDur, gain: C.boomGain });
  bell({
    hz: C.bellHz, ratio: C.bellRatio, index: C.bellIndex,
    dur: C.bellDur, gain: C.bellGain, delay: C.bellDelay
  });
  duck(C.duck, C.duckHold);
}

/**
 * The wave klaxon. Two alternating tones, the shape every child on earth
 * already reads as an alarm, lowpassed hard so it is urgent and not piercing.
 */
function sKlaxon() {
  const C = SFX.klaxon;
  if (!gate('klaxon', C.cooldown)) return;
  const step = C.blast + C.gap;
  budget(PRI_ALWAYS, C.pattern.length * step, C.pattern.length * 2);
  for (let i = 0; i < C.pattern.length; i++) {
    const hz = C.pattern[i] ? C.hzHigh : C.hzLow;
    const at = i * step;
    tone({
      type: 'sawtooth', hz, to: hz * C.droop, dur: C.blast, gain: C.gain, delay: at,
      attack: 0.012, filter: 'lowpass', fhz: C.lowpassHz, q: C.lowpassQ
    });
    // An octave below for weight. A klaxon with no bottom sounds like a toy.
    tone({
      type: 'square', hz: hz / 2, to: (hz / 2) * C.droop, dur: C.blast,
      gain: C.gain * C.subGain, delay: at, attack: 0.012,
      filter: 'lowpass', fhz: C.lowpassHz, q: 1
    });
  }
  duck(C.duck, C.pattern.length * step);
}

/** The wave landing, when the klaxon already did the warning. */
function sWaveStart() {
  const C = SFX.waveStart;
  if (!budget(PRI_HIGH, C.noiseDur, 2)) return;
  tone({ type: 'sine', hz: C.hz, dur: C.dur, gain: C.gain, attack: C.attack });
  noise({ filter: 'lowpass', fhz: C.noiseHz, dur: C.noiseDur, gain: C.noiseGain, attack: C.noiseAttack });
}

/** Wave cleared. Rising bells, longer and fuller for the last one. */
function sWaveClear(last) {
  const C = SFX.waveClear;
  const notes = last ? C.notes.concat([C.lastNote]) : C.notes;
  const dur = last ? C.lastDur : C.dur;
  if (!budget(PRI_HIGH, dur, notes.length * 2)) return;
  for (let i = 0; i < notes.length; i++) {
    bell({ hz: notes[i], ratio: C.ratio, index: C.index, dur, gain: C.gain, delay: i * C.gap });
  }
}

/** Cast off. A ship's horn: low, warm, and nothing like the klaxon. */
function sLegStart() {
  const C = SFX.legStart;
  budget(PRI_ALWAYS, C.dur, 2);
  tone({
    type: 'sawtooth', hz: C.hz, dur: C.dur, gain: C.gain, attack: C.attack,
    filter: 'lowpass', fhz: C.lowpassHz, q: C.lowpassQ
  });
  tone({
    type: 'sawtooth', hz: C.hz * C.fifthMul, dur: C.dur, gain: C.gain * C.fifthGain,
    attack: C.attack, filter: 'lowpass', fhz: C.lowpassHz, q: C.lowpassQ
  });
  duck(C.duck, C.dur);
}

/** The dock is in sight. A bell heard across a lot of open sky. */
function sDockApproach() {
  const C = SFX.dockApproach;
  if (!gate('dockapproach', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.dur, 2)) return;
  bell({ hz: C.hz, ratio: C.ratio, index: C.index, dur: C.dur, gain: C.gain, lowpassHz: C.lowpassHz });
}

/** Moored. The payoff sound of the whole loop. */
function sDockBell() {
  const C = SFX.dockMoor;
  if (!gate('dockmoor', C.cooldown)) return;
  budget(PRI_ALWAYS, C.dur, 6);

  // Getting paid and mooring both land in the same frame at arrival, and two
  // sets of FM bells struck together is a chord nobody chose. Let the payment
  // finish, then ring. If there was no payment this is imperceptible.
  const lead = since('deliver') < C.afterDeliverDelay ? C.afterDeliverDelay : 0;

  bell({
    hz: C.hz, ratio: C.ratio, index: C.index, indexDecay: C.indexDecay,
    dur: C.dur, gain: C.gain, delay: lead
  });
  bell({
    hz: C.hz, ratio: C.ratio, index: C.strike2Index, indexDecay: C.indexDecay,
    dur: C.dur, gain: C.strike2Gain, delay: lead + C.strike2Delay
  });
  tone({
    type: 'sine', hz: C.bodyHz, dur: C.bodyDur, gain: C.bodyGain,
    attack: C.bodyAttack, delay: lead
  });
  noise({
    fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain,
    delay: lead + C.clankDelay
  });
  duck(C.duck, lead + C.duckHold);
}

/** Paid. Bells, a shimmer of coin, and the stamp of the ledger. */
function sDeliver() {
  const C = SFX.deliver;
  lastAt['deliver'] = now();
  budget(PRI_ALWAYS, C.durs[C.durs.length - 1], C.notes.length * 2 + 2);
  for (let i = 0; i < C.notes.length; i++) {
    bell({
      hz: C.notes[i], ratio: C.ratio, index: C.index,
      dur: C.durs[i], gain: C.gains[i], delay: i * C.gap
    });
  }
  noise({ fhz: C.shimmerHz, q: C.shimmerQ, dur: C.shimmerDur, gain: C.shimmerGain, delay: C.gap });
  tone({ type: 'sine', hz: C.stampHz, to: C.stampDrop, dur: C.stampDur, gain: C.stampGain });
  duck(C.duck, C.duckHold);
}

/* ---------- the grabber ---------- */

/** The running wind up voice, so it can be cut off the moment it resolves. */
let latchVoice = null;
let latchTimer = null;

/**
 * A grabber has latched on and is winding up. A rising servo whir that means
 * "shoot me, quickly". It is stopped by whatever resolves it.
 * @param {*} pos
 */
function sLatch(pos) {
  const C = SFX.latch;
  stopLatch();
  if (!live()) return;
  const pan = panOf(pos);
  if (!budget(PRI_HIGH, C.windup, 3)) return;
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain, pan });

  try {
    const t0 = now();
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(safeHz(C.hz), t0);
    osc.frequency.exponentialRampToValueAtTime(safeHz(C.rise), t0 + C.windup);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = safeHz(C.lowpassHz);
    lp.Q.value = C.lowpassQ;

    // Tremolo, which is what turns a rising tone into a piece of machinery.
    const trem = ctx.createOscillator();
    trem.type = C.tremoloType;
    trem.frequency.value = C.tremoloHz;
    const tremDepth = ctx.createGain();
    // A fraction of the voice's own level, never more, or the modulation
    // drives the gain negative and the whir turns into a buzzsaw.
    tremDepth.gain.value = C.gain * C.tremoloDepth;

    const g = ctx.createGain();
    g.gain.setValueAtTime(TINY, t0);
    g.gain.exponentialRampToValueAtTime(C.gain, t0 + 0.06);
    trem.connect(tremDepth);
    tremDepth.connect(g.gain);

    osc.connect(lp); lp.connect(g);
    const panner = outlet(g, pan);

    osc.start(t0); trem.start(t0);
    latchVoice = { osc, trem, g, lp, panner, tremDepth };

    // Nothing may run forever. If no event resolves the latch, this does.
    latchTimer = setTimeout(stopLatch, (C.windup + C.maxHold) * 1000);
  } catch (e) {
    latchVoice = null;
  }
}

/** Cut the wind up off cleanly, from wherever it is. */
function stopLatch() {
  if (latchTimer !== null) { clearTimeout(latchTimer); latchTimer = null; }
  const v = latchVoice;
  latchVoice = null;
  if (!v || !ctx) return;
  try {
    const t = now();
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(Math.max(TINY, v.g.gain.value), t);
    v.g.gain.exponentialRampToValueAtTime(TINY, t + 0.05);
    v.osc.stop(t + 0.08);
    v.trem.stop(t + 0.08);
    v.osc.onended = () => release(v.osc, v.lp, v.tremDepth, v.g, v.panner);
  } catch (e) { /* it was already stopping */ }
}

/** The grabber got something. Downward, unmistakably a loss. */
function sSteal(kind, pos) {
  const C = SFX.steal;
  stopLatch();
  const pan = panOf(pos);

  // A grab that found nothing is not a loss. The screen says "drifter found
  // nothing" at this exact moment, and playing the full descending loss sound
  // over that tells a child they lost something when they did not.
  if (kind === 'nothing') {
    const E = C.empty;
    if (!budget(PRI_HIGH, E.hollowDur, 2)) return;
    noise({ fhz: E.clankHz, q: E.clankQ, dur: E.clankDur, gain: E.clankGain, pan });
    tone({
      type: 'square', hz: E.hollowHz, to: E.hollowDrop, dur: E.hollowDur,
      gain: E.hollowGain, filter: 'lowpass', fhz: E.lowpassHz, pan
    });
    return;
  }

  if (!budget(PRI_HIGH, C.slurpDur, 2)) return;
  tone({
    type: 'sawtooth', hz: C.slurpHz, to: C.slurpDrop, dur: C.slurpDur, gain: C.slurpGain,
    filter: 'lowpass', fhz: C.slurpLowpassHz, q: C.slurpLowpassQ, pan
  });
  tone({ type: 'sine', hz: C.clunkHz, to: C.clunkDrop, dur: C.clunkDur, gain: C.clunkGain, pan });
  duck(C.duck, C.duckHold);
}

/** Shot off in time. Bright and rising, so it lands as a save. */
function sShakeoff(pos) {
  const C = SFX.shakeoff;
  stopLatch();
  budget(PRI_HIGH, C.clangDur, 3);
  const pan = panOf(pos);
  bell({ hz: C.clangHz, ratio: C.clangRatio, index: C.clangIndex, dur: C.clangDur, gain: C.clangGain, pan });
  tone({
    type: 'sine', hz: C.pipHz, to: C.pipRise, glide: C.pipDur,
    dur: C.pipDur, gain: C.pipGain, delay: C.pipDelay, pan
  });
}

/* ---------- the hauler ---------- */

/** The hauler coming out of the cloud. A foghorn, an octave below anything else. */
function sHaulerSpawn() {
  const C = SFX.hauler;
  if (!gate('haulerspawn', C.spawnCooldown)) return;
  budget(PRI_ALWAYS, C.spawnDur, 2);
  tone({
    type: 'sawtooth', hz: C.spawnHz, to: C.spawnDrop, dur: C.spawnDur, gain: C.spawnGain,
    attack: 0.08, filter: 'lowpass', fhz: C.spawnLowpassHz, q: 1.2
  });
  tone({
    type: 'square', hz: C.spawnHz * C.spawnSubMul, to: C.spawnDrop * C.spawnSubMul,
    dur: C.spawnDur, gain: C.spawnGain * C.spawnSubGain, attack: 0.08,
    filter: 'lowpass', fhz: C.spawnLowpassHz
  });
  duck(C.duck, C.spawnDur);
}

/** The hauler going down. Long, low, and worth the trouble it took. */
function sHaulerDie(pos) {
  const C = SFX.hauler;
  if (!gate('haulerdie', C.dieCooldown)) return;
  budget(PRI_ALWAYS, C.dieDur, 3);
  const pan = panOf(pos);
  noise({ filter: 'lowpass', fhz: C.dieHz, fto: C.dieDrop, dur: C.dieDur, gain: C.dieGain, pan });
  tone({
    type: 'sawtooth', hz: C.groanHz, to: C.groanDrop, dur: C.groanDur, gain: C.groanGain,
    filter: 'lowpass', fhz: C.groanLowpassHz, q: 1, pan
  });
  tone({ type: 'sine', hz: C.subHz, to: C.subDrop, dur: C.subDur, gain: C.subGain, pan });
  duck(C.duck, C.duckHold);
}

/* ---------- ship systems ---------- */

/**
 * A system knocked loose, or handed back. Two different shapes, because
 * "something broke" and "you have it back" must never be confusable.
 * @param {Object} p
 */
function sSystem(p) {
  const C = SFX.system;
  const down = !!(p && p.down);
  if (!budget(PRI_HIGH, down ? C.downDur : C.upDur, down ? 2 : 1)) return;
  if (down) {
    tone({
      type: 'sawtooth', hz: C.downHz, to: C.downDrop, dur: C.downDur, gain: C.downGain,
      filter: 'lowpass', fhz: C.downLowpassHz, q: 2
    });
    noise({ fhz: C.grindHz, q: C.grindQ, dur: C.grindDur, gain: C.grindGain });
    duck(C.duck, C.duckHold);
    if (p && p.system === 'engine') engineFault = true;
  } else {
    tone({ type: 'sine', hz: C.upHz, to: C.upRise, glide: C.upDur, dur: C.upDur, gain: C.upGain });
    if (p && p.system === 'engine') engineFault = false;
  }
}

/** Repairs made in flight. Steam, a spanner, and the hull coming back. */
function sPatch() {
  const C = SFX.patch;
  if (!budget(PRI_HIGH, C.hissDur, 2)) return;
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain });
  noise({ fhz: C.hissHz, fto: C.hissDrop, q: C.hissQ, dur: C.hissDur, gain: C.hissGain, attack: C.hissAttack });
  sHeal();
}

/** Ore lined up to hit us. Said once a leg, so it teaches and then shuts up. */
function sRockNear() {
  const C = SFX.rockNear;
  if (!gate('rocknear', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.dur * C.reps + C.gap, C.reps)) return;
  for (let i = 0; i < C.reps; i++) {
    tone({
      type: 'square', hz: C.hz, dur: C.dur, gain: C.gain,
      delay: i * (C.dur + C.gap), filter: 'lowpass', fhz: C.lowpassHz
    });
  }
}

/* ---------- deck and menus ---------- */

function sSell() {
  const C = SFX.sell;
  if (!budget(PRI_HIGH, C.dur, C.notes.length * 2 + 1)) return;
  for (let i = 0; i < C.notes.length; i++) {
    bell({ hz: C.notes[i], ratio: C.ratio, index: C.index, dur: C.dur, gain: C.gain, delay: i * C.gap });
  }
  noise({ fhz: C.shimmerHz, q: C.shimmerQ, dur: C.shimmerDur, gain: C.shimmerGain, delay: C.gap });
}

/** A tutorial card appeared. Small enough to stop noticing. */
function sTutorialStep() {
  const C = SFX.tutorial;
  if (!gate('tutstep', C.stepCooldown)) return;
  if (!budget(PRI_HIGH, C.stepDur, 2)) return;
  bell({ hz: C.stepHz, ratio: C.stepRatio, index: C.stepIndex, dur: C.stepDur, gain: C.stepGain });
}

/** A lesson paid out. */
function sTutorialReward() {
  const C = SFX.tutorial;
  if (!budget(PRI_HIGH, C.rewardDur, C.rewardNotes.length * 2)) return;
  for (let i = 0; i < C.rewardNotes.length; i++) {
    bell({
      hz: C.rewardNotes[i], ratio: C.rewardRatio, index: C.rewardIndex,
      dur: C.rewardDur, gain: C.rewardGain, delay: i * C.rewardGap
    });
  }
}

/** Training over. The only fanfare in the game. */
function sTutorialDone() {
  const C = SFX.tutorial;
  budget(PRI_ALWAYS, C.doneDur, C.doneNotes.length * 2);
  for (let i = 0; i < C.doneNotes.length; i++) {
    bell({
      hz: C.doneNotes[i], ratio: C.doneRatio, index: C.doneIndex,
      dur: C.doneDur, gain: C.doneGain, delay: i * C.doneGap
    });
  }
}

function sClick() {
  const C = SFX.click;
  if (!gate('click', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur, 2)) return;
  noise({ fhz: C.tickHz, q: C.tickQ, dur: C.tickDur, gain: C.tickGain });
  tone({ type: 'sine', hz: C.hz, dur: C.dur, gain: C.gain });
}

function sDeny() {
  const C = SFX.deny;
  if (!gate('deny', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.dur * 2 + C.gap, 2)) return;
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz });
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz, delay: C.gap });
}

function sCraft() {
  const C = SFX.craft;
  if (!budget(PRI_HIGH, C.steamDur, 3)) return;
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain });
  noise({ fhz: C.steamHz, fto: C.steamDrop, q: C.steamQ, dur: C.steamDur, gain: C.steamGain, attack: C.steamAttack });
  tone({ type: 'sine', hz: C.pipHz, to: C.pipRise, glide: C.pipDur, dur: C.pipDur, gain: C.pipGain, delay: C.pipDelay });
}

function sJob() {
  const C = SFX.job;
  if (!budget(PRI_HIGH, C.pipDur, 4)) return;
  tone({ type: 'sine', hz: C.thunkHz, to: C.thunkDrop, dur: C.thunkDur, gain: C.thunkGain });
  noise({ filter: 'lowpass', fhz: C.bedHz, dur: C.bedDur, gain: C.bedGain });
  bell({ hz: C.pipHz, ratio: C.pipRatio, index: C.pipIndex, dur: C.pipDur, gain: C.pipGain, delay: C.pipDelay });
}

function sBuy() {
  const C = SFX.buy;
  if (!budget(PRI_HIGH, C.bellDur, C.pips.length + 2)) return;
  for (let i = 0; i < C.pips.length; i++) {
    tone({
      type: 'square', hz: C.pips[i], dur: C.pipDur, gain: C.pipGain,
      delay: i * C.pipGap, filter: 'lowpass', fhz: C.pipLowpassHz
    });
  }
  bell({ hz: C.bellHz, ratio: C.bellRatio, index: C.bellIndex, dur: C.bellDur, gain: C.bellGain, delay: C.bellDelay });
}

function sView() {
  const C = SFX.view;
  if (!gate('view', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur, 2)) return;
  tone({ type: 'sine', hz: C.hz, to: C.drop, dur: C.dur, gain: C.gain });
  noise({ filter: 'lowpass', fhz: C.bedHz, dur: C.bedDur, gain: C.bedGain });
}

/* ============================================================
   MUTE
   ============================================================ */

let muteBtn = null;

/**
 * Make the button and the graph agree with `S.muted`.
 *
 * This function MUST NOT create an AudioContext. It is called from initAudio()
 * on the synchronous boot path, before the logbook has been read, and it used
 * to reach `ensure()` down the unmute branch. That built the whole graph and
 * started five oscillators at page load, with the master gain evaluated while
 * `S.muted` was still the default false. On a browser that permits autoplay
 * (an installed PWA, or any site with enough media engagement) a child who had
 * chosen SOUND OFF got a quarter of a second of engine on every launch, and
 * everyone else got "The AudioContext was not allowed to start" in the console.
 *
 * Starting audio is the gesture listeners' job and nobody else's.
 */
function applyMute() {
  if (muteBtn) {
    muteBtn.setAttribute('aria-pressed', S.muted ? 'true' : 'false');
    muteBtn.title = S.muted ? 'Sound off. Press M to turn it on.' : 'Sound on. Press M to turn it off.';
    muteBtn.classList.toggle('off', S.muted);
    // The visible words are the accessible name, so no aria-label: an
    // aria-label would override them and voice control could no longer
    // activate the button by the name a user can actually read on it.
    const label = muteBtn.querySelector('.ch-mute-label');
    if (label) label.textContent = S.muted ? 'SOUND OFF' : 'SOUND ON';
    const cross = muteBtn.querySelector('.ch-mute-cross');
    if (cross) cross.style.display = S.muted ? '' : 'none';
    const waves = muteBtn.querySelector('.ch-mute-waves');
    if (waves) waves.style.display = S.muted ? 'none' : '';
  }

  if (ctx && masterGain) {
    try {
      const t = now();
      const p = masterGain.gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(S.muted ? 0 : AUDIO.master, t + AUDIO.muteFade);
    } catch (e) { /* the fade is a nicety, not a requirement */ }
  }

  if (S.muted) {
    stopLatch();
    // Freeze the whole graph once the fade is done, so a muted game costs
    // nothing at all. Timing is generous, the fade is only tens of ms.
    setTimeout(() => {
      if (S.muted && ctx && ctx.state === 'running') {
        try { const pr = ctx.suspend(); if (pr && pr.catch) pr.catch(NOOP); } catch (e) { /* fine */ }
      }
    }, AUDIO.muteFade * 1000 + 60);
  }
}

/**
 * Flip the sound on or off.
 *
 * Unlike applyMute this MAY start audio, because a toggle is by definition a
 * user gesture: the player either clicked the button or pressed M.
 * @returns {boolean} the new muted value
 */
export function toggleMute() {
  S.muted = !S.muted;
  applyMute();
  if (!S.muted) onGesture();
  flashButton();
  saveGame();
  return S.muted;
}

/**
 * Draw the eye to the button for a moment.
 *
 * M is one key press away from a child mashing the keyboard on the title
 * screen, and the preference persists to the logbook, so a silent mute is a
 * plausible permanent "the game has no sound and I do not know why". The
 * button cannot shout, but it can move.
 */
function flashButton() {
  if (!muteBtn) return;
  muteBtn.classList.remove('flash');
  // Reading a layout property restarts the animation rather than doing nothing.
  void muteBtn.offsetWidth;
  muteBtn.classList.add('flash');
}

/**
 * Build the mute control.
 *
 * It lives in the top left, the one corner the HUD does not use, and it is
 * there on every screen. A speaker with a cross through it and the words
 * SOUND OFF, because a ten year old should not have to work out what a
 * crossed speaker means on its own. Reachable by tab, and by the M key.
 */
function buildMuteButton() {
  if (typeof document === 'undefined' || muteBtn) return;

  const M = AUDIO.mute;
  const style = document.createElement('style');
  style.id = 'ch-audio-style';
  style.textContent = [
    '#ch-mute{',
    // Top right, because style.css says in writing that the corner is shared
    // with "any button the ship bolts on later, such as mute". #viewbtn is
    // already parked there and belongs to someone else, so this stacks
    // directly under it and the two read as one right hand button column.
    'position:fixed;',
    'z-index:' + M.zIndex + ';',
    'top:calc(' + M.topPx + 'px + env(safe-area-inset-top,0px));',
    'right:calc(' + M.rightPx + 'px + env(safe-area-inset-right,0px));',
    'display:flex;align-items:center;gap:7px;',
    // Matches the touch target the rest of the HUD uses.
    'min-height:44px;padding:8px 12px;cursor:pointer;',
    // The repo's own tokens, not copies of their values.
    'font-family:"Share Tech Mono",ui-monospace,"Courier New",monospace;',
    'font-size:11px;letter-spacing:.12em;line-height:1;',
    'color:var(--ink);background:linear-gradient(180deg,#39434a,#232a2e);',
    'border:2px solid #0b0d0e;border-radius:3px;',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 3px 0 #0e1113;',
    '}',
    '#ch-mute:hover{background:linear-gradient(180deg,#44505a,#2a3237)}',
    '#ch-mute:active{transform:translateY(2px);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 1px 0 #0e1113}',
    '#ch-mute:focus-visible{outline:3px solid var(--glass);outline-offset:2px}',
    // Off is not merely dim, it is warning coloured. A child who muted the
    // game by mashing M on the title screen has to be able to spot the reason.
    '#ch-mute.off{color:var(--hot);border-color:var(--hot)}',
    '#ch-mute svg{display:block;flex:none}',
    '#ch-mute.flash{animation:chmuteflash ' + M.flashMs + 'ms ease-out 2}',
    '@keyframes chmuteflash{',
    '50%{box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 3px 0 #0e1113,0 0 0 4px var(--glass)}',
    '}'
  ].join('');
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'ch-mute';
  btn.type = 'button';
  btn.innerHTML =
    '<svg width="17" height="15" viewBox="0 0 17 15" aria-hidden="true" focusable="false">' +
      '<path d="M1 5h3l4-3.5v12L4 10H1z" fill="currentColor"/>' +
      '<g class="ch-mute-waves" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
        '<path d="M10.5 5.2a3.2 3.2 0 0 1 0 4.6"/>' +
        '<path d="M12.8 3a6.4 6.4 0 0 1 0 9"/>' +
      '</g>' +
      '<g class="ch-mute-cross" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
        '<path d="M11 5.5l4.5 4.5"/><path d="M15.5 5.5L11 10"/>' +
      '</g>' +
    '</svg>' +
    '<span class="ch-mute-label">SOUND ON</span>';

  btn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    toggleMute();
    // A mouse press must not leave focus parked here, or the space bar stops
    // firing the gun. A keyboard activation reports detail 0, and that focus
    // is the player's own doing, so it stays exactly where they put it.
    if (e.detail > 0) btn.blur();
  });

  document.body.appendChild(btn);
  muteBtn = btn;
}

/* ============================================================
   BOOT AND WIRING
   ============================================================ */

/**
 * Start the audio system.
 *
 * Call once from main.js after the DOM exists. Nothing is created until the
 * player's first gesture, so this is cheap and cannot be blocked by the
 * browser's autoplay policy. Never throws.
 *
 * @param {{airspeed?: () => number}} [opts]
 *   `airspeed` reports how fast she is actually going, as a fraction of full
 *   ahead. The engine pitches and loads off it. Passed in rather than
 *   imported so that the dependency runs one way only: audio listens to the
 *   game, the game never has to know audio is there. Leave it out and the
 *   engine falls back to being either on or off, which is what it did before
 *   she had a throttle.
 */
export function initAudio(opts) {
  if (booted) return;
  booted = true;

  if (opts && typeof opts.airspeed === 'function') airspeedSource = opts.airspeed;

  try {
    buildMuteButton();
    applyMute();
    wireGestures();
    wireBus();
  } catch (e) {
    // A broken audio module must never be able to take the game down.
    unavailable = true;
    if (typeof console !== 'undefined') console.error('audio failed to start', e);
  }
}

function wireGestures() {
  const opts = { capture: true, passive: true };
  window.addEventListener('pointerdown', () => {
    ptrDown = true;
    ptrLastX = ptrLastY = null;
    onGesture();
  }, opts);
  window.addEventListener('touchstart', onGesture, opts);

  window.addEventListener('keydown', e => {
    const k = (e.key || '').toLowerCase();
    keyState[k] = true;
    onGesture();
    // M for mute. Modified presses belong to the browser, not to us.
    if (k === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
      e.preventDefault();
      toggleMute();
    }
  }, true);

  window.addEventListener('keyup', e => { keyState[(e.key || '').toLowerCase()] = false; }, true);

  // A window that loses focus must not leave the engine straining forever.
  window.addEventListener('blur', () => {
    for (const k in keyState) keyState[k] = false;
    ptrLastX = ptrLastY = null;
    ptrDown = false;
  });

  // Forget where the pointer was whenever contact is made or broken. Without
  // this, lifting a finger at one edge and putting it down at the other counts
  // the whole screen as steering travel in a single tick, which is over ten
  // times full deflection and an audible engine surge every time a child
  // repositions their thumb.
  const liftPointer = () => { ptrDown = false; ptrLastX = ptrLastY = null; };
  window.addEventListener('pointerup', liftPointer, { passive: true });
  window.addEventListener('pointercancel', liftPointer, { passive: true });

  window.addEventListener('pointermove', e => {
    const x = e.clientX / Math.max(1, window.innerWidth) * 2 - 1;
    const y = -(e.clientY / Math.max(1, window.innerHeight) * 2 - 1);
    if (ptrLastX !== null && pointerSteers(e.pointerType)) {
      ptrTravelX += Math.abs(x - ptrLastX);
      ptrTravelY += Math.abs(y - ptrLastY);
    }
    ptrLastX = x; ptrLastY = y;
  }, { passive: true });

  // The browser may suspend the context whenever it likes. Pick it back up.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onGesture();
  });
}

/**
 * Is the player typing into something. There are no text fields in the game
 * today, but a future one must not eat the M key.
 * @param {*} el
 * @returns {boolean}
 */
function isTyping(el) {
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true;
}

/**
 * Subscribe to the bus.
 *
 * Every handler is defensive. Payload fields are read through guards, unknown
 * ore types fall back to a default note, and events this module has never
 * heard of are simply not subscribed to, so another module adding one cannot
 * break anything here.
 */
function wireBus() {
  /* Lifecycle */

  // The logbook is read after this module boots, so the saved mute preference
  // arrives late. `boot` fires once the state is settled, which is the moment
  // to make the button agree with it. There is no context yet at this point
  // and this must not create one.
  on('boot', () => applyMute());

  on('leg:start', () => {
    hullWarned = false;
    spawnStreak = 0;
    engineFault = false;
    warned = false;
    gunRun = 0;
    stopLatch();
    sLegStart();
  });

  on('leg:end', p => {
    stopLatch();
    engineFault = false;
    const crashed = !!(p && p.crashed);
    if (crashed) return;
    // The mooring is another module's work, and it moors from its own leg:end
    // handler. Listener order is not something to depend on, so the fallback
    // waits a tick: if nothing rang the bell by then, nothing is going to, and
    // a good run must always resolve with a sound.
    setTimeout(() => {
      if (since('dockmoor') > SFX.dockMoor.fallbackWindow) sDockBell();
    }, 0);
  });

  on('dock:approach', () => sDockApproach());
  on('dock:moor', () => sDockBell());

  /* Waves */
  // The klaxon belongs to the warning. Whether a warning happened is a fact,
  // not a stopwatch reading: the old code compared the time since the last
  // klaxon against a constant here that had to stay above LEG.waveWarnAt in a
  // completely unrelated part of data.js. Nudge the warning later and every
  // wave got two klaxons three seconds apart.
  on('wave:warn', () => { warned = true; sKlaxon(); });

  on('wave:start', () => {
    const hadWarning = warned;
    warned = false;
    if (hadWarning) sWaveStart();
    else sKlaxon();
  });

  on('wave:clear', p => sWaveClear(!!(p && p.last)));

  /* Player */
  on('gun:fire', p => sGun(p && p.level));
  on('ship:damage', p => sDamage(p));
  on('ship:heal', () => sHeal());
  on('ship:patch', () => sPatch());
  on('ship:system', p => sSystem(p));
  on('ship:abort', () => sAbort());

  /* Ore */
  on('rock:mine', p => sMine(p && p.ore, p && p.pos));
  on('rock:crash', p => sRockCrash(p && p.ore, p && p.pos, p ? p.damaged : undefined));
  on('rock:near', () => sRockNear());
  on('hold:full', p => sHoldFull(p && p.ore, p && p.pos));

  /* Hostiles */
  on('foe:spawn', p => sFoeSpawn(p && p.kind));
  on('foe:aim', p => sFoeAim(p));
  on('foe:hit', p => sFoeHit(p));
  on('foe:die', p => sFoeDie(p && p.kind, p && p.pos));
  on('foe:escape', p => sFoeEscape(p && p.kind));
  on('bolt:fire', p => sBolt(p && p.kind, p && p.pos));

  on('grabber:latch', p => sLatch(p && p.pos));
  on('grabber:steal', p => sSteal(p && p.kind, p && p.pos));
  on('grabber:shakeoff', p => sShakeoff(p && p.pos));

  /* Economy and deck */
  on('deliver', () => sDeliver());
  on('ui:click', () => { markUi(); sClick(); });
  on('ui:deny', () => { markUi(); sDeny(); });
  on('ui:craft', () => { markUi(); sCraft(); });
  on('ui:job', () => { markUi(); sJob(); });
  on('ui:jobreturn', () => { markUi(); sJob(); });
  on('ui:buy', () => { markUi(); sBuy(); });
  on('ui:sell', () => { markUi(); sSell(); });
  on('view:toggle', () => { markUi(); sView(); });

  /* Learning to fly */
  on('tutorial:step', () => sTutorialStep());
  on('tutorial:reward', () => sTutorialReward());
  on('tutorial:done', () => sTutorialDone());

  wireGenericClicks();
}

/** Audio clock time of the last specific deck sound. */
let uiSoundAt = -Infinity;
function markUi() { uiSoundAt = now(); }

/**
 * Not every button on the deck emits an event of its own, and a control that
 * makes no sound at all feels broken to a child. So any button press that did
 * not already produce a sound this tick gets the generic click.
 *
 * This watches the DOM rather than gameplay, so it needs nothing from anyone
 * and cannot break when the deck is rebuilt.
 */
function wireGenericClicks() {
  document.addEventListener('click', e => {
    if (!live()) return;
    const el = e.target && e.target.closest ? e.target.closest('button, [role="button"]') : null;
    if (!el || el.id === 'ch-mute' || el.disabled) return;
    // A specific sound already spoke for this press.
    if (now() - uiSoundAt < 0.05) return;
    sClick();
    // Bubble phase on purpose: the button's own handler runs first, so a
    // control with a proper sound of its own has already claimed the press.
  }, false);
}
