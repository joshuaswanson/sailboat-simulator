import * as THREE from 'three'

export const immersed = { value: false }
export const beneath = { uBeneath: { value: null }, uSounding: { value: null } }

const frame = new THREE.Vector2()

export function lookBeneath(renderer) {
  renderer.getDrawingBufferSize(frame)
  const seen = beneath.uBeneath.value
  if (seen?.image.width !== frame.x || seen.image.height !== frame.y) {
    seen?.dispose()
    beneath.uBeneath.value = new THREE.FramebufferTexture(frame.x, frame.y)
    beneath.uBeneath.value.minFilter = beneath.uBeneath.value.magFilter = THREE.LinearFilter
  }
  renderer.copyFramebufferToTexture(beneath.uBeneath.value)
}

export function createSounder(renderer, boat, model) {
  const plain = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), solids = [], others = []
  model.traverse(o => { if (o.isMesh) (o.material.transparent ? others : solids).push(o) })
  const looks = solids.map(o => o.material), depths = solids.map(o => o.customDepthMaterial ?? plain)
  const target = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  beneath.uSounding.value = target.depthTexture
  return camera => {
    renderer.getDrawingBufferSize(frame)
    if (target.width !== frame.x || target.height !== frame.y) target.setSize(frame.x, frame.y)
    boat.updateMatrixWorld()
    const shown = others.map(o => o.visible)
    others.forEach(o => { o.visible = false })
    solids.forEach((o, i) => { o.material = depths[i] })
    renderer.setRenderTarget(target)
    renderer.render(model, camera)
    renderer.setRenderTarget(null)
    solids.forEach((o, i) => { o.material = looks[i] })
    others.forEach((o, i) => { o.visible = shown[i] })
  }
}

export const BENEATH_GLSL = /* glsl */`
  uniform sampler2D uBeneath;
  uniform highp sampler2D uSounding;
  float soundingAt(vec2 screen) {
    float d = texture2D(uSounding, screen).r;
    bool nothingThere = d > 0.999999 || d <= 0.0;
    return nothingThere ? 1e4 : projectionMatrix[3][2] / (2.0 * d - 1.0 + projectionMatrix[2][2]);
  }
  vec3 seenThrough(float path, float stirred) {
    path *= 1.0 + 0.8 * stirred;
    return exp(-vec3(0.80, 0.42, 0.52) * 1.6 * path - 1.1 * pow(path, 3.0));
  }`
