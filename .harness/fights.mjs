/*
 * fights.mjs [fights a row] [--only stinger|grabber|3] [--trace file.json]
 *
 * HOW THE DRIFTERS FLY, in numbers. Puts one or more of them in with a pilot
 * who does one simple thing, over and over with the same dice, and says how
 * long it lasted, how many passes were made, what was fired, what landed, and
 * how the speed and the heading of each changed. `skill` is how bad the
 * country is, 0 open sky to 1 the worst of it.
 */
import { writeFileSync } from 'node:fs';
import { D, E, L, U, S, POSE, KEYS, BUS, setEnd } from './sim.bundle.mjs';

const args = process.argv.slice(2), ti = args.indexOf('--trace'), traceTo = ti >= 0 ? args.splice(ti, 2)[1] : null;
const oi = args.indexOf('--only'), only = oi >= 0 ? args.splice(oi, 2)[1] : '';
const N = Number(args[0] || 40), DT = 1 / 60, CAP = 90;
let a = 0;
const dice = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
const real = Math.random;
const seen = {};
const count = k => { seen[k] = (seen[k] || 0) + 1; };
BUS.on('bolt:fire', () => count('shots')); BUS.on('grabber:latch', () => count('latch')); BUS.on('foe:die', p => count('die'));
BUS.on('ship:damage', p => { count(p.source); seen.plates = (seen.plates || 0) + p.amount; });
setEnd(() => {});

/** What the pilot does. */
const PILOTS = {
  stopped: () => {},
  ahead: () => { KEYS.arrowup = true; },
  weaving: t => { KEYS.arrowup = true; KEYS.a = t % 6 < 3; KEYS.d = !KEYS.a; },
  /* Turns to face the nearest and shoots when it is about in front, no better than a child would. */
  fights: () => {
    KEYS.arrowup = true;
    let f = null, near = 1e9;
    for (const o of E.foes) { const d = o.position.distanceTo(POSE.shipPos); if (!o.userData.fleeing && d < near) { near = d; f = o; } }
    KEYS.a = KEYS.d = KEYS.w = KEYS.s = KEYS[' '] = false;
    if (!f) return;
    const to = f.position.clone().sub(POSE.shipPos).normalize(), r = to.dot(POSE.shipRight), u = to.dot(POSE.shipUp), z = to.dot(POSE.shipFwd);
    if (r > 0.06 || (z < 0 && r >= 0)) KEYS.d = true; else if (r < -0.06 || z < 0) KEYS.a = true;
    if (u > 0.06) KEYS.w = true; else if (u < -0.06) KEYS.s = true;
    KEYS[' '] = z > 0.985 && near < 200;
  }
};

const traces = [];
export function bout(kinds, pilot, skill, seed, watch) {
  a = seed; Math.random = dice;
  for (const k in KEYS) KEYS[k] = false;
  S.mode = 'flight'; S.hull = S.hullMax = 9999; S.at = 'Cinder Dock'; S.course = null; S.gunLevel = 1;
  U.resetFlight(); POSE.resetPose(); L.startLeg();
  L.leg.dest = null; L.leg.active = true; L.leg.alive = L.leg.total = kinds.length;
  let t = 0;
  // Well clear of the dock she left, and up to speed.
  POSE.shipPos.set(0, 900, 0);
  if (pilot !== 'stopped') KEYS.arrowup = true;
  for (let i = 0; i < 300; i++) { L.leg.rockTimer = 1e9; U.stepFlight(DT, t); t += DT; }
  for (const k in seen) delete seen[k];
  const fs = kinds.map(k => { const f = E.spawnFoe(k); f.userData.skill = skill; return f; });
  const st = fs.map(f => ({ was: f.position.clone(), v: null, lo: 1e9, hi: 0, turn: 0, n: 0, near: 1e9, close: 0, path: [], passes: 0 })), ship = [];
  let i = 0;
  for (; i < CAP / DT; i++) {
    PILOTS[pilot](t);
    L.leg.rockTimer = 1e9; L.leg.active = true;
    U.stepFlight(DT, t); t += DT;
    if (i % 6 === 0) ship.push([POSE.shipPos.x, POSE.shipPos.y, POSE.shipPos.z].map(v => +v.toFixed(1)));
    let left = 0;
    fs.forEach((f, k) => {
      const u = f.userData, s = st[k];
      if (!f.parent || u.fleeing || E.foes.indexOf(f) < 0) return;
      if (watch) watch(f, i);
      left++; s.passes = u.passes;
      if (u.latched > 0) { s.v = null; s.was.copy(f.position); return; }
      const v = f.position.clone().sub(s.was).divideScalar(DT), sp = v.length(); s.was.copy(f.position);
      const d = f.position.distanceTo(POSE.shipPos);
      s.near = Math.min(s.near, d); if (d < 120) s.close += DT;
      if (i > 90) { s.lo = Math.min(s.lo, sp); s.hi = Math.max(s.hi, sp); }
      if (s.v && sp > 1) { s.turn += s.v.angleTo(v) * 57.3; s.n++; }
      s.v = v;
      if (i % 6 === 0) s.path.push([...f.position.toArray().map(q => +q.toFixed(1)), u.aiming > 0 ? 1 : 0]);
    });
    if (!left) break;
  }
  L.endLeg(false); Math.random = real;
  for (const k in KEYS) KEYS[k] = false;
  return { secs: i * DT, st, ship, ...seen };
}

if (process.argv[1].endsWith('fights.mjs')) {
  const rows = [];
  for (const [label, kinds] of [['stinger', ['stinger']], ['grabber', ['grabber']], ['3 mixed', ['stinger', 'stinger', 'grabber']]].filter(k => k[0].startsWith(only)))
    for (const skill of [0, 1]) for (const pilot of Object.keys(PILOTS)) {
      const r = Array.from({ length: N }, (_, i) => bout(kinds, pilot, skill, 4000 + i * 17)), sum = f => r.reduce((n, x) => n + (f(x) || 0), 0);
      const all = r.flatMap(x => x.st), mean = f => all.reduce((n, x) => n + f(x), 0) / all.length;
      const spread = all.filter(s => s.hi > 0);
      rows.push({ foe: label, skill, pilot, secs: +(sum(x => x.secs) / N).toFixed(1), open: r.filter(x => x.secs >= CAP - 0.1).length,
        passes: +mean(s => s.passes).toFixed(2), shots: +(sum(x => x.shots) / N).toFixed(2), bolts: +(sum(x => x.bolt) / N).toFixed(2), rams: sum(x => x.ram),
        latch: +(sum(x => x.latch) / N).toFixed(2), plates: +(sum(x => x.plates) / N).toFixed(2), killed: +(sum(x => x.die) / N).toFixed(2),
        speed: spread.length ? `${Math.round(spread.reduce((n, s) => n + s.lo, 0) / spread.length)} to ${Math.round(spread.reduce((n, s) => n + s.hi, 0) / spread.length)}` : '',
        turn: +mean(s => s.n ? s.turn / s.n * 60 : 0).toFixed(0), in120: +mean(s => s.close).toFixed(1), nearest: +mean(s => s.near).toFixed(0) });
    }
  for (const r of rows) console.log(Object.entries(r).map(([k, v]) => k === 'foe' || k === 'pilot' ? String(v).padEnd(8) : `${k} ${String(v).padStart(k === 'speed' ? 8 : 4)}`).join('  '));
  if (traceTo) {
    for (const [name, kinds, pilot, skill] of [['One stinger, she holds her course', ['stinger'], 'ahead', 0], ['One stinger, she weaves', ['stinger'], 'weaving', 1], ['One stinger, she is stopped', ['stinger'], 'stopped', 0], ['One grabber, she weaves', ['grabber'], 'weaving', 0], ['Three in bad country, she fights', ['stinger', 'stinger', 'grabber'], 'fights', 1]]) {
      const b = bout(kinds, pilot, skill, 4000 + 3 * 17); traces.push({ name, kinds, secs: b.secs, ship: b.ship, foes: b.st.map(s => s.path) });
    }
    writeFileSync(traceTo, JSON.stringify(traces));
  }
  process.exit(0);
}
