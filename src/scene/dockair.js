/**
 * What the air does to a dock, near or far, and the clock its lamps breathe by.
 *
 * A DOCK IS SEEN FROM A LONG WAY OFF, and nothing else is. SKY.fogDensity is
 * set by how soon a rock or a drifter ought to be seen, and at that density
 * three hundred units is a wall: a pilot could not choose where to go by
 * looking, because there was nothing to look at. So the docks have a haze of
 * their own. Close to, it is the same fog counted short. Further out than that
 * it stops getting much thicker, and a dock stands as a pale shape on the sky,
 * a little of its own colour in it, until it is too far to be anything at all.
 * See DOCK.haze.
 *
 * The far shape of a dock (scene/faroff.js) and the near one (scene/station.js)
 * both ask `CLEAR` here how much of them can be seen, so where one is changed
 * for the other they are the same shape in the same haze.
 */

import * as THREE from 'three';
import { DOCK, SKY } from '../data.js';

/** Seconds, for every lamp and every puff of smoke. It stands still for a player who asked for less movement. */
export const clock = { value: 0 };

const n = v => v.toFixed(6);
const H = DOCK.haze;

/** `clearOf(distance, lit)`: how much of a thing is seen through the haze, 1 all of it. `lit` is 1 for a light. */
const CLEAR = `
float clearOf(float d, float lit) {
  float near = d * ${n(SKY.fogDensity)} * mix(${n(H.solid)}, ${n(H.lamp)}, lit);
  float off = mix(${n(H.farSolid)}, ${n(H.farLamp)}, lit) * exp(-d / ${n(H.fall)}) * (1.0 - smoothstep(${n(H.goneFrom)}, ${n(H.gone)}, d));
  return max(exp(-near * near), off);
}
`;

/** What a lamp on the ring is doing now, each a step behind the one before it, going round by its bearing. */
const BREATH = `(1.0 + uBeat.y * sin(uClock * uBeat.x + uBeat.z * floor(atan(position.z, position.x) * ${n(DOCK.lampCount / 2 / Math.PI)} + 0.5)))`;

/**
 * Hang a material in that air.
 * @template {THREE.Material} M
 * @param {M} mat
 * @param {number|string} lit 1 for what gives light, 0 for what does not, or
 *   'corner' to ask each corner, which says so in the fourth part of its colour
 * @param {{beat?:{value:THREE.Vector3}, streaks?:boolean, thin?:number}} [how]
 *   `beat` breathes as the ring's lamps do: how fast, how deep, and how far each
 *   is behind the last. `streaks` is what a decade of rain does to a painted
 *   wall: the grain it already wears, drawn out downward. It is done here and
 *   not in the model because it is finer than the corners a wall has to carry it on.
 *   `thin` is how much of the sun comes through it, for cloth. She nearly always
 *   comes in with the sun behind the dock, and without it every balloon is the
 *   same brown shade whatever it was dyed.
 * @returns {M}
 */
export function hang(mat, lit, how = {}) {
  mat.onBeforeCompile = shader => {
    let v = shader.vertexShader, f = CLEAR + shader.fragmentShader
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
        gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, clearOf(vFogDepth, ${lit === 'corner' ? 'vColor.a' : n(lit)}));
      #endif`);
    if (how.beat) {
      shader.uniforms.uClock = clock;
      shader.uniforms.uBeat = how.beat;
      v = 'uniform float uClock;\nuniform vec3 uBeat;\n' + v.replace('#include <color_vertex>', `#include <color_vertex>\n vColor.rgb *= ${BREATH};`);
    }
    if (how.thin) {
      f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI * ${n(how.thin)} * (0.35 + 0.65 * max(0.0, -dot(normal, directionalLights[0].direction)));
        #endif`);
    }
    if (how.streaks) {
      v = v.replace('void main() {', 'varying vec3 vWallAt;\nvarying vec3 vWallOut;\nvoid main() {\n vWallAt = position; vWallOut = normal;');
      f = f
        .replace('void main() {', 'varying vec3 vWallAt;\nvarying vec3 vWallOut;\nvoid main() {')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 facing = abs(vWallOut);
          float along = facing.x > facing.z ? vWallAt.z : vWallAt.x;
          float run = texture2D(map, vec2(along * 0.19, vWallAt.y * 0.013)).r * 0.6 + texture2D(map, vec2(along * 0.61, vWallAt.y * 0.05)).r * 0.4;
          float stain = clamp((run - 0.80) / 0.13, 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, mix(0.66, 1.14, stain), 1.0 - smoothstep(0.35, 0.8, facing.y));`);
    }
    shader.vertexShader = v;
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'dock' + lit + (how.beat ? 'P' : '') + (how.streaks ? 'S' : '') + (how.thin ? 'T' + how.thin : '');
  return mat;
}

/** A soft round spot, from its middle to its edge. */
export function blobOf(middle, part, edge) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  rg.addColorStop(0, middle);
  rg.addColorStop(0.3, part);
  rg.addColorStop(1, edge);
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let spot = null;

/**
 * What paints the glow round each lamp, signal and beacon, and what comes off
 * a station: steam, smoke, dust. It is the lamps that are seen first, a string
 * of lights with a gap in the middle, while the girder is still only a shade.
 *
 * Light is added to what is behind it and smoke covers it. One paint does both,
 * by how much of itself each spot takes away from what was there, so there is
 * one thing to draw for all of it. The kinds are told apart by the fourth
 * figure of `puff`: see `layLights` in scene/yard.js.
 * @param {{value:THREE.Vector3}} beat as `hang` has it
 */
export function glowPaint(beat) {
  const F = DOCK.far;
  // White, so each is the colour of its own lamp and the green one is green.
  spot = spot || blobOf('rgba(255,255,255,0.8)', 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0)');
  const mat = new THREE.PointsMaterial({
    map: spot, size: DOCK.lampGlow, vertexColors: true, transparent: true, depthWrite: false, premultipliedAlpha: true, fog: false
  });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uClock = clock;
    shader.uniforms.uBeat = beat;
    shader.vertexShader = 'uniform float uClock;\nuniform vec3 uBeat;\nattribute vec4 puff;\nattribute vec3 drift;\nvarying float vSolid;\n' + CLEAR + shader.vertexShader
      .replace('#include <color_vertex>', `#include <color_vertex>
        float age = fract(puff.x + uClock * puff.y);
        vSolid = puff.w > 0.0 ? min(1.0, puff.w * min(1.0, age * 16.0) * (1.0 - age) * (1.0 - age)) : 0.0;
        if (puff.w == 0.0) vColor.rgb *= ${BREATH};`)
      // Off fast, and then it hangs about.
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (puff.w > 0.0) {
          transformed += drift * (1.0 - (1.0 - age) * (1.0 - age));
          transformed.xy += vec2(sin(puff.x * 43.0), sin(puff.x * 71.0)) * age * puff.z * 0.14;
        }`)
      .replace('gl_PointSize = size;', `
        float d = -mvPosition.z, far = smoothstep(${n(F.lightFrom)}, ${n(F.lightFull)}, d);
        float gone = 1.0 - smoothstep(${n(H.goneFrom)}, ${n(H.gone)}, d);
        if (puff.w > 0.0) {
          gl_PointSize = puff.z * (0.3 + 0.7 * sqrt(age));
          vSolid *= clearOf(d, 0.0);
        } else if (puff.w == 0.0) {
          // Fog spreads a light out as well as dimming it.
          gl_PointSize = size * puff.z * (1.0 + d / 400.0);
          vColor.rgb *= gone * mix(1.0, ${n(F.lampDim)}, smoothstep(200.0, 1000.0, d));
        } else if (puff.w > -1.5) {
          // The glow of the whole place, standing behind it.
          gl_PointSize = max(puff.z, d * ${n(F.glowLeast)});
          vColor.rgb *= gone * far * exp(-d / ${n(H.fall)});
        } else {
          // The beacon, as it is seen from too far off to see the beam: a flash each time it comes round.
          vec3 to = (vec4(cameraPosition - modelMatrix[3].xyz, 0.0) * modelMatrix).xyz;
          float turn = uClock * drift.x, along = abs(dot(normalize(to.xz), vec2(cos(turn), -sin(turn))));
          vColor.rgb *= gone * far * (drift.y + (1.0 - drift.y) * pow(along, 10.0));
          gl_PointSize = d * puff.z;
        }`);
    shader.fragmentShader = 'varying float vSolid;\n' + shader.fragmentShader
      .replace('#include <map_particle_fragment>', `#include <map_particle_fragment>
      if (vSolid > 0.0) {
        // Smoke is thick right through and only thins at its edge, where a light is all middle.
        vec2 off = gl_PointCoord * 2.0 - 1.0;
        float thick = max(0.0, 1.0 - dot(off, off));
        diffuseColor.rgb = vec3(1.0);
        diffuseColor.a = opacity * thick * thick * vSolid;
      }`)
      .replace('#include <premultiplied_alpha_fragment>', '#include <premultiplied_alpha_fragment>\n if (vSolid <= 0.0) gl_FragColor.a = 0.0;');
  };
  mat.customProgramCacheKey = () => 'dockGlow';
  return mat;
}
