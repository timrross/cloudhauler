/**
 * The air itself: the dome at the back of everything, and the haze in front
 * of it.
 *
 * Two jobs, and they are the same job seen from either end. The dome has a
 * bright quarter where the sun is and a band of haze along the horizon. The
 * fog that swallows a rock at two hundred units is that same haze, so it has
 * to be the same colour in the same direction, or a drifter fading out toward
 * the sun fades to a flat orange patch against a sky that is nearly white
 * there. A fog with one colour says nothing about which way you are looking.
 * One that brightens toward the sun is a compass.
 */

import * as THREE from 'three';
import { SKY } from '../../data.js';
import { shared, commonGLSL, hazeGLSL } from './field.js';

const sunDir = () =>
  new THREE.Vector3(SKY.sunPos.x, SKY.sunPos.y, SKY.sunPos.z).normalize();
const glslNumber = n => (Number.isInteger(n) ? n + '.0' : String(n));

/** What the stock chunks have to contain for the splice below to be safe. */
const ANCHORS = {
  fog_pars_vertex: 'varying float vFogDepth;',
  fog_vertex: 'vFogDepth = - mvPosition.z;',
  fog_pars_fragment: 'varying float vFogDepth;',
  fog_fragment: 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );'
};

/** True once three's fog has been taught which way it is looking. */
let fogInstalled = false;

/**
 * Give three's own fog a direction.
 *
 * Every material in the game that takes fog does it through four small pieces
 * of shader that three keeps in a table, so changing those four changes the
 * fog on the hull, the rocks, the drifters and the dock at once, with no
 * material anywhere having to be touched. It must run before anything is
 * drawn, because a shader is built from the table once and then kept.
 *
 * DENSITY IS NOT TOUCHED. How far a pilot can see is a gameplay number: the
 * spawn distances and the warning ranges are tuned against it. All this
 * changes is what colour the murk is in each direction.
 *
 * The world direction of each fragment needs no new uniform. `viewMatrix` is
 * already in every program three builds, and the sun does not move, so its
 * direction is written into the shader as a constant.
 *
 * If a later three has reworded those four pieces, the splice is skipped and
 * the fog stays flat, which is a duller picture and not a broken one.
 *
 * @returns {boolean} whether the fog now has a direction
 */
export function installFog() {
  if (fogInstalled) return true;
  const C = THREE.ShaderChunk;
  for (const key in ANCHORS) {
    if (typeof C[key] !== 'string' || C[key].indexOf(ANCHORS[key]) < 0) {
      if (typeof console !== 'undefined') {
        console.warn('sky: three\'s fog has changed shape (' + key + '), leaving it flat');
      }
      return false;
    }
  }

  C.fog_pars_vertex = C.fog_pars_vertex.replace(ANCHORS.fog_pars_vertex,
    ANCHORS.fog_pars_vertex + '\n\tvarying vec3 vFogDir;');
  // A view space position times the view matrix's own rotation, written with
  // the vector on the left, is that position turned back into world axes.
  C.fog_vertex = C.fog_vertex.replace(ANCHORS.fog_vertex,
    ANCHORS.fog_vertex + '\n\tvFogDir = mvPosition.xyz * mat3( viewMatrix );');
  C.fog_pars_fragment = C.fog_pars_fragment.replace(ANCHORS.fog_pars_fragment,
    ANCHORS.fog_pars_fragment + '\n\tvarying vec3 vFogDir;\n' + hazeGLSL(sunDir(), glslNumber));
  C.fog_fragment = C.fog_fragment.replace(ANCHORS.fog_fragment,
    'gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeTint( fogColor, normalize( vFogDir ) ), fogFactor );');

  fogInstalled = true;
  return true;
}

/** @returns {boolean} whether three's stock fog still has the shape expected */
export function fogAnchorsPresent() {
  if (fogInstalled) return true;
  for (const key in ANCHORS) {
    if (String(THREE.ShaderChunk[key]).indexOf(ANCHORS[key]) < 0) return false;
  }
  return true;
}

/**
 * The dome.
 *
 * It wears no picture. Overhead is a very high ceiling of streaked cloud,
 * worked out per pixel as if it were a real flat roof (SKY.ceiling). Over that
 * is the light: a wide glow around the sun that can be seen from anywhere in
 * that half of the sky, and a band of haze laid along the horizon in exactly
 * the colour the fog is in that direction, so the cloud decks have something
 * to dissolve into.
 *
 * Drawn first and without depth, so it is behind everything however far away
 * anything else is, and its radius stops mattering.
 *
 * @returns {THREE.Mesh}
 */
export function makeDome() {
  const A = SKY.air, C = SKY.ceiling;
  const material = new THREE.ShaderMaterial({
    name: 'SkyDome',
    uniforms: {
      uNoise: shared.uNoise,
      uHazeOut: shared.uHazeOut,
      uTint: shared.uTint,
      uHorizonOut: shared.uHorizonOut,
      uBolt: shared.uBolt,
      uKeepA: shared.uKeepA,
      uKeepB: shared.uKeepB,
      uSunDir: shared.uSunDir,
      uUnderRoof: shared.uUnderRoof,
      uSunColour: { value: new THREE.Color(SKY.sunColour) },
      uRoofHigh: { value: new THREE.Color(C.high) },
      uRoofLow: { value: new THREE.Color(C.low) },
      uStreak: { value: new THREE.Color(C.streak) },
      uDeep: { value: new THREE.Color(C.deep) },
      uGrain: { value: new THREE.Vector4(C.along, C.across, C.wave, C.soft) },
      uStreaks: { value: C.amount },
      uGlow: { value: new THREE.Vector4(A.glowPower, A.glowGain, A.widePower, A.wideGain) },
      uHorizon: { value: new THREE.Vector2(A.horizonSharpness, A.horizonAmount) }
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 mv = viewMatrix * vec4(cameraPosition + position, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uNoise;
      uniform vec2 uUnderRoof;
      uniform vec3 uRoofHigh;
      uniform vec3 uRoofLow;
      uniform vec3 uStreak;
      uniform vec3 uDeep;
      uniform vec4 uGrain;
      uniform float uStreaks;
      uniform vec3 uHazeOut;
      uniform vec3 uSunDir;
      uniform vec3 uSunColour;
      uniform vec4 uGlow;
      uniform vec2 uHorizon;
      uniform vec3 uTint;
      varying vec3 vDir;
      ${commonGLSL()}
      void main() {
        vec3 dir = normalize(vDir);

        // Where this line of sight meets the high ceiling, in heights of it.
        // Long and thin, because the wind up there has only the one way to go.
        // Eased toward the horizon by how far NORTH OR SOUTH the line of sight
        // goes and nothing else: that keeps every streak a flat plane through
        // the eye, which is a straight line on the glass. Eased by the plain
        // distance they all bow.
        float up = max(dir.y, 0.0);
        vec2 roof = dir.xz / (up + uGrain.w * abs(dir.z) + 0.004) + uUnderRoof;
        float wander = texture2D(uNoise, roof * 0.021 + 0.4).r - 0.5;
        vec2 grain = vec2(roof.x * uGrain.x, (roof.y + wander * uGrain.z * 4.0) * uGrain.y);
        float broad = texture2D(uNoise, grain * 0.5).r;
        float fine = texture2D(uNoise, grain * vec2(1.7, 2.3) + 0.27).g;
        float streak = smoothstep(0.34, 0.68, broad * 0.6 + fine * 0.4) * uStreaks;

        vec3 col = mix(uRoofLow, uRoofHigh, smoothstep(0.02, 0.75, dir.y));
        col = mix(col, uStreak, streak * (1.0 - 0.45 * up) * smoothstep(-0.02, 0.10, dir.y));
        col = mix(col, uDeep, smoothstep(0.0, 0.55, -dir.y)) * uTint;

        // Two lobes: a tight one that is the glare round the disc, and a wide
        // soft one that lifts that whole quarter of the sky.
        float toSun = max(dot(dir, uSunDir), 0.0);
        col += uSunColour * (pow(toSun, uGlow.x) * uGlow.y + pow(toSun, uGlow.z) * uGlow.w);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>

        // Haze along the horizon, laid on last and in the screen's own
        // colours, which is where three lays its fog. Same function, same
        // stage, so the two meet without a join.
        // It lifts sooner below the eye line than above, or a hole in the
        // floor would show only more haze and nothing of the drop.
        float band = exp(-abs(dir.y) * uHorizon.x * (dir.y < 0.0 ? 2.5 : 1.0)) * uHorizon.y;
        band = max(band, exp(-abs(dir.y) * ${glslNumber(A.lineSharpness)}));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, farHaze(uHazeOut, dir, 1.0e6), band);
      }
    `,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false
  });

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(SKY.domeRadius, 64, 40),
    material
  );
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}
