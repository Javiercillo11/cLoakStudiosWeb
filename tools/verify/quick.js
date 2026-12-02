// Comprobación rápida: cuatro planos del recorrido y dos vistas de la montaña sola → shots/q_N.jpg
async (page) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 400)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://localhost:5190/?manual&t=5&nohud');
  await page.waitForFunction(() => (window.__espiral && window.__espiral.step && window.__espiral.stage === 'b') || document.documentElement.dataset.error, null, { timeout: 180000 });
  const err = await page.evaluate(() => document.documentElement.dataset.error || '');
  if (err) return 'ERROR ' + err + ' ' + JSON.stringify(errs.slice(0, 3));
  await page.evaluate(() => { window.__espiral.ui.data = false; });
  const ms = [];
  let i = 0;
  for (const p of [0.1, 0.21, 0.44, 0.62, 0.82]) {
    await page.evaluate((p) => { window.__espiral.setP(p); return window.__espiral.step(40); }, p);
    ms.push(+(await page.evaluate(() => window.__espiral.step(20))).toFixed(1));
    await page.screenshot({ path: `shots/q_${i++}.jpg`, type: 'jpeg', quality: 90 });
  }
  return JSON.stringify({ errs: errs.slice(0, 3), ms });
}
