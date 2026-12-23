/*
 * Squeezes the models small enough to live inside one web page. The other half
 * is src/models/unsqueeze.js, which says how it works, and whose guesses are
 * used here too, so that the two cannot come to disagree about them.
 *
 * What it costs. A corner is moved to the nearest step of a grid, half of
 * 1/16384 of the model's own size at the most. Normals end up as eight bit
 * numbers, as they always were, and may be a degree or so out. Colours
 * and triangles come back exactly, though in another order.
 */
import { deflateRawSync } from 'node:zlib';
import { EDGES, FOLD, LANES, LETTERS, RECENT, alike, foldFlat, guessNormals, unsqueeze } from '../src/models/unsqueeze.js';

/** A guessed normal is kept if it is this near, as the cosine of the angle. Half a degree. */
const NEAR = Math.cos(0.5 * Math.PI / 180);
/** And none may come back further out than this: that, the steps of the map and the eight bits together. */
const NEARLY = Math.cos(1.6 * Math.PI / 180);

const zig = v => { const s = v << 16 >> 16; return (s << 1 ^ s >> 31) & 65535; };

/** Bytes to text. The other way round from bytesOf. */
function textOf(bytes) {
  let held = 0, bits = 0, out = '';
  const put = v => { out += LETTERS[v % 91] + LETTERS[v / 91 | 0]; };
  for (const b of bytes) {
    held |= b << bits; bits += 8;
    if (bits > 13) {
      let v = held & 8191;
      if (v > 88) { held >>>= 13; bits -= 13; } else { v = held & 16383; held >>>= 14; bits -= 14; }
      put(v);
    }
  }
  if (bits) put(held);
  return out;
}

/** The finest grid, up to `finest`, on which `reach` is no more than `most` steps. Halves and doubles only, so that it is exact. */
function gridFor(reach, finest, most) {
  let g = finest;
  while (reach * g > most) g /= 2;
  return g;
}

/**
 * @param {Object<string, {pos: ArrayLike<number>, nor: ArrayLike<number>, col: Uint8Array, uv: ArrayLike<number>, index: ArrayLike<number>}>} pieces
 * @returns {object} what unsqueeze wants to be told, with `squeezed`, how long each lane is now, and `text`, all of them
 */
export function squeeze(pieces) {
  let reach = 0, far = 0;
  for (const m of Object.values(pieces)) {
    for (const v of m.pos) reach = Math.max(reach, Math.abs(v));
    for (const v of m.uv) far = Math.max(far, Math.abs(v));
  }
  const grid = gridFor(reach, 4096, 16384), uvGrid = gridFor(far, 4096, 32767);
  const lanes = Object.fromEntries(LANES.map(k => [k, []]));
  const wide = (k, v) => { const z = zig(v); lanes[k + 'Lo'].push(z & 255); lanes[k + 'Hi'].push(z >> 8); };
  const head = { grid, uvGrid, lanes: null, pieces: {} };
  const kept = {};

  for (const [name, m] of Object.entries(pieces)) {
    const verts = m.pos.length / 3, tris = m.index.length / 3;
    const snap = Int16Array.from(m.pos, v => Math.round(v * grid));
    // Corners at one place are told apart by normal, paint or grain. Join them up again.
    const spot = new Int32Array(verts), known = new Map();
    for (let i = 0; i < verts; i++) {
      const k = snap[i * 3] + ',' + snap[i * 3 + 1] + ',' + snap[i * 3 + 2];
      if (!known.has(k)) known.set(k, known.size);
      spot[i] = known.get(k);
    }
    const sides = new Map(), side = (a, b) => spot[a] * 65536 + spot[b];
    for (let j = 0; j < tris * 3; j++) {
      const k = side(m.index[j], m.index[j - j % 3 + (j + 1) % 3]);
      if (!sides.has(k)) sides.set(k, []);
      sides.get(k).push(j);
    }

    /* ---------- which triangle next, and which corner ---------- */
    const done = new Uint8Array(tris), order = [], renamed = new Int32Array(verts).fill(-1);
    const index = [], kin = [], same = [], recent = [], edges = [];
    const placed = new Map(), corners = new Map();
    let next = 0;
    const place = (i, a, b, c) => {
      const s = spot[i], r = recent.indexOf(s);
      if (!placed.has(s)) {
        lanes.third.push(0);
        placed.set(s, placed.size);
        corners.set(s, []);
        ['x', 'y', 'z'].forEach((n, k) => wide(n, snap[i * 3 + k] - (a < 0 ? 0 : snap[a * 3 + k] + snap[b * 3 + k] - snap[c * 3 + k])));
      } else if (r >= 0) { lanes.third.push(r + 1); recent.splice(r, 1); } else {
        const back = placed.size - 1 - placed.get(s);
        lanes.third.push(255); lanes.farLo.push(back & 255); lanes.farHi.push(back >> 8);
      }
      recent.unshift(s);
      if (recent.length > RECENT) recent.pop();
    };
    const corner = (i, first, near, lane) => {
      const here = corners.get(spot[i]);
      if (i === first) { lanes[lane].push(0); return; }
      if (renamed[i] < 0) {
        lanes[lane].push(1);
        same.push(here.length ? 1 : 0);
        kin.push(here.length ? renamed[here[0]] : near < 0 ? 0 : renamed[near]);
        renamed[i] = order.length;
        order.push(i); here.unshift(i);
        return;
      }
      const code = 2 + here.filter(o => o !== first).indexOf(i);
      if (code > 255) throw new Error(name + ': too many corners in one place');
      lanes[lane].push(code);
      here.splice(here.indexOf(i), 1); here.unshift(i);
    };
    for (let n = 0; n < tris; n++) {
      let j = -1, e = 0;
      for (; e < edges.length; e++) {
        j = (sides.get(side(edges[e][0], edges[e][1])) || []).find(s => !done[s / 3 | 0]) ?? -1;
        if (j >= 0) break;
      }
      const fresh = j < 0;
      if (fresh) { while (done[next]) next++; j = next * 3; }
      const t = j / 3 | 0, a = m.index[j], b = m.index[t * 3 + (j + 1) % 3], c = m.index[t * 3 + (j + 2) % 3];
      done[t] = 1;
      if (fresh) {
        lanes.edge.push(255);
        edges.length = 0;
        const last = order.length ? order[order.length - 1] : -1;
        place(a, last, last, last); corner(a, -1, last, 'corner');
        place(b, a, a, a); corner(b, -1, a, 'corner');
        place(c, b, b, b);
      } else {
        lanes.edge.push(e);
        const [ea, eb, across] = edges.splice(e, 1)[0];
        corner(a, ea, eb, 'corner'); corner(b, eb, ea, 'corner');
        place(c, a, b, across);
      }
      corner(c, corners.get(spot[c])[0] ?? -1, b, 'tip');
      index.push(renamed[a], renamed[b], renamed[c]);
      edges.unshift([a, c, b], [c, b, a]);
      if (edges.length > EDGES) edges.length = EDGES;
    }
    if (order.length !== verts) throw new Error(`${name}: ${verts - order.length} vertices are in no triangle`);

    /* ---------- what each corner looks like ---------- */
    const at = new Float32Array(verts * 3);
    order.forEach((i, v) => { for (let k = 0; k < 3; k++) at[v * 3 + k] = snap[i * 3 + k] / grid; });
    const guess = guessNormals(at, index, verts);
    const plain = m.uv.every((v, k) => Math.abs(v - m.uv[k & 1]) < 1e-6);
    const uv = new Float32Array(verts * 2);
    order.forEach((i, v) => {
      const g = guess.subarray(v * 3, v * 3 + 3), t = [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]];
      const cos = (g[0] * t[0] + g[1] * t[1] + g[2] * t[2]) / (Math.hypot(...g) * Math.hypot(...t) || 1);
      const [g0, g1] = foldFlat(...g), [t0, t1] = foldFlat(...t);
      lanes.n0.push(cos > NEAR ? 0 : t0 - g0 & 255); lanes.n1.push(cos > NEAR ? 0 : t1 - g1 & 255);

      const [r, green, b] = m.col.subarray(i * 3, i * 3 + 3), tail = same[v] ? 'Same' : '';
      const was = v ? m.col.subarray(order[kin[v]] * 3, order[kin[v]] * 3 + 3) : [0, 0, 0];
      lanes['g' + tail].push(green - was[1] & 255);
      lanes['r' + tail].push(r - alike(green, was[1], was[0]) & 255);
      lanes['b' + tail].push(b - alike(green, was[1], was[2]) & 255);

      if (plain) return;
      const u = m.uv[i * 2], w = m.uv[i * 2 + 1], P = at.subarray(v * 3, v * 3 + 3);
      const way = [[P[1], 1 - P[2]], [P[0], 1 - P[2]], [P[0], 1 - P[1]]].findIndex(f => Math.abs(f[0] - u) < 1 / grid && Math.abs(f[1] - w) < 1 / grid);
      lanes.way.push(way < 0 ? 3 : way);
      if (way < 0) {
        const near = kin[v] * 2;
        uv[v * 2] = Math.round(u * uvGrid) / uvGrid; uv[v * 2 + 1] = Math.round(w * uvGrid) / uvGrid;
        wide('u', Math.round(u * uvGrid) - (v ? Math.round(uv[near] * uvGrid) : 0));
        wide('v', Math.round(w * uvGrid) - (v ? Math.round(uv[near + 1] * uvGrid) : 0));
      } else { uv[v * 2] = way ? P[0] : P[1]; uv[v * 2 + 1] = 1 - P[way < 2 ? 2 : 1]; }
    });
    head.pieces[name] = [verts, placed.size, tris];
    if (plain) head.pieces[name].push(Math.abs(m.uv[0]) + Math.abs(m.uv[1]) < 1e-5 ? null : [m.uv[0], m.uv[1]]);
    kept[name] = { order, index };
  }

  head.lanes = LANES.map(k => lanes[k].length);
  const bytes = Buffer.concat(LANES.map(k => Buffer.from(lanes[k])));
  prove(pieces, kept, unsqueeze(bytes, JSON.parse(JSON.stringify(head))), grid, uvGrid);
  // Each lane by itself, for they have little in common, and with the block size that suits it.
  const small = LANES.map(k => [7, 8, 9].map(memLevel => deflateRawSync(Buffer.from(lanes[k]), { level: 9, memLevel })).sort((a, b) => a.length - b.length)[0]);
  return { ...head, squeezed: small.map(b => b.length), text: textOf(Buffer.concat(small)) };
}

/** Unpack it again and look. A model that comes back wrong should stop here and not in the game. */
function prove(pieces, kept, back, grid, uvGrid) {
  for (const [name, m] of Object.entries(pieces)) {
    const { order, index } = kept[name], got = back[name];
    const wrong = what => { throw new Error(`${name}: the ${what} did not survive being packed`); };
    index.forEach((v, k) => { if (got.index[k] !== v) wrong('triangles'); });
    order.forEach((i, v) => {
      let dot = 0;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(got.position[v * 3 + k] - m.pos[i * 3 + k]) > 0.5001 / grid) wrong('shape');
        if (Math.round(Math.sqrt(got.color[v * 3 + k]) * 255) !== m.col[i * 3 + k]) wrong('colour');
        dot += got.normal[v * 3 + k] / 127 * m.nor[i * 3 + k];
      }
      if (dot / Math.hypot(...got.normal.subarray(v * 3, v * 3 + 3)) * 127 < NEARLY) wrong('normals');
      for (let k = 0; k < 2 && got.uv; k++) if (Math.abs(got.uv[v * 2 + k] - m.uv[i * 2 + k]) > 1.001 / Math.min(grid, uvGrid)) wrong('grain');
    });
  }
}
