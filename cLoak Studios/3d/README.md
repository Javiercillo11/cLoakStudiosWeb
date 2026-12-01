# Escena 3D del hero

Fuente de todo lo 3D de la portada. La web lo pinta en tiempo real con three.js
(`src/scripts/hero-scene.ts`); la roca, el planeta, los asteroides y la tarjeta
«12.5k» siguen siendo las imágenes del diseño (`Diseño/principal.jpeg`).

| Archivo | Qué es |
|---|---|
| `hero.blend` | Escena de Blender: portátil (con teclas y touchpad modelados), móvil, portal, panel de gráficas, cristales y el meteorito (colección «Meteor», en x = 200; «Ship» es una nave descartada). La cámara `Cam` reproduce la del diseño (0, −10, 0 · 50 mm). |
| `hero.glb` → `public/hero3d/hero.glb` | Exportación glTF (sin imágenes, modificadores aplicados, sin «Ship» ni «Meteor»). |
| `screens/*.html` | Contenido de las pantallas (portátil, móvil, panel, cristales). `node screens/shot.cjs` saca los PNG en español e inglés; se pasan a WebP en `public/hero3d/`. |
| `renders/meteor-sprite.png` | 40 fotogramas Cycles del meteorito girando → `public/hero3d/meteor-sprite.webp` (recorre la órbita de «Cómo trabajamos»). |

Las poses se calcularon ajustando cada pieza a sus esquinas en el diseño (error ≤ 2 px).

Scripts relacionados:

- `scripts/build-hero-rock.mjs`: la roca del diseño sin el portal pintado.
- `scripts/build-portal-guide.mjs`: la luz del interior del portal (guía de color del shader).
- `scripts/capture-hero-poster.cjs`: fotograma de respaldo (sin WebGL o mientras carga).
