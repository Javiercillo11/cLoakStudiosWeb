// Graba la app de gestión (MiniAppFullStack) para las pantallas 3D de «Tu negocio en una app».
// Usa la app compilada tal cual, sin servidor: la API se simula aquí con datos inventados.
// Uso: node tools/app-video.mjs <frontend/dist/frontend/browser>
import { chromium } from '@playwright/test';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encode, FPS, frameFile, SHOTS } from './clip.mjs';

const DIST = process.argv[2] && path.resolve(process.argv[2]);
if (!DIST) throw new Error('Falta la carpeta de la app compilada');
await access(path.join(DIST, 'index.html'));
const ORIGIN = 'http://app.localhost';
const BG = '#ffffff'; // cabecera de la app en móvil

const person = (i, name, role, status = 'active') => ({
  _id: `u${i}`, name, role, status,
  email: `${name.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').split(' ').join('.')}@example.com`,
  phone: `600 000 ${String(100 + i * 37).padStart(3, '0')}`,
});
const people = () => [
  person(1, 'Laura Vidal', 'admin'), person(2, 'Carlos Romero', 'editor'), person(3, 'Nuria Campos', 'editor'),
  person(4, 'Diego Santos', 'viewer'), person(5, 'Elena Prieto', 'viewer', 'inactive'), person(6, 'Pablo Rey', 'viewer'),
  person(7, 'Irene Molina', 'editor'), person(8, 'Hugo Navarro', 'viewer', 'inactive'),
];

/** API en memoria con las mismas rutas que el servidor. */
async function mock(page) {
  const db = people();
  await page.route(`${ORIGIN}/**`, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (!pathname.startsWith('/api/')) {
      const file = path.join(DIST, pathname);
      return route.fulfill({ path: path.extname(pathname) ? file : path.join(DIST, 'index.html') });
    }
    const [, , area, id, action] = pathname.split('/');
    if (area === 'auth') return route.fulfill({ json: db[0] });
    if (req.method() === 'POST') {
      const { password: _, ...user } = req.postDataJSON();
      db.unshift({ _id: `u${db.length + 1}`, ...user });
      return route.fulfill({ json: db[0] });
    }
    const user = db.find((u) => u._id === id);
    if (action === 'status') Object.assign(user, req.postDataJSON());
    return route.fulfill({ json: user ?? db });
  });
}

/** Puntero dibujado: flecha en PC y huella del dedo en móvil. */
function addPointer(kind) {
  const el = document.createElement('div');
  el.id = 'puntero';
  el.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none;will-change:transform';
  el.innerHTML = kind === 'pc'
    ? '<svg width="26" height="26" viewBox="0 0 24 24" style="display:block"><path d="M4 2v17l4.6-4.2 2.9 6.6 2.9-1.3-2.9-6.4H18z" fill="#fff" stroke="#111" stroke-width="1.4"/></svg>'
    : '<i style="display:block;width:44px;height:44px;margin:-22px;border-radius:50%;background:#1f5fbf55;border:2px solid #1f5fbfa0"></i>';
  document.body.append(el);
}

/**
 * Graba fotograma a fotograma: el reloj de la página y sus animaciones avanzan justo 1/FPS por captura,
 * así que el ritmo del vídeo no depende de lo rápido que vaya el equipo.
 */
function recorder(page, kind, dir) {
  const ms = 1000 / FPS;
  let n = 0;
  const at = { x: 560, y: 380 };
  const point = (press = 0) =>
    page.evaluate(([x, y, p, k]) => {
      const el = document.getElementById('puntero');
      el.style.transform = `translate(${x}px, ${y}px) scale(${1 - 0.15 * p})`;
      el.style.opacity = k === 'pc' ? 1 : p;
    }, [at.x, at.y, press, kind]);
  const step = async () => {
    await page.clock.runFor(ms);
    await page.evaluate((dt) => {
      for (const a of document.getAnimations()) {
        const end = a.effect.getComputedTiming().endTime;
        const t = (a.currentTime ?? 0) + (a.playState === 'paused' ? dt : 0);
        if (t >= end) a.finish();
        else { a.pause(); a.currentTime = t; }
      }
    }, ms);
    await page.screenshot({ path: frameFile(dir, n++), type: 'jpeg', quality: 95 });
  };
  const wait = async (s) => { for (let i = 0; i < Math.round(s * FPS); i++) await step(); };
  const center = async (target) => {
    const b = await target.boundingBox();
    if (!b) throw new Error(`No se ve ${target}`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const ease = (t) => t * t * (3 - 2 * t);
  const move = async (target, s = 0.55) => {
    const to = await center(target);
    const from = { ...at };
    const steps = kind === 'pc' ? Math.round(s * FPS) : 1;
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps);
      Object.assign(at, { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
      await page.mouse.move(at.x, at.y);
      await point();
      await step();
    }
  };
  return {
    wait,
    point,
    get frames() { return n; },
    /** Lleva el puntero y pulsa. */
    async tap(target) {
      await move(target);
      for (const p of [0.5, 1, 1]) { await point(p); await step(); }
      await page.mouse.down();
      await page.mouse.up();
      for (const p of [0.6, 0.2, 0]) { await point(p); await step(); }
    },
    async type(text, every = 2) {
      for (const c of text) {
        await page.keyboard.type(c);
        await wait(every / FPS);
      }
    },
    async scroll(target, s = 0.6) {
      const dist = await target.evaluate((el) => el.getBoundingClientRect().top + el.offsetHeight / 2 - innerHeight * 0.55);
      if (Math.abs(dist) < 60) return;
      const box = await target.evaluateHandle((el) => {
        let p = el.parentElement;
        while (p && !(p.scrollHeight > p.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
        return p ?? document.scrollingElement;
      });
      const from = await box.evaluate((el) => el.scrollTop);
      for (let i = 1, k = Math.round(s * FPS); i <= k; i++) {
        await box.evaluate((el, y) => { el.scrollTop = y; }, from + dist * ease(i / k));
        await step();
      }
    },
  };
}

/** Lo que se ve: buscar, y dar de alta a alguien con su nivel de acceso. */
async function script(page, kind, r) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const search = page.getByRole('searchbox');
  await r.point();
  await r.wait(0.7);
  await r.tap(search);
  await r.type('nuria', 3);
  await r.wait(0.8);
  await search.fill('');
  await r.wait(0.4);
  await r.tap(page.getByRole('radio', { name: 'Inactivos' }).or(button('Inactivos')).first());
  await r.wait(0.8);
  await r.tap(page.getByRole('radio', { name: 'Todos' }).or(button('Todos')).first());
  await r.wait(0.3);
  await r.tap(page.getByRole('button', { name: 'Crear usuario' }));
  await r.wait(0.5);
  await r.tap(page.locator('#name'));
  await r.type('Marta Soler', 1);
  await r.tap(page.locator('#email'));
  await r.type('marta@example.com', 1);
  await r.tap(page.locator('#phone'));
  await r.type('600 000 482', 1);
  await r.scroll(page.locator('#password'));
  await r.tap(page.locator('#password'));
  await r.type('ejemplo-2026', 1);
  await r.scroll(page.locator('#role'));
  await r.tap(page.locator('#role'));
  await r.wait(0.4);
  await r.tap(page.getByRole('option', { name: 'Editor' }));
  await r.wait(0.4);
  const save = page.locator('button[type=submit]');
  await r.scroll(save, 0.4);
  await r.tap(save);
  await r.wait(1.6);
}

const tmp = await mkdtemp(path.join(tmpdir(), 'app-'));
const browser = await chromium.launch();
try {
  await Promise.all(SHOTS.map(async (shot) => {
    const { kind } = shot;
    // En el portátil, la app más de cerca que a 1280: el texto se lee en la pantalla 3D.
    const { view, dpr } = kind === 'pc' ? { view: { width: 1152, height: 648 }, dpr: 1280 / 1152 } : shot;
    const name = `app-${kind}`;
    const dir = path.join(tmp, name);
    await mkdir(dir);
    const page = await browser.newPage({ viewport: view, deviceScaleFactor: dpr, colorScheme: 'light', locale: 'es-ES' });
    page.setDefaultTimeout(15_000);
    await mock(page);
    await page.clock.install();
    await page.goto(`${ORIGIN}/users`);
    await page.getByText('Laura Vidal').first().waitFor({ state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState('networkidle');
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.evaluate(addPointer, kind);
    const r = recorder(page, kind, dir);
    try {
      await script(page, kind, r);
    } catch (e) {
      const shot = path.join(tmpdir(), `${name}-error.png`);
      await page.screenshot({ path: shot });
      throw new Error(`${name}, fotograma ${r.frames} (captura en ${shot}): ${e.message}`);
    }
    await encode({ ...shot, name, dir, frames: r.frames, bg: BG });
  }));
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
