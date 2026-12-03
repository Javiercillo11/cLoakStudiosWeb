// Contador de visitas propio: una llamada a rpc/track_view de Supabase por página vista.
// Sin cookies ni identificadores: se envía la ruta (sin query ni hash) y categorías agregadas (dominio de origen,
// tipo de dispositivo, navegador e idioma). El país lo deduce el servidor sin guardar la IP. La app de gestión
// muestra el resultado en Administración. Función definida en cLoakStudiosApp, migración 011_page_views.sql.

import type { SupabaseTarget } from '../contact/submit.ts';

/** Ruta relativa a la base del sitio, sin query ni hash: "/cLoakStudiosWeb/en/" → "/en/" */
export function viewPath(pathname: string, base = '/'): string {
  const b = base.endsWith('/') ? base : `${base}/`;
  let p = pathname || '/';
  if (b !== '/' && (p === b.slice(0, -1) || p.startsWith(b))) p = `/${p.slice(b.length)}`;
  p = p.split('?')[0].split('#')[0];
  return (p.startsWith('/') ? p : `/${p}`).slice(0, 200);
}

/** No se cuenta: desarrollo, navegadores automatizados ni quien pide no ser rastreado. */
export function shouldTrack(env: { dev: boolean; webdriver?: boolean; doNotTrack?: string | null }): boolean {
  return !env.dev && !env.webdriver && env.doNotTrack !== '1';
}

/** Datos agregados de la visita: categorías, nunca identificadores. La app los valida de nuevo (migración 014). */
export interface ViewInfo {
  /** dominio de la página de origen, sin ruta ni parámetros ("" = directo o del propio sitio) */
  referrer: string;
  device: 'movil' | 'tablet' | 'escritorio';
  browser: 'chrome' | 'safari' | 'firefox' | 'edge' | 'opera' | 'samsung' | 'otro';
  /** idioma del navegador, dos letras */
  lang: string;
}

/** Dominio de origen: solo el nombre del host, y vacío si es el propio sitio o no es una URL web. */
export function referrerHost(referrer: string, ownHost: string): string {
  try {
    const u = new URL(referrer);
    if (!/^https?:$/.test(u.protocol)) return '';
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    return host === ownHost.toLowerCase().replace(/^www\./, '') ? '' : host.slice(0, 100);
  } catch {
    return '';
  }
}

export function deviceOf(ua: string, touchPoints = 0): ViewInfo['device'] {
  // el iPad moderno se presenta como Mac: se distingue por la pantalla táctil
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'movil';
  return 'escritorio';
}

export function browserOf(ua: string): ViewInfo['browser'] {
  // el orden importa: casi todos incluyen «Chrome» y «Safari» en su cadena
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'edge';
  if (/OPR\/|Opera/.test(ua)) return 'opera';
  if (/SamsungBrowser\//.test(ua)) return 'samsung';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'firefox';
  if (/Chrome\/|CriOS\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'otro';
}

export function viewInfo(env: { referrer: string; host: string; userAgent: string; touchPoints?: number; language?: string }): ViewInfo {
  return {
    referrer: referrerHost(env.referrer, env.host),
    device: deviceOf(env.userAgent, env.touchPoints),
    browser: browserOf(env.userAgent),
    lang: /^[a-z]{2}/i.test(env.language ?? '') ? env.language!.slice(0, 2).toLowerCase() : '',
  };
}

/** Envía la visita sin bloquear la página; los errores se ignoran. */
export function trackView(target: SupabaseTarget, path: string, info?: ViewInfo, fetchImpl: typeof fetch = fetch): Promise<void> {
  // Las claves anon antiguas son JWT y van también en Authorization; las nuevas (sb_publishable_…) solo en apikey.
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: target.key };
  if (target.key.startsWith('eyJ')) headers.Authorization = `Bearer ${target.key}`;
  const send = (body: Record<string, string>) =>
    fetchImpl(`${target.url}/rest/v1/rpc/track_view`, { method: 'POST', keepalive: true, headers, body: JSON.stringify(body) });
  if (!info) return send({ p_path: path }).then(() => undefined, () => undefined);
  return send({ p_path: path, p_referrer: info.referrer, p_device: info.device, p_browser: info.browser, p_lang: info.lang })
    // Si la app aún no tiene la migración 014, la función con datos extra no existe: se cuenta al menos la visita.
    .then((res) => (res.ok ? undefined : send({ p_path: path }).then(() => undefined)))
    .catch(() => undefined);
}
