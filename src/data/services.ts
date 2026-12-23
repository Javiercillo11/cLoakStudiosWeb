/** Páginas de cada servicio (src/pages/[slug].astro). También salen en el menú, en el pie y en el sitemap. */
export interface ServicePage {
  /** El mismo que en Services.astro y en la lista del formulario. */
  id: string;
  slug: string;
  /** Nombre corto: menú y pie. */
  nav: string;
  /** Título y descripción para los buscadores. */
  title: string;
  description: string;
  h1: string;
  lead: string;
  /** Pantalla principal (con vídeo) y lo que la acompaña. */
  main: { kind: 'pc' | 'ph'; name: string };
  side: { kind: 'ph' | 'stand' | 'card'; name: string };
  mediaLabel: string;
  demo?: { href: string; site: string };
  includes: [string, string][];
  steps: [string, string][];
  faq: [string, string][];
}

export const servicePages: ServicePage[] = [
  {
    id: 'web',
    slug: 'paginas-web',
    nav: 'Páginas web',
    title: 'cLoak Studios | Diseño de páginas web para negocios',
    description: 'Diseño de páginas web a medida para negocios: se ven igual de bien en el móvil y en el PC, con reservas, carta o formulario. Presupuesto sin compromiso.',
    h1: 'Páginas web para negocios',
    lead: 'Una web hecha a tu medida, que se ve igual de bien en el móvil y en el PC y que pone fácil que te contacten.',
    main: { kind: 'pc', name: 'gym-pc' },
    side: { kind: 'ph', name: 'gym-ph' },
    mediaLabel: 'Proyecto de ejemplo: la web de un gimnasio, en PC y en móvil',
    demo: { href: 'https://cloakstudiosapp.github.io/MaquietaGym/', site: 'Strong Gym' },
    includes: [
      ['Diseño a tu medida', 'Partimos de tu negocio y de lo que quieres transmitir, no de una web igual que la de al lado.'],
      ['Móvil y PC', 'Se adapta a cada pantalla. En el móvil todo queda a mano: llamar, escribir o reservar.'],
      ['Reservas, carta o formulario', 'Añadimos lo que tu negocio necesite para que el cliente dé el siguiente paso sin salir de la web.'],
      ['Animación y 3D', 'Si encaja contigo, tu web puede tener movimiento y escenas en 3D, como la nuestra.'],
    ],
    steps: [
      ['Idea', 'Hablamos de tu negocio, de tus clientes y de lo que tiene que conseguir la web.'],
      ['Diseño', 'Ves cómo quedará antes de construirla.'],
      ['Desarrollo', 'La hacemos a medida y vas viendo los avances.'],
      ['En marcha', 'Publicada, funcionando y con nosotros cerca.'],
    ],
    faq: [
      ['¿Cuánto cuesta una página web?', 'Depende de lo que necesites: no es lo mismo una web de presentación que una con reservas. Cuéntanos tu caso y te enviamos un presupuesto sin compromiso.'],
      ['Ya tengo una web, ¿se puede renovar?', 'Sí. Vemos qué funciona y qué no de la que tienes, y te proponemos cómo debería ser la nueva.'],
      ['¿Saldrá mi web en Google?', 'La entregamos preparada para que Google la pueda leer. El puesto en el que aparezca depende también de tu competencia, de tus contenidos y del tiempo, así que nadie puede garantizarlo.'],
      ['¿Hace falta que mi negocio esté en Toledo?', 'No. El estudio está en Toledo, pero tu negocio puede estar en cualquier otro sitio.'],
    ],
  },
  {
    id: 'gestion',
    slug: 'app-gestion-negocio',
    nav: 'App para tu negocio',
    title: 'cLoak Studios | App a medida para gestionar tu negocio',
    description: 'Apps de gestión a medida para pymes y negocios: proveedores, facturas y empleados en un solo sitio, desde el móvil o el PC. Deja el papel y el Excel.',
    h1: 'App a medida para gestionar tu negocio',
    lead: 'Deja el papel y el Excel: lleva todo tu negocio desde un solo sitio, en el móvil o en el PC.',
    main: { kind: 'pc', name: 'app-pc' },
    side: { kind: 'ph', name: 'app-ph' },
    mediaLabel: 'Proyecto de ejemplo: una app de gestión con datos inventados, en PC y en móvil',
    includes: [
      ['Los módulos que necesitas', 'Proveedores, facturas, empleados, clientes… Solo lo que usas, sin menús de más.'],
      ['Hecha a cómo trabajas', 'La app se adapta a tu forma de trabajar, y no al revés.'],
      ['Todo se encuentra', 'Buscas un nombre o una factura y lo tienes en segundos, sin abrir carpetas ni hojas de cálculo.'],
      ['Desde cualquier sitio', 'La misma información en el móvil y en el PC, siempre al día.'],
    ],
    steps: [
      ['Idea', 'Nos cuentas cómo llevas hoy el negocio y qué te hace perder tiempo.'],
      ['Diseño', 'Ves las pantallas antes de que empecemos a construirlas.'],
      ['Desarrollo', 'La hacemos por partes y vas viendo los avances.'],
      ['En marcha', 'Empiezas a usarla con nosotros cerca.'],
    ],
    faq: [
      ['¿Cuánto cuesta una app de gestión a medida?', 'Depende de los módulos y de lo que tenga que hacer cada uno. Cuéntanos cómo trabajas y te enviamos un presupuesto sin compromiso.'],
      ['¿En qué se diferencia de un programa de gestión ya hecho?', 'Un programa genérico trae funciones para todo el mundo y tú te adaptas a él. Una app a medida tiene solo lo que usas, con tus nombres y tu orden de trabajo.'],
      ['¿Se puede empezar por algo pequeño?', 'Sí. Podemos empezar por lo que más tiempo te quita y añadir otros módulos más adelante.'],
      ['¿Hay que saber de informática para usarla?', 'No. Se diseña para quien la va a usar cada día, con palabras y pasos que ya conoce.'],
    ],
  },
  {
    id: 'carta',
    slug: 'carta-digital-qr',
    nav: 'Carta digital con QR',
    title: 'cLoak Studios | Carta digital con QR para restaurantes',
    description: 'Carta digital con QR para restaurantes, bares y cafeterías: cambia platos, precios y fotos al instante. Soportes de mesa incluidos y sin descargas.',
    h1: 'Carta digital con QR para restaurantes',
    lead: 'Tus clientes escanean el código de la mesa y ven la carta al momento, siempre con los platos y precios de hoy.',
    main: { kind: 'ph', name: 'burger-ph' },
    side: { kind: 'stand', name: 'soporte-carta' },
    mediaLabel: 'Proyecto de ejemplo: la carta de una hamburguesería en el móvil, junto al soporte de mesa con QR',
    demo: { href: 'https://cloakstudiosapp.github.io/MaquetaHamburgueseria/', site: 'Lumbre & Miga' },
    includes: [
      ['Soportes de mesa', 'Te los entregamos con tu QR ya generado, listos para poner en las mesas.'],
      ['Cambios al instante', '¿Se ha acabado un plato o sube un precio? Lo cambias y la carta se actualiza en todas las mesas.'],
      ['Fotos de tus platos', 'Enseña cómo es lo que sirves, algo que una carta en papel no suele permitir.'],
      ['Sin descargas', 'Se abre con la cámara del móvil o acercándolo al soporte. Tus clientes no instalan nada.'],
    ],
    steps: [
      ['Tu carta', 'Nos pasas los platos, los precios y las fotos que tengas.'],
      ['Diseño', 'Le damos el estilo de tu local y ves cómo queda.'],
      ['Soportes', 'Preparamos los soportes de mesa con tu QR.'],
      ['En la mesa', 'Los colocas, el cliente escanea y ve la carta.'],
    ],
    faq: [
      ['¿Hay que imprimir otro QR cuando cambio la carta?', 'No. El código siempre lleva a la misma dirección: cambias los platos o los precios y el QR sigue siendo el mismo.'],
      ['¿Mis clientes tienen que descargar una app?', 'No. Apuntan con la cámara o acercan el móvil al soporte, y la carta se abre en el navegador.'],
      ['¿Puedo seguir teniendo la carta en papel?', 'Claro, y conviene tener alguna a mano para quien la prefiera o se quede sin batería.'],
      ['¿Cuánto cuesta una carta digital?', 'Depende del número de mesas y de lo que quieras incluir. Cuéntanos cómo es tu local y te enviamos un presupuesto sin compromiso.'],
    ],
  },
  {
    id: 'portfolio',
    slug: 'portfolio-tarjetas-nfc',
    nav: 'Portfolio en tarjetas NFC',
    title: 'cLoak Studios | Tarjetas de visita NFC con tu portfolio',
    description: 'Tarjetas de visita NFC con tu portfolio personal: acercan el móvil y se abre tu web con tus trabajos. Impresas por las dos caras y siempre actualizadas.',
    h1: 'Tarjetas NFC con tu portfolio personal',
    lead: 'Das tu tarjeta, acercan el móvil y se abre tu portfolio, con tus trabajos y la forma de contactarte.',
    main: { kind: 'pc', name: 'portfolio-pc' },
    side: { kind: 'card', name: 'tarjeta-reverso' },
    mediaLabel: 'Proyecto de ejemplo: el portfolio de una creadora 3D ficticia, junto a su tarjeta con NFC',
    includes: [
      ['Tarjetas con NFC', 'Impresas por las dos caras, con el mismo diseño que tu portfolio.'],
      ['Portfolio a tu medida', 'Una web personal con tus trabajos, para verla en el móvil y en el PC.'],
      ['Siempre al día', 'Actualiza tu portfolio cuando quieras: las tarjetas que ya has dado siguen sirviendo.'],
      ['Para que te recuerden', 'En lugar de un papel más, enseñas lo que haces en el momento de conoceros.'],
    ],
    steps: [
      ['Tú', 'Nos cuentas a qué te dedicas y qué trabajos quieres enseñar.'],
      ['Diseño', 'Ves cómo quedarán el portfolio y las dos caras de la tarjeta.'],
      ['Tarjetas', 'Publicamos el portfolio y preparamos las tarjetas para que lo abran.'],
      ['En mano', 'Las das, acercan el móvil y ya están viendo tu trabajo.'],
    ],
    faq: [
      ['¿Qué móviles leen una tarjeta NFC?', 'La mayoría de los actuales, tanto iPhone como Android, sin instalar nada. Basta con acercarlos a la tarjeta.'],
      ['¿Y si el móvil no tiene NFC?', 'Tu portfolio es una web con su propia dirección: también puedes enviarla por mensaje o ponerla en tus redes.'],
      ['¿Para quién es?', 'Para cualquiera que se presente con su trabajo: fotógrafos, diseñadores, arquitectos, comerciales, artistas o autónomos.'],
      ['¿Cuánto cuestan las tarjetas con portfolio?', 'Depende de cuántas tarjetas quieras y de lo que lleve el portfolio. Cuéntanos tu idea y te enviamos un presupuesto sin compromiso.'],
    ],
  },
  {
    id: 'resenas',
    slug: 'placas-nfc-resenas',
    nav: 'Placas NFC para reseñas',
    title: 'cLoak Studios | Placas NFC para reseñas de Google',
    description: 'Placas NFC con QR para conseguir más reseñas en Google: tus clientes acercan el móvil y te dejan su opinión. Ya configuradas y sin descargas.',
    h1: 'Placas NFC para conseguir reseñas',
    lead: 'Tus clientes acercan el móvil a la placa y llegan directos a tu página de reseñas, sin buscar tu negocio.',
    main: { kind: 'ph', name: 'resena-ph' },
    side: { kind: 'stand', name: 'soporte-resenas' },
    mediaLabel: 'Proyecto de ejemplo: un móvil que abre la página de reseñas de un local ficticio, junto a la placa',
    includes: [
      ['Placas ya configuradas', 'Llegan listas para usar: las pones en el mostrador o en la mesa y funcionan.'],
      ['NFC y QR', 'Quien no pueda usar NFC escanea el código de la misma placa.'],
      ['Directo a tu página', 'El cliente no tiene que buscarte: se abre tu página de reseñas y solo le queda escribir.'],
      ['Sin descargas', 'Acercar el móvil y listo. No hay que instalar nada.'],
    ],
    steps: [
      ['Tu negocio', 'Nos dices cuál es tu ficha y cuántas placas necesitas.'],
      ['Placas', 'Las preparamos con tu enlace y tu QR.'],
      ['Mostrador', 'Las colocas donde el cliente paga o se despide.'],
      ['Reseñas', 'Acercan el móvil y te dejan su opinión.'],
    ],
    faq: [
      ['¿Funciona con cualquier móvil?', 'Con la mayoría de los actuales, tanto iPhone como Android. Si alguno no lee NFC, el QR de la placa lleva al mismo sitio.'],
      ['¿Qué necesito para tener una placa de reseñas?', 'Que tu negocio tenga una ficha en Google donde los clientes puedan opinar. Crearla es gratis.'],
      ['¿Puedo ofrecer un descuento a cambio de una reseña?', 'No. Google no permite reseñas a cambio de regalos o descuentos y puede retirarlas. Lo que sí funciona es ponérselo fácil a quien sale contento.'],
      ['¿Cuánto cuesta una placa NFC?', 'Depende de cuántas necesites. Cuéntanos cómo es tu negocio y te enviamos un presupuesto sin compromiso.'],
    ],
  },
];
