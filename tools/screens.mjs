// Renderiza las pantallas de ejemplo (tools/screens/index.html) a WebP para los dispositivos 3D.
// Uso: node tools/screens.mjs
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';
import { stat } from 'node:fs/promises';

const src = pathToFileURL('tools/screens/index.html').href;
const out = 'public/assets/screens';
const PC = { width: 1280, height: 720 };
const PH = { width: 540, height: 1177 }; // proporción de la pantalla del modelo (0,4586)
const screens = [
  ['web-pc', PC], ['web-ph', PH], ['ped-pc', PC], ['ped-ph', PH], ['carta', PH], ['res', PH],
];
const browser = await chromium.launch();
for (const [id, vp] of screens) {
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
  await page.goto(`${src}?s=${id}`);
  await page.evaluate(() => document.fonts.ready);
  const file = `${out}/${id}.webp`;
  await sharp(await page.screenshot()).webp({ quality: 80 }).toFile(file);
  console.log(id, ((await stat(file)).size / 1024).toFixed(1), 'KB');
  await page.close();
}
await browser.close();
