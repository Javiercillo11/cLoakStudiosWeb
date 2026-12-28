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

  test('cuenta aparte cada servicio en el que alguien se detiene, una sola vez, y no los que pasa de largo', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'es-ES' });
    const page = await ctx.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
    const views: string[] = [];
    const seen: Record<string, string>[] = [];
    await page.route('https://supabase.test/**', (route) => {
      const req = route.request();
      if (req.method() === 'POST' && req.url().endsWith('/rpc/track_view')) views.push(req.postDataJSON().p_path);
      if (req.method() === 'POST' && req.url().endsWith('/rpc/track_service')) seen.push(req.postDataJSON());
      return route.fulfill({ json: null, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    });
    const stop = (i: number) => page.evaluate((i) => document.querySelectorAll('.svc__stop')[i].scrollIntoView({ behavior: 'instant' }), i);
    const active = (i: number) => expect(page.locator('.slide.is-active')).toHaveAttribute('data-id', servicePages[i].id);

    await page.goto('./');
    await page.waitForTimeout(3500);
    expect(seen, 'en la portada no se ve ningún servicio').toEqual([]);

    await stop(0);
    await expect.poll(() => seen.length, { timeout: 15_000 }).toBe(1);
    await stop(1);
    await active(1);
    await stop(2);
    await active(2);
    await expect.poll(() => seen.length, { timeout: 15_000 }).toBe(2);
    await stop(0);
    await active(0);
    await page.waitForTimeout(3500);

    expect(seen.map((s) => s.p_service)).toEqual([servicePages[0].id, servicePages[2].id]);
    expect(seen[1]).toMatchObject({ p_path: '/', p_device: 'escritorio', p_lang: 'es' });
    expect(views).toEqual(['/']);
    await ctx.close();
  });

  test('no cuenta navegadores automatizados ni a quien pide no ser rastreado', async ({ browser }) => {
    expect(await visit(browser, './', { automated: true })).toEqual([]);
    expect(await visit(browser, './', { dnt: true })).toEqual([]);
  });
});
