// Línea base / medición por fase: 20 planos del recorrido con ms por frame, estadísticas del renderer y tiempo de carga.
// Prefijo de las capturas en globalThis.__prefix (por defecto «m»): shots/<prefijo>_NN.jpg
// MCP de Playwright: browser_run_code_unsafe { filename: "tools/verify/baseline.js" }
async (page) => {
  const prefix = globalThis.__prefix || 'm';
  const query = globalThis.__query || '';
  const ps = [0.01, 0.04, 0.1, 0.16, 0.21, 0.26, 0.31, 0.36, 0.4, 0.44, 0.5, 0.56, 0.62, 0.66, 0.72, 0.77, 0.82, 0.87, 0.91, 0.96];
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.setViewportSize({ width: 1280, height: 720 });
  const t0 = Date.now();
  await page.goto('http://localhost:5190/?manual&t=5&nohud' + query);
  await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 180000 });
  const loadMs = Date.now() - t0;
  await page.evaluate(() => { window.__espiral.ui.data = false; });
  const ms = [];
  let info = null;
  for (let i = 0; i < ps.length; i++) {
    await page.evaluate((p) => { window.__espiral.setP(p); return window.__espiral.step(36); }, ps[i]);
    ms.push(+(await page.evaluate(() => window.__espiral.step(12))).toFixed(1));
    if (i === 10) info = await page.evaluate(() => {
      const e = window.__espiral, r = e.renderer.info;
      let tris = 0; e.scene.traverse((o) => { const g = o.geometry; if (g) tris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.count || 1); });
      return { backend: e.backend, tier: e.quality.tier, render: { ...r.render }, memory: { ...r.memory }, sceneTriangles: Math.round(tris), dpr: e.renderer.getPixelRatio(), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
    });
    await page.screenshot({ path: `shots/${prefix}_${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 90 });
  }
  return JSON.stringify({ errs: errs.slice(0, 4), loadMs, ms, info });
}
