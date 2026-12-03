// Empaqueta los recursos para la web:
//   mallas   assets-src/meshes/*.glb          → public/assets/meshes/*.glb   (meshopt, posiciones a 16 bits)
//   mapas    assets-src/terrain/*_maps_*.png  → public/assets/terrain/*.ktx2 (UASTC + RDO + zstd, con mipmaps)
// Necesita el binario `ktx` de KTX-Software ≥ 4.4 (en PATH o en ~/.local/opt/KTX-Software-*/bin).
// Uso: node tools/assets/build.mjs [mallas|mapas]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const only = process.argv[2];
const mb = (f) => (statSync(f).size / 1048576).toFixed(2) + ' MB';

function findKtx() {
  const opt = join(homedir(), '.local/opt');
  if (existsSync(opt)) for (const d of readdirSync(opt)) if (d.startsWith('KTX-Software') && existsSync(join(opt, d, 'bin/ktx'))) return { bin: join(opt, d, 'bin/ktx'), lib: join(opt, d, 'lib') };
  return { bin: 'ktx', lib: '' };
}

if (!only || only === 'mallas') {
  mkdirSync(resolve(ROOT, 'public/assets/meshes'), { recursive: true });
  for (const f of readdirSync(resolve(ROOT, 'assets-src/meshes')).filter((n) => n.endsWith('.glb'))) {
    const src = resolve(ROOT, 'assets-src/meshes', f), out = resolve(ROOT, 'public/assets/meshes', f);
    execFileSync('npx', ['gltf-transform', 'meshopt', src, out, '--level', 'high', '--quantize-position', '16'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
    console.log(`${f}: ${mb(src)} → ${mb(out)}`);
  }
}

if (!only || only === 'mapas') {
  const ktx = findKtx();
  const env = { ...process.env, LD_LIBRARY_PATH: [ktx.lib, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
  for (const f of readdirSync(resolve(ROOT, 'assets-src/terrain')).filter((n) => /_(maps|masks)_\d+\.png$/.test(n))) {
    const src = resolve(ROOT, 'assets-src/terrain', f), out = resolve(ROOT, 'public/assets/terrain', f.replace('.png', '.ktx2'));
    // datos lineales (normal, oclusión, curvatura): UASTC de calidad alta y sin RDO. La optimización RDO ahorraba
    // un 20 % pero dejaba bloques de 4×4 visibles en las normales («montaña pixelada»).
    // las máscaras (nieve, caudal) son suaves y no se derivan: BasisLZ, diez veces más ligero
    const enc = /_masks_/.test(f) ? ['--encode', 'basis-lz', '--clevel', '4', '--qlevel', '220'] : ['--encode', 'uastc', '--uastc-quality', '3', '--zstd', '18'];
    execFileSync(ktx.bin, ['create', '--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', ...enc, '--generate-mipmap', src, out], { env, stdio: ['ignore', 'ignore', 'inherit'] });
    console.log(`${f}: ${mb(src)} → ${mb(out)}`);
  }
}
