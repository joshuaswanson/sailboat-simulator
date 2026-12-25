import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { lace, origin, seenHeight, weather } from './sea.js'

const { clamp, randFloat, damp } = THREE.MathUtils
const POD = 5, LENGTH = 3.4, NOSE = 1.4, SPEED = 5, GRAVITY = 9.81
const CALM_ENOUGH = 1.5
const ABEAM = [24, 34], ASTERN = 55, GONE_AHEAD = 65, LONGEST_VISIT = 70, SHARPEST_TURN = 0.25
const CRUISING_DEPTH = 1.8, OUT_OF_SIGHT = 3.5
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

const PATCHES = 16, FOAM_LASTS = 6
function createFoam(scene) {
  const square = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
  const patches = Array.from({ length: PATCHES }, () => {
    const uniforms = { uLace: lace, uAge: { value: 0 }, uSeed: { value: Math.random() } }
    const mesh = new THREE.Mesh(square, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D uLace;
        uniform float uAge, uSeed;
        varying vec2 vAt;
        void main() {
          float r = length(vAt), lace = texture2D(uLace, vAt * 0.21 + uSeed).r * 0.6 + texture2D(uLace, vAt.yx * 0.47 + uSeed * 3.0).r * 0.5;
          float cover = (1.0 - smoothstep(0.25, 1.0, r + 0.5 * (0.45 - lace))) * (1.0 - uAge);
          float alpha = smoothstep(0.62 - 0.55 * cover, 0.95 - 0.55 * cover, lace) * smoothstep(0.0, 0.25, cover) * 0.85;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(vec3(0.86, 0.90, 0.91), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    mesh.visible = false
    mesh.renderOrder = 1
    scene.add(mesh)
    return { mesh, uniforms, x: 0, z: 0, size: 1, age: 1 }
  })
  let next = 0
  return {
    leave(x, z, size) {
      Object.assign(patches[next], { x, z, size, age: 0 })
      next = (next + 1) % PATCHES
    },
    update(dt) {
      for (const p of patches) {
        p.age = Math.min(p.age + dt / FOAM_LASTS, 1)
        p.mesh.visible = p.age < 1
        if (!p.mesh.visible) continue
        const x = p.x - origin.x, z = p.z - origin.y, spread = p.size * (0.45 + 0.55 * Math.sqrt(p.age))
        const slopeX = (seenHeight(x + 1, z) - seenHeight(x - 1, z)) / 2, slopeZ = (seenHeight(x, z + 1) - seenHeight(x, z - 1)) / 2
        p.mesh.position.set(x, seenHeight(x, z) + 0.04, z)
        p.mesh.rotation.set(Math.atan(slopeZ), 0, -Math.atan(slopeX))
        p.mesh.scale.set(spread, 1, spread)
        p.uniforms.uAge.value = p.age
      }
    },
  }
}

export function createDolphins(renderer, scene, ship, splash, sound) {
  const foam = createFoam(scene)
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
      back: i * 3.4 + randFloat(0, 1.8), out: (i % 2 ? 1 : -1) * randFloat(1.2, 4.2), sway: randFloat(0, 6.3),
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
    const ahead = NOSE * Math.cos(d.pitch) * (1 - 0.45 * d.bend.uArch.value), nose = d.y + NOSE * Math.sin(d.pitch) - surface, tail = d.y - NOSE * Math.sin(d.pitch) - surface
    if (d.airborne && !wasAirborne) {
      d.dived = false
      splash(point.set(x, surface, z), heading, 0.5)
      sound(0.02)
      foam.leave(x + origin.x, z + origin.y, 1.5)
    }
    if (d.airborne && !d.dived && d.rise < 0 && nose < 0) {
      const power = clamp(-d.rise / 4, 0.7, 1.3)
      d.dived = true
      splash(point.set(x + ahead * c, surface, z - ahead * s), heading, power)
      sound(0.05 * power)
      foam.leave(x + ahead * c + origin.x, z - ahead * s + origin.y, 2.4 * power)
    }
    if (nose * tail < 0) {
      const along = ahead * (nose + tail) / (tail - nose)
      splash(point.set(x + along * c, surface, z - along * s), heading, 5 * Math.abs(d.rise) / 4 * dt)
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
      foam.update(dt)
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
