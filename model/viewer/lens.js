import * as THREE from 'three'
import { Beads } from './beads.js'
import { beneath, lookBeneath } from './beneath.js'
import { waterEdge } from './waterline.js'

const CAPACITY = 2200
const LEFT_BY_THE_SEA = 420
const HITS_PER_SECOND = 900

const NOISE = /* glsl */`
  uniform vec3 uWaterEdge;
  bool drowned(vec2 screen) { return dot(vec3(screen * 2.0 - 1.0, 1.0), uWaterEdge) > 0.0; }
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
  const uniforms = { uBeneath: beneath.uBeneath, uWaterEdge: waterEdge, uFilm: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 } }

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
        if (drowned(vUv)) discard;
        float here = sheet(vUv), e = 0.003;
        vec2 slope = vec2(sheet(vUv + vec2(e / uAspect, 0.0)) - here, sheet(vUv + vec2(0.0, e)) - here) / e;
        gl_FragColor = vec4(texture2D(uBeneath, clamp(vUv - slope * uFilm * 0.0038, 0.002, 0.998)).rgb, min(uFilm * 3.0, 1.0));
      }`,
  }, 100)

  const beads = new Beads(CAPACITY), round = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4), drawn = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3)
  const quad = new THREE.InstancedBufferGeometry()
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  quad.setIndex([0, 1, 2, 0, 2, 3])
  quad.setAttribute('round', round.setUsage(THREE.DynamicDrawUsage))
  quad.setAttribute('drawn', drawn.setUsage(THREE.DynamicDrawUsage))
  const drops = overlay(quad, {
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 round;
      attribute vec3 drawn;
      uniform float uAspect;
      varying vec2 vAt, vScreen, vWay;
      varying vec3 vDrop;
      void main() {
        vWay = drawn.xy;
        vAt = vec2(position.x > 0.0 ? 1.4 : -1.4 - drawn.z, position.y * 1.4);
        vScreen = (round.xy + (vWay * vAt.x + vec2(-vWay.y, vWay.x) * vAt.y) * round.z) / vec2(uAspect, 1.0);
        vDrop = vec3(round.z, drawn.z, round.w);
        gl_Position = vec4(vScreen * 2.0 - 1.0, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uBeneath;
      uniform float uAspect;
      varying vec2 vAt, vScreen, vWay;
      varying vec3 vDrop;
      ${NOISE}
      void main() {
        if (drowned(vScreen)) discard;
        float reach = vDrop.y, behind = clamp(-vAt.x / max(reach, 0.01), 0.0, 1.0), stretched = smoothstep(0.0, 1.5, reach);
        float width = mix(1.0, mix(1.0, 0.10, pow(behind, 0.3)), stretched) * mix(1.0, 0.7 + 0.5 * noise(vec2(vAt.x * 1.3 + vDrop.z, vDrop.z)), smoothstep(0.15, 0.4, behind) * stretched);
        vec2 p = vec2(vAt.x > 0.0 ? vAt.x : min(vAt.x + reach, 0.0), vAt.y / width);
        p += vec2(sin(vAt.y * 1.7 + vDrop.z), sin(vAt.x * 1.9 + vDrop.z * 1.7)) * 0.13 * smoothstep(0.004, 0.014, vDrop.x) * (1.0 - stretched);
        float r = length(p), edge = fwidth(r) * 1.2, body = 1.0 - smoothstep(1.0 - edge, 1.0 + edge * 0.3, r);
        if (body < 0.01) discard;
        vec2 lean = (vWay * p.x + vec2(-vWay.y, vWay.x) * p.y) * (0.35 + 0.65 * r * r);
        vec3 c = texture2D(uBeneath, clamp(vScreen - lean * (vDrop.x * 3.0 + 0.07) / vec2(uAspect, 1.0), 0.002, 0.998)).rgb;
        c *= 1.0 - 0.5 * smoothstep(0.5, 1.0, r) * smoothstep(-0.9, 0.7, lean.y);
        c += 0.22 * smoothstep(0.35, 0.95, r) * smoothstep(0.2, 0.9, -lean.y);
        gl_FragColor = vec4(c, body);
      }`,
  }, 101)

  function draw() {
    const { x, y, r, u, v, wayX, wayY, smear, seed, count } = beads
    for (let i = 0; i < count; i++) {
      const speed = Math.hypot(u[i], v[i]), trailing = Math.min(speed * 12, 7), running = trailing > smear[i] && speed > 0
      round.setXYZW(i, x[i], y[i], r[i], seed[i])
      drawn.setXYZ(i, running ? u[i] / speed : wayX[i], running ? v[i] / speed : wayY[i], Math.max(trailing, smear[i]))
    }
    quad.instanceCount = count
    round.needsUpdate = drawn.needsUpdate = true
  }

  let due = 0, soaked = false
  const falling = new THREE.Vector3(), down = new THREE.Vector3(), turn = new THREE.Quaternion()
  function rainOn(dt, camera, fall, amount) {
    falling.copy(fall).applyQuaternion(turn)
    const facing = Math.max(falling.z / falling.length(), 0.18)
    due = Math.min(due + dt * amount * HITS_PER_SECOND * facing ** 4 * Math.min(falling.length() / 16, 1.3), 60)
    const tall = Math.tan(camera.fov * Math.PI / 360)
    for (; due >= 1; due--) {
      const x = Math.random(), y = Math.random()
      const across = falling.x + (x * 2 - 1) * tall * camera.aspect * falling.z, along = falling.y + (y * 2 - 1) * tall * falling.z, pace = Math.hypot(across, along) || 1
      beads.add(x * camera.aspect, y, 0.0028 + 0.0062 * Math.random() ** 2.5, { wayX: across / pace, wayY: along / pace, smear: 3 + 9 * Math.min(pace / 12, 1) * (0.5 + Math.random()) })
    }
  }

  function surface(aspect) {
    for (let i = 0; i < LEFT_BY_THE_SEA; i++) beads.add(Math.random() * aspect, Math.random(), 0.003 + 0.010 * Math.random() ** 2 + 0.012 * Math.random() ** 7)
    uniforms.uTime.value = 0
  }

  const { uFilm, uTime, uAspect } = uniforms
  return {
    meshes: [film, drops],
    update(dt, depth, camera, rain) {
      uAspect.value = camera.aspect
      if (depth > 0) {
        soaked = true
        uFilm.value = 1
        beads.clear()
      } else {
        if (soaked) surface(camera.aspect)
        soaked = false
        uTime.value += dt
        uFilm.value = uFilm.value < 0.01 ? 0 : uFilm.value * Math.exp(-3.2 * dt)
        turn.copy(camera.quaternion).invert()
        down.set(0, -1, 0).applyQuaternion(turn)
        if (dt > 0) {
          if (rain) rainOn(dt, camera, rain.fall, rain.amount())
          beads.step(dt, down.x, down.y, camera.aspect)
        }
        draw()
      }
      film.visible = depth <= 0 && uFilm.value > 0
      drops.visible = depth <= 0 && beads.count > 0
    },
    dry() {
      beads.clear()
      soaked = false
      uFilm.value = 0
      film.visible = drops.visible = false
    },
  }
}
