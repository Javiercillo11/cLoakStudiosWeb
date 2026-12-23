import { expect, test } from '@playwright/test';
import { servicePages } from '../src/data/services';
import { expectNoOverflow, heightFor, trackErrors } from './helpers';

test.describe('páginas de servicio', () => {
  for (const s of servicePages) {
    test(`${s.slug}: metadatos, un h1, sin 3D y sin desbordes`, async ({ page }) => {
      const errors = trackErrors(page);
      const requests: string[] = [];
      page.on('request', (r) => requests.push(r.url()));
      await page.goto(`./${s.slug}/`);
      await expect(page).toHaveTitle(s.title);
      expect(s.title.length).toBeLessThanOrEqual(60);
      expect(s.description.length).toBeLessThanOrEqual(160);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', s.description);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://cloakstudios.app/${s.slug}/`);
      await expect(page.locator('h1')).toHaveText(s.h1);
      for (const width of [320, 390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: heightFor(width) });
        await expectNoOverflow(page);
        // El botón, entero sobre la roca y dentro de la primera pantalla
        await expect(page.locator('.top .btn--primary')).toBeInViewport({ ratio: 1 });
      }
      expect(requests.some((u) => /three\..*\.js|\.glb/.test(u)), 'no se descarga el 3D').toBe(false);
      expect(errors).toEqual([]);
    });
  }

  test('«Pedir presupuesto» llega al formulario con el servicio elegido', async ({ page }) => {
    for (const s of servicePages) {
      await page.goto(`./${s.slug}/`);
      await page.locator('.top .btn--primary').click();
      await expect(page).toHaveURL(new RegExp(`servicio=${s.id}#contacto$`));
      await expect(page.locator('#f-servicio')).toHaveValue(s.id);
    }
  });

  test('el desplegable se abre con el ratón, con la flecha y se cierra con Escape', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    const nav = page.getByRole('navigation', { name: 'Secciones' });
    const link = nav.getByRole('link', { name: 'Carta digital con QR' });
    await expect(link).toBeHidden();
    await nav.getByRole('link', { name: 'Servicios', exact: true }).hover();
    await expect(nav.locator('.sub__link')).toHaveCount(servicePages.length);
    for (const s of servicePages) await expect(nav.getByRole('link', { name: s.nav })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(link).toBeHidden();
    await page.mouse.move(700, 600);
    const arrow = nav.getByRole('button', { name: 'Ver las páginas de cada servicio' });
    await arrow.focus();
    await page.keyboard.press('Enter');
    await expect(arrow).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: servicePages[0].nav })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(arrow).toBeFocused();
    await expect(link).toBeHidden();
    await nav.getByRole('link', { name: 'Servicios', exact: true }).hover();
    await link.click();
    await expect(page.locator('h1')).toHaveText('Carta digital con QR para restaurantes');
  });

  test('en móvil las páginas salen en el menú, que cabe o se desplaza', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 560 });
    await page.goto('./paginas-web/');
    await page.getByRole('button', { name: 'Menú' }).click();
    const nav = page.getByRole('navigation', { name: 'Secciones' });
    const last = nav.getByRole('link', { name: 'Contacto' });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await nav.getByRole('link', { name: 'Placas NFC para reseñas' }).click();
    await expect(page.locator('h1')).toHaveText('Placas NFC para conseguir reseñas');
  });

  test('el pie de la portada y el sitemap enlazan todas las páginas', async ({ page, request }) => {
    await page.goto('./');
    const map = await (await request.get('./sitemap.xml')).text();
    for (const s of servicePages) {
      await expect(page.locator(`.footer a[href="/${s.slug}/"]`)).toHaveCount(1);
      expect(map).toContain(`https://cloakstudios.app/${s.slug}/`);
    }
  });
});
