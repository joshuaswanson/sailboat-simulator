import { writeFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import { dedup, prune, resample, weld } from '@gltf-transform/functions'
import draco from 'draco3dgltf'
import { MeshoptEncoder } from 'meshoptimizer'

const [source, target] = process.argv.slice(2)

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco.createDecoderModule(), 'meshopt.encoder': MeshoptEncoder })
const model = await io.read(source)
for (const animation of model.getRoot().listAnimations()) if (!animation.getName().endsWith('inPlace')) animation.dispose()
model.createExtension(KHRDracoMeshCompression).dispose()
await model.transform(dedup(), weld(), resample(), prune())
model.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
const packed = await io.writeBinary(model)
writeFileSync(target, packed)
console.log(`${(packed.length / 1e6).toFixed(2)} MB`)
