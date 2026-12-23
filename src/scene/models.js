/**
 * The models, unpacked.
 *
 * They are built in Blender by the scripts in models/, and arrive here as
 * text in src/models/packed.js: see models/build.mjs for why, and
 * models/unsqueeze.js for how. Unpacking is done at once and with nothing to
 * wait for, so it works from a double clicked file and in the test harness
 * alike. The browser's own way of inflating is no use here: it makes you wait.
 */

import { BufferAttribute, BufferGeometry } from 'three';
// Named by its path, because the pages opened without building know three by one name only.
import { inflateSync } from '../../node_modules/three/examples/jsm/libs/fflate.module.js';
import { PACKED } from '../models/packed.js';
import { bytesOf, unsqueeze } from '../models/unsqueeze.js';

const shelf = {};

/** Every piece of one model. They are packed together, so they come together. */
function unpack(model) {
  const m = PACKED[model], sum = list => list.reduce((a, b) => a + b, 0);
  const small = bytesOf(m.text, sum(m.squeezed)), full = new Uint8Array(sum(m.lanes));
  let from = 0, to = 0;
  m.lanes.forEach((n, i) => {
    if (n) inflateSync(small.subarray(from, from + m.squeezed[i]), { out: full.subarray(to, to + n) });
    from += m.squeezed[i]; to += n;
  });
  const pieces = unsqueeze(full, m);
  for (const name in pieces) {
    const p = pieces[name], g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p.position, 3));
    g.setAttribute('normal', new BufferAttribute(p.normal, 3, true));
    g.setAttribute('color', new BufferAttribute(p.color, 3));
    if (p.uv) g.setAttribute('uv', new BufferAttribute(p.uv, 2));
    g.setIndex(new BufferAttribute(p.index, 1));
    g.computeBoundingSphere();
    shelf[model + '/' + name] = g;
  }
}

/**
 * One piece of a model. Its model is unpacked the first time, and shared after that.
 * @param {string} model the .glb it is in
 * @param {string} piece "node.material", as it is named in Blender
 * @returns {BufferGeometry}
 */
export function modelPiece(model, piece) {
  const key = model + '/' + piece;
  if (!shelf[key] && PACKED[model]) unpack(model);
  if (!shelf[key]) throw new Error('models: there is no ' + key + '. Run npm run models.');
  return shelf[key];
}
