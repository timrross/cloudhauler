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

/** Priorities. High priority sounds get a bigger share of the voice budget. */
const PRI_LOW = 0;
const PRI_HIGH = 1;

/** Audio clock time at which each currently sounding voice finishes. */
const voiceEnds = [];

/**
 * Claim a voice slot, or refuse. Refusing is the point: during a wave it is
 * better to drop the fourteenth simultaneous sound than to let the mix turn
 * into mud and the limiter squash everything.
 * @param {number} priority
 * @param {number} dur seconds this voice will sound for
 * @returns {boolean}
 */
function budget(priority, dur) {
  const t = now();
  for (let i = voiceEnds.length - 1; i >= 0; i--) {
    if (voiceEnds[i] <= t) voiceEnds.splice(i, 1);
  }
  const cap = priority >= PRI_HIGH ? AUDIO.voices.hard : AUDIO.voices.soft;
  if (voiceEnds.length >= cap) return false;
  voiceEnds.push(t + dur);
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
  } else {
    node.connect(sfxBus);
  }
  return node;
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
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(safeHz(o.fhz), t0);
      if (o.fto) f.frequency.exponentialRampToValueAtTime(safeHz(o.fto), t0 + o.dur);
      if (o.q) f.Q.value = o.q;
      tail.connect(f);
      tail = f;
    }
    tail.connect(g);
    outlet(g, o.pan);

    osc.start(t0);
    osc.stop(t0 + o.dur + 0.05);
    osc.onended = () => { try { g.disconnect(); } catch (e) { /* already gone */ } };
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
    outlet(g, o.pan);

    src.start(t0, off);
    src.stop(t0 + o.dur + 0.05);
    src.onended = () => { try { g.disconnect(); } catch (e) { /* already gone */ } };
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
    if (o.lowpassHz) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = safeHz(o.lowpassHz);
      tail.connect(f);
      tail = f;
    }
    tail.connect(g);
    outlet(g, o.pan);

    carrier.start(t0); mod.start(t0);
    carrier.stop(t0 + o.dur + 0.05); mod.stop(t0 + o.dur + 0.05);
    carrier.onended = () => {
      try { g.disconnect(); modDepth.disconnect(); } catch (e) { /* already gone */ }
    };
  } catch (e) { /* no bell today */ }
}

/**
 * Duck the engine bed so something important can be heard over it.
 * @param {number} depth 0..1
 * @param {number} hold seconds at the bottom
 */
function duck(depth, hold) {
  if (!live() || !engineDuck) return;
  try {
    const t = now();
    const D = AUDIO.duck;
    const floor = Math.max(0.05, 1 - depth);
    const p = engineDuck.gain;
    const current = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(current, t);
    p.linearRampToValueAtTime(floor, t + D.attack);
    p.setValueAtTime(floor, t + D.attack + hold);
    p.linearRampToValueAtTime(1, t + D.attack + hold + D.release);
  } catch (e) { /* the bed stays where it is */ }
}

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
let engHiss = null, engChugLfo = null, engChugDepth = null;
let engChug = null, engLow = null, engLevel = null, engPan = null;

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

  // Exhaust hiss.
  if (noiseBuf) {
    engHiss = ctx.createBufferSource();
    engHiss.buffer = noiseBuf;
    engHiss.loop = true;
    const bpHiss = ctx.createBiquadFilter();
    bpHiss.type = 'bandpass';
    bpHiss.frequency.value = safeHz(E.hissHz);
    bpHiss.Q.value = E.hissQ;
    const gHiss = ctx.createGain();
    gHiss.gain.value = E.hissGain;
    engHiss.connect(bpHiss); bpHiss.connect(gHiss); gHiss.connect(engChug);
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
  if (engHiss) engHiss.start(t, Math.random() * Math.max(0.01, noiseBuf.duration - 0.05));
}

/**
 * Steering, observed rather than asked for.
 *
 * This module does not import the flight simulation, so it watches the same
 * hands the simulation does. Keys give an exact axis. For a mouse or a finger
 * it uses how fast the pointer is moving rather than where it is, because a
 * ship parked against the edge of the box is not being steered hard, it is
 * just parked, and an engine that sat at full strain there would be wrong.
 */
const keyState = Object.create(null);
const STEER_KEYS = {
  a: [-1, 0], arrowleft: [-1, 0],
  d: [1, 0], arrowright: [1, 0],
  w: [0, 1], arrowup: [0, 1],
  s: [0, -1], arrowdown: [0, -1]
};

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

/** @returns {{ax:number, ay:number}} keyboard steering, each -1..1 */
function keyAxes() {
  let ax = 0, ay = 0;
  for (const k in STEER_KEYS) {
    if (keyState[k]) { ax += STEER_KEYS[k][0]; ay += STEER_KEYS[k][1]; }
  }
  return { ax: ax < -1 ? -1 : (ax > 1 ? 1 : ax), ay: ay < -1 ? -1 : (ay > 1 ? 1 : ay) };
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

  // Throttle: moored on the deck, open under way.
  const wanted = flying ? 1 : 0;
  const tau = wanted > throttle ? E.spoolUp : E.spoolDown;
  throttle += (wanted - throttle) * (1 - Math.exp(-dt / tau));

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
  const glide = E.glide / 3; // setTargetAtTime reaches 95 percent in about 3 tau

  try {
    engFund.frequency.setTargetAtTime(safeHz(hz), t, glide);
    engBody.frequency.setTargetAtTime(safeHz(hz * E.bodyMul), t, glide);
    engClatter.frequency.setTargetAtTime(safeHz(hz * E.clatterMul), t, glide);
    engClatterBand.frequency.setTargetAtTime(safeHz(hz * E.clatterMul), t, glide);
    engChugLfo.frequency.setTargetAtTime(safeHz(hz * E.chugRatio), t, glide);

    // The filter opens as the engine works, which is what effort sounds like.
    engLow.frequency.setTargetAtTime(safeHz(E.lowpassHz + strain * throttle * E.lowpassStrainHz), t, 0.12);

    const level = (E.levelIdle + throttle * (E.levelCruise - E.levelIdle)) * E.gain *
      (fault ? E.faultLevelMul : 1);
    engLevel.gain.setTargetAtTime(level, t, 0.1);

    // A broken drive chugs much harder. You can hear that it is broken.
    engChugDepth.gain.setTargetAtTime(-E.chugDepth * (fault ? E.faultChugMul : 1), t, 0.2);

    if (engPan) engPan.pan.setTargetAtTime(lean * E.pan, t, 0.1);
  } catch (e) {
    // A context that has gone away mid-tick. Stop trying to drive it.
    stopTicker();
  }
}

function stopTicker() {
  if (ticker !== null) { clearInterval(ticker); ticker = null; }
}

/* ============================================================
   SOUNDS
   ============================================================ */

const SFX = AUDIO.sfx;

/** Player gun. A mechanical thump, never a laser. */
function sGun(level) {
  const C = SFX.gun;
  if (!gate('gun', C.cooldown)) return;
  if (!budget(PRI_LOW, C.bodyDur)) return;
  const n = Math.max(0, (level || 1) - 1);
  tone({
    type: 'triangle', hz: C.bodyHz + n * C.levelHz, to: C.bodyDrop,
    dur: Math.max(0.04, C.bodyDur + n * C.levelDur), gain: C.bodyGain, attack: 0.002
  });
  noise({ fhz: C.clickHz, fto: C.clickDrop, q: C.clickQ, dur: C.clickDur, gain: C.clickGain });
}

/** Hostile shot. Thin and high, so you can tell it from your own gun. */
function sBolt(kind, pos) {
  const C = SFX.bolt;
  const pan = panOf(pos);
  if (kind === 'hauler') {
    // A hauler fires shells, not darts. Lower, fatter, and slower to leave.
    const H = SFX.hauler;
    if (!gate('shell', C.cooldown)) return;
    if (!budget(PRI_LOW, H.shellDur)) return;
    tone({
      type: 'sawtooth', hz: H.shellHz, to: H.shellDrop, dur: H.shellDur, gain: H.shellGain,
      filter: 'lowpass', fhz: 1100, q: 1.5, pan
    });
    return;
  }
  if (!gate('bolt', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur)) return;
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
      if (!budget(PRI_LOW, H.blockDur)) return;
      noise({ fhz: H.blockHz, q: H.blockQ, dur: H.blockDur, gain: H.blockGain, pan });
      tone({
        type: 'square', hz: H.blockPipHz, to: H.blockPipDrop,
        dur: H.blockPipDur, gain: H.blockPipGain, filter: 'lowpass', fhz: 700, pan
      });
      return;
    }
    // The drive pod. This one counts, so it rings.
    if (!gate('weak', SFX.foeHit.cooldown)) return;
    if (!budget(PRI_HIGH, H.weakDur)) return;
    bell({ hz: H.weakHz, ratio: H.weakRatio, index: H.weakIndex, dur: H.weakDur, gain: H.weakGain, pan });
    return;
  }

  const C = SFX.foeHit;
  if (!gate('foehit', C.cooldown)) return;
  if (!budget(PRI_LOW, C.tickDur)) return;
  noise({ fhz: C.tickHz, q: C.tickQ, dur: C.tickDur, gain: C.tickGain, pan });
  tone({ type: 'square', hz: C.pipHz, to: C.pipDrop, dur: C.pipDur, gain: C.pipGain, pan });
}

/** Hostile destroyed. The screech and the bang. */
function sFoeDie(kind, pos) {
  if (kind === 'hauler') { sHaulerDie(pos); return; }
  const C = SFX.foeDie;
  if (!gate('foedie', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.boomDur)) return;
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

/** Hostile arriving. A cluster climbs in pitch so a wave reads as a swarm. */
function sFoeSpawn(kind) {
  if (kind === 'hauler') { sHaulerSpawn(); return; }
  const C = SFX.foeSpawn;
  if (since('foespawn') > C.streakResetAfter) spawnStreak = 0;
  if (!gate('foespawn', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur)) return;
  const mul = Math.pow(C.streakStep, Math.min(spawnStreak, C.streakMax));
  spawnStreak++;
  tone({
    type: 'sawtooth', hz: C.hz * mul, to: C.rise * mul, glide: C.glide,
    dur: C.dur, gain: C.gain,
    filter: 'bandpass', fhz: C.bpHz * mul, q: C.bpQ
  });
}

/** Hostile got past. Deliberately unremarkable. */
function sFoeEscape() {
  const C = SFX.foeEscape;
  if (!gate('foeescape', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur)) return;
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
function sShatter(oreKey, scale, pos, pip) {
  const C = SFX.ore;
  const O = C[oreKey] || C.fallback;
  const pan = panOf(pos);

  noise({
    fhz: O.noiseHz, fto: O.noiseHz * 0.45, q: O.noiseQ,
    dur: C.crackDur, gain: C.crackGain * scale, pan
  });

  for (let i = 0; i < C.partials.length; i++) {
    tone({
      type: 'triangle', hz: O.hz * C.partials[i],
      dur: O.ring * (1 - i * 0.22), gain: C.toneGain * C.partialGains[i] * O.tone * scale,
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
  if (!budget(PRI_LOW, SFX.ore.ferrite.ring)) return;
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
  if (!budget(PRI_LOW, SFX.ore.crackDur)) return;
  sShatter(oreKey, SFX.ore.crashScale, pos, false);
  if (damaged === false) {
    const C = SFX.damage;
    tone({
      type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur * 0.5,
      gain: C.thudGain * 0.4, attack: 0.002, pan: panOf(pos)
    });
  }
}

/** Shot ore with nowhere to put it. The shatter, then a flat refusal. */
function sHoldFull(oreKey, pos) {
  const C = SFX.holdFull;
  if (!gate('holdfull', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur * 2 + C.gap)) return;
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
  if (!budget(PRI_HIGH, C.thudDur)) return;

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
      tone({ type: 'square', hz: A.hz, dur: A.dur, gain: A.gain, delay: 0.35 + i * (A.dur + A.gap), filter: 'lowpass', fhz: 2200 });
    }
  }
}

/** Repairs. Warm and quiet, a nice surprise rather than an announcement. */
function sHeal() {
  const C = SFX.heal;
  if (!budget(PRI_LOW, C.dur * C.notes.length)) return;
  for (let i = 0; i < C.notes.length; i++) {
    tone({ type: 'sine', hz: C.notes[i], dur: C.dur, gain: C.gain, delay: i * C.gap });
  }
}

/** Run aborted. A heavy sigh and a turn for home, not a death. */
function sAbort() {
  const C = SFX.abort;
  stopLatch();
  tone({
    type: 'sawtooth', hz: C.groanHz, to: C.groanDrop, dur: C.groanDur, gain: C.groanGain,
    filter: 'lowpass', fhz: C.groanLowpassHz, q: 1
  });
  noise({ filter: 'lowpass', fhz: C.boomHz, dur: C.boomDur, gain: C.boomGain });
  bell({ hz: C.bellHz, ratio: 1.41, index: 2, dur: C.bellDur, gain: C.bellGain, delay: C.bellDelay });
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
  // The hostiles arriving under the klaxon would just be mush.
  lastAt['foespawn'] = now() + C.pattern.length * step * 0.6;
}

/** The wave landing, when the klaxon already did the warning. */
function sWaveStart() {
  const C = SFX.waveStart;
  if (!budget(PRI_HIGH, C.noiseDur)) return;
  tone({ type: 'sine', hz: C.hz, dur: C.dur, gain: C.gain, attack: 0.02 });
  noise({ filter: 'lowpass', fhz: C.noiseHz, dur: C.noiseDur, gain: C.noiseGain, attack: 0.03 });
}

/** Wave cleared. Rising bells, longer and fuller for the last one. */
function sWaveClear(last) {
  const C = SFX.waveClear;
  const notes = last ? C.notes.concat([C.lastNote]) : C.notes;
  const dur = last ? C.lastDur : C.dur;
  for (let i = 0; i < notes.length; i++) {
    bell({ hz: notes[i], ratio: C.ratio, index: C.index, dur, gain: C.gain, delay: i * C.gap });
  }
}

/** Cast off. A ship's horn: low, warm, and nothing like the klaxon. */
function sLegStart() {
  const C = SFX.legStart;
  tone({
    type: 'sawtooth', hz: C.hz, dur: C.dur, gain: C.gain, attack: 0.05,
    filter: 'lowpass', fhz: C.lowpassHz, q: 1
  });
  tone({
    type: 'sawtooth', hz: C.hz * C.fifthMul, dur: C.dur, gain: C.gain * C.fifthGain,
    attack: 0.05, filter: 'lowpass', fhz: C.lowpassHz, q: 1
  });
  duck(0.3, C.dur);
}

/** The dock is in sight. A bell heard across a lot of open sky. */
function sDockApproach() {
  const C = SFX.dockApproach;
  if (!gate('dockapproach', 2)) return;
  bell({ hz: C.hz, ratio: C.ratio, index: C.index, dur: C.dur, gain: C.gain, lowpassHz: C.lowpassHz });
}

/** Moored. The payoff sound of the whole loop. */
function sDockBell() {
  const C = SFX.dockMoor;
  if (!gate('dockmoor', 2)) return;
  bell({ hz: C.hz, ratio: C.ratio, index: C.index, indexDecay: C.indexDecay, dur: C.dur, gain: C.gain });
  bell({
    hz: C.hz, ratio: C.ratio, index: C.strike2Index, indexDecay: C.indexDecay,
    dur: C.dur, gain: C.strike2Gain, delay: C.strike2Delay
  });
  tone({ type: 'sine', hz: C.bodyHz, dur: C.bodyDur, gain: C.bodyGain, attack: 0.01 });
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain, delay: C.clankDelay });
  duck(C.duck, C.duckHold);
}

/** Paid. Bells, a shimmer of coin, and the stamp of the ledger. */
function sDeliver() {
  const C = SFX.deliver;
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
    trem.type = 'square';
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
    outlet(g, pan);

    osc.start(t0); trem.start(t0);
    latchVoice = { osc, trem, g };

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
    v.osc.onended = () => { try { v.g.disconnect(); } catch (e) { /* gone */ } };
  } catch (e) { /* it was already stopping */ }
}

/** The grabber got something. Downward, unmistakably a loss. */
function sSteal(pos) {
  const C = SFX.steal;
  stopLatch();
  const pan = panOf(pos);
  tone({
    type: 'sawtooth', hz: C.slurpHz, to: C.slurpDrop, dur: C.slurpDur, gain: C.slurpGain,
    filter: 'lowpass', fhz: C.slurpLowpassHz, q: 1, pan
  });
  tone({ type: 'sine', hz: C.clunkHz, to: C.clunkDrop, dur: C.clunkDur, gain: C.clunkGain, pan });
  duck(C.duck, C.duckHold);
}

/** Shot off in time. Bright and rising, so it lands as a save. */
function sShakeoff(pos) {
  const C = SFX.shakeoff;
  stopLatch();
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
  if (!gate('haulerspawn', 4)) return;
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
  if (!gate('haulerdie', 2)) return;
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
  if (down) {
    tone({
      type: 'sawtooth', hz: C.downHz, to: C.downDrop, dur: C.downDur, gain: C.downGain,
      filter: 'lowpass', fhz: C.downLowpassHz, q: 2
    });
    noise({ fhz: C.grindHz, q: C.grindQ, dur: C.grindDur, gain: C.grindGain });
    duck(0.3, 0.25);
    if (p && p.system === 'engine') engineFault = true;
  } else {
    tone({ type: 'sine', hz: C.upHz, to: C.upRise, glide: C.upDur, dur: C.upDur, gain: C.upGain });
    if (p && p.system === 'engine') engineFault = false;
  }
}

/** Repairs made in flight. Steam, a spanner, and the hull coming back. */
function sPatch() {
  const C = SFX.patch;
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain });
  noise({ fhz: C.hissHz, fto: C.hissDrop, q: 0.8, dur: C.hissDur, gain: C.hissGain, attack: 0.03 });
  sHeal();
}

/** Ore lined up to hit us. Said once a leg, so it teaches and then shuts up. */
function sRockNear() {
  const C = SFX.rockNear;
  if (!gate('rocknear', 3)) return;
  for (let i = 0; i < C.reps; i++) {
    tone({
      type: 'square', hz: C.hz, dur: C.dur, gain: C.gain,
      delay: i * (C.dur + C.gap), filter: 'lowpass', fhz: 2400
    });
  }
}

/* ---------- deck and menus ---------- */

function sSell() {
  const C = SFX.sell;
  for (let i = 0; i < C.notes.length; i++) {
    bell({ hz: C.notes[i], ratio: C.ratio, index: C.index, dur: C.dur, gain: C.gain, delay: i * C.gap });
  }
  noise({ fhz: C.shimmerHz, q: C.shimmerQ, dur: C.shimmerDur, gain: C.shimmerGain, delay: C.gap });
}

/** A tutorial card appeared. Small enough to stop noticing. */
function sTutorialStep() {
  const C = SFX.tutorial;
  if (!gate('tutstep', 0.4)) return;
  bell({ hz: C.stepHz, ratio: C.stepRatio, index: C.stepIndex, dur: C.stepDur, gain: C.stepGain });
}

/** A lesson paid out. */
function sTutorialReward() {
  const C = SFX.tutorial;
  for (let i = 0; i < C.rewardNotes.length; i++) {
    bell({ hz: C.rewardNotes[i], ratio: 3.5, index: 3, dur: C.rewardDur, gain: C.rewardGain, delay: i * C.rewardGap });
  }
}

/** Training over. The only fanfare in the game. */
function sTutorialDone() {
  const C = SFX.tutorial;
  for (let i = 0; i < C.doneNotes.length; i++) {
    bell({ hz: C.doneNotes[i], ratio: 1.41, index: 3, dur: C.doneDur, gain: C.doneGain, delay: i * C.doneGap });
  }
}

function sClick() {
  const C = SFX.click;
  if (!gate('click', C.cooldown)) return;
  noise({ fhz: C.tickHz, q: C.tickQ, dur: C.tickDur, gain: C.tickGain });
  tone({ type: 'sine', hz: C.hz, dur: C.dur, gain: C.gain });
}

function sDeny() {
  const C = SFX.deny;
  if (!gate('deny', C.cooldown)) return;
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz });
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz, delay: C.gap });
}

function sCraft() {
  const C = SFX.craft;
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain });
  noise({ fhz: C.steamHz, fto: C.steamDrop, q: 0.8, dur: C.steamDur, gain: C.steamGain, attack: 0.03 });
  tone({ type: 'sine', hz: C.pipHz, to: C.pipRise, glide: C.pipDur, dur: C.pipDur, gain: C.pipGain, delay: C.pipDelay });
}

function sJob() {
  const C = SFX.job;
  tone({ type: 'sine', hz: C.thunkHz, to: C.thunkDrop, dur: C.thunkDur, gain: C.thunkGain });
  noise({ filter: 'lowpass', fhz: C.bedHz, dur: C.bedDur, gain: C.bedGain });
  bell({ hz: C.pipHz, ratio: C.pipRatio, index: C.pipIndex, dur: C.pipDur, gain: C.pipGain, delay: C.pipDelay });
}

function sBuy() {
  const C = SFX.buy;
  for (let i = 0; i < C.pips.length; i++) {
    tone({ type: 'square', hz: C.pips[i], dur: C.pipDur, gain: C.pipGain, delay: i * C.pipGap, filter: 'lowpass', fhz: 2600 });
  }
  bell({ hz: C.bellHz, ratio: C.bellRatio, index: C.bellIndex, dur: C.bellDur, gain: C.bellGain, delay: C.bellDelay });
}

function sView() {
  const C = SFX.view;
  if (!gate('view', 0.12)) return;
  tone({ type: 'sine', hz: C.hz, to: C.drop, dur: C.dur, gain: C.gain });
  noise({ filter: 'lowpass', fhz: C.bedHz, dur: C.bedDur, gain: C.bedGain });
}

/* ============================================================
   MUTE
   ============================================================ */

let muteBtn = null;

/**
 * Apply the current `S.muted` to the graph and the button.
 * @param {boolean} [persist] write the preference to the logbook
 */
function applyMute(persist) {
  if (muteBtn) {
    muteBtn.setAttribute('aria-pressed', S.muted ? 'true' : 'false');
    muteBtn.setAttribute('aria-label', S.muted ? 'Sound is off. Turn it on.' : 'Sound is on. Turn it off.');
    muteBtn.title = S.muted ? 'Sound off. Press M to turn it on.' : 'Sound on. Press M to turn it off.';
    muteBtn.classList.toggle('off', S.muted);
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
  } else {
    // Unmuting is itself a gesture, so this is the moment audio may start.
    onGesture();
  }

  if (persist) saveGame();
}

/** Flip the sound on or off. @returns {boolean} the new muted value */
export function toggleMute() {
  S.muted = !S.muted;
  applyMute(true);
  return S.muted;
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

  const style = document.createElement('style');
  style.id = 'ch-audio-style';
  style.textContent = [
    '#ch-mute{',
    // Above every screen, and clear of a notch in landscape.
    'position:fixed;z-index:9999;',
    'top:calc(10px + env(safe-area-inset-top,0px));',
    'left:calc(12px + env(safe-area-inset-left,0px));',
    'display:flex;align-items:center;gap:7px;',
    // Tall enough for a child's finger, per the rest of the deck's controls.
    'min-height:40px;padding:8px 11px;cursor:pointer;',
    'font-family:"Share Tech Mono",ui-monospace,"Courier New",monospace;',
    'font-size:11px;letter-spacing:.12em;line-height:1;',
    'color:#e9e2d2;background:linear-gradient(180deg,#39434a,#232a2e);',
    'border:2px solid #0b0d0e;border-radius:3px;',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 3px 0 #0e1113;',
    '}',
    '#ch-mute:hover{background:linear-gradient(180deg,#44505a,#2a3237)}',
    '#ch-mute:active{transform:translateY(2px);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 1px 0 #0e1113}',
    '#ch-mute:focus-visible{outline:3px solid #7fd1a6;outline-offset:2px}',
    '#ch-mute.off{color:#8f887a}',
    '#ch-mute.off svg{opacity:.6}',
    '#ch-mute svg{display:block;flex:none}'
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
 */
export function initAudio() {
  if (booted) return;
  booted = true;

  try {
    buildMuteButton();
    applyMute(false);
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
  window.addEventListener('pointerdown', e => { ptrDown = true; onGesture(); }, opts);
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

  window.addEventListener('pointerup', () => { ptrDown = false; }, { passive: true });
  window.addEventListener('pointercancel', () => { ptrDown = false; }, { passive: true });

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
  // to make the button agree with it.
  on('boot', () => applyMute(false));

  on('leg:start', () => {
    hullWarned = false;
    spawnStreak = 0;
    engineFault = false;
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
  on('wave:warn', () => sKlaxon());

  on('wave:start', () => {
    // A warning is optional. If none came, this is where the klaxon belongs.
    if (since('klaxon') > SFX.klaxon.warnWindow) sKlaxon();
    else sWaveStart();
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
  on('foe:hit', p => sFoeHit(p));
  on('foe:die', p => sFoeDie(p && p.kind, p && p.pos));
  on('foe:escape', () => sFoeEscape());
  on('bolt:fire', p => sBolt(p && p.kind, p && p.pos));

  on('grabber:latch', p => sLatch(p && p.pos));
  on('grabber:steal', p => sSteal(p && p.pos));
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
