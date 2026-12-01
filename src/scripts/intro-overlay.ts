// Capa 2D de la intro. Acompaña a hero-intro.ts (3D):
//  1. Al principio todo es negro: no se ve nada de la web.
//  2. Desde el centro de la pantalla se dibuja hacia fuera una cuadrícula blanca
//     que cubre la página (con cruces cada 4 celdas, como un plano).
//  3. El diseño se pinta desde ese punto como agua derramada: un frente fluido,
//     con lóbulos que avanzan a distinto ritmo y un borde blanco espumoso (como la
//     nieve de igloo.inc), hasta cubrir la ventana.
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
const N = 160; // puntos del contorno del frente

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
// El agua avanza rápido al principio y se va frenando
const spread = (x: number) => 1 - Math.pow(1 - clamp01(x), 2.2);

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
  const S = vw < 700 ? 22 : 30; // lado de la celda de la cuadrícula
  const { x: cx, y: cy } = opts.center;
  const maxD = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy));
  // Lóbulos del frente: cada uno con su frecuencia, fase y velocidad
  const lobes = [
    { k: 3, a: 0.09, p: 0.4, w: 0.9 },
    { k: 5, a: 0.06, p: 2.1, w: -1.3 },
    { k: 8, a: 0.035, p: 4.0, w: 1.8 },
    { k: 13, a: 0.02, p: 1.2, w: -2.4 },
  ];
  const lobeMax = lobes.reduce((s, l) => s + l.a, 0);
  const R_END = maxD / (1 - lobeMax) + 40; // al final cubre hasta las esquinas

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

  /** Contorno del frente en el instante e (coordenadas de la ventana). */
  const front = (R: number, e: number) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      let f = 1;
      for (const l of lobes) f += l.a * Math.sin(l.k * th + l.p + e * l.w * 3);
      pts.push([cx + Math.cos(th) * R * f, cy + Math.sin(th) * R * f]);
    }
    return pts;
  };
  const tracePath = (ctx: CanvasRenderingContext2D, pts: [number, number][], ox: number, oy: number) => {
    ctx.beginPath();
    // Curva suave entre puntos medios (sin aristas)
    const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2 - ox, (a[1] + b[1]) / 2 - oy];
    const m0 = mid(pts[N - 1], pts[0]);
    ctx.moveTo(m0[0], m0[1]);
    for (let i = 0; i < N; i++) {
      const p = pts[i];
      const m = mid(p, pts[(i + 1) % N]);
      ctx.quadraticCurveTo(p[0] - ox, p[1] - oy, m[0], m[1]);
    }
    ctx.closePath();
  };

  const draw = (L: Layer, e: number) => {
    const { ctx } = L;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.clearRect(0, 0, L.w, L.h);
    // 1) Negro: aún no se ve nada
    ctx.fillStyle = BLACK;
    ctx.fillRect(0, 0, L.w, L.h);

    // 2) Cuadrícula blanca, dibujada desde el centro hacia fuera
    const g = spread(e / INTRO_T.wireIn) * (maxD + 60);
    if (g > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx - L.x, cy - L.y, g, 0, Math.PI * 2);
      ctx.clip();
      ctx.beginPath();
      const x0 = -((L.x % S) + S) % S;
      const y0 = -((L.y % S) + S) % S;
      for (let x = x0; x <= L.w; x += S) {
        ctx.moveTo(Math.round(x) + 0.5, 0);
        ctx.lineTo(Math.round(x) + 0.5, L.h);
      }
      for (let y = y0; y <= L.h; y += S) {
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(L.w, Math.round(y) + 0.5);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      for (let x = x0; x <= L.w; x += S * 4)
        for (let y = y0; y <= L.h; y += S * 4) {
          const px = Math.round(x) + 0.5, py = Math.round(y) + 0.5;
          ctx.moveTo(px - 4, py);
          ctx.lineTo(px + 4, py);
          ctx.moveTo(px, py - 4);
          ctx.lineTo(px, py + 4);
        }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.stroke();
      ctx.restore();
    }

    // 3) El diseño se pinta como agua que se derrama desde el centro
    const t = (e - INTRO_T.revealStart) / (INTRO_T.revealEnd - INTRO_T.revealStart);
    if (t <= 0) return;
    const R = spread(t) * R_END;
    const pts = front(R, e);
    // Borra negro y cuadrícula dentro del frente, con borde suave
    ctx.globalCompositeOperation = 'destination-out';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#000';
    tracePath(ctx, pts, L.x, L.y);
    ctx.fill();
    // Borde blanco espumoso que avanza con el agua (se apaga al llegar al final)
    if (t < 1) {
      ctx.globalCompositeOperation = 'source-over';
      const glow = Math.min(1, t * 6) * (1 - Math.pow(t, 3));
      // Espuma: un halo ancho y difuso y un filo fino y tenue (no una línea neón)
      ctx.shadowColor = 'rgba(255, 255, 255, 0.8)';
      ctx.shadowBlur = 40;
      ctx.strokeStyle = `rgba(248, 246, 255, ${0.32 * glow})`;
      ctx.lineWidth = 26;
      tracePath(ctx, pts, L.x, L.y);
      ctx.stroke();
      ctx.shadowBlur = 12;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 * glow})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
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
