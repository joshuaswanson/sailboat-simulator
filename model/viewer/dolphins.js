import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { origin, seenHeight, weather } from './sea.js'

const { clamp, randFloat, damp } = THREE.MathUtils
const POD = 5, LENGTH = 2.6, NOSE = 1.1, SPEED = 5, GRAVITY = 9.81
const CALM_ENOUGH = 1.5
const ABEAM = [24, 34], ASTERN = 55, GONE_AHEAD = 65, LONGEST_VISIT = 70, SHARPEST_TURN = 0.25
const CRUISING_DEPTH = 1.5, OUT_OF_SIGHT = 3.5
const BETWEEN_LEAPS = [2.2, 5.5], SECONDS_APART = 0.35

const VISITS = { first: [20, 45], between: [80, 180] }

const BEND_DECLARE = 'uniform float uStroke, uBeat, uArch;'
const BEND = /* glsl */`
  float along = -position.x / 2.5, tailward = smoothstep(0.5, -0.5, along);
  transformed.y += 2.5 * (uBeat * 0.075 * sin(uStroke + along * 2.4) * mix(0.25, 1.0, pow(tailward, 1.4)) - uArch * 0.42 * along * along);`

function bendable(material) {
  const bend = { uStroke: { value: randFloat(0, 6.3) }, uBeat: { value: 1 }, uArch: { value: 0 } }
  const own = material.clone()
  own.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, bend)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${BEND_DECLARE}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${BEND}`)
  }
  own.customProgramCacheKey = () => 'dolphin'
  return { own, bend }
}

async function gather(renderer, scene, camera) {
  const { scene: model } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('dolphin.glb')
  const pod = Array.from({ length: POD }, () => {
    const body = model.clone(), size = randFloat(0.85, 1.05)
    let bend
    body.traverse(o => {
      if (!o.isMesh) return
      const made = bendable(o.material)
      bend = made.bend
      o.material = made.own
      Object.assign(o.material, { metalness: 0, roughness: 0.28 })
      o.material.color.setRGB(0.95, 1.02, 1.12)
      if (o.material.map) renderer.initTexture(o.material.map)
    })
    const dolphin = new THREE.Group()
    dolphin.rotation.order = 'YZX'
    dolphin.scale.setScalar(size * LENGTH / 2.5)
    body.rotation.y = Math.PI
    dolphin.add(body)
    dolphin.visible = false
    return { dolphin, bend }
  })
  await renderer.compileAsync(pod[0].dolphin, camera, scene)
  for (const { dolphin } of pod) scene.add(dolphin)
  return pod
}

export function createDolphins(renderer, scene, ship, splash) {
  const lead = new THREE.Vector2(), point = new THREE.Vector3()
  let pod, gathering = false, wait = randFloat(...VISITS.first), visiting = false, leaving = false, visit = 0, heading = 0, abeam = 0, sinceLeap = 0

  const fromBoat = () => {
    const x = lead.x - origin.x, z = lead.y - origin.y, c = Math.cos(ship.heading), s = Math.sin(ship.heading)
    return { ahead: x * c - z * s, right: x * s + z * c }
  }

  function arrive(camera) {
    const c = Math.cos(ship.heading), s = Math.sin(ship.heading)
    const beyondBoat = camera.position.x * s + camera.position.z * c > 0 ? -1 : 1
    abeam = beyondBoat * randFloat(...ABEAM)
    lead.set(origin.x - ASTERN * c + abeam * s, origin.y + ASTERN * s + abeam * c)
    heading = ship.heading
    visiting = true
    leaving = false
    visit = 0
    pod.forEach((d, i) => Object.assign(d, {
      back: i * 2.6 + randFloat(0, 1.6), out: (i % 2 ? 1 : -1) * randFloat(0.9, 3.4), sway: randFloat(0, 6.3),
      y: -OUT_OF_SIGHT, rise: 0, pitch: 0, leaping: false, airborne: false, dived: false, rest: randFloat(0.5, 4), pace: randFloat(8, 10),
    }))
  }

  function swim(d, dt) {
    const c = Math.cos(heading), s = Math.sin(heading)
    const back = d.back + 0.8 * Math.sin(visit * 0.31 + d.sway), out = d.out + 0.5 * Math.sin(visit * 0.23 + 2 * d.sway)
    const x = lead.x - origin.x - back * c + out * s, z = lead.y - origin.y + back * s + out * c
    const surface = seenHeight(x, z), wasAirborne = d.airborne
    d.airborne = d.y > surface
    if (d.airborne) {
      d.leaping = false
      d.rise -= GRAVITY * dt
    } else {
      d.rest -= dt
      if (!d.leaping && !leaving && d.rest < 0 && sinceLeap > SECONDS_APART && d.y < surface - 0.9 && d.rise > -0.6) {
        d.leaping = true
        d.launch = randFloat(4.2, 6.4)
        d.rest = randFloat(...BETWEEN_LEAPS)
        sinceLeap = 0
      }
      const depth = leaving ? OUT_OF_SIGHT + 1 : CRUISING_DEPTH
      const wanted = d.leaping ? d.launch : clamp(1.4 * (surface - depth - d.y), -1.6, 1.3)
      d.rise = damp(d.rise, wanted, d.leaping ? 6 : 2.4, dt)
    }
    d.y += d.rise * dt
    if (d.airborne && !wasAirborne) {
      d.dived = false
      splash(point.set(x + 0.4 * c, surface, z - 0.4 * s), heading, 0.45)
    }
    const nose = NOSE * Math.cos(d.pitch)
    if (d.airborne && !d.dived && d.rise < 0 && d.y + NOSE * Math.sin(d.pitch) < surface) {
      d.dived = true
      splash(point.set(x + nose * c, surface, z - nose * s), heading, clamp(-d.rise / 5, 0.5, 1.1))
    }
    d.pitch = damp(d.pitch, Math.atan2(d.rise, SPEED), d.airborne || d.leaping ? 14 : 5, dt)
    d.bend.uBeat.value = damp(d.bend.uBeat.value, d.airborne ? 0 : 1, 9, dt)
    d.bend.uArch.value = damp(d.bend.uArch.value, d.airborne ? 1 : 0, 5, dt)
    d.bend.uStroke.value += d.pace * dt
    d.dolphin.position.set(x, d.y, z)
    d.dolphin.rotation.set(0, heading, d.pitch)
    return d.y < surface - OUT_OF_SIGHT
  }

  return {
    summon() { wait = 0 },
    get pod() { return visiting ? pod : [] },
    update(dt, camera) {
      const calm = weather.force < CALM_ENOUGH
      if (!visiting) {
        if (!calm) return
        wait -= dt
        if (!gathering) {
          gathering = true
          gather(renderer, scene, camera).then(arrived => { pod = arrived }, console.error)
        }
        if (!pod || wait > 0) return
        arrive(camera)
      }
      visit += dt
      sinceLeap += dt
      const { ahead, right } = fromBoat()
      const course = ship.heading + clamp(0.03 * (abeam - right), -0.45, 0.45)
      const off = Math.atan2(Math.sin(course - heading), Math.cos(course - heading))
      heading += clamp(off, -SHARPEST_TURN * dt, SHARPEST_TURN * dt)
      lead.x += Math.cos(heading) * SPEED * dt
      lead.y -= Math.sin(heading) * SPEED * dt
      if (!calm || ahead > GONE_AHEAD || visit > LONGEST_VISIT) leaving = true
      const hidden = pod.map(d => swim(d, dt)).every(Boolean)
      visiting = !(leaving && hidden)
      for (const { dolphin } of pod) dolphin.visible = visiting
      if (!visiting) wait = randFloat(...VISITS.between)
    },
  }
}
