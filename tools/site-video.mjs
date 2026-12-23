// Graba las maquetas (cLoakStudiosApp/MaquetaHamburgueseria y MaquietaGym) para las pantallas 3D:
// un bucle corto y mudo por dispositivo, más su primer fotograma como imagen fija.
// Uso: node tools/site-video.mjs <burger|gym> [url]. Necesita ffmpeg.
import { chromium } from '@playwright/test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encode, FPS, frameFile, SHOTS } from './clip.mjs';

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Guion de cada maqueta: [segundos, intro, scroll] por tramos; entre dos puntos se interpola con suavizado. */
async function burgerScript(page) {
  const m = await page.evaluate(() => {
    const top = (el) => el.getBoundingClientRect().top + scrollY;
    const flat = document.documentElement.classList.contains('flat');
    const H = document.querySelector('#stage').clientHeight;
    const carta = top(document.querySelector('#carta'));
    const items = [...document.querySelectorAll('.item')].slice(0, 3);
    return {
      story: document.querySelector('#story').offsetHeight - H,
      // En escritorio cada hamburguesa dura 0,9 pantallas de scroll; en móvil la carta es una lista.
      menu: items.map((el, i) => (flat ? top(el) + el.offsetHeight / 2 - H / 2 : carta + H * 0.9 * (i + 0.12))),
    };
  });
  const keys = [[0, 1.76, 0], [2.5, 4.24, 0], [3, 4.24, 0], [6.4, 4.24, m.story * 0.47], [7.3, 4.24, m.story * 0.47], [10.4, 4.24, m.story * 0.95], [11.1, 4.24, m.story * 0.95]];
  let t = 11.1;
  for (const y of m.menu) keys.push([(t += 1.1), 4.24, y], [(t += 0.7), 4.24, y]);
  return keys;
}

async function gymScript(page) {
  const m = await page.evaluate(() => {
    const track = document.querySelector('#track');
    const top = (id) => {
      const el = document.getElementById(id);
      return el.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(el).scrollMarginTop);
    };
    return { reel: track.offsetHeight - innerHeight, sections: ['entrenamiento', 'zonas', 'tarifas'].map(top) };
  });
  const keys = [[0, 0, 0]];
  let t = 0;
  const stop = (move, hold, y) => keys.push([(t += move), 0, y], [(t += hold), 0, y]);
  stop(0.01, 1, 0);
  // Las escenas del recorrido, en segundos de sus 9,8, con su duración (js/escenas.js de la maqueta).
  for (const [move, hold, s] of [[3.4, 1.2, 5.1], [1.7, 1.2, 7.2], [1.5, 0.8, 8.65], [1, 0.8, 9.8]]) stop(move, hold, (m.reel * s) / 9.8);
  for (const y of m.sections) stop(1.1, 0.9, y);
  return keys;
}

const SITES = {
  burger: {
    url: 'https://cloakstudiosapp.github.io/MaquetaHamburgueseria/',
    bg: '#110e09',
    script: burgerScript,
    async ready(page) {
      // Todos los clips de la maqueta decodificados y la pantalla de carga fuera.
      await page.waitForFunction(() => window.__state?.().done.every(Boolean) && window.__state().introDone && !document.querySelector('#carga'), null, { timeout: 180_000 });
      const s = await page.evaluate(() => window.__state());
      if (!s.A || !s.B || !s.C) throw new Error('La maqueta no ha podido decodificar sus vídeos');
    },
    async frame(r) {
      window.__REC = r;
      scrollTo({ top: r.scroll, behavior: 'instant' });
      const raf = () => new Promise((f) => requestAnimationFrame(f));
      await raf();
      await raf();
      for (let n = 0; n < 60 && !window.__exact(); n++) await raf();
    },
  },
  gym: {
    url: 'https://cloakstudiosapp.github.io/MaquietaGym/',
    bg: '#150b04',
    script: gymScript,
    // Sin el ajuste a la escena más cercana, que movería el scroll entre dos fotogramas.
    init: () => addEventListener('scrollend', (e) => e.stopImmediatePropagation(), true),
    ready: (page) => page.waitForSelector('#film.completo', { state: 'attached', timeout: 180_000 }),
    async frame(r) {
      scrollTo({ top: r.scroll, behavior: 'instant' });
      const raf = () => new Promise((f) => requestAnimationFrame(f));
      await raf();
      dispatchEvent(new Event('salto')); // el recorrido salta al punto exacto, sin inercia
      for (let n = 0; n < 5; n++) await raf(); // y decodifica sus fotogramas
    },
  },
};
const id = process.argv[2];
const site = SITES[id];
if (!site) throw new Error(`Indica qué maqueta grabar: ${Object.keys(SITES).join(' o ')}`);
const url = process.argv[3] ?? site.url;

function at(keys, t) {
  const i = Math.max(1, keys.findIndex((k) => k[0] >= t));
  const [a, b] = [keys[i - 1], keys[i]];
  const k = (t - a[0]) / (b[0] - a[0]);
  // La caída de los ingredientes va a su velocidad; el scroll, suavizado.
  return { intro: a[1] + (b[1] - a[1]) * k, scroll: Math.round(a[2] + (b[2] - a[2]) * ease(k)) };
}

const tmp = await mkdtemp(path.join(tmpdir(), 'site-'));
const browser = await chromium.launch();
try {
  await Promise.all(SHOTS.map(async (shot) => {
    const { kind, view, dpr } = shot;
    const name = `${id}-${kind}`;
    const dir = path.join(tmp, name);
    await mkdir(dir);
    const page = await browser.newPage({ viewport: view, deviceScaleFactor: dpr });
    if (site.init) await page.addInitScript(site.init);
    await page.goto(url);
    await site.ready(page);
    const keys = await site.script(page);
    const frames = Math.floor(keys.at(-1)[0] * FPS);
    for (let i = 0; i < frames; i++) {
      await page.evaluate(site.frame, at(keys, i / FPS));
      await page.screenshot({ path: frameFile(dir, i), type: 'jpeg', quality: 95 });
    }
    await encode({ ...shot, name, dir, frames, bg: site.bg });
  }));
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
