import type { Renderer } from './renderer';

export interface QualityHooks {
  /** Paso 2: materiales simples. */
  simplifyMaterials(): void;
  /** Paso 3: render de respaldo. */
  fallback(): void;
}

/**
 * Calidad adaptativa. Mide el tiempo medio de frame en ventanas y, si no se
 * alcanza el objetivo, degrada por pasos: pixel ratio → material → respaldo.
 */
export class Quality {
  private samples = 0;
  private acc = 0;
  private step = 0;
  private strikes = 0;
  private readonly budget: number;

  constructor(
    private renderer: Renderer,
    private hooks: QualityHooks,
  ) {
    // 60 fps en escritorio, 30 fps en móvil; margen del 35 %.
    this.budget = (renderer.isMobile ? 1 / 30 : 1 / 60) * 1.35;
  }

  sample(dt: number) {
    // Se ignoran saltos (cambio de pestaña, GC) para no degradar por un pico.
    if (dt > 0.09) return;
    this.acc += dt;
    if (++this.samples < 90) return;
    const avg = this.acc / this.samples;
    this.samples = 0;
    this.acc = 0;
    if (avg <= this.budget) {
      this.strikes = 0;
      return;
    }
    if (++this.strikes < 2) return;
    this.strikes = 0;
    this.degrade();
  }

  private degrade() {
    if (this.renderer.lowerPixelRatio()) return;
    this.step++;
    if (this.step === 1) this.hooks.simplifyMaterials();
    else if (this.step === 2) this.hooks.fallback();
  }
}
