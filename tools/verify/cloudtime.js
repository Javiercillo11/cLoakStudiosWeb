// Cuánto tramo del recorrido se pasa dentro de la nube: contraste de la imagen (desviación típica del brillo, 0–255)
// y altitud de la cámara cada 1 % entre p = 0,16 y p = 0,46. Por debajo de ~6 no se distingue nada.
async (page) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://localhost:5190/?manual&t=5&nohud');
  await page.waitForFunction(() => window.__espiral && window.__espiral.step && window.__espiral.stage === 'b', null, { timeout: 180000 });
  return await page.evaluate(async () => {
    const e = window.__espiral, cv = document.getElementById('scene'), out = [];
    e.ui.data = false;
    const o = new OffscreenCanvas(96, 54), c = o.getContext('2d', { willReadFrequently: true });
    e.setP(0.15); await e.step(40);
    for (let i = 16; i <= 46; i++) {
      const p = i / 100;
      e.setP(p); await e.step(24);
      // a veces el lienzo se lee vacío: se repite el fotograma hasta que hay imagen
      let d, s = 0, s2 = 0;
      for (let tries = 0; tries < 6; tries++) {
        await e.step(1);
        c.drawImage(await createImageBitmap(cv), 0, 0, 96, 54);
        d = c.getImageData(0, 0, 96, 54).data; s = 0; s2 = 0;
        for (let k = 0; k < d.length; k += 4) { const l = 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]; s += l; s2 += l * l; }
        if (s > 0) break;
      }
      const n = d.length / 4;
      out.push([p, Math.round(e.camera.position.y), +Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)).toFixed(1)]);
    }
    return JSON.stringify(out);
  });
}
