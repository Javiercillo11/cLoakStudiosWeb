# Arquitectura tras el rediseño hiperrealista

Rama `hiperrealismo`. Todo sigue saliendo de un único progreso `p ∈ [0,1)`; el tiempo solo mueve el viento.

## Sistemas

| Sistema | Archivos | Qué hace |
|---|---|---|
| Terreno | `tools/terrain/generate.mjs`, `src/world/Terrain.ts` | Mapa de alturas a partir de un esqueleto de aristas, erosión fluvial y por gotas, talud, estratos y manto de nieve simulado. Fuente canónica del relieve: cámara, bosque, río, pueblo, sombras y sondas leen de él. |
| Mallas | `tools/terrain/mesh.mjs` | RTIN en tres niveles (1 M / 120.000 / 30.000 triángulos) con relieve 3D en las paredes. |
| Mapas horneados | `tools/terrain/bake.mjs` | `*_maps_*`: normal, oclusión hasta 1,5 km y curvatura. `*_masks_*`: espesor de nieve y caudal acumulado. |
| Texturas | `tools/assets/textures.mjs` | Roca PBR de Poly Haven (CC0) empaquetada por canales en KTX2 de 1K. |
| Material | `src/world/Mountain.ts` | En dos tiempos. Al cargar, lo que solo depende del lugar (nieve, hielo, estratos, canales, tinte de la roca, oclusión) se hornea en la GPU en tres texturas en planta por zona. En cada fotograma el material lee esas texturas y añade la roca triplanar, la luz que atraviesa la nieve y los destellos. |
| Cielo | `src/world/SkyModel.ts`, `Atmosphere.ts` | Modelo físico en CPU (Rayleigh, Mie, ozono) tabulado al arrancar en una textura 3D: acimut × elevación × elevación del sol. De él salen el color del cielo, el del sol y la luz ambiente. |
| Luz | `src/world/DayCycle.ts`, `main.ts` | Sol con el color de su transmitancia; ambiente = irradiancia del cielo desde arriba y rebote de la nieve desde abajo. |
| Sombras | `src/world/Shadows.ts` | `TerrainShadow`: mapa de alturas de sombra (borde de la sombra y distancia a la cresta que la proyecta), 1024² en la zona central y 512² en el terreno completo. Se rehace solo cuando el sol se mueve. Lo consultan la superficie, las nubes y los rayos solares. |
| Nubes | `src/world/Clouds.ts` | Marcha de rayos a 1/4 de resolución con reproyección temporal. Tres capas (niebla de valle, mar de nubes, cúmulos altos) con torres, bordes deformados por ruido y masa orográfica pegada al pico. Reciben la sombra de la montaña. |
| Rayos solares | `src/world/Clouds.ts` | Marcha corta de la bruma en el mismo pase: cada muestra mira si está a la sombra del relieve o de las nubes. |
| Compositor | `src/world/Compositor.ts` | Perspectiva aérea por canal (Rayleigh + bruma), nubes, niebla del bucle, bloom, AgX, etalonaje desaturado, FXAA, viñeta y grano. |
| Calidad | `src/core/Quality.ts` | Tres perfiles y `profileFor(backend)`, que aligera WebGL 2. Tope de píxeles renderizados por perfil (`maxPixels`) y resolución adaptativa en caliente. |

## Decisiones que conviene conocer

- **El ruido procedural no se calcula por píxel.** Medido a 1080p, costaba unos 20 ms de un fotograma de 45: siete ruidos de Perlin y ocho lecturas de ruido 3D por píxel. Ahora se hornea una vez al cargar (y otra cuando llegan los mapas definitivos). El detalle sale de texturas con mipmaps, así que tampoco centellea al mover la cámara.
- **Pase previo de profundidad** para la montaña: el color solo se calcula en los píxeles que quedan a la vista.
- **Una pantalla 4K no se pinta a 4K.** Cada perfil tiene un tope de píxeles (2,6 M en el alto); por encima, el navegador escala la imagen. `?pixels=8.3` lo sube a 4K nativo para probar en una GPU potente.
- **Límite de 16 texturas por shader.** El material de la montaña usa 13 en tiempo real y 9 al hornear. El mapa de sombras guarda la altura absoluta del borde (centrada en 1.500 m para aprovechar los 16 bits) para no necesitar leer además el mapa de alturas.
- **La nieve no es ruido.** Su reparto viene del mapa de espesor simulado; el ruido solo deshilacha el borde.
- **El detalle fino de la roca lo ponen las texturas**, no el mapa de normales horneado: por eso el perfil alto usa el mapa de 2048² y ya no existe el de 4096².
- **La niebla del bucle acaba en el blanco exacto de la portada** (`#f2f4f6`), aplicado después del etalonaje.
- **La luz ambiente se lleva a medio camino de su luminancia.** El modelo de cielo es de cielo despejado y da un relleno más azul que el real con nubes.
- **La sonda de nubes en CPU** (`src/data/CloudProbe.ts`) replica la forma y las torres, no la masa orográfica.

## Regenerar los recursos

```bash
npm run terrain              # alturas, mapas horneados y mallas (≈ 6 min)
node tools/assets/textures.mjs   # texturas de roca (las descarga si faltan; necesita ffmpeg)
npm run assets               # meshopt y KTX2
```

## Verificar

Scripts para el MCP de Playwright (`browser_run_code_unsafe { filename }`), todos en modo `?manual`:

| Script | Para qué |
|---|---|
| `tools/verify/baseline.js` | 20 planos del recorrido, ms por frame y memoria de GPU |
| `tools/verify/turntable.js` | Montaña sola desde 8 azimuts y 2 alturas |
| `tools/verify/framing.js` | Posición de la cima en pantalla a lo largo del recorrido |
| `tools/verify/profiles.js` | Perfiles alto, medio, bajo y WebGL 2: errores y fugas tras tres vueltas |
| `tools/verify/quick.js` | Cinco planos con la interfaz visible |
| `tools/verify/cloudtime.js` | Tramo del recorrido que la cámara pasa dentro de la nube |
| `tools/verify/looks.js` | Cuatro planos con el cielo blanco por defecto y con `?look=natural` |

Parámetros de depuración nuevos: `?noclouds` (sin nubes), `?noshadow` (sin sombra del relieve), `?look=natural` (cielo físico azul y etalonaje naturalista; por defecto el cielo es blanco y la imagen monocroma, Arctic White), `?pixels=n` (tope de píxeles en millones), `?bake=2048|4096`, `?ss=n` (supersampling), `?rock=0` (roca a una escala) y `?prepass=0`. `node tools/terrain/view.mjs <archivo.f32> <lado> <salida.png>` dibuja vistas oblicuas de un mapa de alturas sin pasar por el navegador.

**Medir sin capturas.** Una captura de pantalla atasca la GPU durante un rato y los tiempos por frame que se midan después salen inflados varias veces. Además, el portátil de referencia baja de rendimiento tras un rato de carga (el mismo fotograma con material plano pasó de 4 ms a 13 ms a lo largo de una sesión): solo son comparables las medidas tomadas seguidas, alternando variantes.

Las capturas de pantalla pueden mostrar un fotograma anterior si la ventana del navegador está tapada. Para medir un color con certeza, leer el lienzo con `createImageBitmap` justo después de `__espiral.step(1)`.

## Medidas finales (Edge, Intel Arc 130V, 1280×720)

| | Inicial | Final |
|---|---|---|
| Tiempo por frame, perfil alto (WebGPU) | 7,9–11,2 ms | 11,9–16,3 ms |
| Perfil medio (WebGPU) | — | 8,0–9,3 ms |
| Perfil bajo (WebGPU) | — | 9,2–15,1 ms |
| WebGL 2 (perfil medio aligerado, con lectura síncrona) | — | 16,5–17,4 ms |
| Triángulos en escena | 1,06 M | 1,69 M |
| Texturas en GPU | 80 MB | 90 MB |
| Peso total, perfil alto | 18,9 MB | 21,1 MB |
| Peso inicial | 4,0 MB | 4,3 MB |
| Fugas tras tres vueltas | — | ninguna (texturas, geometrías y objetivos de render sin cambio) |

## Límites conocidos

- Sin probar en móvil físico, Safari ni Firefox.
- El tiempo por frame en WebGL 2 solo se ha podido medir forzando una lectura síncrona por frame: es una cota superior.
- De cerca, las paredes muy verticales conservan el estirado propio de un mapa de alturas.
- A mediodía (p ≈ 0,44) la gran pared queda en la sombra de la arista vecina: es la sombra correcta para esa posición del sol.
- Tras un salto brusco de `p` las nubes tardan unos fotogramas en converger; en uso real el progreso es continuo.

## Rama `cervino`: cima real

La pirámide de la cima es el Cervino real (swissALTI3D de swisstopo, celdas de 2 m), no la forma generada. `tools/terrain/cervino.mjs` descarga las losas y deja un recorte centrado en la cima; `generate.mjs` lo gira 2,4 rad (la arista Hörnli cae sobre la del hombro), lo baja 1.577 m (su cima es la nuestra) y le da todo el peso hasta 950 m de la cima, apagándolo a los 1.550 m. Para que no haya escalón en la unión, de cada punto real cuelga un talud y el terreno generado nunca queda por debajo; las aristas generadas están orientadas como las reales. La erosión simulada no toca la parte real: se vuelve a imponer al final. Por debajo, laderas, bosque, río y pueblo siguen siendo generados. La atribución a swisstopo va en el pie de la interfaz y en el README.
