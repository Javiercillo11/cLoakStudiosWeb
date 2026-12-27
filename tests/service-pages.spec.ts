import { expect, type Page, test } from '@playwright/test';
import { servicePages } from '../src/data/services';
import { expectNoOverflow, heightFor, trackErrors } from './helpers';

/** Se ha llegado: sin saltos ni pasos a medias, y con el servicio a la vista. */
async function at(page: Page, i: number) {
  const s = servicePages[i];
  await expect(page).toHaveURL(`/${s.slug}/`, { timeout: 40_000 });
  await expect(page).toHaveTitle(s.title);
  await expect(page.locator('html')).not.toHaveClass(/(^| )bridge|is-(leaving|snapping|bridging)/, { timeout: 40_000 });
  await expect(page.locator('.slide.is-active')).toHaveAttribute('data-id', s.id);
  const off = await page.evaluate((n) => Math.abs(document.querySelectorAll('.svc__stop')[n].getBoundingClientRect().top), i);
  expect(off).toBeLessThan(2);
}

test.describe('páginas de servicio', () => {
  for (const [i, s] of servicePages.entries()) {
    test(`${s.slug}: es la web entera, empezando en su servicio, con sus propios textos`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.goto(`./${s.slug}/`);
      await at(page, i);
      expect(s.title.length).toBeLessThanOrEqual(60);
      expect(s.description.length).toBeLessThanOrEqual(160);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', s.description);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://cloakstudios.app/${s.slug}/`);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toBeInViewport();
      await expect(page.locator('main > section')).toHaveCount(4);
      // En el HTML solo van los detalles de este servicio
      await expect(page.locator('[data-details-body] h2')).toHaveText(s.heading);
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: heightFor(width) });
        // Al cambiar de tamaño, el texto de los demás servicios tarda un instante en recolocarse
        await expect(() => expectNoOverflow(page)).toPass({ timeout: 5_000 });
      }
      expect(errors).toEqual([]);
    });
  }

  test('con el scroll se sigue por toda la web y la dirección acompaña', async ({ page }) => {
    test.setTimeout(150_000);
    const last = servicePages.length - 1;
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.goto(`./${servicePages[last].slug}/`);
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 120);
    await expect(page).toHaveURL('/#proceso', { timeout: 30_000 });
    await page.waitForTimeout(500);
    await page.mouse.wheel(0, -120);
    await at(page, last);
    await page.waitForTimeout(500);
    await page.mouse.wheel(0, -120);
    await at(page, last - 1);
    // Desde el primero, hacia arriba está la portada
    await page.goto(`./${servicePages[0].slug}/`);
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    await page.mouse.wheel(0, -120);
    await expect(page).toHaveURL('/', { timeout: 40_000 });
    await expect(page.locator('#portada')).toBeInViewport({ ratio: 0.9 });
  });

  test('el menú lleva a cada servicio sin recargar, y «atrás» y recargar vuelven a su sitio', async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.goto('./');
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    await page.evaluate(() => (document.documentElement.dataset.same = '1'));
    const go = async (i: number) => {
      await page.getByRole('button', { name: 'Ver las páginas de cada servicio' }).click();
      await page.locator('.sub__link').nth(i).click();
      await at(page, i);
      await expect(page.locator('.sub__link').nth(i)).toBeHidden();
    };
    await go(3);
    await go(2);
    await page.goBack();
    await at(page, 3);
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page.locator('#portada')).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator('html')).toHaveAttribute('data-same', '1');
    await page.goto('./#contacto');
    await page.reload();
    await expect(page.locator('#contacto')).toBeInViewport({ ratio: 0.5 });
  });

  test('«Más detalles» abre los del servicio a la vista, sin mover la web, y lleva al formulario', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.goto(`./${servicePages[1].slug}/`);
    const open = page.locator('.slide.is-active .slide__details');
    const dialog = page.getByRole('dialog');
    await open.click();
    await expect(dialog.locator('h2')).toHaveText(servicePages[1].heading);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Los de otro servicio llegan de su página
    await page.keyboard.press('PageDown');
    await at(page, 2);
    await open.click();
    await expect(dialog.locator('h2')).toHaveText(servicePages[2].heading);
    const before = await page.evaluate(() => scrollY);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => document.querySelector('[data-details-scroll]')!.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await dialog.getByRole('link', { name: 'Pedir presupuesto' }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#contacto', { timeout: 40_000 });
    await expect(page.locator('#f-servicio')).toHaveValue(servicePages[2].id);
    expect(errors).toEqual([]);
  });

  test('«Más detalles» sale por la derecha con la animación de entrada al revés', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`./${servicePages[1].slug}/`);
    const dialog = page.locator('[data-details]');
    const left = () => dialog.evaluate((el) => el.getBoundingClientRect().left);
    for (const how of ['x', 'escape']) {
      await page.locator('.slide.is-active .slide__details').click();
      await expect(dialog).toBeVisible();
      await expect.poll(() => dialog.evaluate((el) => el.getAnimations().length)).toBe(0); // ya ha entrado
      const rest = await left();
      // Posición en cada fotograma, desde que se pide cerrar hasta que se cierra.
      const path = dialog.evaluate(
        (el: HTMLDialogElement) =>
          new Promise<number[]>((done) => {
            const xs: number[] = [];
            const frame = () => (el.open ? (xs.push(el.getBoundingClientRect().left), requestAnimationFrame(frame)) : done(xs));
            frame();
          }),
      );
      if (how === 'x') await dialog.getByRole('button', { name: 'Cerrar' }).click();
      else await page.keyboard.press('Escape');
      const xs = await path;
      expect(xs.some((x) => x > rest + 20 && x < 1420)).toBe(true); // se ve salir
      expect(xs.every((x, i) => !i || x >= xs[i - 1] - 0.5)).toBe(true); // sin volver atrás ni parpadear
      await expect(dialog).toBeHidden();
    }
  });

  test('sin JavaScript los detalles se leen en la propia página', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(`./${servicePages[0].slug}/`);
    await expect(page.getByText(servicePages[0].includes[0][1])).toBeVisible();
    await ctx.close();
  });

  test('los enlaces antiguos con ?servicio= siguen eligiendo el servicio', async ({ page }) => {
    await page.goto('./?servicio=carta#contacto');
    await expect(page.locator('#f-servicio')).toHaveValue('carta');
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
    await at(page, 2);
  });

  test('en móvil las páginas salen en el menú, que cabe o se desplaza', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 560 });
    await page.goto('./paginas-web/');
    await page.getByRole('button', { name: 'Menú' }).click();
    const nav = page.getByRole('navigation', { name: 'Secciones' });
    const last = nav.getByRole('link', { name: 'Contacto' });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await nav.getByRole('link', { name: 'Placas NFC para reseñas' }).click();
    await at(page, 4);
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
