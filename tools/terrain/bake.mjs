// Hornea los mapas de la montaña a partir del mapa de alturas de alta densidad (assets-src/terrain/*.f32):
//   R = normal de mundo X   G = normal de mundo Z   (Y se reconstruye: la superficie es un campo de alturas)
//   B = oclusión ambiental por horizonte            A = curvatura (0,5 = plano; >0,5 convexo, <0,5 cóncavo)
// Salidas en assets-src/terrain/: hero_maps_<n>.png (zona central, 10 km) y full_maps_<n>.png (24 km).
// Uso: node tools/terrain/bake.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const meta = JSON.parse(readFileSync(resolve(ROOT, 'public/assets/terrain/terrain.json'), 'utf8'));
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function crcTable() { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; }
const CRC = crcTable();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function pngRGBA(w, h, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const stride = w * 4, rows = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) raw.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * @param F alturas (m), n×n, celda en metros
 * @param out tamaño de salida (≤ n, divisor entero)
 */
/** Desenfoque gaussiano separable (sigma en celdas). */
function gaussian(F, n, sigma) {
  const R = Math.ceil(sigma * 3), k = [];
  let sum = 0;
  for (let i = -R; i <= R; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(w); sum += w; }
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let s = 0;
    for (let t = -R; t <= R; t++) s += F[j * n + Math.min(n - 1, Math.max(0, i + t))] * k[t + R];
    tmp[j * n + i] = s / sum;
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let s = 0;
    for (let t = -R; t <= R; t++) s += tmp[Math.min(n - 1, Math.max(0, j + t)) * n + i] * k[t + R];
    out[j * n + i] = s / sum;
  }
  return out;
}

function bake(name, Fraw, n, cell, out, sigma) {
  console.time(name);
  // La erosión y el talud trabajan sobre la rejilla y dejan escalones alineados con ella. Las normales se
  // hornean de una versión prefiltrada de forma isótropa: sin facetas rectangulares («montaña pixelada»).
  // El detalle más fino que eso lo pone el material, que no depende de la rejilla.
  const F = sigma > 0 ? gaussian(Fraw, n, sigma) : Fraw;
  const f = n / out;
  const raw = Buffer.alloc(out * out * 4);
  const at = (i, j) => F[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
  // direcciones de horizonte
  const DIRS = 12, STEPS = 18; // hasta ≈ 1,5 km: también cuenta la sombra de cielo de las caras vecinas
  const dirs = [];
  for (let d = 0; d < DIRS; d++) { const a = ((d + 0.5) / DIRS) * Math.PI * 2; dirs.push([Math.cos(a), Math.sin(a)]); }
  for (let y = 0; y < out; y++) for (let x = 0; x < out; x++) {
    const i = Math.floor((x + 0.5) * f), j = Math.floor((y + 0.5) * f);
    const h = at(i, j);
    // normal por diferencias centrales (Sobel ligero para estabilidad)
    const dx = (at(i + 1, j) - at(i - 1, j)) * 2 + (at(i + 1, j - 1) - at(i - 1, j - 1)) + (at(i + 1, j + 1) - at(i - 1, j + 1));
    const dz = (at(i, j + 1) - at(i, j - 1)) * 2 + (at(i - 1, j + 1) - at(i - 1, j - 1)) + (at(i + 1, j + 1) - at(i + 1, j - 1));
    const gx = dx / (8 * cell), gz = dz / (8 * cell);
    const inv = 1 / Math.hypot(gx, 1, gz);
    const nx = -gx * inv, nz = -gz * inv;
    // oclusión: ángulo de horizonte en cada dirección, con paso creciente (hasta ~600 m)
    let occ = 0;
    for (const [ux, uz] of dirs) {
      // horizonte medido respecto al plano tangente: la ladera en sí no cuenta como oclusión
      const plane = gx * ux + gz * uz;
      let maxTan = plane;
      let dist = 0, step = Math.max(cell, 3);
      for (let s = 0; s < STEPS; s++) {
        dist += step; step *= 1.32;
        const t = (at(Math.round(i + (ux * dist) / cell), Math.round(j + (uz * dist) / cell)) - h) / dist;
        if (t > maxTan) maxTan = t;
      }
      occ += maxTan / Math.sqrt(1 + maxTan * maxTan) - plane / Math.sqrt(1 + plane * plane); // diferencia de senos
    }
    const ao = 1 - occ / DIRS;
    // curvatura a dos escalas (laplaciano normalizado por la celda)
    const lap = (r) => (at(i + r, j) + at(i - r, j) + at(i, j + r) + at(i, j - r) - 4 * h) / (r * cell);
    const r2 = Math.max(2, Math.round(12 / cell));
    const curv = -(lap(2) * 0.35 + lap(r2) * 1.0);
    const k = (y * out + x) * 4;
    raw[k] = Math.round(clamp(nx * 0.5 + 0.5) * 255);
    raw[k + 1] = Math.round(clamp(nz * 0.5 + 0.5) * 255);
    raw[k + 2] = Math.round(clamp(Math.pow(clamp(ao), 1.6)) * 255);
    raw[k + 3] = Math.round(clamp(0.5 + 0.5 * Math.tanh(curv * 0.35)) * 255);
  }
  const file = resolve(ROOT, `assets-src/terrain/${name}_maps_${out}.png`);
  writeFileSync(file, pngRGBA(out, out, raw));
  console.timeEnd(name);
  return raw;
}

const read = (file) => { const b = readFileSync(resolve(ROOT, 'assets-src/terrain', file)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const HH = read('hero.f32'), H = read('full.f32');
const HN = meta.heroSize, N = meta.fullSize;
// prefiltro corto (≈ 3,5 m): quita el escalón de rejilla sin borrar el relieve; la nieve simulada ya alisa lo que tapa
const HS = gaussian(HH, HN, 1.4), FS = gaussian(H, N, 0.6);
for (const d of [1, 2, 4, 8]) bake('hero', HS, HN, meta.heroSpan / HN, HN / d, 0);
for (const d of [1, 2, 4]) bake('full', FS, N, meta.extent / N, N / d, 0);

// Máscaras para el material: R = espesor de nieve (0–3 m), G = caudal acumulado (log), B y A libres.
function masks(name, n, out) {
  const rd = (f) => readFileSync(resolve(ROOT, 'assets-src/terrain', f));
  const snow = rd(`${name}_snow.u8`), flow = rd(`${name}_flow.u8`), f = n / out, raw = Buffer.alloc(out * out * 4, 255);
  for (let y = 0; y < out; y++) for (let x = 0; x < out; x++) {
    let s = 0, fl = 0;
    for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) { const k = (y * f + b) * n + x * f + a; s += snow[k]; if (flow[k] > fl) fl = flow[k]; }
    const k = (y * out + x) * 4;
    raw[k] = Math.round(s / (f * f)); raw[k + 1] = fl;
  }
  writeFileSync(resolve(ROOT, `assets-src/terrain/${name}_masks_${out}.png`), pngRGBA(out, out, raw));
}
for (const d of [2, 4, 8]) masks('hero', HN, HN / d);
for (const d of [2, 4]) masks('full', N, N / d);
console.log('ok');
