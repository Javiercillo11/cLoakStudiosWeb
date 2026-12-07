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

  // Hover de «¿Hablamos?»: el botón se vuelve nube y exhala niebla donde está el ratón. Bocanadas blancas en un lienzo
  // detrás del botón (desbordan por los lados); cuanto más rápido se mueve el ratón, más niebla y más lejos llega.
  const MARGIN = 190;
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let fog: HTMLCanvasElement;
  interface Puff { x: number; y: number; vx: number; vy: number; r: number; grow: number; age: number; life: number; a: number }
  const puffs: Puff[] = [];
  let raf = 0, last = 0, hover = false, mx = 0, my = 0, pmx = 0, pmy = 0, idle = 0;

  function puff(x: number, y: number, vx: number, vy: number, k = 1) {
    const ang = Math.random() * Math.PI * 2, out = 25 + Math.random() * 55;
    puffs.push({
      x, y, vx: vx * 0.35 + Math.cos(ang) * out, vy: vy * 0.35 + Math.sin(ang) * out * 0.6 - 6,
      r: 14 + Math.random() * 14, grow: 38 + Math.random() * 40, age: 0, life: 1.8 + Math.random() * 1.4, a: (0.5 + Math.random() * 0.25) * k,
    });
    if (puffs.length > 180) puffs.shift();
  }

  function tick(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    // ratón quieto encima: la nube sigue respirando, más despacio
    if (hover) { idle += dt; if (idle > 0.06) { idle = 0; puff(mx, my, 0, 0, 0.8); } }
    const ctx = fog.getContext('2d')!, dpr = fog.width / fog.clientWidth;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, fog.clientWidth, fog.clientHeight);
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.age += dt;
      if (p.age >= p.life) { puffs.splice(i, 1); continue; }
      const drag = Math.exp(-dt * 1.6);
      p.vx *= drag; p.vy = p.vy * drag - dt * 4; // sube un poco, como vaho
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.grow * dt;
      const e = p.age / p.life, a = p.a * Math.sin(Math.PI * Math.min(1, e * 1.15 + 0.05)) * (1 - e);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      g.addColorStop(0, `rgba(252,253,253,${a.toFixed(3)})`);
      g.addColorStop(0.5, `rgba(244,246,248,${(a * 0.62).toFixed(3)})`);
      g.addColorStop(1, 'rgba(242,244,246,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    raf = puffs.length || hover ? requestAnimationFrame(tick) : 0;
  }

  function wake() {
    if (raf) return;
    const w = fog.clientWidth, h = fog.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (fog.width !== Math.round(w * dpr)) { fog.width = Math.round(w * dpr); fog.height = Math.round(h * dpr); }
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function enter(e: PointerEvent) {
    if (reduced || e.pointerType === 'touch') return;
    hover = true;
    const r = fog.getBoundingClientRect();
    mx = pmx = e.clientX - r.left; my = pmy = e.clientY - r.top;
    // al entrar, una bocanada
    for (let i = 0; i < 14; i++) puff(mx, my, 0, 0, 1);
    wake();
  }
  function move(e: PointerEvent) {
    if (!hover) return;
    const r = fog.getBoundingClientRect();
    mx = e.clientX - r.left; my = e.clientY - r.top;
    const dx = mx - pmx, dy = my - pmy, d = Math.hypot(dx, dy);
    // una bocanada cada pocos píxeles de recorrido, con la velocidad del ratón
    const n = Math.min(6, Math.floor(d / 7));
    for (let i = 1; i <= n; i++) puff(pmx + (dx * i) / n, pmy + (dy * i) / n, dx * 30, dy * 30);
    if (n) { pmx = mx; pmy = my; idle = 0; }
  }
  function leave() { hover = false; }
  $effect(() => () => cancelAnimationFrame(raf));
</script>

<!-- debajo de la frase, que puede ocupar dos líneas: su mitad inferior más un respiro -->
<div class="contact" style="opacity:{ui.contact};--below:{Math.round(ui.phraseHeight / 2)}px" inert={ui.contact < 0.5}>
  <a href="mailto:{SITE.email}" onclick={copy} aria-live="polite">{copied ? 'Copiado' : SITE.email}</a>
  <!-- abre el formulario: la cámara se retira a una vista panorámica y el panel entra -->
  <span class="talk-wrap" style="--m:{MARGIN}px">
    <canvas class="fog" bind:this={fog} aria-hidden="true"></canvas>
    <button class="talk" type="button" onclick={() => (ui.form = true)} onpointerenter={enter} onpointermove={move} onpointerleave={leave}>{CONTACT_PROMPT}</button>
  </span>
</div>

<style>
  .contact {
    position: absolute; left: 50%; top: calc(50% + var(--below, 0px) + 22px); transform: translateX(-50%); display: flex; gap: 22px; align-items: baseline; justify-content: center; flex-wrap: wrap; width: max-content; max-width: 90vw;
    font-family: var(--font-mono); font-weight: 300; font-size: 12px; letter-spacing: 0.06em; pointer-events: none;
  }
  /* el correo, como siempre; por encima de la niebla del botón */
  a { position: relative; z-index: 1; pointer-events: auto; color: inherit; text-decoration: none; border-bottom: 1px solid var(--line); padding: 12px 0 3px; transition: border-color 0.3s; }
  a:hover, a:focus-visible { border-color: currentColor; }
  a:focus-visible { outline: 1px solid currentColor; outline-offset: 5px; }
  .talk-wrap { position: relative; display: inline-flex; isolation: isolate; }
  /* la niebla del hover: detrás del botón y desbordando a su alrededor */
  .fog { position: absolute; z-index: -1; left: calc(-1 * var(--m)); top: calc(-1 * var(--m)); width: calc(100% + 2 * var(--m)); height: calc(100% + 2 * var(--m)); pointer-events: none; }
  .talk {
    pointer-events: auto; font: inherit; font-weight: 500; cursor: pointer; min-height: 44px; padding: 12px 22px; text-transform: uppercase; letter-spacing: 0.18em; text-shadow: none;
    /* blanco translúcido: deja ver, difuminado, lo que hay detrás; letras negras */
    background: rgba(255, 255, 255, 0.55); backdrop-filter: blur(8px) saturate(0.9); -webkit-backdrop-filter: blur(8px) saturate(0.9);
    color: var(--t-head); border: 1px solid rgba(255, 255, 255, 0.7);
    transition: background 0.6s ease, border-color 0.6s ease, box-shadow 0.6s ease;
  }
  /* hover: el botón se vuelve nube */
  .talk:hover, .talk:focus-visible { background: rgba(255, 255, 255, 0.86); border-color: rgba(255, 255, 255, 0.95); box-shadow: 0 0 28px 6px rgba(242, 244, 246, 0.7); }
  .talk:focus-visible { outline: 1px solid var(--ink); outline-offset: 4px; }
  @media (prefers-reduced-motion: reduce) { .talk { transition: none; } }
  @media (max-width: 640px) { .contact { gap: 4px 16px; top: calc(50% + var(--below, 0px) + 18px); } }
</style>
