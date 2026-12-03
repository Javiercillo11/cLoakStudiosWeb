// Genera las texturas de ruido de las nubes, deterministas (semilla fija) y periódicas:
//   public/assets/noise/shape128.bin   R8 128³  Perlin-Worley erosionado (forma de la nube)
//   public/assets/noise/detail32.bin   R8 32³   Worley fBm de alta frecuencia (erosión de bordes)
//   public/assets/noise/blue64.bin     R8 64²   ruido azul (void-and-cluster) para el jitter del raymarching
// La copia de CPU de 64³ para la sonda de nubes se obtiene en el cliente reduciendo shape128 a la mitad,
// así comparte semilla con la GPU sin descargar nada más.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/assets/noise');
mkdirSync(OUT, { recursive: true });

const SEED = 20261202;

function hash3(x, y, z, s) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const remap = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c);
const sat = (v) => Math.min(1, Math.max(0, v));

const GRADS = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1],
  [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];
function grad(ix, iy, iz, period, s, fx, fy, fz) {
  const g = GRADS[Math.floor(hash3(mod(ix, period), mod(iy, period), mod(iz, period), s) * 12) % 12];
  return g[0] * fx + g[1] * fy + g[2] * fz;
}
/** Perlin periódico en [0,1)³ con `period` celdas por lado. Devuelve ~[-1,1]. */
function perlin(x, y, z, period, s) {
  x *= period; y *= period; z *= period;
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const n000 = grad(ix, iy, iz, period, s, fx, fy, fz);
  const n100 = grad(ix + 1, iy, iz, period, s, fx - 1, fy, fz);
  const n010 = grad(ix, iy + 1, iz, period, s, fx, fy - 1, fz);
  const n110 = grad(ix + 1, iy + 1, iz, period, s, fx - 1, fy - 1, fz);
  const n001 = grad(ix, iy, iz + 1, period, s, fx, fy, fz - 1);
  const n101 = grad(ix + 1, iy, iz + 1, period, s, fx - 1, fy, fz - 1);
  const n011 = grad(ix, iy + 1, iz + 1, period, s, fx, fy - 1, fz - 1);
  const n111 = grad(ix + 1, iy + 1, iz + 1, period, s, fx - 1, fy - 1, fz - 1);
  return lerp(lerp(lerp(n000, n100, u), lerp(n010, n110, u), v), lerp(lerp(n001, n101, u), lerp(n011, n111, u), v), w);
}
function perlinFbm(x, y, z, period, octaves, s) {
  let a = 1, sum = 0, norm = 0, f = period;
  for (let o = 0; o < octaves; o++) {
    sum += a * perlin(x, y, z, f, s + o * 17);
    norm += a; a *= 0.5; f *= 2;
  }
  return sum / norm;
}
/** Worley periódico invertido (1 = centro de celda). */
function worley(x, y, z, period, s) {
  x *= period; y *= period; z *= period;
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let d2 = 9;
  for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ix + i, cy = iy + j, cz = iz + k;
    const mx = mod(cx, period), my = mod(cy, period), mz = mod(cz, period);
    const px = cx + hash3(mx, my, mz, s), py = cy + hash3(mx, my, mz, s + 1), pz = cz + hash3(mx, my, mz, s + 2);
    const dx = px - x, dy = py - y, dz = pz - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < d2) d2 = d;
  }
  return 1 - Math.min(1, Math.sqrt(d2));
}
const worleyFbm = (x, y, z, f, s) =>
  worley(x, y, z, f, s) * 0.625 + worley(x, y, z, f * 2, s + 7) * 0.25 + worley(x, y, z, f * 4, s + 13) * 0.125;

function volume(n, fn) {
  const out = new Uint8Array(n * n * n);
  let i = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    out[i++] = Math.round(sat(fn((x + 0.5) / n, (y + 0.5) / n, (z + 0.5) / n)) * 255);
  }
  return out;
}

console.time('shape128');
const shape = volume(128, (x, y, z) => {
  const p = sat(perlinFbm(x, y, z, 4, 6, SEED) * 0.75 + 0.5);
  const wLow = worleyFbm(x, y, z, 4, SEED + 101);
  const pw = remap(p, 0, 1, wLow * 0.6, 1); // Perlin dilatado con Worley
  const wHigh = worleyFbm(x, y, z, 8, SEED + 202);
  return remap(pw, (1 - wHigh) * 0.55, 1, 0, 1);
});
writeFileSync(resolve(OUT, 'shape128.bin'), shape);
// versión reducida 64³ (media 2×2×2): la usa el móvil en la GPU y coincide con la copia de CPU de la sonda
{
  const n = 64, src = 128, out = new Uint8Array(n * n * n);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0;
    for (let c = 0; c < 8; c++) s += shape[(z * 2 + (c >> 2)) * src * src + (y * 2 + ((c >> 1) & 1)) * src + x * 2 + (c & 1)];
    out[(z * n + y) * n + x] = s >> 3;
  }
  writeFileSync(resolve(OUT, 'shape64.bin'), out);
}
console.timeEnd('shape128');

console.time('detail32');
const detail = volume(32, (x, y, z) =>
  worley(x, y, z, 2, SEED + 303) * 0.625 + worley(x, y, z, 4, SEED + 304) * 0.25 + worley(x, y, z, 8, SEED + 305) * 0.125);
writeFileSync(resolve(OUT, 'detail32.bin'), detail);
console.timeEnd('detail32');

// Ruido azul por void-and-cluster simplificado (energía gaussiana toroidal).
console.time('blue64');
{
  const N = 64, total = N * N, sigma = 1.9;
  const R = 7;
  const kernel = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) kernel.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma))]);
  const energy = new Float64Array(total), rank = new Int32Array(total).fill(-1);
  let rs = SEED >>> 0;
  const rnd = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < total; i++) energy[i] = rnd() * 1e-6;
  for (let r = 0; r < total; r++) {
    let best = -1, be = Infinity;
    for (let i = 0; i < total; i++) if (rank[i] < 0 && energy[i] < be) { be = energy[i]; best = i; }
    rank[best] = r;
    const bx = best % N, by = (best / N) | 0;
    for (const [dx, dy, w] of kernel) energy[mod(by + dy, N) * N + mod(bx + dx, N)] += w;
  }
  const blue = new Uint8Array(total);
  for (let i = 0; i < total; i++) blue[i] = Math.floor((rank[i] / total) * 256);
  writeFileSync(resolve(OUT, 'blue64.bin'), blue);
}
console.timeEnd('blue64');

const stats = (a) => { let mn = 255, mx = 0, s = 0; for (const v of a) { mn = Math.min(mn, v); mx = Math.max(mx, v); s += v; } return `min ${mn} max ${mx} media ${(s / a.length / 255).toFixed(3)}`; };
console.log('shape', stats(shape), '| detail', stats(detail));
