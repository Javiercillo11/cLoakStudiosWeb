// Pasa a WebP el diseño de los soportes de mesa (tools/stands/index.html) y de la tarjeta (tools/stands/card.html) para la escena 3D.
// Los QR (tools/stands/qr-*.svg) llevan dentro, en un comentario, la dirección que abren.
// Uso: node tools/stands.mjs [tarjeta|soporte]
import { chromium } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const src = (file) => pathToFileURL(path.resolve(import.meta.dirname, 'stands', file)).href;
const STAND = { file: 'index.html', width: 960, height: 1120 };
const CARD = { file: 'card.html', width: 1360, height: 800 };
const ART = [
  { id: 'resenas', name: 'soporte-resenas', ...STAND },
  { id: 'carta', name: 'soporte-carta', ...STAND },
  { id: 'anverso', name: 'tarjeta-anverso', ...CARD },
  { id: 'reverso', name: 'tarjeta-reverso', ...CARD },
];
const out = path.resolve(import.meta.dirname, '../public/assets/screens');
const browser = await chromium.launch();
for (const { id, name, file, width, height } of ART) {
  if (process.argv[2] && !name.startsWith(process.argv[2])) continue;
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`${src(file)}#${id}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const { size } = await sharp(await page.screenshot()).webp({ quality: 86 }).toFile(`${out}/${name}.webp`);
  console.log(name, (size / 1024).toFixed(1), 'KB');
  await page.close();
}
await browser.close();
