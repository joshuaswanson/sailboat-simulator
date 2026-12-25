import * as THREE from 'three'
import { UPRIGHT, waterHeight } from './sea.js'

const { clamp, smoothstep } = THREE.MathUtils
const EYE = new THREE.Vector3(-4.02, 2.20, 0.30)
const FIELD = 74
const STEADYING = 0.4
const LOOK_AHEAD = -0.24

export function createHelmView(canvas, ship) {
  const camera = new THREE.PerspectiveCamera(FIELD, 1, 0.04, 4000)
  const level = new THREE.Quaternion(), look = new THREE.Quaternion(), angles = new THREE.Euler(0, 0, 0, 'YXZ')
  const drags = new Map()
  let active = false, yaw = 0, pitch = LOOK_AHEAD, shownYaw = 0, shownPitch = LOOK_AHEAD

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
    drags.set(e.pointerId, [e.clientX, e.clientY])
  })
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, e => drags.delete(e.pointerId))
  canvas.addEventListener('wheel', e => {
    if (!active) return
    e.preventDefault()
    camera.fov = clamp(camera.fov * Math.exp(clamp(e.deltaY, -60, 60) * 0.0025), 22, 85)
    camera.updateProjectionMatrix()
  }, { passive: false })

  return {
    camera,
    setActive(on) {
      active = on
      drags.clear()
      yaw = shownYaw = 0
      pitch = shownPitch = LOOK_AHEAD
      camera.fov = FIELD
      camera.updateProjectionMatrix()
    },
    update(dt) {
      const ease = 1 - Math.exp(-18 * dt)
      shownYaw += (yaw - shownYaw) * ease
      shownPitch += (pitch - shownPitch) * ease
      ship.group.localToWorld(camera.position.set(EYE.x, EYE.y, -EYE.z * ship.side))
      level.setFromEuler(angles.set(0, ship.group.rotation.y, 0))
      look.setFromEuler(angles.set(shownPitch, shownYaw - Math.PI / 2, 0))
      camera.quaternion.setFromRotationMatrix(ship.group.matrixWorld).slerp(level, STEADYING * (1 - smoothstep(Math.abs(ship.roll.value), 0.7, 1.5))).multiply(look)
      camera.updateMatrixWorld()
      return Math.cos(ship.roll.value) > UPRIGHT ? -1 : waterHeight(camera.position.x, camera.position.z, 1) - camera.position.y
    },
  }
}
