import * as THREE from 'three'
import { breaker } from './breaker.js'
import { WIND, squall, weather, waterHeight } from './sea.js'

function tornWater() {
  const n = 256, value = new Float32Array(n * n * 2)
  let gain = 0.5, total = 0
  for (const cells of [4, 8, 16, 32, 64]) {
    const lattice = [0, 1].map(() => Float32Array.from({ length: cells * cells }, Math.random))
    const at = (l, x, y) => lattice[l][(y % cells) * cells + x % cells]
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n * cells, v = y / n * cells, i = Math.floor(u), j = Math.floor(v)
      const a = (u - i) ** 2 * (3 - 2 * (u - i)), b = (v - j) ** 2 * (3 - 2 * (v - j))
      const smooth = l => (at(l, i, j) * (1 - a) + at(l, i + 1, j) * a) * (1 - b) + (at(l, i, j + 1) * (1 - a) + at(l, i + 1, j + 1) * a) * b
      const o = (y * n + x) * 2
      value[o] += gain * (1 - Math.abs(2 * smooth(0) - 1)) ** 2
      value[o + 1] += gain * smooth(1)
    }
    total += gain
    gain *= 0.62
  }
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = 255 * value[i * 2] / total
    data[i * 4 + 1] = 255 * value[i * 2 + 1] / total
  }
  const t = new THREE.DataTexture(data, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

const KINDS = {
  drop: { id: 0, size: () => 0.008 + 0.020 * Math.random() ** 2, life: () => 0.6 + Math.random() * 1.1, drag: 0.35, gravity: 9.81, growth: 0 },
  sheet: { id: 1, size: () => 0.09 + 0.24 * Math.random() ** 1.5, life: () => 0.35 + Math.random() * 0.55, drag: 0.6, gravity: 9.81, growth: 1.5 },
  burst: { id: 1.25, size: () => 0.12 + 0.34 * Math.random() ** 1.5, life: () => 0.6 + Math.random() * 0.8, drag: 0.5, gravity: 9.81, growth: 1.3 },
  mist: { id: 2, size: () => 0.5 + 0.8 * Math.random(), life: () => 0.8 + Math.random() * 1.1, drag: 1.3, gravity: 3.5, growth: 2.2 },
}

export function createSpray(drift, capacity = 22000) {
  const position = new Float32Array(capacity * 3), velocity = new Float32Array(capacity * 3), look = new Float32Array(capacity * 4)
  const life = new Float32Array(capacity).fill(1), size = new Float32Array(capacity), kinds = new Array(capacity).fill(KINDS.drop)
  look.fill(1)
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const attributes = Object.entries({ centre: [position, 3], velocity: [velocity, 3], look: [look, 4] }).map(([name, [array, width]]) => {
    const a = new THREE.InstancedBufferAttribute(array, width).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute(name, a)
    return a
  })
  const uniforms = { uTorn: { value: tornWater() }, uPixel: { value: 0.001 } }
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec3 centre, velocity;
      attribute vec4 look;
      uniform float uPixel;
      varying vec2 vUv;
      varying vec3 vLook;
      varying float vFade;
      void main() {
        vec4 p = viewMatrix * vec4(centre, 1.0);
        vec3 v = mat3(viewMatrix) * velocity;
        float kind = look.z, size = look.x, distance = max(-p.z, 0.1);
        vec2 heading = length(v.xy) > 0.01 ? normalize(v.xy) : vec2(0.0, 1.0), across = vec2(-heading.y, heading.x);
        float width = size, reach = size;
        vFade = smoothstep(0.4, 2.5, distance);
        if (kind < 0.5) {
          width = max(size, uPixel * distance * 0.6);
          vFade *= clamp(size / width * 1.6, 0.0, 1.0);
          reach = width + length(v.xy) * 0.016;
        } else {
          reach = size * (1.0 + min(length(v.xy) * 0.07, 0.8));
        }
        p.xy += across * position.x * width + heading * position.y * reach;
        vUv = position.xy;
        vLook = look.yzw;
        gl_Position = look.y >= 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uTorn;
      varying vec2 vUv;
      varying vec3 vLook;
      varying float vFade;
      void main() {
        float age = vLook.x, kind = vLook.y, seed = vLook.z, r = length(vUv), alpha;
        vec3 water = vec3(0.50, 0.545, 0.555);
        if (kind < 0.5) {
          float taper = 1.0 - smoothstep(0.3, 1.0, abs(vUv.x) / max(0.15, 1.0 - 0.75 * abs(vUv.y - 0.25)));
          alpha = taper * (1.0 - smoothstep(0.65, 1.0, abs(vUv.y))) * 0.62 * (1.0 - age * age);
        } else {
          vec2 at = vUv * vec2(0.36, 0.27) + vec2(fract(seed * 7.13), fract(seed * 3.71));
          vec2 torn = texture2D(uTorn, at).rg, fine = texture2D(uTorn, at * 3.1 + 0.4).rg;
          float ragged = r + (torn.g - 0.5) * 1.1;
          if (kind < 1.5) {
            float body = torn.r * 0.62 + fine.r * 0.48 + (1.0 - ragged) * 0.34 - age * 0.62;
            alpha = smoothstep(0.50, 0.78, body) * (1.0 - smoothstep(0.45, 1.0, r)) * 0.62;
            water = mix(vec3(0.36, 0.42, 0.43), vec3(0.62, 0.65, 0.655), smoothstep(0.52, 0.80, body));
            if (kind > 1.1) {
              alpha *= 1.5;
              water = mix(vec3(0.66, 0.74, 0.78), vec3(0.97, 0.98, 0.98), smoothstep(0.50, 0.72, body));
            }
          } else {
            float wisps = smoothstep(0.30, 0.85, torn.g * 0.7 + fine.g * 0.45);
            alpha = wisps * (1.0 - smoothstep(0.1, 0.95, ragged)) * (1.0 - smoothstep(0.7, 1.0, r)) * 0.055 * smoothstep(0.0, 0.15, age) * (1.0 - age);
          }
        }
        alpha *= vFade;
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(water, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  let next = 0
  const emit = (p, v, spread, name, scale = 1) => {
    const i = next, kind = KINDS[name]
    next = (next + 1) % capacity
    for (let a = 0; a < 3; a++) {
      position[i * 3 + a] = p.getComponent(a) + (Math.random() - 0.5) * 0.3 * scale
      velocity[i * 3 + a] = v.getComponent(a) + (Math.random() - 0.5) * spread
    }
    kinds[i] = kind
    life[i] = kind.life() * Math.sqrt(scale)
    size[i] = kind.size() * scale
    look.set([size[i], 0, kind.id, Math.random()], i * 4)
  }
  return {
    points: mesh, emit,
    resize: (height, fov) => { uniforms.uPixel.value = 2 * Math.tan(fov * Math.PI / 360) / height },
    update(dt) {
      for (let i = 0; i < capacity; i++) {
        const l = i * 4, o = i * 3
        if (look[l + 1] >= 1) continue
        const kind = kinds[i], drag = kind.drag * dt, age = Math.min(look[l + 1] + dt / life[i], 1)
        velocity[o] += (WIND.x * weather.wind * 0.75 - drift.x - velocity[o]) * drag
        velocity[o + 1] -= velocity[o + 1] * drag + kind.gravity * dt
        velocity[o + 2] += (WIND.y * weather.wind * 0.75 - drift.y - velocity[o + 2]) * drag
        for (let a = 0; a < 3; a++) position[o + a] += velocity[o + a] * dt
        look[l] = size[i] * (1 + age * kind.growth)
        look[l + 1] = age
      }
      attributes.forEach(a => { a.needsUpdate = true })
    },
  }
}

export function createSpindrift(spray, drift) {
  const p = new THREE.Vector3(), v = new THREE.Vector3()
  return () => {
    if (weather.force < 6) return
    if (breaker.height > 1) for (let i = 0; i < 16; i++) {
      const aside = 28 * (Math.random() - 0.5), ahead = breaker.front * 0.5 * Math.random()
      const x = breaker.x + breaker.dx * ahead - breaker.dz * aside, z = breaker.z + breaker.dz * ahead + breaker.dx * aside
      if (Math.hypot(x, z) > 70) continue
      p.set(x, waterHeight(x, z, 5) + 0.1, z)
      v.set(breaker.dx * 11 - drift.x, 1.5 + 2.5 * Math.random(), breaker.dz * 11 - drift.y)
      for (let j = 0; j < 3; j++) spray.emit(p, v, 2.2, j ? 'mist' : 'sheet')
    }
    for (let i = 0; i < 26 + 70 * weather.hurricane; i++) {
      const a = Math.random() * 2 * Math.PI, r = 16 + 40 * Math.random()
      const x = r * Math.cos(a), z = r * Math.sin(a), y = waterHeight(x, z, 9)
      if (y < 1.75 * Math.max(weather.gale, 1)) continue
      p.set(x, y + 0.1, z)
      v.set(WIND.x * weather.wind * 0.58 - drift.x, 1.2 + Math.random(), WIND.y * weather.wind * 0.58 - drift.y)
      for (let j = 0; j < 3; j++) spray.emit(p, v, 1.6, j ? 'mist' : 'drop')
    }
  }
}

export const rainfall = () => THREE.MathUtils.clamp((weather.gale - 0.6) * 1.2, 0, 1)

export function createRain(drift, count = 30000) {
  const seed = new Float32Array(count * 6), end = new Float32Array(count * 2), order = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random()]
    seed.set([...s, ...s], i * 6)
    end[i * 2 + 1] = 1
    order[i * 2] = order[i * 2 + 1] = i / count
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(seed, 3))
  geometry.setAttribute('tail', new THREE.BufferAttribute(end, 1))
  geometry.setAttribute('order', new THREE.BufferAttribute(order, 1))
  const uniforms = { uAmount: { value: 0 }, uPour: squall, uFallen: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(0, -9.5, 0) } }
  const lines = new THREE.LineSegments(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `attribute float tail; uniform vec3 uFall, uFallen; attribute float order; uniform float uAmount, uPour; varying float vAlpha;
      void main() { vec3 box = vec3(34.0, 22.0, 34.0);
        vec3 p = mod(position * box + uFallen - cameraPosition, box) - box * 0.5;
        vAlpha = (1.0 - smoothstep(9.0, 17.0, length(p))) * smoothstep(0.8, 3.0, length(p)) * (1.0 - tail) * step(order, uAmount);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition - uFall * tail * (0.035 + 0.02 * uPour), 1.0); }`,
    fragmentShader: `varying float vAlpha; uniform float uPour; void main() { gl_FragColor = vec4(vec3(0.72, 0.76, 0.79), vAlpha * (0.30 + 0.12 * uPour)); }`,
  }))
  lines.frustumCulled = false
  return { lines, fall: uniforms.uFall.value, amount: () => uniforms.uAmount.value, update(dt) {
      uniforms.uAmount.value = 0.3 * rainfall() + 0.7 * squall.value
      const fall = uniforms.uFall.value
      fall.x = WIND.x * weather.wind * 0.58 - drift.x
      fall.z = WIND.y * weather.wind * 0.58 - drift.y
      uniforms.uFallen.value.addScaledVector(fall, dt)
    } }
}
