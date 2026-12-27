import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectNoOverflow, trackErrors } from './helpers';

const NAMES = ['Páginas web', 'Tu negocio en una app', 'Carta digital con QR', 'Tu portfolio personal en tarjetas de negocio', 'Placa NFC para reseñas'];
/** Lleva el scroll a la parada de un servicio, como haría la rueda. */
const pick = async (page: Page, name: string) => {
  await page.evaluate((i) => document.querySelectorAll('.svc__stop')[i].scrollIntoView({ behavior: 'instant' }), NAMES.indexOf(name));
  await expect(page.locator('.slide.is-active h3')).toHaveText(name);
};
/** Tras cambiar de servicio el interruptor tarda en colocarse; si se pulsa antes, Playwright lo reintenta moviendo la página. */
const still = async (toggle: Locator) => {
  let last = '';
  await expect(async () => {
    const now = JSON.stringify(await toggle.boundingBox());
    const same = now === last;
    last = now;
    expect(same).toBe(true);
  }).toPass({ intervals: [400], timeout: 15_000 });
};
const settled = (page: Page) => expect(page.locator('html')).not.toHaveClass(/is-(snapping|bridging)/, { timeout: 20_000 });

test.describe('servicios', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('./#servicios');
  });

  test('un gesto de scroll pasa de servicio en servicio, lo anuncia y al final sale a «El proceso»', async ({ page }) => {
    test.setTimeout(90_000); // con WebGL por software cada paso tarda
    const errors = trackErrors(page);
    const carousel = page.getByRole('group', { name: 'Servicios' });
    const title = carousel.locator('.slide.is-active h3');
    await expect(title).toHaveText(NAMES[0]);
    await page.mouse.move(300, 300);
    const step = async (dir: 1 | -1) => {
      await page.waitForTimeout(500); // gesto nuevo, ya sin el bloqueo del anterior
      await page.mouse.wheel(0, 120 * dir);
      await page.waitForTimeout(100);
      await settled(page);
    };
    for (const [i, name] of NAMES.entries()) {
      if (i === 0) continue;
      await step(1);
      await expect(title).toHaveText(name);
      await expect(carousel.locator('[data-live]')).toHaveText(`Servicio ${i + 1} de ${NAMES.length}: ${name}`);
    }
    await step(-1);
    await expect(title).toHaveText(NAMES[NAMES.length - 2]);
    await step(1);
    await step(1);
    await expect(page.locator('#proceso')).toBeInViewport({ ratio: 0.5 });
    expect(errors).toEqual([]);
  });

  test('el interruptor PC/móvil solo aparece cuando hay ambas vistas', async ({ page }) => {
    const carousel = page.getByRole('group', { name: 'Servicios' });
    const device = carousel.locator('[data-device]');
    const toggle = carousel.getByRole('switch', { name: 'Ver en móvil' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(device).toHaveAttribute('data-screen', 'gym-pc');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(device).toHaveAttribute('data-screen', 'gym-ph');
    await expect(carousel.locator('[data-live]')).toHaveText('Vista de móvil');

    // La preferencia se conserva al cambiar de servicio.
    await pick(page, 'Tu negocio en una app');
    await expect(device).toHaveAttribute('data-screen', 'app-ph');
    await still(toggle);
    await toggle.click();
    await expect(device).toHaveAttribute('data-screen', 'app-pc');

    // Carta y reseñas solo tienen vista de móvil.
    await pick(page, 'Carta digital con QR');
    await expect(toggle).toBeHidden();
    await expect(device).toHaveAttribute('data-screen', 'burger-ph');
    const demo = device.getByRole('link', { name: 'Abrir la web de ejemplo Lumbre & Miga en una pestaña nueva' });
    await expect(demo).toHaveAttribute('href', 'https://cloakstudiosapp.github.io/MaquetaHamburgueseria/');
  });

  test('al cambiar de servicio se invierten el texto y el dispositivo', async ({ page }) => {
    await page.setViewportSize({ width: 1360, height: 745 });
    await page.goto('about:blank');
    await page.goto('./#servicios');
    const title = page.locator('.slide.is-active h3');
    const x = async (l = title) => { const b = (await l.boundingBox())!; return b.x + b.width / 2; };
    const device = page.locator('[data-device]');
    expect(await x()).toBeLessThan(await x(device));
    await expect(title).toHaveCSS('color', 'rgb(250, 250, 250)');
    await pick(page, 'Tu negocio en una app');
    await expect(title).toHaveText('Tu negocio en una app');
    await expect(title).toHaveCSS('color', 'rgb(5, 5, 5)');
    expect(await x()).toBeGreaterThan(await x(device));
    await pick(page, 'Carta digital con QR');
    await expect(title).toHaveCSS('color', 'rgb(250, 250, 250)');
    expect(await x()).toBeLessThan(await x(device));
  });

  test('«Scroll para ver más» pasa a la pantalla siguiente, sin pisar el texto', async ({ page }) => {
    const more = page.locator('#servicios').getByRole('button', { name: 'Scroll para ver más' });
    await expect(more).toBeInViewport({ ratio: 1 });
    await settled(page);
    const [hint, cta] = [(await more.boundingBox())!, (await page.locator('.slide.is-active .slide__cta').boundingBox())!];
    expect(hint.y).toBeGreaterThanOrEqual(cta.y + cta.height);
    // Siempre abajo, en el centro
    expect(Math.abs(hint.x + hint.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2);
    await more.click();
    await expect(page.locator('.slide.is-active h3')).toHaveText(NAMES[1]);
  });

  test('se maneja con teclado', async ({ page }) => {
    const title = page.locator('.slide.is-active h3');
    await page.keyboard.press('ArrowDown');
    await expect(title).toHaveText(NAMES[1]);
    await settled(page);
    await page.keyboard.press('ArrowUp');
    await expect(title).toHaveText(NAMES[0]);
  });

  test('solo quedan el texto, el dispositivo y el interruptor PC/móvil, encima del dispositivo', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#servicios');
    const svc = page.locator('#servicios');
    await expect(svc.getByText('Proyecto de ejemplo')).toHaveCount(0);
    // Los únicos enlaces: el propio dispositivo, pedir presupuesto y más detalles.
    await expect(svc.getByRole('link')).toHaveCount(3);
    await expect(svc.locator('[data-count], [data-dot]')).toHaveCount(0);
    const toggle = (await svc.locator('[data-toggle]').boundingBox())!;
    const link = (await svc.locator('[data-device-link]').boundingBox())!;
    // Centrado sobre el dispositivo y sin que este lo tape.
    expect(Math.abs(toggle.x + toggle.width / 2 - link.x - link.width / 2)).toBeLessThan(40);
    expect(toggle.y + toggle.height).toBeLessThanOrEqual(link.y);
  });

  test('el dispositivo es el protagonista: grande, a la derecha del texto y con textos cortos', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#servicios');
    const device = (await page.locator('[data-device]').boundingBox())!;
    // Va en la mitad derecha, más abajo que el título, y ocupa al menos el 45 % del alto.
    const title = (await page.locator('.slide.is-active h3').boundingBox())!;
    expect(device.x).toBeGreaterThan(title.x + 300);
    expect(device.x + device.width / 2).toBeGreaterThan(900);
    expect(device.y + device.height / 2).toBeGreaterThan(title.y + title.height / 2);
    expect(device.height).toBeGreaterThan(900 * 0.45);
    for (const slide of await page.locator('[data-slide]').all()) {
      // El del portfolio es largo por decisión del cliente: va más pequeño (`slide--long`).
      const long = await slide.evaluate((el) => el.classList.contains('slide--long'));
      expect((await slide.locator('h3').innerText()).length).toBeLessThanOrEqual(long ? 44 : 22);
      expect((await slide.locator('.slide__text').innerText()).length).toBeLessThanOrEqual(70);
    }
    // El contenido fijo cabe en una pantalla.
    const section = (await page.locator('[data-svc-pin]').boundingBox())!;
    expect(section.height).toBeLessThanOrEqual(901);
  });

  test('el dispositivo 3D se gira arrastrando y con las flechas, sin cambiar de servicio', async ({ page }) => {
    const errors = trackErrors(page);
    const device = page.locator('[data-device]');
    await expect(device).toHaveClass(/is-live/, { timeout: 20_000 });
    const box = (await device.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, y + 30, { steps: 8 });
    await expect(device).toHaveClass(/is-dragging/);
    await page.mouse.up();
    await expect(device).not.toHaveClass(/is-dragging/);
    await expect(page.getByRole('heading', { name: 'Páginas web' })).toBeVisible();

    // Con el foco en el dispositivo las flechas lo giran: ni cambian de servicio ni de pantalla.
    await device.focus();
    const before = await page.evaluate(() => scrollY);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    await expect(page.getByRole('heading', { name: 'Páginas web' })).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBe(before);
    expect(errors).toEqual([]);
  });

  test('la maqueta se reproduce en la pantalla; pulsar abre la web y girar no', async ({ page, context }) => {
    const SITE = 'https://cloakstudiosapp.github.io/MaquietaGym/';
    await context.route(`${SITE}**`, (r) => r.fulfill({ contentType: 'text/html', body: 'maqueta' }));
    const clip = page.waitForRequest(/gym-pc\.mp4/, { timeout: 30_000 });
    await page.goto('about:blank');
    await page.goto('./#servicios');
    await clip;
    const device = page.locator('[data-device]');
    await expect(device).toHaveClass(/is-live/, { timeout: 20_000 });
    const link = device.getByRole('link');
    const box = (await link.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

    // Al pasar el ratón avisa de que se puede abrir; al girarlo se quita.
    const peek = link.getByText('Ver maqueta');
    await expect(peek).toHaveCSS('opacity', '0');
    await page.mouse.move(x, y);
    await expect(peek).toHaveCSS('opacity', '1');
    await page.mouse.down();
    await page.mouse.move(x + 120, y, { steps: 5 });
    await expect(peek).toHaveCSS('opacity', '0');
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(context.pages()).toHaveLength(1);

    const popup = context.waitForEvent('page');
    await page.mouse.click(x, y);
    expect((await popup).url()).toBe(SITE);

    // Los servicios sin web real no se pueden pulsar.
    await pick(page, 'Tu negocio en una app');
    await expect(link).toHaveCount(0);
  });

  test('al llegar desde la portada, el vídeo no empieza hasta que se abre el portátil', async ({ page }) => {
    await page.addInitScript(() => {
      const plays: boolean[] = ((window as any).plays = []);
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        // `nav-dark` llega con el blanco ya dentro, poco antes de abrirse.
        if (/gym-/.test(this.src)) plays.push(document.documentElement.classList.contains('nav-dark'));
        return play.call(this);
      };
    });
    await page.goto('about:blank');
    await page.goto('./');
    await expect(page.locator('[data-device]')).toHaveClass(/is-live/, { timeout: 20_000 });
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.evaluate(() => (window as any).plays.length), { timeout: 20_000 }).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).plays[0])).toBe(true);
  });

  test('carta y reseñas llevan su soporte de mesa junto al móvil; el resto, no', async ({ page }) => {
    const errors = trackErrors(page);
    const device = page.locator('[data-device]');
    await expect(device).toHaveClass(/is-live/, { timeout: 20_000 });
    await expect(device).toHaveAttribute('data-stand', '');
    for (const [name, stand] of [[NAMES[2], 'soporte-carta'], [NAMES[4], 'soporte-resenas']]) {
      const art = page.waitForResponse((r) => r.url().endsWith(`${stand}.webp`) && r.ok());
      await pick(page, name);
      await expect(device).toHaveAttribute('data-stand', stand);
      await art;
    }
    expect(errors).toEqual([]);
  });

  test('el portfolio tiene vista de PC y de móvil, las dos con la tarjeta por sus dos caras', async ({ page }) => {
    const errors = trackErrors(page);
    const device = page.locator('[data-device]');
    await expect(device).toHaveClass(/is-live/, { timeout: 20_000 });
    const faces = ['anverso', 'reverso'].map((f) => page.waitForResponse((r) => r.url().endsWith(`tarjeta-${f}.webp`) && r.ok()));
    await pick(page, NAMES[3]);
    await Promise.all(faces);
    await expect(device).toHaveAttribute('data-screen', 'portfolio-pc');
    await expect(device).toHaveAttribute('data-stand', 'tarjeta');
    await settled(page);
    await still(page.getByRole('switch', { name: 'Ver en móvil' }));
    await page.getByRole('switch', { name: 'Ver en móvil' }).click();
    await expect(device).toHaveAttribute('data-screen', 'portfolio-ph');
    await expect(device).toHaveAttribute('data-stand', 'tarjeta');

    // La tarjeta avisa de que se puede girar y, al pulsarla, enseña la otra cara.
    const card = page.getByRole('button', { name: 'Girar la tarjeta' });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(2500); // ya en su sitio
    const box = (await card.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await expect(card.getByText('Girar')).toHaveCSS('opacity', '1');
    // Con el ratón encima no se gira sola.
    const look = () => page.screenshot({ clip: { x: box.x + box.width * 0.55, y: box.y + box.height * 0.6, width: box.width * 0.35, height: box.height * 0.3 } });
    await page.waitForTimeout(3000);
    const front = await look();
    await page.mouse.click(x, y);
    await page.waitForTimeout(4000);
    expect((await look()).equals(front)).toBe(false);
    await expect(device).toHaveAttribute('data-screen', 'portfolio-ph');
    expect(errors).toEqual([]);
  });

  test('al pasar a «El proceso» el muro cambia de corte y solo entonces aparece el texto; al volver se deshace', async ({ page }) => {
    const errors = trackErrors(page);
    const html = page.locator('html');
    const grid = page.locator('.proc__list');
    await expect(html).toHaveClass(/has-room/, { timeout: 20_000 });
    await page.addStyleTag({ content: 'html { scroll-snap-type: none !important; }' });
    const to = (k: number) =>
      page.evaluate((v) => scrollTo({ top: document.getElementById('proceso')!.getBoundingClientRect().top + scrollY - innerHeight * (1 - v), behavior: 'instant' }), k);
    await to(0.5);
    await expect(html).toHaveClass(/sealing/, { timeout: 20_000 });
    await expect(grid).toHaveCSS('opacity', '0');
    await to(1);
    await expect(html).not.toHaveClass(/sealing/, { timeout: 20_000 });
    await expect(grid).toHaveCSS('opacity', '1');
    await to(0);
    await expect(html).not.toHaveClass(/sealing/, { timeout: 20_000 });
    await expect(page.locator('[data-svc-body]')).toHaveCSS('opacity', '1');
    expect(errors).toEqual([]);
  });

  test('«Pedir presupuesto» lleva al formulario con el servicio elegido', async ({ page }) => {
    await pick(page, 'Tu negocio en una app');
    await page.getByRole('link', { name: 'Pedir presupuesto: Tu negocio en una app' }).click();
    await expect(page.locator('#contacto')).toBeInViewport({ ratio: 0.5, timeout: 20_000 });
    await expect(page.getByLabel('Servicio', { exact: true })).toHaveValue('gestion');
  });

  test('en móvil cabe sin scroll horizontal y el gesto vertical sigue siendo scroll', async ({ browser }) => {
    test.setTimeout(90_000); // con WebGL por software cada paso tarda
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('./#servicios');
    const device = page.locator('[data-device]');
    expect(await device.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y');
    await pick(page, 'Tu negocio en una app');
    await expectNoOverflow(page);
    await ctx.close();
  });

  test('los dispositivos 3D se descargan después de cargar la portada, sin competir con ella', async ({ page }) => {
    await page.goto('about:blank');
    await page.goto('./');
    const timing = () =>
      page.evaluate(() => ({
        load: performance.getEntriesByType('navigation').map((n) => (n as PerformanceNavigationTiming).loadEventStart)[0],
        glb: performance.getEntriesByType('resource').filter((r) => /(laptop|phone)\.glb/.test(r.name)).map((r) => r.startTime),
      }));
    await expect.poll(async () => (await timing()).glb.length, { timeout: 15_000 }).toBe(2);
    const t = await timing();
    for (const start of t.glb) expect(start).toBeGreaterThanOrEqual(t.load);
  });

  test('la cabecera se adapta a lo que tiene detrás en cada sección', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    const btn = page.getByRole('button', { name: 'Sonido ambiente' });
    // En la portada el sonido va en negro y en el resto, en blanco.
    await expect(btn).toHaveCSS('background-color', 'rgb(5, 5, 5)');
    await page.goto('./#servicios');
    await page.reload();
    await expect(btn).toHaveCSS('background-color', 'rgb(255, 255, 255)', { timeout: 15_000 });
    // Con 3D el lado blanco es la sala.
    await expect(page.locator('html')).toHaveClass(/has-room/, { timeout: 20_000 });
    // El menú queda entero sobre el lado negro: el corte cruza la cabecera por el 67 %.
    const nav = (await page.getByRole('navigation', { name: 'Secciones' }).boundingBox())!;
    expect(nav.x + nav.width).toBeLessThan(1440 * 0.65);
    const link = page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Inicio' });
    // El proceso, partido al revés: el menú, sobre la sala; el sonido sigue en blanco.
    await page.evaluate(() => document.getElementById('proceso')!.scrollIntoView());
    await expect(link).toHaveCSS('color', 'rgb(106, 105, 104)', { timeout: 15_000 });
    await expect(btn).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    // Contacto, partido: el menú sobre el muro.
    await page.evaluate(() => document.getElementById('contacto')!.scrollIntoView());
    await expect(link).toHaveCSS('color', 'rgb(167, 166, 166)', { timeout: 15_000 });
    await expect(btn).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    // Sin ningún gesto aún no suena. El primer clic lo enciende; el segundo lo apaga y se recuerda.
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
  });

  test('en móvil el interruptor no se mueve al cambiar entre PC y móvil ni de servicio', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#servicios');
    await settled(page);
    const toggle = page.locator('[data-toggle]');
    const more = page.locator('#servicios').getByRole('button', { name: 'Scroll para ver más' });
    const y = async () => (await toggle.boundingBox())!.y;
    const first = await y();
    expect(first + (await toggle.boundingBox())!.height).toBeLessThanOrEqual((await more.boundingBox())!.y + 1);
    await toggle.click();
    await page.waitForTimeout(900);
    expect(await y()).toBeCloseTo(first, 0);
    await pick(page, NAMES[3]);
    await page.waitForTimeout(900);
    expect(await y()).toBeCloseTo(first, 0);
  });

  for (const [width, height] of [[360, 740], [390, 664], [390, 844], [768, 1024]]) {
    test(`en vertical (${width}×${height}) las ventajas caben sobre la roca y el pico está afilado`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await page.goto('./#servicios');
      await settled(page);
      for (const name of NAMES) {
        await pick(page, name);
        await expect(page.locator('.slide.is-active h3')).toHaveText(name);
        await expect(page.locator('.slide.is-active li').first()).toBeVisible();
        const m = await page.evaluate(() => {
          const n = [...getComputedStyle(document.querySelector('.svc__light')!).clipPath.matchAll(/(-?[\d.]+)(px|%)/g)].map((v) => Number(v[1]));
          const top = document.querySelector('.svc__light')!.getBoundingClientRect().top;
          const p = [0, 1, 2, 3].map((i) => [(n[i * 2] / 100) * innerWidth, n[i * 2 + 1] + top]);
          const cut = (x: number) => Math.min(...[0, 1, 2].map((i) => {
            const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0]);
            return t >= 0 && t <= 1 ? p[i][1] + t * (p[i + 1][1] - p[i][1]) : Infinity;
          }));
          let gap = Infinity;
          for (const el of document.querySelectorAll('.slide.is-active :is(h3, p, li)')) {
            const range = document.createRange();
            range.selectNodeContents(el);
            for (const r of range.getClientRects()) gap = Math.min(gap, cut(r.left) - r.bottom, cut(r.right) - r.bottom);
          }
          // Ángulo de cada diente
          const angle = (i: number) => {
            const [a, b] = [p[i - 1], p[i + 1]].map((q) => Math.atan2(q[1] - p[i][1], q[0] - p[i][0]));
            const d = (Math.abs(a - b) * 180) / Math.PI;
            return Math.min(d, 360 - d);
          };
          return { gap, angles: [angle(1), angle(2)] };
        });
        expect(m.gap, name).toBeGreaterThan(8);
        for (const a of m.angles) expect(a).toBeGreaterThan(20);
      }
    });
  }
});
