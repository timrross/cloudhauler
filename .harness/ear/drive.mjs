// Drive the real game in headless Chrome. drive.mjs <page> <outdir> <script.mjs>. Q='?sky=lite' for a query.
// The script default exports async ({ ev, nap, snap, tap, hold, click, fps, size, send }).
// ev(js) runs in the page; window.CH has S, camera, leg(), setCourse(name), callTow(), pose, places, bus.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
const ROOT = process.cwd(), PAGE = process.argv[2], OUT = process.argv[3], Q = process.env.Q || '';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (q, r) => { try { const f = join(ROOT, normalize(q.url.split("?")[0])), b = await readFile(f); r.writeHead(200, { "Content-Type": T[extname(f)] || "application/octet-stream" }).end(b); } catch { r.writeHead(404).end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = PAGE.startsWith('file:') ? PAGE + Q : `http://127.0.0.1:${server.address().port}/${PAGE}${Q}`;
const prof = await mkdtemp(join(tmpdir(), 'hauler-play-'));
const c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--use-angle=metal', '--enable-gpu', '--mute-audio', ...(process.env.UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
  const w = await new Promise((ok, no) => { let b = ''; c.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => no(Error('no chrome')), 15000); });
  const pg = (await (await fetch(`http://127.0.0.1:${new URL(w).port}/json`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let id = 0; const wait = new Map(), bad = new Set();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)(m.result || m); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') bad.add(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) bad.add(m.params.args.map(a => a.value || a.description).join(' ').slice(0, 300)); };
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true }); if (r.exceptionDetails) bad.add('eval: ' + (r.exceptionDetails.exception?.description || '')); return r.result?.value; };
  const nap = ms => new Promise(r => setTimeout(r, ms));
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await mkdir(OUT, { recursive: true });
  const snap = async n => writeFile(join(OUT, n + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const key = async (type, k) => send('Input.dispatchKeyEvent', { type, key: k, code: 'Key' + k.toUpperCase(), text: type === 'keyDown' ? k : undefined });
  await send('Page.navigate', { url });
  for (let i = 0; i < 100 && !(await ev('!!window.CH')); i++) await nap(100);
  await nap(500);
  const tap = async (k, code, vk) => { for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: code || 'Key' + k.toUpperCase(), windowsVirtualKeyCode: vk || k.toUpperCase().charCodeAt(0) }); };
  const hold = (k, down, code, vk) => send('Input.dispatchKeyEvent', { type: down ? 'rawKeyDown' : 'keyUp', key: k, code: code || 'Key' + k.toUpperCase(), windowsVirtualKeyCode: vk || k.toUpperCase().charCodeAt(0) });
  const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
  const fps = async (ms = 2000) => { await ev(`window.__n=0;window.__t0=performance.now();window.__r||(window.__r=1,(function f(){window.__n++;requestAnimationFrame(f)})())`); await nap(ms); return ev(`+((window.__n)/((performance.now()-window.__t0)/1000)).toFixed(0)`); };
  const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const script = (await import('file://' + (await import('node:path')).resolve(process.argv[4]))).default;
  await script({ ev, nap, snap, tap, hold, click, fps, size, send });
  console.log(bad.size ? 'PROBLEMS\n' + [...bad].join('\n') : 'no console errors or warnings');
  ws.close();
} finally { const gone = new Promise(r => { if (c.exitCode !== null || c.signalCode) r(); else c.once('exit', r); }); c.kill(); const hard = setTimeout(() => c.kill('SIGKILL'), 3000); await gone; clearTimeout(hard); server.closeAllConnections?.(); server.close(); await rm(prof, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(process.exitCode || 0);
