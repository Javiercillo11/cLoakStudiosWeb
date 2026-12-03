# Espiral — cLoak Studios

Web inmersiva de cLoak Studios: un descenso en espiral alrededor de una sola montaña, de la cumbre al valle, siempre de día. Al llegar abajo la pantalla se cubre de nubes blancas, aparece el logo del estudio en el centro y, al seguir bajando, se desvanece y la cámara sale de nuevo sobre la cumbre, sin corte visible. El scroll es infinito y controla el descenso en ambos sentidos.

Dirección visual **Arctic White** (rama `hiperrealismo`): cielo blanco, luz neutra e imagen monocroma sobre la montaña, las nubes y las sombras del rediseño hiperrealista. `?look=natural` muestra la variante naturalista desaturada (cielo físico azul, roca con color, luz cálida con el sol bajo). La portada y la niebla del bucle son blancas en ambas. El detalle de cada sistema está en [`docs/hiperrealismo/arquitectura.md`](docs/hiperrealismo/arquitectura.md).

## Uso

```bash
npm install
npm run dev       # http://localhost:5190
npm test          # telemetría, bucle, espiral, estrellas y sonda de nubes
npm run build     # comprobación de tipos + build en dist/
npm run budget    # presupuesto de peso sobre dist/
```

Requiere Node ≥ 22.23. Las versiones de las dependencias están fijadas.

### Parámetros de URL

| Parámetro | Efecto |
|---|---|
| `?p=0.31` | Congela el recorrido en ese punto (0–1) |
| `?t=5` | Congela el reloj del viento |
| `?quality=high\|medium\|low` | Fuerza el nivel de calidad |
| `?webgl` | Fuerza el backend WebGL 2 |
| `?static` | Versión estática (igual que `prefers-reduced-motion`) |
| `?nohud` | Oculta el altímetro y las frases |
| `?noenter` | Quita la portada de carga sin fundido |
| `?manual` | No arranca el bucle: los frames se avanzan con `__espiral.step(n)` |
| `?view=cloud\|trans\|depth\|reproj` | Vistas de depuración del compositor |
| `?cam=x,y,z,tx,ty,tz` | Cámara libre para revisar el modelo |
| `?noclouds` | Apaga las nubes para ver la montaña sola |
| `?noshadow` | Apaga la sombra del relieve |
| `#debug` | Panel de ajuste (Tweakpane) y medidor de frames (stats-gl) |

## Cómo funciona

Todo depende de un único progreso `p ∈ [0,1)` que sale del scroll. Cada sistema es función pura de `p` (el tiempo solo mueve el viento), y por eso el bucle es exacto: en `p = 0` y `p = 1` la imagen es la misma niebla, con la misma luz y la misma hora.

```
src/
  main.ts            arranque, carga por etapas, bucle de render
  core/              renderer (WebGPU → WebGL 2), progreso (Lenis infinito), calidad, cargadores, entrada
  world/
    journey.ts       matemática del viaje: altitud, espiral, estaciones, sol, hora, niebla del bucle
    SpiralPath.ts    hélice cónica con despeje garantizado sobre el terreno
    Clouds.ts        nubes volumétricas por raymarching (3 capas), sombras de nube, hueco del cursor
    Atmosphere.ts    cielo blanco, bruma y uniformes de ambiente
    Mountain.ts      material de nieve, hielo y roca
    Shadows.ts       sombra del relieve y de las nubes en la luz principal
    Compositor.ts    perspectiva aérea, nubes, niebla del bucle, bloom, AgX, etalonaje, FXAA, grano
    Forest · River · Village · Stars
  hud/               altímetro y frases en MSDF dentro de WebGL
  data/              telemetría, sonda de nubes en CPU, fichas de datos, catálogo de estrellas
  ui/                Svelte: puerta de entrada, telemetría, fichas, contacto, botón «Datos»
tools/
  terrain/           generador del mapa de alturas, horneado de mapas y mallas LOD
  noise/             ruido 3D de las nubes y ruido azul
  assets/            empaquetado (meshopt, KTX2) y presupuesto de peso
  verify/            capturas, estadísticas de imagen y vídeo con Playwright
```

### Decisiones técnicas

- **Renderer:** `WebGPURenderer` de three 0.187 con fallback automático a WebGL 2. Todos los shaders están en TSL, así que ambos backends comparten código y dan la misma imagen.
- **Nubes:** pase aparte a 1/4 de resolución (1/8 en móvil), ruido Perlin-Worley 128³ más detalle 32³, Beer-Lambert con cola de dispersión múltiple, powder, Henyey-Greenstein de doble lóbulo, jitter de ruido azul y reproyección temporal. El historial se reinicia en el salto del bucle.
- **Bucle:** `fogOverride` cubre la imagen en 92–100 % y 0–5 %. Un límite de velocidad impide cruzarlo de un frame.
- **Montaña:** mapa de alturas propio a partir de un esqueleto de aristas (horn asimétrico con circos), erosión fluvial e hidráulica, estratos y manto de nieve simulado; mallas adaptativas RTIN en tres LOD con relieve 3D en las paredes; mapas de normal, oclusión, curvatura, nieve y caudal horneados.
- **Roca:** texturas PBR reales en proyección triplanar, a dos escalas.
- **Cielo y luz:** modelo físico de Rayleigh y Mie tabulado al arrancar; de él salen el cielo, el color del sol, la luz ambiente y la perspectiva aérea. La sombra del relieve es un mapa de alturas de sombra que también cae sobre las nubes y recorta los rayos solares.
- **Luz:** siempre de día, de la mañana en la cumbre a la tarde en el valle (decisión del 2 dic 2026: sin noche). El norte de la escena está girado 97° para que la espiral pase por la cara sur a mediodía y mire al sol al alba.
- **Texto:** altímetro, frases y bienvenida en HTML (nítidos a cualquier resolución), con la tipografía monoespaciada de los datos; las frases aparecen centradas, letra a letra según el scroll. El HUD MSDF de WebGL (`src/hud/`) queda apagado. El mismo contenido existe en `#static` para lectores de pantalla y buscadores.
- **Sonido:** dos bucles de viento (`src/audio/Wind.ts`) que siguen a la altitud y suben al atravesar las nubes; se activan con el primer clic, toque o tecla (los navegadores no dejan sonar nada antes) y el botón «Sonido» los silencia y lo recuerda.
- **Cámara:** órbita real: mira siempre al eje de la montaña, a la altura del cuerpo que queda a la vista.
- **Carga:** sin botón de entrada. La portada dura al menos 2 s y después aparece «Bienvenido» con una flecha hasta el primer scroll. Una barra de progreso avanza con cada recurso y cada plano precompilado; cuando todo está listo, incluida la calidad final, la portada se funde sola.
- **Nitidez:** supersampling según el nivel de calidad y relieve fino con ruido Perlin calculado en el shader. Los mapas de normales se hornean de un relieve prefiltrado (≈ 9 m) y sin RDO: así no aparecen bloques, facetas ni los surcos de la erosión simulada.
- **Datos:** modelos de atmósfera estándar como funciones puras de `p`. La sonda de nubes recorre el rayo del cursor en CPU con una copia 64³ del mismo ruido, sin leer píxeles de la GPU.

## Recursos

Todo lo que se sirve es propio, salvo las texturas de roca (Poly Haven, CC0) y el relieve de la cima (rama `cervino`: el Cervino real de swisstopo, fundido con las laderas generadas). Para regenerarlo:

```bash
npm run noise     # public/assets/noise/
node tools/terrain/cervino.mjs   # relieve real de la cima (descarga las losas de swisstopo si faltan)
npm run terrain   # mapa de alturas, mapas horneados y mallas en assets-src/
npm run assets    # meshopt + KTX2 a public/assets/ (necesita el binario `ktx` de KTX-Software ≥ 4.4)
node tools/assets/textures.mjs   # texturas de roca (las descarga de Poly Haven si faltan; necesita ffmpeg)
```

Los generadores son deterministas (semilla fija). Las fuentes MSDF se generan con `msdf-bmfont-xml` a partir de Inter y JetBrains Mono (licencia OFL).

| Presupuesto | Inicial | Total |
|---|---|---|
| Escritorio, nivel alto | 4,3 MB (< 5) | 21,1 MB (< 25) |
| Escritorio, nivel medio | 4,3 MB (< 5) | 15,0 MB (< 25) |
| Móvil, nivel bajo | 2,8 MB (< 3) | 11,5 MB (< 12) |

## Verificación

Las comprobaciones visuales se hacen con Playwright sobre un navegador con GPU real, en modo `?manual` (no dependen de que la ventana esté visible):

- `tools/verify/journey.js` — 20 capturas del recorrido en `shots/`.
- `tools/verify/video.js` — secuencias del cruce del mar de nubes y del bucle.
- `tools/verify/stats.sh` — luminancia, saturación y recorte de cada captura.
- `tools/verify/sheet.sh` — hoja de contactos.

Resultados de referencia (Edge, Intel Arc 130V, 1280×720): 12–16 ms por frame en WebGPU con el perfil alto y 8–9 ms con el medio; sin fugas de memoria tras tres vueltas; la niebla es idéntica en los dos extremos del bucle. Medidas completas en `docs/hiperrealismo/arquitectura.md`.

## Pendiente

- **Blender:** la curva de la cámara, el animatic y el contraste de las mallas LOD están preparados (`tools/blender/`) pero sin ejecutar; hoy la cámara usa la hélice calculada en `SpiralPath.ts`.
- **Sin probar en dispositivos reales:** móvil físico, Safari y Firefox.
- **Servicios y contacto:** las seis frases son la propuesta del guion; el email es el público del sitio actual.

## Créditos

- Audio «Soft Wind Ambience», de cribbler, y «Soft Wind», de florianreichelt (Freesound, ambos CC0), recortados y convertidos en bucle.
- Relieve de la cima: Cervino real, modelo swissALTI3D (2 m) de la Oficina Federal de Topografía swisstopo, datos abiertos de uso libre citando la fuente. Se descarga con `node tools/terrain/cervino.mjs`.
- Texturas de roca «Marble Cliff 05» y «Aerial Rocks 02», de Poly Haven (CC0).
- three.js (MIT), Lenis (MIT), Svelte (MIT), Tweakpane y stats-gl (solo en depuración).
- Técnicas de nubes inspiradas en Nubis (Guerrilla Games) y en Eanpa Sky de SkyeShark (MIT), sin código copiado.
- Triangulación RTIN según el algoritmo de Martini (Mapbox, ISC), reimplementado.
- Inter (rsms) y JetBrains Mono, licencia SIL OFL 1.1.
