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
  /** fijo: pasos de los rayos solares en la bruma (0 = sin rayos) */
  godRays: number;
  /** fijo: pasos del mapa de sombras del relieve (se recorre una vez por posición del sol, no por píxel) */
  shadowSteps: number;
  /** cada cuántos frames se rehace la sombra de las nubes (0 = estática) */
  cloudShadowEvery: number;
  trees: number;
  /** malla y mapas de la montaña */
  lod: 0 | 1 | 2;
  /** El detalle fino de la roca lo ponen las texturas en mosaico: el mapa horneado de 4096² ya no compensa sus 14 MB. */
  heroMaps: 2048 | 1024;
  fullMaps: 2048 | 1024;
  /** máscaras de nieve y caudal de la zona central */
  heroMasks: 2048 | 1024;
  bloom: boolean;
  /** roca a dos escalas más una segunda textura de relieve (15 lecturas triplanares en vez de 6) */
  rockDetail: boolean;
  /** lado de la textura de normales horneada del material en la zona central (el resto va a la mitad) */
  bakeSize: 4096 | 2048;
  /** Tope de píxeles renderizados (millones). Por encima, la imagen se escala: una pantalla 4K no obliga a pintar 8 M de píxeles. */
  maxPixels: number;
}

export const PROFILES: Record<Tier, QualityProfile> = {
  high: { tier: 'high', dpr: 2, supersample: 1.3, cloudScale: 0.25, cloudSteps: [20, 56, 24], lightSteps: 4, cloudDetail: true, godRays: 12, shadowSteps: 96, cloudShadowEvery: 2, trees: 140000, lod: 0, heroMaps: 2048, fullMaps: 2048, heroMasks: 2048, bloom: true, rockDetail: true, bakeSize: 4096, maxPixels: 2.6 },
  medium: { tier: 'medium', dpr: 1.5, supersample: 1.25, cloudScale: 0.25, cloudSteps: [14, 40, 16], lightSteps: 3, cloudDetail: true, godRays: 8, shadowSteps: 72, cloudShadowEvery: 3, trees: 70000, lod: 1, heroMaps: 2048, fullMaps: 1024, heroMasks: 1024, bloom: true, rockDetail: true, bakeSize: 2048, maxPixels: 2.1 },
  // móvil de gama media: nubes a 1/8 y con menos pasos, sin sombras de nube animadas, bosque reducido.
  // La resolución sigue a la pantalla hasta 2× (a 1× un móvil de 3× se ve pixelado); el tope de píxeles y la
  // resolución adaptativa contienen el coste.
  low: { tier: 'low', dpr: 2, supersample: 1, cloudScale: 0.125, cloudSteps: [10, 28, 12], lightSteps: 2, cloudDetail: false, godRays: 0, shadowSteps: 48, cloudShadowEvery: 0, trees: 24000, lod: 2, heroMaps: 2048, fullMaps: 1024, heroMasks: 1024, bloom: true, rockDetail: false, bakeSize: 2048, maxPixels: 0.85 },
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

  constructor(private targetMs: number, private min = 0.6) {}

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
    // Baja pronto y sube con mucha cautela: cada cambio rehace los objetivos de render y se nota como un salto de
    // nitidez, así que es preferible quedarse algo por debajo a oscilar.
    if (this.average > this.targetMs * 1.15) this.scale = Math.max(this.min, this.scale - 0.1);
    else if (this.average < this.targetMs * 0.6) this.scale = Math.min(1, this.scale + 0.1);
    if (prev === this.scale) return false;
    this.cooldown = 300;
    return true;
  }
}

/**
 * Perfil efectivo para un backend. En WebGL 2 el material de la montaña cuesta casi el doble que en WebGPU
 * (medido: 25 ms frente a 13 ms por frame en el perfil medio), así que se renuncia a lo más caro: la segunda
 * escala de roca, los rayos solares y el supersampling.
 */
export function profileFor(backend: 'webgpu' | 'webgl2'): QualityProfile {
  const q = PROFILES[guessTier(backend)];
  return backend === 'webgl2' ? { ...q, supersample: 1, rockDetail: false, godRays: 0 } : q;
}
