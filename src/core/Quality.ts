import { getGPUTier } from 'detect-gpu';

/** Niveles de calidad (plan §6.2). */
export type Tier = 'high' | 'medium' | 'low' | 'static';

export interface QualityProfile {
  tier: Tier;
  particles: number;
  maxDpr: number;
  dof: boolean;
  floorResolution: number;
  bloom: boolean;
}

export const PROFILES: Record<Exclude<Tier, 'static'>, QualityProfile> = {
  high: { tier: 'high', particles: 200_000, maxDpr: 2, dof: true, floorResolution: 0.5, bloom: true },
  medium: { tier: 'medium', particles: 100_000, maxDpr: 1.5, dof: true, floorResolution: 0.25, bloom: true },
  low: { tier: 'low', particles: 50_000, maxDpr: 1.25, dof: false, floorResolution: 0.25, bloom: true },
};

export function prefersStatic(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export async function detectTier(): Promise<Exclude<Tier, 'static'>> {
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced === 'high' || forced === 'medium' || forced === 'low') return forced;
  try {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500));
    const gpu = await Promise.race([getGPUTier(), timeout]);
    if (gpu.isMobile) return 'low';
    return gpu.tier >= 3 ? 'high' : gpu.tier === 2 ? 'medium' : 'low';
  } catch {
    return /Mobi|Android/i.test(navigator.userAgent) ? 'low' : 'medium';
  }
}

/**
 * DPR adaptativo en caliente (plan §6.2): media de 60 frames; si baja del
 * objetivo se reduce un escalón, si sobra margen se sube.
 */
export class AdaptiveDpr {
  private samples = new Float32Array(60);
  private i = 0;
  private filled = false;
  private cooldown = 0;
  dpr: number;

  constructor(private readonly max: number, private readonly targetMs: number, private readonly min = 0.75) {
    this.dpr = Math.min(devicePixelRatio, max);
  }

  /** Devuelve true si el DPR ha cambiado. */
  sample(frameMs: number): boolean {
    this.samples[this.i] = frameMs;
    this.i = (this.i + 1) % 60;
    if (this.i === 0) this.filled = true;
    if (!this.filled || --this.cooldown > 0) return false;
    let sum = 0;
    for (let k = 0; k < 60; k++) sum += this.samples[k];
    const avg = sum / 60;
    const prev = this.dpr;
    if (avg > this.targetMs * 1.08) this.dpr = Math.max(this.min, this.dpr - 0.25);
    else if (avg < this.targetMs * 0.7) this.dpr = Math.min(this.max, Math.min(devicePixelRatio, this.dpr + 0.25));
    if (prev !== this.dpr) {
      this.cooldown = 90;
      return true;
    }
    return false;
  }
}
