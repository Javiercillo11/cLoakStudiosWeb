// Texturas PBR de roca para el material de la montaña (Poly Haven, CC0).
// Descarga las fuentes a assets-src/textures/ si faltan, las empaqueta por canales y las pasa a KTX2:
// Todas a 1K: la cámara nunca está a menos de ~700 m y cada tesela cubre decenas de metros.
//   rock_a_col   RGB = albedo (sRGB) · A = altura            marble_cliff_05     BasisLZ
//   rock_a_nrm   RG = normal · B = rugosidad                 marble_cliff_05     UASTC + RDO
//   rock_b_nrm   RG = normal · B = altura                    aerial_rocks_02     UASTC + RDO
// Necesita ffmpeg y el binario `ktx` (igual que tools/assets/build.mjs). Uso: node tools/assets/textures.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = resolve(ROOT, 'assets-src/textures'), OUT = resolve(ROOT, 'public/assets/textures');
mkdirSync(SRC, { recursive: true }); mkdirSync(OUT, { recursive: true });
const MAPS = { diff: 'Diffuse', nor: 'nor_gl', rough: 'Rough', disp: 'Displacement' };

async function source(asset, map) {
  const file = join(SRC, `${asset}_${map}.jpg`);
  if (existsSync(file)) return file;
  const info = await (await fetch(`https://api.polyhaven.com/files/${asset}`, { headers: { 'User-Agent': 'texture-fetch/1.0' } })).json();
  const url = info[MAPS[map]]['2k'].jpg.url;
  writeFileSync(file, Buffer.from(await (await fetch(url, { headers: { 'User-Agent': 'texture-fetch/1.0' } })).arrayBuffer()));
  console.log('descargado', file);
  return file;
}
function findKtx() {
  const opt = join(homedir(), '.local/opt');
  if (existsSync(opt)) for (const d of readdirSync(opt)) if (d.startsWith('KTX-Software') && existsSync(join(opt, d, 'bin/ktx'))) return { bin: join(opt, d, 'bin/ktx'), lib: join(opt, d, 'lib') };
  return { bin: 'ktx', lib: '' };
}
const ktx = findKtx();
const env = { ...process.env, LD_LIBRARY_PATH: [ktx.lib, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
const mb = (f) => (statSync(f).size / 1048576).toFixed(2) + ' MB';
function encode(name, srgb, lz) {
  const png = join(SRC, `${name}.png`), out = join(OUT, `${name}.ktx2`);
  const enc = lz ? ['--encode', 'basis-lz', '--clevel', '4', '--qlevel', '200'] : ['--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', '1.5', '--zstd', '18'];
  execFileSync(ktx.bin, ['create', '--format', srgb ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM', '--assign-tf', srgb ? 'srgb' : 'linear', ...enc, '--generate-mipmap', png, out], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(`${name}: ${mb(out)}`);
}
/** RG de `a`, B de `b` (gris). */
const packNormal = (a, b, out, size) => ff(['-i', a, '-i', b, '-filter_complex',
  `[0]scale=${size}:${size},format=gbrp,extractplanes=r+g[r][g];[1]scale=${size}:${size},format=gray[b];[g][b][r]mergeplanes=0x001020:gbrp`, '-frames:v', '1', out]);

const A = 'marble_cliff_05', B = 'aerial_rocks_02';
ff(['-i', await source(A, 'diff'), '-i', await source(A, 'disp'), '-filter_complex', '[0]scale=1024:1024[c];[1]scale=1024:1024,format=gray[a];[c][a]alphamerge', '-frames:v', '1', join(SRC, 'rock_a_col.png')]);
packNormal(await source(A, 'nor'), await source(A, 'rough'), join(SRC, 'rock_a_nrm.png'), 1024);
packNormal(await source(B, 'nor'), await source(B, 'disp'), join(SRC, 'rock_b_nrm.png'), 1024);
encode('rock_a_col', true, true);
encode('rock_a_nrm', false, false);
encode('rock_b_nrm', false, false);
