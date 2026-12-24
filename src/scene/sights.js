/**
 * How the things she meets on the way are drawn. See flight/sights.js for what
 * they are and what they do.
 *
 * NOTHING HERE IS NEW TO LOOK AT. A hauler is her own ship in another dock's
 * paint. A wreck is the same ship burnt black, with holes in the bag and no
 * lamps. A mother lode is a chunk of ore many times over. What tells one from
 * another far off is smoke, flares and glints, which are bursts like any other
 * (FX.bursts), and those are set off by the flight step.
 *
 * Everything is made once, handed out and handed back. The first of each is
 * made and drawn before she casts off (scene/warm.js), so meeting one costs
 * nothing.
 */

import * as THREE from 'three';
import { SIGHTS, SHIP, ORE_KEYS, WAYPOINT } from '../data.js';
import { scene, camera, world } from './setup.js';
import { viewBlend } from './camera.js';
import { dress } from './surface.js';
import { modelPiece } from './models.js';
import { rockGeos, rockMats } from './ore.js';
import { stingerShape } from './entities.js';

const DEG = Math.PI / 180;

/* ============================================================
   WHAT THEY ARE MADE OF
   ============================================================ */

/**
 * Hang a material in thinner air, and burn holes in it if it is asked to.
 * The holes are looked up in where on the bag a spot is, so they stay put.
 */
function hang(m, holed) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>',
      '#include <fog_vertex>\n#ifdef USE_FOG\n vFogDepth *= ' + SIGHTS.thin.toFixed(3) + ';\n#endif');
    if (!holed) return;
    shader.vertexShader = 'varying vec3 vBagAt;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBagAt = position;');
    shader.fragmentShader = 'varying vec3 vBagAt;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 q = vBagAt * vec3(0.62, 0.7, 0.42);
        float burn = sin(q.x + 1.7 * sin(q.z * 1.3)) + sin(q.y * 1.6 + 2.1 * sin(q.x * 0.9 + q.z)) + sin(q.z * 1.9 + 0.6);
        burn += 0.35 * sin(vBagAt.x * 4.1 + vBagAt.z * 3.3) + 0.25 * sin(vBagAt.y * 7.0 - vBagAt.z * 5.0);
        if (burn > 0.95) discard;
        // Charred at the edge of a hole, and black where she is seen into.
        diffuseColor.rgb *= mix(1.0, 0.18, smoothstep(0.25, 0.95, burn));
        if (!gl_FrontFacing) diffuseColor.rgb *= 0.25;`);
  };
  m.customProgramCacheKey = () => key + (holed ? '|thin-holed' : '|thin');
  return m;
}

const made = (colour, roughness, metalness, how, side) => dress(hang(new THREE.MeshStandardMaterial({
  color: colour, vertexColors: true, roughness, metalness, side: side || THREE.FrontSide
}), how && how.holed), how);

const CLOTH = { grain: 'cloth', bump: 0.5, sky: 0.9 }, METAL = { grain: 'metal', bump: 0.35 };

/** What every hauler has the same. */
const plain = {
  paint: made(0xffffff, 0.62, 0.12, METAL),
  brass: made(0xffffff, 0.35, 0.9, { sky: 1.4 }),
  bronze: made(0xffffff, 0.5, 0.8, { sky: 1.3 }),
  iron: made(0xffffff, 0.46, 0.7, { sky: 1.25 }),
  glow: hang(new THREE.MeshBasicMaterial({ vertexColors: true }))
};
/** And her bag, which is the colour of the dock she is out of. */
const bags = {};
for (const dock in SIGHTS.hauler.colours) bags[dock] = made(SIGHTS.hauler.colours[dock], 0.95, 0, CLOTH);

const burnt = made(0x4a423d, 0.95, 0.1, METAL);
const burntBag = made(0x6d6059, 1, 0, { ...CLOTH, holed: true }, THREE.DoubleSide);

/** The coat on a great rock: the ore's own, seen from further off. */
const coats = {};
for (const k of ORE_KEYS) {
  coats[k] = rockMats[k].map(m => {
    const c = m.clone();
    // A clone does not bring these two across.
    c.onBeforeCompile = m.onBeforeCompile;
    c.customProgramCacheKey = m.customProgramCacheKey;
    return dress(hang(c), { sky: 1 });
  });
}

/* ============================================================
   A HULL
   ============================================================ */

const TRIM = ['canvas', 'paint', 'brass', 'bronze', 'iron', 'glow'];

/** @type {THREE.Group[]} hulls nobody is using */
const hullPool = [];

/** How far off her middle the bag reaches, for keeping clear of it: three balls along her. */
const bagBox = (() => {
  const g = modelPiece('airship', 'bag.canvas');
  g.computeBoundingBox();
  return g.boundingBox;
})();
export const hullShape = {
  radius: (bagBox.max.x - bagBox.min.x) / 2 * SIGHTS.hull,
  half: (bagBox.max.z - bagBox.min.z) / 2 * SIGHTS.hull,
  high: (bagBox.max.y + bagBox.min.y) / 2 * SIGHTS.hull
};

function buildHull() {
  const g = new THREE.Group();
  const bag = new THREE.Mesh(modelPiece('airship', 'bag.canvas'), plain.paint);
  g.add(bag);
  const trims = TRIM.map(k => {
    const m = new THREE.Mesh(modelPiece('airship', 'trim.' + k), plain.paint);
    g.add(m);
    return m;
  });
  const N = SHIP.nacelle, props = [];
  for (let s = -1; s <= 1; s += 2) {
    const prop = new THREE.Mesh(modelPiece('airship', 'prop.paint'), plain.paint);
    prop.position.set(s * N.x, N.y, N.front - 0.03);
    g.add(prop);
    props.push(prop);
  }
  g.scale.setScalar(SIGHTS.hull);
  g.userData = { bag, trims, props };
  return g;
}

/**
 * A ship to put in the sky.
 * @param {string} look a dock, for a hauler in its colours, or 'wreck'
 * @returns {THREE.Group}
 */
export function takeHull(look) {
  const g = hullPool.pop() || buildHull();
  const { bag, trims, props } = g.userData, dead = look === 'wreck';
  bag.material = dead ? burntBag : bags[look] || plain.paint;
  for (let i = 0; i < TRIM.length; i++) {
    const k = TRIM[i];
    // Her canvas trim is cut from the same cloth as her bag.
    trims[i].material = dead ? burnt : k === 'canvas' ? bag.material : plain[k];
    trims[i].visible = !(dead && k === 'canvas');
  }
  // One of a wreck's engines has lost its propeller.
  props[0].visible = !dead;
  for (const p of props) p.material = dead ? burnt : plain.paint;
  g.rotation.set(0, 0, 0);
  world.add(g);
  return g;
}

/** Turn a hull's propellers. @param {THREE.Group} g @param {number} by radians */
export function turnProps(g, by) {
  for (const p of g.userData.props) p.rotation.z += by;
}

/** @param {THREE.Group} g */
export function giveHull(g) {
  if (!g.parent) return;
  world.remove(g);
  hullPool.push(g);
}

/* ============================================================
   CRATES, GREAT ROCKS, AND DRIFTERS WITH THEIR BACKS TURNED
   ============================================================ */

/** A box, with a frame of battens standing proud of its boards. One shape, coloured by the corner. */
const crateGeo = (() => {
  const parts = [], add = (w, h, d, x, y, z, colour) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(x, y, z);
    parts.push([b, new THREE.Color(colour)]);
  };
  add(1.3, 1.3, 1.3, 0, 0, 0, 0xb98246);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    add(0.24, 1.5, 0.24, a * 0.63, 0, b * 0.63, 0x6d4a2a);
    add(1.5, 0.24, 0.24, 0, a * 0.63, b * 0.63, 0x6d4a2a);
    add(0.24, 0.24, 1.5, a * 0.63, b * 0.63, 0, 0x6d4a2a);
  }
  const total = parts.reduce((n, [b]) => n + b.attributes.position.count, 0);
  const out = new THREE.BufferGeometry(), index = [];
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  let base = 0;
  for (const [b, c] of parts) {
    pos.set(b.attributes.position.array, base * 3);
    nor.set(b.attributes.normal.array, base * 3);
    uv.set(b.attributes.uv.array, base * 2);
    for (let i = 0; i < b.attributes.position.count; i++) c.toArray(col, (base + i) * 3);
    for (const i of b.index.array) index.push(i + base);
    base += b.attributes.position.count;
    b.dispose();
  }
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
})();
const crateMat = made(0xffffff, 0.85, 0, { grain: 'wood', bump: 0.6 });
crateMat.emissive.setHex(0x7a4a1c);
crateMat.emissiveIntensity = 0.35;

/** Kept by what they are, handed out and handed back. */
const shelf = { crate: [], heart: [], pest: [] };
const makers = {
  crate: () => new THREE.Mesh(crateGeo, crateMat),
  heart: () => new THREE.Mesh(rockGeos[ORE_KEYS[0]][0], coats[ORE_KEYS[0]]),
  pest: stingerShape
};

function take(kind) {
  const o = shelf[kind].pop() || makers[kind]();
  o.scale.setScalar(1);
  world.add(o);
  return o;
}
function give(kind, o) {
  if (!o.parent) return;
  world.remove(o);
  shelf[kind].push(o);
}

export const takeCrate = () => take('crate');
export const giveCrate = o => give('crate', o);
export const takePest = () => take('pest');
export const givePest = o => give('pest', o);

/** The great rock of a lode, to look at. @param {string} ore */
export function takeHeart(ore) {
  const m = take('heart');
  dressHeart(m, ore);
  m.scale.setScalar(SIGHTS.lode.heart);
  return m;
}
export const giveHeart = o => give('heart', o);

/** Make a chunk of ore look like the great rock. @param {THREE.Mesh} rock @param {string} ore */
export function dressHeart(rock, ore) {
  rock.geometry = rockGeos[ore][0];
  rock.material = coats[ore];
}

/**
 * One of everything there is here, for warm.js to show the card. Taken out of
 * the world by whoever asked, and what is on it goes back on its shelf.
 */
export function showpieces() {
  const jobs = Object.keys(bags).concat('wreck').map(look => () => takeHull(look));
  jobs.push(takeCrate);
  for (const k of ORE_KEYS) jobs.push(() => takeHeart(k));
  return jobs;
}

/** Everything back on its shelf that warm.js left lying about. */
export function shelve(o) {
  if (o.userData.trims) hullPool.push(o);
  else if (o.geometry === crateGeo) shelf.crate.push(o);
  else shelf.heart.push(o);
}

/* ============================================================
   THE MARKS
   ============================================================ */

/** @type {Array<{sprite:THREE.Sprite, g:CanvasRenderingContext2D, of:object|null, shown:number, want:number, said:string}>} */
const marks = [];
const W = 340, H = 108;
const _dir = new THREE.Vector3(), _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();
let lastT = -1;

/** Build the marks. Call once, after the scene exists. */
export function buildSights() {
  if (marks.length || !scene) return;
  for (let i = 0; i < SIGHTS.mark.most; i++) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false
    }));
    // Hung by the triangle, which is at the top of the picture, so that the
    // words are under the thing and its smoke and its flares are over it.
    sprite.center.set(0.5, 1);
    sprite.renderOrder = 6;
    sprite.visible = false;
    scene.add(sprite);
    marks.push({ sprite, g: c.getContext('2d'), of: null, shown: 0, want: 0, said: '' });
  }
}

/** A small triangle pointing up at it, a word, and how far. */
function draw(m, word, range) {
  const g = m.g;
  g.clearRect(0, 0, W, H);
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 7;
  g.fillStyle = SIGHTS.mark.colour;
  g.strokeStyle = SIGHTS.mark.edge;
  // A dark line round every letter, or it is cream on cream.
  g.beginPath();
  g.moveTo(W / 2 - 15, 34); g.lineTo(W / 2 + 15, 34); g.lineTo(W / 2, 12);
  g.closePath();
  g.stroke(); g.fill();
  g.font = '400 28px "Black Ops One", Impact, sans-serif';
  g.strokeText(word, W / 2, 66); g.fillText(word, W / 2, 66);
  g.font = '600 27px "Share Tech Mono", ui-monospace, monospace';
  g.strokeText(range, W / 2, 97); g.fillText(range, W / 2, 97);
  m.sprite.material.map.needsUpdate = true;
}

/** Hide them all. Call whenever she is not flying. */
export function hideSights() {
  lastT = -1;
  for (const m of marks) { m.sprite.visible = false; m.shown = m.want = 0; m.of = null; m.said = ''; }
}

/**
 * Follow the nearest two things she is looking toward.
 *
 * @param {number} t elapsed seconds
 * @param {Array<{at:THREE.Vector3, gap:number, markWithin:number, over:boolean, word:string}>} sights
 * @param {import('../flight/leg.js').Leg|null} leg
 * @param {(units:number) => string} rangeWords
 */
export function updateSights(t, sights, leg, rangeWords) {
  if (!marks.length || !leg) return;
  const M = SIGHTS.mark;
  const dt = lastT < 0 ? 0 : Math.max(0, Math.min(0.05, t - lastT));
  lastT = t;
  _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
  _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  const high = window.innerHeight || WAYPOINT.screen;
  const grown = Math.max(WAYPOINT.scaleMin, Math.min(WAYPOINT.scaleMax, high / WAYPOINT.screen));
  const upp = 2 * Math.tan(camera.fov * DEG / 2) / high * grown;
  const cabin = viewBlend() > 0.5;

  // Where the name of the dock she is bound for is, which has the room to itself.
  let destX = 1e9, destY = 1e9;
  if (leg.aim) {
    _dir.subVectors(leg.aim, camera.position).normalize();
    const ahead = _dir.dot(_fwd);
    if (ahead > 0.3) { destX = _dir.dot(_right) / ahead / upp; destY = _dir.dot(_up) / ahead / upp; }
  }

  let first = null, second = null;
  for (let i = 0; i < sights.length; i++) {
    const s = sights[i];
    s.look = 0;
    if (s.over || s.gap > s.markWithin) continue;
    _dir.subVectors(s.at, camera.position).normalize();
    const ahead = _dir.dot(_fwd);
    if (ahead < 0.3) continue;
    const off = Math.acos(Math.min(1, ahead)) / DEG;
    const x = _dir.dot(_right) / ahead / upp, y = _dir.dot(_up) / ahead / upp;
    // Nor written over the instruments. From the pilot's seat what is that low is
    // behind the dash, and outside the dials have the two bottom corners.
    const px = x * grown, py = y * grown, wide = window.innerWidth;
    // Nor over the plate that says where she is bound, which hangs over the middle.
    if (cabin && py > M.plate * high && Math.abs(px) < M.plateWide * grown) continue;
    if (cabin ? py < -M.dash * high : py < M.corner * grown - high / 2 && (px < M.dials * grown - wide / 2 || px > wide / 2 - M.dials * 0.5 * grown)) continue;
    if (Math.abs(x - destX) < M.roomX && Math.abs(y - destY) < M.roomY) continue;
    s.look = Math.max(0, Math.min(1, (M.gone - off) / (M.gone - M.full)))
      * Math.max(0, Math.min(1, (s.gap - M.fadeTo) / (M.fadeFrom - M.fadeTo)));
    if (s.look <= 0) continue;
    if (!first || s.gap < first.gap) { second = first; first = s; }
    else if (!second || s.gap < second.gap) second = s;
  }

  // One that already has a mark keeps the one it has.
  for (const m of marks) m.want = m.of && (m.of === first || m.of === second) ? m.of.look : 0;
  for (let i = 0; i < 2; i++) {
    const s = i ? second : first;
    if (!s) continue;
    let free = null, has = false;
    for (const m of marks) { if (m.of === s) has = true; else if (!free && m.shown === 0 && m.want === 0) free = m; }
    if (has || !free) continue;
    free.of = s; free.said = ''; free.want = s.look;
  }

  const k = Math.min(1, dt * M.ease);
  let drawn = false;
  for (const m of marks) {
    m.shown += (m.want - m.shown) * k;
    if (m.want === 0 && m.shown < 0.01) { m.shown = 0; m.of = null; }
    m.sprite.visible = m.shown > 0;
    if (!m.of) continue;
    _dir.subVectors(m.of.at, camera.position);
    const far = _dir.length(), held = Math.max(1, Math.min(far, WAYPOINT.holdAt));
    m.sprite.position.copy(camera.position).addScaledVector(_dir, held / Math.max(1e-3, far));
    // Over the thing and not under it in the cabin, where under it is the compass.
    m.sprite.center.y = cabin ? -0.12 : 1;
    m.sprite.scale.set(M.width * upp * held, M.width * upp * held * H / W, 1);
    m.sprite.material.opacity = m.shown * M.opacity * (leg.active ? M.inAFight : 1);
    // One at most in a frame: each is a small picture sent to the card.
    if (drawn) continue;
    const range = rangeWords(m.of.gap);
    if (m.of.word + range !== m.said) { m.said = m.of.word + range; draw(m, m.of.word, range); drawn = true; }
  }
}
