// Fotograma de respaldo de la escena 3D del hero (sin WebGL, o mientras carga).
// Uso: con `npm run dev` levantado →  node scripts/capture-hero-poster.cjs [url]
// Necesita Playwright (npx playwright install chromium). Escribe
// src/assets/hero/scene-3d-{es,en}.webp con fondo transparente.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const sharp = require('sharp');
const base = process.argv[2] || 'http://localhost:4321';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const [lang, path] of [['es', '/'], ['en', '/en/']]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.hero__visual--3d'), null, { timeout: 60000 });
    const url = await page.evaluate(() => {
      const h = window.__hero;
      h.render();
      return document.querySelector('.hero__canvas').toDataURL('image/png');
    });
    const out = `src/assets/hero/scene-3d-${lang}.webp`;
    await sharp(Buffer.from(url.split(',')[1], 'base64')).webp({ quality: 88, alphaQuality: 90 }).toFile(out);
    console.log('✓', out);
    await page.close();
  }
  await browser.close();
})();
