<script lang="ts">
  import type { Card } from './state.svelte';

  let { card }: { card: Card } = $props();
  // la ficha se abre hacia el lado con más sitio; una línea fina la une al punto señalado
  const right = $derived(card.x < innerWidth * 0.6);
  const up = $derived(card.y > innerHeight * 0.55);
  const dx = $derived(right ? 46 : -46);
  const dy = $derived(up ? -34 : 34);
</script>

<div class="card" style="left:{card.x}px; top:{card.y}px" role="status" aria-live="polite">
  <svg class="lead" width="2" height="2" aria-hidden="true">
    <circle cx="0" cy="0" r="2.5" />
    <line x1="0" y1="0" x2={dx} y2={dy} />
  </svg>
  <div class="body" class:left={!right} class:up style="transform: translate({dx}px, {dy}px)">
    <h2>{card.title}</h2>
    <dl>
      {#each card.lines as [k, v] (k)}
        <div><dt>{k}</dt><dd>{v}</dd></div>
      {/each}
    </dl>
    {#if card.note}<p>{card.note}</p>{/if}
  </div>
</div>

<style>
  .card { position: absolute; width: 0; height: 0; animation: in 0.35s ease both; }
  @keyframes in { from { opacity: 0; } to { opacity: 1; } }
  .lead { position: absolute; left: 0; top: 0; overflow: visible; }
  .lead line { stroke: var(--line); stroke-width: 1; }
  .lead circle { fill: none; stroke: currentColor; stroke-width: 1; }
  /* velo esmerilado: la ficha se lee igual sobre nieve que sobre roca */
  .body { position: absolute; left: 0; top: 0; width: 244px; padding: 9px 10px 9px 12px; border-left: 1px solid var(--line); background: var(--veil); backdrop-filter: blur(7px); -webkit-backdrop-filter: blur(7px); }
  .body.left { left: -244px; padding: 9px 12px 9px 10px; border-left: 0; border-right: 1px solid var(--line); }
  .body.up { top: auto; bottom: 0; }
  h2 { margin: 0 0 7px; font: inherit; text-transform: uppercase; letter-spacing: 0.16em; font-size: 10px; }
  dl { margin: 0; display: grid; gap: 4px; }
  dl > div { display: grid; grid-template-columns: 92px 1fr; gap: 8px; align-items: baseline; }
  dt { color: var(--dim); font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.1em; }
  dd { margin: 0; }
  p { margin: 9px 0 0; color: var(--dim); font-size: 8.5px; line-height: 1.45; letter-spacing: 0.02em; }
</style>
