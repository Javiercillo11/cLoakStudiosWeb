import type { Telemetry } from '../data/Telemetry';

export interface Card {
  /** posición del punto señalado, en píxeles CSS */
  x: number;
  y: number;
  title: string;
  lines: [string, string][];
  note?: string;
}

/** Estado compartido entre el motor 3D y la interfaz. El motor lo escribe a ~12 Hz; Svelte solo pinta. */
export const ui = $state({
  ready: false,
  /** progreso de la carga, 0–1 */
  progress: 0,
  /** la portada de carga ya se ha fundido */
  gateGone: false,
  entered: false,
  /** capa de datos visible (botón «Datos») */
  data: true,
  /** texto claro sobre escena oscura (noche del valle) */
  light: false,
  p: 0,
  tel: null as Telemetry | null,
  card: null as Card | null,
  /** opacidad del bloque de contacto del plano 7 */
  contact: 0,
  compact: false,
  /** formulario de contacto: abierto (lo pide la interfaz) y avance de la transición 0–1 (lo escribe el motor) */
  form: false,
  formT: 0,
  /** sección «Descubre más» abierta (lo pide la interfaz; More.svelte) */
  more: false,
  /** cuánto tapa la pantalla la niebla de esa sección, 0–1 (lo escribe More.svelte; con 1 la escena no se dibuja) */
  moreCover: 0,
  /** «Bienvenido» y la flecha: opacidad (solo al llegar, antes del primer scroll) */
  welcome: 0,
  /** la animación de la bienvenida está en curso: el scroll queda retenido hasta que acaba (Welcome.svelte) */
  intro: true,
  /** frase de la estación: índice (−1 = ninguna), letras visibles (0–1) y opacidad */
  phrase: -1,
  reveal: 0,
  phraseOpacity: 0,
  /** alto del bloque de la frase en px (Phrase.svelte): el contacto se coloca justo debajo */
  phraseHeight: 0,
  /** altímetro, ya formateado */
  altitude: '',
  /** opacidad del logo en la niebla del bucle */
  logo: 0,
  /** sonido silenciado (se recuerda entre visitas) */
  muted: (() => { try { return localStorage.getItem('espiral:silencio') === '1'; } catch { return false; } })(),
  backend: '',
  error: '',
});
