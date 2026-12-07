<script lang="ts">
  import { STATIONS } from '../world/journey';
  import { ui } from './state.svelte';

  // Frase de la estación en el centro, letra a letra según el scroll. Es texto HTML: nítido a cualquier resolución.
  const station = $derived(ui.phrase >= 0 ? STATIONS[ui.phrase] : null);
  const letters = $derived(station ? [...station.phrase] : []);
  const shown = $derived(ui.reveal * (letters.length + 1));
  // el servicio entra cuando la frase está casi escrita
  const serviceIn = $derived(Math.min(1, Math.max(0, (ui.reveal - 0.72) / 0.28)));
</script>

<!-- como un titular de revista: el servicio encima, pequeño y espaciado; la frase debajo, grande -->
<div class="block" style="opacity:{ui.phraseOpacity}" aria-hidden="true" bind:clientHeight={ui.phraseHeight}>
  <p class="service" style="opacity:{serviceIn}">{station?.service ?? ''}</p>
  <p class="phrase">
    {#each letters as ch, i (i)}<span style="opacity:{Math.min(1, Math.max(0, shown - i))}">{ch}</span>{/each}
  </p>
</div>

<style>
  .block {
    /* por encima del contacto: la niebla del botón pasa por detrás de la frase */
    position: absolute; z-index: 1; left: 50%; top: 50%; transform: translate(-50%, -50%); width: max-content; max-width: min(88vw, 1500px); text-align: center;
    font-family: var(--font-serif);
    /* halo del color del fondo: legible sobre nieve y sobre roca sin cajas ni velos */
    text-shadow: 0 0 26px rgba(242, 244, 246, 0.9), 0 0 12px rgba(242, 244, 246, 0.95), 0 0 5px rgba(242, 244, 246, 0.95), 0 0 2px rgba(242, 244, 246, 0.9);
  }
  /* título: romana en mayúsculas muy espaciadas, casi negra; text-indent compensa el espaciado tras la última letra */
  .phrase { margin: 0; font-weight: 500; font-size: clamp(20px, 2.3vw, 42px); letter-spacing: 0.36em; text-indent: 0.36em; text-transform: uppercase; line-height: 1.45; text-wrap: balance; color: var(--t-head); }
  /* en pantallas estrechas el espaciado se recoge: si no, cada frase ocupa tres líneas */
  @media (max-width: 600px) { .phrase { font-size: 19px; letter-spacing: 0.2em; text-indent: 0.2em; } .service { letter-spacing: 0.32em; text-indent: 0.32em; } }
  /* encabezado: la misma romana, pequeña y más espaciada, en gris */
  .service { margin: 0 0 clamp(10px, 1.1vw, 18px); font-weight: 600; font-size: clamp(11px, 0.82vw, 14px); letter-spacing: 0.5em; text-indent: 0.5em; text-transform: uppercase; color: var(--t-kicker); }
  span { white-space: pre-wrap; }
</style>
