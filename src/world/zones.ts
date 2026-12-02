import type { Terrain } from './Terrain';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Ruido de valor determinista en 2D (para manchas de bosque). */
function vnoise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const h = (a: number, b: number) => { let n = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (h(ix, iy) * (1 - u) + h(ix + 1, iy) * u) * (1 - v) + (h(ix, iy + 1) * (1 - u) + h(ix + 1, iy + 1) * u) * v;
}

/** Pendiente (tangente) del terreno en un punto. */
export function slopeAt(t: Terrain, x: number, z: number, e = 40) {
  return Math.hypot(t.heightAt(x + e, z) - t.heightAt(x - e, z), t.heightAt(x, z + e) - t.heightAt(x, z - e)) / (2 * e);
}

/** Distancia horizontal al cauce del río (m). */
export function riverDistance(t: Terrain, x: number, z: number) {
  const r = t.meta.river;
  let best = Infinity;
  for (let i = 0; i < r.length - 1; i++) {
    const ax = r[i][0], az = r[i][1], ex = r[i + 1][0] - ax, ez = r[i + 1][1] - az;
    const k = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez));
    const d = Math.hypot(x - ax - ex * k, z - az - ez * k);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Densidad de bosque en [0,1]: laderas bajas y fondo del valle, sin paredes ni cauce.
 * Función pura del terreno: la usan la siembra de árboles y las fichas de datos.
 */
export function forestAt(t: Terrain, x: number, z: number) {
  const h = t.heightAt(x, z);
  const r = Math.hypot(x, z);
  if (h > 1250 || r > 8200) return 0;
  const band = smooth(30, 90, h) * (1 - smooth(900, 1250, h));
  const flat = 1 - smooth(0.45, 0.8, slopeAt(t, x, z));
  const patch = smooth(0.38, 0.62, vnoise(x / 520, z / 520) * 0.65 + vnoise(x / 140 + 7.3, z / 140 - 2.1) * 0.35);
  return band * flat * patch;
}
