// Graba el portfolio de ejemplo de «Tu portfolio personal en tarjetas de negocio» (un único HTML) para las pantallas 3D:
// el retrato que sigue al puntero, sus gestos y un paseo por la página.
// Uso: node tools/portfolio-video.mjs <living-portrait-hero.html>. Necesita ffmpeg y conexión (las imágenes son remotas).
import { chromium } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { encode, FPS, frameFile, SHOTS } from './clip.mjs';

if (!process.argv[2]) throw new Error('Falta el HTML del portfolio');
const html = await readFile(process.argv[2], 'utf8');
const ORIGIN = 'http://portfolio.localhost/';
const BG = '#0c0c0c';
const MS = 1000 / FPS;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Puntos por los que pasa el puntero, en px de la ventana de cada dispositivo. */
const SPOTS = {
  pc: { rest: [430, 560], left: [215, 300], right: [1060, 250], nose: [640, 386], cheek: [742, 405], pull: [905, 330], button: [1098, 655] },
  ph: { rest: [110, 640], left: [30, 330], right: [365, 250], nose: [195, 420], cheek: [259, 432], pull: [345, 385], button: [306, 758] },
};

/** El mismo azar en cada grabación: el parpadeo no cambia de una a otra. */
const seed = () => {
  let s = 7;
  Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};

/** Puntero dibujado: flecha en PC; en móvil, la huella del dedo solo mientras toca. */
function addPointer(kind) {
  const el = document.createElement('div');
  el.id = 'puntero';
  el.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none';
  el.innerHTML = kind === 'pc'
    ? '<svg width="30" height="30" viewBox="0 0 24 24" style="display:block"><path d="M4 2v17l4.6-4.2 2.9 6.6 2.9-1.3-2.9-6.4H18z" fill="#fff" stroke="#111" stroke-width="1.4"/></svg>'
    : '<i style="display:block;width:44px;height:44px;margin:-22px;border-radius:50%;background:#ffffff40;border:2px solid #ffffffb0"></i>';
  document.body.append(el);
}

/** Los GIF van a su propio ritmo: se cambian por lienzos que `paintGifs(n)` lleva al fotograma `n` del vídeo. */
function swapGifs([w, h]) {
  const views = [...document.querySelectorAll('img[src$=".gif"]')].map((img) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [w, h];
    c.style.cssText = 'display:block;width:100%;height:100%';
    c.dataset.src = `/gif/${img.src.split('/').pop()}`;
    img.replaceWith(c);
    return c;
  });
  window.paintGifs = (n) => Promise.all(views.map(async (v) => {
    const r = v.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return;
    const img = new Image();
    img.src = `${v.dataset.src}/${n}`;
    await img.decode();
    v.getContext('2d').drawImage(img, 0, 0);
  }));
}

async function record(page, kind, dir) {
  const spots = SPOTS[kind];
  const at = [...spots.rest];
  let n = 0;
  let touch = 0;
  const step = async () => {
    await page.clock.runFor(MS);
    await page.evaluate(async ([dt, i, x, y, o]) => {
      // Transiciones CSS, al paso del vídeo.
      for (const a of document.getAnimations()) {
        const end = a.effect.getComputedTiming().endTime;
        const now = (a.currentTime ?? 0) + (a.playState === 'paused' ? dt : 0);
        if (now >= end) a.finish();
        else { a.pause(); a.currentTime = now; }
      }
      const el = document.getElementById('puntero');
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.opacity = o;
      await window.paintGifs(i);
    }, [MS, n, ...at, kind === 'pc' ? 1 : touch]);
    await page.screenshot({ path: frameFile(dir, n++), type: 'jpeg', quality: 95 });
  };
  const wait = async (s) => { for (let i = 0; i < Math.round(s * FPS); i++) await step(); };
  const move = async (to, s) => {
    const from = [...at];
    const steps = Math.round(s * FPS);
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps);
      at[0] = from[0] + (to[0] - from[0]) * k;
      at[1] = from[1] + (to[1] - from[1]) * k;
      await page.mouse.move(...at);
      await step();
    }
  };
  const scroll = async (y, s) => {
    const from = await page.evaluate(() => scrollY);
    for (let i = 1, k = Math.round(s * FPS); i <= k; i++) {
      await page.evaluate((v) => scrollTo({ top: v, behavior: 'instant' }), from + (y - from) * ease(i / k));
      await step();
    }
  };

  // La mirada sigue al puntero; bizquea con la nariz y se deja estirar el moflete.
  await wait(0.7);
  await move(spots.left, 0.6);
  await wait(0.2);
  await move(spots.right, 0.9);
  await wait(0.2);
  await move(spots.nose, 0.6);
  await wait(0.7);
  await move(spots.cheek, 0.3);
  touch = 1;
  await page.mouse.down();
  await wait(0.15);
  await move(spots.pull, 0.6);
  await wait(0.35);
  await page.mouse.up();
  touch = 0;
  await wait(1);
  await move(spots.button, 0.6);
  await wait(0.9);
  // Paseo por el resto de la página.
  const y = await page.evaluate(() => {
    const top = (id) => document.getElementById(id).getBoundingClientRect().top + scrollY;
    const H = innerHeight;
    const works = document.getElementById('marqueeSection');
    const about = document.getElementById('about');
    return [
      top('marqueeSection') + works.offsetHeight / 2 - H / 2 + 30,
      top('about') + about.offsetHeight / 2 - H / 2,
      top('services') + 60,
      document.getElementById('projectCards').getBoundingClientRect().top + scrollY - 60,
    ];
  });
  for (const [i, hold] of [1.1, 0.7, 0.7, 0.9].entries()) {
    await scroll(y[i], 1.3);
    await wait(hold);
  }
  return n;
}

const run = promisify(execFile);
const TILE = [588, 378]; // px de cada imagen del carrusel
/** Baja los GIF (casi 200 MB: el navegador no puede con todos a la vez) y saca de cada uno unos segundos en fotogramas sueltos. */
async function unpackGifs(dir) {
  const todo = [...new Set(html.match(/https:[^'"]+\.gif/g))];
  const count = new Map();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let url; (url = todo.pop()); ) {
      const name = url.split('/').pop();
      const out = path.join(dir, name);
      await mkdir(out);
      const file = path.join(out, 'original');
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} en ${url}`);
      await writeFile(file, Buffer.from(await res.arrayBuffer()));
      const [w, h] = TILE;
      await run('ffmpeg', ['-v', 'error', '-t', '6', '-i', file, '-vf', `fps=${FPS},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`, '-start_number', '0', '-q:v', '3', path.join(out, '%d.jpg')]);
      count.set(name, (await readdir(out)).length - 1);
    }
  }));
  return (name, n) => path.join(dir, name, `${n % count.get(name)}.jpg`);
}

const tmp = await mkdtemp(path.join(tmpdir(), 'portfolio-'));
const gifDir = path.join(tmp, 'gif');
await mkdir(gifDir);
const gif = await unpackGifs(gifDir);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  await Promise.all(SHOTS.map(async (shot) => {
    const { kind, view, dpr } = shot;
    const name = `portfolio-${kind}`;
    const dir = path.join(tmp, name);
    await mkdir(dir);
    const page = await browser.newPage({ viewport: view, deviceScaleFactor: dpr });
    page.setDefaultTimeout(120_000);
    await page.route(ORIGIN, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await page.route('**/*.gif', (r) => r.abort());
    await page.route(`${ORIGIN}gif/**`, (r) => {
      const [name, n] = r.request().url().split('/').slice(-2);
      return r.fulfill({ path: gif(name, Number(n)) });
    });
    await page.addInitScript(seed);
    await page.clock.install();
    await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.querySelectorAll('img[loading]').forEach((i) => { i.loading = 'eager'; }));
    await page.evaluate(swapGifs, TILE);
    await page.waitForLoadState('networkidle', { timeout: 120_000 }); // todas las caras del retrato
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(addPointer, kind);
    await page.mouse.move(...SPOTS[kind].rest); // se despierta antes de empezar
    await page.waitForTimeout(1500);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    const frames = await record(page, kind, dir);
    await encode({ ...shot, name, dir, frames, bg: BG });
  }));
} finally {
  await browser.close();
  await rm(tmp, { recursive: true, force: true });
}
