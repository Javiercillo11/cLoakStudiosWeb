import { expect, test } from '@playwright/test';
import { expectNoOverflow, heightFor, trackErrors, WIDTHS } from './helpers';

test.describe('página completa', () => {
  test('al pasar el ratón los botones se invierten, y al quitarlo vuelven', async ({ page }) => {
    await page.goto('./');
    const btn = page.getByRole('link', { name: 'Pide tu proyecto' });
    const [dark, light] = ['rgb(5, 5, 5)', 'rgb(250, 250, 250)'];
    await expect(btn).toHaveCSS('color', dark);
    await btn.hover();
    await expect(btn).toHaveCSS('color', light);
    await page.mouse.move(2, 500);
    await expect(btn).toHaveCSS('color', dark);
  });

  for (const w of WIDTHS) {
    test(`recorrido sin desbordes ni errores a ${w}px`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width: w, height: heightFor(w) });
      await page.goto('./');
      for (const id of ['servicios', 'proceso', 'contacto']) {
        await page.locator(`#${id}`).scrollIntoViewIfNeeded();
        await expect(page.locator(`#${id} h2`)).toBeVisible();
        await expectNoOverflow(page);
      }
      // Ningún texto se sale de su sección ni queda cortado por la derecha.
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll('h1, h2, h3, p, a, button, label')]
          .filter((el) => (el as HTMLElement).offsetParent && !el.closest('.hp, .sr-only, [inert]'))
          .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
          .map((el) => el.textContent?.trim().slice(0, 40)),
      );
      expect(cut).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('estructura semántica: un h1, un h2 por sección y metadatos', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main > section')).toHaveCount(4);
    for (const s of await page.locator('main > section').all()) await expect(s.locator('h2, h1')).toHaveCount(1);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{80,}/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /cloakstudios\.app\/$/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /og\.jpg$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    for (const img of await page.locator('img').all()) await expect(img).toHaveAttribute('alt');
  });

  test('navegación: los enlaces de cabecera llevan a su sección y marcan la activa', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('./');
    const nav = page.getByRole('navigation', { name: 'Secciones' });
    await expect(nav.getByRole('link')).toHaveCount(4);
    const link = nav.getByRole('link', { name: 'Servicios', exact: true });
    await link.click();
    await expect(page.locator('#servicios')).toBeInViewport();
    await expect(link).toHaveAttribute('aria-current', 'true', { timeout: 15_000 });
    await nav.getByRole('link', { name: 'Contacto' }).click();
    await expect(page.locator('#contacto')).toBeInViewport({ timeout: 20_000 }); // el muro tarda en cerrarse
    await expect(page.locator('html')).not.toHaveClass(/is-(snapping|bridging)/, { timeout: 20_000 });
    await nav.getByRole('link', { name: 'Inicio' }).click();
    await expect(page.locator('#portada')).toBeInViewport({ ratio: 0.9, timeout: 20_000 });
  });

  test('salto por pantallas: un gesto de rueda o una tecla lleva a la sección siguiente', async ({ page }) => {
    test.setTimeout(200_000); // nueve saltos a ~1 fotograma por segundo
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    const top = (id: string) => page.evaluate((id) => Math.round(document.getElementById(id)!.getBoundingClientRect().top), id);
    // Con WebGL por software los fotogramas son lentos y la animación se alarga: se espera a que termine.
    const arrives = async (id: string) => {
      await expect.poll(() => top(id), { timeout: 30_000 }).toBe(0);
      await expect(page.locator('html')).not.toHaveClass(/is-(snapping|bridging)/, { timeout: 30_000 });
      await page.waitForTimeout(400);
    };
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 120);
    await arrives('servicios');
    // Dentro de Servicios, cada paso es un servicio; tras el último llegan El proceso y Contacto.
    const title = page.locator('.slide.is-active h3');
    for (const name of ['Tu negocio en una app', 'Carta digital con QR', 'Tu portfolio personal en tarjetas de negocio', 'Placa NFC para reseñas']) {
      await page.keyboard.press('PageDown');
      await expect(title).toHaveText(name);
      await expect(page.locator('html')).not.toHaveClass(/is-(snapping|bridging)/, { timeout: 30_000 });
    }
    await page.keyboard.press('PageDown');
    await arrives('proceso');
    await page.keyboard.press('PageDown');
    await arrives('contacto');
    await page.mouse.wheel(0, -120);
    await arrives('proceso');
    await page.mouse.wheel(0, -120);
    await expect(title).toBeInViewport({ timeout: 20_000 });
    await expect(title).toHaveText('Placa NFC para reseñas');
    // Cada sección ocupa al menos una pantalla.
    const heights = await page.evaluate(() => [...document.querySelectorAll('main > section')].map((s) => s.getBoundingClientRect().height));
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(900);
  });

  test('con movimiento reducido el scroll es el normal, sin saltos', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => scrollY)).toBe(120);
  });

  test('menú móvil: abre, cierra con Escape y navega', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('./#servicios');
    const btn = page.getByRole('button', { name: 'Menú' });
    const link = page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Servicios' });
    await expect(link).toBeHidden();
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await expect(link).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(link).toBeHidden();
    await expect(btn).toBeFocused();
    await btn.click();
    await link.click();
    await expect(page.locator('#servicios')).toBeInViewport();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
  });

  test('teclado: el foco es visible y recorre los controles en orden', async ({ page }) => {
    await page.goto('./');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
    const seen: string[] = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const cs = getComputedStyle(el);
        return { name: (el.getAttribute('aria-label') || el.textContent || '').trim(), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 };
      });
      expect(info.outline, `foco visible en «${info.name}»`).toBe(true);
      seen.push(info.name);
    }
    expect(seen).toEqual(['cLoak Studios, ir al inicio', 'Inicio', 'Servicios', 'Ver las páginas de cada servicio', 'Proceso', 'Contacto', 'Sonido ambiente', 'Pide tu proyecto', 'Ver servicios', 'Scroll para ver más']);
  });

  test('móvil de gama media: carga lenta y CPU limitada mantienen LCP y CLS en objetivo', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errors = trackErrors(page);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      const w = window as unknown as { __v: { lcp: number; cls: number } };
      w.__v = { lcp: 0, cls: 0 };
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (w.__v.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) =>
        l.getEntries().forEach((e) => {
          const s = e as unknown as { value: number; hadRecentInput: boolean };
          if (!s.hadRecentInput) w.__v.cls += s.value;
        }),
      ).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('./');
    await expect(page.locator('h1')).toBeVisible();
    await page.waitForTimeout(4000);
    // Scroll hasta el final: el contenido sigue respondiendo aunque el 3D vaya lento.
    for (let i = 0; i < 10; i++) {
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(150);
    }
    await expect(page.locator('#contacto h2')).toBeVisible();
    const v = await page.evaluate(() => (window as unknown as { __v: { lcp: number; cls: number } }).__v);
    expect(v.lcp).toBeLessThan(4000);
    expect(v.cls).toBeLessThan(0.1);
    expect(errors).toEqual([]);
    await ctx.close();
  });
});

for (const [width, height] of [[568, 320], [667, 375], [844, 390]]) {
  test(`móvil tumbado a ${width}×${height}: servicio, botón y pasos caben bajo la cabecera`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await page.goto('./#servicios');
    await expect(page.locator('html')).not.toHaveClass(/is-(snapping|bridging)/, { timeout: 20_000 });
    const fits = async (selector: string) => {
      const header = (await page.locator('[data-header]').boundingBox())!;
      for (const el of await page.locator(selector).all()) {
        const box = (await el.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(header.height - 1);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    };
    const stops = page.locator('.svc__stop');
    for (let i = 0; i < (await stops.count()); i++) {
      await stops.nth(i).evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
      await expect(page.locator('.slide').nth(i)).toHaveClass(/is-active/);
      await expect(page.locator('.slide.is-active .slide__title')).toHaveCSS('transform', 'none');
      await fits('.slide.is-active :is(.slide__title, .slide__text, .slide__cta, .slide__details)');
    }
    await page.locator('#proceso').evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
    await fits('.step');
  });
}
