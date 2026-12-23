// Distribución del teclado del portátil y su atlas de leyendas.
// Escribe blender/keys.json (rectángulos, en unidades de teclado) y blender/keys.png (textura).
// Uso: node tools/keys.mjs   (antes de blender/build_devices.py)
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const U = 14.5; // ancho del teclado en teclas
const FN_H = 0.6; // la fila de funciones es más baja
const rows = [
  [['esc', 1.5], ...Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 1]), ['', 1]],
  [['º', 1], ...'1234567890'.split('').map((c) => [c, 1]), ["'", 1], ['¡', 1], ['⌫', 1.5]],
  [['tab', 1.5], ...'QWERTYUIOP'.split('').map((c) => [c, 1]), ['`', 1], ['+', 1], ['ç', 1]],
  [['mayús', 1.75], ...'ASDFGHJKLÑ'.split('').map((c) => [c, 1]), ['´', 1], ['intro', 1.75]],
  [['⇧', 2.25], ...'ZXCVBNM'.split('').map((c) => [c, 1]), [',', 1], ['.', 1], ['-', 1], ['⇧', 2.25]],
  [['fn', 1], ['ctrl', 1], ['alt', 1], ['◇', 1.25], ['', 5], ['◇', 1.25], ['alt', 1]],
];

const keys = [];
let y = 0;
rows.forEach((row, r) => {
  const h = r === 0 ? FN_H : 1;
  let x = 0;
  for (const [label, w] of row) {
    keys.push({ label, x, y, w, h });
    x += w;
  }
  if (r === rows.length - 1) {
    // Flechas en T invertida, de media altura.
    keys.push({ label: '◀', x, y: y + 0.5, w: 1, h: 0.5 });
    keys.push({ label: '▲', x: x + 1, y, w: 1, h: 0.5 });
    keys.push({ label: '▼', x: x + 1, y: y + 0.5, w: 1, h: 0.5 });
    keys.push({ label: '▶', x: x + 2, y: y + 0.5, w: 1, h: 0.5 });
  }
  y += h;
});
const V = y; // alto total en teclas

await writeFile('blender/keys.json', JSON.stringify({ u: U, v: V, keys }, null, 1));

// Atlas: el teclado completo proyectado en planta. Cada tapa de tecla toma su recorte.
const PX = 140; // píxeles por tecla
const W = Math.round(U * PX);
const H = Math.round(V * PX);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#0b0b0d"/>`;
for (const k of keys) {
  const cx = (k.x + k.w / 2) * PX;
  const cy = (k.y + k.h / 2) * PX;
  svg += `<rect x="${k.x * PX}" y="${k.y * PX}" width="${k.w * PX}" height="${k.h * PX}" fill="#121214"/>`;
  if (!k.label) continue;
  const word = k.label.length > 1;
  const size = k.h < 1 ? (word ? 24 : 26) : word ? 26 : 44;
  svg += `<text x="${cx}" y="${cy}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" font-weight="500" fill="#e9e9f0" text-anchor="middle" dominant-baseline="central">${esc(k.label)}</text>`;
}
svg += '</svg>';
await sharp(Buffer.from(svg)).png().toFile('blender/keys.png');
console.log(`keys.json: ${keys.length} teclas · keys.png: ${W}×${H}`);
