/**
 * Audio.
 *
 * Every sound is synthesised at runtime with the Web Audio API. There are no
 * asset files, no decoding and no network, so sound costs nothing to load and
 * the game stays a pile of static files.
 *
 * ARCHITECTURE
 * This module is a pure subscriber. It imports the bus, the state, the tuning
 * table, the save helper, the ship's pose and the words for the air (another
 * leaf, for one sum), and nothing else. No gameplay
 * module imports it. Deleting this file and the one call to `initAudio()` in
 * main.js must leave a working, silent game.
 *
 * The one thing it needs that the bus cannot give it is a number it has to
 * read continuously rather than be told about: how fast the ship is actually
 * going. That is HANDED IN at `initAudio`, not imported. An event per frame
 * would be a poor way to carry a continuous quantity, and importing the
 * flight simulation would turn the dependency around and make audio something
 * gameplay has to think about. If you find yourself wanting another such
 * number, add it to that options object rather than reaching for an import.
 * The mining beam's state came in that way: `beam`, beside `airspeed`. So did
 * the trip itself, `leg`, for the air she is in: read, and never written.
 *
 * The pose (flight/pose.js) is the single exception, and it is not the
 * simulation. It is a leaf that imports nothing of the game: where she is
 * and which way her right hand side points. Every positional sound has to be
 * put in the correct ear at the instant its event fires, which is a read of
 * two vectors, never a write, and nothing in the pose knows audio exists.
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
import { shipPos, shipRight } from './flight/pose.js';
import { squeeze } from './flight/air.js';
import { SAMPLES } from './sound/samples.js';

/* ============================================================
   CONTEXT AND GRAPH
   ============================================================ */

/** @type {AudioContext|null} */
let ctx = null;

/** Set once if audio can never work here. After this, everything is a no-op. */
let unavailable = false;

/** Guard against initAudio being called twice. */
let booted = false;

/* Master chain: [voices] -> tame -> dip -> limiter -> master -> destination */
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

  // And the shelf does not reach the part that actually hurts. It is under
  // half a decibel down at 3 kHz, which is where the ear is sharpest and
  // where most of the ticks, shimmers and bell strikes were tuned. A broad,
  // shallow cut there, ahead of the limiter so the limiter is judging the
  // mix the player hears. The numbers and the reasoning are at AUDIO.tame.
  const dip = ctx.createBiquadFilter();
  dip.type = 'peaking';
  dip.frequency.value = safeHz(AUDIO.tame.dipHz);
  dip.Q.value = AUDIO.tame.dipQ;
  dip.gain.value = AUDIO.tame.dipDb;

  sfxBus = ctx.createGain();
  sfxBus.gain.value = AUDIO.sfxTrim;

  engineDuck = ctx.createGain();
  engineDuck.gain.value = 1;

  engineBus = ctx.createGain();
  engineBus.gain.value = AUDIO.engineTrim;

  engineBus.connect(engineDuck);
  engineDuck.connect(tame);
  sfxBus.connect(tame);
  tame.connect(dip);
  dip.connect(lim);
  lim.connect(masterGain);
  masterGain.connect(ceiling());

  canPan = typeof ctx.createStereoPanner === 'function';
  noiseBuf = makeNoise();
  wideBuf = makeWide();
  // The room is a nicety. Without it the game is as dry as it always was.
  try { buildRoom(tame); } catch (e) { roomIn = null; }
}

/**
 * The last node before the speaker. Straight up to the knee and bent above it,
 * so a frame with everything in it is rounded off and never clipped square.
 */
function ceiling() {
  try {
    const K = AUDIO.ceiling.knee;
    const n = 2049;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1) * 2 - 1;
      const a = Math.abs(x);
      const y = a <= K ? a : K + (1 - K) * Math.tanh((a - K) / (1 - K));
      curve[i] = x < 0 ? -y : y;
    }
    const ws = ctx.createWaveShaper();
    ws.curve = curve;
    ws.connect(ctx.destination);
    return ws;
  } catch (e) {
    return ctx.destination;
  }
}

/** Where a sound goes to be given a room. Null when there is none. */
let roomIn = null;

/**
 * THE ROOM, made of arithmetic: noise that dies away and goes dark as it does,
 * different in each ear, behind a few first bounces. The numbers are at
 * AUDIO.room. Its whole energy is 1, so what goes in at a level comes out at
 * about that level spread over its length, and `send` and `wet` mean what
 * they say.
 */
function buildRoom(into) {
  const R = AUDIO.room;
  if (!R || !(R.seconds > 0) || typeof ctx.createConvolver !== 'function') return;
  // One number that is not a number here would be in every sound for good.
  for (const k of ['rt60', 'preDelay', 'brightHz', 'darkHz', 'highpassHz', 'early', 'send', 'level', 'tailIn', 'earSkew']) {
    if (!isFinite(R[k])) return;
  }
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * R.seconds);
  const pre = Math.floor(rate * R.preDelay);
  const ir = ctx.createBuffer(2, len, rate);
  let tapSum = 0;
  for (let k = 0; k < R.taps.length; k++) tapSum += R.taps[k][1] * R.taps[k][1];
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let low = 0, energy = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / rate;
      const hz = R.brightHz * Math.pow(R.darkHz / R.brightHz, t / R.seconds);
      low += (1 - Math.exp(-2 * Math.PI * hz / rate)) * ((Math.random() * 2 - 1) - low);
      // Comes in over three hundredths of a second, so it is behind a sound and not on top of it.
      const v = low * Math.exp(-6.91 * t / R.rt60) * Math.min(1, t / R.tailIn);
      d[i] = v;
      energy += v * v;
    }
    const tail = Math.sqrt((1 - R.early) / Math.max(1e-9, energy));
    for (let i = pre; i < len; i++) d[i] *= tail;
    const first = Math.sqrt(R.early / Math.max(1e-9, tapSum));
    for (let k = 0; k < R.taps.length; k++) {
      // The bounces land a little later in one ear than the other, which is most of what width is.
      const at = Math.floor(rate * R.taps[k][0] * (c ? R.earSkew : 1));
      if (at < len) d[at] += R.taps[k][1] * first * (c && k % 2 ? -1 : 1);
    }
  }
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = ir;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = safeHz(R.highpassHz);
  const out = ctx.createGain();
  out.gain.value = R.level;
  const send = ctx.createGain();
  send.gain.value = R.send;
  const into_ = ctx.createGain();
  into_.connect(hp); hp.connect(conv); conv.connect(out); out.connect(into);
  sfxBus.connect(send); send.connect(into_);
  roomIn = into_;
}

/** Noise that is not the same in each ear, for the things that should be all round her. */
let wideBuf = null;
function makeWide() {
  try {
    const len = Math.max(1, Math.floor(ctx.sampleRate * AUDIO.noiseSeconds));
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return buf;
  } catch (e) {
    return null;
  }
}

/**
 * What a burst of noise through this filter has to be turned up by to stand
 * where a tone of the same gain would. The reasoning is at AUDIO.noiseMakeup.
 */
function makeup(type, hz, q) {
  const M = AUDIO.noiseMakeup;
  const ny = ctx.sampleRate / 2;
  const f = Math.min(hz, ny * M.topShare);
  let share;
  if (type === 'lowpass') share = M.lowpass * f / ny;
  else if (type === 'highpass') share = 1 - f / ny;
  else share = (Math.PI / 2) * (f / Math.max(M.minQ, q || 1)) / ny;
  if (!(share > M.minShare)) share = M.minShare;
  if (share > 1) share = 1;
  const up = M.target / (0.577 * Math.sqrt(share));
  return up < 1 ? 1 : (up > M.max ? M.max : up);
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
    loadSamples();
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
  bookedUntil = until;
  return true;
}

/**
 * The expiry the last successful claim was booked to. Only of interest to a
 * voice that may stop long before the time it had to book, and wants to hand
 * its slots back when it does: see unbudget().
 */
let bookedUntil = 0;

/**
 * Hand slots back early.
 *
 * Every other sound knows how long it will last when it starts, so its
 * claim simply expires. A held voice does not: the mining beam sounds for as
 * long as a button is down, which may be half a second or most of a leg. It
 * has to book the longest it could possibly run, and without this a quick
 * tap of the beam would sit on three slots for a minute and a half, and a
 * few taps would starve the gun.
 *
 * @param {number} until the expiry the claim was booked to, from `bookedUntil`
 * @param {number} n how many slots it claimed
 */
function unbudget(until, n) {
  for (let i = voiceEnds.length - 1; i >= 0 && n > 0; i--) {
    if (voiceEnds[i] === until) { voiceEnds.splice(i, 1); n--; }
  }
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
 * Where a voice ends up. Optionally panned to the side of the ship that
 * whatever happened was on (see panOf).
 * @param {AudioNode} node
 * @param {number} [pan] -1..1, already scaled
 * @returns {AudioNode} the node the caller should connect into
 */
function outlet(node, pan, wet) {
  let last = node;
  let p = null;
  if (canPan && pan) {
    p = ctx.createStereoPanner();
    p.pan.value = pan < -1 ? -1 : (pan > 1 ? 1 : pan);
    node.connect(p);
    last = p;
  }
  last.connect(sfxBus);
  // More of the room than everything gets, for the sounds that ask.
  if (wet > 0 && roomIn) {
    const w = ctx.createGain();
    w.gain.value = wet > 1 ? 1 : wet;
    last.connect(w);
    w.connect(roomIn);
    return [p, w];
  }
  return p;
}

/**
 * Tear a finished voice out of the graph. Variadic and null tolerant, so a
 * caller can hand it every node it made without checking which ones exist.
 * @param {...(AudioNode|null)} nodes
 */
function release(...nodes) {
  for (let i = 0; i < nodes.length; i++) {
    if (Array.isArray(nodes[i])) release(...nodes[i]);
    else if (nodes[i]) { try { nodes[i].disconnect(); } catch (e) { /* already gone */ } }
  }
}

/**
 * Shape a gain node into an envelope.
 *
 * With no `hold` and no `swell` this is a pluck, exactly as it always was:
 * fast attack, then an exponential decay across the whole duration. That is
 * the right shape for anything struck, shot or broken, and it is the wrong
 * shape for anything BLOWN. An exponential fall is a straight line in
 * decibels, so a pluck has lost 20 dB a third of the way through its length,
 * and a horn, a klaxon blast or an alarm beep built on one is a knock with a
 * long silent tail. Those ask for a `hold`.
 *
 * A warning is a third shape again. It has to be loudest at the END, when the
 * thing it warns of is about to happen, so `swell` starts the sound at that
 * fraction of its peak and raises it steadily (in decibels) to the full peak
 * just before the duration runs out.
 *
 * Either way the sound finishes with a short exponential release rather than
 * a cut, and `AUDIO.envelope.release` is the least room that release is
 * given: a hold that asks for more time than the sound has is shortened to
 * leave it, and a swell peaks that long before the end.
 *
 * @param {GainNode} g
 * @param {number} t0
 * @param {number} peak
 * @param {number} attack
 * @param {number} dur
 * @param {number} [hold] seconds to stay at the peak before the decay starts
 * @param {number} [swell] 0..1, start at this fraction of the peak and rise to it
 */
function envelope(g, t0, peak, attack, dur, hold, swell) {
  const p = peak > TINY ? peak : TINY;
  const a = attack > 0 ? attack : 0.003;
  const end = t0 + Math.max(a + 0.01, dur);
  const tail = AUDIO.envelope.release;
  g.gain.setValueAtTime(TINY, t0);
  if (swell > 0 && swell < 1) {
    // The top of the swell. Never earlier than half way through what is left
    // after the attack, so a very short sound still rises more than it falls.
    const top = Math.max(t0 + a + (end - t0 - a) / 2, end - tail);
    g.gain.exponentialRampToValueAtTime(Math.max(TINY, p * swell), t0 + a);
    g.gain.exponentialRampToValueAtTime(p, top);
  } else {
    g.gain.exponentialRampToValueAtTime(p, t0 + a);
    if (hold > 0) {
      // An exponential ramp starts from the previous event, so pinning the
      // peak again at the end of the hold is all a hold is.
      const until = Math.min(t0 + a + hold, end - tail);
      if (until > t0 + a) g.gain.setValueAtTime(p, until);
    }
  }
  g.gain.exponentialRampToValueAtTime(TINY, end);
  // Exponential decay never quite reaches zero, so stop it dead at the end.
  g.gain.setValueAtTime(0, end + 0.001);
}

/**
 * A pitched one shot: one oscillator, an optional glide, an optional filter.
 * And, for the few sounds that have to pass for an instrument, an optional
 * scoop into the note, more oscillators in near unison, and a vibrato.
 *
 * @param {Object} o
 * @param {string} [o.type] oscillator type
 * @param {number} o.hz starting frequency
 * @param {number} [o.to] frequency to glide to
 * @param {number} [o.glide] seconds of glide, defaults to the whole duration
 * @param {number} o.dur
 * @param {number} o.gain
 * @param {number} [o.attack]
 * @param {number} [o.hold] seconds at full level before the decay, see envelope()
 * @param {number} [o.swell] 0..1, rise to full level from this fraction of it
 * @param {number} [o.delay]
 * @param {number} [o.detune]
 * @param {number} [o.pan]
 * @param {string} [o.filter] biquad type
 * @param {number} [o.fhz] filter frequency
 * @param {number} [o.fto] filter frequency to sweep to
 * @param {number} [o.fglide] seconds of filter sweep, defaults to the whole duration
 * @param {number} [o.q] filter Q
 * @param {number} [o.scoopFrom] start at this fraction of `hz` and come up to it
 * @param {number} [o.scoop] seconds the scoop takes; both are needed for one
 * @param {number[]} [o.unison] cents of detune for each extra oscillator
 * @param {number} [o.unisonGain] level of each extra one against the first
 * @param {number} [o.vibHz] vibrato rate; needs `vibCents` as well
 * @param {number} [o.vibCents] vibrato depth, cents either way
 * @param {number} [o.vibIn] seconds for the vibrato to fade in, default at once
 */
function tone(o) {
  if (!live()) return;
  try {
    const t0 = now() + (o.delay || 0);
    const end = t0 + o.dur + 0.05;
    const base = safeHz(o.hz);

    /*
     * THE THINGS THAT MAKE A NOTE AN INSTRUMENT, all optional and all off
     * unless asked for, so every sound that does not ask is built exactly as
     * it was: one oscillator, set to its pitch.
     *
     * UNISON is more oscillators a few cents off the first. That close they
     * are not heard as separate notes, they beat against each other, and
     * that slow beating is what separates a horn from a test tone. The level
     * handed to the envelope is divided by the most the stack can add up to,
     * so `gain` goes on meaning what it means everywhere else: the highest
     * the sound can peak, however many oscillators are under it.
     */
    const sides = (o.unison && o.unison.length && o.unisonGain > 0) ? o.unison : null;
    const stack = sides ? 1 + sides.length * o.unisonGain : 1;

    const g = ctx.createGain();
    envelope(g, t0, o.gain / stack, o.attack, o.dur, o.hold, o.swell);

    let head = g;
    let filt = null;
    if (o.filter) {
      filt = ctx.createBiquadFilter();
      filt.type = o.filter;
      filt.frequency.setValueAtTime(safeHz(o.fhz), t0);
      if (o.fto) filt.frequency.exponentialRampToValueAtTime(safeHz(o.fto), t0 + (o.fglide || o.dur));
      if (o.q) filt.Q.value = o.q;
      filt.connect(g);
      head = filt;
    }
    const pan = outlet(g, o.pan, o.wet);

    // VIBRATO is one slow sine added to every oscillator's detune, so the
    // whole stack wavers together as one instrument would.
    let vib = null, vibDepth = null;
    if (o.vibHz > 0 && o.vibCents > 0) {
      vib = ctx.createOscillator();
      vib.frequency.setValueAtTime(o.vibHz, t0);
      vibDepth = ctx.createGain();
      if (o.vibIn > 0) {
        vibDepth.gain.setValueAtTime(0, t0);
        vibDepth.gain.linearRampToValueAtTime(o.vibCents, t0 + o.vibIn);
      } else {
        vibDepth.gain.setValueAtTime(o.vibCents, t0);
      }
      vib.connect(vibDepth);
      vib.start(t0);
      vib.stop(end);
    }

    /** One oscillator of the note. @returns {OscillatorNode} */
    const voice = (cents, into, at) => {
      const osc = ctx.createOscillator();
      osc.type = o.type || 'sine';
      // A SCOOP comes up to the note from below it. Any glide to `to` then
      // runs on from wherever the scoop left off.
      if (o.scoop > 0 && o.scoopFrom > 0) {
        osc.frequency.setValueAtTime(safeHz(o.hz * o.scoopFrom), t0);
        osc.frequency.exponentialRampToValueAtTime(base, t0 + o.scoop);
      } else {
        osc.frequency.setValueAtTime(base, t0);
      }
      if (o.to && o.to !== o.hz) {
        osc.frequency.exponentialRampToValueAtTime(safeHz(o.to), t0 + (o.glide || o.dur));
      }
      const detune = (o.detune || 0) + cents;
      if (detune) osc.detune.setValueAtTime(detune, t0);
      if (vibDepth) vibDepth.connect(osc.detune);
      osc.connect(into);
      osc.start(at);
      osc.stop(end);
      return osc;
    };

    const osc = voice(0, head, t0);

    let side = null, extras = null;
    if (sides) {
      side = ctx.createGain();
      side.gain.value = o.unisonGain;
      side.connect(head);
      extras = [];
      for (let i = 0; i < sides.length; i++) {
        // Every oscillator starts at the same point of its wave, so three
        // started together would begin every note identically, in phase and
        // at the top of their beat. Starting each of the others up to one
        // cycle late (a couple of milliseconds, inside the attack) scatters
        // them, and no two notes swell and ebb the same way.
        extras.push(voice(sides[i], side, t0 + Math.random() / base));
      }
    }

    // The whole chain, not just the gain. A filter or a panner left connected
    // is a node the graph keeps walking every render quantum until the source
    // upstream is finally collected.
    osc.onended = () => {
      release(osc, filt, g, pan, side, vib, vibDepth);
      if (extras) for (let i = 0; i < extras.length; i++) release(extras[i]);
    };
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
 * @param {number} [o.hold] seconds at full level before the decay, see envelope()
 * @param {number} [o.swell] 0..1, rise to full level from this fraction of it
 * @param {number} [o.delay]
 * @param {number} [o.pan]
 * @param {number} [o.wet] 0..1 more of the room than everything gets
 * @param {boolean} [o.wide] different in each ear, for what should be all round her
 */
function noise(o) {
  if (!live() || !noiseBuf) return;
  try {
    const t0 = now() + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = (o.wide && wideBuf) ? wideBuf : noiseBuf;
    src.loop = true;
    // A random read offset, so two identical bursts are not literally identical.
    const off = Math.random() * Math.max(0.01, noiseBuf.duration - 0.05);

    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(safeHz(o.fhz), t0);
    if (o.fto) f.frequency.exponentialRampToValueAtTime(safeHz(o.fto), t0 + o.dur);
    if (o.q) f.Q.value = o.q;

    const g = ctx.createGain();
    // A burst that falls is loudest where it starts, and that is what is heard
    // of it; one that rises is judged at the middle of its climb.
    const start = safeHz(o.fhz);
    const mid = o.fto ? Math.max(start, Math.sqrt(start * safeHz(o.fto))) : start;
    envelope(g, t0, o.gain * makeup(f.type, mid, o.q), o.attack, o.dur, o.hold, o.swell);

    src.connect(f);
    f.connect(g);
    const pan = outlet(g, o.pan, o.wet);

    src.start(t0, off);
    src.stop(t0 + o.dur + 0.05);
    src.onended = () => release(src, f, g, pan);
  } catch (e) { /* silence is an acceptable failure mode */ }
}

/* ============================================================
   THE RECORDINGS
   ============================================================ */

/**
 * THE SECOND SOUNDSCAPE. Everything above is arithmetic: tones and filtered
 * noise. That is the right way to make a klaxon and the wrong way to make a
 * dustbin lid, and it was heard as what it is, a synthesiser. So the things in
 * the game that are THINGS (metal struck, stone broken, a shot, an explosion,
 * a creak, a bell) are recordings, and the things that are SIGNALS (the klaxon,
 * the chimes, the alarms) stay as they were.
 *
 * It is laid over the first and never instead of it. Each sound asks
 * `recipe()` for its recording and, told no, makes itself the old way: so the
 * game sounds the same as ever until the recordings have been decoded, on a
 * browser that cannot decode them, with `AUDIO.sampled.on` false, or with
 * `?sound=synth` on the address, which is how the two are compared.
 *
 * The recordings are in src/sound/samples.js, packed by tools/pack-sounds.mjs.
 * What is played for what, how loud and at what pitch, is AUDIO.sampled.
 */

/** name -> { buf, lead, len }: lead is where the sound starts in the buffer, past what the MP3 put before it. */
const bank = Object.create(null);
let scapeOn = false;

function loadSamples() {
  const P = AUDIO.sampled;
  if (!P || !P.on || !SAMPLES || typeof atob !== 'function') return;
  try { if (/[?&]sound=synth\b/.test(window.location.search)) return; } catch (e) { /* no address, no opinion */ }
  scapeOn = true;
  for (const name in SAMPLES) {
    try {
      const bin = atob(SAMPLES[name][1]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      let taken = false;
      const done = buf => {
        if (taken || !buf) return;
        taken = true;
        try {
          const d = buf.getChannelData(0);
          let i = 0;
          while (i < d.length && Math.abs(d[i]) < P.leadOver) i++;
          const lead = Math.max(0, i / buf.sampleRate - P.leadBack);
          bank[name] = { buf, lead, len: Math.min(SAMPLES[name][0], buf.duration - lead) };
          if (name === P.engine.s) startEngineLoop();
        } catch (e) { /* this one stays arithmetic */ }
      };
      // Old Safari takes callbacks and returns nothing; everything else returns a promise as well.
      const pr = ctx.decodeAudioData(bytes.buffer, done, NOOP);
      if (pr && typeof pr.then === 'function') pr.then(done, NOOP);
    } catch (e) { /* this one stays arithmetic */ }
  }
}

/**
 * Play one recording.
 * @param {Object} o s (its name), gain, and optionally rate, delay, pan, wet,
 *   lowpass or highpass (Hz), dur (seconds to keep of it, faded out)
 * @returns {boolean} whether it was there to play
 */
function sample(o) {
  const b = bank[o.s];
  if (!live() || !b) return false;
  try {
    const t0 = now() + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = b.buf;
    const rate = o.rate > 0 && isFinite(o.rate) ? o.rate : 1;
    src.playbackRate.value = rate;
    let tail = src, f = null;
    if (o.lowpass || o.highpass) {
      f = ctx.createBiquadFilter();
      f.type = o.lowpass ? 'lowpass' : 'highpass';
      f.frequency.value = safeHz(o.lowpass || o.highpass);
      src.connect(f);
      tail = f;
    }
    const whole = b.len / rate;
    const len = o.dur > 0 && o.dur < whole ? o.dur : whole;
    const g = ctx.createGain();
    // Up from nothing over a few thousandths: a cut that starts inside a sound would click.
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(o.gain, t0 + AUDIO.sampled.rampIn);
    if (len < whole) {
      g.gain.setValueAtTime(o.gain, t0 + len * AUDIO.sampled.cutFrom);
      g.gain.linearRampToValueAtTime(0, t0 + len);
    }
    tail.connect(g);
    const pan = outlet(g, o.pan, o.wet);
    src.start(t0, b.lead, b.len);
    src.stop(t0 + len + 0.05);
    src.onended = () => release(src, f, g, pan);
    return true;
  } catch (e) { return false; }
}

/**
 * Play what AUDIO.sampled has for `key`: a list of layers, each one of a few
 * recordings picked at random, at a level, a pitch and a little off it. All of
 * it or none: half a sound is worse than the old one whole, so if any layer's
 * recording is not there yet nothing is played and the caller is told no.
 *
 * @param {string} key
 * @param {Object} [m] what this one time changes: gain and rate (both
 *   multiply), delay and wet (both add), pan, and dur (seconds, where a layer
 *   has no shorter one of its own)
 * @returns {boolean}
 */
function recipe(key, m) {
  return recipeOf(scapeOn ? AUDIO.sampled[key] : null, m);
}
function recipeOf(layers, m) {
  if (!scapeOn || !layers || !layers.length) return false;
  const picks = [];
  for (let i = 0; i < layers.length; i++) {
    const s = layers[i].s[(Math.random() * layers[i].s.length) | 0];
    if (!bank[s]) return false;
    picks.push(s);
  }
  m = m || {};
  const trim = AUDIO.sampled.trim > 0 ? AUDIO.sampled.trim : 1;
  const gain = (typeof m.gain === 'number' && isFinite(m.gain) ? m.gain : 1) * trim;
  const rate = m.rate > 0 && isFinite(m.rate) ? m.rate : 1;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l.chance < 1 && Math.random() > l.chance) continue;
    sample({
      s: picks[i], gain: l.gain * gain,
      rate: (l.rate || 1) * rate * Math.pow(2, jitterCents(l.cents || 0) / 1200),
      delay: (l.delay || 0) + (m.delay || 0), pan: m.pan, wet: (l.wet || 0) + (m.wet || 0),
      lowpass: l.lowpass, highpass: l.highpass, dur: m.dur > 0 && !(l.dur < m.dur) ? m.dur : l.dur
    });
  }
  return true;
}

/**
 * The recorded engine. It is made into a ring here and not in the file: an MP3
 * has a little silence at each end that no player agrees about, so the join is
 * cut and crossfaded from the decoded sound, where a sample is a sample. It
 * goes in ahead of `engLevel`, so everything that already rides the engine
 * (her speed, the boarding hush, the lean into a turn) rides it too, and her
 * own arithmetic engine drops to `synthKeep` of itself to make room.
 */
function startEngineLoop() {
  const P = AUDIO.sampled.engine;
  const b = bank[P.s];
  if (!P.on || !b || engLoop || !engLevel || !engSynth) return;
  try {
    const rate = b.buf.sampleRate;
    const from = Math.floor(b.lead * rate);
    const xf = Math.floor(P.crossfade * rate);
    const n = Math.min(Math.floor(b.len * rate), b.buf.length - from) - xf;
    if (!(n > rate) || !(xf > 0)) return;
    const x = b.buf.getChannelData(0);
    const ring = ctx.createBuffer(1, n, rate);
    const d = ring.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = x[from + i];
    // The end that was cut off is faded out over the start as the start fades in: equal power, so no dip.
    for (let i = 0; i < xf; i++) {
      const a = i / xf;
      d[i] = x[from + i] * Math.sqrt(a) + x[from + n + i] * Math.sqrt(1 - a);
    }
    const src = ctx.createBufferSource();
    src.buffer = ring;
    src.loop = true;
    src.playbackRate.value = P.rateIdle;
    const g = ctx.createGain();
    g.gain.value = P.gain;
    src.connect(g);
    g.connect(engLevel);
    src.start();
    engSynth.gain.setTargetAtTime(P.synthKeep, now(), P.fadeIn);
    engLoop = src;
  } catch (e) { engLoop = null; }
}

/**
 * BITS. A handful of short bursts scattered over `span` seconds, crowded
 * toward the start and thinning, each at its own pitch near `fhz` and a little
 * to one side of `pan`. It is what a thing breaking has that a thing ringing
 * does not.
 *
 * @param {Object} o count, span, fhz, spread, q, dur, gain, and optionally
 *   filter, delay, pan, scatter, wet
 */
function grains(o) {
  const G = AUDIO.grain;
  const n = o.count | 0;
  if (n <= 0) return;
  // They book themselves, and only for as long as they last: a break is over
  // in a quarter of a second, and must not hold the gun's voices for a ring.
  budget(PRI_ALWAYS, (o.delay || 0) + o.span + o.dur * (G.durMin + G.durVary), n);
  for (let i = 0; i < n; i++) {
    const at = (o.delay || 0) + o.span * Math.pow((i + Math.random()) / n, G.crowd);
    noise({
      filter: o.filter || 'bandpass',
      fhz: o.fhz * Math.pow(o.spread || G.spread, Math.random() * 2 - 1), q: o.q,
      dur: o.dur * (G.durMin + G.durVary * Math.random()),
      gain: o.gain * (1 - G.fade * i / n) * (G.levelMin + (1 - G.levelMin) * Math.random()),
      delay: at, pan: (o.pan || 0) + (Math.random() * 2 - 1) * (o.scatter || 0), wet: o.wet
    });
  }
}

/**
 * Where a sound is, for the ear: which side, and how far. A long way off it is
 * quieter and more of it is room. The numbers are at AUDIO.room.
 * @returns {{pan:number, gain:number, wet:number}}
 */
function placeOf(pos, wet) {
  const R = AUDIO.room || {};
  let far = 0;
  if (pos && typeof pos.x === 'number' && isFinite(pos.x)) {
    const dx = pos.x - shipPos.x;
    const dy = (typeof pos.y === 'number' && isFinite(pos.y)) ? pos.y - shipPos.y : 0;
    const dz = (typeof pos.z === 'number' && isFinite(pos.z)) ? pos.z - shipPos.z : 0;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    far = (d - R.nearAt) / (R.farAt - R.nearAt);
    far = isFinite(far) ? (far < 0 ? 0 : (far > 1 ? 1 : far)) : 0;
  }
  return { pan: panOf(pos), gain: 1 - roomOf('farQuiet') * far, wet: (wet || 0) + roomOf('farWet') * far };
}

/** A number from the room, or nothing at all if it is not there: a sound must not fail for want of an echo. */
function roomOf(key) {
  const R = AUDIO.room;
  const v = R && R[key];
  return (typeof v === 'number' && isFinite(v)) ? v : 0;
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
    const pan = outlet(g, o.pan, o.wet);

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
 * Stereo position for a world event: which side of THE SHIP it happened on.
 *
 * This used to be the event's world x over a width, and that was right for
 * as long as the ship was nailed to the origin facing down the axis. She
 * flies now. Once she has turned, world x has nothing to do with her left
 * and right: come about and everything pans backwards, and a warning that is
 * "panned to where the stinger is" points the player the wrong way.
 *
 * So: the offset from the ship to the event, measured along the ship's own
 * right hand axis. That is one dot product, done on plain numbers. It runs
 * for every positional sound in a fight, so it must not make a vector.
 *
 * A position with no y or z (nothing sends one today) is treated as level
 * with her and abeam, which degrades to the old behaviour rather than to NaN.
 *
 * @param {*} pos anything with an x, or nothing at all
 * @returns {number}
 */
function panOf(pos) {
  if (!pos || typeof pos.x !== 'number' || !isFinite(pos.x)) return 0;
  const dx = pos.x - shipPos.x;
  const dy = (typeof pos.y === 'number' && isFinite(pos.y)) ? pos.y - shipPos.y : 0;
  const dz = (typeof pos.z === 'number' && isFinite(pos.z)) ? pos.z - shipPos.z : 0;
  const p = (dx * shipRight.x + dy * shipRight.y + dz * shipRight.z) / AUDIO.space.divisor;
  // A pose that has gone bad must cost a sound its place, not its existence.
  if (!isFinite(p)) return 0;
  const m = AUDIO.space.max;
  return p < -m ? -m : (p > m ? m : p);
}

/**
 * A few cents either way, for a sound that is heard again and again.
 *
 * The gun has done this from the start, for the reason given there: a
 * perfectly repeated sound is a metronome. These two are the same dice for
 * everything else that repeats.
 * @param {number} cents the most it may move, either way
 * @returns {number} a detune in cents
 */
function jitterCents(cents) {
  return (Math.random() * 2 - 1) * cents;
}

/**
 * And a little level, for the same reason.
 * @param {number} amount the most it may move, as a fraction either way
 * @returns {number} a multiplier around 1
 */
function jitterLevel(amount) {
  return 1 + (Math.random() * 2 - 1) * amount;
}

/**
 * How much higher a note is after climbing the key, as a frequency ratio.
 *
 * The scale is not evenly spaced, so "one note up" is a different ratio from
 * each note, and a sound that climbed by a fixed ratio (as the hostile spawn
 * screech does, which is a noise and may) would walk straight out of the key.
 * This counts along the actual scale instead, from whichever note of it the
 * sound starts on, round into the next octave and beyond.
 *
 * @param {number} degree which note of AUDIO.key the sound starts on, G is 0
 * @param {number} steps how many notes of the scale to climb
 * @returns {number} multiply a frequency by this
 */
function scaleClimb(degree, steps) {
  const K = AUDIO.key;
  const n = K.semitones.length;
  const from = (degree >= 0 && degree < n) ? Math.floor(degree) : 0;
  const to = from + (steps > 0 ? Math.floor(steps) : 0);
  const semis = K.semitones[to % n] + K.octave * Math.floor(to / n) - K.semitones[from];
  return Math.pow(2, semis / K.octave);
}

/* ============================================================
   THE ENGINE BED
   ============================================================ */

let engFund = null, engBody = null, engClatter = null, engClatterBand = null;
let engHiss = null, engGrind = null, engChugLfo = null, engChugDepth = null;
let engChug = null, engLow = null, engLevel = null, engPan = null;
/** What she makes of her own engine, as a share: all of it until there is a recording to stand beside it. */
let engSynth = null;
/** The recorded engine, going round. */
let engLoop = null;
/** The lope: the slow second modulation of the chug gain, and its depth. */
let engLopeLfo = null, engLopeDepth = null;
/** The wind over the hull: a band of noise and its level. */
let windBand = null, windLevel = null;
/** Drifter country's two notes, silent everywhere else. */
let dreadLevel = null;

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
 * A diesel is a train of firing impulses, not a drone. So the whole stack
 * goes through one gain, `engChug`, and that gain is modulated twice.
 *
 * Once at the firing rate, lightly. That is what puts the engine's pitch on
 * the noise bands, which have none of their own. It used to be the only
 * modulation, a sawtooth at nearly full depth, on the theory that an
 * inverted saw is the shape of a cylinder going off. The shape was right and
 * the rate was not: thirty four to fifty eight impulses a second is far too
 * fast to hear as impulses. All the ear gets from a deep modulation at that
 * rate is roughness, and that was the electric razor.
 *
 * And once slowly, by the lope, a handful of times a second. That is the
 * rate at which a modulation is heard as a RHYTHM, and it is the part that
 * actually says "engine". The ticker speeds it up with the throttle.
 *
 * Both modulations are summed into the one AudioParam, on top of the base
 * value set here. Every shape, share and depth is in AUDIO.engine, with the
 * arithmetic for why the sources are balanced the way they are.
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
  engSynth = ctx.createGain();
  engSynth.gain.value = 1;
  engLow.connect(engSynth);
  engSynth.connect(engLevel);
  // The harmonics a small speaker can play. See AUDIO.engine.grit.
  try {
    const G = E.grit;
    if (G && G.mix > 0 && isFinite(G.drive) && isFinite(G.bias) && isFinite(G.highpassHz) && isFinite(G.lowpassHz)) {
      const n = 1025, curve = new Float32Array(n);
      const zero = Math.tanh(G.bias);
      for (let i = 0; i < n; i++) curve[i] = Math.tanh((i / (n - 1) * 2 - 1) * G.drive + G.bias) - zero;
      const bend = ctx.createWaveShaper();
      bend.curve = curve;
      // Only what the bending added goes back in: her own note is there already.
      const under = ctx.createBiquadFilter();
      under.type = 'highpass';
      under.frequency.value = safeHz(G.highpassHz);
      const top = ctx.createBiquadFilter();
      top.type = 'lowpass';
      top.frequency.value = safeHz(G.lowpassHz);
      const share = ctx.createGain();
      share.gain.value = G.mix;
      engLow.connect(bend); bend.connect(under); under.connect(top); top.connect(share); share.connect(engSynth);
    }
  } catch (e) { /* she runs clean */ }

  if (canPan) {
    engPan = ctx.createStereoPanner();
    engLevel.connect(engPan);
    engPan.connect(engineBus);
  } else {
    engLevel.connect(engineBus);
  }

  // Fundamental rumble. Weight for headphones and nothing more, so it is a
  // soft shape at a modest share: as a full scale sawtooth it was the loudest
  // thing in every band of the bed and the noise could not be heard under it.
  engFund = ctx.createOscillator();
  engFund.type = E.fundType;
  engFund.frequency.setValueAtTime(safeHz(E.hzIdle), t);
  const gFund = ctx.createGain();
  gFund.gain.value = E.fundGain;
  engFund.connect(gFund); gFund.connect(engChug);

  // Second harmonic. More weight, an octave up, and the same soft shape.
  engBody = ctx.createOscillator();
  engBody.type = E.bodyType;
  engBody.frequency.setValueAtTime(safeHz(E.hzIdle * E.bodyMul), t);
  engBody.detune.value = E.bodyDetune;
  const gBody = ctx.createGain();
  gBody.gain.value = E.bodyGain;
  engBody.connect(gBody); gBody.connect(engChug);

  // Mechanical clatter, narrow and quiet. The one voice allowed an edge,
  // and it keeps it behind a bandpass that follows its own pitch.
  engClatter = ctx.createOscillator();
  engClatter.type = E.clatterType;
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
  const jitter = () => Math.random() * Math.max(0.01, noiseBuf.duration - 0.05);
  if (noiseBuf) {
    engGrind = noiseLoop(E.grindHz, E.grindQ, E.grindGain, E.grindRates, t, jitter);
    engHiss = noiseLoop(E.hissHz, E.hissQ, E.hissGain, E.hissRates, t, jitter);
  }

  // The chug at the firing rate. Shallow, and a soft shape. The depth keeps
  // the minus sign it had when the shape was a sawtooth and the sign decided
  // which way the edge faced, so that putting a sawtooth back in the table
  // gives the attack and not the reverse.
  engChugLfo = ctx.createOscillator();
  engChugLfo.type = E.chugType;
  engChugLfo.frequency.setValueAtTime(safeHz(E.hzIdle * E.chugRatio), t);
  engChugDepth = ctx.createGain();
  engChugDepth.gain.value = -E.chugDepth;
  engChugLfo.connect(engChugDepth);
  engChugDepth.connect(engChug.gain);

  // The lope. The same gain again, a few times a second: the rhythm.
  engLopeLfo = ctx.createOscillator();
  engLopeLfo.type = E.lopeType;
  engLopeLfo.frequency.setValueAtTime(safeHz(E.lopeHzIdle), t);
  engLopeDepth = ctx.createGain();
  engLopeDepth.gain.value = E.lopeDepth;
  engLopeLfo.connect(engLopeDepth);
  engLopeDepth.connect(engChug.gain);

  engFund.start(t);
  engBody.start(t);
  engClatter.start(t);
  engChugLfo.start(t);
  engLopeLfo.start(t);

  buildWind(t, jitter);
  buildDread(t);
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
 * The bed under drifter country. Two notes too close together to be a chord.
 *
 * Built once and always running, like the wind, and silent until the ticker
 * says she is in it. It has a slow swell of its own so that it breathes.
 */
function buildDread(t) {
  const D = AUDIO.engine.dread;
  const breath = ctx.createGain();
  breath.gain.value = 1 - D.swell;
  dreadLevel = ctx.createGain();
  dreadLevel.gain.value = 0;
  breath.connect(dreadLevel);
  dreadLevel.connect(engineBus);
  for (let i = 0; i < D.hz.length; i++) {
    const osc = ctx.createOscillator(), mix = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = safeHz(D.hz[i]);
    mix.gain.value = D.mix[i];
    osc.connect(mix); mix.connect(breath);
    osc.start(t);
  }
  const lfo = ctx.createOscillator(), depth = ctx.createGain();
  lfo.frequency.value = D.swellHz;
  depth.gain.value = D.swell;
  lfo.connect(depth); depth.connect(breath.gain);
  lfo.start(t);
}

/**
 * A looping band of noise feeding the chug. Two of these make up the audible
 * body of the engine on a small speaker.
 *
 * Each band is fed by one copy of the shared noise buffer per entry in
 * `rates`, each playing at that rate from its own random offset, and all of
 * them already started when this returns. The wind does the same and says
 * why: one loop of a second and a half of noise has a pattern you can learn,
 * and these bands now carry the engine, so there is nothing over them to
 * hide it. Copies at unrelated rates only come back into step after minutes.
 *
 * @param {number} hz @param {number} q @param {number} gain
 * @param {number[]} rates playback rate of each copy
 * @param {number} t context time to start at
 * @param {function():number} jitter a random offset into the noise buffer
 * @returns {GainNode} the band's level
 */
function noiseLoop(hz, q, gain, rates, t, jitter) {
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = safeHz(hz);
  bp.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = gain;
  bp.connect(g); g.connect(engChug);
  for (let i = 0; i < rates.length; i++) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = rates[i];
    src.connect(bp);
    src.start(t, jitter());
  }
  return g;
}

/**
 * Steering, observed rather than asked for.
 *
 * This module does not import the flight simulation, so it watches the same
 * hands the simulation does. Keys give an exact axis. For a finger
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
 * Handed in at boot rather than imported, because this module imports
 * nothing of the simulation (the pose it reads for panning is a leaf), and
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

/**
 * Where the beam's hum finds out what the mining beam is doing.
 *
 * The second thing handed in at boot, for the airspeed's reason. The bus
 * says when the beam goes on and off, which is all an event is good for.
 * What it is DOING in between (touching nothing, cutting, how far through,
 * refused by a full hold) changes every frame, and that is a thing to read,
 * not a thing to be told sixty times a second. The simulation keeps one
 * live object describing it and main.js hands over a function that returns
 * that object, so nothing is copied and nothing here imports the simulation.
 * @type {(() => {on:boolean, hit:boolean, full:boolean, progress:number})|null}
 */
let beamSource = null;

/** The trip she is on, or null. Handed in by main. @type {(function():Object)|null} */
let legSource = null;

/**
 * Ask what the beam is doing. Never throws, and never trusts the answer:
 * every field is checked again where it is used.
 * @returns {Object|null} the live beam state, or null when there is nobody to ask
 */
function readBeam() {
  if (!beamSource) return null;
  try {
    const b = beamSource();
    return (b && typeof b === 'object') ? b : null;
  } catch (e) {
    // As with the airspeed: a source that throws is not asked again. The hum
    // still starts and stops on the bus, it just stops saying anything.
    beamSource = null;
    return null;
  }
}

/** Normalised pointer travel accumulated since the last engine tick. */
let ptrTravelX = 0, ptrTravelY = 0;
let ptrLastX = null, ptrLastY = null;
let ptrDown = false;

/**
 * Is this pointer flying the ship, or just looking around. Mirrors the rule
 * the input module uses: a finger always steers and a mouse only ever looks.
 * @param {string} type
 * @returns {boolean}
 */
function pointerSteers(type) {
  return type === 'touch' && ptrDown;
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
  const leg = flying && legSource ? legSource() : null;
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
  // What a wind is giving her on top of her own way, 0 to 1.
  const carry = leg && leg.wind > 0 ? leg.wind * throttle : 0;
  const hz = (E.hzIdle + throttle * (E.hzCruise - E.hzIdle) + strain * throttle * E.hzStrain + carry * E.ride.engineHz) *
    (fault ? E.faultHzMul : 1);
  const glide = E.glide / E.glideTauDivisor;

  try {
    setSmooth(engFund.frequency, 'fund', safeHz(hz), t, glide, E.epsilonHz);
    if (engLoop) {
      const P = AUDIO.sampled.engine;
      setSmooth(engLoop.playbackRate, 'looprate', P.rateIdle * Math.pow(hz / E.hzIdle, P.follow), t, glide, P.epsilonRate);
    }
    setSmooth(engBody.frequency, 'body', safeHz(hz * E.bodyMul), t, glide, E.epsilonHz);
    setSmooth(engClatter.frequency, 'clat', safeHz(hz * E.clatterMul), t, glide, E.epsilonHz);
    setSmooth(engClatterBand.frequency, 'clatB', safeHz(hz * E.clatterMul), t, glide, E.epsilonHz);
    setSmooth(engChugLfo.frequency, 'chugHz', safeHz(hz * E.chugRatio), t, glide, E.epsilonHz);

    // The lope picks up with the throttle and with nothing else. Steering
    // effort raises the pitch and opens the filter, but it does not make a
    // diesel fire more often. A knocked out drive slows it by the same
    // factor as the pitch, so the strokes come further apart.
    if (engLopeLfo) {
      setSmooth(engLopeLfo.frequency, 'lopeHz',
        safeHz((E.lopeHzIdle + throttle * (E.lopeHzCruise - E.lopeHzIdle)) *
          (fault ? E.faultHzMul : 1)),
        t, glide, E.lopeEpsilonHz);
    }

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
    // Rougher at the firing rate, and each stroke of the lope nearly cuts
    // out before the next catches. The two depths together must stay under
    // the chug's base gain; AUDIO.engine.chugBase has the sum.
    setSmooth(engChugDepth.gain, 'chug', -E.chugDepth * (fault ? E.faultChugMul : 1),
      t, E.chugGlide, E.epsilonGain);
    if (engLopeDepth) {
      setSmooth(engLopeDepth.gain, 'lope', E.lopeDepth * (fault ? E.faultLopeMul : 1),
        t, E.chugGlide, E.epsilonGain);
    }

    if (engPan) setSmooth(engPan.pan, 'pan', lean * E.pan, t, E.panSmooth, E.epsilonPan);

    // The wind follows her way through the air and nothing else. Moored, or
    // stopped dead in the sky, there is none.
    if (windLevel) {
      const W = E.wind;
      const R = E.ride;
      const air = flying ? throttle : 0;
      // Two slow waves that never meet, which is near enough to weather.
      const gust = carry > 0 ? 1 + R.gust * Math.sin(t * R.gustHz * 6.283) * Math.sin(t * R.gustHz * 2.6) : 1;
      setSmooth(windLevel.gain, 'wind', (Math.pow(air, W.curve) * W.gain + carry * R.gain) * gust,
        t, carry > 0 ? R.glide : W.glide, E.epsilonGain);
      setSmooth(windBand.frequency, 'windHz',
        safeHz((W.hzStill + air * (W.hzFull - W.hzStill) + carry * R.hz) * gust), t, W.glide, E.epsilonHz);
    }
    if (dreadLevel) {
      setSmooth(dreadLevel.gain, 'dread', leg ? leg.danger * E.dread.gain : 0, t, E.dread.glide, E.dread.epsilon);
    }
  } catch (e) {
    // A context that has gone away mid-tick. Stop trying to drive it.
    stopTicker();
  }

  creakAlong(leg, dt);

  // The mining beam's hum is steered from the same clock. Outside the block
  // above on purpose, and it catches its own failures: whatever goes wrong
  // with a hum must not stop the engine being driven.
  driveBeam(t);
}

/** Seconds to the next groan, and whether the chart is holding everything still. */
let creakIn = 0;
let chartUp = false;

/** The hull complaining, for as long as she is deep, and oftener the deeper. */
function creakAlong(leg, dt) {
  if (!leg || !leg.deep || chartUp) return;
  creakIn -= dt;
  if (creakIn > 0) return;
  const C = SFX.creak, grip = squeeze(leg.pressure);
  creakIn = (C.slow + (C.fast - C.slow) * grip) * (1 + C.scatter * (Math.random() - 0.5));
  sCreak(grip);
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

  if (!budget(PRI_LOW, C.bodyDur, click ? 4 : 2)) return;

  // `level` is untrusted: an object would make this NaN, and a NaN duration
  // handed to the budget would sit in the voice array forever.
  const lvl = Number(level);
  const n = Number.isFinite(lvl) ? Math.max(0, Math.min(C.levelCap, lvl - 1)) : 0;

  // Never twice the same. A perfectly repeated thump is a metronome, and a
  // metronome is what makes a sound unbearable rather than merely frequent.
  const detune = (Math.random() * 2 - 1) * C.jitterCents;
  const vary = 1 + (Math.random() * 2 - 1) * C.jitterGain;
  if (recipe('gun', { gain: sustain * vary, rate: Math.pow(2, detune / 1200) * (1 + n * AUDIO.sampled.gunLevelRate) })) return;

  tone({
    type: 'triangle', hz: C.bodyHz + n * C.levelHz, to: C.bodyDrop, detune,
    dur: Math.max(C.minDur, C.bodyDur + n * C.levelDur),
    gain: C.bodyGain * sustain * vary, attack: C.attack
  });
  // The shot itself. Every one has it, or it is not a gun.
  noise({
    filter: 'highpass', fhz: C.crackHz, dur: C.crackDur, hold: C.crackHold,
    gain: C.crackGain * sustain * vary, attack: AUDIO.snap
  });
  if (click) {
    // And the report, coming back off the cloud.
    noise({
      filter: 'lowpass', fhz: C.tailHz, fto: C.tailDrop, dur: C.tailDur,
      gain: C.tailGain * sustain * vary, wide: true, wet: C.wet
    });
    noise({
      fhz: C.clickHz, fto: C.clickDrop, q: C.clickQ, dur: C.clickDur,
      gain: C.clickGain * sustain * vary
    });
  }
}

/** Hostile shot. Thin and high, so you can tell it from your own gun. */
function sBolt(kind, pos) {
  const C = SFX.bolt;
  const at = placeOf(pos, 0);
  const pan = at.pan;
  // A salvo is several of these a fraction of a second apart, so each one is
  // rolled a little off pitch and level, as the gun is.
  const detune = jitterCents(C.jitterCents);
  const vary = jitterLevel(C.jitterGain) * at.gain;
  if (kind === 'barge') {
    // A barge fires shells, not darts. Lower, fatter, and slower to leave.
    const H = SFX.barge;
    if (!gate('shell', C.cooldown)) return;
    if (!budget(PRI_LOW, H.shellDur, 1)) return;
    if (recipe('shell', { gain: vary, pan, wet: at.wet })) return;
    tone({
      type: 'sawtooth', hz: H.shellHz, to: H.shellDrop, detune, dur: H.shellDur,
      gain: H.shellGain * vary,
      filter: 'lowpass', fhz: H.shellLowpassHz, q: H.shellLowpassQ, pan, wet: at.wet
    });
    return;
  }
  if (!gate('bolt', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur, 2)) return;
  if (recipe('bolt', { gain: vary, pan, wet: at.wet })) return;
  // A triangle, not the square it was: the falling pitch is what says "shot",
  // and the square's upper harmonics were only what made it sting.
  tone({
    type: 'triangle', hz: C.hz, to: C.drop, detune, dur: C.dur, gain: C.gain * vary,
    filter: 'bandpass', fhz: C.bpHz, fto: C.bpHz * C.drop / C.hz, q: C.bpQ, pan, wet: at.wet
  });
  // The spit on the front of it, which is what a small speaker has to go on.
  noise({ fhz: C.zapHz, fto: C.zapDrop, q: C.zapQ, dur: C.zapDur, gain: C.zapGain * vary, pan, wet: at.wet });
}

/**
 * Hostile hit but still flying.
 * A barge has armour, and a shot that bounces off it must sound like nothing
 * happened, otherwise a child keeps shooting the wrong part of the boss.
 * @param {Object} p
 */
function sFoeHit(p) {
  const pos = p && p.pos;
  const pan = panOf(pos);

  if (p && p.kind === 'barge') {
    const H = SFX.barge;
    if (p.blocked) {
      if (!gate('block', SFX.foeHit.cooldown)) return;
      if (!budget(PRI_LOW, H.blockDur, 2)) return;
      if (recipe('block', { pan })) return;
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
    if (recipe('weak', { pan })) return;
    bell({ hz: H.weakHz, ratio: H.weakRatio, index: H.weakIndex, dur: H.weakDur, gain: H.weakGain, pan });
    return;
  }

  const C = SFX.foeHit;
  if (!gate('foehit', C.cooldown)) return;
  if (!budget(PRI_LOW, C.tickDur, 3)) return;
  // The most repeated hostile sound there is, so never the same twice. And a
  // triangle pip: the square had nothing after it to stop its harmonics.
  const vary = jitterLevel(C.jitterGain);
  if (recipe('foeHit', { gain: vary, pan })) return;
  noise({ fhz: C.tickHz, q: C.tickQ, dur: C.tickDur, gain: C.tickGain * vary, pan });
  noise({ filter: 'highpass', fhz: C.sparkHz, dur: C.sparkDur, gain: C.sparkGain * vary, attack: AUDIO.snap, pan });
  tone({
    type: 'triangle', hz: C.pipHz, to: C.pipDrop, detune: jitterCents(C.jitterCents),
    dur: C.pipDur, gain: C.pipGain * vary, pan
  });
}

/** Hostile destroyed. The screech and the bang. */
function sFoeDie(kind, pos) {
  if (kind === 'barge') { sBargeDie(pos); return; }
  const C = SFX.foeDie;
  if (!gate('foedie', C.cooldown)) return;
  // Four sources: the thump has an overtone a small speaker can play. The bits
  // of her book themselves, in grains().
  if (!budget(PRI_HIGH, C.boomDur, 4)) return;
  const scale = kind === 'grabber' ? C.grabberScale : 1;
  const at = placeOf(pos, C.wet);
  const pan = at.pan;
  const wet = at.wet;
  // One roll for the whole kill, so the thump and its overtone move together
  // and stay an exact multiple apart.
  const detune = jitterCents(C.jitterCents);
  const vary = jitterLevel(C.jitterGain) * at.gain;
  if (recipe('foeDie', { gain: vary, rate: scale, pan, wet })) return;
  tone({
    type: 'sawtooth', hz: C.screechHz * scale, to: C.screechDrop * scale, detune,
    dur: C.screechDur, gain: C.screechGain * vary,
    filter: 'bandpass', fhz: C.screechHz * scale, fto: C.screechDrop * scale,
    q: C.screechQ, pan, wet
  });
  noise({ filter: 'lowpass', fhz: C.boomHz, fto: C.boomHz > C.boomDrop ? C.boomDrop : C.boomHz, dur: C.boomDur, gain: C.boomGain * vary, pan, wet, wide: true });
  grains({
    count: C.grains, span: C.grainSpan, fhz: C.grainHz * scale, spread: C.grainSpread, q: C.grainQ,
    dur: C.grainDur, gain: C.grainGain * vary, pan, scatter: C.grainScatter, wet
  });
  tone({
    type: 'sine', hz: C.thumpHz, to: C.thumpDrop, detune,
    dur: C.thumpDur, gain: C.thumpGain * vary, pan
  });
  // The same fall, higher and quieter, for speakers with no bass. The rule
  // and the sums are at AUDIO.sfx.damage.
  tone({
    type: 'triangle', hz: C.thumpHz * C.overMul, to: C.thumpDrop * C.overMul, detune,
    dur: C.thumpDur, gain: C.overGain * vary, pan
  });
}

/** How many hostiles have screeched in quick succession. */
let spawnStreak = 0;

/** Did a wave:warn arrive for the wave that is about to land. */
let warned = false;

/** Hostile arriving. A cluster climbs in pitch so a wave reads as a swarm. */
/**
 * A hostile holding its aim: a stinger before its bolt, a barge before its
 * salvo.
 *
 * Pitched UP across the whole wind up so it resolves at the shot, and panned
 * to the side of the ship the hostile is on (her side, not the world's: see
 * panOf), so a player can tell where it is coming from without having found
 * it yet. Low priority: if the mix is busy with a wave this is allowed to
 * drop, because the eye is still lit either way.
 *
 * It lasts exactly as long as the payload says the wind up does, whatever
 * that is, and three things happen across that time together. The pitch
 * rises. The level SWELLS, from a fraction of its peak to all of it at the
 * shot, because a warning that is a pluck has gone quiet by the time it
 * matters. And the bandpass rides up with the pitch at a fixed multiple of
 * it (both are exponential ramps over the same span, so the ratio holds),
 * which keeps the note itself in the band the whole way. The band used to
 * sit still at 1900 Hz while the note climbed underneath it, and what came
 * out was whichever harmonic was passing.
 * @param {{kind:string, pos:*, seconds:number}} p
 */
function sFoeAim(p) {
  const C = SFX.foeAim;
  if (!gate('foeaim', C.cooldown)) return;
  const dur = p && typeof p.seconds === 'number' && isFinite(p.seconds) ? p.seconds : C.dur;
  if (!budget(PRI_LOW, dur, 1)) return;
  // A barge is lower than a drifter in everything, its warning included.
  const scale = p && p.kind === 'barge' ? C.bargeScale : 1;
  if (recipe('foeAim', { pan: panOf(p && p.pos), rate: scale, dur })) return;
  tone({
    type: 'sawtooth', hz: C.hz * scale, to: C.rise * scale, glide: dur,
    dur, gain: C.gain, attack: C.attack, swell: C.swellFrom,
    filter: 'bandpass', fhz: C.hz * scale * C.bpMul, fto: C.rise * scale * C.bpMul, q: C.bpQ,
    pan: panOf(p && p.pos)
  });
}

function sFoeSpawn(kind) {
  if (kind === 'barge') { sBargeSpawn(); return; }
  const C = SFX.foeSpawn;
  if (since('foespawn') > C.streakResetAfter) spawnStreak = 0;
  if (!gate('foespawn', C.cooldown)) return;
  if (!budget(PRI_LOW, C.dur, 1)) return;
  const mul = Math.pow(C.streakStep, Math.min(spawnStreak, C.streakMax));
  spawnStreak++;
  if (recipe('foeSpawn', { rate: mul })) return;
  tone({
    type: 'sawtooth', hz: C.hz * mul, to: C.rise * mul, glide: C.glide,
    dur: C.dur, gain: C.gain,
    filter: 'bandpass', fhz: C.hz * mul * C.bpMul, fto: C.rise * mul * C.bpMul, fglide: C.glide, q: C.bpQ
  });
}

/** Hostile got past. Deliberately unremarkable. */
function sFoeEscape(kind) {
  const C = SFX.foeEscape;
  if (!gate('foeescape', C.cooldown)) return;
  if (kind === 'barge') {
    // Something that big leaving has to sound like something leaving.
    if (!budget(PRI_HIGH, C.bargeDur, 2)) return;
    if (recipe('bargeEscape')) return;
    noise({ filter: 'lowpass', fhz: C.bargeHz, fto: C.bargeDrop, dur: C.bargeDur, gain: C.bargeGain });
    tone({
      type: 'sine', hz: C.bargeToneHz, to: C.bargeToneDrop,
      dur: C.bargeToneDur, gain: C.bargeToneGain
    });
    return;
  }
  if (!budget(PRI_LOW, C.dur, 1)) return;
  if (recipe('foeEscape')) return;
  noise({ filter: 'lowpass', fhz: C.hz, fto: C.drop, dur: C.dur, gain: C.gain });
}

/**
 * Ore shattering. The pitch is the ore's own note, so a child learns the three
 * types by ear before they ever read the manifest.
 * @param {string} oreKey
 * @param {number} scale overall level
 * @param {*} pos
 * @param {boolean} pip play the "got it" flourish
 * @param {number} [climb] notes of the key to raise the flourish by, in a run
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

function sShatter(oreKey, scale, pos, pip, climb) {
  const C = SFX.ore;
  const O = oreVoice(oreKey);
  const at = placeOf(pos, C.wet);
  const pan = at.pan;
  const wet = at.wet;

  // One roll for the whole shatter. The partials are at fixed ratios to each
  // other, and that set of ratios is the sound of the thing breaking, so
  // they all move by the same few cents or not at all.
  const detune = jitterCents(C.jitterCents);
  const vary = scale * jitterLevel(C.jitterGain) * at.gain;
  // Stone, when there is a recording of it. The pip is the tune of a run and is always hers.
  const P = AUDIO.sampled;
  if (scapeOn && recipeOf(P.ore[oreKey] || P.ore.other, { gain: vary, pan, wet })) {
    if (pip) orePip(O, climb, detune, vary, pan);
    return;
  }

  noise({
    fhz: O.noiseHz, fto: O.noiseHz * C.crackSweep, q: O.noiseQ,
    dur: C.crackDur, gain: C.crackGain * vary, pan, wet
  });

  for (let i = 0; i < C.partials.length; i++) {
    tone({
      type: 'triangle', hz: O.hz * C.partials[i], detune,
      dur: O.ring * (1 - i * C.partialDecay), gain: C.toneGain * C.partialGains[i] * O.tone * vary,
      attack: 0.002, pan
    });
  }

  // Stone comes apart as well as ringing, when it is a break worth the voices.
  const D = C.debris;
  if (D && scale >= D.from) {
    grains({
      count: D.count, span: D.span, fhz: O.noiseHz, spread: D.spread, q: D.q,
      dur: D.dur, gain: D.gain * vary, pan, scatter: D.scatter, wet
    });
  }
  if (pip) orePip(O, climb, detune, vary, pan);
}

/**
 * The pip on a mined rock: the ore's own note, or `climb` notes of the key
 * above it when this is one of a run. It is the same over either soundscape.
 */
function orePip(O, climb, detune, vary, pan) {
  const C = SFX.ore;
  const hz = O.hz * scaleClimb(O.degree, climb);
  tone({
    type: 'sine', hz, to: hz * C.pipMul, glide: C.pipDur, detune,
    dur: C.pipDur, gain: C.pipGain * vary, delay: C.pipDelay, pan
  });
}

/** How many ore have been mined one straight after another. */
let mineRun = 0;

/**
 * Ore mined.
 *
 * A run of them climbs: each pip a note of the key higher than the last, up
 * to an octave, and back to the ore's own note after a pause. The same idea
 * as the hostile spawn streak, and for the opposite feeling.
 */
function sMine(oreKey, pos) {
  const C = SFX.ore;
  // Asked before the gate, because the gate is what moves the clock on.
  if (since('mine') > C.runResetAfter) mineRun = 0;
  if (!gate('mine', C.cooldown)) return;
  // The beam's hum has just climbed to the top of its rise to say the chunk
  // is about to give. Now it has, the hum steps back and the ore speaks.
  hushBeam();
  // The ore's own ring, not ferrite's. Aetherite rings for 0.42s and was
  // being booked against the budget as if it lasted 0.16.
  if (!budget(PRI_LOW, oreVoice(oreKey).ring, shatterCost(true))) return;
  sShatter(oreKey, 1, pos, true, mineRun);
  // Counted only when it was heard, so a refused sound does not skip a note.
  if (mineRun < C.runMax) mineRun++;
}

/**
 * SHE HAS HIT SOMETHING: a dull clang and a crunch. The plate rings, low and
 * short and with the top taken off it, and what she met gives way in bits.
 * The numbers and the reasons are at AUDIO.sfx.impact.
 *
 * @param {{x:number,y:number,z:number}} [pos] where it was
 * @param {number} [hard] 0..1, how hard; all of it when not said
 * @param {'rock'|'dock'} kind which way the one sound leans
 *
 * Whoever calls it has passed the `impact` gate and booked IMPACT_SOURCES
 * voices: two bells at two each, the knock and the crunch. The bits book
 * themselves.
 */
const IMPACT_SOURCES = 6;
function sImpact(pos, hard, kind) {
  const C = SFX.impact;
  const K = C[kind] || C.rock;
  const h = (typeof hard === 'number' && isFinite(hard)) ? (hard < 0 ? 0 : (hard > 1 ? 1 : hard)) : 1;
  const k = C.floor + (1 - C.floor) * h;
  // She is the thing that was hit, so it is close, and only a little to one side.
  const pan = panOf(pos) * C.panKeep;
  const wet = C.wet;
  if (recipe(kind === 'dock' ? 'impactDock' : 'impactRock', { gain: k, pan })) return;
  const hz = C.clangHz * K.pitch * Math.pow(2, jitterCents(C.jitterCents) / 1200);
  bell({
    hz, ratio: C.clangRatio, index: C.clangIndex, indexDecay: C.clangStrike,
    dur: C.clangDur, gain: C.clangGain * K.clang * k, lowpassHz: C.clangLowpassHz, pan, wet
  });
  bell({
    hz: hz * C.secondMul, ratio: C.clangRatio, index: C.clangIndex * C.secondIndex, indexDecay: C.clangStrike,
    dur: C.secondDur, gain: C.secondGain * K.clang * k, lowpassHz: C.clangLowpassHz, pan, wet
  });
  // The knock, which is the part of the clang a small speaker plays.
  tone({
    type: 'triangle', hz: C.knockHz * K.pitch, to: C.knockDrop * K.pitch,
    dur: C.knockDur, gain: C.knockGain * k, attack: AUDIO.snap, pan
  });
  noise({
    fhz: C.crunchHz, fto: C.crunchDrop, q: C.crunchQ, dur: C.crunchDur, hold: C.crunchHold,
    gain: C.crunchGain * K.crunch * k, pan, wet, wide: true
  });
  grains({
    count: C.grains, span: C.grainSpan, fhz: C.grainHz, spread: C.grainSpread, q: C.grainQ,
    dur: C.grainDur, gain: C.grainGain * K.crunch * k, pan, scatter: C.grainScatter, wet
  });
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
  // She has hit it, so it is heard whatever else is going on: but one clang to
  // a meeting, however many times a long scrape says so.
  const I = SFX.impact;
  const struck = gate('impact', I.cooldown);
  if (!budget(PRI_HIGH, struck ? I.clangDur : oreVoice(oreKey).ring,
    shatterCost(false) + (struck ? IMPACT_SOURCES : 0) + (graced ? 1 : 0))) return;
  // Hurt, the hull says so as well (sDamage), and the two are heard as one blow.
  if (struck) sImpact(pos, graced ? I.graze : I.hurt, 'rock');
  sShatter(oreKey, SFX.ore.crashScale, pos, false);
  if (graced) {
    const C = SFX.damage;
    tone({
      type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur * C.gracedDurMul,
      gain: C.thudGain * C.gracedGainMul, attack: C.thudAttack, pan: panOf(pos)
    });
  }
}

/**
 * Fended off a dock. The thud of a blow that did no harm, as off the heart of
 * a mother lode, and louder the harder she went in.
 */
function sDockBump(p) {
  const C = SFX.damage;
  const I = SFX.impact;
  const struck = gate('impact', I.cooldown);
  if (!budget(PRI_HIGH, struck ? I.clangDur : C.thudDur, 1 + (struck ? IMPACT_SOURCES : 0))) return;
  if (struck) sImpact(p && p.pos, p && p.hard, 'dock');
  tone({
    type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur * C.gracedDurMul,
    gain: C.thudGain * C.gracedGainMul * (I.thudFloor + (1 - I.thudFloor) * Math.min(1, p && p.hard || 0)), attack: C.thudAttack, pan: panOf(p && p.pos)
  });
}

/** Shot ore with nowhere to put it. The shatter, then a flat refusal. */
function sHoldFull(oreKey, pos) {
  const C = SFX.holdFull;
  if (!gate('holdfull', C.cooldown)) return;
  // The refusal is two low notes, and the hum on a full hold is a low note
  // too. It stands back for this as it does for a shatter.
  hushBeam();
  if (!budget(PRI_LOW, C.dur * 2 + C.gap, shatterCost(false) + 2)) return;
  sShatter(oreKey, C.shatterScale, pos, false);
  if (recipe('holdFull', { delay: 0.04 })) return;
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
  // Three common layers, plus up to two more for the layer that names the cause.
  if (!budget(PRI_HIGH, C.thudDur, 6)) return;

  const amount = (p && typeof p.amount === 'number' && isFinite(p.amount)) ? p.amount : C.refAmount;
  let g = amount / C.refAmount;
  if (g < C.gainMin) g = C.gainMin;
  if (g > C.gainMax) g = C.gainMax;

  const src = p && p.source;
  if (src === 'pressure') { sPlate(); hullLow(p); return; }
  // A recording of the blow, over the thud that is felt more than heard.
  const P = AUDIO.sampled;
  if (scapeOn && recipeOf(P.hit[src] || P.hit.rock, { gain: g })) {
    tone({ type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur, gain: C.thudGain * g * P.hitThud, attack: 0.002 });
    duck(Math.max(C.duck, AUDIO.engine.stumbleDepth), C.duckHold + AUDIO.engine.stumbleHold);
    hullLow(p);
    return;
  }

  tone({ type: 'sine', hz: C.thudHz, to: C.thudDrop, dur: C.thudDur, gain: C.thudGain * g, attack: 0.002 });
  // The thud again, four times higher and much quieter. The sine above is
  // the weight of the hit on headphones and does not exist on a phone; this
  // is the part of it a small speaker can play. AUDIO.sfx.damage has the
  // rule, and why the two together are no louder than the thud was alone.
  tone({
    type: 'triangle', hz: C.thudHz * C.overMul, to: C.thudDrop * C.overMul,
    dur: C.thudDur, gain: C.overGain * g, attack: C.thudAttack
  });
  noise({ filter: 'lowpass', fhz: C.bedHz, dur: C.bedDur, gain: C.bedGain * g, wet: C.wet, wide: true });
  // The first thing a hit says, and the part of it a small speaker can play.
  noise({ filter: 'highpass', fhz: C.crackHz, dur: C.crackDur, hold: C.crackHold, gain: C.crackGain * g, attack: AUDIO.snap });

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
  hullLow(p);
}

/** Hull running low, said once per leg and only on the way down. */
function hullLow(p) {
  const A = SFX.hullAlarm;
  const hull = p && typeof p.hull === 'number' ? p.hull : null;
  const hullMax = p && typeof p.hullMax === 'number' && p.hullMax > 0 ? p.hullMax : null;
  if (!hullWarned && hull !== null && hullMax !== null && hull / hullMax <= A.at && hull > 0) {
    hullWarned = true;
    sHullAlarm();
  }
}

/**
 * The hull is nearly gone.
 *
 * Everything the klaxon is not, so that the two can never be mistaken for
 * each other with a fight going on: low where that is high, slow where that
 * is quick, soft edged where that scoops, steady where that wavers. A pair
 * of low notes falling, twice, each one two sawtooths just out of tune so it
 * throbs. AUDIO.sfx.hullAlarm has the numbers side by side.
 */
function sHullAlarm() {
  const A = SFX.hullAlarm;
  const step = A.dur + A.gap;
  const total = A.delay + A.pattern.length * step;
  // One pulse sounds at a time, so one pulse's sources are what is booked:
  // the note, the one beside it, and the octave above.
  budget(PRI_ALWAYS, total, A.unison.length + 2);
  if (recipe('hullAlarm')) { duck(A.duck, total); return; }
  for (let i = 0; i < A.pattern.length; i++) {
    const hz = A.pattern[i] ? A.hzHigh : A.hzLow;
    const delay = A.delay + i * step;
    tone({
      type: 'sawtooth', hz, dur: A.dur, hold: A.hold, attack: A.attack, gain: A.gain, delay,
      unison: A.unison, unisonGain: A.unisonGain,
      filter: 'lowpass', fhz: A.lowpassHz, q: A.lowpassQ
    });
    // The same note an octave up and quiet, for speakers with no bottom.
    tone({
      type: 'triangle', hz: hz * A.overMul, dur: A.dur, hold: A.hold, attack: A.attack,
      gain: A.overGain, delay
    });
  }
  duck(A.duck, total);
}

/* ---------- the air she is in ---------- */

/** A plate gone to the deep: a rivet, and then the plate. */
function sPlate() {
  const C = SFX.damage.plate;
  if (recipe('plate')) { duck(SFX.damage.duck, C.ringDelay + C.dur); return; }
  tone({ type: 'square', hz: C.hz, to: C.drop, dur: C.dur, gain: C.gain, attack: 0.002, filter: 'lowpass', fhz: 1400 });
  bell({ hz: C.ringHz, ratio: C.ringRatio, index: C.ringIndex, dur: C.ringDur, gain: C.ringGain, delay: C.ringDelay });
  duck(SFX.damage.duck, C.ringDelay + C.dur);
}

/** One groan from the hull. @param {number} grip how hard she is squeezed, 0 to 1 */
function sCreak(grip) {
  const C = SFX.creak;
  const dur = C.dur + C.durMore * Math.random(), ticks = Math.round(C.ticks + C.ticksMore * grip);
  if (!budget(PRI_LOW, dur, 3 + ticks)) return;
  const F = AUDIO.sampled.creakFloor;
  if (recipe('creak', { gain: F + (1 - F) * grip, pan: Math.random() * 1.2 - 0.6 })) return;
  const hz = C.hzLow + (C.hzHigh - C.hzLow) * Math.random(), pan = Math.random() * 1.2 - 0.6;
  const bend = Math.random() < 0.5 ? 1 + C.bend : 1 - C.bend;
  tone({
    type: 'sawtooth', hz, to: hz * bend, dur, attack: 0.09, hold: dur * 0.4, gain: C.gain + C.gainMore * grip, pan,
    filter: 'bandpass', fhz: C.bandHz * jitterLevel(0.3), fto: C.bandHz * bend, q: C.bandQ,
    vibHz: C.vibHz, vibCents: C.vibCents
  });
  for (let i = 0; i < ticks; i++) {
    noise({
      fhz: C.tickHz * jitterLevel(0.4), q: C.tickQ, dur: C.tickDur, attack: AUDIO.snap,
      gain: C.tickGain * (0.4 + 0.6 * Math.random()), delay: dur * (i + Math.random()) / ticks, pan
    });
  }
}

/** A rush of air: up as a wind takes her, down as it lets her go. */
function sGust(C, key) {
  if (!gate(key, C.cooldown) || !budget(PRI_LOW, C.dur, 1)) return;
  if (recipe(key === 'windin' ? 'windIn' : 'windOut')) return;
  noise({ fhz: C.hz, fto: C.to, q: C.q, dur: C.dur, gain: C.gain, attack: C.attack, swell: C.swell });
}

/** Over the line into drifter country. The bed under it comes up behind. */
function sCountryIn() {
  const C = SFX.countryIn;
  if (!gate('countryin', C.cooldown) || !budget(PRI_LOW, C.dur, 3)) return;
  // Weather, a long way off, under the two notes.
  recipe('countryIn');
  const o = { type: 'sawtooth', dur: C.dur, attack: C.attack, hold: C.hold, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz };
  tone(Object.assign({ hz: C.hz }, o));
  tone(Object.assign({ hz: C.hz * C.second }, o));
  // For a speaker with no bottom to it.
  tone({ type: 'triangle', hz: C.hz * 4, dur: C.dur, attack: C.attack, hold: C.hold, gain: C.overGain });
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
  stopBeam();
  budget(PRI_ALWAYS, C.groanDur, 4);
  if (recipe('abort')) { duck(C.duck, C.duckHold); return; }
  // Held at level for the first part of the fall. A groan is something that
  // goes on; as a pluck this had gone quiet before the pitch had moved far.
  tone({
    type: 'sawtooth', hz: C.groanHz, to: C.groanDrop, dur: C.groanDur, hold: C.groanHold,
    gain: C.groanGain,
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
 *
 * Each blast is built as a horn and not as a beep. It scoops up into its
 * note, the filter opens under the attack so it blooms, three sawtooths a
 * few cents apart give it width and a slow beat, it wavers while it holds
 * and it droops as it stops. AUDIO.sfx.klaxon says what each of those is
 * worth and why none of them raises the peak.
 */
function sKlaxon() {
  const C = SFX.klaxon;
  if (!gate('klaxon', C.cooldown)) return;
  const step = C.blast + C.gap;
  // Blasts fall into phrases with a rest between them, so where each one
  // starts is counted up rather than multiplied out.
  const phrases = Math.max(0, Math.ceil(C.pattern.length / C.phrase) - 1);
  const total = C.pattern.length * step + phrases * C.rest;
  // The budget is a cap on what SOUNDS at once, and the blasts follow one
  // another: only one of them is ever sounding. So this books one blast's
  // worth of sources for the length of the whole call (the horn, the
  // oscillators either side of it, its vibrato, and the octave below), not
  // every blast's for all of it. Booking all of them would hold twenty
  // slots for two seconds and silence the pilot's own gun under the alarm
  // that tells them to use it.
  budget(PRI_ALWAYS, total, C.unison.length + 3);
  if (recipe('klaxon')) { duck(C.duck, total); return; }
  let at = 0;
  for (let i = 0; i < C.pattern.length; i++) {
    if (i > 0 && i % C.phrase === 0) at += C.rest;
    const hz = C.pattern[i] ? C.hzHigh : C.hzLow;
    // The horn itself.
    tone({
      type: 'sawtooth', hz, to: hz * C.droop, dur: C.blast, hold: C.hold, gain: C.gain, delay: at,
      attack: C.attack, scoopFrom: C.scoopFrom, scoop: C.scoop,
      unison: C.unison, unisonGain: C.unisonGain,
      vibHz: C.vibHz, vibCents: C.vibCents, vibIn: C.vibIn,
      filter: 'lowpass', fhz: C.bloomHz, fto: C.lowpassHz, fglide: C.bloom, q: C.lowpassQ
    });
    // An octave below for weight. A klaxon with no bottom sounds like a toy.
    // A square, whose odd harmonics are the part of it a small speaker can
    // play. It scoops and droops with the horn but holds steady under the
    // vibrato, as the pipe would under the reed.
    tone({
      type: 'square', hz: hz / 2, to: (hz / 2) * C.droop, dur: C.blast, hold: C.hold,
      gain: C.gain * C.subGain, delay: at, attack: C.attack,
      scoopFrom: C.scoopFrom, scoop: C.scoop,
      filter: 'lowpass', fhz: C.bloomHz, fto: C.lowpassHz, fglide: C.bloom, q: C.subLowpassQ
    });
    at += step;
  }
  duck(C.duck, total);
}

/** The wave landing, when the klaxon already did the warning. */
function sWaveStart() {
  const C = SFX.waveStart;
  if (!budget(PRI_HIGH, C.noiseDur, 3)) return;
  if (recipe('waveStart')) return;
  tone({ type: 'sine', hz: C.hz, dur: C.dur, gain: C.gain, attack: C.attack });
  // Everything else in this sound is under 200 Hz, which on a phone is
  // nothing at all. A quiet overtone of the sine, so the wave landing is an
  // event on every speaker. AUDIO.sfx.damage has the rule.
  tone({
    type: 'triangle', hz: C.hz * C.overMul, dur: C.dur, gain: C.overGain, attack: C.attack
  });
  noise({ filter: 'lowpass', fhz: C.noiseHz, dur: C.noiseDur, gain: C.noiseGain, attack: C.noiseAttack });
}

/** Wave cleared. Rising bells, longer and fuller for the last one. */
function sWaveClear(last) {
  const C = SFX.waveClear;
  const notes = last ? C.notes.concat([C.lastNote]) : C.notes;
  const dur = last ? C.lastDur : C.dur;
  if (!budget(PRI_HIGH, dur, notes.length * 2)) return;
  if (recipe(last ? 'waveClearLast' : 'waveClear')) return;
  for (let i = 0; i < notes.length; i++) {
    bell({ hz: notes[i], ratio: C.ratio, index: C.index, dur, gain: C.gain, delay: i * C.gap });
  }
}

/** Cast off. A ship's horn: low, warm, and nothing like the klaxon. */
function sLegStart() {
  const C = SFX.legStart;
  budget(PRI_ALWAYS, C.dur, 2);
  if (recipe('legStart')) { duck(C.duck, C.dur); return; }
  // Held: a horn is leaned on. Both notes hold together and fall together.
  tone({
    type: 'sawtooth', hz: C.hz, dur: C.dur, hold: C.hold, gain: C.gain, attack: C.attack,
    filter: 'lowpass', fhz: C.lowpassHz, q: C.lowpassQ
  });
  tone({
    type: 'sawtooth', hz: C.hz * C.fifthMul, dur: C.dur, hold: C.hold, gain: C.gain * C.fifthGain,
    attack: C.attack, filter: 'lowpass', fhz: C.lowpassHz, q: C.lowpassQ
  });
  duck(C.duck, C.dur);
}

/** The dock is in sight. A bell heard across a lot of open sky. */
function sDockApproach() {
  const C = SFX.dockApproach;
  if (!gate('dockapproach', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.dur, 2)) return;
  if (recipe('dockApproach')) return;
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
  if (recipe('dockBell', { delay: lead })) { duck(C.duck, lead + C.duckHold); return; }

  bell({
    hz: C.hz, ratio: C.ratio, index: C.index, indexDecay: C.indexDecay,
    dur: C.dur, gain: C.gain, delay: lead, wet: roomOf('bell')
  });
  bell({
    hz: C.hz, ratio: C.ratio, index: C.strike2Index, indexDecay: C.indexDecay,
    dur: C.dur, gain: C.strike2Gain, delay: lead + C.strike2Delay, wet: roomOf('bell')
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
  budget(PRI_ALWAYS, C.durs[C.durs.length - 1], C.notes.length * 2 + 3);
  for (let i = 0; i < C.notes.length; i++) {
    bell({
      hz: C.notes[i], ratio: C.ratio, index: C.index,
      dur: C.durs[i], gain: C.gains[i], delay: i * C.gap
    });
  }
  noise({ fhz: C.shimmerHz, q: C.shimmerQ, dur: C.shimmerDur, gain: C.shimmerGain, delay: C.gap });
  tone({ type: 'sine', hz: C.stampHz, to: C.stampDrop, dur: C.stampDur, gain: C.stampGain });
  // The stamp's overtone, so the ledger closes on a phone as well.
  tone({
    type: 'triangle', hz: C.stampHz * C.stampOverMul, to: C.stampDrop * C.stampOverMul,
    dur: C.stampDur, gain: C.stampOverGain
  });
  duck(C.duck, C.duckHold);
}

/* ---------- the grabber ---------- */

/** The running wind up voice, so it can be cut off the moment it resolves. */
let latchVoice = null;
let latchTimer = null;

/**
 * A grabber has latched on and is winding up. A rising servo whir that means
 * "shoot me, quickly". It is stopped by whatever resolves it.
 *
 * The whir climbs for as long as the latch says it will take, so the pitch
 * tops out as the grab lands and is a countdown the player can hear. It
 * used to climb for a fixed time of its own, and when the latch grew longer
 * than that the whir reached the top early and sat there.
 * @param {*} pos
 * @param {number} [seconds] how long the grabber takes, from the event
 */
function sLatch(pos, seconds) {
  const C = SFX.latch;
  stopLatch();
  if (!live()) return;
  const pan = panOf(pos);
  const windup = (typeof seconds === 'number' && isFinite(seconds) && seconds > 0)
    ? seconds : C.windup;
  if (!budget(PRI_HIGH, windup, 3)) return;
  // The clamp going on, over the grind of it.
  recipe('latch', { pan: panOf(pos) });
  noise({ fhz: C.clankHz, q: C.clankQ, dur: C.clankDur, gain: C.clankGain, pan });

  try {
    const t0 = now();
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(safeHz(C.hz), t0);
    osc.frequency.exponentialRampToValueAtTime(safeHz(C.rise), t0 + windup);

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
    latchTimer = setTimeout(stopLatch, (windup + C.maxHold) * 1000);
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

/* ---------- the mining beam ---------- */

/** The running hum, so it can be steered while it sounds and stopped after. */
let beamVoice = null;
let beamTimer = null;

/** The oscillators in the hum. What it books against the voice budget. */
const BEAM_SOURCES = 3;

/** The budget expiry those were booked to, so they can be handed back. */
let beamBooked = 0;

/** Audio clock time until which the hum stands back for a shatter. */
let beamHushUntil = 0;

/**
 * The mining beam has been switched on. Start its hum.
 *
 * Built and torn down the way the grabber's wind up is, because it is the
 * same kind of thing: a voice with no fixed length, held open by the game
 * and closed by an event. It claims its sources from the budget like any
 * other sound, it keeps hold of every node it makes so that all of them can
 * be released, and it has a timer that stops it if nothing else ever does.
 *
 * Unlike the wind up it is STEERED while it runs. Nothing about its pitch or
 * level is scheduled here: the gain starts at nothing and every change after
 * that, the first included, is the ticker easing a parameter toward a target
 * (see driveBeam). One way of moving a parameter, so two of them can never
 * be queued against each other.
 *
 * Not panned. The beam is the ship's own, and comes from where the pilot is.
 */
function startBeam() {
  const C = SFX.beam;
  if (beamVoice || !live()) return;
  if (!budget(PRI_HIGH, C.maxHold, BEAM_SOURCES)) return;
  beamBooked = bookedUntil;

  const oscs = [], mixes = [];
  try {
    const t0 = now();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);

    const add = (type, hz, cents, share) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(safeHz(hz), t0);
      if (cents) osc.detune.setValueAtTime(cents, t0);
      const m = ctx.createGain();
      m.gain.value = share;
      osc.connect(m); m.connect(g);
      oscs.push(osc); mixes.push(m);
    };
    // The note. A triangle: a hum, with nothing in it to buzz.
    add('triangle', C.idleHz, 0, C.mix);
    // The same note a few cents sharp and much quieter. The two beat, slowly
    // at idle and faster as the pitch climbs: the electrical flutter.
    add('triangle', C.idleHz, C.shimmerCents, C.shimmerMix);
    // An octave up, a pure sine, so there is something of it on a phone.
    add('sine', C.idleHz * C.partialMul, 0, C.partialMix);

    g.connect(sfxBus);
    for (let i = 0; i < oscs.length; i++) oscs[i].start(t0);
    beamVoice = { g, oscs, mixes };

    // These are new parameters. What the last hum was last told is not what
    // these have been told, which is nothing, so forget it or the first
    // write to each would be skipped as "no change".
    lastWrite.beamHz0 = lastWrite.beamHz1 = lastWrite.beamHz2 = lastWrite.beamLevel = undefined;
    driveBeam(t0);

    // Nothing may run forever. If no event stops the beam, this does.
    beamTimer = setTimeout(stopBeam, C.maxHold * 1000);
  } catch (e) {
    beamVoice = null;
    unbudget(beamBooked, BEAM_SOURCES);
    for (let i = 0; i < oscs.length; i++) { try { oscs[i].stop(); } catch (e2) { /* never started */ } }
    release(...oscs); release(...mixes);
  }
}

/** The beam is off. Let the hum go, quickly but not as a click. */
function stopBeam() {
  if (beamTimer !== null) { clearTimeout(beamTimer); beamTimer = null; }
  const v = beamVoice;
  beamVoice = null;
  if (!v) return;
  // Its slots go back now, not when the booking would have run out.
  unbudget(beamBooked, BEAM_SOURCES);
  if (!ctx) return;
  try {
    const C = SFX.beam;
    const t = now();
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setTargetAtTime(0, t, C.release);
    for (let i = 0; i < v.oscs.length; i++) v.oscs[i].stop(t + C.tail);
    v.oscs[0].onended = () => { release(v.g); release(...v.oscs); release(...v.mixes); };
  } catch (e) { /* it was already stopping */ }
}

/**
 * Steer the hum by what the beam is doing. Called from the engine ticker,
 * and once directly whenever something must take effect before the next tick.
 *
 * Three states, read off the live beam object every time and never
 * remembered: touching nothing, cutting (and how far through), or on a chunk
 * with no room aboard. AUDIO.sfx.beam says what each one sounds like and why.
 *
 * It also looks after its own existence, because the bus is not the whole
 * truth about whether a hum should be sounding. If the beam is on and there
 * is no hum (the game was muted when it came on, or the mix was too full to
 * start one) it starts one. If there is a hum and the beam is off, or the
 * leg is over, it stops it, whether or not anybody sent `beam:stop`.
 *
 * Runs sixteen times a second for as long as the beam is held. It makes no
 * objects: the state is somebody else's object, read in place.
 *
 * @param {number} t audio clock time
 */
function driveBeam(t) {
  try {
    const b = readBeam();
    const flying = S.mode === 'flight';
    if (!beamVoice) {
      if (b && b.on === true && flying) startBeam();
      return;
    }
    if (!flying || (b && b.on !== true)) { stopBeam(); return; }

    const C = SFX.beam;
    let hz = C.idleHz;
    let level = C.idleGain;
    if (b && b.hit === true) {
      if (b.full === true) {
        hz = C.fullHz;
        level = C.fullGain;
      } else {
        // Untrusted, like every number that arrives from outside. Anything
        // that is not a fraction of a cut is the start of one.
        let p = (typeof b.progress === 'number' && b.progress > 0) ? b.progress : 0;
        if (p > 1) p = 1;
        hz = C.cutHz * Math.pow(2, p * C.climbOctaves);
        level = C.cutGain + p * C.cutSwell;
      }
    }
    // A chunk has just given. The shatter has the floor.
    if (t < beamHushUntil) level *= C.mineDuck;

    const v = beamVoice;
    setSmooth(v.oscs[0].frequency, 'beamHz0', safeHz(hz), t, C.glide, C.epsilonHz);
    setSmooth(v.oscs[1].frequency, 'beamHz1', safeHz(hz), t, C.glide, C.epsilonHz);
    setSmooth(v.oscs[2].frequency, 'beamHz2', safeHz(hz * C.partialMul), t, C.glide, C.epsilonHz);
    setSmooth(v.g.gain, 'beamLevel', level, t, C.levelGlide, C.epsilonGain);
  } catch (e) {
    // A hum that cannot be steered is a hum that is stopped. It must not be
    // able to take the engine's ticker down with it.
    stopBeam();
  }
}

/**
 * Something is shattering that the hum should not sing over.
 * Takes effect at once rather than at the next tick, which could be 60 ms
 * away and is most of the length of the crack it is making room for.
 */
function hushBeam() {
  beamHushUntil = now() + SFX.beam.mineHush;
  if (beamVoice) driveBeam(now());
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
  if (recipe('steal', { pan: panOf(pos) })) { duck(C.duck, C.duckHold); return; }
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
  if (recipe('shakeoff', { pan })) return;
  bell({ hz: C.clangHz, ratio: C.clangRatio, index: C.clangIndex, dur: C.clangDur, gain: C.clangGain, pan });
  tone({
    type: 'sine', hz: C.pipHz, to: C.pipRise, glide: C.pipDur,
    dur: C.pipDur, gain: C.pipGain, delay: C.pipDelay, pan
  });
}

/* ---------- the barge ---------- */

/** The barge coming out of the cloud. A foghorn, an octave below anything else. */
function sBargeSpawn() {
  const C = SFX.barge;
  if (!gate('bargespawn', C.spawnCooldown)) return;
  budget(PRI_ALWAYS, C.spawnDur, 3);
  if (recipe('bargeSpawn')) { duck(C.duck, C.spawnDur); return; }
  // All three voices hold together. A foghorn is the longest held note in
  // the game, and on the decaying envelope it was a thud with a pitch.
  tone({
    type: 'sawtooth', hz: C.spawnHz, to: C.spawnDrop, dur: C.spawnDur, hold: C.spawnHold,
    gain: C.spawnGain,
    attack: 0.08, filter: 'lowpass', fhz: C.spawnLowpassHz, q: 1.2
  });
  tone({
    type: 'square', hz: C.spawnHz * C.spawnSubMul, to: C.spawnDrop * C.spawnSubMul,
    dur: C.spawnDur, hold: C.spawnHold, gain: C.spawnGain * C.spawnSubGain, attack: 0.08,
    filter: 'lowpass', fhz: C.spawnLowpassHz
  });
  // And one above the horn, for the speakers that cannot play the horn.
  tone({
    type: 'triangle', hz: C.spawnHz * C.spawnOverMul, to: C.spawnDrop * C.spawnOverMul,
    dur: C.spawnDur, hold: C.spawnHold, gain: C.spawnOverGain, attack: C.spawnAttack
  });
  duck(C.duck, C.spawnDur);
}

/** The barge going down. Long, low, and worth the trouble it took. */
function sBargeDie(pos) {
  const C = SFX.barge;
  if (!gate('bargedie', C.dieCooldown)) return;
  budget(PRI_ALWAYS, C.dieDur, 4);
  const at = placeOf(pos, C.dieWet);
  const pan = at.pan;
  const wet = at.wet;
  const k = at.gain;
  if (recipe('bargeDie', { gain: k, pan, wet })) { duck(C.duck, C.duckHold); return; }
  noise({ filter: 'lowpass', fhz: C.dieHz, fto: C.dieDrop, dur: C.dieDur, gain: C.dieGain * k, pan, wet, wide: true });
  // She does not go up once.
  noise({
    filter: 'lowpass', fhz: C.dieHz * C.dieSecondHz, fto: C.dieDrop, dur: C.dieDur * C.dieSecondDur,
    gain: C.dieGain * C.dieSecondGain * k, delay: C.dieSecondDelay, pan, wet, wide: true
  });
  grains({
    count: C.dieGrains, span: C.dieGrainSpan, fhz: C.dieGrainHz, spread: C.dieGrainSpread, q: C.dieGrainQ,
    dur: C.dieGrainDur, gain: C.dieGrainGain * k, pan, scatter: C.dieGrainScatter, wet
  });
  tone({
    type: 'sawtooth', hz: C.groanHz, to: C.groanDrop, dur: C.groanDur, gain: C.groanGain * k,
    filter: 'lowpass', fhz: C.groanLowpassHz, q: 1, pan
  });
  tone({ type: 'sine', hz: C.subHz, to: C.subDrop, dur: C.subDur, gain: C.subGain * k, pan });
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
  // Whichever way it is made, she has to know: a shot out engine sputters until it is back.
  if (p && p.system === 'engine') engineFault = down;
  if (recipe(down ? 'systemDown' : 'systemUp')) { if (down) duck(C.duck, C.duckHold); return; }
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

/**
 * Ore lined up to hit us. The least of the three warnings, and built to be:
 * a soft double tock, each one a triangle falling an octave in a twentieth
 * of a second, the second quieter like the echo of a ping. A knock, where
 * the other two are notes, and never the same knock twice.
 */
function sRockNear() {
  const C = SFX.rockNear;
  if (!gate('rocknear', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.dur * C.reps + C.gap, C.reps)) return;
  if (recipe('rockNear')) return;
  // One roll for the pair, so the echo is an echo of the tock before it.
  const detune = jitterCents(C.jitterCents);
  let level = C.gain * jitterLevel(C.jitterGain);
  for (let i = 0; i < C.reps; i++) {
    tone({
      type: 'triangle', hz: C.hz, to: C.drop, glide: C.glide, detune,
      dur: C.dur, attack: C.attack, gain: level, delay: i * (C.dur + C.gap)
    });
    level *= C.echo;
  }
}

/* ---------- deck and menus ---------- */

function sSell() {
  const C = SFX.sell;
  if (!budget(PRI_HIGH, C.dur, C.notes.length * 2 + 1)) return;
  // Coin, under the chime.
  recipe('coins');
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
  if (recipe('click')) return;
  noise({ fhz: C.tickHz, q: C.tickQ, dur: C.tickDur, gain: C.tickGain });
  tone({ type: 'sine', hz: C.hz, dur: C.dur, gain: C.gain });
}

function sDeny() {
  const C = SFX.deny;
  if (!gate('deny', C.cooldown)) return;
  if (!budget(PRI_HIGH, C.dur * 2 + C.gap, 2)) return;
  if (recipe('deny')) return;
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz });
  tone({ type: 'square', hz: C.hz, dur: C.dur, gain: C.gain, filter: 'lowpass', fhz: C.lowpassHz, delay: C.gap });
}

function sCraft() {
  const C = SFX.craft;
  if (!budget(PRI_HIGH, C.steamDur, 3)) return;
  if (recipe('craft')) return;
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
  recipe('coins');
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
  if (recipe('view')) return;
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
    muteBtn.title = S.muted ? 'Sound off. Press N to turn it on.' : 'Sound on. Press N to turn it off.';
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
    stopBeam();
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
 * crossed speaker means on its own. Reachable by tab, and by the N key.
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
    // game by mashing N on the title screen has to be able to spot the reason.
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
 * @param {{airspeed?: () => number, beam?: () => Object}} [opts]
 *   `airspeed` reports how fast she is actually going, as a fraction of full
 *   ahead. The engine pitches and loads off it. Passed in rather than
 *   imported so that the dependency runs one way only: audio listens to the
 *   game, the game never has to know audio is there. Leave it out and the
 *   engine falls back to being either on or off, which is what it did before
 *   she had a throttle.
 *
 *   `beam` returns the simulation's live description of the mining beam,
 *   `{ on, hit, full, progress }`, the same object every time. The beam's
 *   hum is steered by it. Leave it out and the hum still starts and stops
 *   with `beam:start` and `beam:stop`, but holds one note throughout.
 */
export function initAudio(opts) {
  if (booted) return;
  booted = true;

  if (opts && typeof opts.airspeed === 'function') airspeedSource = opts.airspeed;
  if (opts && typeof opts.beam === 'function') beamSource = opts.beam;
  if (opts && typeof opts.leg === 'function') legSource = opts.leg;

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
    // N for no noise. M is the chart. Modified presses belong to the browser, not to us.
    if (k === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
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
 * today, but a future one must not eat the N key.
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
    stopBeam();
    sLegStart();
  });

  on('leg:end', p => {
    stopLatch();
    // A leg can end with the beam still held, and then nothing ever steps
    // the beam again to say it went off.
    stopBeam();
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
  on('dock:bump', p => sDockBump(p));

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

  /* The air she is in. The beds under these follow the leg, in the ticker. */
  on('wind:in', () => sGust(SFX.windIn, 'windin'));
  on('wind:out', () => sGust(SFX.windOut, 'windout'));
  on('country:in', () => sCountryIn());
  // The first groan is the warning, so it does not wait its turn.
  on('deep:in', () => { creakIn = 0; });
  on('chart:toggle', p => { chartUp = !!(p && p.open); });

  /* Player */
  on('gun:fire', p => sGun(p && p.level));
  on('ship:damage', p => sDamage(p));
  on('ship:heal', () => sHeal());
  on('ship:patch', () => sPatch());
  on('ship:system', p => sSystem(p));
  on('ship:abort', () => sAbort());

  /* Ore */
  on('rock:mine', p => sMine(p && p.ore, p && p.pos));
  // The mining beam. On and off come down the bus; what it is doing in
  // between is read by the ticker (see driveBeam).
  on('beam:start', () => startBeam());
  on('beam:stop', () => stopBeam());
  // The gun breaking ore. Stone cracking and nothing else: no pip, because
  // nothing came aboard.
  on('rock:chip', p => sShatter(p && p.ore, SFX.ore.gunChipScale, p && p.pos, false));
  on('rock:shatter', p => sShatter(p && p.ore, SFX.ore.gunShatterScale, p && p.pos, false));
  on('rock:crash', p => sRockCrash(p && p.ore, p && p.pos, p ? p.damaged : undefined));
  on('rock:near', () => sRockNear());
  on('hold:full', p => sHoldFull(p && p.ore, p && p.pos));

  /* Hostiles */
  on('foe:spawn', p => sFoeSpawn(p && p.kind));
  on('foe:aim', p => sFoeAim(p));
  on('foe:hit', p => sFoeHit(p));
  on('foe:die', p => sFoeDie(p && p.kind, p && p.pos));
  on('foe:escape', p => sFoeEscape(p && p.kind));
  // An engine shot out of a barge goes up like a drifter does. The barge's
  // own long groan is kept for when the last of them goes.
  on('barge:pod', p => sFoeDie('stinger', p && p.pos));

  // Things met on the way, all in voices the game already has.
  on('sight:take', p => { if (p && p.ore) sMine(p.ore, p.pos); else sCraft(); });
  on('sight:done', p => { if (p && p.pay) sDeliver(); });
  on('sight:hail', () => sTutorialStep());
  on('bolt:fire', p => sBolt(p && p.kind, p && p.pos));

  on('grabber:latch', p => sLatch(p && p.pos, p && p.seconds));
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
