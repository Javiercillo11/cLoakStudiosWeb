import { asset } from '../core/assets';

/**
 * Paisaje sonoro: viento de alta montaña ligado al scroll en ambos sentidos.
 * Discreto a propósito: acompaña, no ocupa.
 * - Capa base (ambiente de viento suave y estable): algo más presente arriba, más tenue y grave en el valle.
 * - Capa de nubes (viento ligero con ráfagas): entra al atravesar el mar de nubes y la niebla.
 * En la niebla del bucle las dos capas llegan al mismo nivel en p = 1 y p = 0: el sonido tampoco tiene costura.
 */
/** Volumen general: bajo, de fondo. */
const LEVEL = 0.45;

export class Wind {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private base: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private cloud: { gain: GainNode; filter: BiquadFilterNode } | null = null;

  /** Debe llamarse dentro de un gesto del usuario (clic de «Entrar»). */
  unlock(muted: boolean) {
    if (this.ctx) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    void ctx.resume();
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    // Opus donde se pueda; AAC para Safari
    const ext = new Audio().canPlayType('audio/ogg; codecs="opus"') ? 'ogg' : 'm4a';
    const layer = async (name: string) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 1200; filter.Q.value = 0.4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      filter.connect(gain); gain.connect(this.master!);
      const buf = await ctx.decodeAudioData(await (await fetch(asset(`audio/${name}.${ext}`))).arrayBuffer());
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      src.connect(filter);
      src.start(0, Math.random() * buf.duration * 0.5);
      return { gain, filter };
    };
    layer('viento-nieve').then((l) => (this.base = l)).catch(() => {});
    layer('viento-nubes').then((l) => (this.cloud = l)).catch(() => {});
    this.master.gain.setTargetAtTime(muted ? 0 : LEVEL, ctx.currentTime, 2.5);
    // con la pestaña oculta no suena
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
  }

  /**
   * @param height altitud normalizada (1 cumbre, 0 valle)
   * @param inCloud 0–1, dentro de una nube o de la niebla
   * @param loop niebla del bucle (0–1): iguala el sonido de ambos extremos
   * @param speed velocidad del progreso (|p| por segundo)
   */
  update(height: number, inCloud: number, loop: number, speed: number, muted: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime, k = 0.6; // cambios lentos: nada de golpes de volumen
    this.master.gain.setTargetAtTime(muted ? 0 : LEVEL, t, 0.4);
    const rush = Math.min(1, speed / 0.05);
    // fuera de la niebla manda la altitud; dentro, un nivel común a la cumbre y al valle
    const open = Math.pow(Math.max(0, height), 1.2);
    const level = (0.3 + 0.4 * open) * (1 - loop) + 0.45 * loop;
    if (this.base) {
      this.base.gain.gain.setTargetAtTime(level * (1 - 0.3 * inCloud) + rush * 0.06, t, k);
      this.base.filter.frequency.setTargetAtTime((700 + 3300 * open) * (1 - loop) + 1600 * loop, t, k);
    }
    if (this.cloud) {
      this.cloud.gain.gain.setTargetAtTime(inCloud * 0.3 + rush * 0.04, t, k);
      this.cloud.filter.frequency.setTargetAtTime(800 + 1800 * inCloud, t, k);
    }
  }
}
