// Capturas de revisión por sección: node tools/shots.mjs [selector ...]  (por defecto, todas)
import { chromium } from '@playwright/test';
const url = process.env.URL ?? 'http://localhost:4330/';
const out = '.impeccable/review';
const sections = process.argv.slice(2).length ? process.argv.slice(2) : ['portada', 'servicios', 'contacto'];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, w, h] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3800);
  for (const id of sections) {
    await page.evaluate((id) => document.getElementById(id).scrollIntoView({ behavior: 'instant', block: 'start' }), id);
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `${out}/${name}-${id}.png` });
  }
  console.log(name, errors);
  await page.close();
}
await browser.close();
