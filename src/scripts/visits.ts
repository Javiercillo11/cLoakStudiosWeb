// Contador de visitas propio: una llamada a track_view (Supabase) por página cargada, que se ve en el Panel de control
// de la app de gestión. Sin cookies ni identificadores: solo la ruta y categorías (dominio de origen, dispositivo,
// navegador e idioma). El país lo deduce el servidor sin guardar la IP. Si cambia lo que se envía, cambiar también
// public/privacidad/ y la migración 014 de cLoakStudiosApp.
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

// No cuentan el desarrollo, los navegadores automatizados ni quien pide no ser rastreado.
if (target && !import.meta.env.DEV && !navigator.webdriver && navigator.doNotTrack !== '1') {
  fetch(`${target.url}/rest/v1/rpc/track_view`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', ...supabaseHeaders(target.key) },
    body: JSON.stringify({
      p_path: location.pathname,
      p_referrer: referrer(),
      p_device: device(navigator.userAgent),
      p_browser: browser(navigator.userAgent),
      p_lang: navigator.language.slice(0, 2).toLowerCase(),
    }),
  }).catch(() => {}); // contar nunca molesta al visitante
}
