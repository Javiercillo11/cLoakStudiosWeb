// Cuatro planos para juzgar la nieve (cima de cerca, cumbre sobre nubes, pared y ladera). Capturas en shots/nieve_<prefijo>_N.jpg
async (page) => {
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); }); page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('http://localhost:5190/?manual&t=5&nohud');
  await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 180000 });
  await page.evaluate(() => { window.__espiral.ui.data = false; });
  let i = 0; const ms = [];
  for (const p of [0.10, 0.16, 0.47, 0.56]) {
    await page.evaluate((p) => { const e = window.__espiral; e.setP(p); return e.step(70); }, p);
    ms.push(+(await page.evaluate(() => window.__espiral.step(12))).toFixed(1));
    await page.waitForTimeout(1300);
    await page.evaluate(() => window.__espiral.step(2));
    await page.waitForTimeout(600);
    await page.screenshot({ path: `shots/nieve_despues_${i++}.jpg`, type: 'jpeg', quality: 92 });
  }
  return JSON.stringify({ errs: errs.slice(0, 4), ms });
}
