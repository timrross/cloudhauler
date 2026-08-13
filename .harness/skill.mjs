import { flyLeg, M, reset } from './sim.bundle.mjs';
const N = Number(process.argv[2] || 100);
for (const skill of [1.0, 0.6, 0.3]) {
  reset();
  let crashes = 0, kids = 0;
  const wins = [];
  for (let i = 0; i < N; i++) {
    const r = flyLeg({
      seed: 5000 + i, dtMode: ['fuzz','slow','fast'][i%3], runs: 3,
      hullMax: 100 + (i%4)*25, hold: 24, gunLevel: 1 + (i%3), ore: (i%3)*6,
      view: i%2 ? 'cockpit':'chase', skill
    });
    if (r.crashed) crashes++;
    if (r.kids !== 0) kids++;
    if (r.trace.bossOn >= 0) wins.push((r.trace.bossGone < 0 ? r.secs : r.trace.bossGone) - r.trace.bossOn);
  }
  const p = k => M[k] || 0;
  const g = p('spawn:grabber');
  const h = p('spawn:hauler');
  console.log(`--- skill ${skill}  legs ${N} ---`);
  console.log(` aborts ${crashes}  leaked ${kids}  damage/leg ${((p('dmg:rock')+p('dmg:bolt')+p('dmg:ram')+p('dmg:grab'))/N).toFixed(1)}`);
  console.log(` grabbers ${g}  latched ${p('ev:grabber:latch')} (${g?(100*p('ev:grabber:latch')/g).toFixed(0):0}%, ${(p('ev:grabber:latch')/N).toFixed(2)}/leg)  shookOff ${p('ev:grabber:shakeoff')}`);
  console.log(` steals: ore ${p('steal:ore')}  good ${p('steal:good')}  nothing ${p('steal:nothing')}  (${(p('ev:grabber:steal')/N).toFixed(2)}/leg)`);
  console.log(` hauler spawned ${h} killed ${p('die:hauler')} fled ${p('escape:hauler')}  kill rate ${h?(100*p('die:hauler')/h).toFixed(0):0}%  mean window ${wins.length?(wins.reduce((a,b)=>a+b,0)/wins.length).toFixed(1):'n/a'}s`);
  console.log(` rock bites ${(p('rock:bite')/N).toFixed(2)}/leg  holdfull ${(p('ev:hold:full')/N).toFixed(1)}/leg`);
}
