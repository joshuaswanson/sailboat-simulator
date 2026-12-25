import { writeFileSync } from 'node:fs'
import { Accessor, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const STEPS_PER_UNIT = { POSITION: 2 ** 16, TEXCOORD_0: 2 ** 16 }
const [source, target = source] = process.argv.slice(2)

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
const model = await io.read(source)
await model.transform(dedup())

await Promise.all(model.getRoot().listTextures().map(async texture => {
  const pixels = await sharp(texture.getImage()).webp({ lossless: true, exact: true, effort: 6 }).toBuffer()
  texture.setImage(pixels).setMimeType('image/webp')
}))
model.createExtension(EXTTextureWebP).setRequired(true)

const roundTo = (accessor, steps) => accessor.setArray(accessor.getArray().map(v => Math.round(v * steps) / steps))
const toShorts = accessor => accessor.setArray(Int16Array.from(accessor.getArray(), v => Math.round(v * 32767))).setNormalized(true)
const done = new Set()
for (const mesh of model.getRoot().listMeshes()) for (const part of mesh.listPrimitives()) for (const name of part.listSemantics()) {
  const accessor = part.getAttribute(name)
  if (done.has(accessor) || accessor.getComponentType() !== Accessor.ComponentType.FLOAT) continue
  done.add(accessor)
  if (name === 'NORMAL') toShorts(accessor)
  else roundTo(accessor, STEPS_PER_UNIT[name])
}

await model.transform(weld())
model.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
const packed = await io.writeBinary(model)
writeFileSync(target, packed)
console.log(`${(packed.length / 1e6).toFixed(1)} MB`)
