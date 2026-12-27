import { expect, type Page, test } from '@playwright/test';
import { trackErrors } from './helpers';

const nav = (id: string) => `[data-header] nav a[href="#${id}"]`;

/** Pulsa y espera a llegar; cuenta los viajes por la pantalla del dispositivo. */
async function press(page: Page, selector: string, to: string) {
  await page.locator(selector).click();
  const path = { portada: '/', servicios: '/paginas-web/' }[to] ?? `/#${to}`;
  await expect(page).toHaveURL(path, { timeout: 40_000 });
  await expect(page.locator('html')).not.toHaveClass(/(^| )bridge|is-(leaving|snapping|bridging)/, { timeout: 40_000 });
  await expect(page.locator('.section-photo')).toHaveCount(0, { timeout: 10_000 });
  expect(await page.evaluate((id) => Math.round(document.getElementById(id)!.getBoundingClientRect().top), to)).toBe(0);
}
const trips = (page: Page) => page.evaluate(() => Number(document.documentElement.dataset.trips ?? 0));

test.describe('cambio de sección con botones', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1000, height: 640 }); // la menor con todos los botones: por software va muy lento
  });
  const ready = async (page: Page) => {
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    await page.evaluate(() => {
      const { dataset } = document.documentElement;
      for (const name of ['svc:trip', 'svc:arrive']) document.addEventListener(name, () => (dataset.trips = String(Number(dataset.trips ?? 0) + 1)));
    });
  };

  test('desde cualquier sección se va por la pantalla del dispositivo y todo queda en su sitio', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await ready(page);
    await press(page, '.hero__actions .btn', 'contacto');
    await expect(page.locator('[data-form]')).toHaveCSS('opacity', '1');
    await press(page, nav('proceso'), 'proceso');
    await expect(page.locator('.step.is-off')).toHaveCount(0, { timeout: 20_000 });
    await press(page, '.proc__more', 'contacto');
    await press(page, '#contacto a[href="#portada"]', 'portada');
    expect(await trips(page)).toBe(4);
    for (const s of ['[data-hero-media]', '[data-hero-copy]']) await expect(page.locator(s)).toHaveCSS('opacity', '1', { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test('de Servicios se sale por el dispositivo, con el servicio elegido, y al volver está el primero', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./#servicios');
    await ready(page);
    await press(page, '.slide.is-active .slide__cta', 'contacto');
    await expect(page.locator('#f-servicio')).toHaveValue('web');
    await press(page, nav('servicios'), 'servicios');
    await expect(page.locator('.slide.is-active h3')).toHaveText('Páginas web');
    await expect(page.locator('[data-svc-body]')).toHaveCSS('opacity', '1');
    await press(page, nav('portada'), 'portada');
    expect(await trips(page)).toBe(3);
    expect(errors).toEqual([]);
  });

  test('con la vista móvil elegida, el viaje empieza y acaba con el móvil', async ({ page }) => {
    await page.goto('./#servicios');
    await ready(page);
    const device = page.locator('[data-device]');
    await page.locator('[data-toggle]').click();
    await expect(device).toHaveAttribute('data-model', 'ph', { timeout: 20_000 });
    await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-device]')!;
      new MutationObserver(() => (el.dataset.seen = `${el.dataset.seen ?? ''} ${el.dataset.model}`)).observe(el, { attributeFilter: ['data-model'] });
    });
    await press(page, nav('contacto'), 'contacto');
    expect((await device.getAttribute('data-seen')) ?? '').not.toMatch(/pc/);
    expect(await trips(page)).toBe(1);
  });

  test('con el teclado y el scroll siguen los pasos de siempre', async ({ page }) => {
    await page.goto('./#proceso');
    await ready(page);
    await page.keyboard.press('PageDown');
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('contacto')!.getBoundingClientRect().top)), { timeout: 30_000 }).toBe(0);
    expect(await trips(page)).toBe(0);
  });

  for (const by of ['rueda', 'teclado']) {
    test(`al subir desde el pie se para en Contacto y el paso a «El proceso» va con su animación (${by})`, async ({ page }) => {
      await page.goto('./#contacto');
      await ready(page);
      const top = () => page.evaluate(() => Math.round(document.getElementById('contacto')!.getBoundingClientRect().top));
      await page.mouse.move(300, 300);
      const move = (dir: 1 | -1) => (by === 'rueda' ? page.mouse.wheel(0, 240 * dir) : page.keyboard.press(dir > 0 ? 'PageDown' : 'PageUp'));
      for (let i = 0; i < 6; i++) await move(1);
      await expect(page.locator('.footer__legal')).toBeInViewport();
      await page.waitForTimeout(600);
      expect(await top()).toBeLessThan(-20);
      // Lo más que llega a asomar El proceso sin un salto animado
      await page.evaluate(() => {
        const { dataset, classList } = document.documentElement;
        dataset.peek = '0';
        addEventListener('scroll', () => {
          const y = document.getElementById('contacto')!.getBoundingClientRect().top;
          if (!classList.contains('is-snapping')) dataset.peek = String(Math.max(Number(dataset.peek), Math.round(y)));
        });
      });
      const total = Math.ceil(-(await top()) / 240);
      for (let i = 0; i < (by === 'rueda' ? total + 1 : 1); i++) await move(-1);
      await expect.poll(top).toBe(0);
      await page.waitForTimeout(600);
      expect(await top()).toBe(0);
      expect(await page.locator('html').getAttribute('data-peek')).toBe('0');
      await move(-1);
      await expect(page.locator('html')).toHaveClass(/is-snapping/);
      await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('proceso')!.getBoundingClientRect().top)), { timeout: 30_000 }).toBe(0);
    });
  }

  test('en pantalla táctil la rueda llega al pie y, al subir, se para en Contacto', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('./#contacto');
    await ready(page);
    const top = () => page.evaluate(() => Math.round(document.getElementById('contacto')!.getBoundingClientRect().top));
    const wheel = async (n: number, dy: number) => {
      for (let i = 0; i < n; i++) {
        await page.mouse.wheel(0, dy);
        await page.waitForTimeout(60);
      }
    };
    await page.mouse.move(12, 400);
    await wheel(5, 120);
    await expect(page.locator('.footer__legal')).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(800);
    await expect(page.locator('.footer__legal')).toBeInViewport({ ratio: 1 });
    await wheel(7, -120);
    await expect.poll(top).toBe(0);
    await page.waitForTimeout(800);
    expect(await top()).toBe(0);
    await wheel(1, -120);
    await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('proceso')!.getBoundingClientRect().top)), { timeout: 30_000 }).toBe(0);
    await ctx.close();
  });
});
