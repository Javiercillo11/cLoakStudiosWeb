# Simbionte interactivo — diseño de la experiencia web

Documento de diseño. **Todavía no hay código:** la implementación empieza en una fase que tendrás que aprobar.

Se apoya en:
- `GENESIS_PLAN_HIPERREALISMO_CLOAK.md`, secciones 3, 4 y 6;
- el organismo de Blender: `cloak_simbionte_organismo.blend` y `blender/organismo_simbionte.py`;
- el prompt «Interactive Organic Symbiote — Reactive Web Experience».

Objetivo: que el usuario sienta que el simbionte reacciona a él, no que lo controla.

---

## 1. Lo que enseña la referencia de movimiento

Fuente: el clip de Spider-Man 3, `2026-12-01 21-04-00.mp4`, de unos 10 s a 30 fps. Vi 18 fotogramas sueltos, no el clip completo.

Lo que cuenta es el comportamiento. No se reproducen ni el traje ni el personaje.

| Observación | Traducción a la web |
|---|---|
| El tejido no se rompe de golpe: se abre desde el centro, despacio y con elasticidad. | La cavidad crece con una respuesta amortiguada (unos 400–700 ms para el primer 70 %), nunca de forma instantánea. |
| Al abrirse quedan cientos de hilos finísimos tensados de un lado a otro de la abertura. | Capa de microfilamentos de borde a borde de la cavidad: se estiran, adelgazan (`r0·√(L0/L)`) y solo algunos se rompen. |
| Los hilos siguen unidos mientras pueden: la rotura es tardía y escalonada. | Cada hilo tiene su propio umbral de rotura, entre 2,2 y 4 veces su longitud de reposo. Se rompen de uno en uno, no todos a la vez. |
| La masa gruesa se mueve poco y lento; lo fino reacciona antes. | Rigidez y amortiguación por capa (tabla 4). |
| La superficie conserva el brillo húmedo durante toda la deformación. | Las normales se recalculan en el shader; nunca se aplana el material. |

Los tiempos son estimaciones a partir de fotogramas sueltos. Hay que afinarlos con el prototipo.

## 2. Stack y encaje en la web actual

- **Web:** `~/projects/cLoakStudiosWeb`. Es Astro 7 con three 0.187 y no hay que añadir otra librería de 3D.
- **Patrón a seguir:** `src/scripts/hero-scene.ts`.
  - Se carga con un import dinámico desde el componente.
  - Recibe las opciones `canvas`, `assets`, `reducedMotion` y `onProgress`.
  - Usa `Timer` de three.
  - Carga los recursos de Blender desde `public/`.
- **Archivos nuevos propuestos:**
  - `src/scripts/simbionte/`: escena, simulación y shaders;
  - `public/simbionte/organismo.json`: los datos de las curvas;
  - `public/simbionte/masa.glb`: la masa muscular con sus normales y una LOD.

## 3. Exportación desde Blender

No se exportan las mallas horneadas de los tubos. Se exportan **datos**:

- **Curvas:** para cada curva de las colecciones `Tendones`, `Venas`, `Microfilamentos` y `Gotas` (con los hilos de las gotas): capa, puntos de control, radio por punto y `seed`.
- **Membranas:** los pares de curvas a las que van ancladas y su rango de parámetro.
- **Masa:** `Musculo_masa` como GLB con Draco. Lleva un atributo por vértice con la distancia al eje de la espina y la posición en el arco (`u`), para la apertura y las ondas.

Lo genera un script nuevo, `blender/exportar_organismo.py`. Funciona con el modo seguro del MCP porque la exportación está permitida.

## 4. Capas y parámetros

Cada elemento tiene sus propios parámetros, con variación aleatoria pero determinista según su `seed`.

| Capa | Representación | Rigidez k | Amortiguación c | Retardo | Peso de reacción |
|---|---|---|---|---|---|
| Músculo (masa) | Malla con desplazamiento en el shader de vértices | 18 | 9 | 120–220 ms | 0,35 |
| Tendones | Tubos instanciados | 40 | 10 | 60–140 ms | 0,7 |
| Venas | Tubos instanciados finos | 70 | 12 | 30–90 ms | 0,5 |
| Membranas | Tiras trianguladas | 90 | 8 | 20–60 ms | 1,0 |
| Microfilamentos | Tubos instanciados | 120 | 9 | 0–40 ms | 1,0 |
| Gotas | Instancias | 60 | 6 | 40–120 ms | 0,8 |

Lo grueso es lento y lo fino es rápido. Hay un 10 % de zarcillos «curiosos»: a distancia media siguen al cursor y, de cerca, se retiran.

## 5. Arquitectura

**Simulación en CPU:** unos 600 puntos de control, todos en buffers de tipo `Float32Array`.

- Un muelle amortiguado por punto, con integración semi-implícita y paso fijo de 1/120 s. Así no hay vibración numérica.
- **Fuerza del cursor:**
  `f = dir · fuerza · smoothstep(R_peligro, R_deteccion, d)`
  - `d` se calcula en el espacio del organismo. El cursor se proyecta con raycasting sobre un plano que pasa por el centro del arco.
  - `fuerza` crece con el tiempo de exposición (la tensión acumulada `τ` sube unos 0,4 por segundo dentro de la zona y baja unos 0,25 por segundo fuera) y con la velocidad del cursor.
- **Personalidad:** la dirección de rechazo se tuerce con un ruido 2D lento, propio de cada elemento. Así no todos huyen en línea recta.
- **Anclajes:** los extremos anclados siguen a la masa con coordenadas `(u, θ)`, igual que en la Fase B.

**GPU:**

- **Tubos:** un `InstancedMesh` por capa. El shader de vértices lee los puntos de una `DataTexture` (que se actualiza cada fotograma) y construye la sección con radio variable. Cuando el tubo se estira, el radio adelgaza según `r0·√(L0/L)`.
- **Apertura del núcleo:**
  - Es una función de distancia del cursor deformada por ruido, de modo que la silueta es irregular y cambia con el tiempo.
  - Los vértices de la masa se desplazan hacia fuera de la cavidad, con el borde levantado y enrollado.
  - El radio de la cavidad sigue a la tensión `τ` con retardo.
- **Rotura de hilos:** con un umbral por hilo. Al romperse se aplica la retracción amortiguada de la Fase B:
  `f(τ) = 0,6·e^(−τ/0,06) + 0,4·e^(−τ/0,40)`
- **Reposo (idle):**
  - Respiración: un desplazamiento normal de baja frecuencia con la fase variando a lo largo de `u`.
  - Latido: una onda que recorre `u` cada 4–7 s.
  - Oscilación de los zarcillos: frecuencias de 0,15 a 0,6 Hz, distintas para cada elemento.
- **Material:**
  - `MeshPhysicalMaterial` con `clearcoat` 1 y `clearcoatRoughness` 0,02, `iridescence` muy baja y `transmission` solo en las membranas.
  - El color es el mismo morado de la C que en Blender.
  - Mapa de entorno con tarjetas de luz equivalentes a las del estudio de Blender.

**Invariante de Génesis:** el cursor nunca toca `progress`. La reacción se suma encima de la historia y no la adelanta ni la retrasa.

## 6. Secuencia con el cursor en el centro

1. **0–300 ms:** los microfilamentos y las membranas cercanas se apartan primero.
2. **300–900 ms:** la masa se abre, la cavidad crece y aparecen los hilos tensos de borde a borde.
3. **1–3 s quieto:** la tensión sigue creciendo, la cavidad se amplía y hay una pequeña contracción. Algunos hilos se rompen y se retraen; otros quedan suspendidos.
4. **El cursor sale:** el cierre es gradual, más lento que la apertura (de 1,2 a 2 s). Algunos zarcillos tardan más que otros y hay una última onda de relajación.

## 7. Rendimiento y accesibilidad

- Objetivo de 60 fps. Una llamada de dibujo por capa, unas 7 en total.
- La simulación se pausa con `visibilitychange` o cuando el lienzo sale de la pantalla (`IntersectionObserver`).
- **Móvil:** la mitad de microfilamentos, la LOD de la masa, el toque táctil funciona como cursor y la reacción se calma al levantar el dedo.
- **`prefers-reduced-motion`:** respiración mínima, sin apertura ni roturas. Solo un leve apartarse del cursor.

## 8. Criterios de aceptación (sección 15 del prompt)

El resultado se rechaza si:
- el simbionte se mueve como un bloque;
- los zarcillos van todos en la misma dirección;
- parece gelatina;
- vuelve a su sitio de forma mecánica;
- la geometría se rompe;
- o la reacción consiste en escalar el modelo.

## 9. Fases de implementación (pendientes de aprobación)

1. Script de exportación y JSON del organismo.
2. Prototipo aislado en una página de pruebas (`/lab/simbionte`), solo con el reposo.
3. Campo del cursor y muelles por capa.
4. Apertura del núcleo e hilos de borde a borde con rotura.
5. Integración en Génesis: escena de la C, `progress` del scroll y reducción de movimiento.
