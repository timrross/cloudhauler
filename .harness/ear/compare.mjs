// compare.mjs <name> [dirA dirB]: every marked sound, before and after.
import { readFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname, name = process.argv[2], A = process.argv[3] || 'old', B = process.argv[4] || 'new';
const db = v => v > 0 ? 20 * Math.log10(v) : -120;
function fft(re, im) { const N = re.length; for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= N; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < N; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const xr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, xi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr; re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi; re[i + k] += xr; im[i + k] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } } }
const N = 4096, BED = name === 'beds';
function load(dir) {
  const at = dir.startsWith('/') ? dir + '/' : here + dir + '/';
  const b = readFileSync(at + name + '.wav'), rate = b.readUInt32LE(24), n = (b.length - 44) / 4;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = b.readInt16LE(44 + i * 4) / 32768; R[i] = b.readInt16LE(46 + i * 4) / 32768; }
  const marks = JSON.parse(readFileSync(at + name + '.json')), out = {}; let bedSpec = null, bedLevel = 0;
  for (let m = 0; m < marks.length; m++) {
    const from = Math.round(marks[m][0] * rate), to = Math.min(n, m + 1 < marks.length ? Math.round(marks[m + 1][0] * rate) : n);
    let peak = 0, lr = 0, ll = 0, rr = 0, clip = 0;
    for (let i = from; i < to; i++) { const a = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (a > peak) peak = a; if (a > 0.985) clip++; lr += L[i] * R[i]; ll += L[i] * L[i]; rr += R[i] * R[i]; }
    // loudest tenth of a second, and how long it stays within 30 dB of that
    const win = Math.round(rate * 0.02), env = []; for (let i = from; i + win <= to; i += win) { let e = 0; for (let j = 0; j < win; j++) e += (L[i + j] * L[i + j] + R[i + j] * R[i + j]) / 2; env.push(e / win); }
    let loud = 0; for (let i = 0; i + 5 <= env.length; i++) { const v = (env[i] + env[i + 1] + env[i + 2] + env[i + 3] + env[i + 4]) / 5; if (v > loud) loud = v; }
    const top = Math.max(...env); let first = -1, last = 0; for (let i = 0; i < env.length; i++) if (env[i] > top * 0.001) { if (first < 0) first = i; last = i; }
    // What it is made of: the quarter second from where it starts, with the bed under it taken off.
    const sorted = env.slice().sort((p, q) => p - q), med = sorted[sorted.length >> 1];
    let on = env.findIndex(v => v > Math.max(bedLevel * 4, top * 0.05)); if (on < 0 || BED) on = 0;
    const s0 = from + on * win, s1 = BED ? to : Math.min(to, s0 + Math.round(rate * 0.25) + N);
    const acc = new Float64Array(N / 2); let frames = 0;
    for (let s = s0; s + N <= s1; s += N / 2) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = (L[s + i] + R[s + i]) / 2 * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); fft(re, im); for (let k = 0; k < N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k]; frames++; }
    for (let k = 0; k < N / 2; k++) acc[k] /= Math.max(1, frames);
    if (m === 0) { bedSpec = acc.slice(); bedLevel = med; }
    else if (!BED) for (let k = 0; k < N / 2; k++) acc[k] = Math.max(0, acc[k] - bedSpec[k]);
    let tot = 1e-30, cen = 0, lo = 0, hi = 0, mid = 0; for (let k = 1; k < N / 2; k++) { const f = k * rate / N, p = acc[k]; tot += p; cen += p * f; if (f < 250) lo += p; else if (f >= 2500) hi += p; else mid += p; }
    out[marks[m][1]] = { peak: db(peak), loud: db(Math.sqrt(loud)), med: db(Math.sqrt(med)), cen: cen / tot, lo: 100 * lo / tot, mid: 100 * mid / tot, hi: 100 * hi / tot, width: 1 - lr / Math.sqrt(ll * rr + 1e-20), clip };
  }
  return out;
}
const a = load(A), b = load(B), f = (v, w, d = 0) => v.toFixed(d).padStart(w);
console.log(`${name}: ${A} > ${B}`.padEnd(17) + '   peak dB      loudest 0.1s     median dB    centre Hz    under250%   250to2k5%   over2k5%     width   clip');
for (const k of Object.keys(b)) { const x = a[k] || b[k], y = b[k]; const q = (p, w, d) => (a[k] ? f(x[p], w, d) : ' '.repeat(w - 1) + '-') + ' >' + f(y[p], w, d);
  console.log(k.padEnd(16), q('peak', 6, 1), ' ', q('loud', 6, 1), ' ', q('med', 6, 1), ' ', q('cen', 5), ' ', q('lo', 4), ' ', q('mid', 4), ' ', q('hi', 4), ' ', q('width', 5, 2), ' ', y.clip || ''); }
process.exit(0);
