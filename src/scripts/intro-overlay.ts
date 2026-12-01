// Cuadrícula de la intro (2D). Acompaña a hero-intro.ts (3D):
//  1. Al principio todo es negro: no se ve nada de la web.
//  2. Desde el centro del portal se va dibujando hacia fuera una cuadrícula
//     blanca que cubre la página.
//  3. El diseño se pinta celda a celda desde ese mismo punto: cada celda destella
//     en blanco al revelarse (como la nieve de igloo.inc) y deja ver la web.
//
// Se pinta en dos lienzos con el mismo dibujo: uno fijo que cubre la ventana
// (bajo la escena 3D) y otro dentro de .hero__visual, sobre sus imágenes y bajo
// el lienzo 3D, para que la malla 3D quede siempre por encima.
import { INTRO_T } from './hero-intro';

interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** Esquina del lienzo en la ventana (px). */
  x: number;
  y: number;
  w: number;
  h: number;
}

const BLACK = '#04030a';

export function runIntroOverlay(opts: {
  host: HTMLElement;
  visual: HTMLElement;
  before: Element;
  center: { x: number; y: number };
  speed?: number;
}): Promise<void> {
  const speed = opts.speed && opts.speed > 0 ? opts.speed : 1;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vw = innerWidth;
  const vh = innerHeight;
  const S = vw < 700 ? 22 : 30; // lado de la celda
  const cols = Math.ceil(vw / S) + 1;
  const rows = Math.ceil(vh / S) + 1;
  const { x: cx, y: cy } = opts.center;
  const maxD = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy));

  // Cuándo se dibuja y cuándo se pinta cada celda
  const drawAt = new Float32Array(cols * rows);
  const paintAt = new Float32Array(cols * rows);
  const span = INTRO_T.revealEnd - INTRO_T.revealStart - 0.6;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const d = Math.hypot(i * S + S / 2 - cx, j * S + S / 2 - cy) / maxD;
      const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
      const jitter = h - Math.floor(h); // 0–1, fijo por celda
      drawAt[j * cols + i] = d * (INTRO_T.wireIn - 0.3) + jitter * 0.25;
      paintAt[j * cols + i] = INTRO_T.revealStart + Math.pow(d, 0.9) * span + jitter * 0.55;
    }

  const makeLayer = (parent: Element, x: number, y: number, w: number, h: number, before?: Element): Layer => {
    const canvas = document.createElement('canvas');
    canvas.className = 'intro-grid';
    canvas.width = Math.ceil(w * dpr);
    canvas.height = Math.ceil(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    if (before) parent.insertBefore(canvas, before);
    else parent.prepend(canvas);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    return { canvas, ctx, x, y, w, h };
  };
  const vr = opts.visual.getBoundingClientRect();
  const layers = [
    makeLayer(opts.host, 0, 0, vw, vh),
    makeLayer(opts.visual, vr.left, vr.top, vr.width, vr.height, opts.before),
  ];
  layers[0].canvas.classList.add('intro-grid--page');
  layers[1].canvas.classList.add('intro-grid--visual');

  const draw = (L: Layer, e: number) => {
    const { ctx } = L;
    ctx.clearRect(0, 0, L.w, L.h);
    const i0 = Math.max(0, Math.floor(L.x / S)), i1 = Math.min(cols - 1, Math.ceil((L.x + L.w) / S));
    const j0 = Math.max(0, Math.floor(L.y / S)), j1 = Math.min(rows - 1, Math.ceil((L.y + L.h) / S));
    // 1) Negro donde aún no se ha pintado; destello blanco al pintarse
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * cols + i;
        const px = i * S - L.x, py = j * S - L.y;
        const since = e - paintAt[k];
        if (since < 0) {
          ctx.fillStyle = BLACK;
          ctx.fillRect(px, py, S, S);
        } else if (since < 0.5) {
          const a = Math.pow(1 - since / 0.5, 2);
          ctx.fillStyle = `rgba(250, 248, 255, ${0.85 * a})`;
          ctx.fillRect(px, py, S, S);
        }
      }
    // 2) Cuadrícula blanca sobre lo que aún no se ha pintado, dibujada desde el centro
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * cols + i;
        if (e >= paintAt[k] || e < drawAt[k]) continue;
        const px = i * S - L.x + 0.5, py = j * S - L.y + 0.5;
        ctx.moveTo(px, py);
        ctx.lineTo(px + S, py);
        ctx.moveTo(px, py);
        ctx.lineTo(px, py + S);
      }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();
    // 3) Cruces en las intersecciones cada 4 celdas (aire de plano técnico)
    ctx.beginPath();
    for (let j = j0 - (j0 % 4); j <= j1; j += 4)
      for (let i = i0 - (i0 % 4); i <= i1; i += 4) {
        const k = j * cols + i;
        if (!(k >= 0 && k < paintAt.length) || e >= paintAt[k] || e < drawAt[k]) continue;
        const px = i * S - L.x + 0.5, py = j * S - L.y + 0.5;
        ctx.moveTo(px - 4, py);
        ctx.lineTo(px + 4, py);
        ctx.moveTo(px, py - 4);
        ctx.lineTo(px, py + 4);
      }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.stroke();
  };

  return new Promise((resolve) => {
    let start = -1;
    const frame = (now: number) => {
      if (start < 0) start = now;
      const e = ((now - start) / 1000) * speed;
      for (const L of layers) draw(L, e);
      if (e < INTRO_T.end) {
        requestAnimationFrame(frame);
        return;
      }
      for (const L of layers) L.canvas.remove();
      resolve();
    };
    requestAnimationFrame(frame);
  });
}
