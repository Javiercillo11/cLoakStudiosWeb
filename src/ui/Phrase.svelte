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

<div class="block" style="opacity:{ui.phraseOpacity}" aria-hidden="true">
  <p class="phrase">
    {#each letters as ch, i (i)}<span style="opacity:{Math.min(1, Math.max(0, shown - i))}">{ch}</span>{/each}
  </p>
  <p class="service" style="opacity:{serviceIn}">{station?.service ?? ''}</p>
</div>

<style>
  .block {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: max-content; max-width: 88vw; text-align: center;
    font-family: var(--font-mono);
    /* halo del color del fondo: legible sobre nieve y sobre roca sin cajas ni velos */
    text-shadow: 0 0 26px rgba(242, 244, 246, 0.9), 0 0 12px rgba(242, 244, 246, 0.95), 0 0 5px rgba(242, 244, 246, 0.95), 0 0 2px rgba(242, 244, 246, 0.9);
  }
  .phrase { margin: 0; font-weight: 400; font-size: clamp(15px, 1.5vw, 19px); letter-spacing: 0.16em; text-transform: uppercase; line-height: 1.5; color: var(--t-title); }
  /* la frase, del mismo tamaño que «Bienvenido» (Welcome.svelte); el servicio, en mayúsculas de 11–12 px */
  .service { margin: 12px 0 0; font-weight: 400; font-size: clamp(10px, 0.72vw, 12px); letter-spacing: 0.2em; text-transform: uppercase; color: var(--t-sub); }
  span { white-space: pre-wrap; }
</style>
