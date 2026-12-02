# Fase 1 · Montaña

## Qué cambia

- **Forma (`tools/terrain/generate.mjs`)**: la montaña ya no sale de un perfil radial. Sale de un esqueleto de aristas: cuatro aristas principales desiguales (una con segunda cumbre, otra con antecima, la del hombro a 1.280 m) y cuatro espolones, como polilíneas 3D con la cresta dentada. De cada arista cuelga una ladera con perfil propio a cada lado; la envolvente da un horn con circos entre aristas. Un cuerpo piramidal de perfil cóncavo llena los circos, con una inclinación distinta por cara (gran pared, cara del glaciar colgante). La cima está descentrada.
- **Erosión**: erosión fluvial por potencia de corriente antes de las gotas (encaminamiento D8 con elección aleatoria ponderada para no alinear los cauces con la rejilla), en el campo completo y, más fina, en la zona central. Las paredes llevan acanaladuras en abanico desde la cima.
- **Filo de las aristas**: la zona central recupera a 2,4 m lo que la forma analítica tiene por debajo de la celda de 11,7 m.
- **Nieve simulada**: manto con espesor por altitud, que no se sostiene en paredes, se barre de lo convexo y baja en aludes hasta el ángulo de reposo. Sale como máscara (`*_masks_*.ktx2`, canal R; el G lleva el caudal acumulado) y el material la usa en lugar del reparto por ruido.
- **Mallas (`mesh.mjs`)**: LOD0 pasa de 400.000 a 1.000.000 de triángulos (error máximo 0,69 m). En las paredes de más de ~50° los vértices se desplazan en horizontal siguiendo estratos y bloques.
- **Horneado (`bake.mjs`)**: prefiltro de las normales de ≈ 9 m a ≈ 3,5 m; oclusión hasta ≈ 1,5 km.
- **Cámara (`SpiralPath.ts`)**: más distancia y mirada más alta entre el 42 % y el 53 % del recorrido; la cima queda en cuadro en todo el descenso (`tools/verify/framing.js`).
- **Bosque**: el límite del arbolado baja de 1.250 m a 950 m.

## Alternativa B (Blender)

Prueba hecha por el MCP sobre la misma zona central (rejilla de 1.024², 1,05 M de vértices): desplazamiento a lo largo de la normal con ruido Voronoi (±35 m) y de nubes (±11 m), limitado a las paredes. Resultado: la silueta apenas cambia a la distancia de la cámara y las paredes pierden las acanaladuras y quedan abullonadas. Se queda la alternativa A. Imágenes en `media/fase1/blender_*.png`.

Blender por script no aporta control artístico que el generador no tenga; lo aportaría un esculpido a mano.

## Medidas (Edge, Intel Arc 130V, 1280×720, WebGPU, perfil alto)

| | Antes | Después |
|---|---|---|
| Tiempo por frame | 7,9–11,2 ms | 9,7–12,0 ms |
| Triángulos en escena | 1,06 M | 1,69 M |
| Geometría en GPU | 17,3 MB | 32,0 MB |
| Texturas en GPU | 80,0 MB | 80,0 MB |
| Errores de consola | 0 | 0 |
| Peso total, perfil alto | 18,9 MB | 26,6 MB (límite 25) |

El perfil alto se pasa 1,6 MB del presupuesto de peso: `hero_maps_4096.ktx2` sube de 11,7 a 14,4 MB porque las normales llevan más detalle. Se corrige en la fase de optimización.

## Pendiente dentro de la montaña

- Las paredes muy verticales siguen mostrando el estirado propio de un mapa de alturas vistas de cerca.
- El borde del manto de nieve en las caras es todavía de manchas; el material de la Fase 2 lo rehace.
