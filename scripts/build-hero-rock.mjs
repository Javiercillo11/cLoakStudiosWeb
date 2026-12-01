// Roca del hero sin el portal pintado: el portal, el portátil, el móvil, el panel
// de gráficas y los cristales son 3D (src/scripts/hero-scene.ts) y se apoyan
// sobre la roca original de Diseño/principal.jpeg.
// Uso: node scripts/build-hero-rock.mjs  (después de build-design-assets.mjs)
//
//   src/assets/hero/plate.webp          → src/assets/hero/rock.webp
//   src/assets/cosmos/hero-ground.webp  → src/assets/cosmos/hero-ground-rock.webp
//
// Se conserva solo lo que queda por debajo de la silueta de la roca (px del
// recorte de 734×452, x 436–1170 / y 26–478 de la referencia); por encima, alfa 0.
import sharp from 'sharp';

// Silueta de la roca. Bajo el portal (x 185–490) va justo por debajo de la base
// del marco pintado (y ≈ 397) para no dejar restos del portal antiguo.
const SILHOUETTE = [
  [-200, 399], [150, 399], [185, 399], [300, 399], [420, 399], [490, 399],
  [505, 386], [525, 376], [545, 364], [565, 353], [585, 349], [605, 352],
  [625, 362], [645, 376], [665, 387], [685, 398], [705, 405], [734, 414], [1000, 425],
];

/** Máscara: blanco por debajo de la silueta, con borde suave de `soft` px. */
async function rockMask(w, h, scale, dx, dy, soft) {
  const pts = SILHOUETTE.map(([x, y]) => `${(x + dx) * scale},${(y + dy) * scale}`).join(' ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <filter id="b"><feGaussianBlur stdDeviation="${soft * scale}"/></filter>
    <rect width="100%" height="100%" fill="#000"/>
    <polygon filter="url(#b)" fill="#fff" points="${pts} ${(1000 + dx) * scale},${h + 50} ${(-200 + dx) * scale},${h + 50}"/>
  </svg>`;
  return sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
}

async function apply(input, output, dx, dy) {
  const img = sharp(input).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const scale = info.width / (input.includes('hero-ground') ? 1170 : 734);
  const mask = await rockMask(info.width, info.height, scale, dx, dy, 1.2);
  for (let i = 0; i < info.width * info.height; i++) data[i * 4 + 3] = Math.round((data[i * 4 + 3] * mask[i]) / 255);
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: true })
    .toFile(output);
  console.log('✓', output, `${info.width}×${info.height}`);
}

// plate: coordenadas del recorte tal cual.
await apply('src/assets/hero/plate.webp', 'src/assets/hero/rock.webp', 0, 0);
// hero-ground: x 0–1170, y 392–561 de la referencia → recorte + (436, 26 − 392).
await apply('src/assets/cosmos/hero-ground.webp', 'src/assets/cosmos/hero-ground-rock.webp', 436, 26 - 392);
