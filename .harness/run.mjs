import { flyLeg, M, reset, world } from './sim.bundle.mjs';

const N = Number(process.argv[2] || 300);
const dtModes = ['fuzz', 'slow', 'fast'];
let towed = 0, crashes = 0, kidsBad = 0, totSecs = 0;
const bossWindows = [];
let legsWithBoss = 0;

reset();
for (let i = 0; i < N; i++) {
  const r = flyLeg({
    seed: 1000 + i,
    dtMode: dtModes[i % 3],
    runs: i % 4 === 0 ? 0 : 3,
    hullMax: 30 + (i % 3) * 10,
    hold: 24 + (i % 3) * 12,
    gunLevel: 1 + (i % 3),
    ore: (i % 3) * 8,
    view: i % 2 ? 'cockpit' : 'chase'
  });
  if (r.capped) towed++;
  else if (r.crashed) crashes++;
  if (r.kids !== 0) kidsBad++;
  totSecs += r.secs;
  if (r.trace.bossOn >= 0) {
    legsWithBoss++;
    bossWindows.push((r.trace.bossGone < 0 ? r.secs : r.trace.bossGone) - r.trace.bossOn);
  }
}

const g = M['spawn:grabber'] || 0;
const p = (k) => (M[k] || 0);
const per = (k) => (p(k) / N).toFixed(2);

console.log(`legs ${N}  towed ${towed}  aborts ${crashes}  leaked-children-legs ${kidsBad}  mean leg ${(totSecs / N).toFixed(1)}s`);
console.log(`GRABBER  spawned ${g} (${(g / N).toFixed(2)}/leg)  latched ${p('ev:grabber:latch')} (${per('ev:grabber:latch')}/leg)  latch rate ${g ? (100 * p('ev:grabber:latch') / g).toFixed(1) : 0}%`);
console.log(`         stole ${p('ev:grabber:steal')}  shookOff ${p('ev:grabber:shakeoff')}`);
console.log(`BARGE   spawned ${p('spawn:barge')}  killed ${p('die:barge')}  fled ${p('escape:barge')}  legsWithBoss ${legsWithBoss}  mean window ${bossWindows.length ? (bossWindows.reduce((a, b) => a + b, 0) / bossWindows.length).toFixed(1) : 'n/a'}s`);
console.log(`ROCKS    bites ${p('rock:bite')} (${per('rock:bite')}/leg)  clangs ${p('rock:clang')}  rock:near ${p('ev:rock:near')}`);
console.log(`DAMAGE   rock ${p('dmg:rock')}  bolt ${p('dmg:bolt')}  ram ${p('dmg:ram')}  grab ${p('dmg:grab')}  total/leg ${((p('dmg:rock') + p('dmg:bolt') + p('dmg:ram') + p('dmg:grab')) / N).toFixed(1)}`);
console.log(`SYSTEMS  ${p('ev:ship:system')} transitions  holdfull ${p('ev:hold:full')}`);
