# Fase 2: prototipo de geometría del simbionte

**Script:** `CLOAK_IMMERSIVE_PLAN/blender/fase2_prototipo.py`, que se ejecuta sobre el `.blend` de la Fase 1 para reutilizar sus materiales.
**Escena editable:** `cloak_simbionte_fase2_prototipo.blend`

## Arquitectura (cada grupo es un objeto, según el apartado 8 del plan)

| Objeto | Tipo | Curvas | Puntos | Qué es |
|---|---|---:|---:|---|
| Core | Malla | — | 40.962 vért. | Núcleo irregular con 4 lóbulos y un collar de entrada por cada haz |
| PrimaryBundles | Curves | 24 | 1.344 | Esqueleto de los 7 haces (3–4 fibras gruesas por haz) |
| SecondaryBundles | Curves | 120 | 5.280 | Relleno de los haces (el 25 % se deshilacha) |
| FineFibers | Curves | 456 | 16.416 | 220 en la capa exterior de los haces y 236 adheridas al núcleo en espiral hacia las entradas |
| MicroFibers | Curves | 400 | 5.600 | 250 de pelusa exploratoria y 150 puentes viscosos entre haces o ramas |
| Tendrils | Curves | 18 | 1.080 | 9 zarcillos que continúan el extremo de una rama, cada uno con una rama lateral |
| **Total fibras** | | **1.000** | **28.640** | (sin contar zarcillos) |

- **Haces:** 7. Cada haz se ramifica en 2 o 3 ramas entre el 48 % y el 68 % de su longitud. Al ramificarse, las fibras se reparten por sectores angulares y vuelven a abrirse en círculo alrededor de su rama.
- **Trenzado:** cada fibra gira de 0,35 a 0,75 vueltas a lo largo del haz, en sentido contrario en haces alternos. Así se entrelazan sin quedar paralelas.
- **Sin un tubo dominante:** el elemento más grueso es una fibra primaria de 13 mm de radio. Los haces son conjuntos de 30–60 fibras separadas, no tubos.

## Atributos por fibra (dominio CURVE, exportables a Three.js)

`id_fibra` (único), `tipo` (0 primaria, 1 secundaria, 2 fina, 3 micro, 4 zarcillo), `haz`, `rama`, `longitud`, `grosor`, `direccion`, `curvatura`, `rigidez`, `elasticidad`, `velocidad_respuesta`, `fase`, `indice_ramificacion` y `comportamiento` (0 adherida, 1 desplazable, 2 exploradora, 3 reactiva).

Por punto: `u` (0 en la raíz, 1 en la punta) y `radius`.

## Configuración sin regenerar

Cada objeto Curves lleva el modificador `Control` (grupo de nodos `Simbionte_Control`):
- **Densidad 0–1:** elimina fibras según un hash de `id_fibra`. La selección es estable y no reordena nada.
- **Modo_alambre y Radio_alambre:** fijan un radio fino para la vista de alambre.

En Blender 5.3 las entradas del modificador se leen y escriben así: `mod.properties.inputs.Socket_N.value`. Ya no se hace con `mod['Socket_N']`.

Los números de la generación (haces, fibras por tipo, radios, longitudes, puntos por fibra) son constantes al principio del script. Para escalar a 3.000, 5.000 o 10.000 en la Fase 3 basta con cambiar `OBJETIVO`.

## Entregables

| Archivo | Contenido |
|---|---|
| `fase2_render_frontal.png` | Render en Cycles, vista frontal |
| `fase2_render_lateral.png` | Render en Cycles, vista lateral |
| `fase2_render_macro.png` | Render en Cycles, macro de la entrada de un haz en el núcleo |
| `fase2_alambre_frontal.png` | Alambre: núcleo en malla y fibras con radio fijo |
| `fase2_distribucion_frontal.png` y `fase2_distribucion_lateral.png` | Distribución por tipo (gris núcleo, rojo primarias, naranja secundarias, cian finas, amarillo micro, verde zarcillos) |

## Limitaciones conocidas (para la Fase 3)

- Las fibras adheridas al núcleo convergen en las entradas formando una estrella, que en el macro se lee como «patas» sobre el núcleo. Haría falta más densidad y mayor variedad de orientación.
- En Workbench las curvas se dibujan como hebras finas sin radio, así que las capturas de distribución muestran la topología, no el grosor.
- La unión entre el extremo del haz y su zarcillo todavía se nota: el zarcillo parece un tubo liso enchufado al haz. Debería nacer de las propias fibras primarias que convergen.
- El zarcillo superior se sale del encuadre frontal.
- Las membranas (nivel 4) aún no existen; solo hay puentes. Según el plan llegan después.
