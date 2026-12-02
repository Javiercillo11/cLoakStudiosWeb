// Generador determinista del mapa de alturas de la montaña de «Espiral».
// Pico central piramidal con aristas radiales, hombro para la cresta (≈1.200 m), valle anular con cauce
// y cordilleras lejanas; después erosión hidráulica por gotas y talud térmico.
//
// Uso: node tools/terrain/generate.mjs [N=2048] [gotas=900000] [N zona central=4096]
// Salidas:
//   assets-src/terrain/height_<N>.png      PNG gris de 16 bits (para Blender)
//   assets-src/terrain/preview.png         sombreado de relieve para revisión
//   public/assets/terrain/height512.bin    Uint16 LE 512² (niebla, sombras, sondas y colisión en la web)
//   public/assets/terrain/terrain.json     extensión, alturas, cauce del río y posición del pueblo
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const N = Number(process.argv[2] || 2048);
const DROPS = Number(process.argv[3] || 900000);
const EXTENT = 24000; // metros de lado; el eje de la montaña está en el centro
const HALF = EXTENT / 2;
const CELL = EXTENT / N;
const PEAK = 2900; // altura de la cima sobre el valle
const MAX_H = 3200; // rango codificado en 16 bits
const SEED = 4607;

function crcTable() { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; }
const CRC = crcTable();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** PNG mínimo: gris de 8 o 16 bits, o RGB de 8 bits. */
function png(w, h, bitDepth, colorType, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = bitDepth; ihdr[9] = colorType;
  const stride = raw.length / h;
  const rows = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) raw.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}


// ── ruido ────────────────────────────────────────────────────────────────────
function hash2(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function gnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const g = (cx, cy, dx, dy) => { const a = hash2(cx, cy, s) * Math.PI * 2; return Math.cos(a) * dx + Math.sin(a) * dy; };
  const u = fade(fx), v = fade(fy);
  return lerp(lerp(g(ix, iy, fx, fy), g(ix + 1, iy, fx - 1, fy), u), lerp(g(ix, iy + 1, fx, fy - 1), g(ix + 1, iy + 1, fx - 1, fy - 1), u), v) * 1.41;
}
function fbm(x, y, oct, s, gain = 0.5, lac = 2.03) {
  let a = 1, f = 1, sum = 0, n = 0;
  for (let o = 0; o < oct; o++) { sum += a * gnoise(x * f, y * f, s + o * 31); n += a; a *= gain; f *= lac; }
  return sum / n;
}
/** Multifractal con crestas: aristas afiladas y valles redondeados. Devuelve ~[0,1]. */
function ridged(x, y, oct, s, gain = 0.5, lac = 2.07) {
  let a = 1, f = 1, sum = 0, n = 0, w = 1;
  for (let o = 0; o < oct; o++) {
    let v = 1 - Math.abs(gnoise(x * f, y * f, s + o * 53));
    v *= v; v *= w; w = clamp(v * 2.2);
    sum += a * v; n += a; a *= gain; f *= lac;
  }
  return sum / n;
}

// ── forma base: esqueleto geológico ──────────────────────────────────────────
// La montaña no sale de un perfil radial (eso da un cono): sale de sus aristas. Cada arista es una polilínea
// 3D que baja de la cima; de ella cuelga una ladera con su propio perfil a cada lado. La altura es la
// envolvente de todas: donde dos laderas se cortan nace un circo o un corredor, como en un horn glaciar.
export const SHOULDER = { angle: 1.95, r: 2550, alt: 1280 };
const SUMMIT = [150, -110]; // la cima no está sobre el eje
// perfil de ladera [A, L, sAlta, sBaja]: caída(d) = A·(1 − e^(−d/L)) + s·d, con s según la altura de la arista.
// Arriba las caras son más empinadas que las crestas (si no, el cono de la cima se come las aristas); abajo se tienden.
const FACE = [250, 200, 1.25, 0.55], WALL = [600, 180, 1.0, 0.5], SNOW = [120, 300, 1.0, 0.5], SPUR = [150, 150, 0.85, 0.6];
// nodos [ángulo (rad), distancia al eje (m), altura (m)]; `ccw`/`cw` = perfil hacia ángulos crecientes/decrecientes
const RIDGES = [
  // arista del hombro (antecima a 1.280 m, mirador de la cresta)
  { n: [[1.95, 0, 2900], [2.02, 480, 2520], [1.9, 1050, 2010], [1.98, 1650, 1520], [1.93, 2100, 1190], [1.95, 2550, 1270], [2.03, 3150, 880], [1.9, 3900, 470], [1.98, 4700, 170], [1.95, 5500, 20]], ccw: FACE, cw: SNOW, rough: 70 },
  // arista larga con una segunda cumbre
  { n: [[0.07, 0, 2900], [0.15, 520, 2480], [0.01, 1150, 2120], [0.1, 1700, 2230], [0.05, 2250, 1700], [0.17, 3000, 1120], [0.03, 3900, 560], [0.1, 4800, 170], [0.07, 5500, 20]], ccw: FACE, cw: FACE, rough: 90 },
  // arista corta y empinada; a su izquierda, la gran pared
  { n: [[3.05, 0, 2900], [2.98, 420, 2380], [3.12, 1000, 1760], [3.0, 1700, 1680], [3.1, 2500, 1150], [3.0, 3400, 480], [3.08, 4300, 110], [3.05, 5000, 10]], ccw: WALL, cw: FACE, rough: 80 },
  // arista cimera casi horizontal (antecima) y después caída fuerte
  { n: [[5.1, 0, 2900], [5.15, 380, 2790], [5.05, 760, 2560], [5.17, 1250, 2080], [5.05, 1900, 1880], [5.15, 2700, 1320], [5.07, 3600, 600], [5.13, 4500, 140], [5.1, 5300, 10]], ccw: SNOW, cw: WALL, rough: 60 },
  // espolones que parten las caras anchas
  { n: [[2.4, 700, 1880], [2.55, 1300, 1500], [2.5, 2000, 1050], [2.62, 2900, 560], [2.55, 3800, 180], [2.55, 4600, 10]], ccw: SPUR, cw: SPUR, rough: 60 },
  { n: [[5.6, 900, 1950], [5.75, 1500, 1500], [5.7, 2300, 980], [5.8, 3200, 470], [5.75, 4200, 110], [5.75, 4900, 10]], ccw: SPUR, cw: SPUR, rough: 60 },
  { n: [[1.1, 800, 1800], [1.22, 1500, 1350], [1.15, 2400, 820], [1.25, 3300, 380], [1.2, 4200, 90], [1.2, 4900, 10]], ccw: SPUR, cw: SPUR, rough: 60 },
  { n: [[4.2, 1900, 820], [4.25, 2700, 520], [4.15, 3600, 220], [4.2, 4500, 20]], ccw: SPUR, cw: SPUR, rough: 40 },
];
// polilíneas finas: Catmull-Rom entre nodos, con la cresta dentada (gendarmes y brechas) y un trazado que serpentea
const SKELETON = RIDGES.map((rd, id) => {
  const pts = rd.n.map(([a, r, h]) => { const k = 1 - smooth(0, 1500, r); return [SUMMIT[0] * k + Math.cos(a) * r, SUMMIT[1] * k + Math.sin(a) * r, h]; });
  const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const fine = [];
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), div = Math.max(2, Math.round(len / 170));
    for (let j = 0; j < div + (i === pts.length - 2 ? 1 : 0); j++) {
      const t = j / div, sj = s + len * t;
      const x = cr(p0[0], p1[0], p2[0], p3[0], t), z = cr(p0[1], p1[1], p2[1], p3[1], t);
      // en los tramos altos la interpolación no debe pasarse de la altura de los nodos
      const h = lerp(p1[2], p2[2], t * t * (3 - 2 * t));
      const k = smooth(0, 260, sj) * smooth(0, 500, h); // ni la cima ni el pie se tocan
      const tx = (p2[0] - p1[0]) / len, tz = (p2[1] - p1[1]) / len;
      const side = 70 * gnoise(sj / 520, id * 7.3 + 0.5, SEED + 200) * k;
      const crest = rd.rough * (gnoise(sj / 240, id * 3.1 + 0.5, SEED + 201) * 0.9 + gnoise(sj / 75, id * 5.7 + 0.5, SEED + 202) * 0.4) * k;
      fine.push([x - tz * side, z + tx * side, h + crest]);
    }
    s += len;
  }
  const segs = [];
  for (let i = 0; i < fine.length - 1; i++) {
    const [ax, az, h0] = fine[i], [bx, bz, h1] = fine[i + 1], ex = bx - ax, ez = bz - az;
    segs.push({ ax, az, ex, ez, inv: 1 / (ex * ex + ez * ez), h0, h1, hmax: Math.max(h0, h1) });
  }
  return { segs, ccw: rd.ccw, cw: rd.cw, smin: Math.min(rd.ccw[3], rd.cw[3]) };
});
const angDiff = (a, b) => { let d = a - b; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2)); return d; };
// inclinación del cuerpo por caras [ángulo, ancho, factor]: la gran pared es más vertical, la cara del glaciar más tendida
const BODY = [[4.1, 0.5, 0.1], [5.7, 0.4, -0.14], [2.5, 0.4, 0.12], [1.0, 0.5, -0.06], [6.1, 0.3, 0.2]];
const smax = (a, b, k) => Math.max(a, b) + Math.max(0, k - Math.abs(a - b)) ** 2 / (4 * k);

// ── relieve real: el Cervino (swissALTI3D de swisstopo, 2 m) manda en el núcleo de la cima ───────────────
// Se gira para que la arista Hörnli caiga sobre la del hombro y se baja para que su cima sea la nuestra. El peso
// vale 1 cerca de la cima y se apaga con la distancia y al acercarse a la zona sin datos (vertiente italiana).
// Las aristas generadas (RIDGES) están orientadas como las reales para que continúen las del Cervino.
const REAL = (() => {
  const meta = JSON.parse(readFileSync(resolve(ROOT, 'assets-src/terrain/cervino.json'), 'utf8'));
  const b = readFileSync(resolve(ROOT, 'assets-src/terrain/cervino.f32')), S = meta.side;
  const F = new Float32Array(b.buffer, b.byteOffset, S * S);
  // distancia (m) a la celda sin dato más cercana o al borde del recorte: transformada de chaflán 3-4
  const D = new Float32Array(S * S);
  for (let k = 0; k < S * S; k++) D[k] = F[k] !== F[k] ? 0 : 1e9;
  for (let i = 0; i < S; i++) { D[i] = 0; D[(S - 1) * S + i] = 0; D[i * S] = 0; D[i * S + S - 1] = 0; }
  for (let j = 1; j < S - 1; j++) for (let i = 1; i < S - 1; i++) { const k = j * S + i; D[k] = Math.min(D[k], D[k - 1] + 3, D[k - S] + 3, D[k - S - 1] + 4, D[k - S + 1] + 4); }
  for (let j = S - 2; j > 0; j--) for (let i = S - 2; i > 0; i--) { const k = j * S + i; D[k] = Math.min(D[k], D[k + 1] + 3, D[k + S] + 3, D[k + S + 1] + 4, D[k + S - 1] + 4); }
  for (let k = 0; k < S * S; k++) D[k] *= meta.cell / 3;
  return { F, D, S, cell: meta.cell, off: meta.summit - PEAK, cos: Math.cos(2.4), sin: Math.sin(2.4), r0: 950, r1: 1550 };
})();
let realH = 0, realW = 0, realV = false;
/** Deja en realH/realW la altura real (ya en nuestras cotas) y su peso en el punto (x, z); realV dice si hay dato. */
function realAt(x, z) {
  realW = 0; realV = false;
  const px = x - SUMMIT[0], pz = z - SUMMIT[1], r = Math.hypot(px, pz);
  if (r >= REAL.r1) return;
  const { F, D, S } = REAL;
  const fi = S / 2 + (px * REAL.cos + pz * REAL.sin) / REAL.cell, fj = S / 2 + (-px * REAL.sin + pz * REAL.cos) / REAL.cell;
  const i = Math.floor(fi), j = Math.floor(fj);
  if (i < 1 || j < 1 || i >= S - 2 || j >= S - 2) return;
  const tx = fi - i, tz = fj - j, k = j * S + i;
  const d = (D[k] * (1 - tx) + D[k + 1] * tx) * (1 - tz) + (D[k + S] * (1 - tx) + D[k + S + 1] * tx) * tz;
  if (d < 8) return;
  realV = true;
  realW = (1 - smooth(REAL.r0, REAL.r1, r)) * smooth(60, 520, d);
  realH = (F[k] * (1 - tx) + F[k + 1] * tx) * (1 - tz) + (F[k + S] * (1 - tx) + F[k + S + 1] * tx) * tz - REAL.off;
}

/** Envolvente de las laderas que cuelgan de las aristas. */
function tents(x, z) {
  let all = -1e9;
  for (const rd of SKELETON) {
    let best = -1e9;
    for (const g of rd.segs) {
      const px = x - g.ax, pz = z - g.az;
      let t = (px * g.ex + pz * g.ez) * g.inv; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(px - g.ex * t, pz - g.ez * t);
      if (g.hmax - rd.smin * d < best) continue; // ni en el mejor caso supera a lo ya encontrado
      const f = g.ex * pz - g.ez * px > 0 ? rd.ccw : rd.cw;
      const hr = g.h0 + (g.h1 - g.h0) * t;
      const h = hr - (f[0] * (1 - Math.exp(-d / f[1])) + (f[3] + (f[2] - f[3]) * smooth(900, 2300, hr)) * d);
      if (h > best) best = h;
    }
    all = all < -1e8 ? best : smax(all, best, 60);
  }
  return all;
}

function baseHeight(x, z) {
  // deformación de dominio a dos escalas: ni las aristas ni las caras son regulares
  const wx = x + 520 * fbm(x / 3100 + 7.1, z / 3100 - 2.3, 4, SEED + 1) + 110 * fbm(x / 640 - 3.3, z / 640 + 1.9, 3, SEED + 3);
  const wz = z + 520 * fbm(x / 3100 - 5.7, z / 3100 + 9.4, 4, SEED + 2) + 110 * fbm(x / 640 + 8.2, z / 640 - 6.1, 3, SEED + 4);
  const r = Math.hypot(wx, wz);
  let h = tents(wx, wz);
  // cuerpo de la pirámide: llena los circos entre aristas; cada cara tiene su inclinación
  {
    const bx = wx - SUMMIT[0], bz = wz - SUMMIT[1], br = Math.hypot(bx, bz), th = Math.atan2(bz, bx);
    let m = 1;
    for (const [a, w, k] of BODY) { const d = angDiff(th, a); m += k * Math.exp(-(d * d) / (w * w)); }
    // perfil cóncavo: torre casi vertical arriba que se tiende hacia los circos
    h = smax(h, 2900 - 70 * (1 - Math.exp(-br / 200)) - 1.25 * m * br + 0.00012 * Math.min(br, 3000) ** 2 + 0.00072 * Math.max(0, br - 3000), 50);
  }
  // zócalo: el macizo sobre el que se levanta el horn, de contorno irregular
  const Rd = 4700 * (1 + 0.14 * fbm(wx / 4200 + 3.1, wz / 4200 - 8.4, 3, SEED + 5));
  h = smax(h, 1150 * Math.pow(1 - clamp(r / Rd), 1.5), 140);
  // glaciar colgante: una repisa de hielo a media cara que acaba en un frente de seracs
  {
    const gx = Math.cos(5.28) * 980, gz = Math.sin(5.28) * 980, d = Math.hypot(wx - gx, wz - gz);
    h = smax(h, 2100 - 0.22 * d - 900 * smooth(250, 380, d), 30);
  }
  const rho = clamp(r / 5200);

  // hombro: antecima sobre la arista 2 con collado detrás; mirador de la cresta
  const sx = Math.cos(SHOULDER.angle) * SHOULDER.r, sz = Math.sin(SHOULDER.angle) * SHOULDER.r;
  const along = (x * Math.cos(SHOULDER.angle) + z * Math.sin(SHOULDER.angle)) - SHOULDER.r;
  const across = -(x - sx) * Math.sin(SHOULDER.angle) + (z - sz) * Math.cos(SHOULDER.angle);
  const bump = Math.exp(-(along * along) / (2 * 620 * 620) - (across * across) / (2 * 300 * 300));
  h = Math.max(h, lerp(h, SHOULDER.alt, bump * 0.95));

  // relieve secundario: contrafuertes y canales sobre la estructura, atenuados hacia la cima y el pie
  const band = smooth(0.0, 0.22, rho) * (1 - smooth(0.8, 1.0, rho));
  const rg = ridged(wx / 1900, wz / 1900, 7, SEED + 10);
  h += (rg - 0.42) * 360 * band;
  h += (ridged(wx / 640, wz / 640, 5, SEED + 20) - 0.5) * 120 * band * smooth(0.35, 0.7, rg);

  // valle: suelo casi plano con ondulación suave
  const floor = 26 + 22 * fbm(x / 2600, z / 2600, 3, SEED + 30) + 8 * fbm(x / 600, z / 600, 3, SEED + 31);
  const rr = Math.hypot(x, z);
  // cordilleras lejanas que cierran el horizonte
  const far = smooth(7600, 11200, rr);
  const range = far * (500 + 1900 * ridged(x / 5200 + 3.3, z / 5200 - 1.7, 7, SEED + 40) * (0.55 + 0.45 * far));
  // unión suave con el valle (abanicos de derrubios) en lugar de un corte duro
  const kk = 90, a = Math.max(h, floor), b = Math.min(h, floor);
  const blend = a + Math.max(0, kk - (a - b)) ** 2 / (4 * kk);
  return blend + range * (1 - smooth(0, 60, h - floor) * (1 - far));
}

console.time('base');
const H = new Float32Array(N * N);
for (let j = 0; j < N; j++) {
  const z = (j + 0.5) * CELL - HALF;
  for (let i = 0; i < N; i++) H[j * N + i] = baseHeight((i + 0.5) * CELL - HALF, z);
}
// El relieve real entra aquí. Para que no quede un escalón donde deja de mandar, el terreno generado sube a
// recibirlo: de cada punto real cuelga un talud (cono de pendiente variable) y el generado nunca queda por debajo.
// Así las aristas del Cervino siguen bajando como espolones y sus circos se abren en laderas, sin anillo de corte.
const TOUCHED = new Uint8Array(N * N); // celdas donde la forma ya no es la analítica
{
  const C = new Float32Array(N * N).fill(-1e9), SL = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF, k = j * N + i;
    if (Math.hypot(x, z) > 7000) continue;
    realAt(x, z);
    if (realV) C[k] = realH;
    SL[k] = (1.05 + 0.35 * fbm(x / 1100 + 4.2, z / 1100 - 7.7, 3, SEED + 95)) * CELL;
  }
  const D = Math.SQRT2;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i, s = SL[k]; if (s) C[k] = Math.max(C[k], C[k - 1] - s, C[k - N] - s, C[k - N - 1] - s * D, C[k - N + 1] - s * D); }
    for (let j = N - 2; j > 0; j--) for (let i = N - 2; i > 0; i--) { const k = j * N + i, s = SL[k]; if (s) C[k] = Math.max(C[k], C[k + 1] - s, C[k + N] - s, C[k + N + 1] - s * D, C[k + N - 1] - s * D); }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    if (!SL[k]) continue;
    let g = H[k];
    if (C[k] > g - 60) { g = smax(g, C[k], 60); TOUCHED[k] = 1; }
    realAt((i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF);
    if (realW > 0) { g = lerp(g, realH, realW); TOUCHED[k] = 1; }
    H[k] = g;
  }
}
function hillshade(F, n, cell, file) {
  const M = 1024, f = n / M, raw = Buffer.alloc(M * M), L = [-0.55, 0.62, -0.56];
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const x = Math.min(n - 2, Math.max(1, Math.floor(i * f))), y = Math.min(n - 2, Math.max(1, Math.floor(j * f)));
    const dx = (F[y * n + x + 1] - F[y * n + x - 1]) / (2 * cell), dz = (F[(y + 1) * n + x] - F[(y - 1) * n + x]) / (2 * cell);
    const nl = 1 / Math.hypot(dx, 1, dz);
    raw[j * M + i] = Math.round(255 * clamp(0.12 + 0.88 * clamp((-dx * L[0] + L[1] - dz * L[2]) * nl)) * (0.55 + 0.45 * clamp(F[y * n + x] / PEAK)));
  }
  mkdirSync(resolve(ROOT, 'assets-src/terrain'), { recursive: true });
  writeFileSync(resolve(ROOT, 'assets-src/terrain', file), png(M, M, 8, 0, raw));
}
hillshade(H, N, CELL, 'preview_base.png');
writeFileSync(resolve(ROOT, 'assets-src/terrain/base.f32'), Buffer.from(H.buffer));
if (process.env.BASE_ONLY) process.exit(0);

// ── erosión hidráulica por gotas (Beyer 2015) ────────────────────────────────
function erode(F, n, cell, drops, spawnRadius, brushRadius, life, seed) {
  let rs = seed;
  const rnd = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  const inertia = 0.06, capacity = 5.5, minSlope = 0.012, erodeK = 0.32, deposit = 0.28, evap = 0.012, gravity = 4;
  const brush = [];
  let bw = 0;
  for (let dy = -brushRadius; dy <= brushRadius; dy++) for (let dx = -brushRadius; dx <= brushRadius; dx++) {
    const d = Math.hypot(dx, dy);
    if (d <= brushRadius) { const w = 1 - d / (brushRadius + 0.5); brush.push([dx, dy, w]); bw += w; }
  }
  for (const b of brush) b[2] /= bw;
  const S = 1 / cell; // alturas en unidades de celda para que las pendientes sean reales
  for (let q = 0; q < drops; q++) {
    const ang = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * spawnRadius / cell;
    let px = n / 2 + Math.cos(ang) * rad, py = n / 2 + Math.sin(ang) * rad;
    let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
    for (let l = 0; l < life; l++) {
      const ix = px | 0, iy = py | 0;
      if (ix < brushRadius + 1 || iy < brushRadius + 1 || ix >= n - brushRadius - 2 || iy >= n - brushRadius - 2) break;
      const fx = px - ix, fy = py - iy, k = iy * n + ix;
      const h00 = F[k] * S, h10 = F[k + 1] * S, h01 = F[k + n] * S, h11 = F[k + n + 1] * S;
      const gx = (h10 - h00) * (1 - fy) + (h11 - h01) * fy, gy = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const hOld = h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
      dx = dx * inertia - gx * (1 - inertia); dy = dy * inertia - gy * (1 - inertia);
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) break;
      dx /= len; dy /= len; px += dx; py += dy;
      const jx = px | 0, jy = py | 0;
      if (jx < 1 || jy < 1 || jx >= n - 2 || jy >= n - 2) break;
      const gxn = px - jx, gyn = py - jy, k2 = jy * n + jx;
      const hNew = (F[k2] * (1 - gxn) * (1 - gyn) + F[k2 + 1] * gxn * (1 - gyn) + F[k2 + n] * (1 - gxn) * gyn + F[k2 + n + 1] * gxn * gyn) * S;
      const dh = hNew - hOld;
      const cap = Math.max(-dh, minSlope) * speed * water * capacity;
      if (sed > cap || dh > 0) {
        const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * deposit;
        sed -= amt;
        const a = amt * cell;
        F[k] += a * (1 - fx) * (1 - fy); F[k + 1] += a * fx * (1 - fy); F[k + n] += a * (1 - fx) * fy; F[k + n + 1] += a * fx * fy;
      } else {
        const amt = Math.min((cap - sed) * erodeK, -dh);
        for (const [bx, by, w] of brush) {
          const kk = (iy + by) * n + ix + bx;
          const d = Math.min(F[kk], amt * w * cell);
          F[kk] -= d; sed += d / cell;
        }
      }
      speed = Math.sqrt(Math.max(0, speed * speed - dh * gravity));
      water *= 1 - evap;
    }
  }
}

/** Talud térmico: retira agujas imposibles sin ablandar las paredes. */
function thermal(F, n, cell, deg, iters) {
  const talus = Math.tan((deg * Math.PI) / 180) * cell;
  for (let it = 0; it < iters; it++) {
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      let maxD = 0, kk = -1;
      for (const o of [-1, 1, -n, n]) { const d = F[k] - F[k + o]; if (d > maxD) { maxD = d; kk = k + o; } }
      if (maxD > talus) { const m = (maxD - talus) * 0.25; F[k] -= m; F[kk] += m; }
    }
  }
}

/**
 * Estratos y nieve. En las paredes la roca rompe en bandas inclinadas y repisas;
 * la nieve alisa todo lo que no es pared (ladera por debajo de ~35°).
 * `ox, oz` es el origen del campo en metros.
 */
function strataAndSnow(F, n, cell, ox, oz, snowMeters) {
  const r = Math.max(1, Math.round(20 / cell));
  const wallSlope = (i, j) => {
    const i0 = Math.max(0, i - r), i1 = Math.min(n - 1, i + r), j0 = Math.max(0, j - r), j1 = Math.min(n - 1, j + r);
    return Math.hypot((F[j * n + i1] - F[j * n + i0]) / ((i1 - i0) * cell), (F[j1 * n + i] - F[j0 * n + i]) / ((j1 - j0) * cell));
  };
  const out = new Float32Array(F);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i;
    const wall = smooth(1.15, 1.9, wallSlope(i, j)); // paredes de más de ~50°
    if (wall <= 0) continue;
    const x = ox + (i + 0.5) * cell, z = oz + (j + 0.5) * cell;
    const dip = F[k] + 0.16 * x - 0.09 * z + 70 * fbm(x / 900, z / 900, 3, SEED + 70);
    const period = 38 + 14 * fbm(x / 1400, z / 1400, 2, SEED + 71);
    const t = dip / period, fr = t - Math.floor(t);
    const hard = 0.5 + 0.5 * Math.sin(Math.floor(t) * 12.9898);
    const step = (smooth(0.0, 0.2, fr) - fr) * period * (0.3 + 0.7 * hard);
    out[k] = F[k] + step * wall * 0.7;
  }
  F.set(out);
  if (snowMeters > 0) snowSmooth(F, n, cell, snowMeters, 0.85, 1.3);
}

/** Nieve acumulada: difusión de radio físico `meters` donde la pendiente lo permite; borra hoyos de la erosión. */
function snowSmooth(F, n, cell, meters, lo, hi) {
  const out = new Float32Array(F);
  const iters = Math.max(2, Math.round((meters / cell) ** 2 / 2));
  for (let it = 0; it < iters; it++) {
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      const sl = Math.hypot(F[k + 1] - F[k - 1], F[k + n] - F[k - n]) / (2 * cell);
      const w = 1 - smooth(lo, hi, sl);
      if (w <= 0) { out[k] = F[k]; continue; }
      const avg = (F[k - 1] + F[k + 1] + F[k - n] + F[k + n] + (F[k - n - 1] + F[k - n + 1] + F[k + n - 1] + F[k + n + 1]) * 0.7) / 6.8;
      // la nieve rellena: los hoyos suben del todo, los salientes bajan menos
      out[k] = lerp(F[k], avg, w * (avg > F[k] ? 0.95 : 0.6));
    }
    F.set(out);
  }
}

/** Encaminamiento D8 (con elección aleatoria ponderada para no alinear los cauces con la rejilla) y área drenada. */
function flowRoute(F, n, rnd) {
  const nn = n * n;
  let mn = Infinity, mx = -Infinity;
  for (let k = 0; k < nn; k++) { const v = F[k]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const cnt = new Uint32Array(65537), key = new Uint16Array(nn), order = new Uint32Array(nn);
  const sc = 65535 / Math.max(1e-6, mx - mn);
  for (let k = 0; k < nn; k++) { const q = ((F[k] - mn) * sc) | 0; key[k] = q; cnt[q + 1]++; }
  for (let q = 0; q < 65536; q++) cnt[q + 1] += cnt[q];
  for (let k = 0; k < nn; k++) order[cnt[key[k]]++] = k; // de bajo a alto
  const rec = new Int32Array(nn).fill(-1), area = new Float32Array(nn).fill(1);
  const off = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1], inv = [1, 1, 1, 1, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2];
  const w = new Float64Array(8);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i, h = F[k];
    let sum = 0, bestW = 0, best = -1;
    for (let o = 0; o < 8; o++) { const s = (h - F[k + off[o]]) * inv[o]; const ww = s > 0 ? s * s * s : 0; w[o] = ww; sum += ww; if (ww > bestW) { bestW = ww; best = o; } }
    if (best < 0) continue;
    if (rnd) { let t = rnd() * sum; for (let o = 0; o < 8; o++) { t -= w[o]; if (t <= 0 && w[o] > 0) { best = o; break; } } }
    rec[k] = k + off[best];
  }
  for (let q = nn - 1; q >= 0; q--) { const k = order[q], r = rec[k]; if (r >= 0) area[r] += area[k]; }
  return { order, rec, area };
}

/**
 * Erosión fluvial por potencia de corriente: cada celda baja en proporción a (área drenada)^m · pendiente.
 * Deja barrancos ramificados y aristas secundarias entre ellos. `a0` (ha) es el área a partir de la que hay cauce.
 */
function fluvial(F, n, cell, iters, K, a0, mask, seed) {
  let rs = seed >>> 0;
  const rnd = () => ((rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0) / 4294967296);
  const ha = (cell * cell) / 1e4 / a0;
  for (let it = 0; it < iters; it++) {
    const { order, rec, area } = flowRoute(F, n, rnd);
    for (let q = 0; q < order.length; q++) {
      const k = order[q], r = rec[k];
      if (r < 0) continue;
      const pw = Math.pow(area[k] * ha, 0.4) - 1;
      if (pw <= 0) continue;
      const drop = F[k] - F[r];
      if (drop <= 0) continue;
      const d = Math.abs(k - r), dist = (d === 1 || d === n ? 1 : Math.SQRT2) * cell;
      F[k] -= Math.min(K * pw * Math.min(2, drop / dist) * (mask ? mask[k] : 1), drop * 0.6);
    }
    if (it % 4 === 3) thermal(F, n, cell, 62, 1); // los cauces de una celda se abren en V
  }
}

/** Desenfoque de caja separable, dos pasadas (≈ gaussiano). */
function blur(F, n, r) {
  let a = new Float32Array(F), b = new Float32Array(n * n);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < n; j++) {
      let s = 0; const row = j * n;
      for (let i = -r; i <= r; i++) s += a[row + clamp(i, 0, n - 1)];
      for (let i = 0; i < n; i++) { b[row + i] = s / (2 * r + 1); s += a[row + Math.min(n - 1, i + r + 1)] - a[row + Math.max(0, i - r)]; }
    }
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += b[clamp(j, 0, n - 1) * n + i];
      for (let j = 0; j < n; j++) { a[j * n + i] = s / (2 * r + 1); s += b[Math.min(n - 1, j + r + 1) * n + i] - b[Math.max(0, j - r) * n + i]; }
    }
  }
  return a;
}

/**
 * Manto de nieve (espesor en metros) sobre el terreno G. La nevada depende de la altitud; no se sostiene en
 * paredes, el viento la barre de lo convexo y la deja en lo cóncavo, y los aludes la bajan hasta que la
 * superficie queda por debajo del ángulo de reposo: conos al pie de los corredores, repisas cargadas.
 */
function snowLayer(G, n, cell, iters) {
  const S = new Float32Array(n * n);
  const B = blur(G, n, Math.max(1, Math.round(14 / cell)));
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i;
    const sl = Math.hypot(G[k + 1] - G[k - 1], G[k + n] - G[k - n]) / (2 * cell);
    const conv = G[k] - B[k];
    S[k] = Math.max(0, (1.6 + 3.2 * smooth(300, 2300, G[k])) * (1 - smooth(0.9, 1.5, sl)) * clamp(1 - conv / 6, 0.1, 1.8));
  }
  const lim = 0.95 * cell;
  for (let it = 0; it < iters; it++) {
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i, s = S[k];
      if (s < 0.01) continue;
      const t = G[k] + s;
      let low = t, kk = -1;
      let v = G[k - 1] + S[k - 1]; if (v < low) { low = v; kk = k - 1; }
      v = G[k + 1] + S[k + 1]; if (v < low) { low = v; kk = k + 1; }
      v = G[k - n] + S[k - n]; if (v < low) { low = v; kk = k - n; }
      v = G[k + n] + S[k + n]; if (v < low) { low = v; kk = k + n; }
      if (kk < 0 || t - low <= lim) continue;
      const m = Math.min(s, (t - low - lim) * 0.3);
      S[k] -= m; S[kk] += m;
    }
  }
  return S;
}

console.time('erosion');
const H0 = new Float32Array(H); // forma analítica: de ella sale después el filo de las aristas a alta resolución
{
  // la erosión fluvial trabaja en la montaña y en las cordilleras, no en el fondo del valle
  const mask = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const rr = Math.hypot((i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF);
    mask[j * N + i] = Math.max(1 - smooth(4700, 5600, rr), smooth(7400, 8600, rr)) * smooth(0, 6, Math.min(i, j, N - 1 - i, N - 1 - j));
  }
  fluvial(H, N, CELL, 22, 1.3, 1, mask, SEED + 90);
}
erode(H, N, CELL, DROPS, 7200, Math.max(2, Math.round((N / 1024) * 1.5)), 90, SEED);
thermal(H, N, CELL, 68, 6);
// la erosión gruesa deja hoyos del tamaño del pincel: desenfoque ligero en todo el campo y nieve en lo tendido
snowSmooth(H, N, CELL, 30, 50, 60);
snowSmooth(H, N, CELL, 70, 0.6, 1.1);
console.timeEnd('erosion');

// ── zona central: 10 km a alta resolución con detalle fino ───────────────────
const HN = Number(process.argv[4] || 4096), HSPAN = 10000, HCELL = HSPAN / HN;
const HH = new Float32Array(HN * HN);
console.time('hero');
{
  const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const row = new Float64Array(4);
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
    const fx = ((i + 0.5) * HCELL - HSPAN / 2 + HALF) / CELL - 0.5, fy = ((j + 0.5) * HCELL - HSPAN / 2 + HALF) / CELL - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    for (let r = 0; r < 4; r++) { const k = (iy - 1 + r) * N + ix; row[r] = cr(H[k - 1], H[k], H[k + 1], H[k + 2], tx); }
    const up = cr(row[0], row[1], row[2], row[3], ty);
    // filo de las aristas: lo que la forma analítica tiene por debajo de la celda gruesa se devuelve aquí
    for (let r = 0; r < 4; r++) { const k = (iy - 1 + r) * N + ix; row[r] = cr(H0[k - 1], H0[k], H0[k + 1], H0[k + 2], tx); }
    const x = (i + 0.5) * HCELL - HSPAN / 2, z = (j + 0.5) * HCELL - HSPAN / 2;
    const edge = smooth(0, 500, HSPAN / 2 - Math.max(Math.abs(x), Math.abs(z)));
    const kc = iy * N + ix, touched = TOUCHED[kc] | TOUCHED[kc + 1] | TOUCHED[kc + N] | TOUCHED[kc + N + 1];
    const resid = edge > 0 && up > 120 && !touched ? clamp(baseHeight(x, z) - cr(row[0], row[1], row[2], row[3], ty), -40, 40) * edge : 0;
    HH[j * HN + i] = up + resid;
  }
  {
    const mask = new Float32Array(HN * HN);
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
      const x = (i + 0.5) * HCELL - HSPAN / 2, z = (j + 0.5) * HCELL - HSPAN / 2;
      mask[j * HN + i] = smooth(0, 600, HSPAN / 2 - Math.max(Math.abs(x), Math.abs(z))) * (1 - smooth(4500, 4950, Math.hypot(x, z)));
    }
    fluvial(HH, HN, HCELL, 10, 0.45, 0.12, mask, SEED + 91);
  }
  // microrrelieve de roca: fracturas y aristas pequeñas solo donde hay pendiente
  const base = new Float32Array(HH);
  for (let j = 1; j < HN - 1; j++) for (let i = 1; i < HN - 1; i++) {
    const k = j * HN + i, x = (i + 0.5) * HCELL - HSPAN / 2, z = (j + 0.5) * HCELL - HSPAN / 2;
    const sl = Math.hypot(base[k + 1] - base[k - 1], base[k + HN] - base[k - HN]) / (2 * HCELL);
    const rock = smooth(0.95, 1.6, sl);
    if (rock <= 0) continue;
    const edge = smooth(0, 500, HSPAN / 2 - Math.max(Math.abs(x), Math.abs(z)));
    // acanaladuras: costillas y canales que bajan en abanico desde la cima (ruido sobre el ángulo, sin costura)
    const bx = x - SUMMIT[0], bz = z - SUMMIT[1], rr = Math.hypot(bx, bz) + 1e-6;
    const flute = (ridged((bx / rr) * 14 + rr / 1500, (bz / rr) * 14 - rr / 1500, 4, SEED + 82) - 0.5) * 46 * smooth(180, 520, rr);
    const d = flute + (ridged(x / 130, z / 130, 5, SEED + 80) - 0.5) * 44 + (ridged(x / 38, z / 38, 4, SEED + 81) - 0.5) * 12;
    HH[k] += d * rock * edge;
  }
  erode(HH, HN, HCELL, Math.round(DROPS * 0.4), 4700, 3, 110, SEED + 5);
  thermal(HH, HN, HCELL, 72, 4);
  strataAndSnow(HH, HN, HCELL, -HSPAN / 2, -HSPAN / 2, 0);
  // antimoteado: la erosión fina deja celdas sueltas hundidas
  {
    const t = new Float32Array(HH);
    for (let j = 1; j < HN - 1; j++) for (let i = 1; i < HN - 1; i++) {
      const k = j * HN + i, avg = (t[k - 1] + t[k + 1] + t[k - HN] + t[k + HN]) / 4;
      HH[k] = avg - t[k] > 0.6 ? avg : lerp(t[k], avg, 0.25);
    }
  }
  // el relieve real no se erosiona ni se retoca: vuelve tal cual donde manda
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
    realAt((i + 0.5) * HCELL - HSPAN / 2, (j + 0.5) * HCELL - HSPAN / 2);
    if (realW > 0) HH[j * HN + i] = lerp(HH[j * HN + i], realH, realW);
  }
}
console.timeEnd('hero');

// el campo completo recibe los mismos estratos y nieve a su escala, y después la zona central promediada
strataAndSnow(H, N, CELL, -HALF, -HALF, 0);
{
  const f = CELL / HCELL;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF;
    const m = HSPAN / 2 - Math.max(Math.abs(x), Math.abs(z));
    if (m <= 0) continue;
    const i0 = Math.floor(((x + HSPAN / 2) - CELL / 2) / HCELL), j0 = Math.floor(((z + HSPAN / 2) - CELL / 2) / HCELL);
    let sum = 0, c = 0;
    for (let b = Math.max(0, j0); b < Math.min(HN, j0 + Math.ceil(f)); b++) for (let a = Math.max(0, i0); a < Math.min(HN, i0 + Math.ceil(f)); a++) { sum += HH[b * HN + a]; c++; }
    if (c) H[j * N + i] = lerp(H[j * N + i], sum / c, smooth(0, 350, m));
  }
  // y el borde de la zona central se funde con el campo completo para que las dos mallas casen
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
    const x = (i + 0.5) * HCELL - HSPAN / 2, z = (j + 0.5) * HCELL - HSPAN / 2;
    const m = HSPAN / 2 - Math.max(Math.abs(x), Math.abs(z));
    if (m > 350) continue;
    const fx = (x + HALF) / CELL - 0.5, fy = (z + HALF) / CELL - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, k = iy * N + ix;
    const full = (H[k] * (1 - tx) + H[k + 1] * tx) * (1 - ty) + (H[k + N] * (1 - tx) + H[k + N + 1] * tx) * ty;
    HH[j * HN + i] = lerp(full, HH[j * HN + i], smooth(0, 350, m));
  }
}

// ── nieve: manto simulado sobre el terreno desnudo, y mapas de máscaras para el material ──
console.time('nieve');
const u8 = (A, f) => { const o = Buffer.alloc(A.length); for (let k = 0; k < A.length; k++) o[k] = Math.round(clamp(f(A[k])) * 255); return o; };
const flowOf = (F, n) => u8(flowRoute(F, n, null).area, (a) => Math.log2(a) / 16);
const HERO_FLOW = flowOf(HH, HN), FULL_FLOW = flowOf(H, N);
const SH = snowLayer(HH, HN, HCELL, 40), SF = snowLayer(H, N, CELL, 12);
for (let k = 0; k < HH.length; k++) HH[k] += SH[k];
for (let k = 0; k < H.length; k++) H[k] += SF[k];
// la nieve asentada no conserva el grano del terreno que tapa
snowSmooth(HH, HN, HCELL, 9, 0.8, 1.2);
snowSmooth(H, N, CELL, 16, 0.8, 1.2);
const HERO_SNOW = u8(SH, (v) => v / 3), FULL_SNOW = u8(SF, (v) => v / 3);
console.timeEnd('nieve');

// ── río: cauce con meandros por el valle, y pueblo junto a él ─────────────────
const river = [];
{
  // El cauce rodea casi toda la montaña: la cámara lo ve delante durante los planos 6 y 7.
  // (ángulo del generador a = −θ de la espiral; el pueblo queda en θ ≈ 5,0 rad, delante de la cámara de noche)
  const A0 = 0.55, A1 = 6.1;
  const STEPS = 540;
  for (let s = 0; s <= STEPS; s++) {
    const t = s / STEPS, a = lerp(A0, A1, t);
    const rr = 6150 + 330 * Math.sin(t * 17) + 260 * fbm(t * 6, 1.7, 3, SEED + 60) + 180 * Math.sin(t * 41 + 1.3);
    river.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const W = 34, BANK = 110, DEPTH = 7;
  for (let s = 0; s < river.length - 1; s++) {
    const [ax, az] = river[s], [bx, bz] = river[s + 1];
    const minI = Math.floor((Math.min(ax, bx) - BANK + HALF) / CELL), maxI = Math.ceil((Math.max(ax, bx) + BANK + HALF) / CELL);
    const minJ = Math.floor((Math.min(az, bz) - BANK + HALF) / CELL), maxJ = Math.ceil((Math.max(az, bz) + BANK + HALF) / CELL);
    const lvl = 18 - 10 * (s / river.length); // el río baja suavemente
    for (let j = Math.max(0, minJ); j < Math.min(N, maxJ); j++) for (let i = Math.max(0, minI); i < Math.min(N, maxI); i++) {
      const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF;
      const ex = bx - ax, ez = bz - az, tt = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez));
      const d = Math.hypot(x - ax - ex * tt, z - az - ez * tt);
      if (d > BANK) continue;
      const w = 1 - smooth(W * 0.5, BANK, d);
      const target = lvl - DEPTH * (1 - smooth(0, W * 0.5, d));
      const k = j * N + i;
      H[k] = Math.min(H[k], lerp(H[k], target, w));
    }
  }
}
const villageT = (1.28 - 0.55) / (6.1 - 0.55);
const vp = river[Math.floor(villageT * (river.length - 1))];
const vlen = Math.hypot(vp[0], vp[1]);
const village = [vp[0] * (1 + 420 / vlen), vp[1] * (1 + 420 / vlen)];

// ── salidas ──────────────────────────────────────────────────────────────────
let hmin = Infinity, hmax = -Infinity;
for (const v of H) { if (v < hmin) hmin = v; if (v > hmax) hmax = v; }
console.log(`altura min ${hmin.toFixed(1)} max ${hmax.toFixed(1)} (celda ${CELL.toFixed(2)} m)`);

mkdirSync(resolve(ROOT, 'assets-src/terrain'), { recursive: true });
mkdirSync(resolve(ROOT, 'public/assets/terrain'), { recursive: true });

// PNG de 16 bits; la fila 0 es z = −HALF (norte arriba)
{
  const raw = Buffer.alloc(N * N * 2);
  for (let k = 0; k < N * N; k++) raw.writeUInt16BE(Math.round(clamp(H[k] / MAX_H) * 65535), k * 2);
  writeFileSync(resolve(ROOT, `assets-src/terrain/height_${N}.png`), png(N, N, 16, 0, raw));
}
// 512² para la web
{
  const M = 512, f = N / M, out = new Uint16Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    let s = 0, c = 0;
    for (let y = Math.floor(j * f); y < Math.floor((j + 1) * f); y++) for (let x = Math.floor(i * f); x < Math.floor((i + 1) * f); x++) { s += H[y * N + x]; c++; }
    out[j * M + i] = Math.round(clamp(s / c / MAX_H) * 65535);
  }
  writeFileSync(resolve(ROOT, 'public/assets/terrain/height512.bin'), Buffer.from(out.buffer));
}
// zona central: PNG de 16 bits para Blender, float para el horneado de mapas y 1024² para el prototipo web
{
  const raw = Buffer.alloc(HN * HN * 2);
  for (let k = 0; k < HN * HN; k++) raw.writeUInt16BE(Math.round(clamp(HH[k] / MAX_H) * 65535), k * 2);
  writeFileSync(resolve(ROOT, `assets-src/terrain/hero_${HN}.png`), png(HN, HN, 16, 0, raw));
  writeFileSync(resolve(ROOT, 'assets-src/terrain/hero.f32'), Buffer.from(HH.buffer));
  writeFileSync(resolve(ROOT, 'assets-src/terrain/full.f32'), Buffer.from(H.buffer));
  for (const [name, buf] of [['hero_snow', HERO_SNOW], ['hero_flow', HERO_FLOW], ['full_snow', FULL_SNOW], ['full_flow', FULL_FLOW]]) writeFileSync(resolve(ROOT, `assets-src/terrain/${name}.u8`), buf);
  const M = 1024, f = HN / M, out = new Uint16Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    let sum = 0, c = 0;
    for (let y = Math.floor(j * f); y < Math.floor((j + 1) * f); y++) for (let x = Math.floor(i * f); x < Math.floor((i + 1) * f); x++) { sum += HH[y * HN + x]; c++; }
    out[j * M + i] = Math.round(clamp(sum / c / MAX_H) * 65535);
  }
  writeFileSync(resolve(ROOT, 'public/assets/terrain/hero1024.bin'), Buffer.from(out.buffer));
}
// sombreado de relieve para revisión (1024², sol del noroeste) + perfil lateral
{
  const M = 1024, f = N / M, raw = Buffer.alloc(M * M);
  const L = [-0.55, 0.62, -0.56];
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const x = Math.min(N - 2, Math.max(1, Math.floor(i * f))), y = Math.min(N - 2, Math.max(1, Math.floor(j * f)));
    const dx = (H[y * N + x + 1] - H[y * N + x - 1]) / (2 * CELL), dz = (H[(y + 1) * N + x] - H[(y - 1) * N + x]) / (2 * CELL);
    const nl = 1 / Math.hypot(dx, 1, dz);
    const sh = clamp((-dx * L[0] + L[1] - dz * L[2]) * nl);
    raw[j * M + i] = Math.round(255 * clamp(0.12 + 0.88 * sh) * (0.55 + 0.45 * clamp(H[y * N + x] / PEAK)));
  }
  writeFileSync(resolve(ROOT, 'assets-src/terrain/preview.png'), png(M, M, 8, 0, raw));
  // silueta: proyección ortográfica lateral vista desde el sur y desde el este
  const W = 1024, Hh = 256, sil = Buffer.alloc(W * Hh * 2, 235);
  for (let v = 0; v < 2; v++) for (let i = 0; i < W; i++) {
    let m = 0;
    const c = Math.floor((i / W) * N);
    for (let t = Math.floor(N * 0.18); t < Math.floor(N * 0.82); t++) m = Math.max(m, v === 0 ? H[t * N + c] : H[c * N + t]);
    const top = Hh - 1 - Math.round((m / MAX_H) * (Hh - 1));
    for (let y = top; y < Hh; y++) sil[(v * Hh + y) * W + i] = 70;
  }
  writeFileSync(resolve(ROOT, 'assets-src/terrain/silhouette.png'), png(W, Hh * 2, 8, 0, sil));
}
writeFileSync(resolve(ROOT, 'public/assets/terrain/terrain.json'), JSON.stringify({
  extent: EXTENT, maxHeight: MAX_H, heroSpan: HSPAN, heroSize: HN, fullSize: N, peak: Math.round(hmax), size: 512, shoulder: SHOULDER,
  river: river.map(([x, z]) => [Math.round(x), Math.round(z)]), village: village.map(Math.round),
}));
console.log('ok');
