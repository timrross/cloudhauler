/*
 * Build the models. `npm run models`, or `npm run models -- ore` for only the
 * scripts, or the one ore, with that in the name.
 *
 *   src/data.js  ->  Blender (airship.py, cabin.py, drifters.py, station.py, barge.py, ore.py)  ->  models/*.glb
 *                ->  src/models/packed.js
 *
 * The .glb files are the models. They open in Blender or anything else, and
 * can be edited there: `npm run models -- pack` then packs them again without
 * building over the edits. Only building needs Blender. Playing does not.
 *
 * WHY THEY ARE PACKED. The game ships as one file that is double clicked, so
 * it cannot fetch anything, and the enemies' shapes are wanted the moment
 * entities.js loads, by the test harness as well. So they are squeezed hard and
 * written into a module as text. squeeze.mjs does it, src/models/unsqueeze.js
 * undoes it, and scene/models.js hands out what it gets back.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as D from '../src/data.js';
import { squeeze } from './squeeze.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';

if (process.argv[2] !== 'pack') {
  const tmp = mkdtempSync(join(tmpdir(), 'hauler-models-'));
  const facts = join(tmp, 'facts.json');
  writeFileSync(facts, JSON.stringify({ SHIP: D.SHIP, COCKPIT: D.COCKPIT, CAMERA: D.CAMERA, BEAM: D.BEAM, FOES: D.FOES, ROCKS: D.ROCKS, ORE: D.ORE, DOCK: D.DOCK }));
  try {
    const jobs = [['airship.py'], ['cabin.py'], ['drifters.py'], ['station.py'], ['barge.py'], ...D.ORE_KEYS.map(k => ['ore.py', k])];
    const wanted = jobs.filter(j => !process.argv[2] || j.join(' ').includes(process.argv[2]));
    if (!wanted.length) throw new Error('nothing to build is called ' + process.argv[2]);
    await Promise.all(wanted.map(async ([script, ...which]) => {
      const { stdout } = await promisify(execFile)(BLENDER, ['--background', '--factory-startup', '--python-exit-code', '1',
        '--python', join(HERE, script), '--', facts, HERE, ...which], { maxBuffer: 1 << 26 });
      console.log(stdout.split('\n').filter(l => l.startsWith('MODEL')).join('\n'));
    }));
  } catch (e) {
    console.error(e.stderr === undefined ? e.message : (e.stdout || '').slice(-1500) + (e.stderr || '').slice(-3000));
    process.exit(1);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/* ---------- pack ---------- */

const READ = { 5120: ['readInt8', 1], 5121: ['readUInt8', 1], 5122: ['readInt16LE', 2], 5123: ['readUInt16LE', 2], 5125: ['readUInt32LE', 4], 5126: ['readFloatLE', 4] };
const WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const FULL = { 5121: 255, 5123: 65535 };

function readGlb(file) {
  const b = readFileSync(file);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.toString('utf8', 20, 20 + n));
  const bin = b.subarray(20 + n + 8);
  const get = i => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const [fn, size] = READ[a.componentType], w = WIDE[a.type];
    const stride = v.byteStride || size * w, at = (v.byteOffset || 0) + (a.byteOffset || 0);
    const out = new Float64Array(a.count * w), full = a.normalized ? FULL[a.componentType] : 1;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) out[k * w + c] = bin[fn](at + k * stride + c * size) / full;
    return { data: out, w, count: a.count };
  };
  return { json, get };
}

const packed = {};
let chars = 0, corners = 0;
for (const file of readdirSync(HERE).filter(f => f.endsWith('.glb')).sort()) {
  const { json, get } = readGlb(join(HERE, file));
  const pieces = {};
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    if (node.translation || node.rotation || node.scale || node.matrix) {
      throw new Error(`${file}: ${node.name} has been moved. Apply its transform in Blender (Ctrl A) first.`);
    }
    for (const prim of json.meshes[node.mesh].primitives) {
      const A = prim.attributes;
      const pos = get(A.POSITION), col = get(A.COLOR_0), idx = get(prim.indices);
      if (pos.count > 65535) throw new Error(`${file}: ${node.name} has ${pos.count} vertices, and 65535 is the most`);
      const c = new Uint8Array(pos.count * 3);
      // Square rooted, because eight bits of linear light is all steps in the dark end.
      for (let i = 0; i < pos.count; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = Math.round(Math.sqrt(Math.min(1, Math.max(0, col.data[i * col.w + k]))) * 255);
      pieces[node.name] = { pos: pos.data, nor: get(A.NORMAL).data, uv: get(A.TEXCOORD_0).data, col: c, index: idx.data };
      console.log(`  ${file.padEnd(14)} ${node.name.padEnd(16)} ${String(pos.count).padStart(6)} vertices ${String(idx.count / 3).padStart(6)} triangles`);
      corners += pos.count;
    }
  }
  const model = packed[file.replace('.glb', '')] = squeeze(pieces);
  chars += model.text.length;
  console.log(`  ${file.padEnd(14)} ${(model.text.length / 1024).toFixed(0)} kB, to 1/${model.grid} of a unit`);
}
mkdirSync(join(HERE, '../src/models'), { recursive: true });
writeFileSync(join(HERE, '../src/models/packed.js'),
  '// Built from models/*.glb by `npm run models`. Do not edit.\n' +
  'export const PACKED = {\n' + Object.entries(packed).map(([k, m]) => JSON.stringify(k) + ': ' + JSON.stringify(m)).join(',\n') + '\n};\n');
console.log(`packed ${(chars / 1024).toFixed(0)} kB into src/models/packed.js, ${(chars / corners).toFixed(1)} letters to a vertex`);
