// Convierte los fotogramas de una pantalla en su vídeo en bucle y su imagen fija (public/assets). Necesita ffmpeg.
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const ASSETS = path.resolve(import.meta.dirname, '../public/assets');
export const FPS = 25;
const FADE = 12; // fotogramas fundidos entre el final y el principio
const run = promisify(execFile);

// `bar`: franja superior (px del vídeo) que en el móvil ocupa la barra de estado.
export const SHOTS = [
  { kind: 'pc', w: 1280, h: 720, bar: 0, view: { width: 1280, height: 720 }, dpr: 1, crf: 27 },
  { kind: 'ph', w: 540, h: 1176, bar: 56, view: { width: 390, height: 809 }, dpr: 540 / 390, crf: 27 },
];
export const frameFile = (dir, i) => `${dir}/${String(i).padStart(4, '0')}.jpg`;

/** `dir`: carpeta con los `frames` fotogramas; `bg`: color de la franja superior. */
export async function encode({ name, dir, frames, bg, w, h, bar, crf }) {
  const fit = `scale=${w}:${h - bar},pad=${w}:${h}:0:${bar}:color=${bg},setsar=1,format=yuv420p`;
  const mp4 = `${ASSETS}/video/${name}.mp4`;
  await run('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${dir}/%04d.jpg`, '-filter_complex',
    `[0]${fit},split[a][b];[a]trim=start_frame=${FADE},setpts=PTS-STARTPTS[m];[b]trim=end_frame=${FADE},setpts=PTS-STARTPTS[s];[m][s]xfade=duration=${FADE / FPS}:offset=${(frames - 2 * FADE) / FPS}`,
    '-an', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(crf), '-movflags', '+faststart', mp4]);
  // La imagen fija sale del propio vídeo: el relevo entre ambos no se nota.
  await run('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-frames:v', '1', `${dir}/still.png`]);
  const webp = `${ASSETS}/screens/${name}.webp`;
  await sharp(`${dir}/still.png`).webp({ quality: 80 }).toFile(webp);
  const kb = async (f) => `${((await stat(f)).size / 1024).toFixed(0)} KB`;
  console.log(name, `${w}×${h}`, `${frames} fotogramas`, await kb(mp4), await kb(webp));
}
