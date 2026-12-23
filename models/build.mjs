/*
 * Build the models. `npm run models`
 *
 *   src/data.js  ->  Blender (airship.py, drifters.py)  ->  models/*.glb
 *                ->  src/models/packed.js
 *
 * The .glb files are the models. They open in Blender or anything else, and
 * can be edited there: `npm run models -- pack` then packs them again without
 * building over the edits. Only building needs Blender. Playing does not.
 *
 * WHY THEY ARE PACKED. The game ships as one file that is double clicked, so
 * it cannot fetch anything, and the enemies' shapes are wanted the moment
 * entities.js loads, by the test harness as well. So each mesh is squeezed to
 * small whole numbers and written into a module as text. See scene/models.js.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as D from '../src/data.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';

if (process.argv[2] !== 'pack') {
  const tmp = mkdtempSync(join(tmpdir(), 'hauler-models-'));
  const facts = join(tmp, 'facts.json');
  writeFileSync(facts, JSON.stringify({ SHIP: D.SHIP, COCKPIT: D.COCKPIT, CAMERA: D.CAMERA, BEAM: D.BEAM, FOES: D.FOES }));
  try {
    await Promise.all(['airship.py', 'drifters.py'].map(async script => {
      const { stdout } = await promisify(execFile)(BLENDER, ['--background', '--factory-startup', '--python-exit-code', '1',
        '--python', join(HERE, script), '--', facts, HERE], { maxBuffer: 1 << 26 });
      console.log(stdout.split('\n').filter(l => l.startsWith('MODEL')).join('\n'));
    }));
  } catch (e) {
    console.error((e.stdout || '').slice(-1500) + (e.stderr || '').slice(-3000));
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

const b64 = typed => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
const packed = {};
let bytes = 0;
for (const file of readdirSync(HERE).filter(f => f.endsWith('.glb')).sort()) {
  const { json, get } = readGlb(join(HERE, file));
  const model = packed[file.replace('.glb', '')] = {};
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    if (node.translation || node.rotation || node.scale || node.matrix) {
      throw new Error(`${file}: ${node.name} has been moved. Apply its transform in Blender (Ctrl A) first.`);
    }
    for (const prim of json.meshes[node.mesh].primitives) {
      const A = prim.attributes;
      const pos = get(A.POSITION), nor = get(A.NORMAL), uv = get(A.TEXCOORD_0), col = get(A.COLOR_0), idx = get(prim.indices);
      if (pos.count > 65535) throw new Error(`${file}: ${node.name} has ${pos.count} vertices, and 65535 is the most`);
      let reach = 0; for (const v of pos.data) reach = Math.max(reach, Math.abs(v));
      let far = 1e-6; for (const v of uv.data) far = Math.max(far, Math.abs(v));
      const p = new Int16Array(pos.count * 3), n = new Int8Array(pos.count * 3), t = new Int16Array(pos.count * 2), c = new Uint8Array(pos.count * 3);
      for (let i = 0; i < p.length; i++) { p[i] = Math.round(pos.data[i] / reach * 32767); n[i] = Math.round(nor.data[i] * 127); }
      for (let i = 0; i < t.length; i++) t[i] = Math.round(uv.data[i] / far * 32767);
      // Square rooted, because eight bits of linear light is all steps in the dark end.
      for (let i = 0; i < pos.count; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] = Math.round(Math.sqrt(Math.min(1, Math.max(0, col.data[i * col.w + k]))) * 255);
      const mesh = { reach: +reach.toFixed(6), p: b64(p), q: b64(n), c: b64(c), i: b64(Uint16Array.from(idx.data)) };
      if (far > 1e-5) { mesh.far = +far.toFixed(6); mesh.t = b64(t); }
      model[node.name] = mesh;
      bytes += JSON.stringify(mesh).length;
      console.log(`  ${file.padEnd(14)} ${node.name.padEnd(16)} ${String(pos.count).padStart(6)} vertices ${String(idx.count / 3).padStart(6)} triangles`);
    }
  }
}
mkdirSync(join(HERE, '../src/models'), { recursive: true });
writeFileSync(join(HERE, '../src/models/packed.js'),
  '// Built from models/*.glb by `npm run models`. Do not edit.\n' +
  'export const PACKED = ' + JSON.stringify(packed, null, 1) + ';\n');
console.log(`packed ${(bytes / 1024).toFixed(0)} kB into src/models/packed.js`);
