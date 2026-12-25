import * as THREE from 'three'
import { waterHeight } from './sea.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const EYE = new THREE.Vector3(-4.02, 2.20, 0.30)
const FIELD = 74
const NARROWEST = 54
const WIDEST = 96
const STEADYING = 0.4
const NECK = { stiffness: 70, damping: 9, reach: 0.13 }
const SECONDS_TO_SWITCH = 2.5
const ROUND_THE_SHEET = 0.32
const LOOK_AHEAD = -0.24

const RADIANS = Math.PI / 180
const fieldFor = aspect => clamp(2 * Math.atan(Math.tan(NARROWEST * RADIANS / 2) / aspect) / RADIANS, FIELD, WIDEST)

export function createHelmView(canvas, ship) {
  const camera = new THREE.PerspectiveCamera(FIELD, 1, 0.04, 4000)
  const level = new THREE.Quaternion(), look = new THREE.Quaternion(), angles = new THREE.Euler(0, 0, 0, 'YXZ')
  const drags = new Map(), socket = new THREE.Vector3(), before = new THREE.Vector3(), velocity = new THREE.Vector3(), jolt = new THREE.Vector3(), head = new THREE.Vector3(), headSpeed = new THREE.Vector3()
  let settled = false, clock = 0, seat = 1, berth = 1, waiting = 0

  function chooseSide(dt) {
    waiting = ship.tack === seat ? 0 : waiting + dt
    if (waiting > SECONDS_TO_SWITCH) seat = ship.tack
    berth += clamp(seat - berth, -1.6 * dt, 1.6 * dt)
  }

  function throwHead(dt) {
    velocity.subVectors(socket, before).divideScalar(dt)
    before.copy(socket)
    if (settled) headSpeed.addScaledVector(jolt.subVectors(jolt, velocity).clampLength(0, 1.5), 0.55)
    settled = true
    jolt.copy(velocity)
    headSpeed.addScaledVector(head, -NECK.stiffness * dt).multiplyScalar(Math.exp(-NECK.damping * dt))
    head.addScaledVector(headSpeed, dt).clampLength(0, NECK.reach)
  }

  let active = false, yaw = 0, pitch = LOOK_AHEAD, shownYaw = 0, shownPitch = LOOK_AHEAD

  let zoom = 1
  function setZoom(wanted) {
    const field = fieldFor(camera.aspect)
    zoom = clamp(wanted, 22 / field, Math.max(85, field) / field)
    camera.fov = field * zoom
    camera.updateProjectionMatrix()
  }
  const spread = () => {
    const [a, b] = drags.values()
    return Math.hypot(a[0] - b[0], a[1] - b[1])
  }

  canvas.addEventListener('pointerdown', e => {
    if (!active) return
    canvas.setPointerCapture(e.pointerId)
    drags.set(e.pointerId, [e.clientX, e.clientY])
  })
  canvas.addEventListener('pointermove', e => {
    const from = drags.get(e.pointerId)
    if (!active || !from) return
    const perPixel = camera.fov * Math.PI / 180 / innerHeight / drags.size
    yaw += (e.clientX - from[0]) * perPixel
    pitch = clamp(pitch + (e.clientY - from[1]) * perPixel, -1.35, 1.35)
    const apart = drags.size === 2 && spread()
    drags.set(e.pointerId, [e.clientX, e.clientY])
    if (apart) setZoom(zoom * apart / Math.max(spread(), 1))
  })
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, e => drags.delete(e.pointerId))
  canvas.addEventListener('wheel', e => {
    if (!active) return
    e.preventDefault()
    setZoom(zoom * Math.exp(clamp(e.deltaY, -60, 60) * 0.0025))
  }, { passive: false })

  return {
    camera,
    setActive(on) {
      active = on
      drags.clear()
      settled = false
      seat = berth = ship.tack
      waiting = 0
      head.set(0, 0, 0)
      headSpeed.set(0, 0, 0)
      yaw = shownYaw = 0
      pitch = shownPitch = LOOK_AHEAD
      setZoom(1)
    },
    frame(aspect) {
      camera.aspect = aspect
      setZoom(zoom)
    },
    update(dt, moving) {
      const ease = 1 - Math.exp(-18 * dt)
      shownYaw += (yaw - shownYaw) * ease
      shownPitch += (pitch - shownPitch) * ease
      if (moving) chooseSide(dt)
      ship.group.localToWorld(socket.set(EYE.x + ROUND_THE_SHEET * (1 - berth ** 4), EYE.y, -EYE.z * berth))
      if (moving) throwHead(dt)
      camera.position.addVectors(socket, head)
      if (moving) clock += dt
      const buffet = 0.007 * ship.wild * (0.4 + ship.blast)
      level.setFromEuler(angles.set(0, ship.group.rotation.y, 0))
      look.setFromEuler(angles.set(shownPitch + head.y * 0.25 + buffet * Math.sin(clock * 23), shownYaw - Math.PI / 2 + buffet * Math.sin(clock * 17 + 1), buffet * Math.sin(clock * 19 + 2)))
      camera.quaternion.setFromRotationMatrix(ship.group.matrixWorld).slerp(level, lerp(STEADYING, 0.1, ship.wild) * (1 - smoothstep(Math.abs(ship.roll.value), 0.7, 1.5))).multiply(look)
      camera.updateMatrixWorld()
      return waterHeight(camera.position.x, camera.position.z, 1) - camera.position.y
    },
  }
}
