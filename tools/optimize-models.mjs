// Optimiza los GLB exportados desde Blender (blender/out/web) hacia public/assets/3d.
// Uso: npm run assets
import { readdir, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, weld, reorder, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const SRC = 'blender/out/web';
const OUT = 'public/assets/3d';
// El portátil y el móvil de la web salen de tools/import-devices.mjs, no de Blender.
const EXTERNAL = new Set(['laptop.glb', 'phone.glb']);

await MeshoptEncoder.ready;
await mkdir(OUT, { recursive: true });
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

for (const file of (await readdir(SRC)).filter((f) => f.endsWith('.glb') && !EXTERNAL.has(f))) {
  const doc = await io.read(join(SRC, file));
  await doc.transform(
    dedup(),
    // keepAttributes: las UV de las pantallas no tienen textura en el GLB y no deben eliminarse.
    prune({ keepAttributes: true }),
    weld(),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  await io.write(join(OUT, file), doc);
  const [a, b] = await Promise.all([stat(join(SRC, file)), stat(join(OUT, file))]);
  console.log(`${file}: ${(a.size / 1024).toFixed(1)} KB -> ${(b.size / 1024).toFixed(1)} KB`);
}
