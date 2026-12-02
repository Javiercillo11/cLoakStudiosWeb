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
import { writeFileSync, mkdirSync } from 'node:fs';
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

// ── forma base ───────────────────────────────────────────────────────────────
// Aristas principales: ángulo (rad), alcance relativo y agudeza. Ángulos desiguales para que no parezca una estrella.
const ARETES = [
  { a: 0.42, reach: 0.34, w: 0.20 },
  { a: 1.95, reach: 0.46, w: 0.17 }, // arista de la cresta (hombro a 1.200 m)
  { a: 3.55, reach: 0.30, w: 0.22 },
  { a: 4.85, reach: 0.40, w: 0.16 },
  { a: 5.75, reach: 0.18, w: 0.12 },
];
const R0 = 4300; // radio base de la falda
export const SHOULDER = { angle: 1.95, r: 2550, alt: 1280 };
const angDiff = (a, b) => { let d = a - b; d -= Math.PI * 2 * Math.round(d / (Math.PI * 2)); return d; };

function baseHeight(x, z) {
  // deformación de dominio para romper la simetría
  const wx = x + 520 * fbm(x / 3100 + 7.1, z / 3100 - 2.3, 4, SEED + 1);
  const wz = z + 520 * fbm(x / 3100 - 5.7, z / 3100 + 9.4, 4, SEED + 2);
  const r = Math.hypot(wx, wz);
  const th = Math.atan2(wz, wx);

  // radio de la falda en forma de estrella irregular: más largo sobre las aristas
  let star = 0;
  for (const k of ARETES) {
    const bend = 0.22 * Math.sin(r / 1500 + k.a * 3.1); // las aristas no son rectas
    const d = Math.abs(angDiff(th, k.a + bend));
    star += k.reach * Math.exp(-d / k.w);
  }
  const R = R0 * (1 + star);
  const rho = clamp(r / R);
  // perfil: pirámide empinada arriba (paredes de 50–60°), falda que se abre abajo
  const prof = 0.6 * Math.pow(1 - rho, 2.2) + 0.4 * Math.pow(1 - rho, 1.05);
  let h = PEAK * prof;

  // hombro: antecima sobre la arista 2 con collado detrás; mirador de la cresta
  const sx = Math.cos(SHOULDER.angle) * SHOULDER.r, sz = Math.sin(SHOULDER.angle) * SHOULDER.r;
  const along = (x * Math.cos(SHOULDER.angle) + z * Math.sin(SHOULDER.angle)) - SHOULDER.r;
  const across = -(x - sx) * Math.sin(SHOULDER.angle) + (z - sz) * Math.cos(SHOULDER.angle);
  const bump = Math.exp(-(along * along) / (2 * 620 * 620) - (across * across) / (2 * 300 * 300));
  h = Math.max(h, lerp(h, SHOULDER.alt, bump * 0.95));

  // relieve secundario: crestas y canales, más fuertes a media ladera y atenuados hacia la cima
  const band = smooth(0.0, 0.22, rho) * (1 - smooth(0.8, 1.0, rho));
  const rg = ridged(wx / 1900, wz / 1900, 7, SEED + 10);
  h += (rg - 0.42) * 700 * band;
  h += (ridged(wx / 640, wz / 640, 5, SEED + 20) - 0.5) * 150 * band * smooth(0.35, 0.7, rg);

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
console.timeEnd('base');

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
  snowSmooth(F, n, cell, snowMeters, 0.85, 1.3);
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

console.time('erosion');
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
    HH[j * HN + i] = cr(row[0], row[1], row[2], row[3], ty);
  }
  // microrrelieve de roca: fracturas y aristas pequeñas solo donde hay pendiente
  const base = new Float32Array(HH);
  for (let j = 1; j < HN - 1; j++) for (let i = 1; i < HN - 1; i++) {
    const k = j * HN + i, x = (i + 0.5) * HCELL - HSPAN / 2, z = (j + 0.5) * HCELL - HSPAN / 2;
    const sl = Math.hypot(base[k + 1] - base[k - 1], base[k + HN] - base[k - HN]) / (2 * HCELL);
    const rock = smooth(0.95, 1.6, sl);
    if (rock <= 0) continue;
    const edge = smooth(0, 500, HSPAN / 2 - Math.max(Math.abs(x), Math.abs(z)));
    const d = (ridged(x / 130, z / 130, 5, SEED + 80) - 0.5) * 34 + (ridged(x / 38, z / 38, 4, SEED + 81) - 0.5) * 9;
    HH[k] += d * rock * edge;
  }
  erode(HH, HN, HCELL, Math.round(DROPS * 0.4), 4700, 3, 110, SEED + 5);
  thermal(HH, HN, HCELL, 72, 4);
  strataAndSnow(HH, HN, HCELL, -HSPAN / 2, -HSPAN / 2, 14);
  // antimoteado: la erosión fina deja celdas sueltas hundidas
  {
    const t = new Float32Array(HH);
    for (let j = 1; j < HN - 1; j++) for (let i = 1; i < HN - 1; i++) {
      const k = j * HN + i, avg = (t[k - 1] + t[k + 1] + t[k - HN] + t[k + HN]) / 4;
      HH[k] = avg - t[k] > 0.6 ? avg : lerp(t[k], avg, 0.25);
    }
  }
}
console.timeEnd('hero');

// el campo completo recibe los mismos estratos y nieve a su escala, y después la zona central promediada
strataAndSnow(H, N, CELL, -HALF, -HALF, 16);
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
