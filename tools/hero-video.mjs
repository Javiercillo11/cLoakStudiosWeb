// Prepara el vídeo de la portada (la puerta de luz): lo encaja en la proporción de cada pantalla 3D
// (portátil 16:9, móvil 540:1177), funde sus bordes con el fondo de la web y hace el bucle de ida y
// vuelta: la cámara se acerca y se aleja, frenando en los extremos, sin ningún corte.
// Uso: node tools/hero-video.mjs <vídeo original de 1664 × 1248>. Necesita ffmpeg.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const source = process.argv[2];
if (!source) throw new Error('Falta la ruta del vídeo original');
const OUT = path.resolve(import.meta.dirname, '../public/assets/video');
const BG = '#050505'; // --space en tokens.css
const FPS = 24;
const FRAMES = 241;
/** Fotogramas de frenada en cada extremo del vaivén. */
const RAMP = 36;
const run = promisify(execFile);

/** Paradas de un fundido suave de `a` a `b`, sin aristas que delaten dónde empieza o acaba. */
const fade = (from, to, a, b) =>
  Array.from({ length: 17 }, (_, i) => [from + ((to - from) * i) / 16, a + (b - a) * (i / 16) ** 3 * ((i / 16) * ((i / 16) * 6 - 15) + 10)]);
/** Degradado blanco con paradas [posición 0..1, opacidad]: donde es blanco se ve el fondo de la web. */
const gradient = (id, dir, stops) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${dir === 'x' ? 1 : 0}" y2="${dir === 'y' ? 1 : 0}">${stops
    .map(([at, a]) => `<stop offset="${at}" stop-color="#fff" stop-opacity="${a}"/>`).join('')}</linearGradient>`;

// `size`: alto del vídeo dentro del encuadre; `y`: dónde empieza. En vertical la puerta queda por
// debajo del texto y lejos de él y de los botones aun en su momento más grande: va del 43,7 % al 76,7 % del alto
// (Hero.astro cuenta con ello). El suelo se apaga hacia abajo, donde va «Scroll para descubrir».
const CUTS = [
  {
    name: 'hero', w: 1920, h: 1080, size: 1080, y: 0, crf: 22,
    x: [[0, 1], ...fade(0.13, 0.42, 1, 0), ...fade(0.58, 0.87, 0, 1), [1, 1]],
    v: [[0, 0], [0.788, 0], [0.814, 0.45], [0.833, 0.7], [0.88, 0.86], [0.95, 0.96], [1, 1]],
  },
  {
    name: 'hero-vertical', w: 720, h: 1568, size: 880, y: 495, crf: 23,
    x: [[0, 0], [1, 0]],
    v: [[0, 1], ...fade(0.317, 0.4375, 1, 0), [0.764, 0], [0.783, 0.55], [0.82, 0.85], [0.875, 1], [1, 1]],
  },
];

/** Fotograma del original para cada paso de la ida: velocidad constante salvo en los extremos. */
const LAST = FRAMES - 1;
const STEPS = LAST + RAMP;
const at = (i) => {
  if (i < RAMP) return (i * i) / (2 * RAMP);
  if (i > STEPS - RAMP) return LAST - (STEPS - i) ** 2 / (2 * RAMP);
  return i - RAMP / 2;
};

await mkdir(OUT, { recursive: true });
const tmp = await mkdtemp(path.join(tmpdir(), 'hero-'));
try {
  const [src, seq] = [path.join(tmp, 'src'), path.join(tmp, 'seq')];
  await Promise.all([mkdir(src), mkdir(seq)]);
  await run('ffmpeg', ['-v', 'error', '-i', source, '-q:v', '1', `${src}/%04d.jpg`]);
  const files = (await readdir(src)).sort();
  if (files.length !== FRAMES) throw new Error(`Se esperaban ${FRAMES} fotogramas y hay ${files.length}`);
  for (let i = 0; i < STEPS * 2; i++) {
    const f = files[Math.round(at(i <= STEPS ? i : 2 * STEPS - i))];
    await symlink(path.join(src, f), path.join(seq, `${String(i).padStart(4, '0')}.jpg`));
  }
  for (const { name, w, h, size, y, crf, x, v } of CUTS) {
    const mask = path.join(tmp, `${name}.png`);
    await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${gradient('x', 'x', x)}${gradient('v', 'y', v)}</defs>
      <rect width="100%" height="100%"/><rect width="100%" height="100%" fill="url(#x)"/><rect width="100%" height="100%" fill="url(#v)"/></svg>`)).png().toFile(mask);
    const vw = Math.round((size * 4) / 3 / 2) * 2;
    const fit = `scale=${vw}:${size},crop=${Math.min(w, vw)}:${size},pad=${w}:${h}:(ow-iw)/2:${y}:color=0x${BG.slice(1)},setsar=1`;
    const out = `${OUT}/${name}.mp4`;
    // En 16 bits, para que el fundido no haga escalones. Los negros del original bajan de BG y tiran a rojo:
    // se igualan a BG. Un grano mínimo disimula lo que quede al pasar a 8 bits.
    const floor = `max(val\\,${parseInt(BG.slice(1, 3), 16) * 257})`;
    await run('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${seq}/%04d.jpg`, '-loop', '1', '-i', mask,
      '-filter_complex', `[0]${fit},format=gbrp16,lutrgb=r=${floor}:g=${floor}:b=${floor},split[l][c];[c]drawbox=c=0x${BG.slice(1)}:t=fill,format=gbrp16[bg];`
        + `[1]format=gbrp16[m];[l][bg][m]maskedmerge,scale=out_range=tv:sws_dither=ed,format=yuv420p,noise=c0s=2:c0f=t`,
      '-frames:v', String(STEPS * 2), '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-aq-mode', '3', '-movflags', '+faststart', out]);
    const first = path.join(tmp, `${name}-0.png`);
    await run('ffmpeg', ['-v', 'error', '-y', '-i', out, '-frames:v', '1', first]);
    await sharp(first).webp({ quality: 90 }).toFile(`${OUT}/${name}.webp`);
    console.log(name, `${w}×${h}`);
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}
