// Perfiles y backends: errores, ms por frame en cinco planos y memoria de GPU antes y después de tres vueltas.
// Deja una captura de cada variante en shots/pf_<variante>.jpg
async (page) => {
  const out = {};
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const [name, q] of [['alto', ''], ['medio', '&quality=medium'], ['bajo', '&quality=low'], ['webgl2', '&webgl']]) {
    const errs = [];
    const onErr = (e) => errs.push(String(e).slice(0, 200));
    const onCon = (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); };
    page.on('pageerror', onErr); page.on('console', onCon);
    await page.goto('http://localhost:5190/?manual&t=5&nohud' + q);
    await page.waitForFunction(() => (window.__espiral && window.__espiral.step && window.__espiral.stage === 'b') || document.documentElement.dataset.error, null, { timeout: 180000 });
    const failed = await page.evaluate(() => document.documentElement.dataset.error || '');
    if (failed) { out[name] = { failed, errs: errs.slice(0, 2) }; page.off('pageerror', onErr); page.off('console', onCon); continue; }
    const r = await page.evaluate(async () => {
      const e = window.__espiral, mem = () => ({ ...e.renderer.info.memory }), ms = [];
      e.ui.data = false;
      for (const p of [0.16, 0.36, 0.5, 0.66, 0.82]) { e.setP(p); await e.step(40); ms.push(+(await e.step(40)).toFixed(1)); }
      const before = mem();
      for (let lap = 0; lap < 3; lap++) for (let i = 0; i < 100; i++) { e.setP(i / 100); await e.step(2); }
      const after = mem();
      e.setP(0.62); await e.step(40);
      return { backend: e.backend, ms, textures: [before.textures, after.textures], texMB: [Math.round(before.texturesSize / 1048576), Math.round(after.texturesSize / 1048576)], geometries: [before.geometries, after.geometries], targets: [before.renderTargets, after.renderTargets], heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
    });
    await page.screenshot({ path: `shots/pf_${name}.jpg`, type: 'jpeg', quality: 90 });
    out[name] = { ...r, errs: errs.slice(0, 2) };
    page.off('pageerror', onErr); page.off('console', onCon);
  }
  return JSON.stringify(out);
}
