import { expect, test } from '@playwright/test';
import { trackErrors } from './helpers';

test.describe('contacto', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('./#contacto');
  });

  test('explica los errores con texto y lleva el foco al primer campo inválido', async ({ page }) => {
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('[data-error-for="nombre"]')).toHaveText('Escribe tu nombre.');
    await expect(page.locator('[data-error-for="email"]')).toContainText('Escribe tu email');
    await expect(page.locator('[data-error-for="servicio"]')).toHaveText('Elige el servicio que te interesa.');
    await expect(page.locator('[data-status]')).toHaveText('Hay 4 campos por revisar.');
    await expect(page.getByLabel('Nombre')).toBeFocused();
    await expect(page.getByLabel('Nombre')).toHaveAttribute('aria-invalid', 'true');

    await page.getByLabel('Email').fill('no-es-un-email');
    await page.getByLabel('Email').blur();
    await expect(page.locator('[data-error-for="email"]')).toContainText('Revisa el email');
    // El error desaparece al corregir.
    await page.getByLabel('Email').fill('ana@ejemplo.com');
    await expect(page.locator('[data-error-for="email"]')).toBeEmpty();
  });

  test('la lista de servicios lleva el estilo de la web, se abre bajo el campo y se maneja con teclado', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const select = page.locator('#f-servicio');
    const option = select.locator('option');
    await expect(page.locator('[data-form]')).toHaveClass(/is-in/);
    await page.waitForTimeout(1200); // los campos terminan de entrar
    await select.focus();
    await page.keyboard.press('Space');
    await expect(option.nth(1)).toBeVisible();
    await expect(option.nth(0)).toBeHidden(); // «Elige un servicio» no es una opción
    const [field, first] = [(await select.boundingBox())!, (await option.nth(1).boundingBox())!];
    expect(first.y).toBeGreaterThanOrEqual(field.y + field.height);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(select).not.toHaveValue('');
    await expect(option.nth(1)).toBeHidden();
  });

  test('valida, confirma el envío y permite enviar otra solicitud', async ({ page }) => {
    await page.getByLabel('Nombre').fill('Ana Ruiz');
    await page.getByLabel('Email').fill('ana@ejemplo.com');
    await page.getByLabel('Servicio', { exact: true }).selectOption('carta');
    await page.getByLabel('Mensaje').fill('Quiero una carta digital para mi restaurante.');
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();

    const done = page.locator('[data-done]');
    await expect(done).toBeVisible();
    await expect(done).toBeFocused();
    await expect(page.locator('[data-form]')).toBeHidden();
    await done.getByRole('button', { name: 'Enviar otra solicitud' }).click();
    await expect(page.getByLabel('Nombre')).toBeFocused();
    await expect(page.getByLabel('Nombre')).toHaveValue('');
  });

  test('en ancho, el muro sigue de una pieza desde El proceso hasta el final del pie', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#contacto');
    const m = await page.evaluate(() => {
      const wall = (id: string) => document.querySelector<HTMLElement>(`#${id} [data-wall]`)!;
      const cut = (id: string) => getComputedStyle(wall(id)).getPropertyValue('--cut').match(/[\d.]+/g)!.map(Number);
      return {
        gap: wall('contacto').getBoundingClientRect().bottom - document.querySelector('.footer')!.getBoundingClientRect().bottom,
        from: cut('proceso')[6],
        to: cut('contacto')[0],
      };
    });
    expect(Math.abs(m.gap)).toBeLessThan(1);
    expect(m.from).toBe(m.to);
  });

  for (const [w, h] of [[1440, 900], [900, 640], [390, 800]]) {
    test(`el titular queda sobre el muro y el formulario, en la sala blanca, a ${w}px`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('./#contacto');
      const wall = page.locator('#contacto [data-wall]');
      await expect(wall).toHaveClass(/has-stone/);
      await expect(wall).toHaveCSS('transform', 'none');
      await expect(page.locator('[data-form]')).toHaveClass(/is-in/);
      // Se dibuja solo el corte (la forma de respaldo en CSS) y se mira qué hay bajo cada texto.
      const bad = await page.evaluate(() => {
        const wall = document.querySelector<HTMLElement>('#contacto [data-wall]')!;
        const box = wall.getBoundingClientRect();
        const path = (sel: string) => {
          const n = getComputedStyle(wall.querySelector(sel)!).clipPath.match(/-?[\d.]+/g)!.map(Number);
          const p = new Path2D();
          for (let i = 0; i < n.length; i += 2) p.lineTo(box.left + (n[i] / 100) * box.width, box.top + (n[i + 1] / 100) * box.height);
          return p;
        };
        const ctx = document.createElement('canvas').getContext('2d')!;
        const [face, edge] = [path('.wall__face'), path('.wall__edge')];
        const corners = (el: Element) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return [...range.getClientRects()].flatMap((r) => [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]]);
        };
        const off = (sel: string, p: Path2D, inside: boolean) =>
          [...document.querySelectorAll(sel)].filter((el) => corners(el).some(([x, y]) => ctx.isPointInPath(p, x, y) !== inside)).map((el) => el.textContent!.trim());
        return [...off('.contact__copy :is(h2, .lead, .btn)', face, true), ...off('.form :is(label, .form__note, .btn)', edge, false)];
      });
      expect(bad).toEqual([]);
    });
  }

  test('«Servicios» del menú: Contacto se aleja en la pantalla del dispositivo y queda el primer servicio', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 800, height: 500 }); // por software, una foto grande tarda mucho
    // La web desiste de la foto a los 1,5 s; aquí, sin tarjeta gráfica, se le da más margen.
    await page.evaluate(() => {
      const wait = window.setTimeout.bind(window);
      window.setTimeout = ((fn: () => void, ms?: number) => wait(fn, ms === 1500 ? 9000 : ms)) as typeof setTimeout;
    });
    const errors = trackErrors(page);
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    await page.locator('#f-nombre').fill('Ana Ruiz');
    // El paso solo empieza si la foto de Contacto se ha podido hacer.
    await page.evaluate(() => document.addEventListener('svc:arrive', () => (document.documentElement.dataset.arrived = '')));
    await page.waitForTimeout(2500); // la foto se prepara al llegar a Contacto
    await page.locator('[data-header] nav a[href="#servicios"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-arrived', '', { timeout: 12_000 });
    await expect(page.locator('html')).not.toHaveClass(/(^| )bridge|is-(leaving|snapping|bridging)/, { timeout: 25_000 });
    await expect(page.locator('.section-photo')).toHaveCount(0);
    await expect(page.locator('.slide.is-active h3')).toHaveText('Páginas web');
    expect(await page.evaluate(() => Math.round(document.getElementById('servicios')!.getBoundingClientRect().top))).toBe(0);
    await expect(page).toHaveURL(/#servicios$/);
    await expect(page.locator('#f-nombre')).toHaveValue('Ana Ruiz');
    expect(errors).toEqual([]);
  });

  test('con movimiento reducido «Inicio» es un enlace normal', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./');
    await page.goto('./#contacto');
    await page.locator('#contacto a[href="#portada"]').click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(page.locator('.section-photo')).toHaveCount(0);
  });

  test('el campo trampa no es alcanzable con teclado ni visible', async ({ page }) => {
    const trap = page.locator('#f-web');
    await expect(trap).toHaveAttribute('tabindex', '-1');
    await expect(trap).not.toBeInViewport();
  });
});
