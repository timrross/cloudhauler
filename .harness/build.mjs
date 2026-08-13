import * as esbuild from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve('/Users/tim/Documents/Workspace/cloudhauler');
const STUB = path.join(ROOT, '.harness/stubs.js');
const STUBBED = ['setup.js', 'ship.js', 'camera.js', 'cockpit.js', 'save.js', 'sky.js', 'station.js'];

/**
 * Split a declarator list on its top level commas, so `a = [], b = 1` gives
 * two names and `v = new Vector3(0, 0, -1)` gives one.
 * @param {string} src
 * @returns {string[]}
 */
function topLevelParts(src) {
  const parts = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === quote && src[i - 1] !== '\\') quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) { parts.push(src.slice(start, i)); start = i + 1; }
  }
  parts.push(src.slice(start));
  return parts;
}

/** Every name a module exports, read off the source. @returns {Set<string>} */
async function exportsOf(file) {
  const src = await readFile(file, 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function|class)\s+([A-Za-z_$][\w$]*)/gm)) {
    names.add(m[1]);
  }
  // `export let a = 1, b = 2;` declares two names, and the stub leans on that.
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+([^\n]*)/gm)) {
    for (const part of topLevelParts(m[1])) {
      const name = part.trim().match(/^([A-Za-z_$][\w$]*)/);
      if (name) names.add(name[1]);
    }
  }
  return names;
}

/*
 * The stub only had to cover what the game imported on the day it was written,
 * so a new export in a stubbed module broke the harness weeks later, at a
 * build error pointing at gameplay code. Check the whole surface up front and
 * say plainly which names are missing.
 */
const stubbed = await exportsOf(STUB);
const missing = [];
for (const f of STUBBED) {
  const real = await exportsOf(path.join(ROOT, f === 'save.js' ? 'src/save.js' : `src/scene/${f}`));
  for (const name of real) if (!stubbed.has(name)) missing.push(`${f}: ${name}`);
}
if (missing.length) {
  console.error('stubs.js is behind the real modules. Missing exports:');
  for (const m of missing) console.error('  ' + m);
  process.exit(1);
}

await esbuild.build({
  entryPoints: [path.join(ROOT, '.harness/sim.js')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: path.join(ROOT, '.harness/sim.bundle.mjs'),
  plugins: [{
    name: 'stub',
    setup(b) {
      b.onResolve({ filter: /\.js$/ }, args => {
        if (STUBBED.includes(path.basename(args.path))) return { path: STUB };
        return null;
      });
    }
  }]
});
console.log('built');
