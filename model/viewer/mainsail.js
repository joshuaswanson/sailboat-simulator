import * as THREE from 'three'
import { weather } from './sea.js'

const { clamp, smoothstep } = THREE.MathUtils
const STOWED = 14.4, ONE_REEF = 1.9
const HALYARD_SPEED = 3.4
const SECONDS_TO_ZIP = 2.2

export const mainsail = { uLowered: { value: 0 }, uCovered: { value: 0 }, uShaking: { value: 0 } }

const loweredFor = force => force < 3.5 ? 0 : force < 5.5 ? ONE_REEF : STOWED

export function createMainsail(model) {
  const cloth = [], bag = [], coil = [], { uLowered, uCovered, uShaking } = mainsail
  model.traverse(o => {
    if (o.name.startsWith('Main_sail')) cloth.push(o)
    if (o.name.startsWith('Main_bag')) bag.push(o)
    if (o.name.startsWith('Booms_and_covers')) coil.push(o)
  })
  uLowered.value = loweredFor(weather.force)
  uCovered.value = uLowered.value === STOWED ? 1 : 0
  const show = () => {
    for (const o of cloth) o.visible = uCovered.value < 1
    for (const o of coil) o.visible = uCovered.value === 1
    for (const o of bag) o.morphTargetInfluences[0] = 1 - smoothstep(uCovered.value, 0, 1)
  }
  show()
  return {
    get drawing() { return (1 - smoothstep(uLowered.value, ONE_REEF, STOWED * 0.8)) * (1 - 0.25 * smoothstep(uLowered.value, 0, ONE_REEF)) },
    update(dt) {
      const wanted = loweredFor(weather.force), was = uLowered.value
      if (wanted < STOWED && uCovered.value > 0) uCovered.value = Math.max(uCovered.value - dt / SECONDS_TO_ZIP, 0)
      else uLowered.value += clamp(wanted - was, -HALYARD_SPEED * dt, HALYARD_SPEED * dt)
      if (wanted === STOWED && uLowered.value === STOWED) uCovered.value = Math.min(uCovered.value + dt / SECONDS_TO_ZIP, 1)
      uShaking.value = THREE.MathUtils.damp(uShaking.value, uLowered.value === was ? 0 : 0.45, 4, dt)
      show()
    },
  }
}
