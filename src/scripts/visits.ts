// Contador de visitas propio: una llamada a track_view (Supabase) por página cargada y otra a track_service por cada
// servicio en el que alguien se detiene, que se ven en el Panel de control
// de la app de gestión. Sin cookies ni identificadores: solo la ruta y categorías (dominio de origen, dispositivo,
// navegador e idioma). El país lo deduce el servidor sin guardar la IP. Si cambia lo que se envía, cambiar también
// public/privacidad/ y las migraciones 014 y 024 de cLoakStudiosApp.
import { supabaseHeaders, supabaseTarget } from '../lib/submit';

/** Dominio de origen: solo el host, y vacío si es esta misma web o no es una dirección web. */
function referrer() {
  try {
    const u = new URL(document.referrer);
    const clean = (host: string) => host.toLowerCase().replace(/^www\./, '');
    return /^https?:$/.test(u.protocol) && clean(u.hostname) !== clean(location.hostname) ? clean(u.hostname).slice(0, 100) : '';
  } catch {
    return '';
  }
}

function device(ua: string) {
  // El iPad se presenta como Mac: se distingue por la pantalla táctil.
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  return /Mobi|iPhone|iPod|Android/i.test(ua) ? 'movil' : 'escritorio';
}

function browser(ua: string) {
  // El orden importa: casi todos incluyen «Chrome» y «Safari» en su cadena.
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'edge';
  if (/OPR\/|Opera/.test(ua)) return 'opera';
  if (/SamsungBrowser\//.test(ua)) return 'samsung';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'firefox';
  if (/Chrome\/|CriOS\//.test(ua)) return 'chrome';
  return /Safari\//.test(ua) ? 'safari' : 'otro';
}

const target = supabaseTarget(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.PUBLIC_SUPABASE_ANON_KEY);

/** Lo que acompaña a cada registro. La ruta es la de entrada: address.ts la cambia después, al recorrer la web. */
const visit = {
  p_path: location.pathname,
  p_referrer: referrer(),
  p_device: device(navigator.userAgent),
  p_browser: browser(navigator.userAgent),
  p_lang: navigator.language.slice(0, 2).toLowerCase(),
};

function track(fn: 'track_view' | 'track_service', args: Record<string, string>) {
  fetch(`${target!.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', ...supabaseHeaders(target!.key) },
    body: JSON.stringify(args),
  }).catch(() => {}); // contar nunca molesta al visitante
}

const TICK = 500;
/** Tiempo seguido en un servicio para darlo por visto: pasar de largo no cuenta. */
const DWELL = 2000;

/** Servicios en los que alguien se detiene: una vez cada uno por página cargada, aparte de las visitas. */
function watchServices() {
  const sections = [...document.querySelectorAll<HTMLElement>('main > section')];
  const services = document.querySelector('[data-svc-pin]')?.closest('section');
  const pending = new Set([...document.querySelectorAll<HTMLElement>('[data-slide]')].map((s) => s.dataset.id!));
  if (!services || !pending.size) return;

  /** El servicio que se está viendo, con el mismo criterio que address.ts; ninguno con la pestaña oculta o el anuncio delante. */
  const current = () => {
    if (document.hidden || document.querySelector('[data-ad][open]')) return;
    if (sections.findLast((s) => s.getBoundingClientRect().top <= innerHeight / 2) !== services) return;
    return services.querySelector<HTMLElement>('[data-slide].is-active')?.dataset.id;
  };

  let last: string | undefined;
  let since = 0;
  const timer = setInterval(() => {
    const id = current();
    if (id !== last) {
      last = id;
      since = performance.now();
    } else if (id && pending.has(id) && performance.now() - since >= DWELL) {
      pending.delete(id);
      track('track_service', { p_service: id, ...visit });
      if (!pending.size) clearInterval(timer);
    }
  }, TICK);
}

// No cuentan el desarrollo, los navegadores automatizados ni quien pide no ser rastreado.
if (target && !import.meta.env.DEV && !navigator.webdriver && navigator.doNotTrack !== '1') {
  track('track_view', visit);
  watchServices();
}
