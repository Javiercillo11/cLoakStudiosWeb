// Exporta la cámara de la animación del formulario de contacto (formPose en src/world/journey.ts) para Blender:
// desde la pose del recorrido en FORM_P hasta la panorámica, en fotogramas a intervalos iguales de t.
// Uso: node --experimental-transform-types tools/prerender/formcam.mjs <fotogramas> <salida.json>
// Cada muestra lleva p = FORM_P (sol, luz y nubes del recorrido en ese punto) y t, el avance de la animación.
// El giro de las pantallas anchas (FORM_TURN) no va en la cámara: el render es más ancho y la web desplaza el encuadre.
import { readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (e) {
      if (specifier.startsWith('.')) return next(specifier + '.ts', context);
      throw e;
    }
  },
});
const { SpiralPath } = await import('../../src/world/SpiralPath.ts');
const { FORM_P, formPose, geoToWorld, sunAzimuth, sunElevation } = await import('../../src/world/journey.ts');

const ROOT = resolve(import.meta.dirname, '../..');
const frames = Number(process.argv[2] ?? 72);
const out = process.argv[3] ?? resolve(ROOT, 'media/prerender/form.json');
const meta = JSON.parse(readFileSync(resolve(ROOT, 'public/assets/terrain/terrain.json'), 'utf8'));
const raw = new Uint16Array(readFileSync(resolve(ROOT, 'public/assets/terrain/height512.bin')).buffer.slice(0));
const heights = Float32Array.from(raw, (v) => (v / 65535) * meta.maxHeight);
const n = meta.size, half = meta.extent / 2, cell = meta.extent / n;
const terrain = {
  meta,
  heightAt(x, z) {
    const fx = Math.min(n - 1.001, Math.max(0, (x + half) / cell - 0.5)), fz = Math.min(n - 1.001, Math.max(0, (z + half) / cell - 0.5));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, k = iz * n + ix;
    return (heights[k] * (1 - tx) + heights[k + 1] * tx) * (1 - tz) + (heights[k + n] * (1 - tx) + heights[k + n + 1] * tx) * tz;
  },
};
const path = new SpiralPath(terrain);
const pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 }, q = { ...pose };
path.pose(FORM_P, pose);
const el = (sunElevation(FORM_P) * Math.PI) / 180, az = (sunAzimuth(FORM_P) * Math.PI) / 180;
const [sx, sz] = geoToWorld(Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el));
const samples = [];
for (let i = 0; i < frames; i++) {
  const t = i / Math.max(1, frames - 1);
  formPose(pose, t, q);
  samples.push({ p: FORM_P, t, pos: [q.x, q.y, q.z], target: [q.tx, q.ty, q.tz], sun: [sx, Math.sin(el), sz], sunElevation: sunElevation(FORM_P) });
}
writeFileSync(out, JSON.stringify({ p0: 0, p1: 1, frames, fov: 48, fovPortrait: 62, floor: path.floor, axes: 'x este, y arriba, z sur', samples }));
console.log(`${frames} muestras de la animación del formulario (p = ${FORM_P}) → ${out}`);
