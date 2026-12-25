import * as THREE from 'three'
import { beneath, lookBeneath } from './deck.js'

const DRYING = 5.5
const DROPS = 64
const RUNNERS = 4
const HITS = 900
const HITS_PER_SECOND = 400

const NOISE = /* glsl */`
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
  }`

function overlay(geometry, shader, order) {
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, ...shader }))
  mesh.frustumCulled = false
  mesh.renderOrder = order
  mesh.visible = false
  mesh.onBeforeRender = lookBeneath
  return mesh
}

export function createLens() {
  const uniforms = { uBeneath: beneath.uBeneath, uWet: { value: 0 }, uFilm: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 } }

  const film = overlay(new THREE.PlaneGeometry(2, 2), {
    uniforms,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D uBeneath;
      uniform float uFilm, uTime, uAspect;
      varying vec2 vUv;
      ${NOISE}
      float sheet(vec2 uv) {
        vec2 p = uv * vec2(uAspect, 1.0);
        return noise(vec2(p.x * 7.0, p.y * 1.6 + uTime * 1.9)) * 0.7 + noise(vec2(p.x * 17.0, p.y * 3.0 + uTime * 2.7)) * 0.3;
      }
      void main() {
        float here = sheet(vUv), e = 0.003;
        vec2 slope = vec2(sheet(vUv + vec2(e / uAspect, 0.0)) - here, sheet(vUv + vec2(0.0, e)) - here) / e;
        gl_FragColor = vec4(texture2D(uBeneath, clamp(vUv - slope * uFilm * 0.0038, 0.002, 0.998)).rgb, min(uFilm * 3.0, 1.0));
      }`,
  }, 100)

  const spots = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4), traits = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 2), 2)
  const quad = new THREE.InstancedBufferGeometry()
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  quad.setIndex([0, 1, 2, 0, 2, 3])
  quad.setAttribute('spot', spots)
  quad.setAttribute('trait', traits)
  const drops = overlay(quad, {
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 spot;
      attribute vec2 trait;
      uniform float uWet, uTime, uAspect;
      varying vec2 vAt, vScreen;
      varying vec3 vDrop;
      void main() {
        float speed = trait.y, left = smoothstep(0.0, 0.22, uWet - trait.x), size = spot.z * left, tail = speed > 0.0 ? 9.0 : 0.0;
        float slid = speed * (uTime + 0.35 * sin(uTime * 2.3 + spot.w));
        vAt = vec2(position.x * 1.5, position.y > 0.0 ? 1.5 + tail : -1.5);
        vec2 centre = vec2(spot.x + (sin(slid * 23.0 + spot.w) + sin(slid * 51.0)) * 0.003 * step(0.001, speed), spot.y - slid);
        vec2 at = centre + vAt * size / vec2(uAspect, 1.0);
        vScreen = at;
        vDrop = vec3(size, spot.w, tail);
        gl_Position = left > 0.0 ? vec4(at * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uBeneath;
      uniform float uAspect;
      varying vec2 vAt, vScreen;
      varying vec3 vDrop;
      ${NOISE}
      void main() {
        vec2 p = vAt;
        float lump = smoothstep(0.004, 0.016, vDrop.x);
        p += vec2(sin(p.y * 1.7 + vDrop.y), sin(p.x * 1.9 + vDrop.y * 1.7)) * 0.13 * lump;
        p.x *= 1.0 + 0.10 * lump * clamp(p.y, -0.6, 1.0);
        float r = length(p), edge = fwidth(r) * 1.2, body = 1.0 - smoothstep(1.0 - edge, 1.0 + edge * 0.3, r);
        float trail = 0.0;
        if (vDrop.z > 0.0 && vAt.y > 0.0) {
          float width = 0.42 * (1.0 - vAt.y / (vDrop.z + 1.5)) * (0.75 + 0.5 * noise(vec2(vDrop.y, vAt.y * 1.4)));
          trail = (1.0 - smoothstep(width * 0.6, width + 0.02, abs(vAt.x))) * (1.0 - body) * 0.7;
        }
        float cover = max(body, trail);
        if (cover < 0.01) discard;
        vec2 lean = body > trail ? p * (0.35 + 0.65 * r * r) : vec2(vAt.x * 1.2, 0.0);
        vec2 look = vScreen - lean * (vDrop.x * 3.0 + 0.07) / vec2(uAspect, 1.0);
        vec3 c = texture2D(uBeneath, clamp(look, 0.002, 0.998)).rgb;
        c *= 1.0 - 0.5 * smoothstep(0.55, 1.0, r) * body * smoothstep(-0.9, 0.7, p.y);
        c += 0.20 * body * smoothstep(0.35, 0.95, r) * smoothstep(0.2, 0.9, -p.y);
        gl_FragColor = vec4(c, cover);
      }`,
  }, 101)

  const struck = new THREE.InstancedBufferAttribute(new Float32Array(HITS * 4), 4), smear = new THREE.InstancedBufferAttribute(new Float32Array(HITS * 4), 4)
  const strip = new THREE.InstancedBufferGeometry()
  strip.setAttribute('position', quad.getAttribute('position'))
  strip.setIndex(quad.getIndex())
  strip.setAttribute('struck', struck)
  strip.setAttribute('smear', smear)
  const hits = overlay(strip, {
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 struck, smear;
      uniform float uAspect;
      varying vec2 vAt, vScreen, vWay;
      varying vec4 vHit;
      void main() {
        float age = struck.w, left = 1.0 - age / smear.w, size = struck.z * smoothstep(0.0, 0.03, age) * smoothstep(0.0, 0.45, left);
        float reach = smear.z * (0.3 + 0.7 * exp(-age * 2.2));
        vWay = smear.xy;
        vAt = vec2(position.x > 0.0 ? 1.4 : -1.4 - reach, position.y * 1.4);
        vScreen = struck.xy + (vWay * vAt.x + vec2(-vWay.y, vWay.x) * vAt.y) * size / vec2(uAspect, 1.0);
        vHit = vec4(size, reach, fract(struck.z * 7919.0) * 30.0, age);
        gl_Position = left > 0.0 && size > 0.0 ? vec4(vScreen * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uBeneath;
      uniform float uAspect;
      varying vec2 vAt, vScreen, vWay;
      varying vec4 vHit;
      ${NOISE}
      void main() {
        float behind = clamp(-vAt.x / max(vHit.y, 0.01), 0.0, 1.0), broken = noise(vec2(vAt.x * 1.1 + vHit.z, vHit.z));
        float width = mix(1.0, 0.16, sqrt(behind)) * mix(1.0, smoothstep(0.2, 0.55, broken), smoothstep(0.1, 0.35, behind) * smoothstep(0.1, 0.7, vHit.w));
        vec2 p = vec2(vAt.x > 0.0 ? vAt.x : min(vAt.x + vHit.y, 0.0), vAt.y / max(width, 0.02));
        float r = length(p), edge = fwidth(r) * 1.2, body = 1.0 - smoothstep(1.0 - edge, 1.0 + edge * 0.3, r);
        if (body < 0.01) discard;
        vec2 lean = (vWay * p.x + vec2(-vWay.y, vWay.x) * p.y) * (0.35 + 0.65 * r * r);
        vec3 c = texture2D(uBeneath, clamp(vScreen - lean * (vHit.x * 3.0 + 0.09) / vec2(uAspect, 1.0), 0.002, 0.998)).rgb;
        c *= 1.0 - 0.55 * smoothstep(0.4, 1.0, r) * smoothstep(-0.9, 0.6, lean.y);
        c += 0.26 * smoothstep(0.3, 0.9, r) * smoothstep(0.15, 0.8, -lean.y);
        gl_FragColor = vec4(c, body);
      }`,
  }, 102)

  let due = 0, next = 0
  const falling = new THREE.Vector3(), turn = new THREE.Quaternion()
  function rainOn(dt, camera, fall, amount) {
    falling.copy(fall).applyQuaternion(turn.copy(camera.quaternion).invert())
    const facing = Math.max(falling.z / falling.length(), 0.18)
    due = Math.min(due + dt * amount * HITS_PER_SECOND * facing ** 4 * Math.min(falling.length() / 16, 1.3), 40)
    const tall = Math.tan(camera.fov * Math.PI / 360)
    for (; due >= 1; due--) {
      const x = Math.random(), y = Math.random()
      const across = falling.x + (x * 2 - 1) * tall * camera.aspect * falling.z, down = falling.y + (y * 2 - 1) * tall * falling.z, pace = Math.hypot(across, down)
      struck.setXYZW(next, x, y, 0.0055 + 0.0085 * Math.random() ** 2, 0)
      smear.setXYZW(next, across / pace, down / pace, 3 + 8 * Math.min(pace / 12, 1) * (0.5 + Math.random()), 1 + 1.6 * Math.random())
      next = (next + 1) % HITS
    }
  }

  function scatter() {
    for (let i = 0; i < DROPS; i++) {
      const running = i < RUNNERS, size = running ? 0.010 + 0.005 * Math.random() : 0.003 + 0.010 * Math.random() ** 2 + 0.024 * Math.random() ** 7
      spots.setXYZW(i, Math.random(), running ? 0.45 + 0.6 * Math.random() : Math.random(), size, Math.random() * 40)
      traits.setXY(i, running ? 0.25 * Math.random() : Math.random() * 0.75, running ? 0.05 + 0.11 * Math.random() : 0)
    }
    spots.needsUpdate = traits.needsUpdate = true
    uniforms.uTime.value = 0
  }

  const { uWet, uFilm, uTime, uAspect } = uniforms
  return {
    meshes: [film, drops, hits],
    update(dt, depth, camera, rain) {
      uAspect.value = camera.aspect
      let hit = false
      for (let i = 0; i < HITS; i++) {
        struck.setW(i, struck.getW(i) + dt)
        hit ||= struck.getW(i) < smear.getW(i)
      }
      if (rain && depth <= 0) rainOn(dt, camera, rain.fall, rain.amount())
      struck.needsUpdate = smear.needsUpdate = true
      hits.visible = hit && depth <= 0
      if (depth > 0) {
        if (uWet.value < 1) scatter()
        uWet.value = uFilm.value = 1
      } else {
        uTime.value += dt
        uWet.value = Math.max(uWet.value - dt / DRYING, 0)
        uFilm.value = uFilm.value < 0.01 ? 0 : uFilm.value * Math.exp(-3.2 * dt)
      }
      film.visible = depth <= 0 && uFilm.value > 0
      drops.visible = depth <= 0 && uWet.value > 0
    },
    dry() {
      uWet.value = uFilm.value = 0
      smear.array.fill(0)
      film.visible = drops.visible = hits.visible = false
    },
  }
}
