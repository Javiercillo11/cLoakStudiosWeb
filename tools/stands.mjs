// Pasa a WebP el diseño de los soportes de mesa (tools/stands/index.html) para la escena 3D.
// Los QR (tools/stands/qr-*.svg) llevan dentro, en un comentario, la dirección que abren.
// Uso: node tools/stands.mjs
import { chromium } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const src = pathToFileURL(path.resolve(import.meta.dirname, 'stands/index.html')).href;
const out = path.resolve(import.meta.dirname, '../public/assets/screens');
const browser = await chromium.launch();
for (const id of ['resenas', 'carta']) {
  const page = await browser.newPage({ viewport: { width: 960, height: 1120 } });
  await page.goto(`${src}#${id}`);
  await page.evaluate(() => document.fonts.ready);
  const { size } = await sharp(await page.screenshot()).webp({ quality: 86 }).toFile(`${out}/soporte-${id}.webp`);
  console.log(id, (size / 1024).toFixed(1), 'KB');
  await page.close();
}
await browser.close();
