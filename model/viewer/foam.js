import * as THREE from 'three'
import { lace, origin, seenHeight } from './sea.js'

export function createFoam(scene, count, seconds) {
  const square = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
  const patches = Array.from({ length: count }, () => {
    const uniforms = { uLace: lace, uGrain: { value: 1 }, uAge: { value: 0 }, uSeed: { value: Math.random() } }
    const mesh = new THREE.Mesh(square, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D uLace;
        uniform float uAge, uSeed, uGrain;
        varying vec2 vAt;
        void main() {
          float r = length(vAt), lace = texture2D(uLace, vAt * 0.21 * uGrain + uSeed).r * 0.6 + texture2D(uLace, vAt.yx * 0.47 * uGrain + uSeed * 3.0).r * 0.5;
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
      patches[next].uniforms.uGrain.value = Math.max(1, size / 3)
      next = (next + 1) % count
    },
    update(dt) {
      for (const p of patches) {
        p.age = Math.min(p.age + dt / seconds, 1)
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
