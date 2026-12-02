// Montaña sola (sin nubes) desde 8 azimuts × 2 alturas, para comparar siluetas entre versiones.
// Capturas en shots/<prefijo>_NN.jpg (globalThis.__prefix, por defecto «tt»).
async (page) => {
  const prefix = globalThis.__prefix || 'tt2';
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://localhost:5190/?manual&t=5&nohud&noclouds&p=0.3&cam=0,0,0,0,0,0');
  await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 180000 });
  await page.evaluate(() => { window.__espiral.ui.data = false; });
  let i = 0;
  for (const [dist, y, ty] of [[6200, 1500, 1500], [4200, 3300, 2100]]) for (let a = 0; a < 8; a++) {
    const th = (a / 8) * Math.PI * 2;
    await page.evaluate((c) => { window.__espiral.params.cam = c; return window.__espiral.step(8); }, [Math.cos(th) * dist, y, Math.sin(th) * dist, 0, ty, 0]);
    await page.screenshot({ path: `shots/${prefix}_${String(i++).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 90 });
  }
  return 'ok ' + i;
}
