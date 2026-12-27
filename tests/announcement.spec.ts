import { expect, test, type Page } from '@playwright/test';
import { trackErrors } from './helpers';

const poster = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#eee"/></svg>`;

/** Simula el anuncio activo (o ninguno) y sus carteles; nada sale a la red. */
async function mockAd(page: Page, ad: object | null) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('https://supabase.test/rest/v1/rpc/active_announcement', (r) => r.fulfill({ json: ad, headers: cors }));
  await page.route('https://supabase.test/**/check_discount_code', (r) => r.fulfill({ json: true, headers: cors }));
  await page.route('https://supabase.test/storage/**', (r) =>
    r.fulfill({ contentType: 'image/svg+xml', body: r.request().url().includes('mobile') ? poster(1664, 2432) : poster(3584, 2336) }),
  );
}
const AD = { name: 'Navidad', code: 'NAVIDAD10', discount_pct: 10, image_pc: 'u/a-pc.webp', image_mobile: 'u/a-mobile.webp', ink_pc: 'dark', ink_mobile: 'light' };
const DAY = 86_400_000;
const LEFT = 10 * DAY + 3 * 3_600_000 + 13 * 60_000 + 30_000;

test.describe('anuncio', () => {
  for (const [w, h, file, ratio, color] of [[1440, 900, 'pc', 3584 / 2336, 'rgb(5, 5, 5)'], [390, 844, 'mobile', 1664 / 2432, 'rgb(255, 255, 255)']] as const) {
    test(`muestra el cartel entero con la cuenta atrás y se cierra con la X, a ${w}px`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width: w, height: h });
      await mockAd(page, { ...AD, ends_in: LEFT });
      await page.goto('./');
      const ad = page.locator('[data-ad]');
      await expect(ad).toBeVisible();
      const img = ad.getByRole('img', { name: 'Navidad: 10 % de descuento' });
      expect(await img.evaluate((el: HTMLImageElement) => el.currentSrc)).toContain(file);
      await page.waitForTimeout(600); // termina de entrar
      const box = (await img.boundingBox())!;
      expect(box.width / box.height).toBeCloseTo(ratio, 1);
      expect(Math.min(box.x, box.y)).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      expect(box.y + box.height).toBeLessThanOrEqual(h);

      await expect(ad.locator('[data-ad-unit="d"]')).toHaveText('10');
      await expect(ad.locator('[data-ad-unit="h"]')).toHaveText('03');
      await expect(ad.locator('[data-ad-unit="m"]')).toHaveText('13');
      await expect(ad.locator('.ad__count')).toHaveCSS('color', color);
      const seconds = ad.locator('[data-ad-unit="s"]');
      const before = await seconds.textContent();
      await expect(seconds).not.toHaveText(before!, { timeout: 3000 });

      // La X, en la esquina superior derecha del cartel.
      const close = ad.getByRole('button', { name: 'Cerrar anuncio' });
      const x = (await close.boundingBox())!;
      expect(box.x + box.width - (x.x + x.width)).toBeLessThan(24);
      expect(x.y - box.y).toBeLessThan(24);
      await close.click();
      await expect(ad).toBeHidden();
      await expect(page.locator('#f-codigo')).toHaveValue(''); // cerrarlo no escribe el código
      expect(errors).toEqual([]);
    });
  }

  test('al llegar a la fecha de fin desaparece solo', async ({ page }) => {
    await mockAd(page, { ...AD, ends_in: 6000 });
    await page.goto('./');
    const ad = page.locator('[data-ad]');
    await expect(ad).toBeVisible();
    await expect(ad).toBeHidden({ timeout: 10_000 });
  });

  test('sin anuncio activo, o si Supabase falla, la web sale sin nada', async ({ page }) => {
    await mockAd(page, null);
    const answered = page.waitForResponse(/active_announcement/);
    await page.goto('./');
    await answered;
    await page.waitForTimeout(500);
    await expect(page.locator('[data-ad]')).toBeHidden();
    await page.unrouteAll();
    await page.route('https://supabase.test/**', (r) => r.fulfill({ status: 404, json: {} }));
    await page.reload();
    await page.waitForTimeout(1000);
    await expect(page.locator('[data-ad]')).toBeHidden();
  });

  test('el botón, con el hover de la web, lleva al formulario con el código ya escrito', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockAd(page, { ...AD, ends_in: LEFT });
    await page.goto('./');
    const ad = page.locator('[data-ad]');
    const cta = ad.getByRole('link', { name: 'Pide tu proyecto' });
    await expect(cta).toHaveCSS('background-color', 'rgb(5, 5, 5)');
    await expect(cta).toHaveCSS('color', 'rgb(250, 250, 250)');
    await cta.hover();
    await expect(cta).toHaveCSS('color', 'rgb(5, 5, 5)'); // entra el lado blanco
    await cta.click();
    await expect(ad).toBeHidden();
    await expect(page.locator('#contacto')).toBeInViewport({ ratio: 0.3, timeout: 20_000 });
    await expect(page.getByLabel('Código de descuento')).toHaveValue('NAVIDAD10');
    await expect(page.locator('.code__ok')).toBeVisible();
  });
});
