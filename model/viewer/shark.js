import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { origin, seenHeight, weather } from './sea.js'

const { randFloat } = THREE.MathUtils
const LENGTH = 4.8, SPEED = 2.4, TURN = 0.05
const COVER = 2, STEEPEST_DIVE = 1.1, UNHURRIED = 1.2, SECONDS_TO_TIP_OVER = 1, PATHS_TRIED = 6, IN_VIEW = 0.9
const HULL_REACH = 9, NEAREST = 9
const SECONDS_IN_SIGHT = 14, SECONDS_PLANNED = 5, SECONDS_BETWEEN_DIVES = 1.5
const ROUGH_ENOUGH_TO_DIVE = 6.5
const DIM = new THREE.Color(0.75, 0.9, 0.9)

export const habits = { odds: 0.27, shyness: 45 }

function bodyAxis(body) {
  const head = new THREE.Vector3(), tail = new THREE.Vector3()
  body.updateMatrixWorld(true)
  body.traverse(o => {
    if (o.name.startsWith('Head_')) o.getWorldPosition(head)
    if (o.name.startsWith('Tailend')) o.getWorldPosition(tail)
  })
  return { head, tail }
}

async function hatch(renderer, scene, camera) {
  const { scene: body, animations: [swim] } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('shark.glb')
  const shark = new THREE.Group(), mixer = new THREE.AnimationMixer(body)
  swim.tracks = swim.tracks.filter(track => !track.name.startsWith('SharkRoot'))
  mixer.clipAction(swim).play()
  mixer.update(0)
  const { head, tail } = bodyAxis(body), ahead = head.clone().sub(tail)
  const facing = new THREE.Group()
  body.position.copy(head).add(tail).multiplyScalar(-0.5)
  facing.add(body)
  facing.rotation.y = Math.atan2(ahead.z, ahead.x)
  facing.scale.setScalar(LENGTH / ahead.length())
  shark.add(facing)
  body.traverse(o => {
    if (!o.isMesh) return
    o.frustumCulled = false
    o.material.color.multiply(DIM)
    o.material.metalness = 0
    for (const map of [o.material.map, o.material.normalMap, o.material.roughnessMap]) if (map) renderer.initTexture(map)
  })
  await renderer.compileAsync(shark, camera, scene)
  shark.rotation.order = 'YZX'
  shark.visible = false
  scene.add(shark)
  return { shark, mixer }
}

export function createShark(renderer, scene) {
  const forward = new THREE.Vector3(), across = new THREE.Vector3()
  let swimmer, hatching = false, seenFor = Infinity, sinceSeen = Infinity, dry = Infinity, heading = 0, bend = 0, climb = 0, due = false
  const waters = new THREE.Vector2(), spot = new THREE.Vector3(), framed = new THREE.Vector3()

  function lowestSurfaceOver({ x, z }, seconds) {
    const reach = SPEED * seconds, dx = Math.cos(heading), dz = -Math.sin(heading)
    return Math.min(...[-LENGTH / 2, 0, LENGTH / 2].map(along => seenHeight(x + dx * (reach + along), z + dz * (reach + along), seconds)))
  }

  function shallowestStart(from) {
    let start = Infinity
    for (let s = 0; s <= SECONDS_PLANNED; s += 0.5) start = Math.min(start, lowestSurfaceOver(from, s) - COVER + STEEPEST_DIVE * Math.max(s - SECONDS_TO_TIP_OVER, 0))
    return start
  }

  function neededClimb(from) {
    let climb = 0
    for (let s = 0.5; s <= SECONDS_PLANNED; s += 0.5) climb = Math.min(climb, (lowestSurfaceOver(from, s) - COVER - from.y) / s)
    return Math.max(climb, -STEEPEST_DIVE)
  }

  function appear(camera) {
    camera.getWorldDirection(forward)
    const room = Math.hypot(camera.position.x, camera.position.z) - HULL_REACH
    if (room < NEAREST) return false
    const away = Math.min(randFloat(16, 23), room), side = Math.random() < 0.5 ? -1 : 1
    across.set(-forward.z, 0, forward.x).normalize().multiplyScalar(side)
    spot.copy(camera.position).addScaledVector(forward, away).addScaledVector(across, away * randFloat(0.1, 0.3))
    heading = Math.atan2(across.z, -across.x) + side * randFloat(-0.2, 0.5)
    spot.y = Math.min(spot.y - randFloat(0.3, 1.8), shallowestStart(spot))
    framed.copy(spot).project(camera)
    if (Math.abs(framed.x) > IN_VIEW || Math.abs(framed.y) > IN_VIEW) return false
    swimmer.shark.position.copy(spot)
    bend = randFloat(-TURN, TURN)
    climb = 0
    waters.copy(origin)
    seenFor = sinceSeen = 0
    return true
  }

  return {
    hide() { if (swimmer) swimmer.shark.visible = false },
    update(dt, depth, camera) {
      if (!hatching && weather.force > ROUGH_ENOUGH_TO_DIVE) {
        hatching = true
        hatch(renderer, scene, camera).then(hatched => { swimmer = hatched }, console.error)
      }
      if (!swimmer) return
      const under = depth > 0
      sinceSeen += dt
      seenFor += dt
      if (under && dry > SECONDS_BETWEEN_DIVES && sinceSeen > habits.shyness) due = Math.random() < habits.odds
      if (!under) {
        due = false
        seenFor = Infinity
      }
      for (let k = 0; k < PATHS_TRIED && due; k++) due = !appear(camera)
      dry = under ? 0 : dry + dt
      const { shark, mixer } = swimmer
      shark.visible = seenFor < SECONDS_IN_SIGHT
      if (seenFor > SECONDS_IN_SIGHT) return
      mixer.update(dt)
      heading += bend * dt
      shark.position.x += Math.cos(heading) * SPEED * dt + waters.x - origin.x
      shark.position.z -= Math.sin(heading) * SPEED * dt + origin.y - waters.y
      waters.copy(origin)
      const wanted = neededClimb(shark.position)
      climb += (wanted - climb) * (1 - Math.exp(-UNHURRIED * dt))
      shark.position.y += climb * dt
      shark.rotation.set(-bend * 3, heading, Math.atan2(climb, SPEED))
    },
  }
}
