// Graba dos secuencias en modo manual (30 fps, dos frames de simulación por fotograma):
//   shots/v/  cruce del mar de nubes (p 0,17 → 0,42)
//   shots/w/  bucle: valle de noche → niebla → cumbre al alba (p 0,90 → 1,08)
// Después: ffmpeg -framerate 30 -i shots/v/%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 media/cruce.mp4
async (page) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://localhost:5190/?manual');
  await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 120000 });
  await page.evaluate(() => { window.__espiral.ui.data = false; });
  const run = async (dir, from, to, frames) => {
    await page.evaluate((p) => { window.__espiral.setP(p); return window.__espiral.step(40); }, from);
    for (let i = 0; i < frames; i++) {
      // suavizado de entrada y salida para que el vídeo no arranque en seco
      const t = i / (frames - 1), s = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
      await page.evaluate((p) => { window.__espiral.setP(p); return window.__espiral.step(2); }, from + (to - from) * s);
      await page.screenshot({ path: `shots/${dir}/${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 92 });
    }
  };
  if (!globalThis.__onlyLoop) await run('v', 0.17, 0.42, 390);
  await run('w', 0.9, 1.08, 300);
  return 'ok';
}
