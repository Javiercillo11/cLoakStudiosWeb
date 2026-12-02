// npm run assets — plan §2.3 / §6.3
// assets-src/**/*.glb → public/assets/*.glb con meshopt + texturas KTX2
// (UASTC para normales/macro, ETC1S para el resto). Requiere `toktx` (KTX-Software) en el PATH.
import { execFileSync } from 'node:child_process';
import { readdirSync, mkdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';

const SRC = 'assets-src';
const OUT = 'public/assets';
mkdirSync(OUT, { recursive: true });
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const glbs = walk(SRC).filter((f) => f.endsWith('.glb') || f.endsWith('.gltf'));
if (!glbs.length) {
  console.log('No hay .glb en assets-src/ todavía (exporta desde Blender).');
  process.exit(0);
}
const bin = 'node_modules/.bin/gltf-transform';
for (const src of glbs) {
  const tmp = join(OUT, `.${basename(src)}.tmp.glb`);
  const out = join(OUT, basename(src).replace(/\.gltf$/, '.glb'));
  const run = (...a) => execFileSync(bin, a, { stdio: 'inherit' });
  run('optimize', src, tmp, '--compress', 'meshopt', '--texture-compress', 'false');
  // macro y normales en UASTC, resto ETC1S
  run('uastc', tmp, tmp, '--slots', '{normalTexture,*macro*}', '--level', '2', '--zstd', '18');
  run('etc1s', tmp, out, '--quality', '200');
  console.log('✓', out);
}
