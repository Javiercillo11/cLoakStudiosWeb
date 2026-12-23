/**
 * Botones y enlaces que cambian de sección (el scroll tiene sus propios pasos, scripts/snap.ts): la sección se aleja
 * hasta la pantalla del dispositivo, este se cierra a oscuras y, al abrirse, trae la de destino, en la que se entra.
 * Hacia Servicios no hace falta entrar: el dispositivo ya está allí y sigue el mismo paso que desde la portada.
 *
 * Lo dibuja three/devices.ts. Aquí se hacen las fotos de «El proceso» y de Contacto tal como están (con lo que se haya
 * escrito) y se cambia de sitio la página mientras no se ve. La portada pone su propio vídeo.
 */
import fontUrl from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url';
import { split } from './split';
import { stoneCanvas } from './wall';

/** Cómo debe verse la cabecera sobre una foto. */
export interface Skin {
  light: boolean;
  nav: boolean;
}
export interface Trip {
  /** Sección de la que se sale; sin foto, la portada o, si `inside`, Servicios. */
  from?: HTMLCanvasElement;
  inside: boolean;
  fromSkin?: Skin;
  toSkin?: Skin;
  /** Todo a oscuras: se cambia de sitio y se entrega la foto de destino (ninguna: la portada). */
  dark(): HTMLCanvasElement | undefined;
  end(): void;
}

const root = document.documentElement;
const services = document.querySelector<HTMLElement>('#servicios')!;
const XHTML = 'http://www.w3.org/1999/xhtml';
const MAX_WIDTH = 2560; // px de la foto

const dataUrl = async (url: string) => {
  const blob = await (await fetch(url)).blob();
  return new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(r.result as string);
    r.onerror = fail;
    r.readAsDataURL(blob);
  });
};

/** Lo que no cambia de una foto a otra: estilos, tipografía y logo. Dentro de un SVG no se puede cargar nada de fuera. */
let kit: Promise<{ css: string; logo: string }> | undefined;
const prepare = () =>
  (kit ??= (async () => {
    // El texto original de las hojas: `cssRules` devuelve vacías las propiedades `font: var(…)` que luego se matizan.
    const sheets = [...document.querySelectorAll<HTMLElement>('style, link[rel="stylesheet"]')].map((el) =>
      el instanceof HTMLLinkElement ? fetch(el.href).then((r) => r.text()) : el.textContent,
    );
    const [font, logo, ...text] = await Promise.all([dataUrl(fontUrl), dataUrl(document.querySelector<HTMLImageElement>('.footer img')!.src), ...sheets]);
    const css = `${text.join('\n').replace(/@font-face\s*\{[^}]*\}/g, '')}
      @font-face { font-family: 'Archivo Variable'; src: url(${font}); font-weight: 100 900; font-stretch: 62% 125%; }
      *, *::before, *::after { animation: none !important; transition: none !important; }`;
    return { css, logo };
  })());

/** Lo escrito en la sección, sobre transparente: SVG con una copia del DOM. `top`: dónde cae en la ventana. */
async function lettering(section: HTMLElement, top: number) {
  const { css, logo } = await prepare();
  const [W, H] = [innerWidth, innerHeight];
  const page = document.createElementNS(XHTML, 'body') as HTMLElement;
  page.style.cssText = `width:${root.clientWidth}px;height:${H}px;min-height:0;overflow:hidden;position:relative;background:none`;
  const holder = document.createElementNS(XHTML, 'div') as HTMLElement;
  holder.style.cssText = `position:absolute;left:0;right:0;top:${top}px`;
  const copy = section.cloneNode(true) as HTMLElement;
  copy.style.background = 'none';
  holder.append(copy);
  if (section.id === 'contacto') {
    holder.append(document.querySelector('.footer')!.cloneNode(true));
    // Un lienzo copiado sale vacío: en la foto, la roca del pie es la de respaldo en CSS.
    holder.querySelector('.footer [data-wall]')!.classList.remove('has-stone');
    holder.querySelector<HTMLImageElement>('.footer img')!.src = logo;
  }

  // La copia no lleva lo que se ha escrito.
  const fields = section.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select');
  copy.querySelectorAll('input, textarea, select').forEach((el, i) => {
    const { value } = fields[i];
    if (el instanceof HTMLTextAreaElement) {
      el.textContent = value;
      el.style.height = `${fields[i].offsetHeight}px`;
    } else if (el instanceof HTMLSelectElement) [...el.options].forEach((o) => o.toggleAttribute('selected', o.value === value));
    else {
      el.setAttribute('value', value);
      el.toggleAttribute('checked', (fields[i] as HTMLInputElement).checked);
    }
  });
  // La roca se pinta aparte. Y nada a medio entrar: se ve como cuando ya se ha llegado.
  copy.querySelector('[data-wall]')!.remove();
  copy.querySelectorAll<HTMLElement>('[data-proc-item], .contact__copy, [data-reveal], .field').forEach((el) => {
    el.style.removeProperty('opacity');
    el.style.removeProperty('transform');
  });
  holder.querySelectorAll('[loading]').forEach((el) => el.removeAttribute('loading'));

  const style = document.createElementNS(XHTML, 'style');
  // La página lleva su blanco detrás de la roca: aquí lo pone `compose`.
  style.textContent = `${css} .contact::before { display: none !important; }`;
  page.append(style, holder);
  const xml = new XMLSerializer().serializeToString(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  // Falla aquí si el navegador no deja usarla en WebGL.
  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const ctx = probe.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  ctx.getImageData(0, 0, 1, 1);
  return img;
}

/** Foto de la sección: sala, roca y texto. Sin texto (el navegador no deja leerlo, o tarda) aparece al llegar. */
function compose(section: HTMLElement, top: number, text?: HTMLImageElement) {
  const [W, H] = [innerWidth, innerHeight];
  const view = document.createElement('canvas');
  const k = Math.min(devicePixelRatio, MAX_WIDTH / W);
  [view.width, view.height] = [Math.round(W * k), Math.round(H * k)];
  const ctx = view.getContext('2d')!;
  ctx.scale(k, k);
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = getComputedStyle(root).getPropertyValue('--room');
  ctx.fillRect(0, top, W, H * 2);
  if (section.id === 'proceso') {
    // La escena 3D dibuja ahí su muro: se copia en la misma tarea.
    const detail = (c: HTMLCanvasElement) => ctx.drawImage(c, 0, top, c.clientWidth, c.clientHeight);
    document.dispatchEvent(new CustomEvent('room:photo', { detail }));
  } else {
    const stone = stoneCanvas();
    if (stone) ctx.drawImage(stone, 0, top, stone.offsetWidth, stone.offsetHeight);
  }
  if (text) ctx.drawImage(text, 0, 0, W, H);
  view.className = 'section-photo';
  return view;
}

const frames = (n: number) => new Promise<void>((done) => {
  const next = () => (n-- > 0 ? requestAnimationFrame(next) : done());
  next();
});

/** Coloca la página sin animación y avisa al carrusel, que deja puesto el servicio de esa altura. */
function jump(to: HTMLElement) {
  const top = Math.round(to.getBoundingClientRect().top + scrollY);
  root.classList.add('is-snapping');
  document.dispatchEvent(new CustomEvent('snap:start', { detail: top }));
  scrollTo({ top, behavior: 'instant' });
}

function arrive(to: HTMLElement) {
  history.pushState(null, '', `#${to.id}`);
  // El foco sigue al destino, como en la navegación nativa por ancla.
  to.tabIndex = -1;
  to.focus({ preventScroll: true });
}

const skin = (s: HTMLElement): Skin | undefined =>
  s.id === 'proceso' ? { light: true, nav: true } : s.id === 'contacto' ? { light: split.matches, nav: false } : undefined;
const needsPhoto = (s: HTMLElement) => s.id === 'proceso' || s.id === 'contacto';

/** Lleva de una sección a otra por la pantalla del dispositivo. */
export async function travel(from: HTMLElement, to: HTMLElement) {
  root.classList.add('is-leaving'); // ni saltos ni otra pulsación
  if (to.id === 'contacto') document.dispatchEvent(new Event('contact:ready'));
  const top = from.getBoundingClientRect().top;
  // Si tarda demasiado, mejor sin texto que un clic que no responde.
  const late = new Promise<never>((_, fail) => setTimeout(() => fail(new Error('lenta')), 1500));
  const letters = (s: HTMLElement, y: number) =>
    needsPhoto(s)
      ? Promise.race([lettering(s, y), late]).catch((err) => void console.info('[cLoak] Foto sin texto.', err))
      : undefined;
  late.catch(() => {});
  const [textA, textB] = await Promise.all([letters(from, top), letters(to, 0)]);

  // La foto tapa el cambio de sitio hasta que la escena 3D dibuja la misma imagen.
  const view = needsPhoto(from) ? compose(from, top, textA || undefined) : undefined;
  if (view) document.body.append(view);
  const uncover = async () => {
    for (let i = 0; i < 60 && !root.classList.contains('bridge'); i++) await frames(1);
    await frames(2);
    view?.remove();
    root.classList.remove('is-snapping');
  };

  if (to === services) {
    document.dispatchEvent(new CustomEvent('svc:arrive', { detail: { view, skin: skin(from) } }));
    jump(services);
    arrive(services);
    await uncover();
    root.classList.remove('is-leaving');
    return;
  }

  await new Promise<void>((done) => {
    let last: HTMLCanvasElement | undefined;
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(guard);
      // La misma imagen, ahora por encima, mientras la sección ocupa su sitio.
      if (last) document.body.append(last);
      jump(to);
      arrive(to);
      last?.animate({ opacity: [1, 1, 0] }, { duration: 450, easing: 'ease-out' }).finished.finally(() => last!.remove());
      void frames(2).then(() => {
        root.classList.remove('is-snapping', 'is-leaving');
        done();
      });
    };
    // Si la escena se para a medias, se llega igualmente.
    const guard = setTimeout(() => document.dispatchEvent(new Event('trip:cancel')), 30_000);
    const trip: Trip = {
      from: view,
      inside: from === services,
      fromSkin: skin(from),
      toSkin: skin(to),
      dark() {
        jump(needsPhoto(to) ? services : to);
        return (last = needsPhoto(to) ? compose(to, 0, textB || undefined) : undefined);
      },
      end,
    };
    document.dispatchEvent(new CustomEvent('svc:trip', { detail: trip }));
    if (view) jump(services);
    void uncover();
  });
}

// Lo que tarda se prepara sin prisa tras la carga, para que el primer clic responda al momento.
if (root.classList.contains('motion')) {
  const soon = () => setTimeout(() => prepare().catch(() => (kit = undefined)), 2500);
  if (document.readyState === 'complete') soon();
  else addEventListener('load', soon, { once: true });
}
