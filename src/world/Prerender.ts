/**
 * Tramos prerrenderizados: secuencias de imágenes de Blender/Cycles (tools/prerender) que avanzan con el mismo
 * progreso p que la cámara en tiempo real. Se dibujan en un lienzo 2D encima de la escena WebGPU.
 *
 * - Cada tramo (CHUNKS en journey.ts) empieza y acaba con la cámara dentro de una nube. El cambio al siguiente
 *   tramo, o a la escena en tiempo real tras el último, es un fundido corto entre dos imágenes casi blancas.
 * - Solo se descarga lo que se va a ver: el tramo actual y, cuando se ha recorrido una parte, el siguiente.
 *   Los tramos lejanos se sueltan de memoria.
 * - Antes del primer tramo (niebla del bucle) se queda en su primer fotograma bajo la niebla.
 * - Mientras un tramo tapa la pantalla, la escena en tiempo real no hace falta (`covers`).
 */
import { CHUNKS, FORM_TURN, FORM_WIDE, SKY_CLEAR, cloudWhite, loopFog, smoothstep, wrap01 } from './journey';

interface Manifest {
  p0: number; p1: number; frames: number;
  /** progreso (o t del formulario) de cada fotograma: la cámara con la que se renderizó */
  p?: number[];
  sets: { width: number; height: number; ext: string; bytes: number }[];
  /** máscara de nube por fotograma (blanco la roca), a baja resolución: mask/NNNN.<ext> */
  masks?: { width: number; height: number; ext: string; count?: number };
  /** cielo transparente: la web pone su cielo, sus nubes y su bruma (valle, fondo y formulario) */
  alpha?: boolean;
}

/**
 * Fotograma que dibuja la GPU. `overlay`: con cielo, nubes y bruma en tiempo real encima (Compositor.renderOverlay);
 * `rt` 0–1 su peso; `alpha`: el fotograma trae el cielo transparente; `form`: es de la animación del formulario.
 */
export interface GpuFrame { frame: SeqFrame; fog: number; dx: number; dy: number; overlay: boolean; rt: number; alpha: boolean; form: boolean }

/** Fotograma listo para dibujar. */
/** `maskFade`: peso de la máscara; baja a 0 en los últimos fotogramas que la tienen (ladera: al abrirse el mar). */
/** `p`: progreso exacto del fotograma (t en el formulario); las nubes y la bruma en tiempo real usan su cámara. */
export interface SeqFrame { bmp: ImageBitmap; mask: ImageBitmap | null; maskFade: number; key: string; p: number }

/** Blanco de la niebla del bucle y de la portada (#f2f4f6). */
const FOG = [242, 244, 246];
/**
 * Mirada del cursor en los tramos prerrenderizados: la imagen se desplaza lo mismo que gira la cámara en tiempo
 * real (±3°, main.ts LOOK_DEG). Para tener margen se dibuja un 10 % más grande que la pantalla.
 */
const LOOK_SHIFT = (3 * Math.PI) / 180;
export const OVERSCAN = 1.1;
/** Campo de visión vertical de los renders (grados). */
const FOV = 48;
/**
 * Desplazamiento vertical del dibujo por la mirada (positivo = baja la imagen y se ve más de arriba). Va sesgado hacia
 * arriba: en la cima el pico queda junto al borde superior del render y el margen de la mirada no debe cortarlo.
 */
function lookShiftY(my: number, ly: number, focal: number) {
  return Math.min(my, Math.max(0.5 * my, 0.8 * my - ly * LOOK_SHIFT * 0.7 * focal));
}
/** Mitad del fundido de cambio de tramo, en p: cae entero dentro de la nube, con la imagen ya blanca (cloudWhite). */
const SWAP = 0.0015;

/** Una secuencia: descarga por orden de llegada al scroll y ventana de imágenes decodificadas. */
class Sequence {
  m: Manifest | null = null;
  private set: Manifest['sets'][number] | null = null;
  private blobs: (Blob | null)[] = [];
  private maskBlobs: (Blob | null)[] = [];
  private bitmaps = new Map<number, ImageBitmap>();
  private masks = new Map<number, ImageBitmap>();
  private decoding = new Set<number>();
  private loading = false;
  private aborted = false;
  /** generación de descarga: una descarga soltada (release) y vuelta a empezar no deja trabajadores de la anterior */
  private gen = 0;
  private dir = 1;
  private last = 0;
  loaded = 0;
  failed = false;

  constructor(readonly id: string, readonly from: number, readonly to: number, private window: number) {}

  get started() { return this.loading; }

  /** Descarga: primero uno de cada 16 fotogramas desde el principio, luego de cada 8… así enseguida hay tramo. */
  async load() {
    if (this.loading) return;
    this.loading = true; this.aborted = false;
    const gen = ++this.gen;
    try {
      const base = `${import.meta.env.BASE_URL}assets/${this.id}/`;
      const m: Manifest = this.m ?? await fetch(`${base}manifest.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const need = Math.max((innerWidth * dpr) / (16 / 9), innerHeight * dpr);
      const bySize = m.sets.slice().sort((a, b) => a.height - b.height);
      this.set = bySize.find((s) => s.height >= need * 0.9) ?? bySize[bySize.length - 1];
      this.m = m;
      if (this.blobs.length !== m.frames) { this.blobs = new Array(m.frames).fill(null); this.maskBlobs = new Array(m.frames).fill(null); }
      const order: number[] = [];
      for (let step = 16; step >= 1; step >>= 1) for (let i = 0; i < m.frames; i += step) if (!order.includes(i)) order.push(i);
      let next = 0;
      const worker = async () => {
        while (next < order.length && !this.aborted && gen === this.gen) {
          const i = order[next++];
          if (this.blobs[i]) continue;
          const r = await fetch(`${base}${this.set!.height}/${String(i).padStart(4, '0')}.${this.set!.ext}`);
          if (!r.ok) throw new Error(`${this.id}: fotograma ${i} (${r.status})`);
          const blob = await r.blob();
          // la máscara es opcional: sin ella la nube no se mueve, pero el tramo se ve igual
          const mb = m.masks && i < (m.masks.count ?? m.frames) ? await fetch(`${base}mask/${String(i).padStart(4, '0')}.${m.masks.ext}`).then((x) => (x.ok ? x.blob() : null), () => null) : null;
          if (this.aborted || gen !== this.gen) break;
          this.blobs[i] = blob;
          this.maskBlobs[i] = mb;
          this.loaded++;
          this.want(this.last);
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
    } catch (e) {
      this.failed = true;
      console.warn(`[espiral] tramo «${this.id}» no disponible; se ve en tiempo real`, e);
    }
    if (gen === this.gen) this.loading = false;
  }

  /** Suelta todo (tramo lejano): imágenes y archivos. Si se vuelve, se descarga otra vez. */
  release() {
    this.aborted = true;
    this.loading = false;
    this.gen++;
    for (const bmp of this.bitmaps.values()) bmp.close();
    for (const bmp of this.masks.values()) bmp.close();
    this.bitmaps.clear();
    this.masks.clear();
    this.blobs = [];
    this.maskBlobs = [];
    this.loaded = 0;
  }

  private async decode(i: number) {
    if (this.bitmaps.has(i) || this.decoding.has(i) || !this.blobs[i]) return;
    this.decoding.add(i);
    try {
      const mb = this.maskBlobs[i];
      const [img, mask] = await Promise.all([createImageBitmap(this.blobs[i]!), mb ? createImageBitmap(mb) : null]);
      if (this.blobs[i]) { this.bitmaps.set(i, img); if (mask) this.masks.set(i, mask); } else { img.close(); mask?.close(); }
    } catch { /* se reintenta */ } finally { this.decoding.delete(i); }
  }

  /** Mantiene decodificada una ventana alrededor del fotograma actual, más larga hacia donde va el scroll. */
  private want(c: number) {
    if (!this.m) return;
    const n = this.m.frames, ahead = this.dir;
    for (let k = 0; k <= this.window && this.decoding.size < 3; k++) {
      for (const i of [c + k * ahead, c - Math.ceil(k / 2) * ahead]) if (i >= 0 && i < n && this.decoding.size < 3) void this.decode(i);
    }
    for (const [i, bmp] of this.bitmaps) if (Math.abs(i - c) > this.window + 2) { bmp.close(); this.bitmaps.delete(i); this.masks.get(i)?.close(); this.masks.delete(i); }
  }

  /** Deja decodificado el principio, hacia delante: lo primero que se verá al empezar (el giro del formulario). */
  prime() {
    if (!this.m || this.bitmaps.has(0) && this.bitmaps.size > this.window / 2) return;
    this.dir = 1; this.last = 0;
    this.want(0);
  }

  /** Imagen para el progreso q (o null si no está: entonces se ve la escena en tiempo real). */
  image(q: number): SeqFrame | null {
    const m = this.m;
    if (!m || q > m.p1 + 1e-6) return null;
    const f = Math.min(m.frames - 1, Math.max(0, ((q - m.p0) / (m.p1 - m.p0)) * (m.frames - 1)));
    const c = Math.round(f);
    if (c !== this.last) this.dir = c > this.last ? 1 : -1;
    this.last = c;
    this.want(c);
    const n = m.masks?.count ?? m.frames;
    const fade = (i: number) => (n >= m.frames ? 1 : Math.min(1, Math.max(0, (n - 1 - i) / 18)));
    const at = (i: number) => m.p?.[i] ?? m.p0 + (i / Math.max(1, m.frames - 1)) * (m.p1 - m.p0);
    if (this.bitmaps.has(c)) return { bmp: this.bitmaps.get(c)!, mask: this.masks.get(c) ?? null, maskFade: fade(c), key: `${this.id}${c}`, p: at(c) };
    // un fotograma cercano vale mientras llega el exacto; uno lejano no: mejor la escena en tiempo real
    let best = -1, d = Infinity;
    for (const i of this.bitmaps.keys()) if (Math.abs(i - c) < d) { d = Math.abs(i - c); best = i; }
    return d <= 6 ? { bmp: this.bitmaps.get(best)!, mask: this.masks.get(best) ?? null, maskFade: fade(best), key: `${this.id}${best}`, p: at(best) } : null;
  }
}

export class Prerender {
  readonly canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  readonly seqs: Sequence[];
  private drawnKey = '';
  /** el tramo tapa por completo la escena en tiempo real en este frame */
  covers = false;
  /** Fotograma que dibuja la GPU (SequenceView) en este frame; null si lo dibuja el lienzo 2D o no hay tramo. */
  gpu: GpuFrame | null = null;
  /** animación del formulario de contacto (tools/prerender/formcam.mjs), con t en lugar de p */
  readonly form: Sequence;

  constructor(lowMemory: boolean) {
    const c = this.canvas;
    c.id = 'tramos';
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none;visibility:hidden';
    document.getElementById('scene')!.after(c);
    this.seqs = CHUNKS.map((k) => new Sequence(k.id, k.from, k.to, lowMemory ? 10 : 24));
    this.form = new Sequence('form', 0, 1, lowMemory ? 10 : 24);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  /** Empieza por el primer tramo; los demás se piden al acercarse (`update`). */
  load() { return this.seqs[0].load(); }

  private resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(innerWidth * dpr);
    this.canvas.height = Math.round(innerHeight * dpr);
    this.drawnKey = '';
  }

  /** Índice del tramo en q (−1 fuera de todos). La niebla del final del bucle enlaza con el primero. */
  private at(q: number) {
    if (q > 0.97 || q < this.seqs[0].from) return 0;
    return this.seqs.findIndex((s) => q >= s.from && q < s.to);
  }

  /** Descarga y libera tramos: el actual, el siguiente cuando se ha recorrido un tercio, y nada más. */
  private schedule(i: number, q: number) {
    const cur = this.seqs[i];
    this.seqs.forEach((s, k) => {
      const near = k === i || (k === i + 1 && q > cur.from + (cur.to - cur.from) / 3) || (k === i - 1 && q < cur.from + 0.01);
      // el primer tramo no se suelta nunca: es la entrada y la vuelta del bucle
      if (near || k === 0) { if (!s.started && !s.failed && s.loaded < (s.m?.frames ?? Infinity)) void s.load(); }
      else if (s.loaded > 0 || s.started) s.release();
    });
  }

  /**
   * Dibuja el frame. `p` es el progreso, `lookX/lookY` la mirada del cursor (±1) `formSoon` avisa de que el formulario se va a abrir (sus fotogramas se piden ya) y `formT` 0–1 el avance de la
   * animación del formulario (la cámara se retira a la panorámica); sin sus fotogramas, los tramos se retiran y se ve
   * la escena en tiempo real.
   */
  update(p: number, lookX: number, lookY: number, formT: number, formSoon = false) {
    const q = wrap01(p), i = this.at(q);
    if (i >= 0) this.schedule(i, q);
    const lx = Math.round(lookX * 200) / 200, ly = Math.round(lookY * 200) / 200;
    // la animación del formulario se descarga al llegar a la estación de contacto
    const f = this.form;
    if ((formT > 0 || formSoon || (q > 0.8 && q < 0.93)) && !f.started && !f.failed && f.loaded < (f.m?.frames ?? Infinity)) void f.load();
    // en la estación de contacto, el principio del giro ya decodificado: al pulsar el botón no hay que esperarlo
    if (formT === 0 && q > 0.84 && q < 0.93) f.prime();
    const formFrame = formT > 0 && this.useGpu ? f.image(formT) : null;
    if (formFrame) {
      const { dx, dy } = this.shift(formFrame.bmp, lx, ly);
      // en pantallas anchas la panorámica gira a la derecha (FORM_TURN): el render es más ancho y se desplaza el encuadre
      const ia = formFrame.bmp.width / formFrame.bmp.height;
      const turn = innerWidth > FORM_WIDE ? Math.tan(FORM_TURN * formT) / (2 * Math.tan((FOV / 2) * Math.PI / 180) * ia) : 0;
      this.covers = true;
      this.gpu = { frame: formFrame, fog: 0, dx: dx + turn, dy, overlay: true, rt: 1, alpha: true, form: true };
      this.canvas.style.visibility = 'hidden';
      this.drawnKey = '';
      return;
    }
    const cur = i >= 0 ? this.seqs[i].image(q > 0.97 ? 0 : q) : null;
    const curAlpha = i >= 0 && !!this.seqs[i].m?.alpha;
    // fundido de cambio: los últimos SWAP de un tramo funden con el principio del siguiente (o con la escena). Hacia
    // y entre los tramos de cielo transparente no hay fundido: la ladera y el valle son un mismo render (el corte no
    // se ve) y el cambio al fondo ocurre dentro de la niebla del valle.
    let next: ReturnType<Sequence['image']> = null, mix = 0;
    if (i >= 0 && q <= 0.97) {
      const s = this.seqs[i], end = Math.min(s.to, s.m ? s.m.p1 : s.to);
      const nextSeq = this.seqs[i + 1];
      const cut = curAlpha || (end === s.to && !!nextSeq?.m?.alpha);
      // el último tramo acaba en la niebla del bucle, que ya tapa todo: no funde con la escena en tiempo real
      mix = cut || (i === this.seqs.length - 1 && end >= 0.97 - 1e-6) ? 0 : smoothstep(end - 2 * SWAP, end, q);
      if (mix > 0 && end === s.to && nextSeq) next = nextSeq.image(s.to);
    }
    const show = 1 - formT;
    const alpha = cur ? (next ? 1 : 1 - mix) : 0;
    this.covers = !!cur && alpha >= 1 && show >= 1;
    const fog = q > 0.97 ? 1 : Math.max(loopFog(q), cloudWhite(q));
    // Un solo fotograma que tapa la pantalla: lo dibuja la GPU (con las nubes en movimiento). Los fundidos de
    // cambio de tramo y con la escena, cortos y dentro de la nube, van por el lienzo 2D.
    if (this.covers && !next && this.useGpu) {
      const { dx, dy } = this.shift(cur!.bmp, lx, ly);
      const id = this.seqs[i].id;
      // cielo, nubes y bruma en tiempo real en los tramos sin cielo (ladera, valle y fondo); un render de la ladera
      // con su cielo (el pack antiguo) lo cambia por el de la escena desde SKY_CLEAR
      const rt = curAlpha ? 1 : id === 'ladera' ? smoothstep(SKY_CLEAR[0], SKY_CLEAR[1], q) : 0;
      this.gpu = { frame: cur!, fog, dx, dy, overlay: rt > 0 && q <= 0.97, rt, alpha: curAlpha, form: false };
      this.canvas.style.visibility = 'hidden';
      this.drawnKey = '';
      return;
    }
    // sin la GPU, un fotograma de cielo transparente va encima de la escena en tiempo real
    if (curAlpha) this.covers = false;
    this.gpu = null;
    const visible = show > 0 && !!cur && alpha > 0.001;
    this.canvas.style.visibility = visible ? 'visible' : 'hidden';
    this.canvas.style.opacity = String(show * alpha);
    if (!visible || !cur) { this.drawnKey = ''; return; }

    const key = `${cur.key}|${next?.key ?? ''}|${mix.toFixed(3)}|${fog.toFixed(3)}|${lx}|${ly}`;
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.draw(cur.bmp, 1, lx, ly);
    if (next) this.draw(next.bmp, mix, lx, ly);
    if (fog > 0) { this.ctx.globalAlpha = 1; this.ctx.fillStyle = `rgba(${FOG.join(',')},${fog})`; this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height); }
  }

  /** Desplazamiento del encuadre por la mirada del cursor, en fracción de la imagen (para SequenceView). */
  private shift(bmp: ImageBitmap, lx: number, ly: number) {
    const W = innerWidth, H = innerHeight;
    const s = Math.max(W / bmp.width, H / bmp.height) * OVERSCAN, h = bmp.height * s, w = bmp.width * s;
    const focal = (h / OVERSCAN / 2) / Math.tan((24 * Math.PI) / 180);
    const mx = (w - W) / 2, my = (h - H) / 2;
    const dx = Math.max(-mx, Math.min(mx, -lx * LOOK_SHIFT * focal)), dy = lookShiftY(my, ly, focal);
    // en la imagen, desplazar el dibujo a la derecha es tomar texels más a la izquierda
    return { dx: -dx / w, dy: -dy / h };
  }

  private maskCanvas = document.createElement('canvas');
  private maskOf: ImageBitmap | null = null;
  private maskPixels: Uint8ClampedArray | null = null;

  /**
   * Qué muestra la imagen en un punto de la pantalla (píxeles CSS): 1 roca o nieve, 0 nube o cielo, según la máscara
   * renderizada en Blender. undefined si no hay tramo en pantalla o no tiene máscara (manda la escena en tiempo real).
   */
  rockAt(x: number, y: number): number | undefined {
    const g = this.gpu, mask = g?.frame.mask;
    if (!g || !mask) return undefined;
    if (this.maskOf !== mask) {
      const c = this.maskCanvas;
      c.width = mask.width; c.height = mask.height;
      const cx = c.getContext('2d', { willReadFrequently: true })!;
      cx.drawImage(mask, 0, 0);
      this.maskPixels = cx.getImageData(0, 0, c.width, c.height).data;
      this.maskOf = mask;
    }
    const bmp = g.frame.bmp, W = innerWidth, H = innerHeight;
    const s = Math.max(W / bmp.width, H / bmp.height) * OVERSCAN;
    const u = (x - W / 2) / (bmp.width * s) + 0.5 + g.dx, v = (y - H / 2) / (bmp.height * s) + 0.5 + g.dy;
    const px = Math.min(mask.width - 1, Math.max(0, Math.floor(u * mask.width))), py = Math.min(mask.height - 1, Math.max(0, Math.floor(v * mask.height)));
    return this.maskPixels![(py * mask.width + px) * 4] / 255;
  }

  /** Dibuja con la GPU cuando hay un solo fotograma en pantalla (main.ts lo apaga si no hay WebGPU/WebGL). */
  useGpu = true;

  private draw(bmp: ImageBitmap, alpha: number, lx: number, ly: number) {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    const s = Math.max(W / bmp.width, H / bmp.height) * OVERSCAN, w = bmp.width * s, h = bmp.height * s;
    // desplazamiento por la mirada: foco en píxeles = (alto/2) / tan(fov/2), fov 48°
    const focal = (h / OVERSCAN / 2) / Math.tan((24 * Math.PI) / 180);
    const mx = (w - W) / 2, my = (h - H) / 2;
    const dx = Math.max(-mx, Math.min(mx, -lx * LOOK_SHIFT * focal)), dy = lookShiftY(my, ly, focal);
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, (W - w) / 2 + dx, (H - h) / 2 + dy, w, h);
    ctx.globalAlpha = 1;
  }
}
