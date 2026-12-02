# Génesis — Plan técnico de producción

> Plan de tecnologías, programas, competencias y técnicas para llevar el storyboard de *Génesis* a una web 3D en tiempo real con acabado hiperrealista, al nivel de Igloo Inc (Abeto) o Lusion.
> Basado en el storyboard del 1 dic 2026 (@Javier).

---

## 0. La idea en una frase

**El hiperrealismo en la web no se calcula, se precalcula.** Todo lo que no tenga que cambiar en tiempo real (luz, oclusión, fractura, cámara) se hornea en Blender/Houdini y el navegador solo hace lo que de verdad es interactivo: reflejos, transición de materiales, partículas, linterna del cursor y post-procesado.

Las webs de referencia comparten cuatro rasgos que este plan replica:

1. **Un único lienzo WebGL a pantalla completa**, incluido el texto (nada de DOM animado encima).
2. **Una sola línea de tiempo maestra** (0 → 1) controlada por el scroll que mueve todo: cámara, uniforms, audio.
3. **Herramientas propias de tweaking en vivo** para iterar shaders y materiales directamente en el navegador.
4. **Rendimiento medido desde el día 1**, no al final.

---

## 1. Decisión de stack

### 1.1 Recomendación

| Capa | Elección | Por qué |
|---|---|---|
| Motor 3D | **Three.js** (versión fijada, sin `^`) | Estándar del sector; lo usan Abeto, Lusion, Active Theory |
| Renderer | **`WebGPURenderer`** con fallback automático a WebGL 2 | Compute shaders para las 200k partículas, post-procesado moderno con MRT, TSL |
| Shaders | **TSL** (Three Shading Language) | Se escribe en JS y se compila a WGSL o GLSL según el dispositivo |
| Capa de app | **Vanilla TS + Svelte** (solo para el estado y overlays mínimos) | Igual que Abeto. Sin reconciliación de React en cada frame |
| Alternativa | React Three Fiber + drei | Solo si el equipo ya es React. Coste: más abstracción, menos control fino |
| Scroll | **Lenis** (scroll virtual) + **GSAP** (timelines, easings) | Scroll suave, reversible y con velocidad limitable |
| Física (epílogo) | **Rapier** (`@dimforge/rapier3d-compat`, WASM) | Más rápido y estable que cannon-es con 300 cuerpos |
| Audio | **Web Audio API** nativa (Tone.js opcional) | Howler no permite "scrubbing" ni reproducción inversa ligada al scroll |
| Build | **Vite** + TypeScript | HMR instantáneo de shaders |
| Assets | **glTF/GLB** + **meshopt** + texturas **KTX2** | Formatos que la GPU descomprime sin coste de CPU |

### 1.2 WebGPU vs WebGL: la decisión honesta

- WebGPU ya está disponible en Chrome/Edge, Firefox (Windows y macOS ARM) y Safari 26. El `WebGPURenderer` cae a WebGL 2 automáticamente si no hay soporte.
- **Ventaja decisiva para Génesis:** las partículas de los planos 1–4 y la disolución del bucle se resuelven con *compute shaders* en vez del truco GPGPU con texturas ping-pong. Más partículas, menos código.
- **Coste:** los `ShaderMaterial`/`onBeforeCompile` y el `EffectComposer` clásico **no funcionan** en `WebGPURenderer`. Todo shader y efecto se escribe en TSL / nodos desde el principio. La librería `pmndrs/postprocessing` tampoco aplica.
- **Regla:** se decide definitivamente en la **Fase 3 (prototipo técnico)**. Si en un móvil Android de gama media el fallback WebGL 2 de los planos 6–7 no da 30 fps, se baja a `WebGLRenderer` + GLSL + `pmndrs/postprocessing` y las partículas pasan a GPGPU clásico.

---

## 2. Programas y herramientas

### 2.1 Creación 3D y look development

| Programa | Uso en Génesis | Imprescindible |
|---|---|---|
| **Blender** (última LTS) | Animatic, modelado del Monolito, horneado de luz/AO, Cell Fracture, cámara, exportación glTF, HDRI de estudio propio | Sí |
| **Houdini** (Indie) | Partículas que forman la silueta, nube volumétrica, fractura con interiores procedurales mejores que Cell Fracture, export de point clouds | Muy recomendable |
| **Substance 3D Painter** | Imperfecciones: huellas, polvo, microarañazos, variación de rugosidad, máscara de pulido | Sí |
| **Substance 3D Designer** | Vetas doradas tileables, materiales de variante (obsidiana, oro cepillado) | Recomendable |
| **Substance 3D Sampler** / **Materialize** | Convertir fotos de mármol real en PBR (albedo, normal, rugosidad, altura) | Sí |
| **RealityScan / Polycam** | Fotogrametría de piedra real para el plano 5 si no hay escaneo comprado | Opcional |
| **EmberGen** | Volúmenes rápidos (haz de luz, polvo) si no se usa Houdini | Opcional |

### 2.2 Bibliotecas de escaneos reales (el storyboard prohíbe lo procedural puro)

- **Fab / Quixel Megascans**: piedra, mármol, superficies con escaneo real.
- **Poly Haven** y **ambientCG**: texturas y HDRI CC0 para pruebas.
- Para el mármol negro final: **escanear o fotografiar una losa real** (luz cruzada polarizada) → es lo que diferenciará el plano 7.

### 2.3 Herramientas de pipeline y depuración

| Herramienta | Uso |
|---|---|
| **gltf-transform** (CLI) | Compresión meshopt, KTX2, deduplicado, poda, resize |
| **KTX-Software (`toktx`)** | KTX2: UASTC para normales/macro, ETC1S para el resto |
| **Tweakpane** o **lil-gui** | Panel de tweaking en vivo (oculto en producción tras `#debug`) |
| **Theatre.js** (opcional) | Ajuste visual de keyframes de cámara/uniforms en el navegador |
| **stats-gl** | FPS, tiempo de GPU y CPU por frame |
| **Spector.js** | Capturar un frame: draw calls, shaders, texturas |
| **Chrome DevTools → Performance / Memory** | Tirones, GC, picos de compilación |
| **Safari Web Inspector** remoto | Depuración en iPhone real |
| **detect-gpu** | Clasificar el dispositivo en niveles de calidad |
| **Figma** | Tipografía, overlays, versión estática accesible |
| **DaVinci Resolve / Reaper** | Edición del animatic y montaje de audio |

---

## 3. Arquitectura del proyecto

```
genesis/
├─ src/
│  ├─ core/
│  │  ├─ Renderer.ts        # WebGPURenderer, DPR adaptativo, resize
│  │  ├─ Timeline.ts        # progreso 0→1, actos, planos, rango de cada plano
│  │  ├─ ScrollController.ts# Lenis + límite de velocidad + bucle infinito
│  │  ├─ Quality.ts         # niveles: high / medium / low / static
│  │  ├─ Loader.ts          # cola de carga por actos, KTX2/meshopt, precompilación
│  │  └─ Debug.ts           # Tweakpane, stats-gl, saltar a plano
│  ├─ scenes/
│  │  ├─ Void.ts            # planos 0–1 (grano, texto SDF)
│  │  ├─ Particles.ts       # planos 2–4 + bucle (compute)
│  │  ├─ Monolith.ts        # planos 5–9 (material, pulido, grieta)
│  │  ├─ Fracture.ts        # plano 10 (fragmentos pre-simulados)
│  │  └─ Epilogue.ts        # plano 11 (Rapier)
│  ├─ materials/
│  │  ├─ presets/           # marble.ts, obsidian.ts, glass.ts, gold.ts, ice.ts
│  │  └─ MonolithMaterial.ts# un solo material TSL parametrizado por preset
│  ├─ post/
│  │  └─ Pipeline.ts        # bloom selectivo, DOF, grano, viñeta, CA, tone mapping
│  ├─ audio/
│  │  └─ AudioEngine.ts     # capas ligadas al scroll
│  ├─ ui/
│  │  └─ SDFText.ts         # texto en WebGL (troika-three-text o MSDF propio)
│  └─ main.ts
├─ assets-src/              # .blend, .hip, .spp (fuera del bundle)
└─ public/assets/           # solo .glb, .ktx2, .bin, .ogg/.m4a optimizados
```

### 3.1 La línea de tiempo maestra (pieza central)

- Un único valor `progress ∈ [0, 1]` sale del scroll y alimenta todo.
- Cada plano declara su rango (`plano7: [0.48, 0.58]`) y recibe un `localProgress ∈ [0, 1]`.
- Cada plano expone `update(localProgress, dt)` y es **idempotente**: el mismo progreso produce siempre la misma imagen, en cualquier dirección. Así se cumple la regla 2 del storyboard (avanzar y retroceder sin romperse).
- **"No se salta":** Lenis con `lerp` bajo y un **límite de velocidad** del progreso por frame. Un trackpad agresivo no puede atravesar la fractura en un segundo.
- **Bucle:** al llegar a 1.0, `progress` vuelve a 0 sin que se note (el plano 11 se disuelve en partículas y el plano 1 es negro: el corte queda oculto).

### 3.2 Cámara: del animatic a la web sin perder nada

**Técnica clave:** la cámara se anima **en Blender** durante el animatic y se exporta como animación glTF. En la web, un `AnimationMixer` se posiciona con `mixer.setTime(progress * duración)`. Resultado: lo que se aprueba en el animatic es exactamente lo que se ve en la web, con las curvas de easing del animador. Las interacciones (cursor, inclinación) se suman encima como un offset suavizado.

---

## 4. Las claves del hiperrealismo

### 4.1 Luz: lo que más vende

1. **HDRI de estudio propio.** Montar en Blender una caja negra con 3 softboxes rectangulares emisivos (clave, relleno, contraluz) y renderizar un HDRI equirectangular de 2K en 32 bits. Los **reflejos alargados de softbox** son, como dice el storyboard, lo que hace que el mármol se lea como real. Ningún HDRI genérico da ese control.
2. **PMREM** del HDRI en Three.js para reflejos con rugosidad correcta.
3. **Fases de luz como transición de HDRIs:** punto único → rasante → tres puntos. Se interpolan 2–3 entornos pre-filtrados (uniform de mezcla), o se "encienden" las softboxes como bandas emisivas dentro de un env-map dinámico de baja resolución.
4. **Luz rasante del plano 5:** una `DirectionalLight` con sombra de contacto + el **mapa de altura/normales fotogramétrico**. Sin la normal de escaneo real, la luz rasante delata el CGI.
5. **AO horneada** en Blender para el Monolito (las sombras dinámicas no son necesarias en un objeto que gira sobre negro).
6. **Tone mapping AgX** (o ACES Filmic) + espacio de color lineal + salida sRGB. AgX evita que las altas luces de la grieta y la fractura se vuelvan amarillas planas.

### 4.2 Material: el realismo está en la imperfección

Un único `MeshPhysicalNodeMaterial` parametrizado por presets:

| Canal | Mármol negro | Notas |
|---|---|---|
| Albedo | Escaneo real 4K | Negro **no puro**, con variación |
| Normal | Escaneo + mapa de detalle tileable | El detalle (8×) solo se nota en el macro |
| Rugosidad | Mapa de Substance con **huellas, zonas mates, microarañazos** | El canal más importante del plano 7 |
| Clearcoat | 1.0, rugosidad muy baja | Da la doble capa de reflejo del pulido |
| Vetas doradas | Máscara → metalness 1, color oro, emisión en la grieta | Misma máscara para pulido, grieta y fractura |
| Translucidez de vetas | Thickness / transmisión aproximada en la máscara | Solo en presets high |

**Variantes (post-lanzamiento):** obsidiana (`transmission` en bordes + `dispersion`), cristal (`transmission`, `ior`, `dispersion` para el irisado), oro cepillado (`anisotropy` + mapa de dirección de las estrías), hielo (transmisión + normal de escarcha + burbujas por *parallax* interno). El material es un único shader; cambiar de preset es cambiar datos, así cada material nuevo cuesta días, no semanas.

### 4.3 El pulido (plano 6)

- Shader TSL que interpola **dos conjuntos PBR** (bruto ↔ pulido) con una máscara animada:
  `mask = smoothstep(altura - borde, altura + borde, posición.y + ruido(posición) * amplitud)`
- El ruido en el frente de pulido evita una línea recta artificial; un leve **brillo emisivo en el frente** vende el gesto de "mano invisible".
- La geometría puede tener desplazamiento (poros) que se aplana con la misma máscara.

### 4.4 El macro (plano 7) — el 40 % del presupuesto de arte

- **Texturas 4K exclusivas** de este plano, cargadas en segundo plano durante los actos I–II y subidas a la GPU antes de llegar (ver 6.3).
- **Mapa de normales de detalle** + **parallax occlusion mapping** en la zona que recorre la cámara: los microarañazos ganan relieve real.
- **Linterna del cursor:** una luz puntual (o un *spot* con cookie de softbox) que sigue al ratón con inercia; los reflejos del clearcoat se desplazan en tiempo real. Es la interacción que la gente graba.
- **Profundidad de campo** física (bokeh) con distancia focal animada por la timeline.
- **Polvo:** 50–200 partículas instanciadas con DOF propio; la mota que "se posa" es una animación precalculada.
- **Reflejo del softbox deformado:** sale gratis si el HDRI de estudio es bueno.
- **Prueba de fuego (Fase 2):** un render fijo de este plano en Blender Cycles. Si la versión WebGL no se acerca a ese render, el resto del proyecto no vale la pena.

### 4.5 Grieta y fractura (planos 9–10)

- **Grieta:** máscara en el shader que sigue las **vetas** (se reaprovecha la máscara del material) con emisión cálida HDR → el bloom la convierte en luz que "sale de dentro".
- **Fractura pre-simulada:** Cell Fracture en Blender (o Voronoi Fracture en Houdini, mejor control de interiores) → ~300 fragmentos con **dos materiales**: cara exterior (mármol) y cara interior (piedra rugosa gris).
- **Export recomendado:** cada fragmento como malla independiente con **pistas de transformación** (posición + rotación) en una animación glTF. Es más ligero y exacto que vertex animation textures para piezas rígidas. El scroll controla `mixer.setTime`, así la fractura es perfectamente reversible.
- **Draw calls:** fusionar los 300 fragmentos en un `BatchedMesh` o usar instanciado con matrices desde una textura de animación para mantener 1–2 draw calls.
- **Logo dorado:** malla con el mismo material de vetas (coherencia material, como pide el storyboard). Hay que modelarlo con biselado real para que capture reflejos.
- **Aberración cromática** solo en este plano, como pide el storyboard.

### 4.6 Partículas (planos 1–4 y bucle)

- **Compute shader TSL** con buffers de posición y velocidad (`instancedArray`), 200k en high, 50k en móvil.
- Movimiento base: **curl noise** (polvo en un rayo de luz, sin divergencia, parece humo real).
- **Plano 3 (división):** el número de partículas visibles crece con el scroll (`drawCount` o alfa por índice).
- **Plano 4 (gravedad):** fuerza en espiral hacia el centro; su intensidad es el `localProgress`. Retroceder = dispersar.
- **Plano 5 (compactación):** posiciones objetivo muestreadas de la superficie del Monolito (`MeshSurfaceSampler` o point cloud exportado de Houdini). Las partículas se interpolan hacia ellas y luego hace *crossfade* con la malla real.
- **Cursor como mano en el humo:** fuerza repulsiva con radio, en el compute.
- **Haz volumétrico:** cono con shader de *raymarching* barato y ruido 3D animado, o *god rays* en post-procesado. No hace falta volumetría real.
- **Color por velocidad y brillo:** como Igloo; las partículas rápidas emiten más y el bloom hace el resto.

### 4.7 Plano 8 — suelo reflectante

- Reflexión planar (`ReflectorNode` en TSL) a **media resolución** con desenfoque por rugosidad y desvanecimiento por distancia. Es barato porque solo refleja un objeto.
- Interacción de arrastrar para girar: rotación con inercia y muelle de retorno a la orientación de la timeline al volver a hacer scroll.

### 4.8 Epílogo (plano 11)

- Rapier con los 300 fragmentos como **cuerpos convexos**, gravedad cero, amortiguación alta.
- El cursor empuja con un cuerpo cinemático invisible.
- Física en un **Web Worker** si el hilo principal se satura.
- Móvil: sin física; deriva animada + reacción simple al toque.

### 4.9 Post-procesado (orden de la cadena)

1. Escena con **MRT** (color + emisión) → **bloom selectivo** solo con lo emisivo (punto de luz, vetas, grieta, núcleo).
2. **DOF** (solo activo en plano 7 y algo en el 10).
3. **Aberración cromática** (solo fractura, en los bordes).
4. **Tone mapping AgX**.
5. **Grano de película animado** (siempre; sobre `#050505` se ve) + **viñeta**.
6. **Antialiasing:** SMAA o TRAA; con mucho detalle de alta frecuencia en el mármol, el temporal evita el parpadeo de los microarañazos.

### 4.10 Texto

- Texto **en WebGL con SDF/MSDF** (`troika-three-text` o atlas MSDF propio), como en Igloo: aparición letra a letra y glitch sin recalcular estilos del DOM.
- Una sola familia sans fina o mono. El email del epílogo existe **también** como enlace HTML real y accesible (teclado y lectores de pantalla), visualmente oculto tras el texto WebGL.

---

## 5. Diseño sonoro técnico

**El problema:** el audio debe pararse, sostenerse y **retroceder** con el scroll. Un reproductor normal no hace esto.

### 5.1 Arquitectura en Web Audio API

| Capa | Implementación |
|---|---|
| **Drone base** | 4 bucles (uno por acto) siempre en reproducción; el scroll mueve el `gain` de cada uno (*crossfade* por rango) |
| **Materia** | One-shots disparados al cruzar umbrales de la timeline **en ambas direcciones** (con versión invertida del buffer pre-generada para el retroceso) |
| **Tono** | Oscilador o sampler cuyo número de armónicos/filtro sube con el progreso: nace en el plano 2 y acaba en el acorde del plano 10 |
| **Interacción** | Sonidos granulares cortos, volumen muy bajo, con limitador de frecuencia de disparo |
| **Silencios** | Planos 7 y 8 como automatización de `gain` maestro, no como "falta de audio" |

- Si el usuario se detiene: los bucles siguen (el sonido "se sostiene"); los one-shots no se repiten.
- Reproducción inversa real: `AudioBuffer` invertido en memoria al cargar (es barato).
- El clic en **«Entrar»** crea/reanuda el `AudioContext` (desbloqueo obligatorio del navegador).
- Botón de silencio siempre visible; preferencia guardada en `localStorage`.
- Formatos: **OGG Opus** + **M4A/AAC** (Safari), 2–3 MB en total; drones en mono donde sea posible.

### 5.2 Programas de audio

Reaper o Ableton Live para la composición; iZotope RX para limpieza; grabación Foley propia (piedra, cristal, arena) para que no suene a librería. El diseñador sonoro trabaja **sobre el animatic de 90 s** desde la Fase 1.

---

## 6. Rendimiento: cómo no bajar de FPS

### 6.1 Presupuestos

| Métrica | Portátil medio | Móvil gama media |
|---|---|---|
| FPS objetivo | 60 | 30 estables |
| Tiempo de frame | ≤ 16,6 ms | ≤ 33 ms |
| Draw calls | < 100 | < 50 |
| Triángulos en pantalla | < 1,5 M | < 400 k |
| Memoria de texturas GPU | < 400 MB | < 150 MB |
| Carga inicial | < 5 MB | < 3 MB |
| Total descargado | < 25 MB | < 12 MB |

### 6.2 Niveles de calidad (`Quality.ts`)

Detección inicial con `detect-gpu` + **medición real** durante el plano 1 (que es negro y barato: ideal para hacer un *benchmark* de 2 s sin que el usuario lo note).

| Nivel | Partículas | DPR | DOF | Reflejo suelo | Texturas macro | Física |
|---|---|---|---|---|---|---|
| **high** | 200k | hasta 2 | Bokeh | Media res. | 4K | Rapier |
| **medium** | 100k | 1,5 | Gaussiano | 1/4 res. | 2K | Rapier simplificado |
| **low (móvil)** | 50k | 1–1,25 | Sin DOF / vídeo | Falso (env) | 2K | Animación |
| **static** | — | — | — | — | — | Reduced motion |

- **DPR adaptativo en caliente:** si la media de los últimos 60 frames baja del objetivo, se reduce la resolución interna un escalón; si sobra margen, se sube. Es invisible y es lo que hacen todas las webs premiadas.

### 6.3 Evitar los tirones (la causa número 1 de "bajadas")

1. **Precompilar shaders** con `renderer.compileAsync(scene, camera)` durante la carga y durante el vacío del acto I. Un shader que se compila al aparecer = tirón de 100–500 ms.
2. **Subir texturas a la GPU por adelantado** (`renderer.initTexture`) y de una en una por frame, no todas a la vez.
3. **Carga por actos:** actos I–II en la carga inicial; actos III y epílogo durante el acto I (aprovechando el vacío, como dice el storyboard).
4. **Cero asignaciones en el bucle:** reutilizar `Vector3`, `Matrix4` y arrays; nada de `new` dentro de `update()` (evita pausas del recolector de basura).
5. **Un solo bucle** (`renderer.setAnimationLoop`), pausado cuando la pestaña está oculta.
6. **Frustum y visibilidad por plano:** cada escena solo se renderiza dentro de su rango de la timeline.
7. **Geometría:** meshopt (decodificación más rápida que Draco) + cuantización; LOD del Monolito (alto solo en el macro).
8. **Texturas KTX2:** UASTC para normales y el macro (calidad), ETC1S para el resto (tamaño). Mipmaps siempre.

### 6.4 Móvil

- 50k partículas, sin DOF en tiempo real.
- **Plano 7:** primero intentar una versión simplificada en tiempo real (normal de detalle sin POM, linterna con inclinación). Solo si no llega a 30 fps, vídeo prerenderizado corto (H.265/VP9, < 3 MB) con un *crossfade* invisible desde y hacia la escena real.
- Cursor → `DeviceOrientation` (pedir permiso en iOS dentro del clic de «Entrar») y toque.
- Probar en dispositivos reales, no en el emulador.

### 6.5 Dispositivos de QA mínimos

iPhone de hace 2–3 generaciones (Safari), Android de gama media (Chrome), MacBook Air de chip M base, portátil Windows con gráfica integrada Intel, sobremesa con GPU dedicada. Navegadores: Chrome, Safari, Firefox, Edge.

---

## 7. Accesibilidad y SEO

- `prefers-reduced-motion` → versión **estática**: render del Monolito final + logo + contacto (imagen de alta calidad generada desde la propia escena).
- Sin WebGL/WebGPU disponible → la misma versión estática.
- Email y enlaces como HTML real, enfocables con teclado, con `aria-label`.
- `<title>`, meta description, Open Graph con una imagen del plano 7 (lo que se comparte en redes es el plano 7).
- Contraste del texto gris claro sobre `#050505` comprobado.

---

## 8. Equipo y competencias

| Rol | Competencias clave | Programas |
|---|---|---|
| **Technical artist / creative developer** (líder) | Three.js, TSL/GLSL, matemáticas de shaders, optimización de GPU, timeline de scroll | VS Code, Vite, Spector.js, Blender |
| **3D artist / lookdev** | Materiales PBR, fotogrametría, horneado, iluminación de producto, fractura | Blender, Substance Painter/Designer/Sampler, Houdini |
| **Diseñador sonoro** | Foley, diseño de drones, mezcla interactiva, entrega por capas | Reaper/Ableton, iZotope RX |
| **Director de arte** (puede ser el mismo estudio) | Ritmo, encuadres, referencia de fotografía de producto | Figma, Blender (animatic) |

**Competencias que marcan la diferencia y conviene reforzar:**
- Shaders y ruido: *The Book of Shaders*, artículos de Inigo Quilez (SDF, ruido, *raymarching*).
- Three.js: *Three.js Journey* (Bruno Simon), ejemplos oficiales de `webgpu_*` y TSL, tutoriales de Codrops.
- Iluminación de producto: estudiar fotografía de relojería real (posición de softboxes, reflejos alargados).
- Fotogrametría y escaneo de materiales con luz polarizada.
- Casos de estudio de Awwwards: Igloo Inc (Abeto), Lusion, Active Theory, Immersive Garden.

---

## 9. Plan de producción técnico (ajustado al storyboard)

| Fase | Duración | Entregable técnico | Criterio para avanzar |
|---|---|---|---|
| **1. Animatic** | 1–2 sem. | Blockout en Blender con **cámara definitiva**, vídeo de 90 s, maqueta de audio | El ritmo funciona visto 10 veces seguidas |
| **2. Look dev** | 2–3 sem. | HDRI de estudio propio, material de mármol en Blender, **render Cycles del plano 7** | El render "deja sin palabras" |
| **3. Prototipo técnico** | 2 sem. | Planos 6 y 7 en el navegador, panel de tweaking, medición en móvil | ≥ 30 fps en Android gama media; **decisión WebGPU vs WebGL** |
| **4. Producción** | 4–6 sem. | Experiencia completa plano a plano, timeline maestra, audio integrado | Cada plano pasa su presupuesto de rendimiento |
| **5. Pulido** | 2 sem. | Niveles de calidad, móvil, reduced motion, QA en dispositivos, compresión final | Sin tirones en ningún dispositivo de QA |
| **6. Lanzamiento** | — | CDN, vídeos para redes (plano 7 + fractura), envío a Awwwards/FWA/CSSDA | — |

**Orden de construcción en la Fase 4** (de más riesgo a menos): 7 → 6 → 10 → 1–4 (partículas) → 8 → 9 → 11 → 0 → bucle.

### 9.1 Despliegue

- Hosting estático en **Vercel**, **Netlify** o **Cloudflare Pages**.
- Compresión **Brotli** de JS/JSON/BIN; los KTX2 y GLB ya van comprimidos.
- Cabeceras `Cache-Control: immutable` con nombres de archivo con hash.
- `<link rel="preload">` para el bundle principal y los assets del acto I.

---

## 10. Riesgos y mitigación

| Riesgo | Impacto | Mitigación |
|---|---|---|
| El plano 7 no alcanza el realismo en tiempo real | Crítico | Fase 2 con render de referencia; si WebGL no llega, se reduce el recorrido de cámara y se aumenta la calidad de las texturas del encuadre |
| Tirones al entrar en planos nuevos | Alto | Precompilación de shaders y subida escalonada de texturas (6.3) |
| Partículas lentas en móvil | Medio | 50k, compute en WebGPU o GPGPU en fallback, tamaño de punto reducido |
| Audio desincronizado al hacer scroll rápido | Medio | Límite de velocidad del scroll + umbrales con histéresis |
| Cambios de API en TSL entre versiones | Medio | Versión de Three.js **fijada** durante todo el proyecto |
| Peso total excesivo | Medio | Presupuestos de 6.1 revisados en cada build (script que falla si se superan) |
| Safari iOS (memoria limitada) | Alto | Texturas 2K máximo en móvil, liberar (`dispose`) las de planos ya pasados |

---

## 11. Recomendaciones a las preguntas abiertas

- **Material de lanzamiento:** mármol negro es la opción más segura para el hiperrealismo porque sus reflejos de softbox son muy legibles y la imperfección (huellas, polvo) se nota. El cristal, en cambio, es el más difícil de hacer creíble en tiempo real; mejor dejarlo para una actualización.
- **Diseño sonoro:** externo y especializado en audio interactivo, contratado en la Fase 1. El reto técnico no es componer, es entregar capas preparadas para mezclarse en el navegador.
- **Logo en 3D dorado:** probarlo en la Fase 2 con el material real. Los logos con trazos muy finos pierden lectura con reflejos metálicos; puede necesitar más grosor y biselado.

---

## 12. Checklist de arranque (semana 1)

- [ ] Fijar versión de Three.js y crear el proyecto Vite + TS.
- [ ] `Renderer.ts` con `WebGPURenderer`, fallback, AgX y DPR adaptativo.
- [ ] `Timeline.ts` + `ScrollController.ts` con Lenis y límite de velocidad.
- [ ] Panel Tweakpane + stats-gl + atajo para saltar a cualquier plano.
- [ ] Pipeline de assets: script `gltf-transform` (meshopt + KTX2) en `npm run assets`.
- [ ] Blockout del animatic en Blender con cámara exportable a glTF.
- [ ] Brief al diseñador sonoro con el animatic.
- [ ] Comprar/escanear la referencia de mármol negro.


---

# 13. Dirección artística visual — guía inequívoca para implementación

> Este bloque amplía el plan técnico. No reemplaza decisiones ni escenas del storyboard. Su objetivo es fijar un lenguaje visual para que diseño, modelado, shaders, cámara e implementación web converjan. Las imágenes de referencia deben tratarse como moodboard, nunca como assets finales.

## 13.1 ADN visual global

**Sensación:** una instalación artística cinematográfica, minimalista, solemne, misteriosa y táctil. La escala debe oscilar entre lo microscópico (polvo, poro, arañazo) y lo monumental (monolito aislado en un vacío). Nada debe parecer un videojuego sci-fi, una interfaz tecnológica, un producto plástico ni una demo de partículas.

- **Fondo:** negro carbón `#050505`; evitar negro RGB puro en todos los píxeles para conservar detalle en sombras.
- **Paleta:** negro mineral, gris grafito, blanco frío en reflejos, oro cálido muy localizado en vetas y grietas. El oro nunca debe dominar el encuadre.
- **Contraste:** grandes zonas de oscuridad y pocos reflejos intensos cuidadosamente colocados.
- **Composición:** objeto centrado o ligeramente descentrado; amplio espacio negativo; cámara lenta y movimientos deliberados.
- **Realismo:** imperfecciones físicas a diferentes escalas, microvariación de roughness, marcas no uniformes, bordes ligeramente imperfectos, polvo y reflejos coherentes con la geometría.
- **Evitar:** neón, colores arcoíris, HUD, rejillas, estética cyberpunk, glow indiscriminado, partículas con aspecto de estrellas, geometría excesivamente perfecta, superficies negras sin información especular.
- **Post:** bloom selectivo y sutil, grano fino, viñeta apenas perceptible, altas luces sin clipping, tone mapping AgX.

## 13.2 Referencias visuales por familias

Estas familias describen las referencias que el equipo debe reunir. En cada caso, buscar fotografía real, renders de producto o scans PBR; no usar referencias genéricas de fantasía.

### A. Vacío, polvo y luz

**Buscar:** fotografía de polvo suspendido en un haz de luz dentro de un estudio oscuro; volumetría suave; partículas finas; fondo negro con gradación casi imperceptible.

**Prompt de referencia visual:**
> Cinematic macro photography in a pitch-black studio, a single narrow volumetric shaft of cold white light revealing sparse floating dust, deep negative space, barely visible atmospheric haze, realistic suspended particles at multiple depths, subtle film grain, extremely restrained highlights, physically plausible optics, premium art installation, no text, no stars, no neon, no sci-fi UI.

**Implementación 3D:** partículas de tamaños variados, distribución irregular y profundidad real; evitar puntos uniformes. La densidad y el brillo evolucionan lentamente. El haz no debe verse como un cono sólido.

### B. Monolito de mármol negro

**Buscar:** bloques de mármol Nero Marquina, obsidiana y piedra negra pulida fotografiados en estudio; vetas finas y discontinuas; reflejos rectangulares de softbox.

**Prompt de referencia visual:**
> Ultra-photorealistic black marble monolith, monumental vertical slab floating in a pure dark studio, scanned Nero Marquina-like stone with irregular thin mineral veins, imperfect edges, subtle pores and tiny chips, three elongated rectangular softbox reflections, controlled glossy clearcoat, dramatic product photography, physically accurate scale and reflection, no pedestal, no text, no colored lighting.

**Modelado:** bloque con proporciones verticales elegantes, bevel real muy pequeño pero visible en reflejos, microchaflanes irregulares; no usar una caja perfectamente afilada. Preparar LOD.

### C. Mármol macro / plano 7

**Buscar:** macrofotografía de piedra pulida con huellas, microarañazos, polvo atrapado, zonas de polish desigual y vetas minerales.

**Prompt de referencia visual:**
> Extreme macro lens photograph of polished black marble, near-black mineral surface with subtle charcoal variation, fine realistic scratches, faint fingerprints, isolated dust grains, tiny pits, delicate irregular gold mineral veins embedded below the surface, long softbox reflection sliding across the polished clearcoat, shallow depth of field, physically accurate microtexture, no glitter, no ornamental pattern, no artificial glow.

**Escala de detalle:** combinar microdetalle tileable con una textura macro exclusiva. Los arañazos no deben repetirse en mosaico evidente. La veta dorada debe parecer mineral incrustado, no una línea pintada encima.

### D. Veta dorada y grieta interior

**Buscar:** fotografía de mineral metálico dentro de una fractura de piedra; oro envejecido, no cromado amarillo.

**Prompt de referencia visual:**
> Close-up of a hairline fracture in black stone revealing a restrained warm gold mineral seam from within, rough broken edges, tiny internal facets, subtle amber emission only deep inside the crack, realistic dark stone surface, cinematic contrast, no lava, no neon, no oversized glow.

**Shader:** máscara compartida con las vetas del material. Emisión HDR contenida; la luz se percibe en la grieta, no como una banda amarilla plana.

### E. Fractura y fragmentos

**Buscar:** fragmentos de piedra negra de tamaños desiguales suspendidos en cámara lenta, caras exteriores pulidas y caras interiores rugosas; composición legible sobre fondo oscuro.

**Prompt de referencia visual:**
> Photorealistic black marble monolith captured at the instant of a slow controlled fracture, approximately three hundred irregular stone shards suspended in darkness, polished black outer faces and rough charcoal inner fracture faces, a thin warm gold fissure at the center, realistic weight and scale, cinematic frozen motion, sparse dust, no explosion fireball, no debris cloud obscuring the subject.

**Reglas:** fragmentos con variación real de forma y tamaño; las caras internas deben contrastar en roughness y color; el movimiento es coreografiado, reversible y nunca caótico.

### F. Logo dorado

**Buscar:** fotografía de letras/insignia de metal dorado macizo con bisel fino sobre fondo negro, reflejos largos, acabado satinado y zonas pulidas.

**Prompt de referencia visual:**
> Minimal sculptural gold emblem, physically modeled thick strokes with beveled edges, brushed gold mixed with polished highlights, isolated against black, dramatic studio strip reflections, premium object photography, perfectly readable silhouette, no extra typography, no decorative frame.

**Modelado:** el logo debe tener grosor y bevel real. Evitar trazos demasiado finos que desaparezcan con el reflejo. Validar primero en silueta y después en material metálico.

## 13.3 Shot guide: intención visual por plano

> Los números de plano siguen la estructura citada en el plan. Si el storyboard original define encuadres o duración más precisos, esos datos prevalecen. Esta guía describe el look objetivo, no inventa cambios de narrativa.

| Plano | Intención visual / composición | Cámara y luz | Material / movimiento |
|---|---|---|---|
| **0 — Entrada** | Negro casi absoluto; permitir que el ojo se adapte. | Cámara inmóvil; no mostrar elementos antes de tiempo. | Grano mínimo y transición imperceptible al plano 1. |
| **1 — Vacío** | Espacio profundo, sin horizonte ni suelo visible. | Negro carbón, luz casi ausente. | Atmósfera mínima, partículas apenas legibles. |
| **2 — Primer nacimiento** | Un punto/elemento de luz emerge de la oscuridad. | Contraluz delicado, sin bloom fuerte. | Partículas empiezan a responder y a adquirir presencia. |
| **3 — División** | La materia se separa y revela volumen y escala. | Mantener el foco en la silueta; cámara lenta. | Aumenta el número de partículas; distribución orgánica. |
| **4 — Gravedad / convergencia** | La dispersión se convierte en movimiento centrípeto. | Cámara acompaña con desplazamiento muy sutil. | Curl-noise y atracción hacia el núcleo, sin remolino de videojuego. |
| **5 — Formación del monolito** | Partículas convergen en una silueta vertical, limpia y monumental. | Encuadre de producto; reflejo de borde para separar del fondo. | Crossfade de nube/point cloud a geometría real. |
| **6 — Pulido** | El espectador observa el cambio de materia bruta a pulida. | Luz rasante que recorre la superficie. | Frontera de pulido irregular y orgánica; no una división recta. |
| **7 — Macro** | La cámara entra en el territorio de microdetalle; el material llena el encuadre. | Lente macro, foco selectivo, softbox largo que se desplaza. | Huellas, polvo, arañazos, clearcoat y parallax moderado. |
| **8 — Reflejo / contemplación** | Monolito y reflejo crean una composición simétrica y silenciosa. | Cámara estable; reflejo de suelo suave. | Rugosidad y fading del reflejo; interacción de giro con retorno elástico. |
| **9 — Grieta** | Una veta se vuelve una fisura que revela luz interior. | Contraste dramático; no iluminar todo el objeto. | Emisión cálida y localizada, bloom selectivo. |
| **10 — Fractura** | El monolito se rompe en fragmentos reconocibles; logo emerge como foco. | Cámara y fragmentos coreografiados; aberración solo en bordes. | Exterior pulido/interior rugoso; movimiento reversible desde scroll. |
| **11 — Epílogo** | Los fragmentos se dispersan y dejan un cierre limpio y contemplativo. | Reducir energía visual; sostener el negro. | Deriva física suave; conservar salida accesible y CTA real. |

## 13.4 Biblioteca de cámaras y ópticas

Usar estas pautas como valores iniciales para animatic; ajustar en Blender y exportar la cámara final a glTF.

- **Establecimiento / monolito:** 50–85 mm equivalente; perspectiva contenida; evitar gran angular que deforme el bloque.
- **Macro:** 90–120 mm macro equivalente; foco muy selectivo, pero no tan corto que la veta pierda contexto.
- **Fractura:** 35–50 mm equivalente; mantener la silueta y el logo legibles.
- **Movimiento:** dolly lento, orbit pequeño y easing largo; nunca cámara nerviosa.
- **DOF:** motivado por la escala macro; no aplicar desenfoque excesivo al monolito completo.
- **Scroll:** la cámara debe poder volver exactamente al mismo estado al invertir el progreso.

## 13.5 Materiales: especificación de arte

| Material | Base / color | Roughness objetivo (rango inicial) | Detalle imprescindible |
|---|---|---|---|
| Mármol negro pulido | Negro mineral con variación grafito | 0.08–0.22 | Vetas, microarañazos, huellas, clearcoat |
| Piedra bruta | Carbón / gris oscuro | 0.55–0.85 | Poros, granulado, fractura no uniforme |
| Cara interior de fragmentos | Gris carbón | 0.65–0.9 | Ruptura áspera, polvo y aristas |
| Oro | Oro cálido, sin amarillo saturado | 0.18–0.35 | Bisel real, anisotropía sutil si procede |
| Polvo | Gris neutro, casi transparente | — | Tamaños y opacidad variados; evitar sprites obvios |

Estos valores son puntos de partida, no valores rígidos. Ajustar bajo el HDRI y la cámara aprobados; no juzgar un material sin sus reflejos de estudio.

## 13.6 Setup de iluminación reproducible

Crear un rig de estudio que se mantenga como referencia de todos los planos del monolito:

1. **Key softbox:** rectángulo grande, alto y lateral, define el reflejo principal.
2. **Fill softbox:** intensidad baja; revela sombra sin lavar el negro.
3. **Rim strip:** tira estrecha detrás/lateral para separar el borde del fondo.
4. **Negative fill:** mantener zonas negras y controlar rebotes.
5. **HDRI:** render equirectangular propio; no sustituirlo por HDRI genérico en el look final.
6. **Macro:** mover/reflejar softbox para que recorra la superficie, no mover luces sin intención.

Documentar las posiciones, tamaños, intensidades y exposición en Blender. El mismo setup debe poder reconstruirse y compararse con el render de referencia.

## 13.7 Checklist de aprobación visual por plano

Antes de implementar un plano, producir un still de Blender/Cycles y aprobar: composición, silueta, escala, luz, materiales, contraste, color, profundidad y lectura a tamaño de pantalla. No empezar a optimizar un look que aún no está aprobado.

- [ ] Se entiende el sujeto en una captura fija.
- [ ] Los negros conservan detalle y no se convierten en gris lavado.
- [ ] Reflejos y sombras responden a la geometría real.
- [ ] El oro es mineral/metálico y no amarillo plástico.
- [ ] El bloom está reservado a fuentes/emisión relevantes.
- [ ] El detalle macro tiene escala plausible y no parece textura repetida.
- [ ] El plano funciona sin texto explicativo.
- [ ] La versión web se compara lado a lado con el render de Cycles.
- [ ] El scroll inverso reconstruye exactamente la misma composición.

## 13.8 Prompts de generación de concept art (usar como imágenes guía)

Generar una imagen por prompt; mantener la misma estética, material, exposición y paleta entre imágenes. Las imágenes generadas son referencias de dirección artística y no deben incorporarse como fondo/vídeo final salvo aprobación explícita.

**Concept 01 — El vacío**

> Wide cinematic frame, absolute charcoal-black void, sparse fine dust drifting through one narrow white volumetric beam, subtle atmospheric depth, extremely minimal, realistic photographic exposure, premium contemporary art installation, delicate film grain, no text, no interface, no stars, no neon.

**Concept 02 — El monolito**

> Tall monumental black marble monolith in a dark seamless studio, irregular natural stone edges, subtle charcoal variation, thin mineral veins, three elongated softbox reflections, physically accurate polished clearcoat, restrained luxury product photography, centered with generous negative space, no pedestal, no text.

**Concept 03 — El macro**

> Extreme macro photograph of black polished marble, believable fine scratches and fingerprint smudges, tiny dust, faint pits, delicate embedded gold veins, softbox reflection grazing diagonally across surface, shallow depth of field, photoreal material study, no glitter, no graphic pattern, no text.

**Concept 04 — La grieta**

> Close-up of black stone with a narrow branching fracture, rough edges and a dim warm gold glow deep inside the crack, mineral veins, dark studio, realistic exposure, subtle bloom, tactile stone, no lava, no fire, no neon, no text.

**Concept 05 — La fractura**

> Black marble monolith suspended at the moment of controlled disintegration, hundreds of irregular shards with polished black outer faces and rough charcoal inner faces, central restrained golden seam, slow-motion cinematic composition, sparse dust, deep black background, physically plausible fragments, no explosion, no text.

**Concept 06 — El logo**

> Sculptural gold emblem with substantial thickness and clean beveled edges, premium brushed and polished metal, elongated studio strip reflections, isolated on deep black, minimal product photography, no extra words, no frame.

## 13.9 Entregables visuales que Claude Code debe respetar

Claude Code debe tratar la carpeta de referencias como contrato visual y consultar los stills antes de cambiar geometría, shader, cámara o composición. Si no existe un asset aprobado, crear un placeholder técnico y documentar qué falta; no inventar un look nuevo.

Estructura sugerida:

```text
art-direction/
├── README.md                 # reglas globales de look
├── references/               # imágenes aprobadas, moodboard y scans
├── shots/
│   ├── shot-00-entry/       # still aprobado + notas de cámara
│   ├── shot-01-void/
│   ├── shot-02-birth/
│   ├── shot-03-split/
│   ├── shot-04-gravity/
│   ├── shot-05-monolith/
│   ├── shot-06-polish/
│   ├── shot-07-macro/
│   ├── shot-08-reflection/
│   ├── shot-09-crack/
│   ├── shot-10-fracture/
│   └── shot-11-epilogue/
└── materials/
    ├── black-marble/
    ├── raw-stone/
    ├── gold/
    └── dust/
```

## 13.10 Instrucción maestra para Claude Code

> Implementa Génesis como una experiencia 3D cinematográfica, no como una landing convencional. Antes de codificar un plano, lee su descripción y revisa sus referencias visuales. Respeta la paleta negra/grafito, oro mineral localizado, espacio negativo, reflejos de softbox y movimiento lento. Prioriza la fidelidad al encuadre y material aprobado sobre añadir efectos. No inventes escenas, textos, transiciones ni elementos decorativos. Toda animación debe ser determinista y reversible mediante `progress`; al mismo valor de progreso, cámara, geometría, materiales, partículas y audio deben reproducir el mismo estado. Mantén el render de referencia de Blender como criterio visual y verifica el resultado en capturas comparables. Si falta una referencia, pregunta o deja un placeholder explícito: no improvises una nueva dirección artística.

---

# 14. Entrega de referencia visual pendiente (para dirección de arte)

Para cerrar la dirección artística al nivel de replicación, reunir y aprobar antes de producción: **(1)** render del monolito completo, **(2)** macro de mármol con reflejo de softbox, **(3)** primer plano de grieta dorada, **(4)** fractura con caras internas visibles, **(5)** partículas en el haz de luz, **(6)** logo metálico. Cada imagen debe tener encuadre, cámara, exposición y paleta definidos. Este plan incluye prompts para producir esos concept frames, pero no sustituye los renders finales ni el storyboard original.
