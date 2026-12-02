import Lenis from 'lenis';

/**
 * Scroll virtual (Lenis) + límite de velocidad del progreso (plan §3.1):
 * un trackpad agresivo no atraviesa la fractura en un segundo.
 * Bucle: al llegar al final, vuelve a 0 (el plano 11 acaba en negro, el 0 es negro).
 */
export class ScrollController {
  readonly lenis: Lenis;
  /** progreso mostrado (limitado en velocidad) */
  progress = 0;
  /** progreso que pide el scroll */
  target = 0;
  /** máx. progreso por segundo (≈ 1/25 → recorrido completo en ≥ 25 s) */
  maxSpeed = 0.04;
  private wrapping = false;

  constructor() {
    this.lenis = new Lenis({ lerp: 0.06, wheelMultiplier: 0.7, touchMultiplier: 1.2, autoRaf: false });
    this.lenis.on('scroll', () => {
      const max = this.lenis.limit || 1;
      this.target = Math.min(1, Math.max(0, this.lenis.scroll / max));
      if (this.target >= 0.9995 && this.progress > 0.999 && !this.wrapping) this.wrap();
    });
  }

  private wrap() {
    this.wrapping = true;
    this.lenis.scrollTo(0, { immediate: true, force: true });
    this.target = 0;
    this.progress = 0;
    requestAnimationFrame(() => (this.wrapping = false));
  }

  /** Salta sin limitador (depuración: atajo a un plano). */
  jump(p: number) {
    const max = this.lenis.limit || 1;
    this.lenis.scrollTo(p * max, { immediate: true, force: true });
    this.target = this.progress = p;
  }

  update(timeMs: number, dt: number) {
    this.lenis.raf(timeMs);
    const step = this.maxSpeed * dt;
    const d = this.target - this.progress;
    this.progress += d > step ? step : d < -step ? -step : d;
  }
}
