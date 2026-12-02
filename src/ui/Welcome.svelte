<script lang="ts">
  import { ui } from './state.svelte';
</script>

<!-- Bienvenida: aparece al fundirse la portada y se va con el primer scroll. -->
<div class="welcome" style="opacity:{ui.welcome}">
  <div class="in">
    <p class="hello">Bienvenido</p>
    <svg class="arrow" width="14" height="34" viewBox="0 0 14 34" aria-hidden="true">
      <path d="M7 0v31M1 25.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1" />
    </svg>
    <p class="hint">Scrollea para descubrir más</p>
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
  @media (prefers-reduced-motion: reduce) { .arrow, .in { animation: none; } }
</style>
