// Descarga el relieve real del Cervino (swissALTI3D, 2 m) y lo deja recortado alrededor de la cima para el generador.
// Fuente: Federal Office of Topography swisstopo (datos abiertos, uso libre citando la fuente).
// Uso: node tools/terrain/cervino.mjs      → assets-src/terrain/cervino.f32 (+ cervino.json)
// El recorte es un cuadrado de SIDE celdas de 2 m centrado en la cima; fila 0 = norte, columna 0 = oeste.
// Donde swisstopo no tiene dato (vertiente italiana lejos de la frontera) el valor es NaN.
import { fromFile } from 'geotiff';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = resolve(ROOT, 'assets-src/terrain/swisstopo'), OUT = resolve(ROOT, 'assets-src/terrain');
const E0 = 2613, N1 = 1097, KM = 9, T = 500, W = KM * T; // esquina noroeste (km LV95) y lado del mosaico
const SIDE = 2800; // 5,6 km
mkdirSync(CACHE, { recursive: true });

// catálogo STAC: la losa de 2 m más reciente de cada kilómetro
const best = new Map();
let url = 'https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items?bbox=7.58,45.93,7.74,46.03&limit=100';
while (url) {
  const d = await (await fetch(url, { headers: { 'User-Agent': 'terrain-fetch' } })).json();
  for (const f of d.features) {
    const [, y, e, n] = f.id.match(/swissalti3d_(\d+)_(\d+)-(\d+)/).map(Number);
    const a = Object.values(f.assets).find((a) => a.href.endsWith('.tif') && a['eo:gsd'] === 2);
    const key = `${e}_${n}`;
    if (a && e >= E0 && e < E0 + KM && n < N1 && n >= N1 - KM && (!best.has(key) || best.get(key).y < y)) best.set(key, { y, href: a.href });
  }
  url = d.links?.find((l) => l.rel === 'next')?.href;
}
const M = new Float32Array(W * W).fill(NaN);
for (const [key, { href }] of best) {
  const file = resolve(CACHE, key + '.tif');
  if (!existsSync(file)) writeFileSync(file, Buffer.from(await (await fetch(href, { headers: { 'User-Agent': 'terrain-fetch' } })).arrayBuffer()));
  const [e, n] = key.split('_').map(Number), cx = e - E0, cy = N1 - 1 - n;
  const img = await (await fromFile(file)).getImage();
  if (img.getWidth() !== T || img.getHeight() !== T) throw new Error(`losa ${key}: tamaño inesperado`);
  const nd = img.getGDALNoData(), [r] = await img.readRasters();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = r[y * T + x]; if (v !== nd && v > -1000) M[(cy * T + y) * W + cx * T + x] = v; }
}
let mx = -1, mi = 0;
for (let i = 0; i < M.length; i++) if (M[i] > mx) { mx = M[i]; mi = i; }
const sx = mi % W, sy = (mi / W) | 0;
const C = new Float32Array(SIDE * SIDE);
let holes = 0;
for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
  const X = sx - SIDE / 2 + x, Y = sy - SIDE / 2 + y, v = X >= 0 && Y >= 0 && X < W && Y < W ? M[Y * W + X] : NaN;
  if (v !== v) holes++;
  C[y * SIDE + x] = v;
}
writeFileSync(resolve(OUT, 'cervino.f32'), Buffer.from(C.buffer));
writeFileSync(resolve(OUT, 'cervino.json'), JSON.stringify({ side: SIDE, cell: 2, summit: Math.round(mx * 10) / 10, east: E0 * 1000 + sx * 2, north: N1 * 1000 - sy * 2, losas: best.size, source: 'swissALTI3D © Federal Office of Topography swisstopo' }));
console.log(`cima ${mx.toFixed(1)} m · ${best.size} losas · sin dato ${(100 * holes / C.length).toFixed(1)} %`);
