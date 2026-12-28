import { expect, type Page, test } from '@playwright/test';
import { expectNoOverflow, heightFor, trackErrors, WIDTHS } from './helpers';

/** Con WebGL por software los fotogramas son lentos: margen amplio para lo que depende de ellos. */
const SLOW = { timeout: 15_000 };
const progress = (page: Page, p: number) =>
  page.evaluate((p) => scrollTo(0, Math.round(p * document.getElementById('servicios')!.offsetTop)), p);

test.describe('portada', () => {
  for (const w of WIDTHS) {
    test(`se compone sin desbordes a ${w}px`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width: w, height: heightFor(w) });
      await page.goto('./');
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.hero__sub')).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Sonido ambiente' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Menú' })).toBeVisible({ visible: w < 768 });
      await expect(page.getByRole('link', { name: 'Pide tu proyecto' })).toBeInViewport({ ratio: 1 });
      // La invitación a bajar, abajo en el centro y sin tocar los botones.
      const hint = page.getByRole('link', { name: 'Scroll para ver más' });
      await expect(hint).toBeInViewport({ ratio: 1 });
      const [box, cta] = [(await hint.boundingBox())!, (await page.locator('.hero__actions').boundingBox())!];
      expect(Math.abs(box.x + box.width / 2 - w / 2)).toBeLessThan(2);
      expect(box.y).toBeGreaterThanOrEqual(cta.y + cta.height);
      await expectNoOverflow(page);
      expect(errors).toEqual([]);
    });
  }

  for (const [width, height] of [[320, 568], [360, 640], [360, 800], [390, 664], [390, 844], [430, 800], [430, 932], [600, 960]]) {
    test(`en móvil (${width}×${height}) los botones van abajo, entre la puerta y el borde`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('./');
      const m = await page.evaluate(() => {
        const img = document.querySelector('[data-hero-poster]')!;
        const y = parseFloat(getComputedStyle(img).objectPosition.split(' ')[1]);
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        // La puerta en su momento más grande del vídeo (tools/hero-video.mjs)
        const door = [0.437, 0.767].map((k) => y + k * Math.max(innerWidth * (1568 / 720), innerHeight));
        return { door, text: box('.hero__sub').bottom, top: box('.hero__actions').top, bottom: box('.hero__actions').bottom };
      });
      expect(m.text).toBeLessThan(m.door[0] - 12);
      expect(m.top).toBeGreaterThan(m.door[1] + 16);
      expect(m.bottom).toBeLessThanOrEqual(height);
    });
  }

  test('al girar la pantalla cambian la imagen y el vídeo, y el texto no queda sobre la puerta', async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('./');
    const video = page.locator('[data-hero-video]');
    const src = () => video.evaluate((v: HTMLVideoElement) => v.currentSrc);
    await expect(video).toHaveClass(/is-on/, SLOW);
    await expect(page.locator('html')).toHaveClass(/has-bridge/, { timeout: 20_000 });
    expect(await src()).toContain('/hero.mp4');
    for (const [width, height, file] of [[390, 844, '/hero-vertical.mp4'], [844, 390, '/hero.mp4']] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(src, SLOW).toContain(file);
      await expect(video).toHaveClass(/is-on/, SLOW);
    }
    // El paso a Servicios sigue funcionando con las texturas cambiadas.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(src, SLOW).toContain('/hero-vertical.mp4');
    await progress(page, 0.5);
    await expect(page.locator('html')).toHaveClass(/(^|\s)bridge/, SLOW);
    await progress(page, 0);
    await expect(page.locator('[data-hero-media]')).toHaveCSS('opacity', '1', SLOW);
    expect(errors).toEqual([]);
  });

  test('cada frase del titular va en una línea, sin llegar a la puerta', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height, door] of [[1892, 939, 833], [1440, 900, 612], [1280, 720, 550], [1024, 600, 440], [1100, 735, 502], [1024, 1024, 547], [390, 800, 390]]) {
      await page.setViewportSize({ width, height });
      const lines = await page.locator('h1 span').evaluateAll((els) => els.map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return { right: r.getBoundingClientRect().right, rows: r.getClientRects().length };
      }));
      for (const l of lines) {
        expect(l.rows).toBe(1);
        expect(l.right).toBeLessThan(door);
      }
    }
  });

  test('el sonido solo pone «On» cuando suena, y arranca con un clic en el botón o en la página', async ({ playwright, baseURL }) => {
    // Como en un navegador normal: sin un gesto no se puede reproducir audio.
    const browser = await playwright.chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
    for (const target of ['[data-sound]', 'h1']) {
      const page = await (await browser.newContext({ baseURL })).newPage();
      await page.goto('./');
      const btn = page.locator('[data-sound]');
      await page.waitForTimeout(800);
      await expect(btn).toHaveAttribute('aria-pressed', 'false');
      await page.locator(target).click();
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect(btn.locator('[data-sound-state]')).toHaveText('On');
      await page.waitForTimeout(500);
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'false');
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
    }
    await browser.close();
  });

  test('el sonido apagado se recuerda 24 horas', async ({ playwright, baseURL }) => {
    const browser = await playwright.chromium.launch({ args: ['--autoplay-policy=document-user-activation-required'] });
    const page = await (await browser.newContext({ baseURL })).newPage();
    const btn = page.locator('[data-sound]');
    await page.goto('./');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    // Apagado hace poco: un clic en la página no lo enciende.
    await page.reload();
    await page.locator('h1').click();
    await page.waitForTimeout(800);
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    // Pasadas 24 horas, vuelve a encenderse con el primer gesto.
    await page.evaluate(() => localStorage.setItem('sound', `off:${Date.now() - 25 * 60 * 60 * 1000}`));
    await page.reload();
    await page.locator('h1').click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('sound'))).toBeNull();
    await browser.close();
  });

  test('el menú está en la portada y no hay lámpara en ninguna sección', async ({ page }) => {
    await page.goto('./');
    const nav = page.getByRole('navigation', { name: 'Secciones' });
    await expect(page.getByRole('link', { name: 'cLoak Studios, ir al inicio' })).toBeVisible();
    for (const name of ['Inicio', 'Servicios', 'Proceso', 'Contacto']) await expect(nav.getByRole('link', { name })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Luz de la página' })).toHaveCount(0);
  });

  for (const [name, width, height, kind] of [['portátil', 1440, 900, 'pc'], ['móvil', 390, 800, 'ph']] as const) {
    test(`al pasar a Servicios el vídeo se aleja hasta la pantalla del ${name}, y vuelve`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width, height });
      await page.goto('./');
      const html = page.locator('html');
      const media = page.locator('[data-hero-media]');
      await expect(html).toHaveClass(/has-bridge/, { timeout: 20_000 });
      await expect(page.locator('[data-device]')).toHaveAttribute('data-kind', kind);
      await expect(media).toHaveCSS('opacity', '1');
      await progress(page, 0.5);
      // A medio camino dibuja la escena 3D, por debajo del contenido.
      await expect(html).toHaveClass(/(^|\s)bridge/, SLOW);
      await expect(media).toHaveCSS('opacity', '0', SLOW);
      await expect(page.locator('canvas.stage')).toHaveCSS('z-index', '0');
      await progress(page, 1);
      await expect(html).not.toHaveClass(/(^|\s)bridge/, SLOW);
      await expect(page.locator('[data-svc-body]')).toHaveCSS('opacity', '1', SLOW);
      await progress(page, 0);
      await expect(html).not.toHaveClass(/(^|\s)bridge/, SLOW);
      await expect(media).toHaveCSS('opacity', '1', SLOW);
      await expect(page.locator('[data-hero-copy]')).toHaveCSS('opacity', '1', SLOW);
      expect(errors).toEqual([]);
    });
  }

  for (const [name, width, height, from, to] of [['móvil', 1440, 900, 'pc', 'ph'], ['portátil', 390, 800, 'ph', 'pc']] as const) {
    test(`con el ${name} elegido a ${width}px se vuelve a la portada por su pantalla, sin cambiar de dispositivo`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.setViewportSize({ width, height });
      await page.goto('./');
      const html = page.locator('html');
      const device = page.locator('[data-device]');
      await expect(html).toHaveClass(/has-bridge/, { timeout: 20_000 });
      await progress(page, 1);
      await expect(device).toHaveAttribute('data-kind', from);
      await page.getByRole('switch', { name: 'Ver en móvil' }).click();
      await expect(device).toHaveAttribute('data-kind', to);
      await page.waitForTimeout(1500);
      for (const p of [0.8, 0.4]) {
        await progress(page, p);
        await expect(html).toHaveClass(/(^|\s)bridge/, SLOW);
        await expect(device).toHaveAttribute('data-kind', to);
      }
      await progress(page, 0);
      await expect(html).not.toHaveClass(/(^|\s)bridge/, SLOW);
      await expect(device).toHaveAttribute('data-kind', to);
      await expect(page.locator('[data-hero-media]')).toHaveCSS('opacity', '1', SLOW);
      expect(errors).toEqual([]);
    });
  }

  test('«Scroll para ver más» baja a Servicios', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: 'Scroll para ver más' }).click();
    await expect(page.locator('[data-svc-pin]')).toBeInViewport({ ratio: 0.95, timeout: 20_000 });
  });

  test('el vídeo se para fuera de la portada', async ({ page }) => {
    await page.goto('./');
    const paused = () => page.locator('[data-hero-video]').evaluate((v: HTMLVideoElement) => v.paused);
    await expect.poll(paused).toBe(false);
    await page.evaluate(() => document.getElementById('contacto')!.scrollIntoView());
    await expect.poll(paused).toBe(true);
  });

  test('la cabecera lleva el logo en lugar del texto, sin línea de separación', async ({ page }) => {
    await page.goto('./#servicios');
    const header = page.locator('[data-header]');
    await expect(header).toHaveClass(/is-stuck/);
    await expect(header.getByRole('link', { name: 'cLoak Studios, ir al inicio' })).toHaveText('');
    expect(await header.evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe('0px');
    // El mismo fondo en toda la web.
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(5, 5, 5)');
  });

  test('el 3D arranca con WebGL y el canvas es decorativo', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await expect(page.locator('html')).toHaveClass(/gl-on/, { timeout: 15_000 });
    const canvas = page.locator('canvas.stage');
    await expect(canvas).toHaveAttribute('aria-hidden', 'true');
    expect(await canvas.evaluate((c) => getComputedStyle(c).pointerEvents)).toBe('none');
    expect(await page.locator('canvas.stage').count()).toBe(1);
    expect(errors).toEqual([]);
  });

  test('con movimiento reducido no hay vídeo ni 3D y queda la imagen', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto('./');
    await expect(page.locator('html')).not.toHaveClass(/gl-pending|motion/);
    await expect(page.locator('[data-hero-poster]')).toBeVisible();
    await expect(page.locator('canvas.stage')).toBeHidden();
    await page.waitForTimeout(800);
    expect(requests.some((u) => /three\..*\.js|\.glb|\.mp4/.test(u)), 'no se descargan ni el 3D ni el vídeo').toBe(false);
  });

  test('sin WebGL la página funciona con la imagen de respaldo', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl/.test(type)) return null;
        return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof orig;
    });
    await page.goto('./');
    await expect(page.locator('html')).not.toHaveClass(/gl-pending/, { timeout: 15_000 });
    await expect(page.locator('[data-hero-poster]')).toBeVisible();
    await expect(page.locator('h1')).toBeVisible();
  });

  test('sin JavaScript el contenido y la navegación siguen disponibles', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('./');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Servicios' })).toBeVisible();
    await expect(page.locator('[data-hero-poster]')).toBeVisible();
    await ctx.close();
  });
});
