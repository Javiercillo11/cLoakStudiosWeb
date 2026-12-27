import { expect, type Page } from '@playwright/test';

export const WIDTHS = [360, 390, 430, 768, 1024, 1280, 1440, 1920] as const;

/** Recoge errores de consola y de página; se comprueba al final de cada prueba. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    // El Supabase de las pruebas no existe: que no responda es lo esperado (la web sigue sin anuncio).
    if (m.type() === 'error' && !m.location().url.startsWith('https://supabase.test/')) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

export async function expectNoOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, 'sin scroll horizontal').toBeLessThanOrEqual(client);
}

export const heightFor = (w: number) => (w < 768 ? 800 : w < 1280 ? 1024 : 900);
