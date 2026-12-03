// Contador de visitas propio: una llamada a rpc/track_view de Supabase por página vista.
// Sin cookies ni identificadores: solo se envía la ruta (sin query ni hash). La app de gestión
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

/** Envía la visita sin bloquear la página; los errores se ignoran. */
export function trackView(target: SupabaseTarget, path: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  return fetchImpl(`${target.url}/rest/v1/rpc/track_view`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: target.key, Authorization: `Bearer ${target.key}` },
    body: JSON.stringify({ p_path: path }),
  }).then(
    () => undefined,
    () => undefined,
  );
}
