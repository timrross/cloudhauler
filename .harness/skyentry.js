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
import { origin, setOrigin } from '../src/flight/places.js';
import { buildSky, updateSky, skyDebug, setWeather, setRivers } from '../src/scene/sky.js';

/*
 * The sky hands over its own moving parts by name through `skyDebug`. This
 * file used to go looking for them by shape, which meant the check had an
 * opinion about how a cloud was built and broke the day that changed.
 */
export { THREE, scene, camera, P, D, origin, setOrigin, buildSky, updateSky, skyDebug, setWeather, setRivers };
