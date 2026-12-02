import { SHOTS, smoothstep, type Story } from '../core/Timeline';

/**
 * Motor de audio ligado al scroll (plan §5).
 * PLACEHOLDER SINTÉTICO: drones generados con osciladores hasta recibir las
 * capas del diseñador sonoro (OGG Opus + M4A). La arquitectura ya es la final:
 * - 4 drones (uno por acto) siempre sonando; el scroll mueve su gain.
 * - Tono que gana armónicos con el progreso (plano 2 → acorde del plano 10).
 * - One-shots al cruzar umbrales EN AMBAS DIRECCIONES (buffer invertido al retroceder).
 * - Silencios de los planos 7–8 como automatización del gain maestro.
 */
const ACTS = [
  { from: 0.0, to: 0.31, notes: [55, 82.4] },
  { from: 0.31, to: 0.67, notes: [65.4, 98] },
  { from: 0.67, to: 0.86, notes: [73.4, 110] },
  { from: 0.86, to: 1.0, notes: [55, 130.8] },
];

const THRESHOLDS = [SHOTS[9].range[0] + 0.01, SHOTS[10].range[0] + 0.01, SHOTS[10].range[0] + 0.04];

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private acts: GainNode[] = [];
  private toneFilter!: BiquadFilterNode;
  private toneGain!: GainNode;
  private hit!: AudioBuffer;
  private hitReversed!: AudioBuffer;
  private lastP = 0;
  private lastShot = 0;
  muted = false;

  constructor() {
    try { this.muted = localStorage.getItem('genesis-muted') === '1'; } catch { /* sin storage */ }
  }

  /** Se llama dentro del clic de «Entrar» (desbloqueo obligatorio del navegador). */
  async start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    for (const act of ACTS) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      for (const [i, f] of act.notes.entries()) {
        for (const det of [-6, 5]) {
          const o = ctx.createOscillator();
          o.type = i === 0 ? 'sine' : 'triangle';
          o.frequency.value = f;
          o.detune.value = det;
          const og = ctx.createGain();
          og.gain.value = i === 0 ? 0.2 : 0.06;
          o.connect(og).connect(lp);
          o.start();
        }
      }
      lp.connect(g).connect(this.master);
      this.acts.push(g);
    }

    // tono: nace en el plano 2 y se abre hasta el acorde del plano 10
    this.toneGain = ctx.createGain();
    this.toneGain.gain.value = 0;
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.Q.value = 2;
    for (const f of [220, 277.2, 329.6, 440]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = 0.03;
      o.connect(og).connect(this.toneFilter);
      o.start();
    }
    this.toneFilter.connect(this.toneGain).connect(this.master);

    // one-shot "materia": ruido filtrado con caída; versión invertida pre-generada
    const len = Math.floor(ctx.sampleRate * 1.4);
    this.hit = ctx.createBuffer(1, len, ctx.sampleRate);
    this.hitReversed = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.hit.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      lp += ((Math.random() * 2 - 1) - lp) * 0.08;
      d[i] = lp * Math.exp(-t * 4) * 1.6 + Math.sin(t * 2 * Math.PI * 58) * Math.exp(-t * 3) * 0.5;
    }
    this.hitReversed.getChannelData(0).set(Array.from(d).reverse());
  }

  setMuted(m: boolean) {
    this.muted = m;
    try { localStorage.setItem('genesis-muted', m ? '1' : '0'); } catch { /* sin storage */ }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.2);
  }

  private oneShot(reverse: boolean) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShot < 0.25) return; // limitador de disparo
    this.lastShot = now;
    const src = this.ctx.createBufferSource();
    src.buffer = reverse ? this.hitReversed : this.hit;
    const g = this.ctx.createGain();
    g.gain.value = 0.5;
    src.connect(g).connect(this.master);
    src.start();
  }

  update(s: Story) {
    if (!this.ctx) return;
    const p = s.progress;
    const t = this.ctx.currentTime;
    ACTS.forEach((a, i) => {
      const fade = 0.03;
      const g = smoothstep(a.from - fade, a.from + fade, p) * (1 - smoothstep(a.to - fade, a.to + fade, p));
      this.acts[i].gain.setTargetAtTime(g, t, 0.15);
    });
    const toneAmt = smoothstep(0.1, 0.17, p) * (1 - smoothstep(0.86, 0.95, p));
    this.toneGain.gain.setTargetAtTime(toneAmt * 0.5, t, 0.2);
    this.toneFilter.frequency.setTargetAtTime(200 + Math.pow(smoothstep(0.1, 0.8, p), 2) * 3200, t, 0.2);
    // silencios: planos 7–8
    const hush = 1 - 0.75 * Math.max(s.macro, s.floor);
    if (!this.muted) this.master.gain.setTargetAtTime(0.6 * hush, t, 0.3);

    for (const th of THRESHOLDS) {
      if (this.lastP < th && p >= th) this.oneShot(false);
      else if (this.lastP > th && p <= th) this.oneShot(true);
    }
    this.lastP = p;
  }
}
