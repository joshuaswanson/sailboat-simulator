import * as THREE from 'three'

const SMOOTHS_FLOATS = Boolean(document.createElement('canvas').getContext('webgl2')?.getExtension('OES_texture_float_linear'))

export function createField(values, columns, rows, format) {
  const field = new THREE.DataTexture(SMOOTHS_FLOATS ? values : new Uint16Array(values.length), columns, rows, format, SMOOTHS_FLOATS ? THREE.FloatType : THREE.HalfFloatType)
  field.minFilter = field.magFilter = THREE.LinearFilter
  updateField(field, values)
  return field
}

export function updateField(field, values = field.values) {
  field.values = values
  if (SMOOTHS_FLOATS) field.image.data = values
  else for (let i = 0; i < values.length; i++) field.image.data[i] = THREE.DataUtils.toHalfFloat(values[i])
  field.needsUpdate = true
}
