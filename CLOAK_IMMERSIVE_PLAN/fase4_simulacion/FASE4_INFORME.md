# Fase 4: simulación orgánica

**Script:** `CLOAK_IMMERSIVE_PLAN/blender/fase4_simulacion.py` (versión de 2.000 fibras, 8 haces).
**Escena en reposo:** `cloak_simbionte_fase4.blend`. La animación no queda guardada en el archivo: el modo seguro del MCP no permite handlers ni drivers, así que el script calcula y renderiza cada fotograma.

## Entregables

| Archivo | Contenido |
|---|---|
| `fase4_prueba_tension.mp4` | 5 s a 24 fps. Un estímulo se acerca, agarra la punta de una rama, tira y suelta. |
| `fase4_vida_reposo.mp4` | 3 s a 24 fps. Movimiento propio sin estímulo. |
| `fase4_tension_fotogramas_clave.png` | Fotogramas 0, 40, 58, 66, 74 y 119 de la prueba de tensión. |
| `frames_tension/`, `frames_vida/` | Secuencias PNG de 640×640. |

## Modelo de movimiento

Sin Houdini. Estado pequeño con muelles amortiguados y forma repartida por fórmulas cerradas, para que se pueda portar a Three.js: el estado va en CPU o en un compute shader y la forma en el vertex shader.

**Estado** (integración semi-implícita, 4 subpasos por fotograma):

| Variable | Qué es | Frecuencia ω | Amortiguación ζ |
|---|---|---|---|
| `E[haz][rama]` | Desplazamiento de la punta de cada rama | 9 | 0,28 |
| `D[haz]` | Desplazamiento del punto de ramificación | 6 | 0,32 |
| `C` | Desplazamiento global del núcleo | 4 | 0,50 |
| `q[fibra]` | Estado propio de cada fibra de haz | 5 + 14·velocidad_respuesta | 0,2 + 0,5·rigidez |
| `zm[zarcillo]` | Enroscado de cada zarcillo | 3,5 | 0,30 |

**Cadena de tensión** (cada nivel persigue un objetivo que depende del anterior):

1. Estímulo → rama: `E → 4·a·(S − punta)·exp(−(d/0,3)²)`.
2. Rama → haz: `D → 0,6·C + 0,45·ΣE`.
3. Haz → núcleo: `C → 0,35/√n · ΣD`.
4. Núcleo → resto de haces, por el término `0,6·C`, y a la superficie del núcleo con un peso gaussiano según el ángulo a cada raíz.

**Forma por punto** (sin estado):

- **Fibra de haz:** se contrae hacia el eje del haz y gira con la tensión; se desplaza con `raíz·(1−w1) + D·w1 + E·w2`; añade su retardo propio `(q − objetivo)·u²` y un ruido individual según su fase, elasticidad y rigidez.
- **Núcleo:** pulso regional (ruido más un latido con desfase por zona) y arrastre de los haces.
- **Microfilamentos:** siguen a su fibra de anclaje. Los puentes se estiran entre sus dos anclajes y adelgazan con `√(L0/L)`.
- **Zarcillos:** se reintegran cada fotograma con la curvatura distal modulada. Se estiran hacia el estímulo y se repliegan al soltarlo.
- **Onda peristáltica:** contracción que recorre cada haz con su propia frecuencia y fase.

**Respuesta diferenciada:** el 70 % de las fibras exploradoras se acerca al estímulo y el 30 % se aparta, con un alcance proporcional a su elasticidad.

## Medición de la transmisión de tensión

Pasada sin movimiento propio y con el estímulo agarrando una sola punta, para aislar la transmisión. El estímulo tira hasta el fotograma 56 y suelta entre el 58 y el 62.

| Nivel | Pico (m) | Fotograma del pico | Baja del 10 % del pico | Residuo final (m) |
|---|---:|---:|---:|---:|
| Punta de la rama | 0,292 | 56 | 74 | 0,0002 |
| Haz | 0,100 | 59 | 92 | 0,0004 |
| Raíz en el núcleo | 0,040 | 61 | 93 | 0,0002 |
| Núcleo | 0,021 | 68 | 99 | 0,0001 |
| Otros haces | 0,013 | 72 | 105 | 0,0001 |
| Desfase medio de las fibras | 0,049 | 65 | 93 | 0,0005 |

- **Transmisión con retardo:** el pico llega cada vez más tarde al alejarse del estímulo (fotogramas 56 → 59 → 61 → 68 → 72), unos 0,67 s de la punta a los haces vecinos.
- **Amortiguación:** la amplitud cae de 29 cm en la punta a 1,3 cm en los haces sin contacto.
- **Recuperación no instantánea:** la punta rebota (2,4 cm en el fotograma 66, 5,5 cm en el 70) y hay oscilación residual hasta el fotograma 90 aproximadamente.
- **Vuelta al reposo:** todos los niveles acaban por debajo de 1 mm.

## Limitaciones

- El movimiento en reposo es sutil a este encuadre; en el vídeo se aprecia sobre todo en los zarcillos y en las ramas.
- El organismo ocupa en torno al 70 % de la altura del cuadro, porque los zarcillos largos fuerzan un encuadre amplio. Falta un plano cercano del haz estirado.
- En la prueba de tensión el estímulo agarra una sola punta. El campo con caída por distancia sobre todas las puntas (hover) ya está en el código (`solo=None`), pero no se ha renderizado.
- Las fibras no colisionan entre sí; la contracción del haz es una escala hacia el eje.
- No se ha exportado geometría para Three.js. Los atributos por fibra están en el `.blend`; el modelo de movimiento necesita además, por punto, el eje del haz, la tangente y el parámetro a lo largo del haz, que ahora solo existen en el script.
- Sigue pendiente de la Fase 3: la superficie del núcleo parece pelo enmarañado en el plano macro y no hay renders finales a 10.000 fibras.
