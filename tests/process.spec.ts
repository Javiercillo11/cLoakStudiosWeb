import { expect, test } from '@playwright/test';

test.describe('el proceso', () => {
  test('va entre Servicios y Contacto y cuenta los cuatro pasos', async ({ page }) => {
    await page.goto('./');
    expect(await page.locator('main > section').evaluateAll((s) => s.map((e) => e.id))).toEqual(['portada', 'servicios', 'proceso', 'contacto']);
    await expect(page.locator('#proceso h3')).toHaveText(['Idea', 'Diseño', 'Desarrollo', 'En marcha']);
  });

  test('al llegar, los pasos se entintan uno tras otro y se quedan todos', async ({ page }) => {
    await page.goto('./');
    const off = page.locator('.step.is-off');
    await expect(off).toHaveCount(4);
    await page.evaluate(() => document.getElementById('proceso')!.scrollIntoView());
    await expect(off).toHaveCount(0, { timeout: 20_000 });
  });

  for (const [w, h] of [[1440, 900], [1024, 640], [390, 800], [360, 640]]) {
    test(`cabe en una pantalla a ${w}x${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('./#proceso');
      expect(await page.locator('#proceso').evaluate((s) => (s as HTMLElement).offsetHeight)).toBe(h);
      // El título, sobre la roca; los pasos, en la sala. Se mira con el corte de respaldo en CSS.
      const bad = await page.evaluate(() => {
        const wall = document.querySelector<HTMLElement>('#proceso [data-wall]')!;
        const box = wall.getBoundingClientRect();
        const path = (sel: string) => {
          const n = getComputedStyle(wall.querySelector(sel)!).clipPath.match(/-?[\d.]+/g)!.map(Number);
          const p = new Path2D();
          for (let i = 0; i < n.length; i += 2) p.lineTo(box.left + (n[i] / 100) * box.width, box.top + (n[i + 1] / 100) * box.height);
          return p;
        };
        const ctx = document.createElement('canvas').getContext('2d')!;
        const [face, edge] = [path('.wall__face'), path('.wall__edge')];
        const check = (sel: string, ok: (x: number, y: number) => boolean) =>
          [...document.querySelectorAll(`#proceso ${sel}`)].filter((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return [...range.getClientRects()].some((r) => {
              // La caja de línea sobra por arriba y por abajo de las letras.
              const [t, b] = [r.top + r.height * 0.15, r.bottom - r.height * 0.15];
              return r.right > innerWidth || ![[r.left, t], [r.right, t], [r.left, b], [r.right, b]].every(([x, y]) => ok(x, y));
            });
          }).map((el) => el.textContent);
        return [
          ...check('h2', (x, y) => ctx.isPointInPath(face, x, y)),
          ...check('.proc__copy p', (x, y) => ctx.isPointInPath(face, x, y)),
          ...check('.step :is(h3, p)', (x, y) => !ctx.isPointInPath(edge, x, y)),
        ];
      });
      expect(bad).toEqual([]);
    });
  }

  test('con movimiento reducido los pasos están desde el principio', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./#proceso');
    await expect(page.locator('.step.is-off')).toHaveCount(0);
  });
});
