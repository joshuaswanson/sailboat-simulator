import * as THREE from 'three'
import { lace } from './sea.js'
import { onDeck } from './deck.js'
import { mainsail } from './mainsail.js'
import { soaking, responseOf, WET_DECLARE, WET_COLOUR, WET_ROUGHNESS, WINDOW_DROPS } from './wetness.js'

export const rig = { uSailTime: { value: 0 }, uSide: { value: 1 }, uEase: { value: 0 }, uFlog: { value: 0 }, uWheel: { value: 0 }, uFlow: { value: new THREE.Vector2() }, ...onDeck, ...soaking, ...mainsail, uLace: lace }

const SAIL_UNIFORMS = 'uniform float uSailTime, uSide, uEase, uFlog, uLowered, uShaking, uCovered;'
const SAIL_MOTION = /* glsl */`
  #ifdef MAIN
    const bool jib = false;
    float luff = 7.56 - 0.0085 * (transformed.y - 2.4), flog = max(uFlog, uShaking);
  #else
    bool jib = transformed.x > 5.0;
    float luff = jib ? mix(12.4, 7.55, (transformed.y - 1.75) / 14.9) : 1.46 - 0.02 * transformed.y, flog = uFlog;
  #endif
  float aft = luff - transformed.x, set = jib ? smoothstep(1.35, 3.0, transformed.y) : smoothstep(1.45, 2.3, transformed.y);
  float swing = (uEase * (jib ? 0.80 : 0.95) * uSide + flog * 0.16 * sin(uSailTime * 6.5 + (jib ? 0.0 : 1.4))) * set;
  #ifdef MAIN
    swing -= 0.2269 * uSide * smoothstep(9.0, 14.0, uLowered) * set;
  #endif
  float across = transformed.z * uSide;
  #ifdef CLOTH
    float free = smoothstep(0.25, 2.6, aft);
    #ifdef MAIN
      float height = transformed.y - 2.5, slack = min(height, uLowered), gathered = smoothstep(0.0, 0.6, slack) * (1.0 - smoothstep(0.0, 0.5, height - uLowered));
      across = mix(across, 0.2309 * aft + 0.07 * (1.0 - 0.6 * uCovered) * sin(height * 8.7 + transformed.x * 0.6), gathered);
      transformed.y = 2.5 + max(height - uLowered, 0.0) + gathered * (1.0 - 0.7 * uCovered) * (0.05 + 0.09 * abs(sin(height * 5.3 + transformed.x * 0.9)));
      luff = 7.56 - 0.0085 * (transformed.y - 2.4);
      free *= 1.0 - gathered;
    #endif
    across += free * (1.0 + 4.5 * flog) * (0.050 * sin(uSailTime * 9.0 + transformed.x * 2.6 - transformed.y * 1.1)
      + 0.022 * sin(uSailTime * 21.0 + transformed.x * 5.5 + transformed.y * 2.3) + 0.085 * sin(uSailTime * 1.7 + transformed.y * 0.35));
  #endif
  transformed.x = luff - (aft * cos(swing) - across * sin(swing));
  transformed.z = across * cos(swing) + aft * sin(swing);`

const WHEEL_MOTION = /* glsl */`
  vec3 axle = vec3(-0.9903, 0.1392, 0.0), arm = transformed - vec3(2.626, 1.105, 0.0);
  float along = dot(arm, axle);
  if (length(arm - axle * along) < 0.49 && along > -0.035 && along < 0.09) {
    float c = cos(uWheel), s = sin(uWheel);
    transformed = vec3(2.626, 1.105, 0.0) + arm * c + cross(axle, arm) * s + axle * along * (1.0 - c);
  }`

const WASH_DECLARE = /* glsl */`
  uniform sampler2D uLace;
  uniform sampler2D uDeck;
  uniform vec3 uUp;
  uniform vec4 uDeckGrid;
  uniform vec2 uFlow;
  varying vec3 vBoat, vFacing;`
const WASH = /* glsl */`
  float level = smoothstep(0.25, 0.8, vFacing.y), steep = 1.0 - abs(vFacing.y);
  vec4 aboard = texture2D(uDeck, (vBoat.xz - uDeckGrid.xy) * uDeckGrid.zw);
  float flooded = smoothstep(0.001, 0.008, aboard.g) * (1.0 - smoothstep(0.02, 0.12, vBoat.y - aboard.r)) * max(smoothstep(-0.7, -0.4, vBoat.y - aboard.r), smoothstep(1.0, 1.3, abs(vBoat.z))) * smoothstep(0.1, 0.5, vBoat.y);
  vec2 across = vBoat.xz + uFlow, plumb = vBoat.xz - (vBoat.y - 1.3) * uUp.xz / max(uUp.y, 0.35);
  vec2 down = vec2((abs(vFacing.z) > abs(vFacing.x) ? plumb.x : plumb.y) * 1.6, vBoat.y * 0.35 + uFlow.x * 0.25);
  float decks = texture2D(uLace, across / vec2(3.1, 1.7)).r * 0.55 + texture2D(uLace, across.yx / 0.9 + 0.3).r * 0.45;
  float runs = texture2D(uLace, down).r * 0.6 + texture2D(uLace, down * 2.3 + 0.4).r * 0.4;
  float film = flooded * max(level, steep * 0.6);
  float froth = film * (1.0 - level) * aboard.b * smoothstep(0.40, 0.70, runs);`
function animate(mesh, declare, motion, defines = {}, wash = false) {
  const patch = material => {
    material.defines = { ...material.defines, ...defines }
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, rig, { uResponse: responseOf(material) })
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${declare}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${motion}`)
      if (wash && shader.fragmentShader.includes('#include <roughnessmap_fragment>')) {
        shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vBoat, vFacing;\nvoid main() {\nvBoat = position; vFacing = normal;')
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${WASH_DECLARE}${WET_DECLARE}`)
          .replace('#include <color_fragment>', `#include <color_fragment>\n${WASH}\n${WET_COLOUR}\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.78, 0.79), froth * 0.92);`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${WET_ROUGHNESS}`)
      }
      if (motion === SAIL_MOTION) shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif (uSide < 0.0) objectNormal.z = -objectNormal.z;')
    }
    material.customProgramCacheKey = () => motion + JSON.stringify(defines) + wash
    return material
  }
  mesh.material = patch(mesh.material.clone())
  if (motion) mesh.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }))
  mesh.frustumCulled = !motion
}

const COVER_MOTION = /* glsl */`
  transformed.y = mix(min(transformed.y, 2.42), transformed.y, uCovered);
  transformed.z *= mix(0.55, 1.0, uCovered);`

function rainOnGlass(material) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, rig, { uResponse: responseOf(material) })
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vBoat, vFacing;\nvoid main() {\nvBoat = position; vFacing = normal;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uSailTime;\nuniform vec3 uUp;\nvarying vec3 vBoat, vFacing;\n${WET_DECLARE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${WINDOW_DROPS}`)
  }
  material.customProgramCacheKey = () => 'rain on glass'
}

export function animateRig(mesh) {
  const name = mesh.name.replace(/_/g, ' ')
  if (/^(Sails|Main) set/.test(name)) {
    animate(mesh, SAIL_UNIFORMS, SAIL_MOTION, { .../sailcloth|canvas/.test(name) && { CLOTH: 1 }, ...name.startsWith('Main') && { MAIN: 1 } }, true)
    mesh.material.side = THREE.DoubleSide
  } else if (name === 'Booms and covers canvas sage') animate(mesh, 'uniform float uCovered;', COVER_MOTION, {}, true)
  else if (/^Hardware (honey|rope plain)/.test(name)) animate(mesh, 'uniform float uWheel;', WHEEL_MOTION, {}, true)
  else if (mesh.material.transparent) rainOnGlass(mesh.material)
  else animate(mesh, '', '', {}, true)
}
