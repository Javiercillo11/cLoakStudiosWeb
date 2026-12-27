// Carrusel de servicios. Gestiona el estado (servicio y dispositivo), la
// accesibilidad y el paso de uno a otro con el scroll; la escena 3D escucha el evento `svc:change`. Arrastrar sobre
// el dispositivo lo gira (ver three/devices.ts): los servicios se cambian con el scroll.
import { wantsPhone } from './portrait';
import { split } from './split';

export type Kind = 'pc' | 'ph';
export interface SvcChange {
  index: number;
  kind: Kind;
  screen: string;
  /** Soporte de mesa o tarjeta que acompaña al dispositivo, si el servicio lo lleva. */
  stand?: string;
  dir: 1 | -1;
  reason: 'slide' | 'device' | 'init';
}

const root = document.querySelector<HTMLElement>('[data-carousel]');
if (root) {
  const slides = [...root.querySelectorAll<HTMLElement>('[data-slide]')];
  const live = root.querySelector<HTMLElement>('[data-live]')!;
  /** Interruptor PC / móvil y el bloque que lo coloca. */
  const toggle = root.querySelector<HTMLButtonElement>('[data-toggle]')!;
  const controls = toggle.parentElement!;
  const section = root.closest('section')!;
  const pin = section.querySelector<HTMLElement>('[data-svc-pin]')!;
  const device = root.querySelector<HTMLElement>('[data-device]')!;
  const link = root.querySelector<HTMLAnchorElement>('[data-device-link]')!;
  const details = section.querySelector<HTMLAnchorElement>('[data-details-here]')!;
  const shots = [...root.querySelectorAll<HTMLElement>('[data-shot]')];

  // «Ver maqueta» y «Girar» acompañan al ratón; con teclado se quedan en el centro.
  for (const el of [link, root.querySelector<HTMLElement>('[data-card-turn]')!]) {
    const half = el === link ? 0 : 48; // la tarjeta está pegada al borde: el rótulo no se sale de la ventana
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${Math.max(half, Math.min(r.width - half, e.clientX - r.left))}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
    el.addEventListener('pointerleave', () => ['--mx', '--my'].forEach((v) => el.style.removeProperty(v)));
  }

  let wanted: Kind = wantsPhone ? 'ph' : 'pc'; // preferencia del usuario; se mantiene entre servicios que la admiten

  // El servicio lo decide el scroll: una pantalla por servicio. Con el salto animado se cambia ya al empezar
  // el gesto (`snap:start` trae el destino); con scroll normal o táctil, a mitad de camino.
  const topOf = () => section.getBoundingClientRect().top + scrollY;
  const step = () => (section.offsetHeight - pin.offsetHeight) / (slides.length - 1);
  const at = (y: number) => Math.min(slides.length - 1, Math.max(0, Math.round((y - topOf()) / step())));
  let index = at(scrollY); // la página de un servicio empieza en él

  const kindFor = (i: number): Kind => (slides[i].dataset.pc && wanted === 'pc' ? 'pc' : 'ph');
  const screenFor = (i: number, k: Kind) => slides[i].dataset[k]!;

  function render(dir: 1 | -1, reason: SvcChange['reason'], prev = index) {
    const kind = kindFor(index);
    const screen = screenFor(index, kind);

    if (reason === 'slide') {
      const from = slides[prev];
      const to = slides[index];
      // El título sale hacia un lado y el nuevo entra desde el contrario.
      from.style.setProperty('--dir', String(-dir));
      to.classList.add('no-anim');
      to.style.setProperty('--dir', String(dir));
      void to.offsetWidth;
      to.classList.remove('no-anim');
    }
    // Un servicio sí y otro no la composición se invierte: el dispositivo a la izquierda y el texto a la derecha.
    const flip = index % 2 === 1;
    const html = document.documentElement;
    if (html.classList.contains('svc-flip') !== flip) {
      html.classList.toggle('svc-flip', flip);
      // El interruptor reaparece al otro lado cuando el dispositivo ya ha llegado.
      if (reason !== 'init' && html.classList.contains('motion') && split.matches)
        controls.animate({ opacity: [0, 0, 1], offset: [0, 0.6, 1] }, 800);
    }
    slides.forEach((s, i) => {
      s.classList.toggle('is-active', i === index);
      s.toggleAttribute('inert', i !== index);
    });

    details.href = slides[index].dataset.path!;
    // El selector solo aparece cuando el servicio tiene versión de PC y de móvil.
    toggle.hidden = !slides[index].dataset.pc;
    toggle.setAttribute('aria-checked', String(kind === 'ph'));
    device.dataset.kind = kind;
    device.dataset.screen = screen;
    const { stand } = slides[index].dataset;
    device.dataset.stand = stand ?? '';
    // Solo se puede pulsar el dispositivo si el servicio enseña una web real.
    const { href, site } = slides[index].dataset;
    link.hidden = !href;
    if (href) {
      link.href = href;
      link.setAttribute('aria-label', `Abrir la web de ejemplo ${site} en una pestaña nueva`);
    }
    shots.forEach((s) => s.classList.toggle('is-active', s.dataset.shot === screen));

    if (reason !== 'init') {
      const title = slides[index].querySelector('.slide__title')!.textContent;
      live.textContent =
        reason === 'device'
          ? `Vista de ${kind === 'pc' ? 'PC' : 'móvil'}`
          : `Servicio ${index + 1} de ${slides.length}: ${title}`;
    }
    document.dispatchEvent(
      new CustomEvent<SvcChange>('svc:change', { detail: { index, kind, screen, stand, dir, reason } }),
    );
  }

  function go(to: number) {
    if (to === index) return;
    const prev = index;
    index = to;
    render(to > prev ? 1 : -1, 'slide', prev);
  }

  const sync = (y: number) => go(at(y));
  document.addEventListener('snap:start', (e) => sync((e as CustomEvent<number>).detail));
  addEventListener('scroll', () => document.documentElement.classList.contains('is-snapping') || sync(scrollY), { passive: true });

  toggle.addEventListener('click', () => {
    wanted = kindFor(index) === 'pc' ? 'ph' : 'pc';
    render(wanted === 'ph' ? 1 : -1, 'device');
  });

  render(1, 'init');
  sync(scrollY);
}
