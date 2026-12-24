/*
 * PUBLISH THE GAME. Builds it, and pushes the one file it builds to the
 * `gh-pages` branch of `origin` as index.html, which GitHub Pages serves.
 *
 *   npm run deploy
 *
 * The branch holds that file and nothing else, one commit deep: each publish
 * replaces the last. Nothing here touches the working tree or `main`.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BRANCH = 'gh-pages';
const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

run('node', ['build.js']);
const remote = run('git', ['remote', 'get-url', 'origin']);
const from = run('git', ['rev-parse', '--short', 'HEAD']);
const dirty = run('git', ['status', '--porcelain']) ? ' (with uncommitted changes)' : '';

const dir = mkdtempSync(join(tmpdir(), 'cloudhauler-pages-'));
try {
  copyFileSync(join(ROOT, 'dist', 'cloudhauler.html'), join(dir, 'index.html'));
  // No Jekyll: the file is served as it is.
  writeFileSync(join(dir, '.nojekyll'), '');
  run('git', ['init', '-q', '-b', BRANCH], dir);
  run('git', ['add', '-A'], dir);
  run('git', ['commit', '-q', '-m', `The game as built from ${from}${dirty}`], dir);
  run('git', ['push', '-q', '-f', remote, `${BRANCH}:${BRANCH}`], dir);
  console.log(`published ${from}${dirty} to ${BRANCH} of ${remote}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
