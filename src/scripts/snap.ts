// Salto por pantallas: un gesto de scroll lleva, animado, a la sección siguiente o anterior.
// Rueda y teclado se gestionan aquí, y los botones que cambian de sección pasan a scripts/travel.ts; en pantallas táctiles el salto lo hace
// el navegador con `scroll-snap` (ver base.css). Sin movimiento permitido el scroll es el normal.
import gsap from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin';
import { record, stopTop, topOf } from './address';
import { travel } from './travel';

const root = document.documentElement;
const sections = [...document.querySelectorAll<HTMLElement>('main > section')];

if (root.classList.contains('motion') && sections.length > 1) {
  gsap.registerPlugin(ScrollToPlugin, CustomEase);
  const ease = CustomEase.create('snap', '.6,0,.2,1');
  const DURATION = 0.9;
  /** Al salir de Servicios el muro se retira (three/devices.ts) y al llegar a Contacto vuelve (scripts/wall.ts): más tiempo. */
  const SEAL_DURATION = 1.4;
  /** Margen (px) para dar por alcanzado el borde de una sección. */
  const EDGE = 4;

  let tween: gsap.core.Tween | undefined;
  let lockedUntil = 0;
  let lastWheel = 0;
  let lastDelta = 0;

  /** Servicios se recorre por paradas: una pantalla de scroll por servicio, con el contenido fijo. */
  const pin = document.querySelector<HTMLElement>('[data-svc-pin]')!;
  const svc = sections.indexOf(pin.closest('section')!);
  const stops = pin.querySelectorAll('[data-slide]').length;
  /** Pantallas de la página en orden: cada sección, y cada parada dentro de Servicios. */
  const panels = () =>
    sections.flatMap((s, i) =>
      i === svc
        ? Array.from({ length: stops }, (_, k) => ({ top: stopTop(k), height: innerHeight, pinned: true }))
        : [{ top: topOf(s), height: s.offsetHeight, pinned: false }],
    );

  /** El paso de la portada a Servicios sigue un rato después de llegar el scroll (three/devices.ts). */
  const busy = () => !!tween?.isActive() || root.matches('.is-bridging, .is-leaving');

  /** Scroll normal dentro de una sección más alta que la pantalla (Contacto con el pie), sin pasarse nunca de sus bordes:
      el del navegador se cuela en la de al lado sin su transición. */
  const coarse = matchMedia('(pointer: coarse)');
  let glide: gsap.core.Tween | undefined;
  let goal = 0;
  function roam(delta: number, smooth: boolean) {
    const i = Math.max(0, sections.findLastIndex((s) => topOf(s) <= scrollY + EDGE));
    const top = topOf(sections[i]);
    const last = i === sections.length - 1;
    const inner = Math.max(top, top + sections[i].offsetHeight - innerHeight);
    const end = last ? root.scrollHeight - innerHeight : inner;
    const from = glide?.isActive() ? goal : scrollY;
    goal = Math.min(Math.max(end, scrollY), Math.max(Math.min(top, scrollY), from + delta));
    // Con ratón en una pantalla táctil manda el ajuste nativo, que no deja parar entre Contacto y el pie: de uno a otro.
    if (coarse.matches && last && goal > inner) goal = delta > 0 ? end : inner;
    lockedUntil = performance.now() + 400; // al llegar al borde se para: seguir es otro gesto
    glide?.kill();
    if (smooth || coarse.matches) {
      if (coarse.matches) root.classList.add('is-snapping');
      const done = () => root.classList.remove('is-snapping');
      glide = gsap.to(window, { scrollTo: { y: goal, autoKill: false }, duration: 0.35, ease: 'power2.out', onComplete: done });
    } else scrollTo({ top: goal, behavior: 'instant' });
  }

  function animate(y: number) {
    glide?.kill();
    const max = root.scrollHeight - innerHeight;
    const to = Math.round(Math.min(max, Math.max(0, y)));
    tween?.kill();
    if (Math.abs(to - scrollY) < 2) return;
    const seals = sections.slice(svc + 1).some((s) => to >= topOf(s) - EDGE !== scrollY >= topOf(s) - EDGE);
    // Mientras dura el salto el ajuste nativo no debe corregir cada paso.
    root.classList.add('is-snapping');
    document.dispatchEvent(new CustomEvent('snap:start', { detail: to }));
    tween = gsap.to(window, {
      scrollTo: { y: to, autoKill: false },
      duration: seals ? SEAL_DURATION : DURATION,
      ease,
      onComplete: () => {
        root.classList.remove('is-snapping');
        lockedUntil = performance.now() + 120;
      },
      onInterrupt: () => root.classList.remove('is-snapping'),
    });
  }

  /**
   * Destino de un paso en la dirección dada, o `null` si toca scroll normal: dentro de
   * una sección más alta que la pantalla, o más allá de la primera o la última.
   */
  function target(dir: 1 | -1): number | null {
    const all = panels();
    let i = 0;
    while (i < all.length - 1 && all[i + 1].top <= scrollY + EDGE) i++;
    const { top, height, pinned } = all[i];
    if (dir > 0) {
      if (i === all.length - 1 || (!pinned && top + height - (scrollY + innerHeight) > EDGE)) return null;
      return all[i + 1].top;
    }
    if (scrollY - top > EDGE) return pinned ? top : null;
    if (i === 0) return null;
    // Al volver, una sección alta se retoma por su final.
    const prev = all[i - 1];
    return Math.max(prev.top, prev.top + prev.height - innerHeight);
  }

  addEventListener(
    'wheel',
    (e) => {
      if (document.querySelector('dialog[open]')) return; // «Más detalles» tiene su propio scroll
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.deltaY === 0) return;
      const now = performance.now();
      // Gesto nuevo: tras una pausa, o cuando el impulso crece (la inercia del trackpad solo decae).
      const fresh = now - lastWheel > 140 || Math.abs(e.deltaY) > Math.abs(lastDelta) * 1.3 + 4;
      lastWheel = now;
      lastDelta = e.deltaY;
      if (busy()) return e.preventDefault();
      const to = target(e.deltaY > 0 ? 1 : -1);
      if (to === null) {
        // Un mensaje largo se desplaza dentro de su campo.
        const field = (e.target as Element).closest?.('textarea');
        if (field && field.scrollHeight > field.clientHeight) return;
        e.preventDefault();
        const px = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1);
        return roam(px, Math.abs(px) >= 50); // la rueda va a golpes; el panel táctil ya llega suave
      }
      e.preventDefault();
      if (now >= lockedUntil && fresh) animate(to);
    },
    { passive: false },
  );

  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    const el = e.target as HTMLElement;
    if (el.closest?.('input, textarea, select, [contenteditable], [data-device]')) return;
    const space = e.key === ' ';
    if (space && el.closest('button, a, summary')) return;
    let to: number | null = null;
    if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = root.scrollHeight;
    else if (e.key === 'PageDown' || e.key === 'ArrowDown' || (space && !e.shiftKey)) to = target(1);
    else if (e.key === 'PageUp' || e.key === 'ArrowUp' || (space && e.shiftKey)) to = target(-1);
    else return;
    if (busy()) return e.preventDefault();
    e.preventDefault();
    if (to !== null) return animate(to);
    const dir = e.key === 'PageUp' || e.key === 'ArrowUp' || (space && e.shiftKey) ? -1 : 1;
    roam(dir * (e.key.startsWith('Arrow') ? 80 : innerHeight * 0.9), true);
  });

  /** Sección que ocupa el centro de la ventana. */
  const current = () => sections.findLast((s) => s.getBoundingClientRect().top <= innerHeight / 2) ?? sections[0];

  /** Un botón lleva a otra sección por la pantalla del dispositivo; si aún hay algo en marcha, en cuanto acabe. */
  let queued: { to: HTMLElement; stop: number } | undefined;
  /** `stop`: a cuál de los servicios. */
  function visit(el: HTMLElement, stop = 0) {
    const waiting = !!queued;
    queued = { to: el, stop };
    if (waiting) return;
    const go = () => {
      if (busy()) return void requestAnimationFrame(go);
      const { to, stop } = queued!;
      queued = undefined;
      const from = current();
      if (from !== to && root.classList.contains('has-bridge')) return void travel(from, to, stop);
      // Sin 3D, o dentro de la misma sección, el salto con scroll.
      animate(to === sections[svc] ? stopTop(stop) : topOf(to));
      record(to, stop, true);
      to.tabIndex = -1;
      to.focus({ preventScroll: true });
    };
    go();
  }

  // «Scroll para ver más», pulsado: el servicio siguiente o, si ya no quedan, la sección siguiente.
  document.querySelectorAll('[data-next]').forEach((b) =>
    b.addEventListener('click', () => {
      const to = busy() ? null : target(1);
      if (to === null) return;
      const section = sections.findLast((s) => topOf(s) <= to + EDGE)!;
      if (section === current()) animate(to);
      else visit(section);
    }),
  );

  // Enlaces internos a una sección o a un servicio.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"], a[data-stop]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const { stop } = a.dataset;
    const el = stop ? sections[svc] : sections.find((s) => s.id && s.id === a.hash.slice(1));
    if (!el) return;
    e.preventDefault();
    visit(el, Number(stop ?? 0));
  });
} else {
  // Sin salto animado: una pantalla hacia abajo.
  document.querySelectorAll('[data-next]').forEach((b) => b.addEventListener('click', () => scrollBy({ top: innerHeight, behavior: 'instant' })));
}
