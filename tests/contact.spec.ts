import { expect, test, type Page, type Route } from '@playwright/test';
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
    await expect(page.locator('[data-status]')).toHaveText('Hay 5 campos por revisar.');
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

  /** Intercepta los dos destinos (nada sale a la red) y devuelve lo que se habría enviado. */
  async function mockSend(page: Page, email: number, app: number) {
    const sent: Record<string, any> = {};
    const reply = (key: string, status: number, body: object) => async (route: Route) => {
      if (route.request().method() === 'POST') sent[key] = route.request().postDataJSON();
      await route.fulfill({ status, json: status === 200 ? body : {}, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    };
    await page.route('https://api.web3forms.com/**', reply('email', email, { success: true }));
    await page.route('https://supabase.test/**/submit_lead', reply('app', app, { ok: true }));
    return sent;
  }

  async function fillForm(page: Page) {
    await page.getByLabel('Nombre').fill('Ana Ruiz');
    await page.getByLabel('Email').fill('ana@ejemplo.com');
    await page.getByLabel('Servicio', { exact: true }).selectOption('carta');
    await page.getByLabel('Cuéntanos un poco más tu idea').fill('Quiero una carta digital para mi restaurante.');
    await page.getByLabel('He leído y acepto').check();
    await page.waitForTimeout(2600); // antes de 2,5 s se toma por un bot
  }

  test('envía la solicitud por email y a la app, y permite enviar otra', async ({ page }) => {
    const sent = await mockSend(page, 200, 200);
    await fillForm(page);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();

    const done = page.locator('[data-done]');
    await expect(done).toBeVisible();
    await expect(done).toContainText('Solicitud enviada');
    await expect(done).toBeFocused();
    await expect(page.locator('[data-form]')).toBeHidden();
    expect(sent.email).toMatchObject({ access_key: 'clave-de-prueba', name: 'Ana Ruiz', email: 'ana@ejemplo.com', Servicio: 'Carta digital con QR' });
    expect(sent.app).toEqual({
      p_service: 'otro',
      p_name: 'Ana Ruiz',
      p_email: 'ana@ejemplo.com',
      p_message: 'Quiero una carta digital para mi restaurante.',
      p_details: [{ label: 'Servicio', value: 'Carta digital con QR' }],
    });
    await done.getByRole('button', { name: 'Enviar otra solicitud' }).click();
    await expect(page.getByLabel('Nombre')).toBeFocused();
    await expect(page.getByLabel('Nombre')).toHaveValue('');
  });

  test('el código de descuento, opcional, va en el email y a la app', async ({ page }) => {
    const sent = await mockSend(page, 200, 200);
    await fillForm(page);
    await page.getByLabel('Código de descuento').fill(' insta10 ');
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('[data-done]')).toBeVisible();
    expect(sent.email['Código de descuento']).toBe('INSTA10');
    expect(sent.app.p_discount_code).toBe('INSTA10');
  });

  test('comprueba el código al escribirlo: buscando, válido o no válido', async ({ page }) => {
    const asked: string[] = [];
    await page.route('https://supabase.test/**/check_discount_code', async (route) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() !== 'POST') return route.fulfill({ headers });
      const { p_code } = route.request().postDataJSON();
      asked.push(p_code);
      await new Promise((r) => setTimeout(r, 400));
      if (p_code === 'ERROR') return route.fulfill({ status: 500, json: {}, headers });
      await route.fulfill({ json: p_code === 'NAVIDAD10', headers }).catch(() => {}); // cancelada al seguir escribiendo
    });
    const input = page.getByLabel('Código de descuento');
    const box = page.locator('[data-code]');
    const error = page.locator('[data-error-for="codigo"]');
    await input.pressSequentially('navidad10', { delay: 30 });
    await expect(box.locator('.code__checking')).toBeVisible();
    await expect(box.locator('.code__ok')).toBeVisible();
    await expect(box.locator('.code__checking')).toBeHidden();
    await expect(error).toBeEmpty();
    expect(asked).toEqual(['NAVIDAD10']); // una sola consulta, al dejar de escribir

    await input.fill('viejo');
    await expect(box.locator('.code__ok')).toBeHidden();
    await expect(box.locator('.code__bad')).toBeVisible();
    await expect(error).toHaveText('Código no válido o caducado.');
    // Si no se puede comprobar, o se borra, no dice nada.
    await input.fill('error');
    await expect(box).toHaveAttribute('data-state', '', { timeout: 5000 });
    await expect(error).toBeEmpty();
    await input.fill('viejo');
    await input.fill('');
    await expect(box).toHaveAttribute('data-state', '');
  });

  test('basta con que funcione un canal; si fallan los dos, lo dice y conserva lo escrito', async ({ page }) => {
    await mockSend(page, 500, 500);
    await fillForm(page);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('[data-status]')).toContainText('No se ha podido enviar');
    await expect(page.getByLabel('Nombre')).toHaveValue('Ana Ruiz');
    await page.unrouteAll();
    await mockSend(page, 500, 200);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('[data-done]')).toBeVisible();
  });

  test('el muro no tapa ningún campo al ratón', async ({ page }) => {
    await expect(page.locator('[data-form]')).toHaveClass(/is-in/);
    for (const id of ['nombre', 'email', 'servicio', 'mensaje', 'codigo', 'privacidad']) await page.locator(`#f-${id}`).click({ trial: true });
    await page.locator('label[for="f-privacidad"]').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#f-privacidad')).toBeChecked();
  });

  test('WhatsApp abre el chat con el mensaje escrito y las páginas legales existen', async ({ page, request }) => {
    const href = await page.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
    const url = new URL(href!);
    expect(url.origin + url.pathname).toBe('https://wa.me/34678494955');
    expect(url.searchParams.get('text')).toBe('¡Hola! Quería pedir más información para mi proyecto.');
    await expect(page.locator('.footer').getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/company/cloakstudios/');
    await expect(page.locator('.footer').getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/cloak_studios/');
    for (const name of ['Aviso legal', 'Privacidad']) {
      const link = await page.locator('.footer').getByRole('link', { name }).getAttribute('href');
      expect((await request.get(link!)).status()).toBe(200);
    }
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

  test('en vertical el pie también es de roca; en ancho sigue el muro de Contacto', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#contacto');
    const rock = page.locator('.footer [data-wall]');
    await expect(rock).toHaveClass(/has-stone/);
    await expect(rock.locator('canvas')).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(rock).toBeHidden();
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

  test('la piedra sigue al ratón; con movimiento reducido se queda quieta', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // Una franja del corte sin texto, donde se cruzan la piedra y la sala.
    const look = async (x: number, y: number) => {
      await page.mouse.move(x, y);
      await page.waitForTimeout(2500);
      return page.screenshot({ clip: { x: 640, y: 560, width: 80, height: 200 } });
    };
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto('about:blank');
      await page.goto('./#contacto');
      await expect(page.locator('#contacto [data-wall]')).toHaveClass(/has-stone/);
      if (reducedMotion !== 'reduce') await expect(page.locator('[data-form]')).toHaveClass(/is-in/);
      const left = await look(20, 450);
      const right = await look(1420, 450);
      expect(left.equals(right)).toBe(reducedMotion === 'reduce');
    }
  });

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
    await expect(page).toHaveURL('/paginas-web/');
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
