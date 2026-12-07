<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { ui } from './state.svelte';
  import { GUST_IN_MS, GUST_MS, REST, arrive, drawWind as paintWind, fitCanvas, front, frontOut, leave, makeStreaks, type Pose } from './gust';

  // «Bienvenido» llega con una ráfaga de viento: el frente cruza la pantalla de izquierda a derecha con estelas finas
  // y arrastra las letras, enteras, que frenan hasta quedar en su sitio. Tras una pausa aparecen la frase, la flecha
  // y el botón. Mientras dura, el scroll está retenido (ui.intro, main.ts). Al bajar, otra ráfaga se las lleva.
  // La niebla (Mist.svelte) se abre con la misma ráfaga (GUST_IN_MS y GUST_MS, compartidos).
  const WORD = 'Bienvenido';
  const letters = [...WORD];
  /** pausa tras la ráfaga y fundido de lo que viene después (ms) */
  const PAUSE_MS = 250, FADE_MS = 1000;
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const animate = !reduced && ui.intro;

  const rest: Pose = REST;
  let poses = $state<Pose[]>(letters.map(() => (animate ? { ...rest, op: 0 } : { ...rest })));
  let revealed = $state(!animate);
  let hello: HTMLParagraphElement;
  let canvas: HTMLCanvasElement;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  if (reduced) ui.intro = false;

  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

  /** centro x de cada letra y línea de la palabra, sin las transformaciones (offsetLeft no las ve) */
  let cx: number[] = [], lineY = 0;
  function measure() {
    const box = hello.getBoundingClientRect();
    cx = [...hello.querySelectorAll('span')].map((sp) => box.left + sp.offsetLeft + sp.offsetWidth / 2);
    lineY = box.top + box.height / 2;
    fitCanvas(canvas);
  }

  // estelas del viento: líneas finas que cruzan en una franja alrededor de la palabra, agrupadas en el frente
  const streaks = makeStreaks(50);
  const drawWind = (g: number, fr = front) => paintWind(canvas, streaks, g, lineY, fr);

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
        poses = arrive(g, cx); drawWind(g);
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
      poses = leave(g, cx); drawWind(Math.min(0.999, g * 0.85 + 0.1), frontOut);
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
