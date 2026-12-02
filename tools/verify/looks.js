// Comparativa de dirección visual: cuatro planos con el cielo blanco por defecto (Arctic White) y los mismos con ?look=natural (cielo físico).
// Capturas en shots/look_<arctic|natural>_N.jpg
async (page) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  for (const [name, q] of [['arctic', ''], ['natural', '&look=natural']]) {
    await page.goto('http://localhost:5190/?manual&t=5&nohud' + q);
    await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 180000 });
    await page.evaluate(() => { window.__espiral.ui.data = false; });
    let i = 0;
    for (const p of [0.16, 0.47, 0.62, 0.8]) {
      await page.evaluate((p) => { const e = window.__espiral; e.setP(p); return e.step(70); }, p);
      await page.waitForTimeout(1300);
      await page.evaluate(() => window.__espiral.step(2));
      await page.waitForTimeout(600);
      await page.screenshot({ path: `shots/look_${name}_${i++}.jpg`, type: 'jpeg', quality: 92 });
    }
  }
  return 'ok';
}
