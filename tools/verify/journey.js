// Captura el recorrido completo en modo manual (no depende de que la ventana esté visible).
// Se ejecuta con el MCP de Playwright: browser_run_code_unsafe { filename: "tools/verify/journey.js" }
async (page) => {
  const ps = [0.01, 0.04, 0.1, 0.16, 0.21, 0.26, 0.31, 0.36, 0.4, 0.44, 0.5, 0.56, 0.62, 0.66, 0.72, 0.77, 0.82, 0.87, 0.91, 0.96];
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://localhost:5190/?manual&t=5&nohud');
  await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 120000 });
  await page.evaluate(() => { window.__espiral.ui.data = false; });
  const ms = [];
  for (let i = 0; i < ps.length; i++) {
    await page.evaluate((p) => { window.__espiral.setP(p); return window.__espiral.step(36); }, ps[i]);
    ms.push(+(await page.evaluate(() => window.__espiral.step(12))).toFixed(1));
    await page.screenshot({ path: `shots/n_${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 90 });
  }
  return JSON.stringify({ errs: errs.slice(0, 4), ms });
}
