/**
 * Pack the recorded sounds into the game.
 *
 *   node tools/pack-sounds.mjs
 *
 * The game is one file with no assets beside it, so its recordings ride inside
 * it: each is cut to where it starts, brought to the same peak, made mono and
 * small (MP3, which every browser can decode), and written to
 * src/sound/samples.js as base64. Needs ffmpeg.
 *
 * The recordings are in assets/sounds, as they were downloaded. All of them
 * are CC0 (public domain): see assets/sounds/LICENSE.md for where each is from.
 *
 * Each line below is: the name the game knows it by, the file, and optionally
 * { from, dur } seconds to keep, { fade } seconds of fade out, { squash } and { kbps }.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(root, 'assets/sounds');
const RATE = 44100, PEAK = 0.9;

const MANIFEST = [
  // she hits something: struck metal, and what gives way
  ['clangA', 'gong_01.ogg'], ['clangD', 'sfx100v2_metal_hit_01.ogg'],
  ['sheet', 'metal_sheet_04.ogg'], ['slam', 'slam_07.ogg'], ['slamB', 'slam_01.ogg'], ['slamLow', 'metal_slam_01.ogg'],
  ['crackA', 'wood_breaking_01.ogg'], ['crackB', 'wood_cracking_02.ogg'],
  // shots, and what they do
  ['thump', 'sfx100v2_hit_02.ogg'],
  ['tickA', 'metal_hit_01.ogg'], ['tickB', 'metal_hit_05.ogg'], ['tickC', 'hammer_04.ogg'],
  ['boomSub', 'lowFrequency_explosion_001.ogg'], ['debris', 'metal_falling_02.ogg'],
  // rock
  ['stoneA', 'sfx100v2_stones_01.ogg'], ['stoneB', 'sfx100v2_stones_02.ogg'], ['stoneC', 'sfx100v2_stones_03.ogg'],
  ['glassA', 'glass_02.ogg'], ['glassB', 'sfx100v2_glass_01.ogg'],
  // the ship and the docks
  ['bell', 'bell_01.ogg'], ['bellLow', 'gong_02.ogg'], ['latch', 'metal_close_01.ogg'], ['spring', 'spring_04.ogg'],
  ['creakA', 'wood_squeak_01.ogg'], ['creakB', 'wood_squeak_02.ogg'],
  ['airB', 'sfx100v2_air_02.ogg'],
  ['thunder', 'sfx100v2_thunder_01.ogg', { from: 0.6, kbps: 48 }],
  // vintage: cut from 1930s and 40s film sound effects and old navy recordings (assets/sounds/vintage)
  ['ahooga', 'vintage/ahooga.flac'], ['fogHorn', 'vintage/fog_horn.flac'], ['whistle', 'vintage/steam_whistle.flac', { fade: 0.15 }],
  ['hiss', 'vintage/steam_hiss.flac', { fade: 0.3 }], ['steamStop', 'vintage/steam_stop.flac', { fade: 0.4 }],
  ['latchV', 'vintage/latch.flac'], ['ratchet', 'vintage/ratchet.flac'], ['chains', 'vintage/chains.flac'],
  ['fireBell', 'vintage/fire_bell.flac', { fade: 0.25 }], ['biplane', 'vintage/biplane.flac', { fade: 0.2 }],
  ['swishA', 'vintage/swish_a.flac'], ['swishB', 'vintage/swish_b.flac'],
  ['ricoA', 'vintage/ricochet_a.flac', { fade: 0.15 }], ['ricoB', 'vintage/ricochet_b.flac', { fade: 0.15 }], ['ricoC', 'vintage/ricochet_c.flac', { fade: 0.15 }],
  ['musket', 'vintage/musket.flac'], ['cannon', 'vintage/cannon.flac', { fade: 0.3 }], ['explosion', 'vintage/explosion_debris.flac', { fade: 0.3 }],
  ['spark', 'vintage/spark.flac'], ['shipBell', 'vintage/ship_bell.flac', { fade: 0.2 }], ['ding', 'vintage/annunciator.flac'],
  ['coinsV', 'vintage/coins.flac'], ['shipHorn', 'vintage/ship_horn.flac', { fade: 0.1 }],
  // the deck
  ['click', 'switch_01.ogg'], ['clickB', 'sfx100v2_switch_02.ogg'], ['knock', 'sfx100v2_wood_hit_01.ogg'],
  ['hammer', 'hammer_02.ogg'], ['coins', 'keys_02.ogg']
];

const have = new Set([...readdirSync(SRC), ...readdirSync(resolve(SRC, 'vintage')).map(f => 'vintage/' + f)]);
const out = [];
let bytes = 0, secs = 0;
for (const [name, file, o = {}] of MANIFEST) {
  if (!have.has(file)) throw new Error('missing ' + file);
  const raw = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', resolve(SRC, file), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], timeout: 30000 });
  let x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  // From where it starts: the first thing over a fiftieth of its peak, less two thousandths of a second.
  let from = o.from ? Math.floor(o.from * RATE) : 0;
  if (!o.from) { while (from < x.length && Math.abs(x[from]) < peak * 0.02) from++; from = Math.max(0, from - Math.floor(RATE * 0.002)); }
  let to = o.dur ? Math.min(x.length, from + Math.floor(o.dur * RATE)) : x.length;
  // And to where it ends: the last thing over a five hundredth.
  if (!o.dur) { while (to > from && Math.abs(x[to - 1]) < peak * 0.002) to--; }
  x = x.slice(from, to);
  peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  // `squash` bends the peaks over so that what is under them can be turned up: the
  // machine loop's knocks stand 20 dB over the rest of it, and an engine that is all
  // knock and no body is a tap dripping.
  if (o.squash) { const k = o.squash, top = Math.tanh(k); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] / peak * k) / top * peak; }
  const fade = Math.floor((o.fade === undefined ? 0.02 : o.fade) * RATE);
  for (let i = 0; i < x.length; i++) x[i] = x[i] / peak * PEAK * (fade && i > x.length - fade ? (x.length - i) / fade : 1);
  // Through files, not pipes: ffmpeg fed from a pipe and read from one at once can wait for ever.
  const tmpIn = resolve(tmpdir(), `pack-${process.pid}-${name}.f32`), tmpOut = resolve(tmpdir(), `pack-${process.pid}-${name}.mp3`);
  writeFileSync(tmpIn, Buffer.from(x.buffer, x.byteOffset, x.byteLength));
  execFileSync('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', tmpIn, '-c:a', 'libmp3lame', '-b:a', (o.kbps || 64) + 'k', tmpOut], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 30000 });
  const mp3 = readFileSync(tmpOut);
  rmSync(tmpIn); rmSync(tmpOut);
  out.push(`  ${name}: [${(x.length / RATE).toFixed(3)}, '${mp3.toString('base64')}']`);
  bytes += mp3.length; secs += x.length / RATE;
}
writeFileSync(resolve(root, 'src/sound/samples.js'), `/**
 * THE RECORDINGS. Made by tools/pack-sounds.mjs: do not edit by hand.
 *
 * Each is [seconds, an MP3 as base64], mono, with its peak at ${PEAK}. They are
 * all CC0 (public domain); where each came from is in assets/sounds/LICENSE.md.
 */
export const SAMPLES = {
${out.join(',\n')}
};
`);
console.log(`${MANIFEST.length} sounds, ${secs.toFixed(1)} s, ${(bytes / 1024).toFixed(0)} kB of MP3`);
