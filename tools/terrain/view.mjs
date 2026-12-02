// Vistas oblicuas rápidas de un mapa de alturas (trazado de rayos en CPU), para juzgar la silueta sin pasar
// por el horneado ni por el navegador. Uso: node tools/terrain/view.mjs <archivo.f32> <lado en m> <salida.png> [dist] [altura]
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const [file, spanArg, out, distArg, yArg] = process.argv.slice(2);
const b = readFileSync(file), F = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), n = Math.round(Math.sqrt(F.length));
const span = Number(spanArg), half = span / 2, cell = span / n;
const DIST = Number(distArg || 6200), CY = Number(yArg || 1500);
const hAt = (x, z) => {
  const fx = Math.min(n - 1.001, Math.max(0, (x + half) / cell - 0.5)), fz = Math.min(n - 1.001, Math.max(0, (z + half) / cell - 0.5));
  const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, k = iz * n + ix;
  return (F[k] * (1 - tx) + F[k + 1] * tx) * (1 - tz) + (F[k + n] * (1 - tx) + F[k + n + 1] * tx) * tz;
};
const W = 480, Hh = 270, COLS = 4, ROWS = 2, img = Buffer.alloc(W * COLS * Hh * ROWS * 3, 200);
const L = (() => { const v = [0.55, 0.42, -0.72], l = Math.hypot(...v); return v.map((c) => c / l); })();
for (let v = 0; v < 8; v++) {
  const th = (v / 8) * Math.PI * 2, cx = Math.cos(th) * DIST, cz = Math.sin(th) * DIST, cy = CY;
  let fx = -cx, fy = 1500 - cy, fz = -cz; const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
  let rx = -fz, rz = fx; const rl = Math.hypot(rx, rz); rx /= rl; rz /= rl; // derecha = adelante × arriba
  const ux = -fy * rx * 1, uy = rx * fz * -1 + rz * fx, uz = -fy * rz; // arriba = derecha × adelante (aprox.)
  const tanF = Math.tan((48 * Math.PI) / 360), asp = W / Hh;
  for (let py = 0; py < Hh; py++) for (let px = 0; px < W; px++) {
    const sx = ((px + 0.5) / W * 2 - 1) * tanF * asp, sy = (1 - (py + 0.5) / Hh * 2) * tanF;
    let dx = fx + rx * sx + ux * sy, dy = fy + uy * sy, dz = fz + rz * sx + uz * sy; const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
    let t = 200, hit = false, step = 12;
    for (let i = 0; i < 900 && t < 22000; i++) {
      const x = cx + dx * t, y = cy + dy * t, z = cz + dz * t;
      if (Math.abs(x) > half || Math.abs(z) > half) break;
      const d = y - hAt(x, z);
      if (d < 0) { // bisección
        let a = t - step, c = t;
        for (let q = 0; q < 6; q++) { const m = (a + c) / 2; if (cy + dy * m - hAt(cx + dx * m, cz + dz * m) < 0) c = m; else a = m; }
        t = c; hit = true; break;
      }
      step = Math.max(8, Math.min(d * 0.45, 200)); t += step;
    }
    let col = [205, 212, 222];
    if (hit) {
      const x = cx + dx * t, z = cz + dz * t, e = Math.max(cell, 6);
      const gx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), gz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e), inv = 1 / Math.hypot(gx, 1, gz);
      let lit = Math.max(0, (-gx * L[0] + L[1] - gz * L[2]) * inv);
      // sombra proyectada
      let s = 25, y0 = hAt(x, z) + 4;
      for (let i = 0; i < 40 && lit > 0; i++) { if (y0 + L[1] * s < hAt(x + L[0] * s, z + L[2] * s)) { lit = 0; break; } s *= 1.18; }
      const slope = Math.hypot(gx, gz), snow = slope < 1.05 ? 1 : slope > 1.45 ? 0 : (1.45 - slope) / 0.4;
      const alb = 0.32 + 0.6 * snow, fog = Math.exp(-t / 26000);
      const c = (0.2 + 0.95 * lit) * alb;
      col = [c * 255 * fog + 205 * (1 - fog), c * 258 * fog + 212 * (1 - fog), c * 265 * fog + 222 * (1 - fog)];
    }
    const o = (((v >> 2) * Hh + py) * W * COLS + (v & 3) * W + px) * 3;
    img[o] = Math.min(255, col[0]); img[o + 1] = Math.min(255, col[1]); img[o + 2] = Math.min(255, col[2]);
  }
}
const T = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[i] = c >>> 0; }
const crc = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = T[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const w = W * COLS, h = Hh * ROWS, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
const rows = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) img.copy(rows, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
console.log(out);
