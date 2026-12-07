<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { ui } from './state.svelte';
  import { GUST_IN_MS, GUST_MS } from './gust';

  // «Bienvenido» llega con una ráfaga de viento: el frente cruza la pantalla de izquierda a derecha con estelas finas
  // y arrastra las letras, enteras, que frenan hasta quedar en su sitio. Tras una pausa aparecen la frase, la flecha
  // y el botón. Mientras dura, el scroll está retenido (ui.intro, main.ts). Al bajar, otra ráfaga se las lleva.
  // La niebla (Mist.svelte) se abre con la misma ráfaga (GUST_IN_MS y GUST_MS, compartidos).
  const WORD = 'Bienvenido';
  const letters = [...WORD];
  /** pausa tras la ráfaga y fundido de lo que viene después (ms) */
  const PAUSE_MS = 250, FADE_MS = 1000;
  /** distancia que recorre cada letra arrastrada por el viento (px) */
  const CARRY = 340;
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animate = !reduced && ui.intro;

  interface Pose { x: number; y: number; rot: number; blur: number; op: number }
  const rest: Pose = { x: 0, y: 0, rot: 0, blur: 0, op: 1 };
  let poses = $state<Pose[]>(letters.map(() => (animate ? { ...rest, op: 0 } : { ...rest })));
  let revealed = $state(!animate);
  let hello: HTMLParagraphElement;
  let canvas: HTMLCanvasElement;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  if (reduced) ui.intro = false;

  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const smooth = (e: number) => e * e * (3 - 2 * e);
  // azar fijo por letra: cada una vuela un poco distinta
  const rnd = letters.map((_, i) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5; return v - Math.floor(v); });

  /** centro x de cada letra y línea de la palabra, sin las transformaciones (offsetLeft no las ve) */
  let cx: number[] = [], lineY = 0;
  function measure() {
    const box = hello.getBoundingClientRect();
    cx = [...hello.querySelectorAll('span')].map((sp) => box.left + sp.offsetLeft + sp.offsetWidth / 2);
    lineY = box.top + box.height / 2;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
  }

  /** Frente de la ráfaga: de fuera por la izquierda a fuera por la derecha, con g de 0 a 1. */
  const front = (g: number) => -0.15 * innerWidth + 1.4 * innerWidth * g;
  /** Frente de salida: la bienvenida se funde en muy poco scroll, así que arranca ya cerca de la palabra. */
  const frontOut = (g: number) => 0.2 * innerWidth + 1.0 * innerWidth * g;

  /** Llegada: el frente recoge cada letra CARRY px antes de su sitio y la suelta frenando. */
  function arrive(g: number): Pose[] {
    const f = front(g);
    return cx.map((x, i) => {
      const k = clamp01((f - (x - CARRY)) / (CARRY * 1.7));
      const e = 1 - Math.pow(1 - k, 3);
      const left = 1 - e;
      return {
        x: -CARRY * left,
        y: -Math.sin(k * Math.PI) * (6 + 10 * rnd[i]),
        rot: -left * (8 + 10 * rnd[i]),
        blur: left * 7,
        op: smooth(clamp01(k / 0.35)),
      };
    });
  }

  /** Salida: el frente las arranca de una en una y se las lleva a la derecha. */
  function leave(g: number): Pose[] {
    const f = frontOut(g);
    return cx.map((x, i) => {
      const k = clamp01((f - x + 40) / 380);
      const e = k * k;
      return {
        x: e * (520 + 360 * rnd[i]),
        y: -e * (20 + 60 * rnd[i]) + Math.sin(k * 5 + i) * 6 * k,
        rot: e * (12 + 22 * rnd[i]) * (i % 2 ? 1 : -0.6),
        blur: k * 6,
        op: 1 - smooth(clamp01(k / 0.8)),
      };
    });
  }

  // estelas del viento: líneas finas que cruzan en una franja alrededor de la palabra, agrupadas en el frente
  const streaks = Array.from({ length: 50 }, () => ({
    lag: Math.random() * 0.55 - 0.05,     // retraso respecto al frente, en fracción del ancho
    dy: (Math.random() + Math.random() + Math.random() - 1.5) * 150,
    len: 40 + Math.random() * 150,
    speed: 1.05 + Math.random() * 0.5,
    a: 0.12 + Math.random() * 0.3,
    ph: Math.random() * 6.28,
  }));

  function drawWind(g: number, fr = front) {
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
      const y = lineY + s.dy + Math.sin(g * 9 + s.ph) * 8;
      const grad = ctx.createLinearGradient(tail, 0, head, 0);
      grad.addColorStop(0, 'rgba(135,147,163,0)');
      grad.addColorStop(1, `rgba(135,147,163,${(s.a * env).toFixed(3)})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 0.8 + (s.len / 190) * 0.6;
      ctx.beginPath(); ctx.moveTo(tail, y); ctx.quadraticCurveTo((tail + head) / 2, y - 4 * Math.sin(s.ph + g * 4), head, y); ctx.stroke();
    }
  }

  let raf = 0;
  const mountedAt = performance.now();
  onMount(() => {
    if (!animate) return;
    let alive = true;
    // la fuente tiene que estar cargada para medir las letras
    const fontReady = Promise.race([document.fonts.load(`500 40px "Cormorant Garamond Variable"`), new Promise((r) => setTimeout(r, 800))]);
    fontReady.then(() => {
      if (!alive) return;
      measure();
      const loop = (now: number) => {
        const g = clamp01((now - mountedAt - GUST_IN_MS) / GUST_MS);
        poses = arrive(g); drawWind(g);
        if (g < 1) raf = requestAnimationFrame(loop);
        else { poses = letters.map(() => ({ ...rest })); drawWind(1); }
      };
      raf = requestAnimationFrame(loop);
      const end = GUST_IN_MS + GUST_MS - (performance.now() - mountedAt);
      later(end + PAUSE_MS, () => (revealed = true));
      later(end + PAUSE_MS + FADE_MS, () => (ui.intro = false));
    });
    return () => { alive = false; };
  });

  // al bajar (la bienvenida se funde con el scroll) la ráfaga de salida se lleva las letras
  let leaving = false;
  $effect(() => {
    const out = 1 - ui.welcome;
    if (reduced || ui.intro || !canvas) return;
    if (out > 0.002) {
      if (!leaving) { leaving = true; measure(); }
      const g = clamp01(out / 0.5);
      poses = leave(g); drawWind(Math.min(0.999, g * 0.85 + 0.1), frontOut);
    } else if (leaving) {
      leaving = false; drawWind(1); poses = letters.map(() => ({ ...rest }));
    }
  });

  onDestroy(() => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); ui.intro = false; });

  // iPhone no permite pantalla completa en páginas web: allí el botón no se muestra
  const supported = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen;
  let full = $state(!!document.fullscreenElement);
  $effect(() => {
    const sync = () => (full = !!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  });
  async function toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { /* el navegador lo ha denegado: no pasa nada */ }
  }
</script>

<!-- Bienvenida: aparece al fundirse la portada y se va con el primer scroll. -->
<div class="welcome" style="opacity:{ui.welcome}">
  <canvas class="snow" bind:this={canvas} aria-hidden="true"></canvas>
  <div class="in">
    <p class="hello" bind:this={hello} aria-label={WORD}>
      {#each letters as ch, i (i)}<span style="opacity:{poses[i].op};transform:translate({poses[i].x.toFixed(1)}px,{poses[i].y.toFixed(1)}px) rotate({poses[i].rot.toFixed(2)}deg);filter:blur({poses[i].blur.toFixed(2)}px)" aria-hidden="true">{ch}</span>{/each}
    </p>
    <div class="after" class:shown={revealed} style="--fade:{FADE_MS}ms">
      <p class="hint">Scrollea para descubrir más</p>
      <svg class="arrow" width="14" height="34" viewBox="0 0 14 34" aria-hidden="true">
        <path d="M7 0v31M1 25.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1" />
      </svg>
    </div>
  </div>
  {#if supported}
    <!-- encima de la atribución de swisstopo -->
    <button class="full after" class:shown={revealed} style="--fade:{FADE_MS}ms" type="button" onclick={toggle} aria-pressed={full} tabindex={revealed ? 0 : -1}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d={full ? 'M4.5 1v3.5H1M7.5 1v3.5H11M4.5 11V7.5H1M7.5 11V7.5H11' : 'M1 4.5V1h3.5M11 4.5V1H7.5M1 7.5V11h3.5M11 7.5V11H7.5'} fill="none" stroke="currentColor" stroke-width="1" />
      </svg>
      {full ? 'Salir de pantalla completa' : 'Pantalla completa'}
    </button>
  {/if}
</div>

<style>
  .welcome { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
  .in { display: flex; flex-direction: column; align-items: center; }
  /* la tipografía de los títulos de los tramos (Phrase.svelte): romana en mayúsculas muy espaciadas, casi negra */
  .hello { margin: 0 0 28px; font-family: var(--font-serif); font-weight: 500; font-size: clamp(20px, 2.3vw, 42px); letter-spacing: 0.36em; text-indent: 0.36em; text-transform: uppercase; line-height: 1.2; color: var(--t-head); white-space: nowrap; }
  /* estelas de la ráfaga: a pantalla completa, sin recibir el puntero */
  .hello span { display: inline-block; will-change: transform, filter, opacity; }
  .snow { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .in { position: relative; }
  /* lo que llega después de la escritura: fundido suave con un leve ascenso */
  .after { opacity: 0; transform: translateY(6px); transition: opacity var(--fade) ease, transform var(--fade) ease; pointer-events: none; }
  .after.shown { opacity: 1; transform: none; pointer-events: auto; }
  .after:not(.full) { display: flex; flex-direction: column; align-items: center; }
  .hint { margin: 0 0 18px; font-family: var(--font-mono); font-weight: 300; font-size: 10px; letter-spacing: 0.2em; text-indent: 0.2em; text-transform: uppercase; color: var(--dim); }
  .arrow { display: block; animation: nudge 1.9s cubic-bezier(0.45, 0, 0.55, 1) infinite; }
  @keyframes nudge { 0%, 100% { transform: translateY(-4px); opacity: 0.55; } 50% { transform: translateY(7px); opacity: 1; } }
  .full { position: absolute; left: 50%; bottom: 84px; translate: -50% 0; display: inline-flex; white-space: nowrap; align-items: center; gap: 9px; min-height: 44px; padding: 10px 14px; background: none; border: 1px solid var(--line); color: var(--dim); font: 300 10px var(--font-mono); letter-spacing: 0.2em; text-transform: uppercase; cursor: pointer; transition: opacity var(--fade) ease, transform var(--fade) ease, color 0.3s, border-color 0.3s; }
  .full:hover, .full:focus-visible { color: inherit; border-color: currentColor; }
  .full:focus-visible { outline: 1px solid currentColor; outline-offset: 4px; }
  /* en móvil la atribución sube (App.svelte): el botón también */
  @media (max-width: 640px) { .full { bottom: 120px; } }
  @media (prefers-reduced-motion: reduce) { .arrow { animation: none; } .after { transition: none; } }
</style>
