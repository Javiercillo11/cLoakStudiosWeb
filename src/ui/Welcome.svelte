<script lang="ts">
  import { ui } from './state.svelte';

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
    <p class="hello">Bienvenido</p>
    <svg class="arrow" width="14" height="34" viewBox="0 0 14 34" aria-hidden="true">
      <path d="M7 0v31M1 25.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1" />
    </svg>
    <p class="hint">Scrollea para descubrir más</p>
    {#if supported}
      <button class="full" type="button" onclick={toggle} aria-pressed={full}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d={full ? 'M4.5 1v3.5H1M7.5 1v3.5H11M4.5 11V7.5H1M7.5 11V7.5H11' : 'M1 4.5V1h3.5M11 4.5V1H7.5M1 7.5V11h3.5M11 7.5V11H7.5'} fill="none" stroke="currentColor" stroke-width="1" />
        </svg>
        {full ? 'Salir de pantalla completa' : 'Pantalla completa'}
      </button>
    {/if}
  </div>
</div>

<style>
  .welcome { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
  .in { display: flex; flex-direction: column; align-items: center; animation: in 1.4s ease 0.2s both; }
  @keyframes in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  /* la misma tipografía de los datos: monoespaciada, en mayúsculas espaciadas */
  .hello { margin: 0 0 30px; font-family: var(--font-mono); font-weight: 400; font-size: clamp(15px, 1.5vw, 19px); letter-spacing: 0.42em; text-indent: 0.42em; text-transform: uppercase; }
  .arrow { display: block; animation: nudge 1.9s cubic-bezier(0.45, 0, 0.55, 1) infinite; }
  @keyframes nudge { 0%, 100% { transform: translateY(-4px); opacity: 0.55; } 50% { transform: translateY(7px); opacity: 1; } }
  .hint { margin: 20px 0 0; font-family: var(--font-mono); font-weight: 300; font-size: 10px; letter-spacing: 0.2em; text-indent: 0.2em; text-transform: uppercase; color: var(--dim); }
  .full { pointer-events: auto; margin-top: 26px; display: inline-flex; align-items: center; gap: 9px; min-height: 44px; padding: 10px 14px; background: none; border: 1px solid var(--line); color: var(--dim); font: 300 10px var(--font-mono); letter-spacing: 0.2em; text-transform: uppercase; cursor: pointer; transition: color 0.3s, border-color 0.3s; }
  .full:hover, .full:focus-visible { color: inherit; border-color: currentColor; }
  .full:focus-visible { outline: 1px solid currentColor; outline-offset: 4px; }
  @media (prefers-reduced-motion: reduce) { .arrow, .in { animation: none; } }
</style>
