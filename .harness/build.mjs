import * as esbuild from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

/** The repo, found from this file rather than written down, so a clone works. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUB = path.join(ROOT, '.harness/stubs.js');

/** Everything that needs a GPU or a real screen. */
const RENDER_STUBS = ['setup.js', 'ship.js', 'camera.js', 'cockpit.js', 'sky.js', 'station.js'];

/**
 * Two bundles, from the same entry, differing only in whether persistence is
 * real.
 *
 * `sim` stubs save.js, because the trials and the soaks fly thousands of legs
 * and have no business touching storage. `check` keeps the real save.js, which
 * is the whole point of `npm run check`: it has to exercise the module that
 * actually writes the logbook, sharing one `state.js` with the gameplay that
 * fills it in. Stubbing save.js and then claiming to have verified saving is
 * how you end up with a green suite and a broken game.
 */
const BUNDLES = [
  { out: 'sim.bundle.mjs', stubs: RENDER_STUBS.concat('save.js') },
  { out: 'check.bundle.mjs', stubs: RENDER_STUBS },
  /*
   * The sky, for real.
   *
   * Everything else stubs sky.js because it builds textures, so for a long
   * time nothing outside a browser ever loaded the module at all. An edit once
   * deleted one of its functions outright and both the bundler and the whole
   * trial suite stayed green, because neither of them had any reason to look
   * at it. Nothing in it needs a GPU, only a 2D canvas, and `skycheck.mjs`
   * hands it one of those.
   */
  { out: 'sky.bundle.mjs', stubs: RENDER_STUBS.filter(f => f !== 'sky.js').concat('save.js'),
    entry: '.harness/skyentry.js' }
];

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
for (const f of RENDER_STUBS.concat('save.js')) {
  const real = await exportsOf(path.join(ROOT, f === 'save.js' ? 'src/save.js' : `src/scene/${f}`));
  for (const name of real) if (!stubbed.has(name)) missing.push(`${f}: ${name}`);
}
if (missing.length) {
  console.error('stubs.js is behind the real modules. Missing exports:');
  for (const m of missing) console.error('  ' + m);
  process.exit(1);
}

for (const { out, stubs, entry } of BUNDLES) {
  await esbuild.build({
    entryPoints: [path.join(ROOT, entry || '.harness/sim.js')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: path.join(ROOT, '.harness', out),
    plugins: [{
      name: 'stub',
      setup(b) {
        b.onResolve({ filter: /\.js$/ }, args => {
          if (stubs.includes(path.basename(args.path))) return { path: STUB };
          return null;
        });
      }
    }]
  });
}
console.log('built ' + BUNDLES.map(b => b.out).join(' and '));
