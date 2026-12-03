<script lang="ts">
  import { SITE } from '../data/site';
  import { CONTACT_PROMPT } from '../world/journey';
  import { ui } from './state.svelte';

  let copied = $state(false);
  async function copy(e: MouseEvent) {
    // en pantallas táctiles el toque copia la dirección; con ratón el enlace abre el correo
    if (!matchMedia('(pointer: coarse)').matches) return;
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(SITE.email);
      copied = true;
      setTimeout(() => (copied = false), 2200);
    } catch {
      location.href = `mailto:${SITE.email}`;
    }
  }
</script>

<div class="contact" style="opacity:{ui.contact}" inert={ui.contact < 0.5}>
  <a href="mailto:{SITE.email}" onclick={copy} aria-live="polite">{copied ? 'Copiado' : SITE.email}</a>
  <!-- abre el formulario: la cámara se retira a una vista panorámica y el panel entra -->
  <button class="talk" type="button" onclick={() => (ui.form = true)}>{CONTACT_PROMPT}</button>
</div>

<style>
  .contact {
    position: absolute; left: 50%; top: calc(50% + 34px); transform: translateX(-50%); display: flex; gap: 22px; align-items: baseline; justify-content: center; flex-wrap: wrap; width: max-content; max-width: 90vw;
    font-family: var(--font-mono); font-weight: 300; font-size: 12px; letter-spacing: 0.06em; pointer-events: none;
  }
  a { pointer-events: auto; color: inherit; text-decoration: none; border-bottom: 1px solid var(--line); padding: 12px 0 3px; transition: border-color 0.3s; }
  a:hover, a:focus-visible { border-color: currentColor; }
  a:focus-visible { outline: 1px solid currentColor; outline-offset: 5px; }
  .talk { pointer-events: auto; font: inherit; background: none; cursor: pointer; min-height: 44px; color: inherit; border: 1px solid var(--line); padding: 10px 18px; text-transform: uppercase; letter-spacing: 0.14em; transition: background 0.3s, border-color 0.3s; }
  .talk:hover, .talk:focus-visible { background: var(--line); border-color: currentColor; }
  @media (max-width: 640px) { .contact { gap: 4px 16px; top: calc(50% + 44px); } }
</style>
