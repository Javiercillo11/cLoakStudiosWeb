// Empaqueta los fotogramas renderizados de un tramo para la web (src/world/Prerender.ts) y public/prueba-cima/.
// Uso: node tools/prerender/pack.mjs [cima|ladera|valle|fondo|form] [--preview]
//
// Entrada: media/prerender/<dir>/fNNNN.png          fotogramas (índice = muestra de la cámara del tramo)
//          media/prerender/<dir>-preview/fNNNN.png  vista previa (con --preview, rellena lo que falte)
//          media/prerender/<dir>-mask/fNNNN.png     máscara (rojo la roca, verde el cielo, negro la nube), opcional
//          media/prerender/stills/kNNNN.png         fotogramas sueltos en 4K (solo cima)
// Salida:  public/assets/<tramo>/<alto>/NNNN.webp, mask/NNNN.webp y manifest.json
//
// Los fotogramas no tienen por qué estar a intervalos iguales: el manifiesto lleva la p de cada uno.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const chunk = process.argv.find((a) => ['cima', 'ladera', 'valle', 'fondo', 'form'].includes(a)) ?? 'cima';
const preview = process.argv.includes('--preview');
const dirName = chunk === 'cima' ? 'frames' : chunk;
const R = (...a) => resolve(ROOT, 'media/prerender', ...a);
const SRC = [R(dirName), ...(preview ? [R(`${dirName}-preview`)] : [])].filter(existsSync);
const MASKS = R(`${dirName}-mask`), STILLS = R('stills');
const OUT = resolve(ROOT, 'public/assets', chunk);
const camFile = existsSync(R(`${chunk}.json`)) ? R(`${chunk}.json`) : R('camera.json');
const cam = JSON.parse(readFileSync(camFile, 'utf8'));
const QUALITY = 84, MASK_W = 320, MASK_H = 180;

// para cada muestra, el primer origen que la tenga (el render definitivo antes que la vista previa)
const source = new Map();
for (const dir of SRC) for (const f of readdirSync(dir)) {
  const m = /^f(\d{4})\.png$/.exec(f);
  if (m && !source.has(Number(m[1]))) source.set(Number(m[1]), resolve(dir, f));
}
const indices = [...source.keys()].sort((a, b) => a - b);
if (!indices.length) throw new Error(`no hay fotogramas de «${chunk}» en ${SRC.join(', ')}`);
const pad = (n) => String(n).padStart(4, '0');
const probe = (file) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim().split(',').map(Number);
// la resolución de salida es la del render definitivo si lo hay (la vista previa se escala)
const [srcW, srcH] = probe(source.get(indices[indices.length - 1]) && existsSync(R(dirName)) && readdirSync(R(dirName)).length ? resolve(R(dirName), readdirSync(R(dirName)).find((f) => f.endsWith('.png'))) : source.get(indices[0]));

// con cielo transparente (valle, fondo y formulario) el webp lleva alfa: la web pone ahí su cielo y sus nubes
const alpha = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', source.get(indices[0])]).toString().trim().match(/^(rgba|bgra|argb|abgr|ya|yuva|gbrap)/) !== null;
const pixFmt = alpha ? ['-pix_fmt', 'yuva420p'] : [];

rmSync(OUT, { recursive: true, force: true });
const sets = [];
for (const height of [srcH, 720].filter((h, i, a) => h <= srcH && a.indexOf(h) === i)) {
  const dir = resolve(OUT, String(height));
  mkdirSync(dir, { recursive: true });
  const width = Math.round((srcW * height) / srcH / 2) * 2;
  let bytes = 0;
  indices.forEach((src, j) => {
    const out = resolve(dir, `${pad(j)}.webp`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source.get(src), '-vf', `scale=${width}:${height}:flags=lanczos`, '-c:v', 'libwebp', ...pixFmt, '-quality', String(QUALITY), '-compression_level', '5', out]);
    bytes += statSync(out).size;
  });
  sets.push({ height, width, ext: 'webp', bytes });
  console.log(`${chunk} ${width}×${height}: ${indices.length} fotogramas, ${(bytes / 1048576).toFixed(1)} MB (${(bytes / indices.length / 1024).toFixed(0)} KB de media)`);
}

// máscaras de nube: las que haya seguidas desde el primer fotograma (ladera y valle solo las tienen con el mar de
// nubes cerrado); la web no pide máscara a partir de masks.count. Con alfa no hay nubes en el render: una máscara
// que quede de un render anterior con nubes aclararía el relieve donde estaban, así que no se usa
let masks;
const withMask = alpha ? 0 : existsSync(MASKS) ? indices.findIndex((i) => !existsSync(resolve(MASKS, `f${pad(i)}.png`))) : 0;
const maskCount = withMask < 0 ? indices.length : withMask;
if (maskCount > 0) {
  mkdirSync(resolve(OUT, 'mask'), { recursive: true });
  let bytes = 0;
  indices.slice(0, maskCount).forEach((src, j) => {
    const out = resolve(OUT, 'mask', `${pad(j)}.webp`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', resolve(MASKS, `f${pad(src)}.png`), '-vf', `scale=${MASK_W}:${MASK_H}:flags=area`, '-c:v', 'libwebp', '-lossless', '1', out]);
    bytes += statSync(out).size;
  });
  masks = { width: MASK_W, height: MASK_H, ext: 'webp', bytes, count: maskCount };
  console.log(`máscaras: ${maskCount} de ${indices.length}, ${(bytes / 1024).toFixed(0)} KB`);
} else console.log('sin máscaras en este tramo');

// fotogramas en 4K (página de prueba): se muestran al dejar de hacer scroll, si coincide con uno
const stills = [];
if (chunk === 'cima' && existsSync(STILLS)) {
  for (const f of readdirSync(STILLS)) {
    const m = /^k(\d{4})\.png$/.exec(f);
    if (!m) continue;
    const j = indices.indexOf(Number(m[1]));
    if (j < 0) continue;
    const [w, h] = probe(resolve(STILLS, f));
    mkdirSync(resolve(OUT, String(h)), { recursive: true });
    const out = resolve(OUT, String(h), `${pad(j)}.webp`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', resolve(STILLS, f), '-c:v', 'libwebp', '-quality', '88', '-compression_level', '5', out]);
    stills.push({ frame: j, width: w, height: h, url: `${h}/${pad(j)}.webp`, bytes: statSync(out).size });
  }
}

// la animación del formulario avanza con t, no con p
const ps = indices.map((i) => Math.round((cam.samples[i].t ?? cam.samples[i].p) * 1e6) / 1e6);
writeFileSync(resolve(OUT, 'manifest.json'), JSON.stringify({ p0: ps[0], p1: ps[ps.length - 1], frames: indices.length, p: ps, alpha, sets, masks, stills }));
console.log(`manifest: ${indices.length} fotogramas, p de ${ps[0]} a ${ps[ps.length - 1]}`);
