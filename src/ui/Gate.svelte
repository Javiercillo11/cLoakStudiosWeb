<script lang="ts">
  import { asset } from '../core/assets';
  import { ui } from './state.svelte';

  // Portada de carga: el logo y una barra de progreso. Cuando todo está listo se funde sola.
  // Sustituye a la portada estática de index.html (#boot-gate), que tiene la misma maqueta: el relevo no se nota.
  $effect(() => { document.getElementById('boot-gate')?.remove(); });
  $effect(() => {
    if (!ui.ready) return;
    const t = setTimeout(() => (ui.gateGone = true), 1900);
    return () => clearTimeout(t);
  });
</script>

<div class="gate" class:leaving={ui.ready}>
  <div class="brand">
    <img src={asset('brand/symbol.webp')} alt="" width="56" height="46" />
    <p class="name">cLoak <span>Studios</span></p>
  </div>
  {#if ui.error}
    <p class="status" role="alert">{ui.error}</p>
  {:else}
    <div class="bar" role="progressbar" aria-label="Cargando" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(ui.progress * 100)}>
      <span style="transform: scaleX({ui.progress})"></span>
    </div>
  {/if}
</div>

<style>
  .gate {
    position: absolute; inset: 0; pointer-events: auto; background: var(--snow); color: var(--ink);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 44px;
    transition: opacity 1.8s ease 0.25s; z-index: 5;
  }
  .gate.leaving { opacity: 0; pointer-events: none; }
  .brand { display: flex; align-items: center; gap: 14px; }
  img { display: block; width: 56px; height: auto; }
  .name { margin: 0; font-family: var(--font-sans); font-weight: 300; font-size: 22px; letter-spacing: 0.02em; }
  .name span { display: block; font-family: var(--font-mono); font-size: 9.5px; letter-spacing: 0.42em; text-transform: uppercase; color: rgba(37, 42, 50, 0.6); margin-top: 2px; }
  .bar { width: min(220px, 52vw); height: 1px; background: rgba(37, 42, 50, 0.16); overflow: hidden; }
  .bar span { display: block; width: 100%; height: 100%; background: var(--ink); transform-origin: left center; transition: transform 0.35s ease; }
  .status { max-width: 30ch; text-align: center; font-family: var(--font-sans); font-weight: 300; line-height: 1.5; }
</style>
