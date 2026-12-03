<script lang="ts">
  import { SITE } from '../data/site';
  import { formatDMS } from '../data/Telemetry';
  import { ui } from './state.svelte';

  // Formulario de contacto: se llega desde «¿Hablamos?» con un movimiento de cámara hacia una vista panorámica.
  // No hay servidor: al enviar se abre el correo del visitante con el mensaje ya escrito.
  let name = $state(''), email = $state(''), idea = $state('');
  let sent = $state(false);
  let first: HTMLInputElement | undefined = $state();
  const open = $derived(ui.formT > 0.6);
  $effect(() => { if (open) first?.focus({ preventScroll: true }); else sent = false; });

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const subject = `Una idea para ${SITE.name}${name ? ` · ${name}` : ''}`;
    const body = `${idea}\n\n${name}\n${email}`;
    location.href = `mailto:${SITE.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    sent = true;
  }
  function close() { ui.form = false; }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && ui.form) close(); }
</script>

<svelte:window onkeydown={key} />

<section class="panel" style="opacity:{Math.max(0, (ui.formT - 0.45) / 0.55)}; transform: translateY(calc(-50% + {(1 - ui.formT) * 26}px))" inert={!open} aria-label="Contacto">
  <p class="meta">
    <span>07 · Contacto</span>
    {#if ui.tel}<span>{formatDMS(ui.tel.latitude, 'N', 'S')} · {formatDMS(ui.tel.longitude, 'E', 'O')}</span>{/if}
  </p>
  <h2>Todo gran proyecto comienza con una idea.</h2>
  <form onsubmit={submit}>
    <label><span>Nombre</span><input bind:this={first} bind:value={name} name="name" autocomplete="name" required /></label>
    <label><span>Correo</span><input bind:value={email} type="email" name="email" autocomplete="email" required /></label>
    <label><span>Tu idea</span><textarea bind:value={idea} name="idea" rows="4" required></textarea></label>
    <div class="actions">
      <button class="back" type="button" onclick={close}>← Volver</button>
      <button class="send" type="submit">Enviar</button>
    </div>
    <p class="note" aria-live="polite">{sent ? 'Se ha abierto tu correo con el mensaje listo para enviar.' : `Se enviará desde tu correo a ${SITE.email}`}</p>
  </form>
</section>

<style>
  .panel {
    position: absolute; top: 50%; right: max(32px, 17vw); width: min(400px, calc(100vw - 32px)); box-sizing: border-box; padding: 26px 28px 20px;
    background: rgba(242, 244, 246, 0.94); color: #252a32; border: 1px solid rgba(37, 42, 50, 0.12); pointer-events: auto;
    font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.04em; text-shadow: none;
    --ink-dim: rgba(37, 42, 50, 0.62); --ink-line: rgba(37, 42, 50, 0.26);
  }
  .meta { display: flex; justify-content: space-between; gap: 12px; margin: 0 0 18px; color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; font-variant-numeric: tabular-nums; }
  .meta::before { content: ''; position: absolute; top: 14px; left: 28px; width: 28px; height: 1px; background: var(--ink-line); }
  h2 { margin: 0 0 20px; font-weight: 400; font-size: 15px; line-height: 1.6; letter-spacing: 0.16em; text-transform: uppercase; }
  form { display: grid; gap: 14px; }
  label { display: grid; gap: 5px; }
  label span { color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; }
  input, textarea {
    font: inherit; font-size: 13px; letter-spacing: 0.02em; color: inherit; background: rgba(255, 255, 255, 0.6); border: 0; border-bottom: 1px solid var(--ink-line);
    padding: 9px 8px; border-radius: 0; resize: none; transition: border-color 0.3s, background 0.3s;
  }
  input:focus, textarea:focus { outline: none; border-color: #252a32; background: #fff; }
  .actions { display: flex; justify-content: space-between; align-items: center; margin-top: 4px; }
  button { font: inherit; text-transform: uppercase; letter-spacing: 0.14em; cursor: pointer; min-height: 44px; color: inherit; background: none; border: 0; }
  .back { color: var(--ink-dim); padding: 0 2px; transition: color 0.3s; }
  .back:hover, .back:focus-visible { color: inherit; }
  .send { border: 1px solid #252a32; padding: 0 26px; transition: background 0.3s, color 0.3s; }
  .send:hover, .send:focus-visible { background: #252a32; color: #f2f4f6; }
  button:focus-visible { outline: 1px solid #252a32; outline-offset: 4px; }
  .note { margin: 0; color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.06em; }
  @media (max-width: 760px) {
    .panel { right: 16px; padding: 22px 20px 16px; }
    h2 { font-size: 13px; margin-bottom: 16px; }
    textarea { height: 76px; }
  }
</style>
