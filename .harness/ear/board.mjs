// board.mjs <outdir> <label=dir>...  Build sound-test/index.html: every recorded sound, one button per soundscape.
// e.g. node .harness/ear/board.mjs sound-test original=/tmp/ear/old synth=/tmp/ear/synth recorded=/tmp/ear/samp
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [out, ...pairs] = process.argv.slice(2);
const cols = pairs.map(p => p.split('='));
const SCENES = [['sheet', 'In flight', 'Each sound set off once, over the engine at rest.'], ['beds', 'Engine and air', 'Long stretches: at rest, full ahead, a hard turn, the beam, a wind, the deep, drifter country, engines off.'], ['deck', 'On the deck', 'Buttons, trades and lessons.']];
const sets = [];
for (const [key, title, note] of SCENES) {
  const marks = {}, names = [];
  for (const [label, dir] of cols) {
    if (!existsSync(join(dir, key + '.wav'))) continue;
    copyFileSync(join(dir, key + '.wav'), join(out, `${key}-${label}.wav`));
    const m = JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8'));
    marks[label] = {};
    m.forEach((x, i) => { marks[label][x[1]] = [x[0], i + 1 < m.length ? m[i + 1][0] : x[0] + 6]; if (!names.includes(x[1])) names.push(x[1]); });
  }
  sets.push({ key, title, note, rows: names.map(name => ({ name, at: Object.fromEntries(cols.map(([l]) => [l, marks[l] && marks[l][name] || null])) })) });
}
const cand = existsSync(join(out, 'candidates')) ? readdirSync(join(out, 'candidates')).filter(f => f.endsWith('.wav')).sort() : [];
writeFileSync(join(out, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Cloud Hauler sound test</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #14181c; color: #e6dcc6; font: 15px/1.45 ui-monospace, Menlo, Consolas, monospace; }
  main { max-width: 900px; margin: 0 auto; padding: 28px 18px 80px; }
  h1 { font-size: 22px; letter-spacing: .08em; color: #f0c05a; margin: 0 0 6px; }
  h2 { font-size: 15px; letter-spacing: .12em; text-transform: uppercase; color: #f0c05a; margin: 34px 0 4px; }
  p { margin: 4px 0 12px; color: #a99f8b; max-width: 72ch; } b { color: #e6dcc6; }
  table { border-collapse: collapse; width: 100%; }
  td { padding: 5px 8px 5px 0; border-top: 1px solid #262c33; vertical-align: middle; } td.n { width: 30%; }
  button { font: inherit; cursor: pointer; border: 1px solid #4a4334; background: #20262c; color: #e6dcc6; padding: 5px 12px; border-radius: 3px; min-width: 104px; }
  button:hover { border-color: #f0c05a; } button.on { background: #f0c05a; color: #14181c; border-color: #f0c05a; }
  button.last { border-color: #6a8f6a; } button:disabled { opacity: .25; cursor: default; }
  .whole { display: grid; grid-template-columns: 90px 1fr; gap: 6px 10px; align-items: center; margin: 8px 0 14px; color: #a99f8b; }
  audio { width: 100%; height: 32px; } kbd { border: 1px solid #4a4334; border-radius: 3px; padding: 0 5px; }
  .cand button { margin: 0 8px 8px 0; min-width: 0; }
</style></head><body><main>
<h1>CLOUD HAULER SOUND TEST</h1>
<p>Recordings of what the game itself plays, one button per soundscape: ${cols.map(c => '<b>' + c[0] + '</b>').join(', ')}. Play it at the volume you would play the game at, and try both speakers and headphones.</p>
<p>Keys: ${cols.map((c, i) => `<kbd>${i + 1}</kbd>`).join(' ')} replay the last row in each soundscape, <kbd>&darr;</kbd> and <kbd>&uarr;</kbd> move a row and play it the same way, <kbd>Space</kbd> stops.</p>
${cand.length ? `<h2>Raw recordings to choose from</h2><p>As they came, before any mixing. Tell me a name and it goes in.</p><div class="cand">${cand.map(f => `<button data-c="candidates/${f}">${f.replace('.wav', '')}</button>`).join('')}</div>` : ''}
<div id="sets"></div>
<script>
const COLS = ${JSON.stringify(cols.map(c => c[0]))}, SETS = ${JSON.stringify(sets)};
const root = document.getElementById('sets'); let timer = 0, playing = null, lit = null, last = null; const rows = [];
function stop() { clearTimeout(timer); if (playing) playing.pause(); if (lit) lit.classList.remove('on'); playing = lit = null; }
function play(row, which) {
  const seg = row.data.at[which]; if (!seg) return; stop();
  const a = row.set.audio[which], from = Math.max(0, seg[0] - 0.05);
  a.currentTime = from; a.play(); playing = a; lit = row.btn[which]; lit.classList.add('on'); last = { row, which };
  timer = setTimeout(stop, (seg[1] - from - 0.03) * 1000);
}
const one = new Audio();
for (const b of document.querySelectorAll('[data-c]')) b.onclick = () => { stop(); one.src = b.dataset.c; one.play(); playing = one; lit = b; b.classList.add('on'); one.onended = stop; };
for (const set of SETS) {
  const h = document.createElement('h2'); h.textContent = set.title; root.append(h);
  const p = document.createElement('p'); p.textContent = set.note; root.append(p);
  set.audio = {}; const whole = document.createElement('div'); whole.className = 'whole';
  for (const which of COLS) { if (!set.rows.some(r => r.at[which])) continue; const a = new Audio(set.key + '-' + which + '.wav'); a.preload = 'auto'; a.controls = true; set.audio[which] = a; const l = document.createElement('span'); l.textContent = which; whole.append(l, a); }
  root.append(whole);
  const t = document.createElement('table');
  for (const data of set.rows) {
    const tr = document.createElement('tr'), row = { data, set, btn: {} };
    const n = document.createElement('td'); n.className = 'n'; n.textContent = data.name; tr.append(n);
    COLS.forEach((which, i) => { const td = document.createElement('td'), b = document.createElement('button'); b.textContent = which; if (i === COLS.length - 1) b.className = 'last'; b.disabled = !data.at[which]; b.onclick = () => play(row, which); row.btn[which] = b; td.append(b); tr.append(td); });
    t.append(tr); rows.push(row);
  }
  root.append(t);
}
addEventListener('keydown', e => {
  if (e.key === ' ') { e.preventDefault(); stop(); return; }
  if (!last) return; const i = rows.indexOf(last.row), n = +e.key;
  if (n >= 1 && n <= COLS.length) play(last.row, COLS[n - 1]);
  else if (e.key === 'ArrowDown' && rows[i + 1]) { e.preventDefault(); play(rows[i + 1], last.which); rows[i + 1].btn[last.which].scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'ArrowUp' && rows[i - 1]) { e.preventDefault(); play(rows[i - 1], last.which); rows[i - 1].btn[last.which].scrollIntoView({ block: 'nearest' }); }
});
</script></main></body></html>
`);
console.log(sets.map(s => s.key + ' ' + s.rows.length).join(', '), '| candidates', cand.length);
