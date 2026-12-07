import { SERVICE_LABELS } from '../lib/contact/schema';

/**
 * Textos de la sección «Descubre más» (More.svelte).
 * PROVISIONAL: redactados como borrador; lo marcado con `provisional: true` y los huecos de foto y proyectos
 * están pendientes del contenido definitivo.
 */
export const SERVICES = [
  { id: 'web', label: SERVICE_LABELS.web, text: 'Diseño y desarrollo a medida, sin plantillas: rápida, clara y pensada para que tus clientes te encuentren y te escriban.' },
  { id: 'inmersiva', label: SERVICE_LABELS.inmersiva, text: 'Experiencias en tiempo real, como esta montaña: una web que se recorre y se recuerda.' },
  { id: 'app', label: SERVICE_LABELS.app, text: 'Software a medida para el día a día de tu negocio: clientes, reservas, pedidos o lo que hoy llevas en hojas de cálculo.' },
  { id: 'qr', label: SERVICE_LABELS.qr, text: 'Un código en tu mostrador que lleva directamente a tus reseñas: más opiniones con menos esfuerzo.' },
] as const;

export const ABOUT = {
  provisional: true,
  kicker: 'El estudio',
  title: 'Quién está detrás',
  /** hueco de la foto: ruta de la imagen cuando la haya */
  photo: '' as string,
  paragraphs: [
    'cLoak Studios es un estudio pequeño de diseño y desarrollo web. Quien te responde es quien diseña y programa tu proyecto: sin intermediarios y con trato directo de principio a fin.',
    'Cada trabajo empieza por entender el negocio y termina en algo hecho a medida, cuidado en el detalle y fácil de mantener.',
  ],
} as const;

export const PROJECTS: readonly { name: string; kind: string; provisional?: boolean }[] = [
  { name: 'Espiral', kind: 'Esta web · inmersiva 3D' },
  { name: 'Proyecto 02', kind: 'Próximamente', provisional: true },
  { name: 'Proyecto 03', kind: 'Próximamente', provisional: true },
];
