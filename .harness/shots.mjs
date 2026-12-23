/*
 * Photograph the models. `npm run shots -- [out dir] [names, as a pattern]`
 *
 * Or any view at all, by giving viewer.js's own settings and a name for it:
 *   npm run shots -- dist/shots/close 'engine:what=ship&yaw=60&pitch=5&dist=3&x=1'
 * SIZE=1600x1000 makes them bigger.
 *
 * Drives headless Chrome over its own debugging socket, so there is nothing
 * to install. Its profile and its server are its own and go away afterwards.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = process.cwd();
const OUT = resolve(process.argv[2] || 'dist/shots');
const custom = process.argv.slice(3).filter(a => a.includes('what='));
const only = process.argv.slice(3).find(a => !a.includes('what='));
const [WIDE, TALL] = (process.env.SIZE || '960x600').split('x').map(Number);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VIEWS = {
  'ship-astern': 'what=ship&yaw=0&pitch=10&dist=12',
  'ship-quarter': 'what=ship&yaw=38&pitch=8&dist=10',
  'ship-bow': 'what=ship&yaw=145&pitch=6&dist=10',
  'ship-side': 'what=ship&yaw=90&pitch=0&dist=11',
  'ship-below': 'what=ship&yaw=40&pitch=-25&dist=10',
  'ship-gondola': 'what=ship&yaw=55&pitch=8&dist=5&y=-0.2&z=0.4',
  'ship-gun': 'what=ship&yaw=155&pitch=2&dist=3.2&y=-0.9&z=-1.6',
  'stinger-front': 'what=stinger&yaw=150&pitch=12&dist=7',
  'stinger-rear': 'what=stinger&yaw=30&pitch=25&dist=7',
  'stinger-aim': 'what=stinger&yaw=180&pitch=4&dist=9&aim=1',
  'grabber-front': 'what=grabber&yaw=150&pitch=12&dist=7',
  'grabber-rear': 'what=grabber&yaw=35&pitch=20&dist=7',
  'grabber-latch': 'what=grabber&yaw=180&pitch=4&dist=8&latch=1',
  'barge': 'what=barge&yaw=130&pitch=8&dist=32',
  'barge-bow': 'what=barge&yaw=140&pitch=8&dist=26',
  'barge-stern': 'what=barge&yaw=35&pitch=10&dist=26',
  'barge-side': 'what=barge&yaw=90&pitch=0&dist=26',
  'barge-above': 'what=barge&yaw=60&pitch=62&dist=26',
  'barge-below': 'what=barge&yaw=125&pitch=-42&dist=26',
  'barge-engine': 'what=barge&yaw=60&pitch=6&dist=8&x=4.6&y=-3.9&z=2.6',
  'barge-drive': 'what=barge&yaw=40&pitch=14&dist=9&y=-0.5&z=8.4',
  'barge-heap': 'what=barge&yaw=150&pitch=24&dist=12&y=0.2&z=-3',
  'barge-gun': 'what=barge&yaw=155&pitch=-6&dist=8&y=-2.8&z=-6.3&aim=1',
  'barge-far': 'what=barge&yaw=120&pitch=-4&dist=150&fov=60',
  'barge-damaged': 'what=barge&yaw=50&pitch=14&dist=24&out=02&cargo=4',
  'barge-wreck': 'what=barge&yaw=145&pitch=48&dist=24&out=012&cargo=0'
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };

const server = createServer(async (req, res) => {
  const file = join(ROOT, normalize(decodeURIComponent(req.url.split('?')[0])));
  try {
    if (!file.startsWith(ROOT)) throw 0;
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const profile = await mkdtemp(join(tmpdir(), 'hauler-shots-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--use-angle=metal', '--enable-gpu', '--hide-scrollbars',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let failed = false;
try {
  const wsUrl = await new Promise((ok, no) => {
    let buf = '';
    chrome.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    setTimeout(() => no(new Error('chrome did not start')), 15000);
  });
  const port = new URL(wsUrl).port;
  await mkdir(OUT, { recursive: true });
  const todo = custom.length ? custom.map(a => [a.slice(0, a.indexOf(':')), a.slice(a.indexOf(':') + 1)])
    : Object.entries(VIEWS).filter(([name]) => !only || new RegExp(only).test(name));

  const main = new WebSocket(wsUrl);
  await new Promise(r => { main.onopen = r; });
  let asked = 0; const answers = new Map();
  main.onmessage = e => { const m = JSON.parse(e.data); if (answers.has(m.id)) { answers.get(m.id)(m.result); answers.delete(m.id); } };
  const boss = (method, params) => new Promise(r => { answers.set(++asked, r); main.send(JSON.stringify({ id: asked, method, params })); });

  /** One page of its own, working down the list until there is none left. */
  const photographer = async () => {
    // A window each and not a tab each: Chrome stops drawing a tab nobody can see.
    const { targetId } = await boss('Target.createTarget', { url: 'about:blank', newWindow: true });
    const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
    await new Promise(r => { ws.onopen = r; });
    let id = 0; const waiting = new Map(), problems = [];
    let broken = 0;
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)(m.result || m); waiting.delete(m.id); }
      else if (m.method === 'Runtime.exceptionThrown') broken = problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(m.params.args.map(a => a.value || a.description).join(' '));
    };
    const send = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: WIDE, height: TALL, deviceScaleFactor: 1, mobile: false });
    for (let next = todo.shift(); next; next = todo.shift()) {
      const [name, query] = next;
      problems.length = broken = 0;
      await send('Page.navigate', { url: `${base}/.harness/viewer.html?${query}` });
      let state = null;
      for (let i = 0; i < 200 && !state && !broken; i++) {
        await new Promise(r => setTimeout(r, 60));
        const r = await send('Runtime.evaluate', { expression: 'window.READY && location.search.slice(1) === ' + JSON.stringify(query) + ' ? JSON.stringify(window.SHOT) : ""', returnByValue: true });
        state = r.result?.value;
      }
      if (!state) failed = true;
      const png = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(OUT, name + '.png'), Buffer.from(png.data, 'base64'));
      console.log(name.padEnd(16), state || 'NEVER READY', [...new Set(problems)].join(' | ').slice(0, 600));
    }
    ws.close();
  };
  // Four at once. More than that and they only wait on the one graphics card.
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, photographer));
  main.close();
} finally {
  chrome.kill();
  await new Promise(r => chrome.once('exit', r));
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
