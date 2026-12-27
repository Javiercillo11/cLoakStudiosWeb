import { expect, test, type Browser } from '@playwright/test';
import { servicePages } from '../src/data/services';

/** Abre una página y devuelve las visitas que se habrían registrado; nada sale a la red. */
async function visit(browser: Browser, path: string, { automated = false, dnt = false, referer = '', userAgent = '' } = {}) {
  const ctx = await browser.newContext({ locale: 'es-ES', ...(userAgent && { userAgent }) });
  const page = await ctx.newPage();
  await page.addInitScript(([automated, dnt]) => {
    Object.defineProperty(navigator, 'webdriver', { get: () => automated });
    Object.defineProperty(navigator, 'doNotTrack', { get: () => (dnt ? '1' : null) });
  }, [automated, dnt]);
  const views: Record<string, string>[] = [];
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('https://supabase.test/**', (route) => {
    const req = route.request();
    if (req.method() === 'POST' && req.url().endsWith('/rpc/track_view')) views.push(req.postDataJSON());
    return route.fulfill({ json: null, headers });
  });
  // El anuncio se pide después, en la misma carga: cuando responde, la visita ya ha salido.
  const loaded = page.waitForResponse(/active_announcement/);
  await page.goto(path, { ...(referer && { referer }) });
  await loaded;
  await page.waitForTimeout(500);
  await ctx.close();
  return views;
}

test.describe('visitas', () => {
  test('cuenta una por página, con la ruta y categorías, sin parámetros ni la dirección completa de origen', async ({ browser }) => {
    const slug = servicePages[0].slug;
    expect(
      await visit(browser, `./${slug}/?utm_source=x#contacto`, {
        referer: 'https://www.google.com/search?q=privado',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      }),
    ).toEqual([{ p_path: `/${slug}/`, p_referrer: 'google.com', p_device: 'movil', p_browser: 'safari', p_lang: 'es' }]);
  });

  test('no cuenta navegadores automatizados ni a quien pide no ser rastreado', async ({ browser }) => {
    expect(await visit(browser, './', { automated: true })).toEqual([]);
    expect(await visit(browser, './', { dnt: true })).toEqual([]);
  });
});
