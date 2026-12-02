<script lang="ts">
  import { STATIONS } from '../world/journey';
  import { ui } from './state.svelte';

  // Frase de la estación en el centro, letra a letra según el scroll. Es texto HTML: nítido a cualquier resolución.
  const letters = $derived(ui.phrase >= 0 ? [...STATIONS[ui.phrase].phrase] : []);
  const shown = $derived(ui.reveal * (letters.length + 1));
</script>

<p class="phrase" style="opacity:{ui.phraseOpacity}" aria-hidden="true">
  {#each letters as ch, i (i)}<span style="opacity:{Math.min(1, Math.max(0, shown - i))}">{ch}</span>{/each}
</p>

<style>
  .phrase {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); margin: 0; width: max-content; max-width: 88vw; text-align: center;
    font-family: var(--font-mono); font-weight: 400; font-size: clamp(13px, 1.35vw, 17px); letter-spacing: 0.2em; text-transform: uppercase; line-height: 1.7;
    /* halo del color del fondo: legible sobre nieve y sobre roca sin cajas ni velos */
    text-shadow: 0 0 26px rgba(242, 244, 246, 0.9), 0 0 12px rgba(242, 244, 246, 0.95), 0 0 5px rgba(242, 244, 246, 0.95), 0 0 2px rgba(242, 244, 246, 0.9);
  }
  span { white-space: pre-wrap; }
</style>
