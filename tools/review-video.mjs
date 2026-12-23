// Graba la pantalla de «Placa NFC para reseñas» (tools/screens/resena.html): aviso NFC, estrellas, texto y gracias.
// Uso: node tools/review-video.mjs. Necesita ffmpeg.
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { encode, FPS, frameFile, SHOTS } from './clip.mjs';

const { w, h, crf } = SHOTS.find((s) => s.kind === 'ph');
const dir = await mkdtemp(path.join(tmpdir(), 'review-'));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(pathToFileURL(path.resolve(import.meta.dirname, 'screens/resena.html')).href);
  await page.evaluate(() => document.fonts.ready);
  const frames = Math.round((await page.evaluate('DURATION')) * FPS);
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.frame(t), i / FPS);
    await page.screenshot({ path: frameFile(dir, i), type: 'jpeg', quality: 95 });
  }
  // La página ya dibuja su barra de estado: no hace falta franja.
  await encode({ name: 'resena-ph', dir, frames, w, h, bar: 0, bg: '#000000', crf });
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
