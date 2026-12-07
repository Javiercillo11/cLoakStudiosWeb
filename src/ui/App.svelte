<script lang="ts">
  import { ui } from './state.svelte';
  import Gate from './Gate.svelte';
  import Readout from './Readout.svelte';
  import CardView from './CardView.svelte';
  import Contact from './Contact.svelte';
  import LoopLogo from './LoopLogo.svelte';
  import Welcome from './Welcome.svelte';
  import Mist from './Mist.svelte';
  import Phrase from './Phrase.svelte';
  import Form from './Form.svelte';
  import More from './More.svelte';

  function toggleSound() {
    ui.muted = !ui.muted;
    try { localStorage.setItem('espiral:silencio', ui.muted ? '1' : '0'); } catch { /* sin almacenamiento: no se recuerda */ }
  }

</script>

<div class="hud" class:light={ui.light} class:on={ui.entered}>
  {#if ui.entered}
    <!-- la niebla de la bienvenida va debajo de todo el texto -->
    {#if ui.welcome > 0.001 && ui.gateGone}
      <Mist />
    {/if}
    {#if ui.data && ui.tel}
      <Readout />
    {/if}
    {#if ui.data && ui.card}
      <CardView card={ui.card} />
    {/if}
    {#if ui.logo > 0.001}
      <LoopLogo />
    {/if}
    {#if ui.welcome > 0.001 && ui.gateGone}
      <Welcome />
    {/if}
    {#if ui.phrase >= 0}
      <Phrase />
    {/if}
    {#if ui.altitude}
      <p class="altimeter" aria-hidden="true">{ui.altitude}</p>
    {/if}
    <Contact />
    <!-- «Descubre más»: su niebla tapa lo anterior; el formulario y los botones quedan encima -->
    {#if ui.more}
      <More />
    {/if}
    {#if ui.formT > 0.001}
      <Form />
    {/if}
    <p class="credit">Relieve de la cima: swissALTI3D © swisstopo</p>
    <button class="toggle sound" type="button" aria-pressed={!ui.muted} onclick={toggleSound}>
      <span class="dot" class:off={ui.muted}></span>Sonido
    </button>
    <button class="toggle" type="button" aria-pressed={ui.data} onclick={() => (ui.data = !ui.data)}>
      <span class="dot" class:off={!ui.data}></span>Datos
    </button>
  {/if}
</div>
{#if !ui.gateGone}
  <Gate />
{/if}

<style>
  .hud {
    position: absolute; inset: 0; pointer-events: none;
    color: var(--t-data); --line: var(--t-line); --dim: var(--t-data); --veil: rgba(242, 244, 246, 0.72);
    /* la escena ya no es blanca: un halo claro mantiene la tinta legible sobre roca, cielo y sombra */
    text-shadow: 0 0 12px rgba(242, 244, 246, 0.8), 0 0 4px rgba(242, 244, 246, 0.85);
    font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.04em; font-variant-numeric: tabular-nums;
    opacity: 0; transition: opacity 1.6s ease 0.6s, color 1.2s ease;
  }
  .hud.on { opacity: 1; }
  .hud.light { color: var(--snow); --line: rgba(242, 244, 246, 0.3); --dim: rgba(242, 244, 246, 0.6); --veil: rgba(37, 42, 50, 0.55); }
  .toggle {
    position: absolute; z-index: 1; right: 32px; bottom: 30px; pointer-events: auto;
    display: inline-flex; align-items: center; gap: 8px; padding: 10px 2px; min-height: 44px;
    background: none; border: 0; color: var(--dim); font: inherit; text-transform: uppercase; letter-spacing: 0.14em; cursor: pointer;
    transition: color 0.3s;
  }
  .altimeter { position: absolute; left: 32px; bottom: 30px; margin: 0; padding: 12px 0; color: var(--dim); font-size: 10px; letter-spacing: 0.08em; }
  @media (max-width: 640px) { .altimeter { left: 20px; bottom: 18px; } }
  /* atribución obligatoria de los datos abiertos de swisstopo */
  .credit { position: absolute; left: 50%; bottom: 30px; transform: translateX(-50%); margin: 0; padding: 12px 0; color: var(--dim); font-size: 9px; letter-spacing: 0.1em; white-space: nowrap; opacity: 0.8; }
  @media (max-width: 640px) { .credit { bottom: 66px; } }
  .toggle.sound { right: 124px; }
  .toggle:hover, .toggle:focus-visible { color: inherit; }
  .toggle:focus-visible { outline: 1px solid currentColor; outline-offset: 4px; }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; transition: opacity 0.3s; }
  .dot.off { opacity: 0.25; }
  @media (max-width: 640px) { .toggle { right: 20px; bottom: 18px; } .toggle.sound { right: 104px; } }
</style>
