// Hilo musical. El botón y la base de Web Audio vienen del portfolio (github.com/Javiercillo11/portfolio, ui/Sound.js
// y ui/Corner.js); la música es propia de esta web: electrónica oscura con pulso, sintetizada, sin archivos.
// Bajo a corcheas, bombo suave, platillo a contratiempo y acordes con eco. Los hilos del botón laten con lo que suena.
// Arranca con el primer gesto en la página (antes el navegador no la deja sonar) y recuerda la elección.
import { split } from './split';

const VOLUME = 0.8;
const MUSIC = 0.32;
const BEAT = 60 / 104; // s
const BAR = BEAT * 4;
const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);
/** Re m9, Si♭ maj7, Fa, Do: dos compases cada uno. `root` es la nota del bajo. */
const CHORDS = [
  { root: 38, notes: [57, 60, 64, 65] },
  { root: 34, notes: [57, 58, 62, 65] },
  { root: 41, notes: [57, 60, 65, 67] },
  { root: 36, notes: [55, 60, 62, 64] },
];

class Music {
  /** Encendida; puede estar aún a la espera de un gesto (ver `playing`). */
  on = false;
  onchange = () => {};
  private ctx?: AudioContext;
  private master!: GainNode;
  private bus!: GainNode;
  private padFilter!: BiquadFilterNode;
  private echo!: DelayNode;
  private analyser!: AnalyserNode;
  private samples!: Float32Array<ArrayBuffer>;
  private timer = 0;
  private offTimer = 0;
  private next = 0;
  private bar = 0;
  private noise!: AudioBuffer;
  private drums!: GainNode;
  private bassFilter!: BiquadFilterNode;

  constructor(button: HTMLElement) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend();
      else if (this.on) void this.ctx?.resume();
    });
    // Si se recordaba encendida, el navegador no la deja sonar hasta el primer gesto.
    const events = ['pointerdown', 'pointerup', 'keydown', 'touchend'];
    const unlock = (e: Event) => {
      if (button.contains(e.target as Node)) return; // el botón decide en su propio clic
      if (this.on && this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
      if (this.running) events.forEach((t) => removeEventListener(t, unlock, true));
    };
    events.forEach((t) => addEventListener(t, unlock, true));
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  /** Suena de verdad: es lo que muestra el botón. */
  get playing() {
    return this.on && this.running;
  }

  private build() {
    if (!window.AudioContext) return false;
    const ctx = (this.ctx = new AudioContext());
    ctx.addEventListener('statechange', () => this.onchange());
    const filter = (freq: number) => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = freq;
      return f;
    };
    const gain = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    this.master = gain(0);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.samples = new Float32Array(this.analyser.fftSize);
    // El compresor evita picos cuando coinciden bombo, bajo y acordes.
    this.master.connect(ctx.createDynamicsCompressor()).connect(this.analyser).connect(ctx.destination);

    // Reverb: ruido estéreo que se apaga en 2,2 s.
    const len = Math.round(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
    }
    this.noise = ir;
    const reverb = ctx.createConvolver();
    reverb.buffer = ir;
    reverb.connect(gain(0.35)).connect(this.master);

    this.bus = gain(0);
    const tone = filter(4200);
    this.drums = gain(1);
    this.drums.connect(this.bus);
    this.bassFilter = filter(420);
    this.bassFilter.Q.value = 3;
    this.bassFilter.connect(this.bus);
    this.bus.connect(tone);
    tone.connect(this.master);

    // Filtro de los acordes, que se abre y se cierra muy despacio.
    this.padFilter = filter(900);
    this.padFilter.Q.value = 1.2;
    this.padFilter.connect(this.bus);
    this.padFilter.connect(reverb);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.035;
    lfo.connect(gain(420)).connect(this.padFilter.frequency);
    lfo.start();

    this.echo = ctx.createDelay(2);
    this.echo.delayTime.value = BEAT * 0.75;
    const echoTone = filter(2200);
    this.echo.connect(echoTone).connect(gain(0.38)).connect(this.echo);
    echoTone.connect(this.bus);
    return true;
  }

  private osc(freq: number, k: number, out: AudioNode, t: number, dur: number, type: OscillatorType = 'sine', cents = 0) {
    const o = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = cents;
    g.gain.value = k;
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur);
  }

  /** Envolvente: sube en `attack` y se apaga en `dur`. */
  private env(t: number, vol: number, attack: number, dur: number, ...out: AudioNode[]) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    out.forEach((o) => g.connect(o));
    return g;
  }

  private kick(t: number) {
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.09);
    o.connect(this.env(t, 0.85, 0.004, 0.32, this.drums));
    o.start(t);
    o.stop(t + 0.34);
  }

  private hat(t: number, vol: number) {
    const src = this.ctx!.createBufferSource();
    const f = this.ctx!.createBiquadFilter();
    src.buffer = this.noise;
    f.type = 'highpass';
    f.frequency.value = 7000;
    src.connect(f).connect(this.env(t, vol, 0.002, 0.06, this.drums));
    src.start(t, Math.random() * 0.2);
    src.stop(t + 0.07);
  }

  private bass(m: number, t: number, vol: number) {
    const g = this.env(t, vol, 0.012, BEAT * 0.46, this.bassFilter);
    this.osc(midi(m), 0.5, g, t, BEAT * 0.5, 'sawtooth');
    this.osc(midi(m), 0.8, g, t, BEAT * 0.5);
  }

  private stab(notes: number[], t: number, vol: number) {
    const g = this.env(t, vol, 0.01, 0.42, this.padFilter, this.echo);
    for (const m of notes) {
      this.osc(midi(m), 1, g, t, 0.45, 'sawtooth', -7);
      this.osc(midi(m), 1, g, t, 0.45, 'sawtooth', 7);
    }
  }

  /** Programa el siguiente compás un poco por delante del reloj de audio. */
  private play() {
    clearTimeout(this.timer);
    if (!this.on || !this.ctx) return;
    if (this.running) {
      const t = (this.next = Math.max(this.next, this.ctx.currentTime + 0.1));
      const n = this.bar++;
      const { root, notes } = CHORDS[(n >> 1) % CHORDS.length];
      // Entra por capas: bajo y acordes, luego el bombo y luego el platillo. Cada 16 compases el bombo respira uno.
      const drums = n >= 2 && n % 16 !== 15;
      for (let i = 0; i < 8; i++) {
        const at = t + (i * BEAT) / 2;
        // Cede en el golpe del bombo y salta de octava al final de cada dos compases.
        this.bass(root + (n % 2 && i === 7 ? 12 : 0), at, i % 2 ? 0.42 : 0.26);
        if (drums && i % 2 === 0) this.kick(at);
        if (n >= 4 && i % 2) this.hat(at, 0.1 + Math.random() * 0.04);
      }
      this.stab(notes, t + BEAT * 0.5, 0.05);
      this.stab(notes, t + BEAT * (n % 2 ? 3.25 : 2), 0.035);
      this.next = t + BAR;
    }
    const wait = this.running ? Math.max((this.next - this.ctx.currentTime - 1.2) * 1000, 100) : 300;
    this.timer = window.setTimeout(() => this.play(), wait);
  }

  private ramp(p: AudioParam, to: number, secs: number) {
    const t = this.ctx!.currentTime;
    p.cancelScheduledValues(t);
    p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(to, t + secs);
  }

  enable() {
    if (!this.ctx && !this.build()) return;
    this.on = true;
    clearTimeout(this.offTimer);
    void this.ctx!.resume();
    this.ramp(this.master.gain, VOLUME, 1.2);
    this.ramp(this.bus.gain, MUSIC, 2);
    this.play();
  }

  disable() {
    this.on = false;
    clearTimeout(this.timer);
    if (!this.ctx) return;
    this.ramp(this.master.gain, 0, 0.8);
    this.offTimer = window.setTimeout(() => {
      if (!this.on) void this.ctx!.suspend();
    }, 900);
  }

  /** Volumen de lo que suena ahora, aproximado a 0..1. */
  level() {
    if (!this.running) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.min(Math.sqrt(sum / this.samples.length) * 6, 1);
  }
}

const W = 48;
const MID = 9;
const RAIN = { n: 64, h: 40 };
const THREADS = [
  { ph: 0, f: 0.3, a: 1 },
  { ph: 2.1, f: 0.27, a: 0.85 },
  { ph: 4.2, f: 0.33, a: 0.7 },
  { ph: 1.1, f: 0.22, a: 0.55 },
];

const btn = document.querySelector<HTMLButtonElement>('[data-sound]');
if (btn) {
  const root = document.documentElement;
  const state = btn.querySelector<HTMLElement>('[data-sound-state]')!;
  const paths = [...btn.querySelectorAll('path')];
  const rain = btn.querySelector('canvas')!;
  const ctx = rain.getContext('2d')!;
  const music = new Music(btn);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0;
  let last = 0;
  let amp = 0;
  let phase = 0;
  let glow = 0;
  let level = 0;
  let width = 0;

  /** Una partícula: más probable en el centro; cae despacio y titila. */
  const spawn = (fresh = false) => ({
    x: (Math.random() + Math.random() + Math.random()) / 3,
    y: fresh ? Math.random() * RAIN.h : -2 - Math.random() * 6,
    v: 4 + Math.random() * 10,
    len: 2 + Math.random() * 7,
    a: 0.35 + Math.random() * 0.65,
    tw: Math.random() * 6.28,
    tws: 2 + Math.random() * 5,
  });
  const drops = Array.from({ length: RAIN.n }, () => spawn(true));

  const size = () => {
    const pr = Math.min(devicePixelRatio || 1, 2);
    width = rain.offsetWidth;
    rain.width = Math.max(1, Math.round(width * pr));
    rain.height = Math.round(RAIN.h * pr);
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
  };

  function drawRain(dt: number) {
    ctx.clearRect(0, 0, width, RAIN.h);
    if (glow < 0.01) return;
    // Luz cálida de la puerta sobre negro; sobre el lado blanco, trazos negros.
    const color = root.classList.contains('on-light') && split.matches ? '5, 5, 5' : '255, 232, 206';
    for (const d of drops) {
      d.y += d.v * dt * (0.7 + level);
      d.tw += d.tws * dt;
      if (d.y - d.len > RAIN.h) {
        if (!music.playing) continue;
        Object.assign(d, spawn());
      }
      const edge = Math.sqrt(1 - Math.abs(d.x - 0.5) * 2);
      const fall = (1 - Math.min(Math.max(d.y / RAIN.h, 0), 1)) ** 0.7;
      const a = Math.min(1, d.a * edge * fall * (0.55 + 0.45 * Math.sin(d.tw)) * glow * (1.5 + 1.2 * level));
      if (a < 0.01) continue;
      const x = Math.round(d.x * width) + 0.5;
      const grad = ctx.createLinearGradient(0, d.y - d.len, 0, d.y);
      grad.addColorStop(0, `rgba(${color}, 0)`);
      grad.addColorStop(1, `rgba(${color}, ${a.toFixed(3)})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, d.y - d.len);
      ctx.lineTo(x, d.y);
      ctx.stroke();
    }
  }

  function drawThreads() {
    paths.forEach((p, k) => {
      const th = THREADS[k];
      let d = `M2 ${MID}`;
      for (let x = 2; x <= W - 2; x += 1.5) {
        const env = Math.sin((Math.PI * (x - 2)) / (W - 4)); // los extremos se juntan, como un cordón trenzado
        const y = MID + 5.2 * amp * th.a * env * Math.sin(x * th.f - phase * (1 + k * 0.15) + th.ph);
        d += `L${x.toFixed(1)} ${y.toFixed(2)}`;
      }
      p.setAttribute('d', d);
    });
  }

  function tick(now: number) {
    raf = 0;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    level = music.level();
    const target = music.playing ? 0.6 + 0.4 * level : 0;
    amp += (target - amp) * (1 - Math.exp(-dt * 5));
    glow += (+music.playing - glow) * (1 - Math.exp(-dt * 2.5));
    if (!calm) phase += dt * 3.2;
    const rest = !music.playing && amp < 0.01 && glow < 0.01;
    if (rest) amp = glow = 0;
    drawThreads();
    drawRain(calm ? 0 : dt);
    if (!rest) wake();
  }
  function wake() {
    if (raf) return;
    if (!last || performance.now() - last > 100) last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  const sync = () => {
    btn.setAttribute('aria-pressed', String(music.playing));
    state.textContent = music.playing ? 'On' : 'Off';
    wake();
  };
  music.onchange = sync;
  btn.addEventListener('click', () => {
    if (music.playing) music.disable();
    else music.enable();
    try {
      if (music.on) localStorage.removeItem('sound');
      else localStorage.setItem('sound', `off:${Date.now()}`);
    } catch { /* sin almacenamiento */ }
    sync();
  });
  // Encendida salvo que se haya apagado en las últimas 24 h. El navegador no la deja sonar hasta el primer gesto.
  let muted = false;
  try {
    const at = Number(localStorage.getItem('sound')?.match(/^off:(\d+)$/)?.[1] ?? 0);
    muted = Date.now() - at < 24 * 60 * 60 * 1000;
    if (!muted) localStorage.removeItem('sound');
  } catch { /* sin almacenamiento */ }
  if (!muted) music.enable();
  size();
  addEventListener('resize', size);
  sync();
}
