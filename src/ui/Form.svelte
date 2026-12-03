<script lang="ts">
  import { SITE } from '../data/site';
  import { formatDMS } from '../data/Telemetry';
  import {
    LIMITS, MESSAGE_MIN, SERVICE_IDS, SERVICE_LABELS, businessRequired, buildLeadPayload, buildPayload, readValues, validate,
    type ContactErrors, type FieldName,
  } from '../lib/contact/schema';
  import { resolveMode, submitContact, supabaseTarget } from '../lib/contact/submit';
  import { tick } from 'svelte';
  import { ui } from './state.svelte';

  // Formulario de solicitud: el mismo de la web anterior (servicio, datos de contacto, descripción y privacidad).
  // Cada solicitud sale en paralelo hacia la app de gestión (Supabase, función submit_lead) y hacia Web3Forms (email).
  // Las claves se fijan al compilar; sin ninguna, en desarrollo funciona en modo prueba y en producción queda desactivado.
  const accessKey = String(import.meta.env.PUBLIC_WEB3FORMS_ACCESS_KEY ?? '').trim();
  const supabase = supabaseTarget(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.PUBLIC_SUPABASE_ANON_KEY);
  const mode = resolveMode({ web3forms: !!accessKey, supabase: !!supabase }, import.meta.env.DEV);

  const HINTS = { web: 'Nueva web o renovación', inmersiva: 'Experiencias 3D en tiempo real', app: 'Software a medida para tu día a día', qr: 'Acceso directo a tus reseñas', otro: 'Te ayudamos a definirlo' } as const;
  const FAIL = {
    network: 'No hemos podido conectar con el servidor. Comprueba tu conexión y vuelve a intentarlo.',
    timeout: 'El envío está tardando demasiado. Vuelve a intentarlo en unos segundos.',
    rejected: 'No hemos podido enviar tu solicitud en este momento. Vuelve a intentarlo en unos minutos.',
    disabled: 'El envío online todavía no está activo. Escríbenos por correo.',
  } as const;
  const ORDER: FieldName[] = ['service', 'name', 'business', 'email', 'phone', 'message', 'privacy'];

  // Límite local de envíos (el servidor aplica además el suyo).
  const RATE_KEY = 'cloak:contact-submissions', RATE_MAX = 3, RATE_WINDOW_MS = 60 * 60 * 1000;
  function recent(): number[] {
    try { return (JSON.parse(localStorage.getItem(RATE_KEY) ?? '[]') as number[]).filter((t) => Date.now() - t < RATE_WINDOW_MS); } catch { return []; }
  }
  function record() {
    try { localStorage.setItem(RATE_KEY, JSON.stringify([...recent(), Date.now()])); } catch { /* sin almacenamiento: no es crítico */ }
  }

  let form: HTMLFormElement | undefined = $state();
  let done: HTMLElement | undefined = $state();
  let service = $state(''), message = $state('');
  let errors: ContactErrors = $state({});
  let touched: Partial<Record<FieldName, boolean>> = $state({});
  let tried = $state(false), sending = $state(false), sent = $state(false), test = $state(false);
  let alert = $state('');
  const open = $derived(ui.formT > 0.6);
  const needsBusiness = $derived(businessRequired(service as never));
  const shown = $derived(Object.fromEntries(ORDER.map((f) => [f, tried || touched[f] ? errors[f] : undefined])) as ContactErrors);

  $effect(() => {
    if (open) form?.querySelector<HTMLElement>('.sel-btn')?.focus({ preventScroll: true });
    else { menu = false; if (sent) { sent = false; alert = ''; } }
  });

  const values = () => readValues(new FormData(form!));
  function refresh() { errors = validate(values()); }
  function blur(e: FocusEvent) {
    const t = e.target as HTMLInputElement;
    // un campo vacío por el que solo se pasa no se marca: evita errores prematuros
    if (t.name && t.value && ORDER.includes(t.name as FieldName)) { touched[t.name as FieldName] = true; refresh(); }
  }
  function change(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.name === 'service' || t.name === 'privacy') touched[t.name] = true;
    if (tried || touched[t.name as FieldName]) refresh();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (sending) return; // contra el doble envío
    alert = '';
    tried = true;
    const v = values();
    errors = validate(v);
    const bad = ORDER.filter((f) => errors[f]);
    if (bad.length) {
      alert = `Revisa ${bad.length === 1 ? 'el campo marcado' : `los ${bad.length} campos marcados`} para poder enviar la solicitud.`;
      form?.querySelector<HTMLElement>(`[data-focus="${bad[0]}"], [name="${bad[0]}"]`)?.focus();
      return;
    }
    if (mode !== 'test' && recent().length >= RATE_MAX) {
      alert = 'Has enviado varias solicitudes en poco tiempo. Espera un rato antes de volver a intentarlo; ya hemos recibido las anteriores.';
      return;
    }
    sending = true;
    const result = await submitContact({
      web3forms: accessKey ? buildPayload(v, accessKey) : undefined,
      supabase: supabase ? { ...supabase, args: buildLeadPayload(v) } : undefined,
    }, mode);
    sending = false;
    if (result.ok) {
      if (!result.test) record();
      if (result.failed) console.warn('[contacto] Canal de envío con error:', result.failed);
      form?.reset();
      service = ''; message = ''; errors = {}; touched = {}; tried = false;
      test = result.test;
      sent = true;
      queueMicrotask(() => done?.focus({ preventScroll: true }));
      return;
    }
    // error recuperable: lo escrito se conserva
    alert = `No se ha enviado la solicitud. ${FAIL[result.reason]} Tus datos siguen en el formulario.`;
    if (result.detail) console.warn('[contacto] Respuesta del servicio de envío:', result.detail);
  }
  // Desplegable propio del servicio: la lista nativa no se puede estilar y se salía del panel.
  // El valor viaja en un campo oculto; el botón hace de combobox y la lista se recorre con las flechas.
  let menu = $state(false), active = $state(0);
  let selBox: HTMLElement | undefined = $state();
  function openMenu() { active = Math.max(0, SERVICE_IDS.indexOf(service as never)); menu = true; }
  async function pick(id: string) {
    service = id; menu = false; touched.service = true;
    await tick(); // el campo oculto ya lleva el valor nuevo
    refresh();
  }
  function selKey(e: KeyboardEvent) {
    const n = SERVICE_IDS.length;
    if (!menu) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMenu(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menu = false; } // cierra la lista, no el formulario
    else if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % n; }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active + n - 1) % n; }
    else if (e.key === 'Home') { e.preventDefault(); active = 0; }
    else if (e.key === 'End') { e.preventDefault(); active = n - 1; }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void pick(SERVICE_IDS[active]); }
    else if (e.key === 'Tab') menu = false;
  }
  function outside(e: PointerEvent) { if (menu && selBox && !selBox.contains(e.target as Node)) menu = false; }
  function close() { ui.form = false; }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && ui.form) close(); }
</script>

<svelte:window onkeydown={key} onpointerdown={outside} />

<section class="panel" data-lenis-prevent style="opacity:{Math.max(0, (ui.formT - 0.45) / 0.55)}; transform: translateY(calc(-50% + {(1 - ui.formT) * 26}px))" inert={!open} aria-label="Contacto">
  <p class="meta">
    <span>07 · Contacto</span>
    {#if ui.tel}<span>{formatDMS(ui.tel.latitude, 'N', 'S')} · {formatDMS(ui.tel.longitude, 'E', 'O')}</span>{/if}
  </p>
  {#if sent}
    <div class="done" bind:this={done} tabindex="-1" role="status">
      {#if test}<p class="tag">Modo prueba · no se ha enviado nada</p>{/if}
      <h2>¡Gracias por contactar con cLoak Studios!</h2>
      <p>Hemos recibido tu solicitud. Revisaremos la información y nos pondremos en contacto contigo.</p>
      <div class="actions">
        <button class="back" type="button" onclick={close}>← Volver</button>
        <button class="send" type="button" onclick={() => (sent = false)}>Enviar otra</button>
      </div>
    </div>
  {:else}
    <h2>Todo gran proyecto comienza con una idea.</h2>
    <form bind:this={form} onsubmit={submit} onfocusout={blur} oninput={change} onchange={change} novalidate>
      {#if mode === 'test'}
        <p class="notice"><strong>Modo prueba.</strong> Faltan las variables de Supabase y de Web3Forms: el formulario valida y muestra la solicitud en la consola, pero no envía nada.</p>
      {:else if mode === 'disabled'}
        <p class="notice">El envío online todavía no está activo. Escríbenos a <a href="mailto:{SITE.email}">{SITE.email}</a>.</p>
      {/if}

      <div class="field" class:bad={shown.service}>
        <span id="lf-service-l">¿Qué servicio te interesa? <em>obligatorio</em></span>
        <div class="sel" bind:this={selBox}>
          <input type="hidden" name="service" value={service} />
          <button class="sel-btn" class:empty={!service} type="button" data-focus="service" role="combobox" aria-haspopup="listbox" aria-expanded={menu} aria-controls="lf-service-list"
            aria-labelledby="lf-service-l lf-service-v" aria-activedescendant={menu ? `lf-service-o${active}` : undefined} aria-invalid={shown.service ? 'true' : undefined} aria-describedby="lf-service-e"
            onclick={() => (menu ? (menu = false) : openMenu())} onkeydown={selKey}>
            <span id="lf-service-v">{service ? SERVICE_LABELS[service as keyof typeof SERVICE_LABELS] : 'Elige un servicio'}</span>
          </button>
          {#if menu}
            <ul class="sel-list" id="lf-service-list" role="listbox" aria-labelledby="lf-service-l">
              {#each SERVICE_IDS as id, i (id)}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <li id="lf-service-o{i}" role="option" aria-selected={service === id} class:active={active === i} onclick={() => pick(id)} onpointerenter={() => (active = i)}>
                  <strong>{SERVICE_LABELS[id]}</strong><span>{HINTS[id]}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
        <small id="lf-service-e" class="err">{shown.service ?? ''}</small>
      </div>

      <div class="grid">
        <label class:bad={shown.name}>
          <span>Nombre <em>obligatorio</em></span>
          <input name="name" autocomplete="name" maxlength={LIMITS.name} required aria-invalid={shown.name ? 'true' : undefined} aria-describedby="lf-name-e" />
          <small id="lf-name-e" class="err">{shown.name ?? ''}</small>
        </label>
        <label class:bad={shown.business}>
          <span>Nombre del negocio <em class:opt={!needsBusiness}>{needsBusiness ? 'obligatorio' : 'opcional'}</em></span>
          <input name="business" autocomplete="organization" maxlength={LIMITS.business} aria-required={needsBusiness} aria-invalid={shown.business ? 'true' : undefined} aria-describedby="lf-business-e" />
          <small id="lf-business-e" class="err">{shown.business ?? ''}</small>
        </label>
        <label class:bad={shown.email}>
          <span>Email <em>obligatorio</em></span>
          <input name="email" type="email" inputmode="email" autocomplete="email" spellcheck="false" maxlength={LIMITS.email} placeholder="nombre@negocio.com" required aria-invalid={shown.email ? 'true' : undefined} aria-describedby="lf-email-e" />
          <small id="lf-email-e" class="err">{shown.email ?? ''}</small>
        </label>
        <label class:bad={shown.phone}>
          <span>Teléfono <em class="opt">opcional</em></span>
          <input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength={LIMITS.phone} aria-invalid={shown.phone ? 'true' : undefined} aria-describedby="lf-phone-e" />
          <small id="lf-phone-e" class="err">{shown.phone ?? ''}</small>
        </label>
      </div>

      <label class:bad={shown.message}>
        <span>{service === 'otro' ? 'Explícanos qué necesitas' : 'Cuéntanos sobre tu proyecto'} <em>obligatorio</em></span>
        <textarea name="message" rows="3" bind:value={message} minlength={MESSAGE_MIN} maxlength={LIMITS.message} placeholder="¿Qué necesitas? ¿Qué te gustaría conseguir?" required aria-invalid={shown.message ? 'true' : undefined} aria-describedby="lf-message-e"></textarea>
        <small class="row"><span id="lf-message-e" class="err">{shown.message ?? ''}</span><span class="count" aria-hidden="true">{message.length} / {LIMITS.message}</span></small>
      </label>

      <!-- Trampa contra bots: invisible para personas y tecnologías de apoyo -->
      <div class="hp" aria-hidden="true">
        <label>No rellenes este campo <input type="checkbox" name="botcheck" tabindex="-1" autocomplete="off" /></label>
      </div>

      <div class="consent" class:bad={shown.privacy}>
        <label>
          <input type="checkbox" name="privacy" required aria-invalid={shown.privacy ? 'true' : undefined} aria-describedby="lf-privacy-e" />
          <span>He leído y acepto la <a href="{import.meta.env.BASE_URL}privacidad/" target="_blank" rel="noopener">política de privacidad</a>. <em>obligatorio</em></span>
        </label>
        <small id="lf-privacy-e" class="err">{shown.privacy ?? ''}</small>
      </div>

      <p class="alert" role="alert">{alert}</p>

      <div class="actions">
        <button class="back" type="button" onclick={close}>← Volver</button>
        <button class="send" type="submit" disabled={sending || mode === 'disabled'} aria-busy={sending}>{sending ? 'Enviando…' : 'Enviar solicitud'}</button>
      </div>
      <p class="note">Tus datos se utilizarán únicamente para gestionar tu consulta.</p>
    </form>
  {/if}
</section>

<style>
  .panel {
    /* por encima de los botones y el crédito del HUD: en pantallas estrechas el panel los cubre */
    position: absolute; z-index: 2; top: 50%; right: max(32px, 12vw); width: min(480px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); overflow-y: auto; overscroll-behavior: contain;
    box-sizing: border-box; padding: 26px 28px 20px; scrollbar-width: thin; scrollbar-color: rgba(37, 42, 50, 0.3) transparent;
    background: rgba(242, 244, 246, 0.95); color: #252a32; border: 1px solid rgba(37, 42, 50, 0.12); pointer-events: auto;
    font-family: var(--font-mono); font-size: 11px; letter-spacing: 0.04em; text-shadow: none;
    --ink-dim: rgba(37, 42, 50, 0.66); --ink-line: rgba(37, 42, 50, 0.26); --bad: #9c2b2b;
  }
  .meta { display: flex; justify-content: space-between; gap: 12px; margin: 0 0 18px; color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; font-variant-numeric: tabular-nums; }
  .meta::before { content: ''; position: absolute; top: 14px; left: 28px; width: 28px; height: 1px; background: var(--ink-line); }
  h2 { margin: 0 0 18px; font-weight: 400; font-size: 15px; line-height: 1.6; letter-spacing: 0.16em; text-transform: uppercase; }
  form { display: grid; gap: 12px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 14px; }
  label, .field { display: grid; gap: 5px; align-content: start; min-width: 0; }
  label > span, .field > span { color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; }
  em { font-style: normal; font-size: 8.5px; letter-spacing: 0.1em; margin-left: 4px; color: #252a32; text-transform: uppercase; white-space: nowrap; }
  em.opt { color: var(--ink-dim); }
  input:not([type='checkbox']), textarea, .sel-btn {
    font: inherit; font-size: 13px; letter-spacing: 0.02em; color: inherit; background: rgba(255, 255, 255, 0.6); border: 0; border-bottom: 1px solid var(--ink-line);
    padding: 8px 8px; border-radius: 0; resize: none; width: 100%; min-width: 0; min-height: 40px; transition: border-color 0.3s, background 0.3s;
  }
  .sel { position: relative; }
  .sel-btn { display: block; text-align: left; text-transform: none; cursor: pointer; padding-right: 30px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    background-image: linear-gradient(45deg, transparent 50%, #252a32 50%), linear-gradient(135deg, #252a32 50%, transparent 50%);
    background-position: calc(100% - 15px) 50%, calc(100% - 10px) 50%; background-size: 5px 5px; background-repeat: no-repeat; }
  .sel-btn.empty { color: rgba(37, 42, 50, 0.4); }
  /* la lista ocupa exactamente el ancho del campo: nunca sobresale del panel */
  .sel-list { position: absolute; z-index: 3; top: 100%; left: 0; right: 0; margin: 0; padding: 4px 0; list-style: none; background: #fff; border: 1px solid #252a32; border-top: 0; box-shadow: 0 14px 30px rgba(37, 42, 50, 0.16); }
  .sel-list li { display: grid; gap: 2px; padding: 9px 10px; cursor: pointer; }
  .sel-list li.active { background: rgba(37, 42, 50, 0.07); }
  .sel-list strong { font-weight: 400; font-size: 12px; letter-spacing: 0.04em; }
  .sel-list li > span { font-size: 9.5px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.62; }
  .sel-list li[aria-selected='true'] strong::after { content: ' ·'; }
  input::placeholder, textarea::placeholder { color: rgba(37, 42, 50, 0.4); }
  input:focus, textarea:focus, .sel-btn:focus { outline: none; border-color: #252a32; background-color: #fff; }
  .bad input:not([type='checkbox']), .bad textarea, .bad .sel-btn { border-color: var(--bad); }
  small { font-size: 10px; letter-spacing: 0.02em; line-height: 1.4; }
  .err { color: var(--bad); }
  .err:empty { display: none; }
  .row { display: flex; justify-content: space-between; gap: 12px; }
  .count { margin-left: auto; color: var(--ink-dim); font-variant-numeric: tabular-nums; }
  .hp { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }
  .consent { display: grid; gap: 5px; }
  .consent label { display: flex; gap: 10px; align-items: flex-start; cursor: pointer; }
  .consent label > span { text-transform: none; letter-spacing: 0.03em; font-size: 11px; line-height: 1.5; }
  .consent input { appearance: none; flex: none; width: 18px; height: 18px; margin: 0; border: 1px solid #252a32; background: rgba(255, 255, 255, 0.6); cursor: pointer; }
  .consent input:checked { background: #252a32; box-shadow: inset 0 0 0 3px #f2f4f6; }
  .consent input:focus-visible { outline: 1px solid #252a32; outline-offset: 3px; }
  .consent.bad input { border-color: var(--bad); }
  a { color: inherit; text-underline-offset: 3px; }
  .alert { margin: 0; color: var(--bad); font-size: 10.5px; line-height: 1.5; }
  .alert:empty { display: none; }
  .notice { margin: 0; padding: 9px 10px; border: 1px dashed var(--ink-line); color: var(--ink-dim); font-size: 10px; line-height: 1.5; }
  .actions { display: flex; justify-content: space-between; align-items: center; margin-top: 2px; }
  button { font: inherit; text-transform: uppercase; letter-spacing: 0.14em; cursor: pointer; min-height: 44px; color: inherit; background: none; border: 0; }
  .back { color: var(--ink-dim); padding: 0 2px; transition: color 0.3s; }
  .back:hover, .back:focus-visible { color: inherit; }
  .send { border: 1px solid #252a32; padding: 0 22px; transition: background 0.3s, color 0.3s; }
  .send:hover:not(:disabled), .send:focus-visible { background: #252a32; color: #f2f4f6; }
  .send:disabled { opacity: 0.5; cursor: default; }
  button:focus-visible { outline: 1px solid #252a32; outline-offset: 4px; }
  .note { margin: 0; color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.06em; }
  .done { display: grid; gap: 12px; outline: none; }
  .done h2 { margin: 0; }
  .done p { margin: 0; font-size: 12px; line-height: 1.6; }
  .done .tag { color: var(--ink-dim); font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; }
  @media (max-width: 760px) {
    .panel { right: 16px; padding: 22px 18px 14px; }
    h2 { font-size: 13px; margin-bottom: 14px; }
    textarea { height: 84px; }
  }
  @media (max-width: 420px) { .grid { grid-template-columns: 1fr; } .meta span + span { display: none; } }
  /* en táctil, 16 px: por debajo iOS amplía la página al enfocar un campo */
  @media (pointer: coarse) { input:not([type='checkbox']), textarea, .sel-btn { font-size: 16px; } }
</style>
