import * as THREE from 'three'
import { flash, weather } from './sea.js'

const FIRST_FORCE = 8.6
const SECTIONS = 700
const COLOUR = new THREE.Color(0.72, 0.80, 1.0)

function jagged(from, to, roughness, levels) {
  let path = [from, to]
  for (let level = 0; level < levels; level++) {
    const finer = [path[0]]
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], reach = Math.hypot(b[0] - a[0], b[1] - a[1]) * roughness
      finer.push([(a[0] + b[0]) / 2 + (Math.random() - 0.5) * reach, (a[1] + b[1]) / 2 + (Math.random() - 0.5) * reach * 0.5], b)
    }
    path = finer
  }
  return path
}

function growBolt(height) {
  const trunk = jagged([(Math.random() - 0.5) * height * 0.7, height], [0, -6], 0.42, 7)
  const limbs = [{ path: trunk, strength: 1 }]
  for (let i = 0; i < 6; i++) {
    const at = trunk[Math.floor((0.12 + 0.6 * Math.random()) * trunk.length)], length = height * (0.12 + 0.24 * Math.random())
    const lean = (Math.random() < 0.5 ? -1 : 1) * (0.5 + 0.7 * Math.random())
    const tip = [at[0] + Math.sin(lean) * length, Math.max(at[1] - Math.cos(lean) * length, 12)]
    limbs.push({ path: jagged(at, tip, 0.45, 5), strength: 0.62 + 0.25 * Math.random() })
  }
  return limbs
}

export function createLightning(onStrike) {
  const position = new Float32Array(SECTIONS * 12), look = new Float32Array(SECTIONS * 12), index = []
  for (let i = 0; i < SECTIONS; i++) index.push(...[0, 1, 2, 2, 1, 3].map(k => i * 4 + k))
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('look', new THREE.BufferAttribute(look, 3))
  geometry.setIndex(index)
  const uniforms = { uGlow: { value: 0 }, uHeight: { value: 1 } }
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: /* glsl */`
      attribute vec3 look;
      varying vec3 vLook;
      void main() { vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uGlow, uHeight;
      varying vec3 vLook;
      void main() {
        float d = abs(vLook.x), strength = vLook.y * uGlow * (1.0 - smoothstep(0.72, 1.0, vLook.z / uHeight));
        float core = 1.0 - smoothstep(0.08, 0.20, d), halo = pow(1.0 - d, 3.0) * 0.55;
        gl_FragColor = vec4((vec3(0.92, 0.95, 1.0) * core + vec3(0.50, 0.60, 0.92) * halo) * strength, 1.0);
      }`,
  }))
  mesh.frustumCulled = false
  mesh.visible = false
  const light = new THREE.DirectionalLight(COLOUR, 0)

  const drawBolt = height => {
    let s = 0
    for (const { path, strength } of growBolt(height)) for (let i = 1; i < path.length && s < SECTIONS; i++, s++) {
      const a = path[i - 1], b = path[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const width = 8.5 * strength ** 2, nx = -(b[1] - a[1]) / length * width, ny = (b[0] - a[0]) / length * width
      position.set([a[0] - nx, a[1] - ny, 0, a[0] + nx, a[1] + ny, 0, b[0] - nx, b[1] - ny, 0, b[0] + nx, b[1] + ny, 0], s * 12)
      look.set([-1, strength, a[1], 1, strength, a[1], -1, strength, b[1], 1, strength, b[1]], s * 12)
    }
    geometry.setDrawRange(0, s * 6)
    geometry.attributes.position.needsUpdate = geometry.attributes.look.needsUpdate = true
    uniforms.uHeight.value = height
  }

  const facing = new THREE.Vector3()
  let wait = 2, age = Infinity, second = 0, power = 0, forked = false
  const strike = camera => {
    camera.getWorldDirection(facing)
    const ahead = Math.atan2(facing.z, facing.x), inView = Math.random() < 0.7
    const bearing = ahead + (Math.random() - 0.5) * (inView ? 0.95 : 2 * Math.PI), distance = 1000 + 900 * Math.random()
    flash.value.set(Math.cos(bearing), Math.sin(bearing), 0)
    light.position.set(flash.value.x * 30, 12, flash.value.y * 30)
    mesh.position.set(flash.value.x * distance, 0, flash.value.y * distance)
    mesh.rotation.y = -bearing - Math.PI / 2
    forked = Math.random() < 0.65
    if (forked) drawBolt(330 + 130 * Math.random())
    power = (forked ? 0.75 : 0.5) + 0.25 * Math.random()
    second = 0.38 + 0.2 * Math.random()
    age = 0
    onStrike({ distance, bearing, forked, power, camera })
  }

  return {
    objects: [mesh, light],
    update(dt, camera) {
      const fury = THREE.MathUtils.clamp((weather.force - FIRST_FORCE) / (11 - FIRST_FORCE), 0, 1)
      age += dt
      if (fury > 0 && (wait -= dt) < 0) {
        strike(camera)
        wait = THREE.MathUtils.lerp(11, 3.2, fury) * (0.5 + Math.random())
      }
      const glow = power * (Math.exp(-age * 7) + (age > second ? 0.7 * Math.exp(-(age - second) * 5) : 0))
      flash.value.z = glow > 0.004 ? glow : 0
      light.intensity = flash.value.z * 1.6
      mesh.visible = forked && glow > 0.02
      uniforms.uGlow.value = Math.min(1, glow * 1.8)
    },
  }
}
