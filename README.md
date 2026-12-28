# cLoak Studios — web corporativa 3D

Landing de una sola página: Astro (estático) + Three.js + GSAP. El contenido vive en HTML semántico; el 3D es una isla decorativa que se carga en diferido y tiene respaldo sin WebGL.

## Comandos

- `npm run dev` — servidor de desarrollo (`http://localhost:4321/`).
- `npm run build` / `npm run preview` — compilación estática en `dist/` y vista previa.
- `npm test` — suite Playwright (compila y sirve la web en el puerto 4331).
- `npm run check` — tipos y diagnósticos de Astro.
- `npm run assets` — optimiza los GLB de `blender/out/web` hacia `public/assets/3d` (meshopt).
- `node tools/screens.mjs` — regenera las pantallas de ejemplo desde `tools/screens/index.html`.
- `node tools/import-devices.mjs <portátil.glb> <móvil.glb>` — adapta los modelos de Sketchfab del portátil y el móvil (bisagra, pantallas y acabados).
- `node tools/hero-video.mjs <original>` — prepara el vídeo de la portada: encuadre, fundido con el fondo y bucle de ida y vuelta (necesita ffmpeg).
- `node tools/site-video.mjs <burger|gym> [url]` — graba la maqueta de la hamburguesería («Carta digital con QR») o la del gimnasio («Páginas web») para las pantallas: vídeo en bucle y captura fija, en PC y móvil (necesita ffmpeg).
- `node tools/app-video.mjs <frontend/dist/frontend/browser>` — graba MiniAppFullStack ya compilada para «Tu negocio en una app», con la API simulada y datos inventados (necesita ffmpeg).
- `node tools/review-video.mjs` — graba la animación de «Placa NFC para reseñas» (`tools/screens/resena.html`; necesita ffmpeg).
- `node tools/portfolio-video.mjs <living-portrait-hero.html>` — graba el portfolio de ejemplo de «Tu portfolio personal en tarjetas de negocio», en PC y móvil (necesita ffmpeg y conexión).
- `node tools/stands.mjs [soporte|tarjeta]` — pasa a WebP el diseño de los soportes de mesa y de las dos caras de la tarjeta (`tools/stands/`), que `three/stand.ts` monta sobre el modelo en L y `three/card.ts`, sobre la tarjeta.
- `node tools/poster.mjs` — regenera `og.jpg` (necesita `npm run preview -- --port 4330`).
- `node tools/vitals.mjs` — LCP, CLS y peso en móvil simulado.

## Estructura

- `src/pages/index.astro` y `src/components/` — las tres secciones (`Process.astro` y `About.astro` ya no se usan).
- `src/pages/[slug].astro` y `src/data/services.ts` — una dirección por servicio (textos en `services.ts`; de ahí salen también el desplegable del menú, los enlaces del pie y el sitemap). Es la misma web que la portada (`Journey.astro`), que empieza en ese servicio. `scripts/address.ts` cambia la dirección y el título al recorrerla. Cada página lleva en su HTML solo los detalles de su servicio (`Details.astro`); los demás los pide `scripts/details.ts` al abrirlos.
- `src/styles/` — tokens de marca y estilos base.
- `src/scripts/` — arranque (`app.ts`), vídeo de la portada (`hero.ts`), salto por pantallas (`snap.ts`), servicios (`carousel.ts`), hilo musical (`sound.ts`), formulario y revelados.
- `src/three/` — isla 3D: `renderer` (único canvas y bucle), `stage` (escena, luces, entorno, halos), `models` (carga GLB), `devices` (portátil y móvil, y el paso de la portada a su pantalla), `quality` (calidad adaptativa); `materials` y `sketches` solo los usa `/bocetos/`.
- `src/scripts/travel.ts` — cambio de sección con botones: hace fotos de las secciones y `devices` las lleva a la pantalla del dispositivo.
- `blender/cloak_web.blend` — fuente de los modelos (escena `cLoak_Web`).

## De la portada a Servicios

El fondo de Servicios es `room.ts`: lee la forma del rayo de `--light-shape` (`base.css`), le da grosor y dibuja detrás la sala iluminada. Sin 3D queda esa misma forma en plano (`.svc__light`). El lienzo va siempre por debajo del contenido.

Al hacer scroll, `devices.ts` dibuja el vídeo en la pantalla del portátil (o del móvil 3D si la ventana es vertical, ver `scripts/portrait.ts`), encajado al píxel con el de la portada, y lo lleva hasta su hueco `[data-device]` siguiendo el guion `PHASE` (alejarse, cerrarse, entrar el blanco, colocarse, abrirse). El paso tiene su propia duración (`BRIDGE`) y persigue al scroll. Por eso los vídeos tienen la proporción de esas pantallas (16:9 y 540:1177) y llevan el fundido con el fondo ya aplicado: si se cambian, hay que pasarlos por `tools/hero-video.mjs`. El lado blanco de Servicios entra durante el paso con `.light` (`base.css`, movido por `devices.ts`) por debajo del 3D, y después `.svc__light`, con la misma forma (`--light-shape`). Sin WebGL o con movimiento reducido las secciones pasan con scroll normal.

De Servicios a «El proceso» va atado al scroll (`seal` en `devices.ts`): los objetos se retiran y el muro pasa al corte de esa sección (`--cut` en `Process.astro`). Al seguir bajando, el lienzo sube con la página y empalma con el muro de Contacto, que es un sombreador con la misma piedra en su propio lienzo (`scripts/wall.ts`) y llega hasta el final del pie. Al llegar a Contacto la piedra sigue al ratón, como en la sala.

## Cambio de sección con botones

Los pasos anteriores son los del scroll (y las teclas). Los botones y enlaces que llevan a otra sección usan siempre el dispositivo (`scripts/travel.ts`, `depart` y `turn` en `devices.ts`): la sección se aleja hasta su pantalla, se cierra a oscuras y se abre con la de destino, en la que se entra. Hacia Servicios sigue el mismo paso que desde la portada. Sin WebGL, los botones hacen el salto con scroll.

## Configuración

- **WhatsApp**: número y mensaje en `src/site.ts`.
- **Formulario**: envía por Web3Forms (email) y Supabase (`submit_lead`, app de gestión) con las variables del repositorio `PUBLIC_WEB3FORMS_ACCESS_KEY`, `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_ANON_KEY`. Sin ellas valida y avisa de que el envío no está conectado.
- **Anuncios**: se crean en la app de gestión (Panel de control → Anuncios). Al entrar, `scripts/announcement.ts` pide el activo (`active_announcement`) y `Announcement.astro` muestra el cartel con la cuenta atrás. Carteles de 3584 × 2336 px (PC) y 1664 × 2432 px (móvil), con las zonas del contador, el botón y la X vacías: las pone la web. El botón lleva al formulario con el código de descuento ya escrito; al escribirlo, `scripts/discount.ts` pregunta a la app si vale (`check_discount_code`), y el descuento lo decide la app al recibir la solicitud (`submit_lead`).
- **Visitas**: `scripts/visits.ts` cuenta una por página cargada (`track_view`) y, aparte, cada servicio en el que alguien se detiene dos segundos (`track_service`, una vez por carga), sin cookies ni identificadores; se ven en el Panel de control de la app de gestión. No cuenta en desarrollo, en navegadores automatizados ni con «No rastrear».
- **Páginas legales**: `public/privacidad/` y `public/aviso-legal/`.
- **Dominio**: publicado en `cloakstudios.app` (`site` y `base` en `astro.config.mjs`, y `public/CNAME`).
