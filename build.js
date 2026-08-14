/**
 * Build a single, self contained HTML file.
 *
 * The game is for a ten year old on whatever machine is to hand, so the
 * shipping artefact is one file you can double click, email, or drop on a
 * static host. three.js, all modules and the stylesheet are inlined.
 *
 *   node build.js            build once into dist/
 *   node build.js --watch    rebuild on change
 */

import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(root, 'dist');
const OUT_FILE = resolve(OUT_DIR, 'cloudhauler.html');

async function build() {
  const result = await esbuild.build({
    entryPoints: [resolve(root, 'src/main.js')],
    bundle: true,
    format: 'iife',
    target: ['es2020'],
    minify: true,
    legalComments: 'none',
    write: false,
    logLevel: 'silent'
  });

  const js = result.outputFiles[0].text;
  const css = readFileSync(resolve(root, 'src/style.css'), 'utf8');

  let html = readFileSync(resolve(root, 'index.html'), 'utf8');

  /*
   * Both of these insert through a FUNCTION, not a string.
   *
   * A replacement string is not literal text: `$&`, `$'` and a dollar backtick
   * are substitution patterns inside it. A minified bundle is seven hundred
   * kilobytes of dense punctuation and will sooner or later contain one, and
   * when it does the "replacement" splices a copy of the surrounding HTML into
   * the middle of the script. That is exactly what happened here: the page
   * came out with the dev import map and the module tag pasted back in halfway
   * through the minified three.js, which then tripped the guard below.
   *
   * A function's return value is used verbatim, so this cannot happen.
   */

  // Inline the stylesheet.
  html = html.replace(
    /<link rel="stylesheet" href="\.\/src\/style\.css">/,
    () => '<style>\n' + css + '\n</style>'
  );

  // Replace the dev import map and module tag with the bundle.
  html = html.replace(
    /<!-- Dev entry[\s\S]*?<script type="module" src="\.\/src\/main\.js"><\/script>/,
    () => '<script>\n' + js + '\n</script>'
  );

  if (html.includes('src/main.js') || html.includes('src/style.css')) {
    throw new Error('build: failed to inline sources, check the markers in index.html');
  }

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_FILE, html);

  const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
  console.log('built dist/cloudhauler.html  ' + kb + ' kB');
}

if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context({ entryPoints: [resolve(root, 'src/main.js')], bundle: true, write: false });
  await build();
  const { watch } = await import('node:fs');
  let queued = null;
  const rebuild = () => {
    clearTimeout(queued);
    queued = setTimeout(() => build().catch(e => console.error(e.message)), 120);
  };
  watch(resolve(root, 'src'), { recursive: true }, rebuild);
  watch(resolve(root, 'index.html'), rebuild);
  console.log('watching src/ and index.html');
} else {
  await build();
}
