# Génesis — dirección de arte (contrato visual)

Resumen operativo de `PLAN.md` §13. **Antes de tocar geometría, shader, cámara o
composición de un plano, consulta su carpeta en `shots/`.** Si no hay still
aprobado, se usa un placeholder técnico y se anota aquí qué falta: no se inventa
un look nuevo.

## Reglas globales
- Fondo `#050505` (nunca negro puro). Paleta: negro mineral, grafito, blanco frío en reflejos, oro cálido muy localizado.
- Grandes zonas de oscuridad, pocos reflejos intensos. Espacio negativo amplio, cámara lenta.
- Imperfección a varias escalas (poro, arañazo, huella, polvo).
- Prohibido: neón, arcoíris, HUD, rejillas, cyberpunk, glow indiscriminado, partículas tipo estrella.
- Post: bloom selectivo y sutil, grano fino, viñeta apenas perceptible, AgX, sin clipping.
- Todo es función de `progress`: mismo progreso → misma imagen, en ambas direcciones.

## Estado de los assets (qué es placeholder hoy)

| Pieza | Hoy en la web | Lo que falta para el look final |
|---|---|---|
| Cámara | Claves de blockout en `src/core/CameraRig.ts` | Animatic de Blender exportado a `public/assets/camera.glb` |
| HDRI de estudio | Softboxes procedurales + PMREM (`StudioEnvironment.ts`) | HDRI 2K/32 bits renderizado del rig de §13.6 |
| Mármol negro | Vetas, poros y arañazos por ruido (TSL) | Escaneo real 4K (albedo/normal/rugosidad) + máscara de vetas, en KTX2 |
| Monolito | Caja con bisel real | Modelo con microchaflanes irregulares + LOD |
| Point cloud plano 5 | Muestreo analítico de la caja | Point cloud exportado de Houdini/Blender |
| Fractura | ~300 piezas en rejilla con jitter | Cell Fracture / Voronoi pre-simulado como animación glTF |
| Logo dorado | Emblema en arco extruido con bisel | Logo real modelado con grosor y bisel (no hay vector del logo en el repo) |
| Texto | Ninguno (no se inventan textos) | Textos del storyboard → MSDF en WebGL |
| Audio | Drones sintéticos con la arquitectura final | Capas del diseñador sonoro (OGG Opus + M4A) |
| Epílogo | Deriva determinista + empuje del cursor | Rapier (cuerpos convexos) |

## Referencias pendientes (§14)
1. Render del monolito completo · 2. Macro de mármol con reflejo de softbox ·
3. Grieta dorada · 4. Fractura con caras internas · 5. Partículas en el haz ·
6. Logo metálico. Los prompts de concept art están en `PLAN.md` §13.8.
