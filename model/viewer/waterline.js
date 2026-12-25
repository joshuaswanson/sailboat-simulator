import * as THREE from 'three'
import { BENEATH_GLSL, beneath, lookBeneath } from './beneath.js'
import { onDeck } from './deck.js'
import { weather } from './sea.js'

const IN_REACH = 0.12
const STEPS = 18
const FARTHEST = 7
const OVERLAP = 0.0015

export const waterEdge = { value: new THREE.Vector3(0, 0, -1) }

export function createWaterline() {
  const uniforms = {
    ...beneath, uDepth: onDeck.uEyeDepth, uGale: weather.uniforms.uGale, uTime: { value: 0 },
    uPlane: { value: new THREE.Vector4() }, uNear: { value: 0.04 }, uAspect: { value: 1 },
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms,
    vertexShader: /* glsl */`
      varying vec3 vRay;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vRay = transpose(mat3(viewMatrix)) * vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform mat4 projectionMatrix;
      uniform vec4 uPlane;
      uniform float uNear, uDepth, uTime, uGale, uAspect;
      varying vec3 vRay;
      varying vec2 vUv;
      ${BENEATH_GLSL}
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
      }
      float cloud(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 8.1) * 0.2; }
      float bubbles(vec2 p) {
        vec2 i = floor(p), at = fract(p) - 0.25 - 0.5 * vec2(hash(i), hash(i + 19.0));
        float size = 0.05 + 0.13 * hash(i + 41.0);
        return smoothstep(size, size * 0.35, length(at)) * step(0.62, hash(i + 73.0));
      }
      float under(vec3 along) {
        float overhead = uDepth - along.y, crossing = (1.0 - smoothstep(0.05, 0.2, uDepth)) * (1.0 - smoothstep(0.3, 1.2, length(along)));
        return mix(overhead, dot(uPlane.xyz, along) + uPlane.w, crossing);
      }
      void main() {
        float here = under(vRay * uNear), below = smoothstep(-0.0008, 0.0008, here), rim = exp(-pow(here / 0.0022, 2.0));
        if (below + rim < 0.01) discard;
        vec2 wide = vUv * vec2(uAspect, 1.0);
        vec2 drift = vec2(cloud(wide * 2.6 + vec2(uTime * 0.5, -uTime * 0.8)), cloud(wide.yx * 2.9 + vec2(uTime * 0.7, uTime * 0.4) + 7.0)) - 0.5;
        vec2 screen = clamp(vUv + drift * 0.045 * below + vec2(0.0, 0.05) * rim, 0.002, 0.998);
        float scene = min(soundingAt(screen), ${FARTHEST.toFixed(1)}), from = uNear, reached = uNear;
        bool surfaced = false;
        for (int i = 1; i <= ${STEPS}; i++) {
          float to = min(uNear * pow(${(FARTHEST / 0.04).toFixed(1)}, float(i) / ${STEPS.toFixed(1)}), scene);
          if (under(vRay * to) < 0.0) {
            for (int k = 0; k < 5; k++) {
              float middle = 0.5 * (from + to);
              if (under(vRay * middle) < 0.0) to = middle; else from = middle;
            }
            reached = from;
            surfaced = true;
            break;
          }
          from = reached = to;
          if (to >= scene) break;
        }
        float path = reached * length(vRay), up = normalize(vRay).y, gloom = exp(-0.55 * max(uDepth, 0.0)) * mix(1.0, 0.78, min(uGale * 0.5, 1.0));
        vec3 glow = vec3(0.20, 0.39, 0.37) * gloom;
        vec3 murk = mix(vec3(0.028, 0.110, 0.122), glow, smoothstep(-0.7, 0.95, up)) * mix(1.0, gloom, 0.5);
        vec3 seen = texture2D(uBeneath, screen).rgb * vec3(0.66, 0.92, 0.88);
        if (surfaced) seen = mix(seen, glow * 1.35, 0.45);
        vec3 c = mix(murk, seen, exp(-vec3(1.45, 0.72, 0.80) * (path + 0.22)));
        float stirred = min(uGale * 0.5, 1.0) * exp(-1.1 * max(uDepth, 0.0)), swirl = cloud(wide * vec2(1.6, 2.2) + drift * 1.4 + vec2(uTime * 0.9, uTime * 0.5));
        c = mix(c, glow * 1.25 + 0.05, smoothstep(0.42, 0.78, swirl) * 0.42 * stirred);
        c += (bubbles(wide * 26.0 + drift * 5.0 + vec2(uTime * 2.4, -uTime * 3.1)) * 0.16 + bubbles(wide * 47.0 + drift * 8.0 + vec2(uTime * 3.7, -uTime * 4.3)) * 0.10) * stirred * smoothstep(0.35, 0.7, swirl);
        vec3 dry = texture2D(uBeneath, vUv).rgb;
        c = mix(texture2D(uBeneath, screen).rgb * 0.62 + vec3(0.03, 0.07, 0.07), c, below);
        gl_FragColor = vec4(mix(dry, c, max(below, rim)), 1.0);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 99
  mesh.visible = false
  mesh.onBeforeRender = lookBeneath

  return {
    mesh,
    update(t, depth, camera, model, aboardWater) {
      mesh.visible = depth > -IN_REACH
      onDeck.uEyeDepth.value = depth
      if (!mesh.visible) return waterEdge.value.set(0, 0, -1)
      uniforms.uTime.value = t
      uniforms.uNear.value = camera.near
      uniforms.uAspect.value = camera.aspect
      const plane = aboardWater.planeAt(camera.position, model, uniforms.uPlane.value)
      plane.w += OVERLAP
      const { elements } = camera.matrixWorld, tall = Math.tan(camera.fov * Math.PI / 360), facing = column => plane.x * elements[column * 4] + plane.y * elements[column * 4 + 1] + plane.z * elements[column * 4 + 2]
      waterEdge.value.set(facing(0) * tall * camera.aspect, facing(1) * tall, plane.w / camera.near - facing(2)).multiplyScalar(camera.near)
    },
    hide() {
      mesh.visible = false
      onDeck.uEyeDepth.value = -1
      waterEdge.value.set(0, 0, -1)
    },
  }
}
