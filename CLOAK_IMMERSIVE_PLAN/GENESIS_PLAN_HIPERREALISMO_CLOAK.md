# GÉNESIS --- cLoak Studios

## Plan de producción reforzado: hiperrealismo 3D, simbionte orgánico y dirección de movimiento

**Documento complementario de dirección artística y especificación de
implementación para Claude Code**\
**Objetivo:** convertir el storyboard y el plan técnico original en una
especificación visual y técnica mucho más precisa. Este documento amplía
especialmente el material, el volumen, la animación y la interacción del
simbionte.

> **Referencia de comportamiento:** el simbionte cinematográfico de
> *Spider-Man 3* (2007), entendido como referencia de lenguaje físico y
> visual: materia negra/violácea, viscosa, adhesiva, elástica, agresiva,
> ramificada y aparentemente consciente. No se deben reutilizar modelos,
> texturas, planos, diseños ni recursos extraídos de la película. Se
> debe construir una identidad original para cLoak Studios con ese tipo
> de comportamiento orgánico.

------------------------------------------------------------------------

# 1. Objetivo visual no negociable

Génesis no debe parecer una web con un modelo 3D y unos shaders
llamativos. Debe parecer una **escultura de vidrio real invadida por una
sustancia biológica desconocida**, fotografiada en un estudio oscuro con
óptica macro, iluminación cinematográfica y materiales físicamente
convincentes.

La escena debe transmitir cinco sensaciones:

1.  **Peso:** la materia tiene masa, volumen, inercia y resistencia.
2.  **Viscosidad:** se estira, forma puentes, genera cuellos y se rompe
    con continuidad.
3.  **Adhesión:** se pega a la superficie, rodea cantos y sigue los
    pliegues reales de la geometría.
4.  **Intención:** no se mueve como ruido aleatorio. Tantea, espera,
    elige caminos, retrocede y vuelve a avanzar.
5.  **Materialidad:** el espectador debe poder imaginar cómo se vería,
    cómo reflejaría la luz y cómo se comportaría si pudiera tocarlo.

**Regla de calidad:** si el simbionte parece humo, agua, gelatina
uniforme, pintura plana, lava, una nube de partículas o un shader morado
sobre la C, el resultado no es válido.

## 1.1 Jerarquía de fidelidad

Orden de prioridad para todo el equipo y para Claude Code:

1.  Silueta y lectura de la C original.
2.  Comportamiento viscoso y adhesivo del simbionte.
3.  Volumen y contacto real con la geometría.
4.  Calidad de reflejos, refracción, sombras y oclusión.
5.  Movimiento secundario y respuesta al cursor.
6.  Efectos de postproducción.

No se debe compensar una mala simulación con bloom, glow, partículas o
motion blur.

------------------------------------------------------------------------

# 2. Dirección artística del simbionte

## 2.1 Identidad material

El simbionte debe tener una base muy oscura, casi negra en las zonas
gruesas, con una identidad cromática violeta profunda. El morado no debe
cubrirlo todo de forma uniforme: debe aparecer en los reflejos, las
zonas finas, los bordes tensos, las membranas retroiluminadas y las
variaciones de espesor.

### Paleta de partida

  -----------------------------------------------------------------------
  Zona                    Color orientativo       Comportamiento
  ----------------------- ----------------------- -----------------------
  Masa principal          `#160B20`               Morado casi negro,
                                                  profundo

  Zonas de sombra         `#070509`               Casi negro, sin perder
                                                  detalle

  Volumen medio           `#35104D`               Violeta oscuro

  Crestas húmedas         `#64109A`               Reflejo violeta intenso

  Membrana fina           `#A51BE0`               Translucidez
                                                  magenta-violeta

  Puntos de tensión       `#D82BFA`               Destellos muy
                                                  localizados

  Reflejo frío            `#A9B6D1`               Reflejo de la fuente de
                                                  luz, no color base
  -----------------------------------------------------------------------

Los colores son valores iniciales de look development, no una obligación
de usar cada tono en todas las zonas. La iluminación debe modificar la
lectura del material.

## 2.2 Microestructura: no usar una sola capa de ruido

El material se construirá con capas de escala distinta. Cada capa debe
tener una función visual y una velocidad diferente.

  -----------------------------------------------------------------------
  Capa              Escala            Función           Movimiento
  ----------------- ----------------- ----------------- -----------------
  Macrovolumen      2--20 cm          Bultos, crestas,  Muy lento
                    relativos a la C  pliegues y        
                                      acumulaciones     

  Ondulación media  2--20 mm          Contracciones y   Lento, con pulsos
                                      ondas bajo la     
                                      piel              

  Microrelieve      0,1--2 mm         Rugosidad         Muy lento
                                      orgánica,         
                                      pequeñas arrugas  

  Película húmeda   Microscópica      Reflejos          Sigue la
                                      especulares y     deformación
                                      tensión           
                                      superficial       

  Filamentos        Variable          Puentes, fibras,  Reacción rápida
                                      tentáculos y      
                                      conexiones        
  -----------------------------------------------------------------------

Las escalas se ajustarán a la dimensión real del modelo. No se deben
fijar en unidades arbitrarias sin comprobar el tamaño de la C en
Blender.

### Requisitos del shader

-   Combinar ruido 3D de baja frecuencia, domain warping y ruido de alta
    frecuencia.
-   Usar mapas de flujo para que las vetas se desplacen siguiendo la
    dirección local de la superficie.
-   Evitar que el ruido parezca una textura que se desliza por encima de
    la malla.
-   El microrelieve debe deformar la normal y, de forma moderada, el
    desplazamiento geométrico.
-   Las crestas deben responder a la luz con reflejos largos, estrechos
    y húmedos.
-   El material no debe ser uniformemente transparente: la masa es
    opaca; solo las membranas finas dejan pasar luz de forma aparente.
-   La iridiscencia debe ser sutil y localizada. No convertir la
    superficie en aceite arcoíris.
-   Incluir variaciones de roughness por tensión, curvatura, espesor y
    velocidad de deformación.

## 2.3 Modelo físico visual

El simbionte se representa como una **capa volumétrica adherida a una
superficie**, no como una lámina morada.

Debe contener:

-   Una masa principal que cubre la superficie.
-   Crestas y pliegues que se levantan de la masa.
-   Membranas que conectan regiones separadas.
-   Zarcillos que se adhieren y se retraen.
-   Puentes viscosos que conservan continuidad durante el estiramiento.
-   Pequeñas acumulaciones en esquinas, concavidades y zonas de
    contacto.
-   Un borde de avance fino, irregular y activo.

La geometría base puede ser una shell desplazada sobre la C, pero los
elementos de silueta importantes deben tener geometría real: tubos,
cintas, blobs de fusión y membranas. No se debe intentar resolver todo
con normal maps.

------------------------------------------------------------------------

# 3. Gramática de movimiento: cómo debe comportarse

La referencia de movimiento es un organismo viscoso que parece tener
voluntad. La animación debe mezclar tres escalas temporales.

## 3.1 Tres escalas de movimiento

### A. Movimiento de historia --- determinista

Controlado exclusivamente por `progress` del scroll:

-   Formación y estiramiento de la gota.
-   Caída e impacto.
-   Primer contacto del simbionte con la C.
-   Crecimiento global de la invasión.
-   Aparición de los zarcillos principales.
-   Fusión de masas.
-   Conquista completa.
-   Revelado del logo y movimiento de cámara.

Al retroceder el scroll, todo debe deshacerse exactamente. La historia
no puede depender de `deltaTime`, azar nuevo ni simulaciones que
continúen avanzando por su cuenta.

### B. Movimiento orgánico --- tiempo real

Continúa aunque el scroll esté quieto:

-   Respiración del volumen.
-   Ondulación interna.
-   Contracción de crestas.
-   Pequeños desplazamientos de membrana.
-   Latido profundo.
-   Movimiento lento de filamentos secundarios.
-   Tanteo del borde de invasión.

Este movimiento no puede cambiar la cantidad global de superficie
invadida.

### C. Reacción --- cursor o toque

Responde a la presencia y velocidad del usuario:

-   La materia se aparta antes de que el cursor llegue al contacto.
-   Se forma una depresión orgánica, no un círculo perfecto.
-   Los bordes se levantan y se enrollan.
-   Los filamentos se estiran entre los bordes.
-   Algunos hilos se rompen; otros permanecen conectados.
-   Al retirar el cursor, la materia vuelve a cerrar el hueco con
    retraso y elasticidad.
-   La zona conserva un eco de tensión y latido.

**Invariante de arquitectura:** `progress` no se modifica por el cursor.
La reacción nunca adelanta ni retrasa la invasión de la historia.

## 3.2 Respiración

La respiración no debe escalar toda la malla como un globo.

Implementar una deformación de baja frecuencia que combine:

-   Desplazamiento normal de amplitud pequeña.
-   Contracción local de zonas gruesas.
-   Expansión compensatoria en zonas cercanas.
-   Variación de fase por región para evitar sincronía mecánica.
-   Una onda de propagación lenta, como una contracción que atraviesa la
    materia.

El volumen total debe parecer relativamente conservado. Las zonas que se
hinchan deben sugerir que el material se redistribuye, no que aparece de
la nada.

## 3.3 Latido

El latido es más profundo y menos frecuente que la respiración:

1.  Una contracción interna comienza en la zona de origen.
2.  Se propaga por la masa con un pequeño retraso espacial.
3.  Las crestas se tensan y los reflejos se estrechan.
4.  El borde de la membrana vibra levemente.
5.  La masa vuelve a reposo.

No aplicar un `scale` global. Usar una onda espacial basada en distancia
geodésica desde el núcleo del latido.

## 3.4 Tanteo y decisión

El borde de invasión debe comportarse como si buscara caminos:

-   Los dedos finos se adelantan por zonas concretas.
-   Algunos se detienen y engrosan.
-   Otros retroceden parcialmente.
-   Dos ramas pueden encontrarse y fusionarse.
-   Los caminos deben seguir la superficie y rodear los pliegues.
-   Los avances y retrocesos locales deben estar definidos por curvas
    deterministas ligadas a `invasion`.

Evitar un frente radial uniforme. La geodésica horneada, el domain
warping y las curvas por zarcillo deben producir una expansión irregular
con dirección y jerarquía.

------------------------------------------------------------------------

# 4. Física visual de la viscosidad

Esta sección es crítica. La sensación de simbionte se gana en el
estiramiento, la adhesión, la rotura y la recuperación.

## 4.1 Estiramiento con conservación de volumen

Cuando un filamento se alarga, debe adelgazar. Cuando se acorta, debe
recuperar grosor.

Como aproximación inicial:

`radio = radioInicial * sqrt(longitudInicial / longitudActual)`

Limitar el radio para evitar singularidades. La conservación perfecta no
es necesaria, pero el cambio de sección debe ser visible.

El estiramiento debe crear:

-   Cuellos finos en las zonas de máxima tensión.
-   Acumulación de masa cerca de los extremos anclados.
-   Curvatura por gravedad.
-   Ondas de tensión que viajan por el filamento.
-   Pequeñas oscilaciones amortiguadas al soltar.

## 4.2 Adhesión a la superficie

Los filamentos no deben flotar sin motivo.

Cada extremo adherido debe guardar:

-   Triángulo o índice de superficie.
-   Coordenadas baricéntricas o UV.
-   Posición local.
-   Normal de contacto.
-   Fuerza o peso de adhesión.

Al moverse la geometría, el anclaje debe seguir la superficie. La
dirección del filamento se calcula desde el anclaje hacia su extremo
libre o segundo anclaje.

Cuando un filamento se despega:

1.  La base permanece adherida durante un instante.
2.  Se estira una pequeña membrana.
3.  El punto de contacto se reduce.
4.  Se produce una separación rápida con retracción.
5.  El extremo libre conserva una pequeña oscilación.

## 4.3 Puentes viscosos

Cuando dos regiones se separan, no deben desconectarse de forma
instantánea.

Crear un puente entre ellas:

-   Más ancho en los extremos.
-   Más fino en el centro.
-   Con sección variable.
-   Con ondulación lateral mínima.
-   Con reflejo húmedo continuo.
-   Capaz de romperse al superar una longitud o tensión límite.

Al romperse, los dos extremos se retraen hacia sus masas de origen. La
rotura debe ser legible, con un pequeño chasquido visual y sin explosión
de partículas por defecto.

## 4.4 Retracción

La retracción debe ser más rápida al principio y más lenta al final:

-   Primer tramo: recuperación elástica rápida.
-   Tramo medio: onda amortiguada.
-   Tramo final: cierre lento, con pequeñas irregularidades.
-   El hueco no debe desaparecer con un simple fade.
-   Los filamentos se acortan, se fusionan con el borde y desaparecen al
    integrarse en la masa.

## 4.5 Gravedad y peso

Los zarcillos libres deben caer ligeramente. Los puentes entre dos
puntos deben formar una curva por gravedad. Las gotas y acumulaciones
inferiores deben deformarse según el peso.

No añadir gravedad uniforme a elementos adheridos a la superficie: solo
afecta a partes libres o insuficientemente adheridas.

------------------------------------------------------------------------

# 5. Arquitectura de geometría del simbionte

La representación se dividirá en sistemas independientes para que cada
uno pueda optimizarse.

  -----------------------------------------------------------------------
  Sistema                 Representación          Uso
  ----------------------- ----------------------- -----------------------
  `SymbiontShell`         Malla de superficie     Masa principal adherida
                          desplazada              a la C

  `Ridges`                Cintas o tubos de       Crestas, pliegues y
                          geometría               cordones

  `Tendrils`              Curvas convertidas en   Zarcillos de invasión
                          tubos/cintas            

  `Bridges`               Tubos o membranas       Puentes entre regiones
                          dinámicas               

  `Membranes`             Superficies             Películas finas entre
                          trianguladas            filamentos

  `Droplets`              Instancias de blobs de  Acumulaciones y gotas
                          alta calidad            secundarias

  `MicroFibers`           Instancias o shader     Fibras finas en el
                          procedural              borde y en huecos
  -----------------------------------------------------------------------

Cada sistema debe tener su propio presupuesto de geometría y nivel de
calidad. No generar miles de objetos individuales en JavaScript.

## 5.1 Masa principal

-   Malla con topología suficiente para desplazamiento suave.
-   UV continua siempre que sea posible.
-   Densidad alta en high y LOD simplificado en móvil.
-   Desplazamiento en dirección normal con límites de amplitud.
-   Normales coherentes con el desplazamiento.
-   Más espesor en concavidades y zonas donde la materia se acumula.
-   Borde de la shell irregular y con perfil de espesor.

## 5.2 Crestas y cordones

Las crestas dan lectura tridimensional al simbionte.

Deben aparecer en zonas de tensión, cambios de curvatura y rutas de
crecimiento. No deben distribuirse aleatoriamente por toda la
superficie.

-   Geometría tubular o de cinta.
-   Radio variable por longitud.
-   Curvatura suave.
-   Unión visual con la masa principal.
-   Material ligeramente más especular que la masa.
-   Crecimiento y contracción ligados a `invasion`.
-   Ondulación secundaria ligada al tiempo real.

## 5.3 Membranas

Las membranas conectan dos o más filamentos y son fundamentales para que
la materia parezca viscosa.

-   Triangulación estable.
-   Silueta tensa entre anclajes.
-   Centro más fino que los bordes.
-   Espesor aparente dependiente del ángulo y de la luz.
-   Transparencia aparente solo en zonas finas.
-   Desaparición por contracción o rotura, no por alpha fade genérico.

------------------------------------------------------------------------

# 6. Reacción al cursor: especificación de comportamiento

La interacción debe ser la demostración principal de que el simbionte
está vivo.

## 6.1 Estados de interacción

Implementar una máquina de estados local por región:

  -----------------------------------------------------------------------
  Estado                  Descripción             Respuesta
  ----------------------- ----------------------- -----------------------
  `idle`                  No hay cursor cerca     Respiración y latido
                                                  normales

  `anticipation`          Cursor dentro del radio La superficie se tensa
                          exterior                y se inclina

  `contact`               Cursor cerca de la      Empieza el
                          superficie              desplazamiento

  `repelled`              Hueco abierto           La masa se aparta y
                                                  levanta los bordes

  `bridging`              Hay filamentos entre    Los hilos se estiran y
                          bordes                  vibran

  `breaking`              La tensión supera el    Algunos filamentos se
                          límite                  rompen

  `recovering`            Cursor se aleja         La masa vuelve y se
                                                  fusiona

  `irritated`             Interacción repetida en Respuesta más rápida y
                          la misma zona           agresiva
  -----------------------------------------------------------------------

Las transiciones deben ser suaves, pero no todas deben tener el mismo
easing. La reacción inicial puede ser rápida; la recuperación, más lenta
y viscosa.

## 6.2 Campo de rechazo

Mantener el campo en UV, pero medir la distancia de influencia en 3D
para que el pincel no se deforme en los pliegues.

Canales propuestos:

-   `R`: intensidad de rechazo.
-   `G`: anticipación/tensión.
-   `B`: edad desde la última interacción.
-   `A`: irritación local.

El campo debe tener decaimiento, advección y ruido de curl. No debe
dejar un círculo perfecto ni una estela geométrica.

## 6.3 Respuesta según velocidad

**Movimiento lento del cursor:**

-   Hueco pequeño.
-   Bordes que se levantan despacio.
-   Filamentos largos y tensos.
-   Mayor adhesión.
-   Recuperación pausada.

**Movimiento rápido:**

-   Depresión más brusca.
-   Mayor deformación local.
-   Más puentes sometidos a tensión.
-   Rotura de algunos filamentos.
-   Retracción rápida de los extremos rotos.
-   Eco de vibración después del movimiento.

La velocidad debe filtrarse para evitar ruido de entrada y saltos del
dispositivo.

## 6.4 Personalidad sin aleatoriedad destructiva

La sorpresa y la irritación pueden usar variación pseudoaleatoria con
semilla estable por región. El resultado debe ser reproducible cuando se
depura.

-   Nunca lanzar la misma sorpresa dos veces seguidas.
-   La irritación crece con interacción repetida y decae lentamente.
-   La calma aparece cuando el cursor se aleja.
-   La sorpresa puede lanzar un zarcillo corto, pero no modificar la
    invasión global.
-   No activar eventos en cada frame: usar umbrales, cooldowns y límites
    por segundo.

------------------------------------------------------------------------

# 7. La gota inicial debe pertenecer al mismo material

La gota que cae no puede parecer agua independiente del simbionte. Debe
ser la misma sustancia antes de extenderse sobre la C.

## 7.1 Apariencia

-   Cuerpo oscuro y denso.
-   Reflejos largos y nítidos.
-   Bordes con tensión superficial.
-   Interior con vetas lentas.
-   Cuello de unión muy fino antes de la rotura.
-   Pequeñas oscilaciones de masa.
-   Sin burbujas decorativas salvo que tengan justificación física.

## 7.2 Continuidad gota → impacto → invasión

La forma final de la simulación de impacto debe coincidir con la primera
silueta de la máscara de invasión.

No debe haber un corte perceptible entre:

1.  La gota en el aire.
2.  El contacto.
3.  El aplastamiento.
4.  La expansión inicial.
5.  El primer zarcillo.

La VAT debe terminar en un estado que pueda ser reproducido por la shell
y el sistema de invasión. El punto de contacto, la forma y el volumen
aparente deben coincidir.

------------------------------------------------------------------------

# 8. Cristal: llevarlo a un nivel de producto fotografiado

El cristal es el contrapunto del simbionte. Debe sentirse frío, pesado,
preciso y frágil.

## 8.1 Geometría

-   La C debe partir del SVG/AI vectorial original.
-   La cinta debe conservar una topología regular.
-   Bisel geométrico real, no solo normal map.
-   Grosor físico suficiente para refractar.
-   Pliegues y cambios de sección construidos en geometría.
-   Aristas limpias con pequeñas imperfecciones controladas.

## 8.2 Material

-   Transmission alta.
-   IOR de vidrio realista.
-   Roughness casi nula, con variación mínima.
-   Dispersión cromática muy sutil.
-   Microarañazos y polvo visibles solo bajo el ángulo correcto.
-   Huellas muy tenues, nunca suciedad generalizada.
-   Burbujas microscópicas escasas y con escala correcta.
-   Bisel con reflejos claros y continuos.

## 8.3 Contacto simbionte-cristal

El simbionte debe parecer que se encuentra sobre, debajo y alrededor del
cristal según el plano. La profundidad debe ser inequívoca.

-   Oclusión de contacto en puntos de unión.
-   Sombras suaves donde la masa se levanta.
-   Refracción del simbionte a través del cristal cuando corresponda.
-   Distorsión local del fondo en el espesor del vidrio.
-   En la zona invadida, el cristal pierde transmisión y gana turbidez.
-   El craquelado aparece delante del frente, no detrás.
-   El simbionte tapa el cristal solo cuando su geometría realmente lo
    cubre.

No resolver el contacto con una textura morada superpuesta.

------------------------------------------------------------------------

# 9. Cámara, escala y lenguaje cinematográfico

La calidad debe parecer una filmación macro de producto, no una cámara
de videojuego flotando por una escena.

## 9.1 Óptica

Crear un sistema de cámara con parámetros de lente:

-   Distancia focal equivalente.
-   Apertura.
-   Distancia de enfoque.
-   Profundidad de campo.
-   Distancia mínima de enfoque.
-   Bokeh controlado.
-   Respiración de foco solo si está justificada por el movimiento de
    cámara.

La profundidad de campo debe utilizarse para dirigir la mirada. No
desenfocar el elemento que explica la acción.

## 9.2 Planos macro

En los planos 4 y 5:

-   Mostrar la tensión superficial.
-   Leer el espesor de las membranas.
-   Ver cómo el zarcillo abraza el bisel.
-   Mostrar el borde de invasión con detalle.
-   Mantener una referencia reconocible de la geometría de la C.
-   Evitar que el macro se convierta en una abstracción sin contexto.

## 9.3 Movimiento de cámara

La cámara de la historia depende solo de `progress`. Debe hornearse en
Blender y reproducirse en web.

-   Sin damping propio.
-   Sin interpolación temporal independiente.
-   Sin pequeñas oscilaciones añadidas al movimiento de cámara.
-   El único suavizado del scroll es el de Lenis.
-   Al detener el scroll, la cámara se detiene exactamente.

La capa viva puede continuar moviéndose dentro del encuadre, pero no
debe mover la cámara.

------------------------------------------------------------------------

# 10. Iluminación cinematográfica

El hiperrealismo depende de reflejos legibles. Una escena negra sin
tarjetas de luz no mostrará el material.

## 10.1 Esquema de luz

Configurar un rig de iluminación deliberado:

1.  **Key light:** tarjeta rectangular grande y lejana para dibujar
    reflejos principales.
2.  **Rim light:** fuente estrecha para separar la silueta del fondo.
3.  **Fill mínimo:** apenas suficiente para conservar detalle en
    sombras.
4.  **Backlight:** fuente detrás o dentro del eje del cristal para
    revelar transmisión y membranas finas.
5.  **Floor reflection:** reflejo controlado en el suelo negro.
6.  **Acto III:** foco frío que revela las letras y desplaza la atención
    hacia el logo.

No iluminar todo desde todas partes. La oscuridad debe conservarse.

## 10.2 Reflejos del simbionte

El reflejo debe describir la forma. Si el material tiene un brillo
blanco uniforme, se verá como plástico.

-   Tarjetas grandes para reflejos amplios en la masa.
-   Fuentes estrechas para crestas y filamentos.
-   Variación de roughness para separar masa, cresta y membrana.
-   Reflejos magenta solo en zonas finas o tensas.
-   Sombras y oclusión de contacto para dar peso.

## 10.3 Suelo

Suelo negro casi negro, con reflejo tenue y progresivamente más difuso
con la distancia. El reflejo no debe duplicar la escena con claridad
perfecta.

------------------------------------------------------------------------

# 11. Postproducción: discreta y subordinada a los materiales

Orden recomendado:

1.  Render HDR lineal.
2.  Transmisión y refracción.
3.  Oclusión y sombras de contacto.
4.  Bloom de umbral alto, solo en brillos intensos.
5.  DOF en planos macro.
6.  Tone mapping AgX.
7.  Grano muy sutil.
8.  Viñeta casi imperceptible.
9.  Antialiasing adecuado para filamentos finos.

No usar glow violeta generalizado, aberración cromática evidente, lens
flare decorativo ni motion blur excesivo.

------------------------------------------------------------------------

# 12. Implementación en Three.js: contratos para Claude Code

Claude Code debe construir sistemas separados y testeables. No debe
escribir toda la escena en un único componente ni mezclar el scroll, la
simulación y el render.

## 12.1 Arquitectura sugerida

``` text
src/
  core/
    Renderer.ts
    Timeline.ts
    ScrollController.ts
    CameraRig.ts
    Quality.ts
    AssetLoader.ts
    Debug.ts

  geometry/
    GlassC.ts
    SymbiontShell.ts
    TendrilGeometry.ts
    BridgeGeometry.ts
    MembraneGeometry.ts

  materials/
    GlassMaterial.ts
    SymbiontMaterial.ts
    TendrilMaterial.ts
    MembraneMaterial.ts
    shaders/
      symbiontSurface.tsl.ts
      symbiontDisplacement.tsl.ts
      invasion.tsl.ts
      wetSpecular.tsl.ts
      filament.tsl.ts

  simulation/
    RepulsionField.ts
    VerletFilaments.ts
    Adhesion.ts
    SymbiontBreathing.ts
    SymbiontPulse.ts
    Personality.ts

  scenes/
    Entry.ts
    Drop.ts
    GlassC.ts
    Symbiont.ts
    Tendrils.ts
    Logo.ts
    Stage.ts

  post/
    Pipeline.ts

  audio/
    AudioEngine.ts

  debug/
    SymbiontDebugPanel.ts
```

## 12.2 Interfaces mínimas

Cada sistema debe exponer interfaces claras. Ejemplo orientativo:

``` ts
interface TimelineDriven {
  updateFromProgress(progress: number): void;
}

interface RealtimeDriven {
  updateRealtime(deltaTime: number, elapsedTime: number): void;
}

interface PointerReactive {
  setPointerSample(sample: PointerSample | null): void;
}

interface QualityConfig {
  level: "high" | "medium" | "low" | "static";
}
```

Un sistema puede implementar más de una interfaz, pero debe mantener
separadas las entradas deterministas y las de tiempo real.

## 12.3 Contrato de determinismo

-   `updateFromProgress(p)` debe producir el mismo estado visual para el
    mismo `p`.
-   No acumular desplazamientos de historia frame a frame.
-   No usar `Math.random()` sin semilla estable.
-   La simulación de historia debe evaluarse desde el progreso absoluto
    o desde una caché determinista.
-   El cursor puede afectar la capa viva, pero no `invasion`.
-   Al saltar de 80 % a 20 %, todos los elementos de historia deben
    aparecer en el estado correcto sin recorrer los frames intermedios.
-   El modo debug debe permitir fijar `progress` y comprobar el estado.

## 12.4 Evitar errores de implementación

-   No crear geometría nueva en cada frame.
-   No compilar shaders durante la interacción.
-   No crear materiales duplicados por filamento.
-   No actualizar el raycast si el puntero no se ha movido.
-   No usar miles de `Mesh` individuales para microfilamentos.
-   No depender de una única textura de ruido para toda la materia.
-   No resolver la invasión con una esfera escalada.
-   No usar alpha blending para simular volumen principal.
-   No añadir física real a toda la malla si una deformación procedural
    controlada es suficiente.
-   No sacrificar la silueta de la C para añadir detalle.

------------------------------------------------------------------------

# 13. Parámetros artísticos editables

Crear un panel de debug que permita ajustar estos parámetros sin editar
código:

  -----------------------------------------------------------------------
  Grupo                               Parámetro
  ----------------------------------- -----------------------------------
  Material                            `baseColor`, `shadowColor`,
                                      `violetTint`, `membraneTint`

  Material                            `roughnessBase`, `roughnessRidge`,
                                      `clearcoat`, `iridescence`

  Volumen                             `shellThickness`,
                                      `displacementAmplitude`,
                                      `ridgeHeight`

  Textura                             `macroNoiseScale`, `midNoiseScale`,
                                      `microNoiseScale`, `flowSpeed`

  Vida                                `breathingAmplitude`,
                                      `breathingSpeed`, `pulseStrength`,
                                      `pulsePeriod`

  Invasión                            `frontWidth`, `frontNoise`,
                                      `domainWarp`, `tendrilDensity`

  Cursor                              `repulsionRadius`,
                                      `repulsionStrength`,
                                      `anticipationRadius`,
                                      `recoveryTime`

  Filamentos                          `filamentCount`, `stretchLimit`,
                                      `breakThreshold`, `retractSpeed`

  Luz                                 `keyIntensity`, `rimIntensity`,
                                      `backlightIntensity`,
                                      `bloomThreshold`
  -----------------------------------------------------------------------

El panel debe incluir presets guardables: `cinematic`, `aggressive`,
`calm`, `macro`, `mobile`.

------------------------------------------------------------------------

# 14. Plan de producción visual reforzado

## Fase A --- Prueba de material aislado

**Entregable:** una esfera o fragmento de superficie cubierto por el
simbionte, con iluminación de estudio.

Validar:

-   Masa oscura con reflejos violeta.
-   Microrelieve y macrovolumen.
-   Crestas húmedas.
-   Membranas finas.
-   Estiramiento y conservación aproximada de volumen.
-   Respiración y latido.

No avanzar hasta que el material sea convincente en un render fijo y en
movimiento.

## Fase B --- Prueba de adhesión y filamentos

**Entregable:** una superficie curva con dos masas conectadas por
puentes viscosos.

Validar:

-   Anclajes estables.
-   Puentes que se estiran.
-   Cuellos finos.
-   Rotura y retracción.
-   Membranas entre hilos.
-   Movimiento por gravedad.
-   Ausencia de vibraciones numéricas.

## Fase C --- Prueba de interacción

**Entregable:** C provisional interactiva con cursor.

Validar:

-   Anticipación.
-   Apertura del hueco.
-   Bordes enrollados.
-   Filamentos en tensión.
-   Rotura selectiva.
-   Cierre viscoso.
-   Irritación y calma.
-   Funcionamiento con scroll detenido.

Grabar un vídeo de esta fase y revisarlo a velocidad normal y lenta.

## Fase D --- Look development final

**Entregable:** render de alta calidad del plano 4.

Debe incluir cristal, simbionte, zarcillos, membranas, transmisión,
reflejos y cámara macro. Este render será la referencia visual principal
para el desarrollo web.

## Fase E --- Integración completa

Integrar gota, invasión, cámara, logo, iluminación, sonido y niveles de
calidad. El resultado debe mantener la misma identidad visual en desktop
y móvil, aunque el móvil use aproximaciones más baratas.

------------------------------------------------------------------------

# 15. Criterios de aceptación: cómo saber si está bien hecho

No aceptar un entregable solo porque compile o se vea llamativo.

## 15.1 Material

-   [ ] Las zonas gruesas se leen oscuras y volumétricas.
-   [ ] Las zonas finas dejan pasar luz de forma controlada.
-   [ ] Los reflejos describen la curvatura.
-   [ ] La superficie tiene microestructura sin parecer ruido digital.
-   [ ] Las crestas se distinguen de la masa.
-   [ ] El material no parece plástico, goma uniforme o pintura.

## 15.2 Movimiento

-   [ ] La respiración no escala la C completa.
-   [ ] El latido se propaga por la materia.
-   [ ] Los zarcillos avanzan, dudan y retroceden.
-   [ ] Los filamentos conservan grosor de forma plausible al estirarse.
-   [ ] Los puentes se rompen y retraen con continuidad.
-   [ ] La materia se adhiere a los pliegues.
-   [ ] El movimiento sigue siendo interesante con el scroll quieto.

## 15.3 Interacción

-   [ ] La materia anticipa el cursor.
-   [ ] El hueco no es circular ni perfectamente simétrico.
-   [ ] Los bordes se levantan y enrollan.
-   [ ] Hay filamentos conectando los bordes.
-   [ ] La velocidad del cursor modifica la respuesta.
-   [ ] La recuperación tiene peso y retraso.
-   [ ] La interacción no cambia el progreso de la invasión.

## 15.4 Historia y rendimiento

-   [ ] El mismo `progress` reproduce el mismo estado de historia.
-   [ ] Subir el scroll deshace la invasión correctamente.
-   [ ] La transición gota → impacto → invasión es invisible.
-   [ ] El logo se revela por iluminación, no por una aparición
    arbitraria.
-   [ ] Se alcanzan los objetivos de FPS de cada nivel de calidad.
-   [ ] Existe una versión funcional con reduced motion y sin WebGPU.

------------------------------------------------------------------------

# 16. Brief de renders y referencias que hay que producir

Para que Claude Code no tenga que inventar la intención visual, el
equipo debe entregar una pequeña biblia visual. Los renders deben salir
del modelo real de Blender, no ser imágenes conceptuales desconectadas
de la geometría final.

## 16.1 Renders obligatorios

1.  **Material frontal:** simbionte sobre fondo negro, luz de estudio.
2.  **Material rasante:** macro de crestas, arrugas y reflejos húmedos.
3.  **Membrana:** puente fino entre dos masas, contraluz.
4.  **Filamento:** hilo largo, con cuello central y extremos gruesos.
5.  **Adhesión:** zarcillo abrazando un bisel de cristal.
6.  **Borde de invasión:** masa gruesa detrás y dedos finos delante.
7.  **Hueco de cursor:** depresión abierta con filamentos tensos.
8.  **Rotura:** puente en el instante previo y posterior a la rotura.
9.  **Plano 4:** cristal con simbionte visible a través de él.
10. **Plano 7:** C completamente invadida, superficie más lisa.
11. **Plano 9:** composición final con logo y foco.

Cada render debe entregarse en alta resolución, con cámara, luces,
materiales y parámetros guardados en el archivo Blender.

## 16.2 Vídeos de referencia propios

Grabar macro de:

-   Miel estirada entre dos superficies.
-   Slime oscuro estirándose y rompiéndose.
-   Brea o material viscoso moviéndose lentamente.
-   Gel adherido a vidrio.
-   Silicona o gel formando membranas finas.

Grabar con luz rasante y contraluz. Estos vídeos son referencia de
comportamiento y material, no deben incorporarse como texturas finales
salvo que se decida expresamente.

------------------------------------------------------------------------

# 17. Instrucciones de trabajo para Claude Code

Claude Code debe actuar como creative developer y technical artist, no
como generador de una demo rápida.

## 17.1 Antes de programar

1.  Leer el plan técnico original y este documento completo.
2.  Inspeccionar el repositorio y no sobrescribir decisiones existentes
    sin explicarlo.
3.  Solicitar o localizar el SVG/AI original del logo.
4.  Comprobar la versión exacta de Three.js y las APIs disponibles.
5.  Identificar qué partes están implementadas y cuáles son solo
    especificación.
6.  Crear una lista de entregables verificables por fase.
7.  No sustituir assets finales por primitivas sin dejarlo señalado.

## 17.2 Forma de implementar

-   Trabajar por fases pequeñas.
-   Mantener el proyecto ejecutable al final de cada fase.
-   Separar shaders, geometría, simulación y timeline.
-   Añadir controles debug para los parámetros artísticos.
-   Crear escenas de prueba aisladas para material, filamentos y
    cristal.
-   Documentar cada aproximación visual que no sea físicamente real.
-   Medir GPU y CPU antes de añadir más detalle.
-   No introducir dependencias sin justificar su necesidad.
-   Fijar versiones de dependencias.

## 17.3 No hacer

-   No simplificar el simbionte a una textura animada.
-   No sustituir los filamentos por partículas.
-   No hacer que todo se mueva al mismo tiempo y con la misma velocidad.
-   No utilizar un ruido aleatorio como sustituto de intención.
-   No usar una esfera o blob genérico como gota final.
-   No añadir tentáculos decorativos sin anclaje o propósito.
-   No modificar la composición del logo.
-   No inventar una nueva forma de la C.
-   No dar por terminada una fase solo porque la página se renderiza.

## 17.4 Definición de terminado

Una fase solo está terminada cuando:

-   El entregable se puede ejecutar.
-   Los parámetros importantes son editables.
-   Hay una captura o vídeo de referencia.
-   Se han probado los criterios de aceptación.
-   No hay errores de consola.
-   Se ha comprobado el rendimiento en el nivel de calidad previsto.
-   Se ha documentado qué falta y qué es una aproximación.

------------------------------------------------------------------------

# 18. Límite realista: qué significa "replicar al 100 %"

Una especificación escrita reduce ambigüedades, pero no puede garantizar
por sí sola una réplica pixel-perfect. Para acercarse al resultado
previsto hacen falta, como mínimo:

-   SVG/AI original de la marca.
-   Storyboard visual original.
-   Renders de look development aprobados.
-   Vídeos de referencia de la materia.
-   Medidas y proporciones del modelo.
-   Pruebas en los dispositivos objetivo.
-   Iteración artística sobre el resultado real.

La meta operativa es que Claude Code no tenga que decidir qué aspecto
debe tener Génesis: debe recibir referencias visuales aprobadas,
parámetros editables, contratos de comportamiento y criterios objetivos
de aceptación.

------------------------------------------------------------------------

# 19. Prioridad absoluta

**Primero conseguir que el simbionte parezca una materia viva. Después
construir el resto de la experiencia alrededor de él.**

La prueba definitiva no es que la C esté cubierta de morado. Es que, al
observarla, se perciba que una sustancia orgánica, pesada, viscosa y
consciente está trepando por el cristal, agarrándose a sus pliegues,
estirándose entre sus bordes y reaccionando a la presencia del usuario.

El scroll cuenta la historia. El simbionte interpreta el papel. El
cursor despierta su instinto. El cristal y la luz hacen que todo parezca
real.
