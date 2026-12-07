<script lang="ts">
  import { onDestroy } from 'svelte';
  import { ui } from './state.svelte';

  // «Bienvenido» se escribe letra a letra, como en un terminal; tras una pausa de 1 s aparecen la frase, la flecha y
  // el botón. Mientras dura, el scroll está retenido (ui.intro, main.ts).
  const WORD = 'Bienvenido';
  const letters = [...WORD];
  const START_MS = 350, CHAR_MS = 120, PAUSE_MS = 1000, FADE_MS = 1000;
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let typed = $state(reduced ? letters.length : 0);
  let revealed = $state(reduced);
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
  if (reduced) ui.intro = false;
  else if (ui.intro) {
    letters.forEach((_, i) => later(START_MS + i * CHAR_MS, () => (typed = i + 1)));
    const done = START_MS + letters.length * CHAR_MS;
    later(done + PAUSE_MS, () => (revealed = true));
    later(done + PAUSE_MS + FADE_MS, () => (ui.intro = false));
  } else { typed = letters.length; revealed = true; }
  onDestroy(() => { timers.forEach(clearTimeout); ui.intro = false; });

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
  <div class="in">
    <p class="hello" aria-label={WORD}>
      {#each letters as ch, i (i)}{#if i === typed}<span class="caret" class:gone={revealed} aria-hidden="true"></span>{/if}<span class:off={i >= typed} aria-hidden="true">{ch}</span>{/each}{#if typed === letters.length}<span class="caret" class:gone={revealed} aria-hidden="true"></span>{/if}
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
  .off { opacity: 0; }
  /* cursor del terminal: no ocupa sitio (la palabra no se mueve al escribirse) y parpadea */
  .caret { display: inline-block; width: 0; height: 0.92em; margin-right: -0.3em; vertical-align: -0.08em; border-left: 1.5px solid currentColor; transform: translateX(-0.18em); animation: blink 1s steps(1) infinite; transition: opacity 0.6s; }
  .caret.gone { opacity: 0; animation: none; }
  @keyframes blink { 50% { opacity: 0; } }
  /* lo que llega después de la escritura: fundido suave con un leve ascenso */
  .after { opacity: 0; transform: translateY(6px); transition: opacity var(--fade) ease, transform var(--fade) ease; pointer-events: none; }
  .after.shown { opacity: 1; transform: none; pointer-events: auto; }
  .after:not(.full) { display: flex; flex-direction: column; align-items: center; }
  .hint { margin: 0 0 18px; font-family: var(--font-mono); font-weight: 300; font-size: 10px; letter-spacing: 0.2em; text-indent: 0.2em; text-transform: uppercase; color: var(--dim); }
  .arrow { display: block; animation: nudge 1.9s cubic-bezier(0.45, 0, 0.55, 1) infinite; }
  @keyframes nudge { 0%, 100% { transform: translateY(-4px); opacity: 0.55; } 50% { transform: translateY(7px); opacity: 1; } }
  .full { position: absolute; left: 50%; bottom: 84px; translate: -50% 0; display: inline-flex; align-items: center; gap: 9px; min-height: 44px; padding: 10px 14px; background: none; border: 1px solid var(--line); color: var(--dim); font: 300 10px var(--font-mono); letter-spacing: 0.2em; text-transform: uppercase; cursor: pointer; transition: opacity var(--fade) ease, transform var(--fade) ease, color 0.3s, border-color 0.3s; }
  .full:hover, .full:focus-visible { color: inherit; border-color: currentColor; }
  .full:focus-visible { outline: 1px solid currentColor; outline-offset: 4px; }
  /* en móvil la atribución sube (App.svelte): el botón también */
  @media (max-width: 640px) { .full { bottom: 112px; } }
  @media (prefers-reduced-motion: reduce) { .arrow, .caret { animation: none; } .after { transition: none; } }
</style>
