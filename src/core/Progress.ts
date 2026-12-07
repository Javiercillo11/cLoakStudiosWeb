import Lenis from 'lenis';
import { params } from './params';

/** Longitud de una vuelta completa en píxeles de scroll (≈ 90 s a ritmo tranquilo). */
export const LOOP_PIXELS = 60000;

/**
 * Scroll infinito (Lenis) → progreso p ∈ [0,1).
 * - Avanzar baja, retroceder sube; la cámara nunca se mueve sola.
 * - `raw` es el progreso acumulado sin envolver que pide el scroll; `value` lo sigue con un
 *   límite de velocidad para que el bucle no pueda cruzarse en un solo frame.
 * - `wrapped` vale true el frame en que p cruza 1→0 o 0→1 (para reiniciar la reproyección temporal).
 */
/** Máximo adelanto del scroll sobre la cámara, en fracción de vuelta. */
const LEAD = 0.045;

export class Progress {
  readonly lenis: Lenis | null;
  /** progreso acumulado mostrado (sin envolver) */
  unwrapped = 0;
  /** progreso mostrado en [0,1) */
  value = 0;
  /** velocidad en progreso por segundo (con signo) */
  velocity = 0;
  wrapped = false;
  /** vuelta completa en ≥ 14 s aunque el usuario lance el scroll: el bucle nunca se cruza de un salto */
  maxSpeed = 1 / 14;
  private target = 0;

  constructor(spacer: HTMLElement) {
    spacer.style.height = `${LOOP_PIXELS + innerHeight}px`;
    addEventListener('resize', () => (spacer.style.height = `${LOOP_PIXELS + innerHeight}px`));
    if (params.p !== null) {
      this.lenis = null;
      this.unwrapped = this.target = params.p;
      this.value = params.p - Math.floor(params.p);
      return;
    }
    this.lenis = new Lenis({
      // cada clic de rueda avanza un tramo perceptible (≈ 0,005 de vuelta: unos 5 fotogramas de los tramos renderizados) y
      // frena con suavidad: un lerp más bajo alarga la deceleración final en lugar de pararse en seco
      infinite: true, syncTouch: true, lerp: 0.05, wheelMultiplier: 3, touchMultiplier: 1.7, autoRaf: false,
      // La cámara nunca se mueve sola: el scroll no puede acumular más recorrido pendiente que un tramo corto.
      // Lo que exceda se descarta, así al soltar la rueda el descenso se detiene enseguida.
      virtualScroll: (e) => {
        const l = this.lenis;
        if (!l) return true;
        const queued = l.targetScroll - l.animatedScroll;
        return !(Math.abs(queued) > LEAD * (l.limit || LOOP_PIXELS) && Math.sign(queued) === Math.sign(e.deltaY));
      },
    });
    this.lenis.stop();
  }

  start() { this.lenis?.start(); }

  /** Salta a un punto del recorrido (depuración y enlaces internos). */
  jump(p: number) {
    // un salto que cambia de vuelta cuenta como cruce del bucle en el siguiente frame
    if (Math.floor(p) !== Math.floor(this.unwrapped)) this.jumped = true;
    this.target = this.unwrapped = p;
    this.value = p - Math.floor(p);
  }
  private jumped = false;
  private prevScroll: number | null = null;

  update(timeMs: number, dt: number) {
    this.wrapped = this.jumped;
    this.jumped = false;
    if (!this.lenis) { this.velocity = 0; return; }
    this.lenis.raf(timeMs);
    // El recorrido es una rueda: se acumula el avance del scroll por diferencias, tomando siempre el camino corto
    // alrededor del bucle. Así da igual cuándo reajuste Lenis su posición interna al dar la vuelta:
    // llegar al final continúa en el principio y nunca se «rebobina».
    const limit = this.lenis.limit || LOOP_PIXELS, scroll = this.lenis.scroll;
    if (this.prevScroll !== null) {
      let d = scroll - this.prevScroll;
      d -= limit * Math.round(d / limit);
      this.target += d / limit;
    }
    this.prevScroll = scroll;
    // el objetivo no se adelanta más de un tramo corto: al soltar el scroll la cámara se detiene enseguida
    this.target = Math.min(this.unwrapped + LEAD, Math.max(this.unwrapped - LEAD, this.target));
    const step = this.maxSpeed * Math.min(dt, 0.1);
    const d = this.target - this.unwrapped;
    const move = d > step ? step : d < -step ? -step : d;
    const before = Math.floor(this.unwrapped);
    this.unwrapped += move;
    this.velocity = dt > 0 ? move / dt : 0;
    if (Math.floor(this.unwrapped) !== before) this.wrapped = true;
    this.value = this.unwrapped - Math.floor(this.unwrapped);
  }
}
