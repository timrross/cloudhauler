/**
 * Puts the seven stations together out of one model's parts.
 *
 * models/station.py builds a kit of about fifty parts, and STATION_LOOKS in
 * data.js says, station by station, which of them there are, where each one
 * stands, how big, and in whose paint. What comes out of here is one shape for
 * each thing a dock is made of, whichever station it is, so all seven cost
 * the same number of things to draw as the one there used to be.
 *
 * THE PAINT IS WORKED OUT FROM THE PAINT. The model arrives painted, shaded
 * and weathered, corner by corner. So each corner is matched to the pot it was
 * painted from, and is given another pot's colour with the same shade and dirt
 * on it. Nothing extra is carried in the file for that.
 *
 * Nothing here needs a graphics card, so the trials can measure every station.
 */

import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Euler, Quaternion, Sphere, Vector3 } from 'three';
import { DOCK, STATION_LOOKS } from '../data.js';
import { modelPiece } from './models.js';
import { PACKED } from '../models/packed.js';

/** What a dock is drawn as, one mesh to each. 'lamps' is what breathes. */
export const MADE_OF = ['canvas', 'coat', 'brass', 'iron', 'glow', 'lamps'];

/** The signals, which keep their own colour. */
const SIGNAL = 'berthLights';
const RIGHT = Math.PI / 180;

/* ---------- which pot each corner was painted from ---------- */

/** The colours in models/station.py that a station may have its own of. */
const POTS = {
  oxblood: 0x8f3128, cream: 0xdcc89c, copper: 0x54786c, wood: 0x86603a, dark: 0x2c2623, steel: 0x74604f,
  brass: 0xd0a044, cloth: 0xe2d0a6, cloth2: 0xe6d7b0, rope: 0x8d7b58
};
const COAT = ['oxblood', 'cream', 'copper', 'wood', 'dark', 'steel'], FLAG = ['oxblood', 'cloth2'];
const pot = {};
for (const k in POTS) pot[k] = new Color(POTS[k]);
const bright = c => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;

/** For each piece: which pot, corner by corner, and how light or dark a coat of it. Worked out once. */
const matched = {};

function matchPaint(key, colour, names) {
  if (matched[key]) return matched[key];
  const n = colour.length / 3, which = new Uint8Array(n), shade = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = colour[i * 3], g = colour[i * 3 + 1], b = colour[i * 3 + 2], sum = r + g + b + 1e-5;
    let best = 1e9;
    for (let k = 0; k < names.length; k++) {
      const p = pot[names[k]], all = p.r + p.g + p.b;
      // By its hue first, and between two alike by which is nearer as light.
      const off = Math.abs(r / sum - p.r / all) + Math.abs(g / sum - p.g / all) + Math.abs(b / sum - p.b / all)
        + 0.08 * Math.abs(Math.log((sum + 0.01) / (all + 0.01)));
      if (off < best) { best = off; which[i] = k; }
    }
    shade[i] = (r * 0.3 + g * 0.59 + b * 0.11) / bright(pot[names[which[i]]]);
  }
  return matched[key] = { names, which, shade };
}

/* ---------- the balloons ---------- */

/**
 * Which of a bag's dyes a square of its cloth is: `row` is how far down from
 * the crown, a row of DOCK.bagRows, and `gore` which strip going round. Rows
 * 2, 4 and 7 are narrow, and are where a band goes. She comes in from below
 * and a long way off, so the dye has to go on in big pieces, and low. What each square is like
 * besides, new or old, clean or sooty, is in the model.
 */
const DYED = {
  belt: row => row === 4 ? 1 : 0,
  dipped: row => row > 4 || row === 2 ? 1 : 0,
  stripes: (row, gore) => row === 4 ? 2 : row > 8 ? 1 : (gore >> 1) % 2,
  crown: row => row < 2 || row === 7 || row > 9 ? 1 : 0,
  strips: (row, gore) => gore % 2,
  patches: (row, gore) => row === 4 || (gore * 7 + row * 5) % 11 > 7 ? 1 : 0,
  hazard: (row, gore) => row > 3 && row < 9 ? 1 + ((gore + (row > 5)) >> 1) % 2 : 0
};

/** For each corner of a bag, its row times sixty four and its strip. Worked out once. */
let squares = null;

/**
 * Every square of cloth is a piece of its own, so a corner is in the square
 * that the middle of its faces is in, and there is no doubt at a seam.
 */
function squaresOf(g) {
  if (squares) return squares;
  const P = g.attributes.position.array, I = g.index.array, n = P.length / 3, mid = new Float32Array(n * 4);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) {
    const v = I[t + k] * 4, w = I[t + q] * 3;
    mid[v] += P[w]; mid[v + 1] += P[w + 1]; mid[v + 2] += P[w + 2]; mid[v + 3]++;
  }
  squares = new Uint16Array(n);
  for (let v = 0; v < n; v++) {
    const x = mid[v * 4], y = mid[v * 4 + 1], z = mid[v * 4 + 2], down = Math.atan2(Math.hypot(x, z), y) / RIGHT;
    let row = 0;
    while (row < DOCK.bagRows.length - 2 && down > DOCK.bagRows[row + 1]) row++;
    squares[v] = row * 64 + Math.floor((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1 * DOCK.bagGores);
  }
  return squares;
}

/* ---------- laying the parts out ---------- */

const _p = new Vector3(), _n = new Vector3(), _q = new Quaternion(), _e = new Euler(), _c = new Color(), _m3 = new Matrix3();

/** Where one entry of a look puts a part. */
function placing(how) {
  const at = how.at || [0, 0, 0], size = how.size || 1, s = Array.isArray(size) ? size : [size, size, size];
  _q.setFromEuler(_e.set((how.nod || 0) * RIGHT, (how.turn || 0) * RIGHT, (how.lean || 0) * RIGHT, 'ZYX'));
  return new Matrix4().compose(new Vector3(at[0], at[1], at[2]), _q, new Vector3(s[0], s[1], s[2]));
}

/** Every part of a station and where it stands: [part, matrix, how]. */
function partsOf(look) {
  const out = [];
  for (const [names, how = {}] of look.parts) {
    for (const part of names.split(' ')) out.push([part, placing(how), how]);
  }
  return out;
}

/** What a balloon is made of, all of which gives where another is pressed on it. */
const SOFT = /^(balloon|rig|net|swags)$/;

/**
 * Where each balloon is pressed on by another: from the one `how` to a list of
 * flat places, each the way out to the other and how far along it the cloth can
 * go. Two in contact share one flat place half way, so there is no daylight
 * between them and neither goes into the other.
 */
function pressed(look) {
  const bags = look.parts.filter(p => p[0].startsWith('balloon')).map(p => ({ how: p[1], at: new Vector3(...p[1].at), r: p[1].size * DOCK.bagRadius }));
  const flats = new Map();
  for (const a of bags) for (const b of bags) {
    const apart = a.at.distanceTo(b.at);
    if (a === b || apart >= a.r + b.r) continue;
    if (!flats.has(a.how)) flats.set(a.how, []);
    flats.get(a.how).push({ at: a.at, near: a.r * 1.2, out: b.at.clone().sub(a.at).divideScalar(apart), far: (apart * apart + a.r * a.r - b.r * b.r) / (2 * apart) - 0.02 });
  }
  return flats;
}

/** One part's piece in one material, or null if it has nothing of that. */
function piece(part, mat) {
  const k = part + '.' + mat;
  return PACKED.station.pieces[k] ? modelPiece('station', k) : null;
}

/** What is too small to be seen from a long way off. */
const SMALL = /^(folk|goods|hoses|berthLights|swags|(net|balloon|cabin|dome|shed|gable|vats|deck|pier|jetty|berth|block|tank)\.iron|(deck|pier|jetty|berth|tower|board|gable|stacks|crane|hook|turret|ring|cistern|headframe)\.brass|(pier|jetty|berth)\.canvas)/;

/** A round bar from one place to another, for what holds up a bag that has been moved. */
function barOf([a, b, r = 0.1], sides = 4) {
  const from = new Vector3(...a), to = new Vector3(...b), run = to.clone().sub(from).normalize();
  const x = Math.abs(run.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0), z = run.clone().cross(x).normalize();
  x.crossVectors(z, run);
  const at = [], nor = [], index = [];
  for (const end of [from, to]) {
    for (let i = 0; i < sides; i++) {
      const t = i / sides * Math.PI * 2;
      _n.copy(x).multiplyScalar(Math.cos(t)).addScaledVector(z, Math.sin(t));
      at.push(end.x + _n.x * r, end.y + _n.y * r, end.z + _n.z * r);
      nor.push(_n.x, _n.y, _n.z);
    }
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    index.push(i, j, j + sides, i, j + sides, i + sides);
  }
  return { at, nor, index };
}

/** Which of a part's lamps a corner is on. */
function nearestLamp(posts, x, y, z) {
  let best = 0, least = Infinity;
  for (let i = 0; i < posts.length; i++) {
    const d = (posts[i][0] - x) ** 2 + (posts[i][1] - y) ** 2 + (posts[i][2] - z) ** 2;
    if (d < least) { least = d; best = i; }
  }
  return best;
}

/**
 * One station's worth of one material, as a single shape.
 * @param {string} name a station
 * @param {string} made one of MADE_OF
 * @param {boolean} [far] leave out what is too small to see from a long way off
 * @param {boolean} [still] leave out what moves, which is drawn by itself: see `layMoving`
 * @returns {BufferGeometry}
 */
export function layOut(name, made, far, still) {
  const look = STATION_LOOKS[name];
  return lay(look, made, partsOf(look).filter(([part]) => !(still && DOCK.moves[part])), made === 'iron' ? look.bars : [], far);
}

/**
 * What moves about a station, each a shape in its own space and where that goes.
 * @param {string} name a station
 * @returns {{shape:BufferGeometry, at:Matrix4, how:{spin?:number, slide?:number, sway?:number}, rate:number}[]}
 */
export function layMoving(name) {
  const look = STATION_LOOKS[name], shapes = {};
  return partsOf(look).filter(([part]) => DOCK.moves[part]).map(([part, at, how]) => ({
    shape: shapes[part] = shapes[part] || lay(look, 'coat', [[part, new Matrix4(), {}]]), at, how: DOCK.moves[part], rate: how.rate || 1
  }));
}

/** Some parts of a look, in one material, as a single shape. */
function lay(look, made, parts, ties = [], far = false) {
  const mat = made === 'lamps' ? 'lamp' : made, flats = pressed(look);
  const list = [];
  let corners = 0, ends = 0;
  for (const [part, m, how] of parts) {
    const g = piece(part, mat);
    if (!g || (far && SMALL.test(part + '.' + mat))) continue;
    list.push([part, m, how, g]);
    corners += g.attributes.position.count; ends += g.index.count;
  }
  const bars = (ties || []).map(b => barOf(b));
  for (const b of bars) { corners += b.at.length / 3; ends += b.index.length; }

  const pos = new Float32Array(corners * 3), nor = new Int8Array(corners * 3), col = new Uint16Array(corners * 3);
  const uv = mat === 'canvas' || mat === 'coat' ? new Float32Array(corners * 2) : null;
  const index = corners > 65535 ? new Uint32Array(ends) : new Uint16Array(ends);
  const paint = {};
  let v = 0, e = 0;

  for (const [part, m, how, g] of list) {
    const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.color.array, n = P.length / 3;
    const flip = m.determinant() < 0;
    _m3.getNormalMatrix(m);
    const M = m.elements, K = _m3.elements;
    const own = { ...look.paint, ...how.paint };
    for (const k in POTS) (paint[k] = paint[k] || new Color()).set(own[k] === undefined ? POTS[k] : own[k]);

    // How to paint this one.
    const bag = part === 'balloon' && mat === 'canvas', names = mat === 'coat' ? COAT : mat === 'canvas' && part === 'flag' ? FLAG : null;
    const lit = (mat === 'glow' || mat === 'lamp') && part !== SIGNAL, posts = look.lamps.two !== undefined && mat === 'lamp' && DOCK.lampsOn[part];
    const one = lit && new Color(part === 'mast' ? look.beacon.lamp || 0xc8ffe2 : mat === 'lamp' ? look.lamps.col : how.windows || look.windows), two = posts && new Color(look.lamps.two);
    const goods = part === 'goods' && mat === 'coat';
    const match = names ? matchPaint(part + '.' + mat, C, names) : null;
    const cloth = bag && (how.bag || look.bag), square = cloth && squaresOf(g);
    const dyes = cloth && cloth.col.map(c => new Color(c)), dye = cloth && DYED[cloth.dyed];
    const flat = SOFT.test(part) && flats.get(how);
    const wash = mat === 'brass' ? [paint.brass, pot.brass] : mat === 'iron' ? [paint.steel, pot.steel] : null;

    for (let i = 0; i < n; i++) {
      const i3 = i * 3, o = (v + i) * 3, x = P[i3], y = P[i3 + 1], z = P[i3 + 2];
      pos[o] = M[0] * x + M[4] * y + M[8] * z + M[12];
      pos[o + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
      pos[o + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      if (flat) for (const f of flat) {
        _p.fromArray(pos, o).sub(f.at);
        const over = _p.dot(f.out) - f.far;
        if (over > 0 && _p.length() < f.near) _p.addScaledVector(f.out, -over).add(f.at).toArray(pos, o);
      }
      const a = N[i3], b = N[i3 + 1], c = N[i3 + 2];
      const nx = K[0] * a + K[3] * b + K[6] * c, ny = K[1] * a + K[4] * b + K[7] * c, nz = K[2] * a + K[5] * b + K[8] * c;
      const l = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      nor[o] = nx * l; nor[o + 1] = ny * l; nor[o + 2] = nz * l;

      let r = C[i3], gr = C[i3 + 1], bl = C[i3 + 2];
      if (cloth) {
        // By how far the dye is from plain cloth, so an old square is still an old one.
        const to = dyes[dye(square[i] >> 6, square[i] & 63, dyes.length)], was = pot.cloth;
        r *= to.r / was.r; gr *= to.g / was.g; bl *= to.b / was.b;
      } else if (match) {
        const which = match.names[match.which[i]];
        if (!goods || which === 'wood') {
          // By how much the pot has changed, so what was never quite that colour still is not.
          const to = paint[which], was = pot[which];
          r *= to.r / was.r; gr *= to.g / was.g; bl *= to.b / was.b;
        } else if (look.goods !== undefined) {
          _c.set(look.goods);
          const k = (r * 0.3 + gr * 0.59 + bl * 0.11) / 0.14;
          r = _c.r * k; gr = _c.g * k; bl = _c.b * k;
        }
      } else if (lit) {
        const lamp = posts && nearestLamp(posts, x, y, z) % 2 ? two : one;
        const k = Math.max(r, gr, bl), pale = Math.min(1, bl / (r + 1e-4)) * (mat === 'glow' ? 0.5 : 1);
        // The hottest part of a lamp is nearly white whatever its colour.
        r = k * (lamp.r + (1 - lamp.r) * pale * 0.35); gr = k * (lamp.g + (1 - lamp.g) * pale * 0.35); bl = k * (lamp.b + (1 - lamp.b) * pale * 0.35);
      } else if (wash) {
        r *= wash[0].r / wash[1].r; gr *= wash[0].g / wash[1].g; bl *= wash[0].b / wash[1].b;
      }
      col[o] = Math.min(1, r) * 65535; col[o + 1] = Math.min(1, gr) * 65535; col[o + 2] = Math.min(1, bl) * 65535;
    }
    if (uv && mat === 'canvas') uv.set(g.attributes.uv.array, v * 2);
    const I = g.index.array;
    for (let i = 0; i < I.length; i += 3) {
      index[e + i] = I[i] + v;
      index[e + i + 1] = I[i + (flip ? 2 : 1)] + v;
      index[e + i + 2] = I[i + (flip ? 1 : 2)] + v;
    }
    v += n; e += I.length;
  }

  for (const b of bars) {
    const c = paint.bar = new Color(look.barCol === undefined ? 0x5b4a3c : look.barCol), n = b.at.length / 3;
    pos.set(b.at, v * 3);
    for (let i = 0; i < n * 3; i++) nor[v * 3 + i] = b.nor[i] * 127;
    for (let i = 0; i < n; i++) col.set([c.r * 65535, c.g * 65535, c.b * 65535], (v + i) * 3);
    for (let i = 0; i < b.index.length; i++) index[e + i] = b.index[i] + v;
    v += n; e += b.index.length;
  }

  if (mat === 'coat') {
    // Coordinates for the grain on whatever is painted, from where each corner
    // is, because the model carries none: see `put` in models/station.py.
    // Leaned over on all three, so no wall and no floor has it drawn out into lines.
    for (let i = 0; i < corners; i++) {
      uv[i * 2] = (pos[i * 3] + pos[i * 3 + 2]) * 0.31;
      uv[i * 2 + 1] = pos[i * 3 + 1] * 0.31 + (pos[i * 3] - pos[i * 3 + 2]) * 0.07;
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3, true));
  g.setAttribute('color', new BufferAttribute(col, 3, true));
  if (uv) g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** The colour of the daylight, for paint that is not lit by it. */
const WARM = [1, 0.92, 0.8];

/**
 * A whole station as one shape, to be seen from a long way off. The light on
 * it is laid into the paint, near enough, because in that haze there is hardly
 * any to see. The fourth part of a corner's colour is 1 if it gives light.
 * @param {string} name a station
 * @returns {BufferGeometry}
 */
export function layFar(name) {
  const bits = MADE_OF.map(made => layOut(name, made, true)), sign = STATION_LOOKS[name].sign;
  let corners = 8, ends = 12;
  for (const g of bits) { corners += g.attributes.position.count; ends += g.index.count; }
  const pos = new Float32Array(corners * 3), col = new Uint16Array(corners * 4), index = corners > 65535 ? new Uint32Array(ends) : new Uint16Array(ends);
  let v = 0, e = 0;
  bits.forEach((g, k) => {
    const lit = k > 3, C = g.attributes.color.array, N = g.attributes.normal.array, n = g.attributes.position.count;
    pos.set(g.attributes.position.array, v * 3);
    for (let i = 0; i < n; i++) {
      // The sky above, and the front of it always in its own shade. All warm.
      const light = lit ? 1 : 0.5 + 0.3 * N[i * 3 + 1] / 127;
      for (let c = 0; c < 3; c++) col[(v + i) * 4 + c] = C[i * 3 + c] * light * (lit ? 1 : WARM[c]);
      col[(v + i) * 4 + 3] = lit ? 65535 : 0;
    }
    for (let i = 0; i < g.index.count; i++) index[e + i] = g.index.array[i] + v;
    v += n; e += g.index.count;
  });
  // The name board is a picture, up close. From here it is a dark plate with a
  // band across it about as bright as the letters are.
  [[sign.back, 0.5, 1, 1, 0], [sign.name, 0.6, 0.84, 0.36, 0.3]].forEach(([hex, k, wide, tall, z], q) => {
    const c = new Color(hex).multiplyScalar(k), w = DOCK.boardWidth / 2 * wide, h = DOCK.boardHeight / 2 * tall;
    [[-w, -h], [w, -h], [w, h], [-w, h]].forEach(([x, y], i) => {
      pos.set([x, DOCK.boardY + y, DOCK.boardZ + z], (v + i) * 3);
      col.set([c.r * 65535, c.g * 65535, c.b * 65535, 65535], (v + i) * 4);
    });
    index.set([v, v + 1, v + 2, v, v + 2, v + 3], e + q * 6);
    v += 4;
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 4, true));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * The glow round every lamp, signal and beacon of a station, and whatever
 * comes off it: steam, smoke, dust. One set of points, so one thing to draw.
 *
 * `puff` is how far through its life it starts, how fast that goes, how big it
 * gets, and how solid it is. A lamp is all noughts but for the third, which is
 * how big its glow is against DOCK.lampGlow. `drift` is where it is blown to.
 *
 * Two more are only seen from far off, and have less than nothing for the
 * fourth: -1 the glow of the whole place, and -2 the beacon's flash, which has
 * how fast the beacon turns, and how much of it never goes out, for its drift.
 * @param {string} name a station
 * @param {boolean} [still] the player has asked for less movement
 * @returns {BufferGeometry}
 */
export function layLights(name, still) {
  const look = STATION_LOOKS[name], at = [], col = [], puff = [], drift = [], c = new Color();
  const put = (p, hex, k, size) => {
    at.push(p.x, p.y, p.z); c.set(hex).multiplyScalar(k); col.push(c.r, c.g, c.b);
    puff.push(0, 0, size, 0); drift.push(0, 0, 0);
  };
  const L = look.lamps;
  for (const [part, m] of partsOf(look)) {
    (DOCK.lampsOn[part] || []).forEach((p, i) => {
      put(_p.set(...p).applyMatrix4(m), L.two !== undefined && i % 2 ? L.two : L.col, 0.6 * (L.k || 1), (L.size || 1) * (p[1] < 0 ? 1.25 : 0.9));
    });
    if (part === SIGNAL) for (const q of DOCK.signals) put(_p.set(q.x, q.y, q.z), q.col, 0.7, 1.4);
  }
  put(_p.set(...look.beacon.at), look.beacon.col, 1, look.beacon.size || 1);
  for (const q of look.glows || []) put(_p.set(q[0], q[1], q[2]), q[3], q[5] || 0.6, q[4] || 1);
  for (const s of look.smoke || []) {
    for (let i = 0; i < s.n; i++) {
      // Not quite evenly, or it comes out in a row of beads.
      const odd = (i * 0.618034) % 1 - 0.5;
      at.push(s.at[0] + odd * 0.6, s.at[1], s.at[2] + odd * 0.4);
      c.set(s.col); col.push(c.r, c.g, c.b);
      puff.push((i + odd * 0.6 + 1) / s.n % 1, s.rate, s.size * (1 + odd * 0.5), s.solid);
      drift.push(s.drift[0] * (1 + odd * 0.35), s.drift[1] * (1 - odd * 0.25), s.drift[2] + odd * 4);
    }
  }
  const F = DOCK.far;
  // Behind it, as it always faces her, so the shape is dark against its own glow.
  put(_p.set(0, 6, -32), look.halo, F.glow, F.glowSize); puff[puff.length - 1] = -1;
  put(_p.set(...look.beacon.at), look.beacon.col, 1, F.flash); puff[puff.length - 1] = -2;
  drift.splice(-3, 3, look.beacon.rate, still ? 0.7 : 0.3, 0);

  const g = new BufferGeometry();
  const attr = (k, list, n) => g.setAttribute(k, new BufferAttribute(new Float32Array(list), n));
  attr('position', at, 3); attr('color', col, 3); attr('puff', puff, 4); attr('drift', drift, 3);
  // They are blown about on the card, where nothing here can see how far.
  g.boundingSphere = new Sphere(new Vector3(0, 8, 0), 75);
  return g;
}
