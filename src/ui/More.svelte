<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SITE } from '../data/site';
  import { ABOUT, PROJECTS, SERVICES } from '../data/more';
  import { ui } from './state.svelte';
  import Veil from './Veil.svelte';
  import { REST, arrive, drawWind, fitCanvas, frontOut, leave, makeStreaks, type Pose } from './gust';

  /*
   * Sección «Descubre más»: se abre desde la estación de contacto. Una niebla con viento sube y tapa la pantalla
   * (Veil.svelte) y sobre ella van tres pantallas completas: servicios, quién está detrás y el formulario. Entre
   * pantallas, una ráfaga lateral se lleva el título y trae el siguiente, como «Bienvenido». En la tercera la niebla
   * se abre y debajo está la panorámica del formulario (ui.form, la misma de «¿Hablamos?»).
   * Mientras está abierta, el scroll del recorrido queda retenido (main.ts).
   */
  const SCREENS = [
    { kicker: 'Lo que hacemos', title: 'Servicios' },
    { kicker: ABOUT.kicker, title: ABOUT.title },
    { kicker: '', title: 'Contacto' },
  ] as const;
  const LAST = SCREENS.length - 1;
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** duraciones (ms): subida de la niebla, ráfaga que trae un título, ráfaga que se lo lleva, abertura del formulario */
  const RISE_MS = reduced ? 400 : 1400, IN_MS = 1700, OUT_MS = 650, OPEN_MS = reduced ? 400 : 1500;

  /** pantalla en la que se está y la que tiene el contenido montado (cambia entre la ráfaga de salida y la de llegada) */
  let at = $state(0), shown = $state(0);
  let busy = $state(true);
  let cover = $state(0), open = $state(0);
  let bodyIn = $state(false);
  let poses = $state<Pose[]>([]);
  const letters = $derived([...SCREENS[shown].title].map((ch) => (ch === ' ' ? ' ' : ch)));

  let title: HTMLElement | undefined = $state();
  let page: HTMLElement | undefined = $state();
  let wind: HTMLCanvasElement;
  const streaks = makeStreaks(50);
  let alive = true;

  $effect(() => { ui.moreCover = cover * (1 - open); });

  const ease = (k: number) => k * k * (3 - 2 * k);
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  /** Llama a fn con k de 0 a 1 durante ms. */
  function tween(ms: number, fn: (k: number) => void) {
    return new Promise<void>((res) => {
      const t0 = performance.now();
      const step = (now: number) => {
        if (!alive) return res();
        const k = Math.min(1, Math.max(0, (now - t0) / ms));
        fn(k);
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  }

  /** centro x de cada letra del título y su línea, sin las transformaciones */
  let cx: number[] = [], lineY = 0;
  function measure() {
    if (!title) return;
    const box = title.getBoundingClientRect();
    cx = [...title.querySelectorAll('span')].map((sp) => box.left + sp.offsetLeft + sp.offsetWidth / 2);
    lineY = box.top + box.height / 2;
    fitCanvas(wind);
  }

  async function show(i: number) {
    shown = i;
    poses = [...SCREENS[i].title].map(() => ({ ...REST, op: reduced ? 1 : 0 }));
    await tick();
    if (i === LAST) {
      // el recorrido va al punto del botón bajo la niebla; luego la niebla se abre mientras la cámara se retira
      ui.form = true;
      if (!reduced) await wait(700);
      await tween(OPEN_MS, (k) => (open = ease(k)));
      return;
    }
    if (page) page.scrollTop = 0;
    if (reduced) { bodyIn = true; }
    else {
      await document.fonts.ready;
      measure();
      setTimeout(() => (bodyIn = true), IN_MS * 0.5);
      await tween(IN_MS, (g) => { poses = arrive(g, cx); drawWind(wind, streaks, g, lineY); });
      poses = poses.map(() => ({ ...REST }));
    }
    title?.focus({ preventScroll: true });
  }

  async function hide(i: number) {
    if (i === LAST) {
      await tween(reduced ? 300 : 600, (k) => (open = 1 - ease(k)));
      ui.form = false;
      return;
    }
    bodyIn = false;
    if (reduced) { await wait(200); return; }
    measure();
    await tween(OUT_MS, (g) => { poses = leave(g, cx); drawWind(wind, streaks, Math.min(0.999, g * 0.85 + 0.1), lineY, frontOut); });
    drawWind(wind, streaks, 1, lineY);
  }

  let quietUntil = 0;
  async function go(n: number) {
    if (busy || n === at || n < 0 || n > LAST) return;
    busy = true;
    await hide(at);
    at = n;
    await show(n);
    busy = false;
    quietUntil = performance.now() + 450;
  }

  async function exit() {
    if (busy) return;
    busy = true;
    const fromForm = at === LAST;
    await hide(at);
    // la cámara vuelve del formulario bajo la niebla antes de retirarla
    if (fromForm && !reduced) await wait(1100);
    await tween(RISE_MS * 0.85, (k) => (cover = 1 - ease(k)));
    ui.moreCover = 0;
    ui.more = false;
  }

  const step = (dir: number) => (at + dir < 0 ? exit() : go(at + dir));

  onMount(() => {
    void (async () => {
      await tween(RISE_MS, (k) => (cover = ease(k)));
      await show(0);
      busy = false;
      quietUntil = performance.now() + 450;
    })();
    const onResize = () => fitCanvas(wind);
    addEventListener('resize', onResize);
    return () => { alive = false; removeEventListener('resize', onResize); ui.moreCover = 0; };
  });

  // el «← Volver» del formulario (o Escape) lo cierra: aquí eso es retroceder una pantalla
  $effect(() => { if (at === LAST && !busy && !ui.form) void go(LAST - 1); });

  /** dentro del panel del formulario mandan sus campos y su propio scroll */
  const inPanel = (t: EventTarget | null) => t instanceof Element && !!t.closest('.panel');
  /** la pantalla tiene scroll interno (móvil): solo se pasa de pantalla desde el borde */
  function atEdge(dir: number) {
    if (at === LAST || !page) return true;
    return dir > 0 ? page.scrollTop + page.clientHeight >= page.scrollHeight - 2 : page.scrollTop <= 2;
  }

  let acc = 0, accAt = 0;
  function wheel(e: WheelEvent) {
    if (busy || inPanel(e.target) || performance.now() < quietUntil) return;
    const dir = Math.sign(e.deltaY);
    if (!dir || !atEdge(dir)) { acc = 0; return; }
    const now = performance.now();
    if (now - accAt > 300 || Math.sign(acc) !== dir) acc = 0;
    accAt = now; acc += e.deltaY;
    if (Math.abs(acc) < 40) return;
    acc = 0;
    void step(dir);
  }

  let touchY = 0, touchEdge = [false, false];
  function touchstart(e: TouchEvent) { touchY = e.touches[0].clientY; touchEdge = [atEdge(-1), atEdge(1)]; }
  function touchend(e: TouchEvent) {
    if (busy || inPanel(e.target)) return;
    const dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dy) < 60) return;
    const dir = dy < 0 ? 1 : -1;
    if (touchEdge[dir > 0 ? 1 : 0]) void step(dir);
  }

  function key(e: KeyboardEvent) {
    if (busy || inPanel(e.target)) return;
    if (e.key === 'Escape') { if (at !== LAST) { e.preventDefault(); void exit(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'PageDown') { if (atEdge(1)) { e.preventDefault(); void step(1); } }
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') { if (atEdge(-1)) { e.preventDefault(); void step(-1); } }
  }

  const pose = (p: Pose | undefined) => {
    const q = p ?? REST;
    return `opacity:${q.op};transform:translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px) rotate(${q.rot.toFixed(2)}deg);filter:blur(${q.blur.toFixed(2)}px)`;
  };
</script>

<svelte:window onwheel={wheel} onkeydown={key} ontouchstart={touchstart} ontouchend={touchend} />

<!-- en la pantalla del formulario la niebla está abierta: el puntero pasa a la escena -->
<section class="more" class:through={shown === LAST} aria-label="Descubre más">
  <Veil {cover} {open} />
  <canvas class="wind" bind:this={wind} aria-hidden="true"></canvas>

  <div class="chrome" style="opacity:{cover}" inert={cover < 0.9}>
    <button class="back" type="button" onclick={exit}>← Volver a la montaña</button>
    <nav class="dots" aria-label="Pantallas">
      {#each SCREENS as s, i (i)}
        <button type="button" class:on={at === i} aria-label={s.title} aria-current={at === i ? 'step' : undefined} onclick={() => go(i)}></button>
      {/each}
    </nav>
  </div>

  {#if shown < LAST}
    <div class="page" bind:this={page} data-lenis-prevent style="opacity:{cover}" inert={cover < 0.9}>
      <div class="in">
        <p class="kicker" class:shown={bodyIn}>{SCREENS[shown].kicker}</p>
        <h2 class="title" bind:this={title} tabindex="-1" aria-label={SCREENS[shown].title}>
          {#each letters as ch, i (shown + ':' + i)}<span style={pose(poses[i])} aria-hidden="true">{ch}</span>{/each}
        </h2>

        <div class="body" class:shown={bodyIn}>
          {#if shown === 0}
            <ul class="services">
              {#each SERVICES as s, i (s.id)}
                <li>
                  <span class="n">{String(i + 1).padStart(2, '0')}</span>
                  <h3>{s.label}</h3>
                  <p>{s.text}</p>
                </li>
              {/each}
            </ul>
          {:else}
            <div class="about">
              <div class="photo" class:empty={!ABOUT.photo}>
                {#if ABOUT.photo}<img src={ABOUT.photo} alt="Retrato" />{:else}<span>Foto</span>{/if}
              </div>
              <div class="bio">
                {#each ABOUT.paragraphs as t (t)}<p>{t}</p>{/each}
                <a href="mailto:{SITE.email}">{SITE.email}</a>
              </div>
            </div>
            <ul class="projects">
              {#each PROJECTS as p (p.name)}
                <li class:pending={p.provisional}><strong>{p.name}</strong><span>{p.kind}</span></li>
              {/each}
            </ul>
          {/if}
          <button class="next" type="button" onclick={() => go(shown + 1)}>
            {SCREENS[shown + 1].title}
            <svg width="10" height="20" viewBox="0 0 14 34" aria-hidden="true"><path d="M7 0v31M1 25.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.4" /></svg>
          </button>
        </div>
      </div>
    </div>
  {:else}
    <a class="mail" style="opacity:{open}" href="mailto:{SITE.email}">{SITE.email}</a>
  {/if}
</section>

<style>
  .more {
    position: absolute; inset: 0; z-index: 1; pointer-events: auto; text-shadow: none; color: var(--t-head);
    font-family: var(--font-mono); font-size: 12px; letter-spacing: 0.04em;
    --ink-dim: var(--t-sub); --rule: rgba(37, 42, 50, 0.22);
  }
  .more.through { pointer-events: none; }
  .wind { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }

  .chrome { position: absolute; inset: 0; pointer-events: none; }
  .back {
    position: absolute; z-index: 1; top: 20px; left: 50%; translate: -50% 0; pointer-events: auto; min-height: 44px; padding: 10px 16px; white-space: nowrap;
    background: rgba(255, 255, 255, 0.55); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); border: 1px solid rgba(255, 255, 255, 0.7);
    color: var(--t-head); font: 400 10px var(--font-mono); letter-spacing: 0.18em; text-transform: uppercase; cursor: pointer; transition: background 0.4s;
  }
  .back:hover, .back:focus-visible { background: rgba(255, 255, 255, 0.9); }
  .dots { position: absolute; z-index: 1; left: 22px; top: 50%; translate: 0 -50%; display: grid; pointer-events: auto; }
  /* punto pequeño con zona de pulsación amplia */
  .dots button { width: 32px; height: 32px; padding: 0; background: none; border: 0; cursor: pointer; display: grid; place-items: center; }
  .dots button::before { content: ''; width: 6px; height: 6px; border-radius: 50%; border: 1px solid var(--t-head); transition: background 0.4s, scale 0.4s; }
  .dots button.on::before { background: var(--t-head); scale: 1.25; }
  button:focus-visible, a:focus-visible { outline: 1px solid var(--t-head); outline-offset: 4px; }

  .page { position: absolute; inset: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; display: grid; }
  .page::-webkit-scrollbar { display: none; }
  .in { align-self: center; justify-self: center; box-sizing: border-box; width: min(1060px, 100%); padding: 96px clamp(22px, 6vw, 72px) 56px; display: flex; flex-direction: column; align-items: center; }

  /* encabezado y título: los de las frases del recorrido (Phrase.svelte) */
  .kicker { margin: 0 0 clamp(10px, 1.1vw, 18px); font-family: var(--font-serif); font-weight: 600; font-size: clamp(11px, 0.82vw, 14px); letter-spacing: 0.5em; text-indent: 0.5em; text-transform: uppercase; color: var(--t-kicker); }
  .title { position: relative; margin: 0 0 clamp(28px, 4.5vh, 56px); font-family: var(--font-serif); font-weight: 500; font-size: clamp(20px, 2.3vw, 42px); letter-spacing: 0.36em; text-indent: 0.36em; text-transform: uppercase; line-height: 1.2; white-space: nowrap; outline: none; }
  .title span { display: inline-block; will-change: transform, filter, opacity; }

  /* lo que llega después del título: fundido con un leve ascenso */
  .kicker, .body { opacity: 0; transform: translateY(8px); transition: opacity 0.9s ease, transform 0.9s ease; }
  .kicker.shown, .body.shown { opacity: 1; transform: none; }
  .kicker:not(.shown), .body:not(.shown) { transition-duration: 0.35s; }
  .body { width: 100%; display: flex; flex-direction: column; align-items: center; }

  .services { list-style: none; margin: 0; padding: 0; width: 100%; display: grid; grid-template-columns: repeat(4, 1fr); gap: 0 clamp(18px, 2.4vw, 36px); }
  .services li { border-top: 1px solid var(--rule); padding-top: 16px; }
  .n { display: block; margin-bottom: 14px; color: var(--t-kicker); font-size: 10px; letter-spacing: 0.2em; font-variant-numeric: tabular-nums; }
  h3 { margin: 0 0 10px; font-family: var(--font-serif); font-weight: 600; font-size: clamp(17px, 1.35vw, 22px); letter-spacing: 0.04em; line-height: 1.25; text-wrap: balance; }
  .services p, .bio p { margin: 0; color: var(--ink-dim); font-weight: 300; font-size: 12px; line-height: 1.75; letter-spacing: 0.02em; }

  .about { width: min(760px, 100%); display: grid; grid-template-columns: clamp(120px, 16vw, 190px) 1fr; gap: clamp(20px, 3vw, 44px); align-items: center; }
  .photo { aspect-ratio: 4 / 5; overflow: hidden; }
  .photo img { width: 100%; height: 100%; object-fit: cover; filter: grayscale(1); display: block; }
  /* hueco de la foto, pendiente */
  .photo.empty { display: grid; place-items: center; border: 1px dashed var(--rule); color: var(--t-kicker); font-size: 9.5px; letter-spacing: 0.2em; text-transform: uppercase; }
  .bio { display: grid; gap: 14px; justify-items: start; }
  .bio a, .mail { color: inherit; text-decoration: none; border-bottom: 1px solid var(--rule); padding: 10px 0 3px; transition: border-color 0.3s; }
  .bio a:hover, .bio a:focus-visible, .mail:hover, .mail:focus-visible { border-color: currentColor; }
  .projects { list-style: none; margin: clamp(22px, 4vh, 40px) 0 0; padding: 0; width: min(760px, 100%); display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
  .projects li { display: grid; gap: 6px; padding: 14px 14px 13px; border: 1px solid var(--rule); background: rgba(255, 255, 255, 0.4); }
  .projects li.pending { border-style: dashed; background: none; color: var(--t-kicker); }
  .projects strong { font-family: var(--font-serif); font-weight: 600; font-size: 17px; letter-spacing: 0.04em; }
  .projects span { font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--ink-dim); }

  .next { margin-top: clamp(26px, 5vh, 52px); display: inline-flex; flex-direction: column; align-items: center; gap: 10px; min-height: 44px; padding: 6px 12px; background: none; border: 0; color: var(--ink-dim); font: 300 10px var(--font-mono); letter-spacing: 0.2em; text-indent: 0.2em; text-transform: uppercase; cursor: pointer; transition: color 0.3s; }
  .next:hover, .next:focus-visible { color: var(--t-head); }
  .next svg { animation: nudge 1.9s cubic-bezier(0.45, 0, 0.55, 1) infinite; }
  @keyframes nudge { 0%, 100% { transform: translateY(-3px); opacity: 0.55; } 50% { transform: translateY(4px); opacity: 1; } }

  /* el correo en la pantalla del formulario: encima de la atribución, con el halo del HUD */
  .mail { position: absolute; left: 50%; bottom: 84px; translate: -50% 0; pointer-events: auto; font-weight: 300; letter-spacing: 0.06em; color: var(--t-data); text-shadow: 0 0 12px rgba(242, 244, 246, 0.8), 0 0 4px rgba(242, 244, 246, 0.85); }

  @media (max-width: 900px) { .services { grid-template-columns: 1fr 1fr; gap: 22px clamp(18px, 4vw, 32px); } }
  @media (max-width: 760px) { .mail { display: none; } }
  @media (max-width: 600px) {
    .in { padding: 84px 22px 40px 44px; }
    .title { font-size: 19px; letter-spacing: 0.2em; text-indent: 0.2em; }
    .kicker { letter-spacing: 0.32em; text-indent: 0.32em; }
    .dots { left: 6px; }
    .about { grid-template-columns: 1fr; justify-items: start; }
    .photo { width: 120px; }
    .projects { grid-template-columns: 1fr; }
  }
  @media (max-width: 420px) { .services { grid-template-columns: 1fr; } }
  @media (prefers-reduced-motion: reduce) { .next svg { animation: none; } .kicker, .body { transition: none; transform: none; } }
</style>
