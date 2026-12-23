/**
 * Takes the models back out of what models/squeeze.mjs did to them.
 *
 * WHAT IS LEFT OUT, AND WORKED OUT AGAIN HERE. Triangles are stored in an
 * order where nearly every one hangs off an edge of one just drawn, so a
 * triangle is usually one small number. Each new corner is guessed by folding
 * the triangle before it over that edge, a normal from the triangles that meet
 * at it, a colour from a neighbour, a texture coordinate from the position it
 * was laid on by. Only how far out the guess was is stored. Those are mostly
 * noughts, and each kind is kept together in a lane of its own, which is what
 * makes them squeeze.
 *
 * The packer must guess exactly what this guesses, to the last bit and in
 * every browser. So there is no sin, cos or acos here, which a browser may
 * round as it likes. Adding, multiplying and Math.sqrt it may not.
 *
 * No three in here, so models/build.mjs can use it with nothing built yet.
 */

/** One lane for each kind of number. Two bytes wide ones are kept as lows, then highs. */
export const LANES = ['edge', 'third', 'farLo', 'farHi', 'corner', 'tip', 'xLo', 'yLo', 'zLo', 'xHi', 'yHi', 'zHi',
  'n0', 'n1', 'g', 'r', 'b', 'gSame', 'rSame', 'bSame', 'way', 'uLo', 'vLo', 'uHi', 'vHi'];

/** How many edges, and how many places, are remembered. After them a code for "none of these". */
export const EDGES = 16, RECENT = 32;

/** Steps in half of the flat map the normals are kept on. Even, so that 45 degrees falls on a step. */
export const FOLD = 126;

/** Everything a quote, a backslash or a tag could upset is missing. */
export const LETTERS = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter(c => c !== '<' && c !== '\\').join('') + '!';

/** Text to bytes, thirteen or fourteen bits to every two letters. This is basE91. */
export function bytesOf(text, length) {
  const value = new Uint8Array(128), out = new Uint8Array(length);
  for (let i = 0; i < 91; i++) value[LETTERS.charCodeAt(i)] = i;
  let held = 0, bits = 0, at = 0;
  for (let i = 0; i < text.length; i += 2) {
    const v = value[text.charCodeAt(i)] + value[text.charCodeAt(i + 1)] * 91;
    held |= v << bits;
    bits += (v & 8191) > 88 ? 13 : 14;
    // Whatever is past the end is only padding, and a typed array ignores it.
    for (; bits > 7; bits -= 8) { out[at++] = held; held >>>= 8; }
  }
  return out;
}

/** The angle whose cosine is x, near enough to weigh a corner by. */
function angleOf(x) {
  const a = Math.min(1, Math.abs(x));
  const r = (((-0.0187293 * a + 0.0742610) * a - 0.2121144) * a + 1.5707288) * Math.sqrt(1 - a);
  return x < 0 ? 3.14159265 - r : r;
}

/**
 * What the normals would be if every corner were as smooth as its triangles
 * allow: each triangle's own, weighed by the angle it fills there.
 * @param {ArrayLike<number>} pos three to a corner, in any unit
 */
export function guessNormals(pos, index, verts) {
  const out = new Float64Array(verts * 3);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    let ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    let vx = pos[c] - pos[b], vy = pos[c + 1] - pos[b + 1], vz = pos[c + 2] - pos[b + 2];
    let wx = pos[a] - pos[c], wy = pos[a + 1] - pos[c + 1], wz = pos[a + 2] - pos[c + 2];
    let l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1; ux /= l; uy /= l; uz /= l;
    l = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1; vx /= l; vy /= l; vz /= l;
    l = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1; wx /= l; wy /= l; wz /= l;
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    l = Math.sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l;
    const A = angleOf(-(ux * wx + uy * wy + uz * wz)), B = angleOf(-(vx * ux + vy * uy + vz * uz)), C = angleOf(-(wx * vx + wy * vy + wz * vz));
    out[a] += x * A; out[a + 1] += y * A; out[a + 2] += z * A;
    out[b] += x * B; out[b + 1] += y * B; out[b + 2] += z * B;
    out[c] += x * C; out[c + 1] += y * C; out[c + 2] += z * C;
  }
  return out;
}

const flat = new Float64Array(2);
/** A direction as a spot on a square: a ball pressed into eight sides and those folded flat. */
export function foldFlat(x, y, z) {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = y / l;
  if (z < 0) {
    const was = u;
    u = (1 - Math.abs(v)) * (u < 0 ? -1 : 1);
    v = (1 - Math.abs(was)) * (v < 0 ? -1 : 1);
  }
  flat[0] = Math.round(u * FOLD); flat[1] = Math.round(v * FOLD);
  return flat;
}

/** Its colour if it is the same paint as a neighbour, lit as much more or less as its green is. */
export const alike = (green, wasGreen, was) => wasGreen ? Math.min(255, Math.round(was * green / wasGreen)) : was;

/** Sign last, so that small numbers either way are small numbers. */
const signed = z => (z >>> 1) ^ -(z & 1);

/**
 * @param {Uint8Array} bytes inflated
 * @param {{grid: number, uvGrid: number, lanes: number[], pieces: object}} head
 *        a grid is how many steps there are to one unit. A piece is [corners,
 *        places, triangles], and then its one texture coordinate if it has one.
 * @returns {Object<string, {position: Float32Array, normal: Int8Array, color: Float32Array, uv: ?Float32Array, index: Uint16Array}>}
 */
export function unsqueeze(bytes, head) {
  const { grid, uvGrid } = head;
  // Where each lane has been read to.
  const L = {};
  let start = 0;
  LANES.forEach((k, i) => { L[k] = start; start += head.lanes[i]; });
  const light = new Float32Array(256);
  for (let i = 0; i < 256; i++) light[i] = (i / 255) ** 2;

  const out = {};
  for (const name in head.pieces) {
    const [verts, places, tris, only] = head.pieces[name];
    const at = new Int16Array(places * 3), index = new Uint16Array(tris * 3);
    const placeOf = new Uint16Array(verts);
    // The corners that share a place, last used first, as a chain.
    const top = new Int32Array(places).fill(-1), under = new Int32Array(verts).fill(-1);
    // The corner each is most likely to look like, and whether that is at the same place.
    const kin = new Int32Array(verts), same = new Uint8Array(verts);
    // The edges to hang a triangle off, newest first, as its two corners and the one
    // across from it. And the places last used. Plain numbers in one array each,
    // because a small object for every edge is three hundred thousand to clear up.
    const edges = new Int32Array((EDGES + 2) * 3), recent = new Int32Array(RECENT + 1);
    let v = 0, p = 0, open = 0;

    /** Which place comes next: a new one, near where three others say, or one there has been. */
    const place = (a, b, c) => {
      const code = bytes[L.third++];
      let q, was = RECENT;
      if (code === 0) {
        q = p++;
        at[q * 3] = at[a * 3] + at[b * 3] - at[c * 3] + signed(bytes[L.xLo++] | bytes[L.xHi++] << 8);
        at[q * 3 + 1] = at[a * 3 + 1] + at[b * 3 + 1] - at[c * 3 + 1] + signed(bytes[L.yLo++] | bytes[L.yHi++] << 8);
        at[q * 3 + 2] = at[a * 3 + 2] + at[b * 3 + 2] - at[c * 3 + 2] + signed(bytes[L.zLo++] | bytes[L.zHi++] << 8);
      } else if (code <= RECENT) q = recent[was = code - 1];
      else q = p - 1 - (bytes[L.farLo++] | bytes[L.farHi++] << 8);
      for (; was > 0; was--) recent[was] = recent[was - 1];
      return recent[0] = q;
    };

    /** Which of the corners at a place. `first` is the likely one, `near` a corner beside it. */
    const corner = (q, first, near, lane) => {
      const code = bytes[L[lane]++];
      if (code === 0) return first;
      if (code === 1) {
        same[v] = top[q] < 0 ? 0 : 1;
        kin[v] = top[q] < 0 ? near : top[q];
        placeOf[v] = q; under[v] = top[q]; top[q] = v;
        return v++;
      }
      let was = -1, is = top[q];
      for (let k = code - 2; ; was = is, is = under[is]) if (is !== first && k-- === 0) break;
      if (was >= 0) { under[was] = under[is]; under[is] = top[q]; top[q] = is; }
      return is;
    };

    for (let t = 0; t < tris * 3; t += 3) {
      const e = bytes[L.edge++];
      let a, b, q;
      if (e < EDGES) {
        const ea = edges[e * 3], eb = edges[e * 3 + 1], across = edges[e * 3 + 2];
        edges.copyWithin((e + 2) * 3, (e + 1) * 3, open * 3);
        edges.copyWithin(6, 0, e * 3);
        open++;
        a = corner(placeOf[ea], ea, eb, 'corner');
        b = corner(placeOf[eb], eb, ea, 'corner');
        q = place(placeOf[a], placeOf[b], placeOf[across]);
      } else {
        // Nothing to hang off. Start from wherever the last corner was.
        open = 2;
        const last = v ? placeOf[v - 1] : 0;
        q = place(last, last, last);
        a = corner(q, -1, Math.max(0, v - 1), 'corner');
        q = place(q, q, q);
        b = corner(q, -1, a, 'corner');
        q = place(q, q, q);
      }
      const c = corner(q, top[q], b, 'tip');
      index[t] = a; index[t + 1] = b; index[t + 2] = c;
      edges[0] = a; edges[1] = c; edges[2] = b;
      edges[3] = c; edges[4] = b; edges[5] = a;
      if (open > EDGES) open = EDGES;
    }

    const position = new Float32Array(verts * 3), normal = new Int8Array(verts * 3), color = new Float32Array(verts * 3);
    const uv = only === null ? null : new Float32Array(verts * 2), paint = new Uint8Array(verts * 3);
    for (let i = 0; i < verts; i++) for (let k = 0; k < 3; k++) position[i * 3 + k] = at[placeOf[i] * 3 + k] / grid;
    const guess = guessNormals(position, index, verts);
    for (let i = 0; i < verts; i++) {
      const i3 = i * 3, n0 = bytes[L.n0++], n1 = bytes[L.n1++];
      // A sliver has no way to face, and is folded flat as if it faced along z.
      let x = guess[i3], y = guess[i3 + 1], z = guess[i3 + 2] || (guess[i3] || guess[i3 + 1] ? 0 : 1);
      if (n0 | n1) {
        const f = foldFlat(x, y, z);
        x = (f[0] + n0 << 24 >> 24) / FOLD; y = (f[1] + n1 << 24 >> 24) / FOLD;
        z = 1 - Math.abs(x) - Math.abs(y);
        if (z < 0) { const was = x; x = (1 - Math.abs(y)) * (x < 0 ? -1 : 1); y = (1 - Math.abs(was)) * (y < 0 ? -1 : 1); }
      }
      const l = 127 / Math.sqrt(x * x + y * y + z * z);
      normal[i3] = Math.round(x * l); normal[i3 + 1] = Math.round(y * l); normal[i3 + 2] = Math.round(z * l);

      const near = kin[i] * 3, wasGreen = paint[near + 1];
      const green = paint[i3 + 1] = wasGreen + bytes[same[i] ? L.gSame++ : L.g++];
      paint[i3] = alike(green & 255, wasGreen, paint[near]) + bytes[same[i] ? L.rSame++ : L.r++];
      paint[i3 + 2] = alike(green & 255, wasGreen, paint[near + 2]) + bytes[same[i] ? L.bSame++ : L.b++];
      for (let k = i3; k < i3 + 3; k++) color[k] = light[paint[k]];

      if (only) { uv[i * 2] = only[0]; uv[i * 2 + 1] = only[1]; } else if (uv) {
        // Most are the position itself, looked at along one of the three axes.
        const way = bytes[L.way++];
        if (way < 3) {
          uv[i * 2] = position[i3 + (way ? 0 : 1)];
          uv[i * 2 + 1] = 1 - position[i3 + (way < 2 ? 2 : 1)];
        } else {
          uv[i * 2] = (Math.round(uv[kin[i] * 2] * uvGrid) + signed(bytes[L.uLo++] | bytes[L.uHi++] << 8) << 16 >> 16) / uvGrid;
          uv[i * 2 + 1] = (Math.round(uv[kin[i] * 2 + 1] * uvGrid) + signed(bytes[L.vLo++] | bytes[L.vHi++] << 8) << 16 >> 16) / uvGrid;
        }
      }
    }
    out[name] = { position, normal, color, uv, index };
  }
  return out;
}
