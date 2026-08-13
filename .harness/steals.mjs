import { flyLeg, M, reset } from './sim.bundle.mjs';
const p = k => M[k] || 0;
const N = 120;

// A pilot who works the bench: no raw ore aboard, crates instead.
for (const [name, opt] of [
  ['bench drains hold, spare crates', { ore: 0, drain: 1, goods: { valve: 2, coil: 1 } }],
  ['bench drains hold, ONLY contract crate', { ore: 0, drain: 1, goods: { coil: 1 } }],
  ['bench drains hold, nothing aboard at all', { ore: 0, drain: 1, goods: {} }],
  ['no ore, spare crates',   { ore: 0,  goods: { valve: 2, coil: 1 } }],
  ['no ore, ONLY the contract crate', { ore: 0, goods: { coil: 1 } }]
]) {
  reset();
  let missionLost = 0;
  for (let i = 0; i < N; i++) {
    const r = flyLeg({
      seed: 31000 + i, dtMode: ['fuzz','slow','fast'][i%3], runs: 3,
      hullMax: 130, hold: 24, gunLevel: 2, ore: opt.ore, drainOre: opt.drain, skill: 0.45,
      goods: opt.goods, mission: { good: 'coil', qty: 1, station: 'Vaneport', pay: 82 }
    });
    if (r.missionShort) missionLost++;
  }
  console.log(`${name}`);
  console.log(`  latched ${p('ev:grabber:latch')}  steals -> ore ${p('steal:ore')}  good ${p('steal:good')}  nothing ${p('steal:nothing')}`);
  console.log(`  legs that lost the contract crate to a grabber: ${missionLost}`);
}

// Can a stinger ever actually ram, or is ramDamage dead code.
reset();
for (let i = 0; i < 60; i++) flyLeg({ seed: 77000 + i, dtMode: 'fuzz', runs: 1, fire: false });
console.log(`\nno-fire legs: rams ${p('dmg:ram') ? 'yes' : 'NO'}  ram damage ${p('dmg:ram')}  bolt ${p('dmg:bolt')}  escapes ${p('escape:stinger')}`);
