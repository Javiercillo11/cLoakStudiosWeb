// Genera la imagen social (og.jpg) a partir de la portada real.
// Uso: npm run build && npm run preview -- --port 4330, y después: node tools/poster.mjs
import { chromium } from '@playwright/test';
import sharp from 'sharp';
const url = process.env.URL ?? 'http://localhost:4330/';
// Imagen Open Graph (1200 × 630) a partir de la portada real.
{
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await p.goto(url, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  await p.addStyleTag({ content: '.nav, .header__actions { visibility: hidden !important }' });
  await sharp(await p.screenshot()).jpeg({ quality: 84, mozjpeg: true }).toFile('public/og.jpg');
  console.log('og.jpg');
  await b.close();
}
