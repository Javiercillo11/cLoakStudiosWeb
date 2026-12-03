# Fase 0 · Auditoría y línea base

Rama `hiperrealismo`, creada desde `espiral` (commit `1b07d02`). Medido el 2 de diciembre de 2026 en Edge con GPU real (Intel Arc 130V), 1280×720, WebGPU, perfil de calidad alto.

## Línea base

| Medida | Valor |
|---|---|
| Tiempo por frame en los 20 planos del recorrido | 7,9–11,2 ms (media ≈ 9,6 ms) |
| Carga hasta la calidad final (servidor local, caché caliente) | 2,25 s |
| Triángulos en escena (montaña + entorno + bosque instanciado) | 1.057.653 |
| Texturas en GPU | 31 · 80,0 MB |
| Geometría en GPU | 17,3 MB |
| Objetivos de render | 18 |
| Programas de shader | 29 |
| Errores de consola | 0 |

Capturas en `media/base/` (no se versiona): `recorrido_NN.jpg` (20 planos) y `giro_sheet.jpg` (montaña sola desde 8 azimuts y 2 alturas).

Se miden con `tools/verify/baseline.js` y `tools/verify/turntable.js` (MCP de Playwright, modo `?manual`). `?noclouds` apaga las nubes para juzgar la montaña sola.

## Qué hay y dónde se queda corto

| Sistema del plan | Implementación | Limitación |
|---|---|---|
| Terreno y montaña | `tools/terrain/generate.mjs` (alturas, erosión por gotas, talud), `mesh.mjs` (RTIN, 3 LOD), `bake.mjs` (normal, oclusión, curvatura), `src/world/Terrain.ts` | La forma salía de un perfil radial multiplicado por una estrella de cinco aristas: un cono desde cualquier lado (ver `giro_sheet.jpg`). Las normales se horneaban de un relieve desenfocado ≈ 9 m. Los mapas se proyectan en planta: en una pared de 70° un texel cubre unos 7 m. |
| Materiales | `src/world/Mountain.ts`, un `MeshStandardNodeMaterial` en TSL | Sin texturas reales: ruido 3D y relieve por derivadas de pantalla. Albedo gris. La nieve se repartía con ruido en el shader. |
| Luz | `main.ts` (sol + hemisférica), `DayCycle.ts`, `Shadows.ts` | Ambiente blanco plano. La sombra del relieve recorre un mapa de 512² sobre 24 km (celdas de 47 m, 16 pasos): no hay sombra proyectada nítida. Las nubes no reciben la sombra de la montaña. |
| Nubes | `src/world/Clouds.ts`: marcha de rayos a 1/4 de resolución, Perlin-Worley, Beer-Lambert + powder + Henyey-Greenstein, ruido azul, reproyección temporal | Tres losas horizontales con cobertura global: nada envuelve el pico. La luz sale en dos escalares sin color. `data/CloudProbe.ts` replica la densidad en CPU. |
| Atmósfera | `Atmosphere.ts`, `Compositor.ts` | Cielo: degradado blanco. Bruma exponencial neutra. Sin Rayleigh/Mie ni rayos solares. |
| Postprocesado | `Compositor.ts` (`RenderPipeline`: bloom, AgX, FXAA, viñeta, grano) | Etalonaje de alta clave pensado para Arctic White. |
| Cámara | `SpiralPath.ts`, `journey.ts` | El radio y la altura de mirada dependen de la forma de la montaña. |
| Rendimiento | `core/Quality.ts` (tres perfiles + resolución adaptativa), `tools/assets/` (meshopt, KTX2, presupuesto de peso) | Válido; se amplía con los parámetros nuevos. |

## Dependencias que no se pueden romper

- `Terrain.heightAt` y `height512.bin`: cámara, bosque, río, pueblo, fichas de datos, sonda de nubes, sombras y niebla de valle.
- `terrain.json`: `shoulder` (mirador de la cresta), `river`, `village`.
- La interfaz `MountainNodes` de `Mountain.ts` (fichas y bosque).
- El bucle: en `p = 0` y `p = 1` la imagen es la misma niebla blanca.

## Decisiones técnicas

- **TSL, no GLSL a mano; `RenderPipeline`, no `EffectComposer`.** El renderer es `WebGPURenderer` con fallback a WebGL 2. TSL genera WGSL y GLSL desde un solo código; `EffectComposer` no funciona con este renderer.
- **No se renombran módulos.** Los sistemas del plan maestro ya existen con otros nombres (tabla anterior).
- **El mapa de alturas sigue siendo la fuente canónica** del relieve; las paredes ganan relieve 3D en la malla.
- **Color: naturalista desaturado** en la escena 3D (decisión del 2 de diciembre de 2026). La portada blanca y la niebla del bucle no cambian.
