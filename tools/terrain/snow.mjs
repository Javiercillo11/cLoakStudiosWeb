// Nieve con espesor: el mismo reparto que el prerrender de la cima (tools/prerender/scene.py), para toda la montaña.
// Uso: node tools/terrain/snow.mjs && node tools/terrain/bake.mjs && npm run assets
//
// Entrada: assets-src/terrain/{hero,full}.f32 y la nieve simulada por generate.mjs. La primera vez se guarda una copia
//          de esa nieve simulada como {hero,full}_snow.sim.u8: es la que se usa como entrada en adelante.
// Salida:  assets-src/terrain/{hero,full}_snow.u8 (espesor en metros / 3, como antes), que bake.mjs empaqueta.
//
// Reglas (iguales que en Blender): la nieve se sostiene hasta unos 60°, se acumula en las concavidades (canales, pie
// de pared, repisas) y el viento la barre de las aristas. Los suavizados se dan en metros para que el resultado no
// dependa del tamaño de celda de cada mapa.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const T = (f) => resolve(ROOT, 'assets-src/terrain', f);
const meta = JSON.parse(readFileSync(resolve(ROOT, 'public/assets/terrain/terrain.json'), 'utf8'));

/** Suavizado gaussiano separable de desviación `sigma` celdas (bordes extendidos). */
function gaussian(src, n, sigma) {
  if (sigma < 0.3) return Float32Array.from(src);
  const r = Math.ceil(sigma * 3), w = new Float32Array(2 * r + 1);
  let ws = 0;
  for (let k = -r; k <= r; k++) ws += w[k + r] = Math.exp(-(k * k) / (2 * sigma * sigma));
  for (let k = 0; k < w.length; k++) w[k] /= ws;
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[y * n + Math.min(n - 1, Math.max(0, x + k))] * w[k + r];
    tmp[y * n + x] = s;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(n - 1, Math.max(0, y + k)) * n + x] * w[k + r];
    out[y * n + x] = s;
  }
  return out;
}
const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

function snow(name, n, cell) {
  const sim = T(`${name}_snow.sim.u8`);
  if (!existsSync(sim)) copyFileSync(T(`${name}_snow.u8`), sim);
  const S = readFileSync(sim);
  const b = readFileSync(T(`${name}.f32`)), H = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  // En Blender: 6 pasadas [1 2 1] sobre celdas de 2,44 m (σ ≈ 4,2 m), 90 pasadas para la concavidad (σ ≈ 16,4 m)
  // y 2 al final (σ ≈ 2,4 m).
  const hs = gaussian(H, n, 4.23 / cell), wide = gaussian(hs, n, 16.4 / cell);
  const thick = new Float32Array(n * n);
  let covered = 0, sum = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = y * n + x;
    const xl = Math.max(0, x - 1), xr = Math.min(n - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(n - 1, y + 1);
    const gx = (hs[y * n + xr] - hs[y * n + xl]) / ((xr - xl) * cell), gz = (hs[yd * n + x] - hs[yu * n + x]) / ((yd - yu) * cell);
    const up = 1 / Math.sqrt(1 + gx * gx + gz * gz);
    const hold = sstep(0.42, 0.68, up);
    const conc = Math.min(1, Math.max(-1, (wide[k] - hs[k]) / 5));
    const hollow = Math.max(0, conc), ridge = Math.max(0, -conc);
    const t = hold * (1.6 + 1.4 * hollow) + hollow * sstep(0.26, 0.44, up) * 1.5 - ridge * hold * 0.9 + (S[k] / 255) * hold * 0.8;
    thick[k] = Math.min(4, Math.max(0, t));
  }
  const fin = gaussian(thick, n, 2.4 / cell), out = Buffer.alloc(n * n);
  for (let k = 0; k < n * n; k++) {
    out[k] = Math.round(Math.min(1, fin[k] / 3) * 255);
    if (fin[k] > 0.3) { covered++; sum += fin[k]; }
  }
  writeFileSync(T(`${name}_snow.u8`), out);
  console.log(`${name}: ${n}², celda ${cell.toFixed(2)} m · nieve en el ${((100 * covered) / (n * n)).toFixed(0)} % · espesor medio ${(sum / Math.max(1, covered)).toFixed(2)} m`);
}

snow('hero', meta.heroSize, meta.heroSpan / meta.heroSize);
snow('full', meta.fullSize, meta.extent / meta.fullSize);
