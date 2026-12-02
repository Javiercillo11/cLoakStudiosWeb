import { params } from './params';

export type Tier = 'high' | 'medium' | 'low';

/** Lo que cambia con el nivel de calidad. Lo marcado como «fijo» se compila en los shaders y no cambia en caliente. */
export interface QualityProfile {
  tier: Tier;
  /** tope de la resolución de render (en píxeles por píxel CSS) */
  dpr: number;
  /** supersampling: factor sobre el pixel ratio del dispositivo. En pantallas normales (dpr 1) la montaña se
   *  dibuja a más resolución de la que se muestra, lo que elimina el dentado y el centelleo del detalle fino. */
  supersample: number;
  /** escala del pase de nubes (1/4 en escritorio, 1/8 en móvil) */
  cloudScale: number;
  /** pasos de raymarching por capa: niebla, mar de nubes, nubes altas */
  cloudSteps: [number, number, number];
  /** fijo: muestras hacia la luz y erosión de detalle */
  lightSteps: number;
  cloudDetail: boolean;
  /** fijo: pasos del mapa de sombras del relieve (se recorre una vez por posición del sol, no por píxel) */
  shadowSteps: number;
  /** cada cuántos frames se rehace la sombra de las nubes (0 = estática) */
  cloudShadowEvery: number;
  trees: number;
  /** malla y mapas de la montaña */
  lod: 0 | 1 | 2;
  heroMaps: 4096 | 2048 | 1024;
  fullMaps: 2048 | 1024;
  /** máscaras de nieve y caudal de la zona central */
  heroMasks: 2048 | 1024;
  bloom: boolean;
}

export const PROFILES: Record<Tier, QualityProfile> = {
  high: { tier: 'high', dpr: 2, supersample: 1.3, cloudScale: 0.25, cloudSteps: [20, 56, 24], lightSteps: 4, cloudDetail: true, shadowSteps: 96, cloudShadowEvery: 2, trees: 140000, lod: 0, heroMaps: 4096, fullMaps: 2048, heroMasks: 2048, bloom: true },
  medium: { tier: 'medium', dpr: 1.5, supersample: 1.25, cloudScale: 0.25, cloudSteps: [14, 40, 16], lightSteps: 3, cloudDetail: true, shadowSteps: 72, cloudShadowEvery: 3, trees: 70000, lod: 1, heroMaps: 2048, fullMaps: 1024, heroMasks: 1024, bloom: true },
  // móvil de gama media: nubes a 1/8 y con menos pasos, sin sombras de nube animadas, bosque reducido
  low: { tier: 'low', dpr: 1, supersample: 1, cloudScale: 0.125, cloudSteps: [10, 28, 12], lightSteps: 2, cloudDetail: false, shadowSteps: 48, cloudShadowEvery: 0, trees: 24000, lod: 2, heroMaps: 2048, fullMaps: 1024, heroMasks: 1024, bloom: true },
};

/** Estimación inicial por dispositivo; la medición real del plano 1 la corrige después. */
export function guessTier(backend: 'webgpu' | 'webgl2'): Tier {
  if (params.quality) return params.quality;
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);
  if (mobile) return 'low';
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  if (backend === 'webgl2' || mem <= 4 || navigator.hardwareConcurrency <= 4) return 'medium';
  return 'high';
}

/**
 * Resolución adaptativa en caliente: media de los últimos 60 frames.
 * Si el frame se pasa del objetivo baja un escalón; si sobra margen, sube. Con histéresis para no oscilar.
 */
export class AdaptiveScale {
  private samples = new Float32Array(60);
  private i = 0;
  private filled = false;
  private cooldown = 0;
  /** factor sobre el pixel ratio base, entre `min` y 1 */
  scale = 1;
  /** media actual en ms */
  average = 0;

  constructor(private targetMs: number, private min = 0.55) {}

  /** Devuelve true si la escala ha cambiado. */
  sample(frameMs: number): boolean {
    if (frameMs > 250) return false; // pestaña en segundo plano o carga: no cuenta
    this.samples[this.i] = frameMs;
    this.i = (this.i + 1) % 60;
    if (this.i === 0) this.filled = true;
    if (!this.filled) return false;
    if (--this.cooldown > 0) return false;
    let s = 0;
    for (let k = 0; k < 60; k++) s += this.samples[k];
    this.average = s / 60;
    const prev = this.scale;
    if (this.average > this.targetMs * 1.12) this.scale = Math.max(this.min, this.scale - 0.1);
    else if (this.average < this.targetMs * 0.72) this.scale = Math.min(1, this.scale + 0.1);
    if (prev === this.scale) return false;
    this.cooldown = 120;
    return true;
  }
}
