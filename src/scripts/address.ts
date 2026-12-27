// La dirección acompaña al recorrido: cada servicio tiene la suya (/paginas-web/…) y, al abrirla, la web empieza en él
// (el salto inicial está en Services.astro). Al pasar con el scroll se cambia la dirección sin llenar el historial;
// los botones sí dejan una entrada, y «atrás» vuelve al sitio que dice la dirección.
import { HOME_TITLE } from '../site';

const root = document.documentElement;
const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
const sections = [...document.querySelectorAll<HTMLElement>('main > section')];
const pin = document.querySelector<HTMLElement>('[data-svc-pin]');
const services = pin?.closest('section');
const slides = [...document.querySelectorAll<HTMLElement>('[data-slide]')];

export const topOf = (el: HTMLElement) => el.getBoundingClientRect().top + scrollY;
/** Scroll en el que está cada servicio: una pantalla por servicio, con el contenido fijo. */
export const stopTop = (i: number) => topOf(services!) + (i * (services!.offsetHeight - pin!.offsetHeight)) / (slides.length - 1);

function place(section: HTMLElement, stop: number) {
  if (section === services) return { path: slides[stop].dataset.path!, title: slides[stop].dataset.title! };
  return { path: section === sections[0] ? base : `${base}#${section.id}`, title: HOME_TITLE };
}

/** Pone la dirección y el título de un sitio de la web, y lo marca en el menú. */
export function record(section: HTMLElement, stop = 0, push = false) {
  const { path, title } = place(section, stop);
  if (location.pathname + location.search + location.hash !== path) history[push ? 'pushState' : 'replaceState'](null, '', path);
  document.title = title;
  document.querySelectorAll('.sub__link').forEach((a) => {
    if (a.getAttribute('href') === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/** Coloca la página sin animación y avisa al carrusel, que deja puesto el servicio de esa altura. */
export function jump(y: number) {
  const top = Math.round(y);
  root.classList.add('is-snapping');
  document.dispatchEvent(new CustomEvent('snap:start', { detail: top }));
  scrollTo({ top, behavior: 'instant' });
}

if (services) {
  // El sitio lo dice la dirección, también al recargar y al volver atrás.
  history.scrollRestoration = 'manual';
  // Al recargar, así, el navegador no va por su cuenta a la sección de la dirección.
  const asked = location.hash.length > 1 && sections.find((s) => `#${s.id}` === location.hash);
  if (asked) scrollTo({ top: topOf(asked), behavior: 'instant' });

  let timer = 0;
  let touched = false;
  const sync = () => {
    clearTimeout(timer);
    // Solo cuando alguien la recorre: un buscador que estira la ventana no debe ver cambiar la dirección ni el título.
    if (!touched) return;
    timer = window.setTimeout(() => {
      if (root.matches('.is-snapping, .is-leaving, .is-bridging')) return sync();
      const at = sections.findLast((s) => s.getBoundingClientRect().top <= innerHeight / 2) ?? sections[0];
      record(at, slides.findIndex((s) => s.classList.contains('is-active')));
    }, 150);
  };
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'pointermove', 'keydown'])
    addEventListener(type, () => { touched = true; }, { once: true, passive: true });
  addEventListener('scroll', sync, { passive: true });

  addEventListener('popstate', () => {
    const { pathname, hash } = location;
    const stop = slides.findIndex((s) => s.dataset.path === pathname);
    const section = hash.length > 1 ? sections.find((s) => `#${s.id}` === hash) : stop < 0 ? sections[0] : services;
    if (!section) return;
    jump(section === services ? stopTop(Math.max(0, stop)) : topOf(section));
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('is-snapping')));
    sync();
  });
}
