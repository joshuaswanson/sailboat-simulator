import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createSea, createSky, flash, squall, updateSquall, setForce, weather, waterHeight } from './sea.js'
import { createSpray, createSpindrift, createRain, rainfall } from './weather.js'
import { createLightning } from './lightning.js'
import { createHelmView } from './helm.js'
import { createDeckWater } from './deck.js'
import { soak } from './wetness.js'
import { createSound } from './sound.js'
import { rig, animateRig } from './rigging.js'
import { Ship } from './ship.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const MIDSHIPS = 6.0
const LIGHT = new THREE.Vector3(0.62, 0.42, -0.66).normalize()
const UP = new THREE.Vector3(0, 1, 0)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.toneMapping = THREE.NeutralToneMapping
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
document.body.prepend(renderer.domElement)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 4000)
const sky = createSky(LIGHT)
const skyOnly = new THREE.Scene()
const reflections = new THREE.PMREMGenerator(renderer)
const ambient = new THREE.HemisphereLight(0xb9c6cf, 0x3b4c50, 1)
scene.environmentIntensity = 1.55
scene.add(ambient)

const sun = new THREE.DirectionalLight(0xfff0dc, 1.5)
sun.castShadow = true
sun.shadow.mapSize.set(4096, 4096)
sun.shadow.bias = -0.0003
sun.shadow.normalBias = 0.02
sun.shadow.radius = 5
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 14, bottom: -12, near: 1, far: 70 })
sun.position.copy(LIGHT).multiplyScalar(32).add(new THREE.Vector3(0, 5, 0))
sun.target.position.set(0, 5, 0)
scene.add(sun, sun.target)

let surroundings
function light() {
  flash.value.z = 0
  sky.update(0)
  skyOnly.add(sky.mesh)
  const next = reflections.fromScene(skyOnly, 0.02, 1, 1000)
  scene.add(sky.mesh)
  scene.environment = next.texture
  surroundings?.dispose()
  surroundings = next
  sun.intensity = lerp(1.5, 3.4, weather.fair) * (1 - 0.7 * squall.value)
  scene.environmentIntensity = lerp(1.55, 0.8, weather.fair)
}

const NAMES = ['Calm', 'Light air', 'Light breeze', 'Gentle breeze', 'Moderate breeze', 'Fresh breeze', 'Strong breeze', 'Near gale', 'Gale', 'Strong gale', 'Storm', 'Violent storm']
const slider = document.querySelector('#storm input'), label = document.querySelector('#storm output')
let wanted = Number(slider.value), lit = -1
const showForce = () => {
  wanted = Number(slider.value)
  label.textContent = `Force ${Math.round(wanted)} · ${NAMES[Math.round(wanted)]}`
}
slider.addEventListener('input', showForce)
slider.addEventListener('pointerup', () => slider.blur())
showForce()
setForce(wanted)

let litSquall = 0
function changeWeather(t, dt) {
  updateSquall(t, dt)
  if (Math.abs(wanted - weather.force) > 0.002) setForce(weather.force + (wanted - weather.force) * (1 - Math.exp(-2.2 * dt)))
  if (Math.abs(weather.force - lit) > 0.12 || Math.abs(squall.value - litSquall) > 0.12) {
    lit = weather.force
    litSquall = squall.value
    light()
  }
}

const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.dampingFactor = 0.06
controls.zoomToCursor = true
controls.minDistance = 0.8
controls.maxDistance = 90
controls.maxPolarAngle = 1.62
controls.autoRotate = true
controls.autoRotateSpeed = 0.35
controls.target.set(0, 5.2, 0)

const HELM = { KeyA: 1, ArrowLeft: 1, KeyD: -1, ArrowRight: -1 }, THROTTLE = { KeyW: 1, ArrowUp: 1, KeyS: -1, ArrowDown: -1 }
const held = new Set(), steering = document.querySelectorAll('#steering button'), views = document.querySelectorAll('#view button')
const ship = new Ship(), boat = ship.group
let chasing = false, steered = false, auto = true
function setAuto(on) {
  auto = on
  steering.forEach(b => b.setAttribute('aria-pressed', (b.value === 'auto') === on))
  if (on) return ship.holdCourse()
  if (!steered) chasing = true
  steered = true
  controls.autoRotate = false
}
steering.forEach(b => b.addEventListener('click', () => { setAuto(b.value === 'auto'); b.blur() }))
setAuto(true)

const helm = createHelmView(renderer.domElement, ship)
const under = document.getElementById('under')
let aboard = false
function setAboard(on) {
  aboard = on
  helm.setActive(on)
  controls.enabled = !on
  under.style.opacity = 0
  views.forEach(b => b.setAttribute('aria-pressed', (b.value === 'helm') === on))
  resize()
}
views.forEach(b => b.addEventListener('click', () => { setAboard(b.value === 'helm'); b.blur() }))
addEventListener('keydown', e => { if (e.code === 'Escape' && aboard) setAboard(false) })
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || !(e.code in HELM || e.code in THROTTLE)) return
  e.preventDefault()
  slider.blur()
  held.add(e.code)
  if (auto) setAuto(false)
})
addEventListener('keyup', e => held.delete(e.code))
addEventListener('blur', () => held.clear())
controls.addEventListener('start', () => {
  controls.autoRotate = false
  chasing = false
})
const pressed = keys => clamp([...held].reduce((sum, code) => sum + (keys[code] ?? 0), 0), -1, 1)

scene.add(boat)
const spray = createSpray(ship.velocity)
const spindrift = createSpindrift(spray, ship.velocity)
const rain = createRain(ship.velocity)
const sound = createSound(document.getElementById('sound'))
const pauseButton = document.getElementById('pause')
let paused = false
function setPaused(on) {
  paused = on
  sound.hold(on)
  pauseButton.setAttribute('aria-pressed', String(on))
  pauseButton.setAttribute('aria-label', on ? 'Play' : 'Pause')
}
pauseButton.addEventListener('click', () => { setPaused(!paused); pauseButton.blur() })
addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || e.target.closest?.('button')) return
  e.preventDefault()
  setPaused(!paused)
})
const lightning = createLightning(sound.thunder)
scene.add(spray.points, rain.lines, ...lightning.objects)

function resize() {
  const ratio = Math.min(devicePixelRatio, 1.6)
  renderer.setPixelRatio(ratio)
  renderer.setSize(innerWidth, innerHeight)
  for (const view of [camera, helm.camera]) {
    view.aspect = innerWidth / innerHeight
    view.updateProjectionMatrix()
  }
}
addEventListener('resize', resize)
setAboard(false)

const point = new THREE.Vector3(), velocity = new THREE.Vector3()
const pick = (sheet, mist) => { const r = Math.random(); return r < sheet ? 'sheet' : r < sheet + mist ? 'mist' : 'drop' }
const DECKS = [[4.3, 8.9, 1.05, 1.68], [9.4, 11.4, 0.75, 1.18], [1.9, 4.1, 0.85, 0.82], [5, 9, 1.55, 0.93]]
function pelt(dt) {
  for (let i = 0; i < squall.value * 900 * dt; i++) {
    const [from, to, half, height] = DECKS[Math.floor(Math.random() * DECKS.length)]
    boat.localToWorld(point.set(from + (to - from) * Math.random() - MIDSHIPS, height, (Math.random() * 2 - 1) * half))
    spray.emit(point, velocity.set(0, 0.7 + 0.8 * Math.random(), 0), 0.8, 'drop')
  }
}

let drenched = 0, slam = 0, lastDepth = 0, soaked = 0, lastRoll = 0
function splashDown() {
  const roll = Math.abs(ship.roll.value), falling = lastRoll < 1.25 && roll >= 1.25
  lastRoll = roll
  if (!falling) return
  sound.splash(1)
  const side = Math.sign(ship.roll.value)
  for (let i = 0; i < 5000; i++) {
    const alongMast = Math.random() < 0.35
    boat.localToWorld(alongMast ? point.set(2.2 + (Math.random() - 0.5) * 2, 2 + Math.random() * 13, side) : point.set((Math.random() - 0.5) * 11, 0.8, side * 1.6))
    point.y = waterHeight(point.x, point.z)
    const power = 0.3 + Math.random()
    velocity.set((Math.random() - 0.5) * 3, 6.5 * power, side * 4.5 * power * Math.random()).applyAxisAngle(UP, ship.heading)
    spray.emit(point, velocity, 2.2, pick(0.16, 0.12))
  }
}
function throwSpray(dt) {
  const bold = Math.min(weather.gale, 1.5)
  boat.localToWorld(point.set(5.7, 0.35, 0))
  const depth = waterHeight(point.x, point.z) - point.y, rate = (depth - lastDepth) / Math.max(dt, 1e-3)
  lastDepth = depth
  const hit = depth > -0.25 && depth < 1.6 ? clamp((rate - 0.5) / 2.2, 0, 1) * Math.min(1, 0.15 + bold) : 0
  slam = Math.max(slam * Math.exp(-dt * 1.6), hit)
  const amount = (slam ** 1.4 * 5200 + (depth > -0.3 ? 140 * bold : 0)) * dt
  for (let i = 0; i < amount; i++) {
    const side = Math.random() < 0.5 ? -1 : 1, back = Math.random() ** 1.5 * 3.6
    boat.localToWorld(point.set(5.85 - back, 0, side * (0.10 + back * 0.33)))
    point.y = Math.max(waterHeight(point.x, point.z), point.y)
    const power = (0.35 + slam) * (0.35 + Math.random() * 0.8)
    velocity.set(1.6 * power - 1.0, 9.6 * power, side * 4.6 * power).applyAxisAngle(UP, ship.heading)
    spray.emit(point, velocity, 1.3 + 1.6 * slam, pick(0.16, 0.05))
  }

  soaked = Math.max(soaked * Math.exp(-dt * 0.75), clamp(ship.buried * 2.2, 0, 1))
  if (ship.buried < 0.1) for (let i = 0; i < soaked * 900 * dt; i++) {
    const x = 1.2 + Math.random() * 4.0, side = Math.random() < 0.5 ? -1 : 1
    boat.localToWorld(point.set(x, 1.0 + 0.09 * x, side * (1.72 - 0.052 * (x - 1.2) ** 2 - 0.03 * x)))
    velocity.set(-1.2, 0.3, side * (0.7 + Math.random())).applyAxisAngle(UP, ship.heading)
    spray.emit(point, velocity, 0.6, 'drop')
  }
  if (Math.random() < dt * 0.35 * bold) {
    boat.localToWorld(point.set(-3 + Math.random() * 6, 0.2, -1.85 * ship.tack))
    point.y = waterHeight(point.x, point.z)
    for (let i = 0; i < 130 * bold; i++) {
      const power = 0.4 + Math.random() * 0.8
      velocity.set(-1.5, 4.6 * power, -0.5 * power * ship.tack).applyAxisAngle(UP, ship.heading)
      point.x += (Math.random() - 0.5) * 0.12
      spray.emit(point, velocity, 1.4, pick(0.18, 0.05))
    }
  }
}

function splashAboard(water, dt) {
  water.lively(9000 * dt, (at, along, across, vigour) => {
    if (Math.random() > vigour) return
    boat.localToWorld(point.set(at.x - MIDSHIPS, at.y, at.z))
    velocity.set(along * 0.6, 0.8 + 2.2 * vigour * Math.random(), across * 0.6).applyAxisAngle(UP, ship.heading)
    spray.emit(point, velocity, 0.9, 'drop')
  })
}

const lift = new THREE.Vector3(), astern = new THREE.Vector3()
let lastHeading = 0
function turnWithBoat(dt) {
  const turned = ship.heading - lastHeading
  lastHeading = ship.heading
  camera.position.applyAxisAngle(UP, turned)
  controls.target.applyAxisAngle(UP, turned)
  if (!chasing) return
  const k = 1 - Math.exp(-1.5 * dt)
  astern.set(-32, 10, 11).applyAxisAngle(UP, ship.heading)
  const distance = lerp(camera.position.length(), astern.length(), k)
  camera.position.lerp(astern, k).setLength(distance)
  controls.target.lerp(point.set(0, 2.6, 0), k)
  if (camera.position.distanceTo(astern) < 0.4) chasing = false
}

function ride() {
  lift.copy(controls.target).applyAxisAngle(UP, -ship.heading).applyMatrix4(boat.matrix).sub(controls.target)
  const distance = camera.position.distanceTo(controls.target)
  lift.multiplyScalar(lerp(1, 0.3, smoothstep(distance, 4, 22)))
  const rest = camera.position.clone()
  camera.position.add(lift)
  camera.position.y = Math.max(camera.position.y, waterHeight(camera.position.x, camera.position.z, 1) + 0.55)
  camera.updateMatrixWorld()
  return () => { camera.position.copy(rest) }
}

async function start() {
  const bar = document.getElementById('bar')
  const [hull, deck, { scene: model }] = await Promise.all([
    fetch('hull.json').then(r => r.json()),
    fetch('deck.json').then(r => r.json()),
    new GLTFLoader().loadAsync('../la-vie-en-rose-storm.glb', e => { bar.firstChild.style.width = `${100 * e.loaded / (e.total || 47e6)}%` }),
  ])
  model.traverse(o => {
    if (!o.isMesh) return
    animateRig(o)
    const clear = o.material.transparent
    o.castShadow = !clear
    o.receiveShadow = true
    if (clear) o.material.depthWrite = false
    if (o.material.map) o.material.map.anisotropy = 8
  })
  model.position.x = -MIDSHIPS
  boat.add(model)
  const aboardWater = createDeckWater(deck, hull, LIGHT, MIDSHIPS)
  model.add(...aboardWater.meshes)
  const sea = createSea(hull, deck, LIGHT)
  scene.add(sea.mesh)

  camera.position.set(23, 6.0, 25).multiplyScalar(Math.max(1, 1.5 / camera.aspect))
  let t = 20, last = performance.now()
  for (let i = 0; i < 600; i++) ship.step(t += 0.02, 0.02)
  soak(60, { rain: rainfall(), wash: 0, warmth: 0 })
  bar.style.opacity = 0
  renderer.domElement.classList.add('ready')
  const advance = dt => {
    t += dt
    changeWeather(t, dt)
    lightning.update(dt, aboard ? helm.camera : camera)
    ship.step(t, dt, auto ? ship.autopilot() : pressed(HELM), auto ? 1 : pressed(THROTTLE))
    rig.uSailTime.value += dt * lerp(0.6, 1, Math.min(weather.gale, 1))
    rig.uSide.value = ship.side
    rig.uEase.value = ship.ease
    rig.uFlog.value = ship.flog
    const wash = Math.cos(ship.roll.value) > 0.3 ? clamp(ship.buried * 1.5 + 0.35 * slam, 0, 1) : 1
    drenched = Math.max(drenched * Math.exp(-0.4 * dt), lerp(drenched, wash, 1 - Math.exp(-7 * dt)))
    aboardWater.update(t, dt, ship, model)
    ship.flood = aboardWater.flow.volume
    splashAboard(aboardWater, dt)
    soak(dt, { rain: rainfall(), wash: Math.max(drenched, 0.7 * slam), warmth: weather.fair })
    const run = dt * (0.8 + 2.6 * drenched)
    rig.uFlow.value.x += run
    rig.uFlow.value.y -= run * 0.45 * ship.side
    rig.uWheel.value = -ship.rudder * 4.5
    throwSpray(dt)
    splashDown()
    pelt(dt)
    spindrift()
    spray.update(dt)
    sky.update(t)
    rain.update(dt)
    sea.update(t, model, slam, ship.trail)
    turnWithBoat(dt)
  }
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    if (!paused) advance(dt)
    const turning = controls.autoRotate
    if (paused) controls.autoRotate = false
    controls.update()
    controls.autoRotate = turning
    const listener = aboard ? helm.camera : camera, depth = aboard ? Math.max(helm.update(dt), aboardWater.depthOver(helm.camera.position, model)) : -1
    if (!paused) sound.update(t, { ship, slam, pool: aboardWater.flow, camera: listener, aboard, depth })
    if (aboard) {
      under.style.opacity = clamp(depth * 5 + 0.3, 0, 0.96)
      spray.resize(renderer.domElement.height, helm.camera.fov)
      return renderer.render(scene, helm.camera)
    }
    spray.resize(renderer.domElement.height, camera.fov)
    const restore = ride()
    renderer.render(scene, camera)
    restore()
  })
}

start().catch(e => {
  document.getElementById('bar').style.opacity = 0
  document.getElementById('error').textContent = 'The model could not be loaded'
  console.error(e)
})
