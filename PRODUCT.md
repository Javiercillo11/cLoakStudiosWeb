# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Astro (static output) + Three.js + GSAP (ScrollToPlugin), modelos hechos en Blender y optimizados con gltf-transform, pruebas con Playwright. Fijado por el brief del usuario. Despliegue en GitHub Pages con el dominio `cloakstudios.app`.

## Users
Dueños y responsables de negocios locales y pymes (Toledo es la zona principal, pero la web no debe sonar a que solo se trabaja allí), por igual, que quieren digitalizar su negocio y no tienen por qué tener perfil técnico. Llegan a la web para entender qué hace cLoak Studios y pedir un proyecto.

## Product Purpose
Web corporativa de cLoak Studios: una portada inmersiva que presenta los servicios y lleva a enviar una solicitud, y una dirección por servicio, para quien llega buscándolo en Google, que abre la misma web colocada en ese servicio: con el scroll se sigue por todo el recorrido. «Más detalles» abre un panel con lo que incluye, los pasos y las preguntas frecuentes.

## Positioning
Un estudio unipersonal: Javier Sánchez trata directamente con cada cliente y construye soluciones a medida, con código mantenible y diseño cuidado.

## Operating Context
Una única landing con cuatro secciones a pantalla completa: Portada, Servicios, El proceso, Contacto. Un gesto de scroll salta, animado, a la sección siguiente. Servicios ofrecidos: páginas web para negocios, apps para gestionar el negocio (clientes, proveedores, empleados, facturas), carta digital con QR, placas NFC (con QR) para conseguir reseñas, portfolio personal en tarjetas de negocio con NFC.

## Capabilities and Constraints
- El contenido vive en HTML semántico y debe funcionar sin WebGL y sin JavaScript.
- El 3D se carga en diferido y nunca tapa ni bloquea los controles. El salto por pantallas respeta el scroll normal dentro de una sección más alta que la pantalla, con movimiento reducido y sin JavaScript.
- La portada es un vídeo a pantalla completa (una puerta de luz) con el logo, el menú, el titular, dos acciones («Pide tu proyecto», «Ver servicios») y, abajo, «Scroll para ver más» con una flecha. Con un scroll el vídeo se aleja y resulta estar en la pantalla del portátil 3D, centrado sobre negro; el portátil se cierra delante de un muro de piedra negra, el muro se abre y entra Servicios con el blanco y el título, y el portátil va a su sitio y se abre con el primer servicio. En pantallas verticales lo hace el móvil 3D, que en vez de cerrarse se da la vuelta. Al volver, se recorre al revés.
- Servicios se parte con un rayo en zigzag: negro con el texto y blanco con el dispositivo. Con WebGL es un espacio 3D: un muro de piedra negra, con grosor y roto por el rayo, y detrás una sala blanca de la que sale la luz; el dispositivo se apoya en el suelo y el ratón mueve el punto de vista. Cada gesto de scroll pasa de un servicio al siguiente y, tras el último, a El proceso. El interruptor PC/móvil va pegado al dispositivo en pantallas anchas, encima; en estrechas está fijo sobre «Scroll para ver más». Nunca lo tapa. En los servicios pares la composición se invierte (dispositivo a la izquierda, texto en negro a la derecha). Cada servicio lleva sus ventajas con marca de verificación (menos en móviles muy bajos) y, en pantallas anchas, «Pedir presupuesto», que abre el formulario con ese servicio elegido. En pantallas estrechas el texto va arriba, sobre la roca, y el rayo cruza en diagonal con un pico afilado, que cambia de lado en los servicios pares; el dispositivo se apoya debajo, sin taparlo. Los móviles tumbados usan la composición de las anchas.
- El proceso repite la rotura de Servicios: a la izquierda, sobre la roca negra, el título enorme; a la derecha, en la sala blanca, cuatro pasos (Idea, Diseño, Desarrollo, En marcha) con una frase cada uno, que bajan pegados al corte y se entintan uno tras otro. En vertical la roca queda arriba.
- Contacto continúa la misma roca, que también sigue al ratón, con el titular encima, y el formulario queda en la sala blanca, con campos de una sola línea. En pantallas anchas la roca baja de una pieza hasta el final del pie; en verticales entra por arriba y el pie cierra en negro con el mismo corte.
- Al pulsar un botón o enlace que cambia de sección, la transición es siempre la del portátil (el móvil en vertical): la sección se aleja en su pantalla, se cierra en negro y se abre con la de destino. El scroll conserva la transición propia de cada sección.
- Hilo musical en la cabecera («Sonido ≈ On»), con el botón del portfolio y música sintetizada propia: electrónica oscura con pulso, a 104 ppm. Empieza encendida (suena desde la primera pulsación o tecla, porque el navegador no deja antes) y recuerda si se apaga.
- Portátil y móvil de Servicios son modelos de Sketchfab adaptados (`tools/import-devices.mjs`; licencia Sketchfab Standard), con las marcas que traen («UBUS» y la manzana de Apple), por decisión del cliente; se giran arrastrando o con las flechas.
- Objetivos: Lighthouse móvil 90+, LCP < 2,5 s, CLS < 0,1, INP < 200 ms.
- «Páginas web» reproduce la maqueta de un gimnasio y «Carta digital con QR», la de una hamburguesería; al pulsar el dispositivo se abre la que se ve. «Placa NFC para reseñas» reproduce una animación propia de un local ficticio. «Tu negocio en una app» reproduce MiniAppFullStack con datos inventados y no se puede abrir. «Tu portfolio personal en tarjetas de negocio» reproduce, en PC y móvil, un portfolio de ejemplo (HTML del cliente) que no se puede abrir, y a su lado lleva la tarjeta en 3D de la dueña de ese portfolio (ficticia), con su mismo diseño, que se da la vuelta para enseñar anverso y reverso, sola o al pulsarla («Girar»). Carta y reseñas llevan junto al móvil un soporte de mesa en L con QR y NFC; los soportes y el QR van incluidos en el servicio. El resto de proyectos mostrados son ficticios; la propia captura lleva el rótulo «Proyecto de ejemplo».
- Sin decidir: proveedor de envío del formulario (por ahora no envía a ningún sitio) y dominio final.

## Brand Commitments
- Nombre: cLoak Studios. Símbolo: la C tridimensional con degradado magenta-violeta.
- Paleta (plantilla `intelligence-layer.html`, elegida por el cliente): fondo `#050505`, texto `#FAFAFA` / `#A7A6A6` / `#8B8A8A`, botones blancos con texto negro. Sin violeta en la interfaz: el único color es el del logo, y la luz cálida la pone el vídeo.
- Tipografía: Archivo en toda la web; titulares condensados (62 %), peso 850 y en mayúsculas.
- Curva de movimiento de marca: `cubic-bezier(.22,1,.36,1)`.
- Titular: «Tu negocio. Su próxima versión.».
- Un único elemento protagonista iluminado por composición; sin exceso de neón, cristal ni gradientes.

## Evidence on Hand
- En la cabecera va el logo de la guía (`cloak_studios_logo_transparente.png`). `blender/out/export/logo.glb` (símbolo C y textos), HDRI de estudio `studio-512.hdr` / `studio-1k.hdr`.
- No hay testimonios, clientes, cifras ni precios: no inventar ninguno.

## Product Principles
- El contenido y la legibilidad van antes que el efecto.
- El 3D mejora la experiencia y nunca es un obstáculo.
- Trato directo: la web habla claro, sin jerga.
- Cada control hace algo; nada decorativo que parezca interactivo.

## Accessibility & Inclusion
WCAG 2.2 AA. Navegación completa con teclado, foco visible, `prefers-reduced-motion` respetado (sin vídeo, flotación, giros, salto por pantallas ni animaciones ligadas al scroll).
