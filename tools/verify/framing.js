async (page) => {
  // proyecta la cima a pantalla a lo largo del recorrido (x, y en −1…1; fuera de ese rango = fuera de cuadro)
  return await page.evaluate(async () => {
    const e = window.__espiral, T = e.camera.position.constructor, out = [];
    let best = -1, bx = 0, bz = 0;
    for (let p = 0.02; p < 0.95; p += 0.03) {
      e.setP(p); await e.step(2);
      const v = new T(150, 2810, -110).project(e.camera);
      out.push([+p.toFixed(2), +v.x.toFixed(2), +v.y.toFixed(2), Math.round(e.camera.position.length()), Math.round(e.camera.position.y)]);
    }
    return JSON.stringify(out);
  });
}
