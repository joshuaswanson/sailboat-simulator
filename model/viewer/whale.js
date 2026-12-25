import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { createFoam } from './foam.js'
import { origin, seenHeight, weather } from './sea.js'

const { clamp, damp, lerp, randFloat, smoothstep } = THREE.MathUtils
const LENGTH = 13.5, HALF = LENGTH / 2, GIRTH = 1.4, GRAVITY = 9.81
const CALM_ENOUGH = 1.5, SPEED_OF_SOUND = 340
const VISITS = { first: [50, 110], between: [150, 330] }
const AWAY = [62, 82], CLEAR_OF_BOAT = 45
const DEPTH = 17, LAUNCH = [8.0, 9.2], STEEP = [1.0, 1.2], ROLL = [1.7, 2.5]
const BREATH_SECONDS = 7, BETWEEN_BREACHES = [9, 15]

const BEND_DECLARE = 'uniform float uStroke, uBeat, uArch, uFins;'
const BEND = /* glsl */`
  float along = position.x, tailward = smoothstep(0.1, -0.5, along), fin = max(abs(position.z) - 0.075, 0.0) * step(-0.1, along);
  transformed.y += uBeat * 0.09 * sin(uStroke + along * 3.0) * pow(tailward, 1.5) + uArch * 0.45 * along * along + uFins * fin;
  transformed.x += 0.35 * abs(uFins) * fin;`

async function gather(renderer, scene, camera) {
  const { scene: body } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('whale.glb')
  const bend = { uStroke: { value: 0 }, uBeat: { value: 1 }, uArch: { value: 0 }, uFins: { value: 0 } }
  body.traverse(o => {
    if (!o.isMesh) return
    Object.assign(o.material, { metalness: 0, roughness: 0.46, specularIntensity: 0.7 })
    o.material.color.setRGB(1.15, 1.2, 1.25)
    o.material.map.anisotropy = 8
    o.material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, bend)
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${BEND_DECLARE}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}`)
    }
    o.frustumCulled = false
    renderer.initTexture(o.material.map)
  })
  const whale = new THREE.Group()
  whale.rotation.order = 'YZX'
  whale.scale.setScalar(LENGTH)
  whale.add(body)
  await renderer.compileAsync(whale, camera, scene)
  whale.visible = false
  scene.add(whale)
  return { whale, bend }
}

export function createWhale(renderer, scene, ship, spray, sound) {
  const foam = createFoam(scene, 10, 14)
  const at = new THREE.Vector2(), look = new THREE.Vector3(), point = new THREE.Vector3(), velocity = new THREE.Vector3()
  const echoes = []
  let w, gathering = false, wait = randFloat(...VISITS.first), act = null, clock = 0, breaches = 0
  let heading = 0, y = -DEPTH, rise = 0, pitch = 0, roll = 0, rollTo = 0, steep = 1, toppling = 0, landed = false, blown = false

  function takePlace(eye) {
    eye.getWorldDirection(look)
    const across = Math.atan(Math.tan(eye.fov * Math.PI / 360) * eye.aspect), side = Math.random() < 0.5 ? -1 : 1
    const bearing = Math.atan2(look.z, look.x) + side * across * randFloat(0.64, 0.76)
    let reach = Math.hypot(eye.position.x, eye.position.z) + randFloat(...AWAY)
    const x = () => eye.position.x + reach * Math.cos(bearing), z = () => eye.position.z + reach * Math.sin(bearing)
    while (Math.hypot(x(), z()) < CLEAR_OF_BOAT) reach += 5
    at.set(x() + origin.x, z() + origin.y)
    heading = -bearing + side * (Math.PI / 2 + randFloat(-0.35, 0.35))
  }

  function begin(next, eye) {
    act = next
    clock = 0
    if (act === 'breathe') {
      takePlace(eye)
      Object.assign(w.bend.uArch, { value: 0 })
      y = -5
      rise = pitch = roll = 0
      blown = false
    }
    if (act === 'breach') {
      takePlace(eye)
      steep = randFloat(...STEEP)
      const eyeOnRight = (eye.position.x + origin.x - at.x) * Math.sin(heading) + (eye.position.z + origin.y - at.y) * Math.cos(heading) > 0
      rollTo = (eyeOnRight ? -1 : 1) * randFloat(...ROLL)
      y = -DEPTH
      rise = randFloat(...LAUNCH)
      pitch = steep
      roll = toppling = 0
      landed = false
      breaches--
    }
    if (act === 'swim') y = -DEPTH
  }

  const throwWater = (x, z, count, up, out, scale, forward = 0) => {
    const c = Math.cos(heading), s = Math.sin(heading)
    for (let i = 0; i < count; i++) {
      const turn = 2 * Math.PI * Math.random(), push = out * (0.25 + 0.75 * Math.random()), r = Math.random()
      point.set(x, 0, z)
      point.y = seenHeight(x, z)
      velocity.set(push * Math.cos(turn) + forward * c - ship.velocity.x, up * (0.15 + 0.85 * Math.random() ** 1.3), push * Math.sin(turn) - forward * s - ship.velocity.y)
      spray.emit(point, velocity, 0.12 * up, r < 0.72 ? 'burst' : r < 0.8 ? 'mist' : 'drop', scale * (0.6 + 0.8 * Math.random()))
    }
  }

  function crash(x, z) {
    const c = Math.cos(heading), s = Math.sin(heading)
    for (let k = -4; k <= 4; k++) {
      const along = k / 4 * HALF * 0.85, big = 1 - 0.5 * Math.abs(k) / 4
      throwWater(x + along * c, z - along * s, 330 * big, 10.5 * big, 6.5, 2.6)
      if (k % 2 === 0) foam.leave(x + along * c + origin.x, z - along * s + origin.y, 6 * big + 1)
    }
    echoes.push({ level: 0.5, wait: Math.hypot(x, z) / SPEED_OF_SOUND }, { level: 0.35, wait: Math.hypot(x, z) / SPEED_OF_SOUND + 0.35 })
  }

  function breathe(dt, x, z, surface) {
    const up = smoothstep(clock, 0, 2.2) - smoothstep(clock, BREATH_SECONDS - 3, BREATH_SECONDS)
    y = surface + lerp(-6, -0.75, up)
    pitch = 0.16 * Math.cos(Math.PI * smoothstep(clock, 0.8, BREATH_SECONDS - 0.6))
    w.bend.uArch.value = -0.35 * smoothstep(clock, 2.5, BREATH_SECONDS - 1)
    const c = Math.cos(heading), s = Math.sin(heading), nose = 0.33 * LENGTH
    if (clock > 1.9 && clock < 2.9) {
      if (!blown) echoes.push({ level: 0.05, wait: Math.hypot(x, z) / SPEED_OF_SOUND })
      blown = true
      for (let i = 0; i < 900 * dt; i++) {
        point.set(x + nose * c, surface + 0.8, z - nose * s)
        velocity.set((Math.random() - 0.5) * 1.6 - ship.velocity.x, 9 * (0.35 + 0.65 * Math.random()), (Math.random() - 0.5) * 1.6 - ship.velocity.y)
        spray.emit(point, velocity, 0.8, Math.random() < 0.6 ? 'burst' : 'mist', 1.5)
      }
    }
    if (up > 0.7) throwWater(x + 0.42 * LENGTH * c, z - 0.42 * LENGTH * s, 90 * dt, 0.9, 1.4, 0.9)
    if (up > 0.8 && Math.random() < 1.2 * dt) foam.leave(x + origin.x, z + origin.y, 2.2)
    return clock > BREATH_SECONDS
  }

  function breach(dt, x, z, surface) {
    const c = Math.cos(heading), s = Math.sin(heading)
    const reach = HALF * Math.abs(Math.sin(pitch)) + GIRTH, middle = y - surface
    const out = clamp((middle + reach) / (2 * reach), 0, 1), nose = middle + HALF * Math.sin(pitch)
    if (!landed) {
      rise -= GRAVITY * out * dt
      if (nose > 0) {
        const airborne = smoothstep(out, 0.05, 0.6)
        toppling += (0.12 + 0.9 * Math.max(-rise, 0) / 3 + 0.5 * airborne) * dt * (rise < 3.5 ? 1 : 0)
        pitch -= toppling * dt
        pitch = Math.max(pitch, -0.06)
        roll = damp(roll, rollTo, 1.5 * airborne, dt)
        const foot = clamp(-middle / Math.max(Math.sin(pitch), 0.15), -HALF, HALF) * Math.cos(pitch)
        throwWater(x + foot * c, z - foot * s, (rise > 0 ? 900 : 350) * dt, rise > 0 ? 5.5 : 3, 3.2, 1.7)
        for (let i = 0; i < 420 * dt * out; i++) {
          const along = randFloat(Math.max(foot / Math.max(Math.cos(pitch), 0.2), -HALF), HALF * 0.9)
          point.set(x + along * Math.cos(pitch) * c, y + along * Math.sin(pitch) - 0.6, z - along * Math.cos(pitch) * s)
          velocity.set(-ship.velocity.x, 0.4 * rise, -ship.velocity.y)
          spray.emit(point, velocity, 2.4, Math.random() < 0.5 ? 'burst' : 'drop', 1.1)
        }
        if (rise < 0 && (pitch < 0.42 && middle < 0.7 || middle < -0.6)) {
          landed = true
          crash(x + 1.5 * c, z - 1.5 * s)
        }
      }
    } else {
      rise = damp(rise, y > surface - 1.2 ? -3.2 : -1.9, 2.2, dt)
      pitch = damp(pitch, -0.12, 1.2, dt)
      roll = damp(roll, rollTo * 1.1, 1, dt)
    }
    y += rise * dt
    const forward = nose > 0 && !landed ? 2.4 : landed ? 1 : rise / Math.tan(steep)
    at.x += forward * c * dt
    at.y -= forward * s * dt
    w.bend.uArch.value = damp(w.bend.uArch.value, landed ? 0 : 0.28 * smoothstep(out, 0.1, 0.5), 2.5, dt)
    w.bend.uFins.value = damp(w.bend.uFins.value, landed ? 0.2 : 0.9 * smoothstep(out, 0.2, 0.6), 3, dt)
    return landed && y < surface - 6
  }

  return {
    summon(first = 'breathe') { wait = 0; this.first = first },
    get body() { return act === 'breathe' || act === 'breach' ? w.whale : null },
    get state() { return { act, clock, landed, y, rise, pitch, roll } },
    update(dt, eye) {
      foam.update(dt)
      for (const e of echoes) if ((e.wait -= dt) <= 0) sound(e.level)
      for (let i = echoes.length - 1; i >= 0; i--) if (echoes[i].wait <= 0) echoes.splice(i, 1)
      const calm = weather.force < CALM_ENOUGH
      if (!act) {
        if (!calm) return
        wait -= dt
        if (!gathering) {
          gathering = true
          gather(renderer, scene, eye).then(arrived => { w = arrived }, console.error)
        }
        if (!w || wait > 0) return
        breaches = Math.random() < 0.45 ? 2 : 1
        begin(this.first ?? 'breathe', eye)
      }
      clock += dt
      const x = at.x - origin.x, z = at.y - origin.y, surface = seenHeight(x, z)
      w.bend.uStroke.value += (act === 'breach' && !landed ? 7 : 2) * dt
      w.bend.uBeat.value = damp(w.bend.uBeat.value, act === 'breach' && y > -HALF ? 0.25 : 1, 3, dt)
      let over = false
      if (act === 'breathe') {
        at.x += 1.6 * Math.cos(heading) * dt
        at.y -= 1.6 * Math.sin(heading) * dt
        over = breathe(dt, x, z, surface)
      } else if (act === 'breach') over = breach(dt, x, z, surface)
      else if (clock > wait) {
        if (calm && breaches > 0) begin('breach', eye)
        else act = null
      }
      w.whale.visible = act === 'breathe' || act === 'breach'
      if (over) {
        w.whale.visible = false
        if (calm && breaches > 0) {
          begin('swim')
          wait = randFloat(...BETWEEN_BREACHES)
        } else act = null
      }
      if (!act) wait = randFloat(...VISITS.between)
      if (!w.whale.visible) return
      w.whale.position.set(at.x - origin.x, y, at.y - origin.y)
      w.whale.rotation.set(roll, heading, pitch)
    },
  }
}
