import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { createMurk, createSea, createSky, flash, seenHeight, squall, submerged, updateSquall, setForce, weather, waterHeight } from './sea.js'
import { createSpray, createSpindrift, createRain, rainfall } from './weather.js'
import { createLightning } from './lightning.js'
import { createHelmView } from './helm.js'
import { createDeckWater } from './deck.js'
import { createMainsail } from './mainsail.js'
import { createSounder, immersed } from './beneath.js'
import { createShark } from './shark.js'
import { createDolphins } from './dolphins.js'
import { createWhale } from './whale.js'
import { fill, onSetSail } from './title.js'
import { createPad } from './pad.js'
import { createWaterline } from './waterline.js'
import { createLens } from './lens.js'
import { soak } from './wetness.js'
import { createSound } from './sound.js'
import { rig, animateRig } from './rigging.js'
import { Ship } from './ship.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const MIDSHIPS = 6.0
const LOWEST = 1.1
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
const murk = createMurk()
scene.fog = murk.fog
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
rig.uSun.value.copy(LIGHT)

let surroundings
function light() {
  flash.value.z = 0
  submerged.value = 0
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

const NAMES = ['Calm', 'Light air', 'Light breeze', 'Gentle breeze', 'Moderate breeze', 'Fresh breeze', 'Strong breeze', 'Near gale', 'Gale', 'Strong gale', 'Storm', 'Violent storm', 'Hurricane']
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
controls.enablePan = false
controls.minDistance = 5
controls.maxDistance = 90
controls.maxPolarAngle = 1.7
controls.autoRotate = true
controls.autoRotateSpeed = 0.35
controls.target.set(0, 5.2, 0)

const HELM = { KeyA: 1, ArrowLeft: 1, KeyD: -1, ArrowRight: -1 }, THROTTLE = { KeyW: 1, ArrowUp: 1, KeyS: -1, ArrowDown: -1 }
const held = new Set(), steering = document.querySelectorAll('#steering button'), views = document.querySelectorAll('#view button')
const pad = createPad(document.getElementById('pad'))
const ship = new Ship(), boat = ship.group
let chasing = false, steered = false, auto = true
function setAuto(on) {
  auto = on
  steering.forEach(b => b.setAttribute('aria-pressed', (b.value === 'auto') === on))
  document.body.classList.toggle('steering', !on)
  pad.release()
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
  controls.enabled = !on && castOff === 1
  under.style.opacity = 0
  lens?.dry()
  views.forEach(b => b.setAttribute('aria-pressed', (b.value === 'helm') === on))
  resize()
}
views.forEach(b => b.addEventListener('click', () => { setAboard(b.value === 'helm'); b.blur() }))
addEventListener('keydown', e => { if (e.code === 'Escape' && aboard) setAboard(false) })
addEventListener('keydown', e => {
  if (!sailing || e.metaKey || e.ctrlKey || e.altKey || !(e.code in HELM || e.code in THROTTLE)) return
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
const pressed = (keys, push) => clamp([...held].reduce((sum, code) => sum + (keys[code] ?? 0), push), -1, 1)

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
  if (!sailing || e.code !== 'Space' || e.repeat || e.target.closest?.('button')) return
  e.preventDefault()
  setPaused(!paused)
})
const lightning = createLightning(sound.thunder)
const lens = createLens()
const waterline = createWaterline()
scene.add(spray.points, rain.lines, ...lens.meshes, waterline.mesh, ...lightning.objects)

const touchFirst = matchMedia('(pointer: coarse)').matches
document.body.classList.toggle('touch', touchFirst)
addEventListener('pointerdown', e => { if (e.pointerType === 'touch') document.body.classList.add('touch') }, true)

const TITLE_VIEW = new THREE.Spherical(43, 0.93, -0.55), UPRIGHT_TITLE_VIEW = new THREE.Spherical(47, 0.93, 0.5)
const SECONDS_TO_CAST_OFF = 3.2
const sailingView = new THREE.Spherical(), between = new THREE.Spherical()
let sailing = false, castOff = 0
function compose() {
  const beside = 1 - smoothstep(castOff, 0, 1), upright = innerHeight > innerWidth
  if (beside) camera.setViewOffset(innerWidth, innerHeight, upright ? 0 : -0.21 * innerWidth * beside, upright ? -0.17 * innerHeight * beside : 0, innerWidth, innerHeight)
  else camera.clearViewOffset()
  camera.updateProjectionMatrix()
}
function approach(dt) {
  if (sailing) castOff = Math.min(castOff + dt / SECONDS_TO_CAST_OFF, 1)
  const k = smoothstep(castOff, 0, 1), far = Math.max(1, 0.75 / camera.aspect)
  sailingView.setFromVector3(point.set(23, 6, 25).multiplyScalar(far).sub(controls.target))
  const title = camera.aspect < 1 ? UPRIGHT_TITLE_VIEW : TITLE_VIEW
  between.set(lerp(title.radius * far, sailingView.radius, k), lerp(title.phi, sailingView.phi, k), lerp(title.theta, sailingView.theta, k))
  camera.position.setFromSpherical(between).add(controls.target)
  compose()
  if (castOff === 1) controls.enabled = !aboard
}

let sharpness = 1.6
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, sharpness))
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  compose()
  helm.frame(camera.aspect)
}

const SLOWEST_FRAME = 1 / 32, FRAMES_JUDGED = 60
let judged = 0, spent = 0
function keepUp(seconds) {
  if (!touchFirst || sharpness <= 1 || seconds > 0.25) return
  spent += seconds
  if (++judged < FRAMES_JUDGED) return
  if (spent / judged > SLOWEST_FRAME) {
    sharpness = Math.max(1, sharpness - 0.2)
    resize()
  }
  judged = spent = 0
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

function splashOf(at, heading, power) {
  const c = Math.cos(heading), s = Math.sin(heading)
  for (let i = 0; i < 300 * power; i++) {
    const turn = Math.random() * 2 * Math.PI, out = (0.3 + 1.9 * Math.random()) * Math.sqrt(power), forward = 1.2 * Math.random(), r = Math.random()
    velocity.set(Math.cos(turn) * out + forward * c - ship.velocity.x, (0.8 + 4.2 * Math.random() ** 1.4) * Math.sqrt(power), Math.sin(turn) * out - forward * s - ship.velocity.y)
    spray.emit(at, velocity, 0.6, r < 0.55 ? 'burst' : r < 0.62 ? 'mist' : 'drop')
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
let lines
function halfBreadth(x, y) {
  const column = Math.round((x + MIDSHIPS) / lines.length * (lines.columns - 1)), row = Math.round((y - lines.bottom) / (lines.top - lines.bottom) * (lines.rows - 1))
  return column < 0 || column >= lines.columns ? 0 : lines.half[clamp(row, 0, lines.rows - 1) * lines.columns + column]
}
function atBowWaterline(back, side) {
  const upright = boat.matrix.elements[5]
  let y = 0.4
  for (let x = 6.4 - back; x > 1.5; x -= 0.12) {
    for (let pass = 0; pass < 2; pass++) {
      boat.localToWorld(point.set(x, y, side * halfBreadth(x, y)))
      y += (waterHeight(point.x, point.z) - point.y) / Math.max(upright, 0.4)
    }
    const half = halfBreadth(x, y)
    if (half < 0.03) continue
    if (y > lines.sheer[Math.round((x + MIDSHIPS) / lines.length * (lines.columns - 1))] - 0.05) return false
    boat.localToWorld(point.set(x, y, side * (half + 0.1)))
    return true
  }
  return false
}
function crash(weight, side, dt) {
  for (let i = 0; i < weight * 1400 * dt; i++) {
    boat.localToWorld(point.set(-5 + 10 * Math.random(), 0.9 + 0.5 * Math.random(), side * 1.75))
    const power = Math.min(weight / 4, 1.4) * (0.4 + 0.8 * Math.random())
    velocity.set(0, 7 * power, -side * 5 * power).applyAxisAngle(UP, ship.heading)
    spray.emit(point, velocity, 2.4, pick(0.3, 0.12))
  }
}
function throwSpray(dt) {
  const bold = Math.min(weather.gale, 1.5)
  boat.localToWorld(point.set(5.7, 0.35, 0))
  const depth = waterHeight(point.x, point.z) - point.y, rate = (depth - lastDepth) / Math.max(dt, 1e-3)
  lastDepth = depth
  const hit = depth > -0.25 && depth < 1.6 ? clamp((rate - 0.5) / 2.2, 0, 1) * Math.min(1, 0.15 + bold) : 0
  slam = Math.max(slam * Math.exp(-dt * 1.6), hit, clamp(ship.struck / 3.5, 0, 1), 0.8 * ship.slap)
  if (ship.struck > 0.5) crash(ship.struck, -Math.sign(ship.broadside), dt)
  if (ship.slap > 0.25) crash(3 * ship.slap, ship.slapSide, dt)
  const amount = (slam ** 1.4 * 9000 + (depth > -0.3 ? 140 * bold : 0)) * dt
  for (let i = 0; i < amount; i++) {
    const side = Math.random() < 0.5 ? -1 : 1, back = Math.random() ** 1.5 * 3.6
    if (!atBowWaterline(back, side)) continue
    const power = (0.35 + slam) * (0.35 + Math.random() * 0.8)
    velocity.set(1.2 * power - 1.0, 6.6 * power, side * 7.4 * power).applyAxisAngle(UP, ship.heading)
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
    velocity.set(along * 0.6, 0.3 + 0.9 * vigour * Math.random(), across * 0.8).applyAxisAngle(UP, ship.heading)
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
  camera.position.y = Math.max(camera.position.y, LOWEST)
  camera.updateMatrixWorld()
  return () => { camera.position.copy(rest) }
}

let swamped = false
function dive(aboardWater) {
  const depth = seenHeight(camera.position.x, camera.position.z) - camera.position.y
  murk.update(depth)
  immersed.value = depth > 0
  waterline.hide()
  under.style.opacity = clamp(depth * 3, 0, 0.5)
  spray.points.visible = rain.lines.visible = depth < 0
  for (const mesh of aboardWater.meshes) mesh.material.visible = depth < 0
  if (depth > 0 !== swamped && Math.abs(depth) > 0.03) {
    swamped = depth > 0
    sound.splash(swamped ? 0.7 : 0.45)
  }
  return depth
}

const UNZIPPED_MODEL_BYTES = 20.2e6

async function start() {
  const [hull, deck, { scene: model }] = await Promise.all([
    fetch('hull.json').then(r => r.json()),
    fetch('deck.json').then(r => r.json()),
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('la-vie-en-rose-storm.glb', e => { fill(0.95 * e.loaded / UNZIPPED_MODEL_BYTES) }),
  ])
  lines = hull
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
  const main = createMainsail(model)
  const shark = createShark(renderer, scene)
  const dolphins = createDolphins(renderer, scene, ship, splashOf, sound.splash)
  const whale = createWhale(renderer, scene, ship, spray, sound.splash)
  const sounder = createSounder(renderer, boat, model)
  const aboardWater = createDeckWater(deck, hull, LIGHT, MIDSHIPS)
  model.add(...aboardWater.meshes)
  const sea = createSea(hull, deck, LIGHT)
  scene.add(sea.mesh)

  let t = 20, last = performance.now(), sunk = -1
  for (let i = 0; i < 600; i++) ship.step(t += 0.02, 0.02)
  soak(60, { rain: rainfall(), wash: 0, warmth: 0 })
  renderer.domElement.classList.add('ready')
  onSetSail(() => {
    sailing = true
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) castOff = 1
    approach(0)
  })
  const advance = dt => {
    t += dt
    changeWeather(t, dt)
    lightning.update(dt, aboard ? helm.camera : camera)
    main.update(dt)
    ship.main = main.drawing
    ship.step(t, dt, auto ? ship.autopilot() : pressed(HELM, -pad.push.x), auto ? 1 : pressed(THROTTLE, pad.push.y))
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
    if (sailing) {
      dolphins.update(dt, camera)
      whale.update(dt, aboard ? helm.camera : camera)
    }
    spray.update(dt)
    sky.update(t)
    rain.update(dt)
    sea.update(t, model, slam, ship.trail)
    turnWithBoat(dt)
  }
  if (['127.0.0.1', 'localhost'].includes(location.hostname)) window.storm = {
    ship, weather, helm, camera, aboardWater, waterline, lens, dolphins, whale, setPaused, setAboard,
    get now() {
      const eye = aboard ? helm.camera : camera, degrees = THREE.MathUtils.radToDeg
      return {
        time: t, paused, aboard, auto, force: weather.force, heel: degrees(ship.roll.value), heading: degrees(ship.heading), speed: ship.speed, buried: ship.buried, flood: ship.flood, slam,
        eye: eye.position.toArray(), looking: eye.getWorldDirection(new THREE.Vector3()).toArray(),
        depth: aboardWater.depthOver(eye.position, model),
      }
    },
  }
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now - last) / 1000, 0.05)
    keepUp((now - last) / 1000)
    last = now
    if (!paused) advance(dt)
    if (castOff < 1) approach(dt)
    const turning = controls.autoRotate
    if (paused || castOff < 1) controls.autoRotate = false
    controls.update()
    controls.autoRotate = turning
    if (aboard) helm.update(dt, !paused)
    const listener = aboard ? helm.camera : camera, depth = aboard ? aboardWater.depthOver(helm.camera.position, model) : sunk
    if (!paused) sound.update(t, { ship, slam, pool: aboardWater.flow, camera: listener, aboard, depth })
    if (aboard) {
      shark.hide()
      murk.update(-1)
      immersed.value = depth > 0
      for (const mesh of aboardWater.meshes) mesh.material.visible = true
      spray.points.visible = rain.lines.visible = true
      under.style.opacity = 0
      waterline.update(t, depth, helm.camera, model, aboardWater)
      lens.update(paused ? 0 : dt, depth, helm.camera, rain)
      spray.resize(renderer.domElement.height, helm.camera.fov)
      sounder(helm.camera)
      return renderer.render(scene, helm.camera)
    }
    spray.resize(renderer.domElement.height, camera.fov)
    const restore = ride()
    sunk = dive(aboardWater)
    shark.update(paused ? 0 : dt, sunk, camera)
    lens.update(paused ? 0 : dt, sunk, camera)
    sounder(camera)
    renderer.render(scene, camera)
    restore()
  })
}

start().catch(e => {
  document.getElementById('error').textContent = 'The boat could not be loaded. Reload the page to try again.'
  console.error(e)
})
