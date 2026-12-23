import { expect, type Page, test } from '@playwright/test';
import { trackErrors } from './helpers';

const nav = (id: string) => `[data-header] nav a[href="#${id}"]`;

/** Pulsa y espera a llegar; cuenta los viajes por la pantalla del dispositivo. */
async function press(page: Page, selector: string, to: string) {
  await page.locator(selector).click();
  await expect(page).toHaveURL(new RegExp(`#${to}$`), { timeout: 40_000 });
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
});
