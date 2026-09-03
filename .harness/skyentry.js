/*
 * The real sky module, headless.
 *
 * sky.js needs a 2D canvas and nothing else: no GPU, no window, no compositor.
 * Everything it does at build time is gradients and pixels, and everything it
 * does per frame is arithmetic on scene graph nodes. So it can be exercised
 * outside a browser, and it should be, because for a long time it was the one
 * gameplay-visible module that no check ever loaded.
 */
import * as THREE from 'three';
import { scene, camera } from '../src/scene/setup.js';
import * as P from '../src/flight/pose.js';
import * as D from '../src/data.js';
import { buildSky, updateSky } from '../src/scene/sky.js';

export { THREE, scene, camera, P, D, buildSky, updateSky };

/** Every sprite in the scene that is not parented to a rig that moves. */
export function weatherRig() {
  return scene.children.find(g => g.isGroup && g.children.length > 8
    && g.children.every(c => c.isSprite));
}

/** The banded dome. */
export function dome() {
  let found = null;
  scene.traverse(o => {
    if (o.geometry && o.geometry.type === 'SphereGeometry'
      && o.geometry.parameters.radius > 200) found = o;
  });
  return found;
}
