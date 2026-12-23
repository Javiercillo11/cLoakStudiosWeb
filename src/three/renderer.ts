import { WebGLRenderer, ACESFilmicToneMapping, SRGBColorSpace } from 'three';

export type FrameFn = (dt: number, time: number) => void;

/**
 * Único renderer de la página. Gestiona tamaño, pixel ratio y un bucle que se
 * detiene cuando la pestaña está oculta o nadie necesita dibujar.
 */
export class Renderer {
  readonly gl: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly isMobile = matchMedia('(max-width: 47.99rem), (pointer: coarse)').matches;
  width = 1;
  height = 1;

  private maxRatio: number;
  private ratio: number;
  private raf = 0;
  private last = 0;
  private running = false;
  private wanted = true;
  private frame: FrameFn = () => {};
  private onResize: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new WebGLRenderer({
      canvas,
      antialias: true,
      // Transparente: el canvas va por encima de la página y solo pinta los objetos.
      alpha: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.gl.setClearColor(0x000000, 0);
    this.gl.toneMapping = ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.outputColorSpace = SRGBColorSpace;

    this.maxRatio = this.isMobile ? 1.5 : 2;
    this.ratio = Math.min(devicePixelRatio || 1, this.maxRatio);
    this.resize();

    let t = 0;
    addEventListener('resize', () => {
      clearTimeout(t);
      t = window.setTimeout(() => this.resize(), 120);
    });
    document.addEventListener('visibilitychange', () => this.sync());
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.stop();
      document.documentElement.classList.remove('webgl');
    });
  }

  get pixelRatio() {
    return this.ratio;
  }

  /** Devuelve false si ya no se puede bajar más. */
  lowerPixelRatio(): boolean {
    if (this.ratio <= 1) return false;
    this.ratio = Math.max(1, this.ratio - 0.25);
    this.resize();
    return true;
  }

  resize() {
    // El canvas es fijo a pantalla completa; se usa su caja real para no depender de vh móviles.
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.width = w;
    this.height = h;
    this.gl.setPixelRatio(this.ratio);
    this.gl.setSize(w, h, false);
    this.onResize.forEach((fn) => fn());
  }

  addResizeListener(fn: () => void) {
    this.onResize.push(fn);
  }

  setFrame(fn: FrameFn) {
    this.frame = fn;
  }

  /** La escena pide dibujar (true) o declara que no hay nada visible (false). */
  setWanted(wanted: boolean) {
    if (this.wanted === wanted) return;
    this.wanted = wanted;
    this.sync();
  }

  start() {
    this.sync();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private sync() {
    const should = this.wanted && !document.hidden;
    if (should && !this.running) {
      this.running = true;
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    } else if (!should && this.running) {
      this.stop();
    }
  }

  private tick = (now: number) => {
    if (!this.running) return;
    // Al reanudar, la marca del primer fotograma puede ser anterior a `last`: nunca tiempo negativo.
    const dt = Math.min(Math.max(0, now - this.last) / 1000, 0.1);
    this.last = now;
    this.frame(dt, now / 1000);
    this.raf = requestAnimationFrame(this.tick);
  };
}
