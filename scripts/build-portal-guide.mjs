// Guía de color del interior del portal: la distribución de luz de
// Diseño/principal.jpeg enderezada al rectángulo del hueco y suavizada.
// El shader del portal (src/scripts/hero-scene.ts) la usa como mapa de color de
// baja frecuencia y le pone encima el detalle nítido y el movimiento.
// Uso: node scripts/build-portal-guide.mjs  → public/hero3d/portal-guide.webp
import sharp from 'sharp';

// Esquinas del hueco (línea luminosa) en px del recorte de 734×452
const TL = [204, 76], TR = [462, 11], BR = [470, 371], BL = [196, 387];
const W = 256, H = 276; // proporción del hueco (3,25 × 3,5 m)

// Homografía del cuadrado unidad (u→derecha, v→abajo) al cuadrilátero
function homography([x0, y0], [x1, y1], [x2, y2], [x3, y3]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3, f = y0;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]; };
}
const map = homography(TL, TR, BR, BL);

// Fuente: la placa (recorte ×3) con portátil, móvil y tarjeta ya rellenados
const { data, info } = await sharp('src/assets/hero/plate.webp').removeAlpha().raw().toBuffer({ resolveWithObject: true });
const S = info.width / 734;
const out = Buffer.alloc(W * H * 3);
// El panel de gráficas (3D) va delante: su zona se rellena con lo de alrededor
const DASH = [[218, 72], [376, 66], [378, 182], [220, 184]];
const inside = (q, x, y) => {
  let c = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const [xi, yi] = q[i], [xj, yj] = q[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const hole = new Uint8Array(W * H);
for (let j = 0; j < H; j++)
  for (let i = 0; i < W; i++) {
    const [x, y] = map((i + 0.5) / W, (j + 0.5) / H);
    const px = Math.min(info.width - 1, Math.max(0, Math.round(x * S)));
    const py = Math.min(info.height - 1, Math.max(0, Math.round(y * S)));
    const k = (py * info.width + px) * 3;
    out.set([data[k], data[k + 1], data[k + 2]], (j * W + i) * 3);
    hole[j * W + i] = inside(DASH, x, y) ? 1 : 0;
  }
// Relleno por difusión desde el borde del hueco
const f = Float32Array.from(out);
for (let it = 0; it < 600; it++)
  for (let j = 1; j < H - 1; j++)
    for (let i = 1; i < W - 1; i++) {
      const n = j * W + i;
      if (!hole[n]) continue;
      for (let c = 0; c < 3; c++)
        f[n * 3 + c] = (f[(n - 1) * 3 + c] + f[(n + 1) * 3 + c] + f[(n - W) * 3 + c] + f[(n + W) * 3 + c]) / 4;
    }
for (let n = 0; n < W * H * 3; n++) out[n] = Math.round(f[n]);
await sharp(out, { raw: { width: W, height: H, channels: 3 } })
  .blur(2.2)
  .webp({ quality: 92 })
  .toFile('public/hero3d/portal-guide.webp');
console.log('✓ public/hero3d/portal-guide.webp', `${W}×${H}`);
