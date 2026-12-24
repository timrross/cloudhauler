/**
 * Puts the seven stations together out of one model's parts.
 *
 * models/station.py builds a dock in about forty parts, and STATION_LOOKS in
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

/** Parts whose light breathes with the ring's lamps, and those that keep their own colour. */
const BREATHES = /^(lamps|berthLights|craneLight[SP])$/, SIGNAL = /^(berthLights|craneLight[SP])$/;
const RIGHT = Math.PI / 180;

/** The middle of each part that is ever turned or moved: `at` puts this spot there. */
const MIDDLE = {
  bagS: [12, 22, 0], bagP: [-12, 22, 0], lettersS: [12, 22, 0], lettersP: [-12, 22, 0],
  craneS: [26.93, 1.2, 1.88], craneLightS: [26.93, 1.2, 1.88], craneP: [-25.82, 1.2, -7.89], craneLightP: [-25.82, 1.2, -7.89],
  tanks: [13.1, 1.2, 0], shed: [-12.15, 1.2, 0], wingS: [13.1, 1.2, 0], wingP: [-13.1, 1.2, 0],
  mast: [0, 17.7, 0], spar: [0, 17.7, 0], flagS: [2.2, 20.57, 0], flagP: [-2.2, 20.5, 0], cabin: [0, 14.1, 0], hopper: [0, -9.4, 0]
};

/* ---------- which pot each corner was painted from ---------- */

/** The colours in models/station.py that a station may have its own of. */
const POTS = {
  oxblood: 0x98382a, cream: 0xe4d3a8, copper: 0x5d8f7e, wood: 0x8a6238, dark: 0x2b3438, steel: 0x586a70,
  brass: 0xd8ab3c, cloth: 0xc29650, cloth2: 0xe6d7b0, rope: 0x8d7b58
};
const COAT = ['oxblood', 'cream', 'copper', 'wood', 'dark', 'steel'], FLAG = ['oxblood', 'cloth2', 'copper'];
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

/** Half the length of a bag, and how many strips of cloth go round it. As models/station.py has them. */
const HALF = DOCK.bagRadius * 1.7, GORES = 18;

/**
 * Which of a bag's colours is at a spot on it. `along` is 0 at the nose to 1
 * at the tail and `strip` is which of the eighteen strips, from starboard, up.
 */
const SEWN = {
  bands: (along, strip, n) => (along > 0.28 && along < 0.72 ? 1 : 0) % n,
  hoops: (along, strip, n) => (along > 0.19 && along < 0.41 || along > 0.59 && along < 0.81 ? 1 : 0) % n,
  strips: (along, strip, n) => strip % n,
  wedges: (along, strip, n) => Math.floor(strip / 3) % n,
  patches: (along, strip, n) => ((strip * 7 + Math.floor(along * 9) * 5) % 11 > 7 ? 1 : 0) % n
};

/* ---------- laying the parts out ---------- */

const _p = new Vector3(), _n = new Vector3(), _q = new Quaternion(), _e = new Euler(), _c = new Color(), _m3 = new Matrix3();

/** Where one entry of a look puts a part. */
function placing(part, how) {
  const mid = how.about || MIDDLE[part] || [0, 0, 0], at = how.at || mid, size = how.size || 1;
  const s = Array.isArray(size) ? size : [size, size, size];
  _q.setFromEuler(_e.set((how.nod || 0) * RIGHT, (how.turn || 0) * RIGHT, (how.lean || 0) * RIGHT, 'ZYX'));
  return new Matrix4().compose(new Vector3(at[0], at[1], at[2]), _q, new Vector3(s[0], s[1], s[2]))
    .multiply(new Matrix4().makeTranslation(-mid[0], -mid[1], -mid[2]));
}

/** Every part of a station and where it stands: [part, matrix, how]. */
function partsOf(look) {
  const out = [];
  for (const [names, how = {}] of look.parts) {
    for (const part of names.split(' ')) out.push([part, placing(part, how), how]);
  }
  return out;
}

/** One part's piece in one material, or null if it has nothing of that. */
function piece(part, mat) {
  const k = part + '.' + mat;
  return PACKED.station.pieces[k] ? modelPiece('station', k) : null;
}

/** What is too small to be seen from a long way off. */
const SMALL = /^(folk|folkUp|posts|fenders|berth|waiting|stairs|signals|craneLight[SP]|berthLights|spar|(ring|yard|wing[SP]|house|mast)\.brass|(ring|flues|engine)\.canvas)/;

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

/**
 * One station's worth of one material, as a single shape.
 * @param {string} name a station
 * @param {string} made one of MADE_OF
 * @param {boolean} [far] leave out what is too small to see from a long way off
 * @returns {BufferGeometry}
 */
export function layOut(name, made, far) {
  const look = STATION_LOOKS[name], mat = made === 'lamps' ? 'glow' : made;
  const list = [];
  let corners = 0, ends = 0;
  for (const [part, m, how] of partsOf(look)) {
    if (mat === 'glow' && BREATHES.test(part) !== (made === 'lamps')) continue;
    const g = piece(part, mat);
    if (!g || (far && SMALL.test(part + '.' + mat))) continue;
    list.push([part, m, how, g]);
    corners += g.attributes.position.count; ends += g.index.count;
  }
  const bars = made === 'iron' ? (look.bars || []).map(b => barOf(b)) : [];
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
    const bag = part.startsWith('bag'), names = mat === 'coat' ? COAT : mat === 'canvas' ? FLAG : null;
    const lit = mat === 'glow' && !SIGNAL.test(part), other = part === 'lamps' && look.lamps.two !== undefined && new Color(look.lamps.two);
    const one = lit && new Color(part === 'mast' ? look.beacon.lamp || 0xc8ffe2 : made === 'lamps' ? look.lamps.col : look.windows);
    const goods = (part === 'goods' || part === 'waiting') && mat === 'coat';
    const match = names && !(mat === 'canvas' && !part.startsWith('flag')) ? matchPaint(part + '.' + mat, C, names) : null;
    const cloth = bag && mat === 'canvas' && (how.bag || look.bag);
    const cloths = cloth && cloth.col.map(c => new Color(c)), sew = cloth && SEWN[cloth.sewn];
    const wash = mat === 'brass' ? [paint.brass, pot.brass] : mat === 'iron' ? [paint.steel, pot.steel] : null;
    const letters = part.startsWith('letters') && new Color(look.letters === undefined ? POTS.oxblood : look.letters);
    const midX = MIDDLE[part] ? MIDDLE[part][0] : 0;

    for (let i = 0; i < n; i++) {
      const i3 = i * 3, o = (v + i) * 3, x = P[i3], y = P[i3 + 1], z = P[i3 + 2];
      pos[o] = M[0] * x + M[4] * y + M[8] * z + M[12];
      pos[o + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
      pos[o + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
      const a = N[i3], b = N[i3 + 1], c = N[i3 + 2];
      const nx = K[0] * a + K[3] * b + K[6] * c, ny = K[1] * a + K[4] * b + K[7] * c, nz = K[2] * a + K[5] * b + K[8] * c;
      const l = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      nor[o] = nx * l; nor[o + 1] = ny * l; nor[o + 2] = nz * l;

      let r = C[i3], gr = C[i3 + 1], bl = C[i3 + 2];
      if (cloth) {
        const strip = Math.floor(((Math.atan2((y - DOCK.bagY) / 0.72, x - midX) / (Math.PI * 2) + 1) % 1) * GORES + 0.02);
        const to = cloths[sew(0.5 - z / 2 / HALF, strip % GORES, cloths.length)];
        // Against the middle of the two cloths it was sewn from. The dirt and the folds are what is over.
        const k = Math.min(1.25, (r * 0.3 + gr * 0.59 + bl * 0.11) / (r > gr * 3.5 ? bright(pot.oxblood) : 0.34));
        r = to.r * k; gr = to.g * k; bl = to.b * k;
      } else if (letters) {
        const k = (r * 0.3 + gr * 0.59 + bl * 0.11) / bright(pot.oxblood);
        r = letters.r * k; gr = letters.g * k; bl = letters.b * k;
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
        const lamp = other && Math.round((Math.atan2(z, x) / Math.PI / 2 + 1) * DOCK.lampCount) % 2 ? other : one;
        const k = Math.max(r, gr, bl), pale = Math.min(1, bl / (r + 1e-4));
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
    const c = paint.bar = new Color(look.barCol === undefined ? 0x84979b : look.barCol), n = b.at.length / 3;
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
    if (part === 'lamps') {
      for (let i = 0; i < DOCK.lampCount; i++) {
        const a = i / DOCK.lampCount * Math.PI * 2, r = DOCK.ringRadius + DOCK.lampOut;
        const hex = L.two !== undefined && i % 2 ? L.two : L.col;
        put(_p.set(Math.cos(a) * r, DOCK.lampY, Math.sin(a) * r).applyMatrix4(m), hex, 0.8 * (L.k || 1), L.size || 1);
      }
    } else if (SIGNAL.test(part)) {
      for (const q of DOCK.signals) {
        if (q.post ? part !== 'berthLights' : part !== (q.x > 0 ? 'craneLightS' : 'craneLightP')) continue;
        put(_p.set(q.x, q.y, q.z).applyMatrix4(m), q.col, 0.55, 1);
      }
    }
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
