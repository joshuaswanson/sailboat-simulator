import * as THREE from 'three'
import { advanceBreaker, breaker, breakerForce } from './breaker.js'
import { WIND, TRAIL, origin, weather, advanceSea, waterHeight } from './sea.js'

const { clamp, lerp, smoothstep, damp } = THREE.MathUtils
const HEEL = 0.33
const LADEN = 0.09
const STERN_TRIM = 0.03
const STATIONS = [-5.2, -3.4, -1.7, 0, 1.7, 3.4, 5.2], SIDES = [-1.4, 0, 1.4]
const VANISHING_STABILITY = 2.15
const BREAKING_BLOW = 3
const CREST_BLOW = 5.2
const BROACH = 0.35
const SLEW = 17
const ROUND_UP = 1.1
const KNOCKDOWN = 1.15
const SURF = 7
const SHOVE = 5
const SLAPS_PER_SECOND = 0.55
const FOAM_LASTS = 14
const SECONDS_INVERTED = 7
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
export const BOW = new THREE.Vector3(5.5, 1.5, 0)

class Spring {
  constructor(stiffness, damping, value = 0) { Object.assign(this, { stiffness, damping, value, speed: 0 }) }
  step(target, dt) {
    this.speed += ((target - this.value) * this.stiffness - this.speed * this.damping) * dt
    this.value += this.speed * dt
  }
}

function righting(roll) {
  const angle = Math.abs(roll), inverted = Math.PI - VANISHING_STABILITY
  const arm = angle < VANISHING_STABILITY
    ? VANISHING_STABILITY / Math.PI * Math.sin(Math.PI * angle / VANISHING_STABILITY)
    : -0.5 * inverted / Math.PI * Math.sin(Math.PI * (angle - VANISHING_STABILITY) / inverted)
  return -Math.sign(roll) * arm
}

const POLAR = [[0, 0], [28, 0.2], [42, 2.3], [58, 3.1], [90, 3.7], [125, 4.0], [180, 3.4]]
function hullSpeed(degrees) {
  const i = Math.max(1, POLAR.findIndex(p => p[0] >= degrees))
  const [a, u] = POLAR[i - 1], [b, v] = POLAR[i]
  return lerp(u, v, (degrees - a) / (b - a))
}

export class Ship {
  constructor() {
    this.heave = new Spring(22, 7.5)
    this.pitch = new Spring(4, 3, STERN_TRIM)
    this.roll = { value: HEEL, speed: 0 }
    this.flood = 0
    this.inverted = 0
    this.respite = 0
    this.rolling = 0
    this.sway = new Spring(3, 1.6)
    this.heading = 0
    this.turning = 0
    this.rudder = 0
    this.speed = 3
    this.power = 1
    this.main = 0
    this.side = 1
    this.tack = 1
    this.ease = 0
    this.flog = 0
    this.buried = 0
    this.struck = 0
    this.beamOn = 0
    this.gust = 0
    this.blast = 0
    this.wild = 0
    this.incline = 0
    this.tilt = 0
    this.slide = 0
    this.slap = 0
    this.wrench = 0
    this.grip = 1
    this.velocity = new THREE.Vector2(3, 0)
    this.group = new THREE.Group()
    this.group.rotation.order = 'YZX'
    this.group.matrixAutoUpdate = false
    this.history = Array.from({ length: TRAIL }, (_, i) => new THREE.Vector3(origin.x - 2 * i, origin.y, 1))
    this.trail = Array.from({ length: TRAIL }, () => new THREE.Vector4())
  }

  steer(helm, throttle, dt) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading)
    const upwind = -(WIND.x * c - WIND.y * s), windward = -(WIND.x * s + WIND.y * c)
    const angle = THREE.MathUtils.radToDeg(Math.acos(clamp(upwind, -1, 1)))
    const tack = Math.abs(windward) > 0.08 ? -Math.sign(windward) : this.tack
    if (tack !== this.tack && angle > 120) this.roll.speed += tack * 1.5 * this.power * smoothstep(weather.force, 6, 11)
    this.tack = tack
    this.beamOn = damp(this.beamOn, smoothstep(Math.abs(windward), 0.84, 0.96), 0.35, dt)
    const upright = smoothstep(Math.cos(this.roll.value), -0.1, 0.5)
    this.side = damp(this.side, this.tack, 2.6, dt)
    this.power = clamp(this.power + (this.respite > 0 ? Math.max(throttle, 0.2) : throttle) * 0.45 * dt, 0, 1) * (upright < 0.2 ? Math.exp(-3 * dt) : 1)
    this.rudder = damp(this.rudder, helm, 4, dt)
    const drive = upright * this.power * (1 + 0.3 * this.main) * hullSpeed(angle) * smoothstep(weather.force, 0, 5.2) * (1 - 0.35 * clamp(this.buried, 0, 1))
    this.speed = damp(this.speed, drive, drive > this.speed ? 0.35 : 0.22, dt)
    const wild = this.wild = smoothstep(weather.force, 6, 12)
    this.speed = clamp(this.speed - upright * wild * SURF * Math.sin(this.incline) * dt, 0.2, 9)
    this.slide = damp(this.slide, -wild * SHOVE * this.tilt, 1.8, dt)
    const roundUp = -Math.sin(this.heading - Math.atan2(WIND.y, -WIND.x)) * smoothstep(Math.abs(this.roll.value), 0.25, 0.75) * Math.max(0.4 + this.gust + this.blast, 0) * this.power
    this.turning += upright * wild * (SLEW * this.wrench + ROUND_UP * roundUp) * dt
    this.turning = damp(this.turning, upright * this.rudder * lerp(1, this.grip, wild) * 0.36 * clamp(this.speed / 3, 0.4, 1.1), 2.2, dt)
    this.heading += this.turning * dt
    this.ease = damp(this.ease, smoothstep(angle, 55, 170), 1.5, dt)
    const luffing = Math.max(1 - smoothstep(angle, 24, 40), 1 - smoothstep(this.power, 0.05, 0.55), 1 - Math.abs(this.side))
    this.flog = damp(this.flog, luffing, 3, dt)
    this.lean = (1 + 0.5 * this.main) * HEEL * clamp((weather.force / 7) ** 1.35, 0, 1.4 + 0.45 * this.wild) * Math.sin(angle * Math.PI / 180) ** 0.7 * this.side * (1 - 0.85 * this.flog)
    const leeway = (0.22 + 0.8 * this.wild * this.blast) * Math.abs(windward) * this.side + this.slide
    this.velocity.set(this.speed * c + leeway * s, -this.speed * s + leeway * c)
    advanceSea(this.velocity.x * dt, this.velocity.y * dt, dt)
    advanceBreaker(this.velocity.x * dt, this.velocity.y * dt, dt, weather.force, WIND, this.velocity, this.respite > 0 || this.inverted > 0)
    this.struck = this.respite > 0 ? 0 : breakerForce()
    this.broadside = breaker.dx * s + breaker.dz * c
    this.turning += BROACH * this.struck * Math.sign(this.broadside * (breaker.dx * c - breaker.dz * s)) * dt
  }

  float(t, dt) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading)
    let sum = 0, along = 0, across = 0, xx = 0, zz = 0, twist = 0, twisting = 0
    for (const x of STATIONS) for (const z of SIDES) {
      const h = waterHeight(x * c + z * s, z * c - x * s, 9)
      sum += h; along += h * x; across += h * z; xx += x * x; zz += z * z; twist += h * x * z; twisting += (x * z) ** 2
    }
    const gust = Math.sin(t * 0.43) * 0.5 + Math.sin(t * 0.91 + 1.3) * 0.3 + Math.sin(t * 0.17 + 0.4) * 0.6
    this.gust = gust
    this.blast = Math.max(Math.sin(t * 0.67) + 0.7 * Math.sin(t * 1.43 + 2) + 0.5 * Math.sin(t * 0.29 + 1) - 0.55, 0) / 1.65
    this.incline = Math.atan(along / xx)
    this.tilt = across / zz
    this.slap *= Math.exp(-3 * dt)
    if (Math.random() < SLAPS_PER_SECOND * this.wild ** 2 * dt) this.takeSlap(0.4 + 0.6 * Math.random())
    this.wrench = clamp(twist / twisting, -0.12, 0.12)
    this.grip = 1 - 0.75 * smoothstep(-Math.atan(along / xx), 0.06, 0.3)
    const wet = clamp(this.buried, 0, 0.8)
    this.heave.step(sum / (STATIONS.length * SIDES.length) - wet * 0.25 - this.flood * 0.03, dt)
    this.pitch.stiffness = lerp(4, 9, this.wild)
    this.pitch.step(STERN_TRIM + Math.atan(along / xx) * 0.95 - wet * 0.06 + this.flood * 0.012, dt)
    this.rollOver(this.lean * (1 + gust * 0.22 + this.wild * KNOCKDOWN * this.blast * (1 - 0.55 * this.ease)) - Math.atan(across / zz) * lerp(0.55, 0.8, this.wild) - this.turning * 0.12, -Math.atan(across / zz) * this.tack, dt)
    this.sway.step(Math.sin(t * 0.55) * 0.04 + across / zz * 0.08, dt)
  }

  takeSlap(force) {
    const from = Math.random() < 0.7 ? this.tack : -this.tack, forward = Math.random() * 2 - 1
    this.slap = force
    this.slapSide = -from
    this.roll.speed += from * force * 0.95
    this.pitch.speed += forward * force * 0.45
    this.turning += (Math.random() - 0.5) * force * 0.7
    this.heave.speed += force * (Math.random() < 0.5 ? 1.6 : -1.6)
    this.slide += from * force * 1.6
    this.speed *= 1 - 0.45 * force * Math.max(forward, 0)
  }

  holdCourse(closeToWind = false) {
    const upwind = Math.atan2(WIND.y, -WIND.x)
    const off = wrap(this.heading - upwind), closest = 0.87
    this.course = closeToWind || Math.abs(off) < closest ? upwind + closest * (Math.sign(off) || 1) : this.heading
  }

  autopilot() {
    const error = wrap(this.course - this.heading)
    return clamp(error * 2.4 - this.turning * 2.2, -1, 1)
  }

  rollOver(lean, face, dt) {
    const roll = this.roll, angle = Math.abs(roll.value)
    const danger = this.respite > 0 ? 0 : this.beamOn * smoothstep(weather.force, 9.2, 11)
    let push = 9 * lean * Math.max(Math.cos(roll.value), 0) + this.tack * danger * BREAKING_BLOW * (1 + 0.3 * weather.hurricane) * smoothstep(face, 0.12, 0.42) * (1 - smoothstep(angle, 1.9, 2.5))
    push += CREST_BLOW * this.struck * this.broadside * Math.abs(this.broadside) * (1 - smoothstep(angle, 1.9, 2.5))
    this.respite = Math.max(this.respite - dt, 0)
    if (angle > VANISHING_STABILITY) {
      if (!this.inverted) this.rolling = Math.sign(roll.value)
      this.inverted += dt
      if (this.inverted > SECONDS_INVERTED) push += this.rolling * 9
    } else if (this.inverted) {
      this.inverted = 0
      this.respite = 14
      this.holdCourse(true)
    }
    roll.speed += (9 * righting(roll.value) + push - lerp(lerp(2.4, 1.9, this.wild), 6, smoothstep(angle, 1.3, 2.3)) * roll.speed) * dt
    roll.value = wrap(roll.value + roll.speed * dt)
  }

  step(t, dt, helm = 0, throttle = 0) {
    const steps = Math.max(1, Math.ceil(dt / 0.017))
    for (let i = 0; i < steps; i++) {
      this.steer(helm, throttle, dt / steps)
      this.float(t - dt + dt * (i + 1) / steps, dt / steps)
    }
    this.group.position.set(0, this.heave.value - LADEN - 0.3 * smoothstep(-Math.cos(this.roll.value), 0, 1), 0)
    this.group.rotation.set(this.roll.value, this.heading + this.sway.value, this.pitch.value)
    this.group.updateMatrix()
    this.group.updateMatrixWorld(true)
    const bow = this.group.localToWorld(BOW.clone())
    this.buried = Math.cos(this.roll.value) > 0.3 ? waterHeight(bow.x, bow.z) - bow.y : 0
    this.leaveTrail(dt)
  }

  leaveTrail(dt) {
    const h = this.history, newest = h[0], fading = Math.exp(-dt / FOAM_LASTS)
    for (const p of h) p.z *= fading
    if (Math.hypot(origin.x - newest.x, origin.y - newest.y) > 2) h.unshift(h.pop().set(origin.x, origin.y, clamp(this.speed / 3, 0, 1.15)))
    const c = Math.cos(this.heading), s = Math.sin(this.heading), power = clamp(this.speed / 3, 0, 1.15)
    this.trail[0].set(4.5 * c, -4.5 * s, 0, power)
    this.trail[1].set(0, 0, 4.5, power)
    for (let i = 2, length = 4.5; i < TRAIL; i++) {
      const p = h[i - 2], x = p.x - origin.x, z = p.y - origin.y
      length += Math.hypot(x - this.trail[i - 1].x, z - this.trail[i - 1].y)
      this.trail[i].set(x, z, length, p.z)
    }
  }
}
