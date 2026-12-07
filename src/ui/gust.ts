/**
 * Ráfaga de la bienvenida: trae «Bienvenido» (Welcome.svelte) y abre la niebla (Mist.svelte) a la vez.
 * Tiempos en ms desde que aparece la bienvenida.
 */
export const GUST_IN_MS = 350;
export const GUST_MS = 2300;

/*
 * La ráfaga en sí, compartida por la bienvenida y por la sección «Descubre más» (More.svelte): un frente cruza la
 * pantalla de izquierda a derecha con estelas finas y arrastra las letras, enteras, que frenan hasta quedar en su
 * sitio; otra ráfaga se las lleva.
 */
export interface Pose { x: number; y: number; rot: number; blur: number; op: number }
export const REST: Pose = { x: 0, y: 0, rot: 0, blur: 0, op: 1 };
/** distancia que recorre cada letra arrastrada por el viento (px) */
export const CARRY = 340;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (e: number) => e * e * (3 - 2 * e);
/** azar fijo por letra: cada una vuela un poco distinta */
export const letterRnd = (i: number) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5; return v - Math.floor(v); };

/** Frente de la ráfaga: de fuera por la izquierda a fuera por la derecha, con g de 0 a 1. */
export const front = (g: number) => -0.15 * innerWidth + 1.4 * innerWidth * g;
/** Frente de salida: arranca ya cerca de la palabra (la bienvenida se funde en muy poco scroll). */
export const frontOut = (g: number) => 0.2 * innerWidth + 1.0 * innerWidth * g;
/** Frente de salida que barre la pantalla entera: para textos que no están centrados. */
export const frontSweep = (g: number) => -0.1 * innerWidth + 1.2 * innerWidth * g;

/** Llegada: el frente recoge cada letra CARRY px antes de su sitio (cx, centro x en px) y la suelta frenando. */
export function arrive(g: number, cx: readonly number[]): Pose[] {
  const f = front(g);
  return cx.map((x, i) => {
    const k = clamp01((f - (x - CARRY)) / (CARRY * 1.7));
    const e = 1 - Math.pow(1 - k, 3);
    const left = 1 - e, r = letterRnd(i);
    return {
      x: -CARRY * left,
      y: -Math.sin(k * Math.PI) * (6 + 10 * r),
      rot: -left * (8 + 10 * r),
      blur: left * 7,
      op: smooth(clamp01(k / 0.35)),
    };
  });
}

/** Salida: el frente las arranca de una en una y se las lleva a la derecha. */
export function leave(g: number, cx: readonly number[], fr: (g: number) => number = frontOut): Pose[] {
  const f = fr(g);
  return cx.map((x, i) => {
    const k = clamp01((f - x + 40) / 380);
    const e = k * k, r = letterRnd(i);
    return {
      x: e * (520 + 360 * r),
      y: -e * (20 + 60 * r) + Math.sin(k * 5 + i) * 6 * k,
      rot: e * (12 + 22 * r) * (i % 2 ? 1 : -0.6),
      blur: k * 6,
      op: 1 - smooth(clamp01(k / 0.8)),
    };
  });
}

export interface Streak { lag: number; dy: number; len: number; speed: number; a: number; ph: number }
/** Estelas del viento: líneas finas en una franja alrededor de la palabra, agrupadas en el frente. */
export function makeStreaks(n = 50): Streak[] {
  return Array.from({ length: n }, () => ({
    lag: Math.random() * 0.55 - 0.05,     // retraso respecto al frente, en fracción del ancho
    dy: (Math.random() + Math.random() + Math.random() - 1.5) * 150,
    len: 40 + Math.random() * 150,
    speed: 1.05 + Math.random() * 0.5,
    a: 0.12 + Math.random() * 0.3,
    ph: Math.random() * 6.28,
  }));
}

/** Pinta las estelas en un lienzo a pantalla completa. `lineY`: altura de la palabra (px); `spread` ensancha la franja. */
export function drawWind(canvas: HTMLCanvasElement, streaks: readonly Streak[], g: number, lineY: number, fr: (g: number) => number = front, spread = 1) {
  const ctx = canvas.getContext('2d')!, dpr = canvas.width / innerWidth, W = innerWidth;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, innerHeight);
  if (g <= 0 || g >= 1) return;
  const env = Math.sin(Math.PI * g);
  ctx.lineCap = 'round';
  for (const s of streaks) {
    // cada estela va algo más rápida que el frente y lo adelanta
    const head = fr(g) * s.speed - s.lag * W + (s.speed - 1) * 0.15 * W;
    const tail = head - s.len * (0.6 + env);
    if (head < -50 || tail > W + 50) continue;
    const y = lineY + s.dy * spread + Math.sin(g * 9 + s.ph) * 8;
    const grad = ctx.createLinearGradient(tail, 0, head, 0);
    grad.addColorStop(0, 'rgba(135,147,163,0)');
    grad.addColorStop(1, `rgba(135,147,163,${(s.a * env).toFixed(3)})`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 0.8 + (s.len / 190) * 0.6;
    ctx.beginPath(); ctx.moveTo(tail, y); ctx.quadraticCurveTo((tail + head) / 2, y - 4 * Math.sin(s.ph + g * 4), head, y); ctx.stroke();
  }
}

/** Ajusta el lienzo de las estelas a la ventana. */
export function fitCanvas(canvas: HTMLCanvasElement) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
}
