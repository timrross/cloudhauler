/**
 * The models, unpacked.
 *
 * They are built in Blender by the scripts in models/, and arrive here as
 * text in src/models/packed.js: see models/build.mjs for why. Unpacking is
 * plain arithmetic, done at once and with nothing to wait for, so it works
 * from a double clicked file and in the test harness alike.
 */

import { BufferAttribute, BufferGeometry } from 'three';
import { PACKED } from '../models/packed.js';

function bytesOf(text) {
  const raw = atob(text), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}

function unpack(m) {
  const g = new BufferGeometry();
  const p = new Int16Array(bytesOf(m.p)), pos = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) pos[i] = p[i] / 32767 * m.reach;
  const c = new Uint8Array(bytesOf(m.c)), col = new Float32Array(c.length);
  for (let i = 0; i < c.length; i++) col[i] = (c[i] / 255) ** 2;
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(new Int8Array(bytesOf(m.q)), 3, true));
  g.setAttribute('color', new BufferAttribute(col, 3));
  // Only what wears a grain has coordinates for one.
  if (m.t) {
    const t = new Int16Array(bytesOf(m.t)), uv = new Float32Array(t.length);
    for (let i = 0; i < t.length; i++) uv[i] = t[i] / 32767 * m.far;
    g.setAttribute('uv', new BufferAttribute(uv, 2));
  }
  g.setIndex(new BufferAttribute(new Uint16Array(bytesOf(m.i)), 1));
  g.computeBoundingSphere();
  return g;
}

const shelf = {};

/**
 * One piece of a model. Unpacked the first time and shared after that.
 * @param {string} model the .glb it is in
 * @param {string} piece "node.material", as it is named in Blender
 * @returns {BufferGeometry}
 */
export function modelPiece(model, piece) {
  const key = model + '/' + piece;
  if (!shelf[key]) {
    const m = PACKED[model] && PACKED[model][piece];
    if (!m) throw new Error('models: there is no ' + key + '. Run npm run models.');
    shelf[key] = unpack(m);
  }
  return shelf[key];
}
