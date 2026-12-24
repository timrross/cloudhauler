// Record what the game itself plays. SCENE=sheet|beds|play. Writes <out>/<scene>.wav and <scene>.json (what happened when).
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const SCENE = process.env.SCENE || 'sheet', OUT = process.argv[3];
const hook = () => {
  const conn = AudioNode.prototype.connect;
  const rec = window.__rec = { chunks: [], rate: 0, on: false, ready: false, marks: [], t0: 0 };
  const code = `class Tap extends AudioWorkletProcessor { process(i) { const a = i[0]; if (a && a[0]) this.port.postMessage([a[0].slice(0), (a[1] || a[0]).slice(0)]); return true; } } registerProcessor('tap', Tap);`;
  AudioNode.prototype.connect = function (dest, ...a) {
    const out = conn.call(this, dest, ...a);
    try {
      if (dest instanceof AudioDestinationNode && !rec.ctx) {
        const ctx = rec.ctx = this.context, src = this; rec.rate = ctx.sampleRate;
        ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))).then(() => {
          const n = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
          n.port.onmessage = e => { if (rec.on) rec.chunks.push(e.data); };
          conn.call(src, n); rec.ready = true;
        });
      }
    } catch (e) { console.error('tap', e); }
    return out;
  };
  window.__mark = name => rec.marks.push([+(rec.ctx.currentTime - rec.t0).toFixed(3), name]);
  window.__start = () => { rec.chunks = []; rec.marks = []; rec.t0 = rec.ctx.currentTime; rec.on = true; };
  window.__take = () => {
    rec.on = false; let n = 0; for (const c of rec.chunks) n += c[0].length;
    const pcm = new Int16Array(n * 2); let o = 0;
    for (const c of rec.chunks) for (let i = 0; i < c[0].length; i++) { pcm[o++] = Math.max(-1, Math.min(1, c[0][i])) * 32767; pcm[o++] = Math.max(-1, Math.min(1, c[1][i])) * 32767; }
    const b = new Uint8Array(pcm.buffer); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return JSON.stringify({ rate: rec.rate, marks: rec.marks, pcm: btoa(s) });
  };
};
const wav = (pcm, rate) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]); };

export default async ({ ev, nap, tap, hold, click, send }) => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${hook})()` });
  await send('Page.reload'); await nap(1200);
  for (let i = 0; i < 100 && !(await ev('!!window.CH')); i++) await nap(100);
  await nap(600);
  // A real press, which is what lets a browser make a sound at all.
  const at = JSON.parse(await ev(`(()=>{const r=document.getElementById('t_start').getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`));
  await click(at[0], at[1]); await nap(700);
  await ev(`document.getElementById('tut_skip')?.click();CH.S.tutorialDone=true;CH.S.muted=false`);
  for (let i = 0; i < 50 && !(await ev('__rec.ready')); i++) await nap(100);
  console.log('audio', await ev(`__rec.ctx ? __rec.ctx.state + ' at ' + __rec.rate : 'none'`));
  const save = async name => { const r = JSON.parse(await ev('__take()')); await writeFile(join(OUT, name + '.wav'), wav(Buffer.from(r.pcm, 'base64'), r.rate)); await writeFile(join(OUT, name + '.json'), JSON.stringify(r.marks)); console.log(name, r.marks.length, 'marks'); };
  const E = (name, js) => ev(`(()=>{const P=()=>CH.pose.shipPos.clone().add({x:0,y:0,z:-20});__mark(${JSON.stringify(name)});${js}})()`);
  const emit = (label, event, payload) => E(label, `CH.bus.emit('${event}',${payload || '{}'})`);

  if (SCENE === 'deck') {
    await nap(800); await ev('__start()');
    for (const [l, e] of [['click', 'ui:click'], ['deny', 'ui:deny'], ['craft', 'ui:craft'], ['job', 'ui:job'], ['buy', 'ui:buy'], ['sell', 'ui:sell'], ['view', 'view:toggle'], ['deliver', 'deliver'], ['lesson', 'tutorial:step'], ['reward', 'tutorial:reward'], ['school done', 'tutorial:done'], ['heal', 'ship:heal'], ['patch', 'ship:patch']]) { await emit(l, e); await nap(1500); }
    await save('deck'); return;
  }
  await ev(`CH.setCourse('Vaneport');document.getElementById('d_castoff').click()`); await nap(3500);
  if (SCENE === 'sheet') {
    await ev('__start()'); await E('idle bed', ''); await nap(2500);
    const list = [
      ['gun 1', 'gun:fire', '{level:1}'], ['gun 2', 'gun:fire', '{level:2}'], ['gun 3', 'gun:fire', '{level:3}'], ['gun burst', '', ''], ['weak point', 'foe:hit', `{kind:'barge',pos:P(),hp:5,blocked:false}`],
      ['chip', 'rock:chip', `{ore:'ferrite',pos:P()}`], ['shatter', 'rock:shatter', `{ore:'cobalt',pos:P()}`],
      ['mine ferrite', 'rock:mine', `{ore:'ferrite',pos:P()}`], ['mine cobalt', 'rock:mine', `{ore:'cobalt',pos:P()}`], ['mine aetherite', 'rock:mine', `{ore:'aetherite',pos:P()}`],
      ['rock crash', 'rock:crash', `{ore:'ferrite',pos:P(),damaged:true}`], ['rock graze', 'rock:crash', `{ore:'cobalt',pos:P(),damaged:false}`], ['rock near', 'rock:near', '{}'], ['hold full', 'hold:full', `{ore:'ferrite',pos:P()}`],
      ['hit light', 'ship:damage', `{amount:1,hull:25,hullMax:30,frac:0.83,source:'rock',severity:'light'}`], ['hit heavy', 'ship:damage', `{amount:3,hull:12,hullMax:30,frac:0.4,source:'bolt',severity:'heavy'}`],
      ['system down', 'ship:system', `{system:'engine',down:true,seconds:6}`], ['system back', 'ship:system', `{system:'engine',down:false,seconds:0}`],
      ['dock bump', 'dock:bump', `{pos:P(),hard:0.9}`], ['dock nudge', 'dock:bump', `{pos:P(),hard:0.25}`],
      ['klaxon', 'wave:warn', '{wave:1}'], ['wave start', 'wave:start', '{wave:1,total:2}'], ['wave clear', 'wave:clear', '{wave:1,last:true}'],
      ['stinger spawn', 'foe:spawn', `{kind:'stinger'}`], ['grabber spawn', 'foe:spawn', `{kind:'grabber'}`], ['barge spawn', 'foe:spawn', `{kind:'barge'}`],
      ['foe aim', 'foe:aim', `{kind:'stinger',pos:P(),seconds:0.8}`], ['bolt', 'bolt:fire', `{kind:'stinger',pos:P()}`],
      ['foe hit', 'foe:hit', `{kind:'stinger',pos:P(),hp:1,blocked:false}`], ['foe clang', 'foe:hit', `{kind:'barge',pos:P(),hp:9,blocked:true}`],
      ['stinger die', 'foe:die', `{kind:'stinger',pos:P()}`], ['far die', 'foe:die', `{kind:'stinger',pos:CH.pose.shipPos.clone().add({x:90,y:0,z:-130})}`], ['barge die', 'foe:die', `{kind:'barge',pos:P()}`], ['foe escape', 'foe:escape', `{kind:'stinger'}`], ['barge escape', 'foe:escape', `{kind:'barge'}`],
      ['latch', 'grabber:latch', `{pos:P(),seconds:2}`], ['shake off', 'grabber:shakeoff', `{pos:P()}`],
      ['wind in', 'wind:in', `{name:'The Long Wind'}`], ['wind out', 'wind:out', `{name:'The Long Wind'}`], ['country in', 'country:in', `{name:'The Teeth'}`],
      ['steal', 'grabber:steal', `{kind:'ore',ore:'cobalt',amount:2,pos:P()}`], ['pressure', 'ship:damage', `{amount:1,hull:20,hullMax:30,frac:0.66,source:'pressure',severity:'light'}`], ['ram', 'ship:damage', `{amount:2,hull:18,hullMax:30,frac:0.6,source:'ram',severity:'light'}`], ['hull low', 'ship:damage', `{amount:2,hull:5,hullMax:30,frac:0.17,source:'bolt',severity:'light'}`], ['shell', 'bolt:fire', `{kind:'barge',pos:P()}`], ['abort', 'ship:abort', '{}'], ['dock approach', 'dock:approach', '{}'], ['dock bell', 'dock:moor', '{}'], ['deliver', 'deliver', '{}']
    ];
    for (const [l, e, p] of list) {
      // A run of shots at the gap she really fires at: one shot alone says nothing about how a burst sounds.
      if (l === 'gun burst') { await E(l, ''); for (let i = 0; i < 16; i++) { await ev(`CH.bus.emit('gun:fire',{level:1})`); await nap(150); } await nap(900); continue; } await emit(l, e, p); await nap(/abort|barge die|barge spawn|hull low|dock approach|system down/.test(l) ? 4600 : /klaxon|die|bell|approach|deliver|latch|barge spawn|country|crash|graze|bump|nudge|heavy|pressure|ram|hull low|abort|barge escape/.test(l) ? 2600 : 1500); }
    await save('sheet'); return;
  }
  if (SCENE === 'beds') {
    await ev('__start()'); await E('at rest', ''); await nap(5000);
    await E('full ahead', ''); await hold('ArrowUp', true, 'ArrowUp', 38); await nap(11000);
    await E('hard turn', ''); await hold('a', true, 'KeyA', 65); await nap(3000); await hold('a', false, 'KeyA', 65);
    await E('beam on', ''); await hold('f', true, 'KeyF', 70); await nap(4000); await hold('f', false, 'KeyF', 70);
    await E('in a wind', `const r=CH.places.rivers[0].points,a=r[60],b=r[61];CH.pose.shipPos.copy(a).sub(CH.places.origin);CH.pose.faceShip(Math.atan2(b.x-a.x,-(b.z-a.z)))`); await nap(8000);
    await E('the deep', `CH.pose.shipPos.set(900,-600,-900).sub(CH.places.origin)`); await nap(8000);
    await E('drifter country', `CH.pose.shipPos.set(-800,0,-2800).sub(CH.places.origin)`); await nap(8000);
    await E('engines off', ''); await hold('ArrowUp', false, 'ArrowUp', 38); await nap(6000);
    await save('beds'); return;
  }
};
