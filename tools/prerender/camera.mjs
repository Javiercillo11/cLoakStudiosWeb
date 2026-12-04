// Exporta la cámara y el sol de un tramo del recorrido para renderizarlo fuera de línea en Blender.
// Uso: node --experimental-transform-types tools/prerender/camera.mjs <p0> <p1> <fotogramas> <salida.json>
// Ejes de la web: x este, y arriba, z sur. La cámara es la misma hélice que usa la web (SpiralPath).
import { readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';

// El código de la web importa sin extensión (lo resuelve Vite): aquí se prueba con «.ts» si falla.
registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (e) {
      if (specifier.startsWith('.')) return next(specifier + '.ts', context);
      throw e;
    }
  },
});
const { SpiralPath } = await import('../../src/world/SpiralPath.ts');
const { geoToWorld, sunAzimuth, sunElevation } = await import('../../src/world/journey.ts');

const ROOT = resolve(import.meta.dirname, '../..');
const [p0, p1, frames] = [Number(process.argv[2] ?? 0.03), Number(process.argv[3] ?? 0.1), Number(process.argv[4] ?? 96)];
const out = process.argv[5] ?? resolve(ROOT, 'media/prerender/camera.json');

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
const pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
const samples = [];
for (let i = 0; i < frames; i++) {
  const p = p0 + ((p1 - p0) * i) / Math.max(1, frames - 1);
  path.pose(p, pose);
  const el = (sunElevation(p) * Math.PI) / 180, az = (sunAzimuth(p) * Math.PI) / 180;
  const [sx, sz] = geoToWorld(Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el));
  samples.push({ p, pos: [pose.x, pose.y, pose.z], target: [pose.tx, pose.ty, pose.tz], sun: [sx, Math.sin(el), sz], sunElevation: sunElevation(p) });
}
writeFileSync(out, JSON.stringify({ p0, p1, frames, fov: 48, fovPortrait: 62, floor: path.floor, axes: 'x este, y arriba, z sur', samples }));
console.log(`${frames} muestras de p = ${p0} a ${p1} → ${out} (suelo del valle a ${path.floor.toFixed(1)} m)`);
