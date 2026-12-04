// Recorrido a baja calidad para decidir tramos y escenas antes del render definitivo.
// Junta los fotogramas de la vista rápida de Blender (chunks.sh animatic) y capturas de la web en tiempo real
// (media/recorrido/rt_NNN.jpg, p = NNN × 0,005) en una página que avanza con el scroll o se reproduce sola.
// Uso: node tools/prerender/animatic.mjs  →  media/recorrido/index.html (fuera de git)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = resolve(ROOT, 'media/recorrido');
mkdirSync(OUT, { recursive: true });
const { altitude, cloudWhite, loopFog, CHUNKS } = await import('../../src/world/journey.ts');

const frames = [];
for (const [chunk, dir, label] of [['cima', 'frames-animatic', 'Tramo 1 · Blender'], ['ladera', 'ladera-animatic', 'Tramo 2 · Blender'], ['valle', 'valle-animatic', 'Tramo 3 · Blender']]) {
  const cam = JSON.parse(readFileSync(resolve(ROOT, `media/prerender/${chunk}.json`), 'utf8'));
  const src = resolve(ROOT, 'media/prerender', dir);
  if (!existsSync(src)) continue;
  for (const f of readdirSync(src).sort()) {
    const m = /^f(\d{4})\.png$/.exec(f);
    if (!m) continue;
    const name = `${chunk}_${m[1]}.jpg`;
    if (!existsSync(resolve(OUT, name))) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', resolve(src, f), '-q:v', '4', resolve(OUT, name)]);
    frames.push({ p: cam.samples[Number(m[1])].p, src: name, label });
  }
}
const end = CHUNKS[CHUNKS.length - 1].to;
for (const f of readdirSync(OUT).sort()) {
  const m = /^rt_(\d{3})\.jpg$/.exec(f);
  if (m && Number(m[1]) * 0.005 >= end) frames.push({ p: Number(m[1]) * 0.005, src: f, label: 'Tiempo real' });
}
frames.sort((a, b) => a.p - b.p);
for (const f of frames) Object.assign(f, { alt: Math.round(altitude(f.p) / 10) * 10, white: Math.max(cloudWhite(f.p), loopFog(f.p)) });

const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Recorrido · baja calidad</title>
<style>
  html, body { margin: 0; background: #f2f4f6; color: #252a32; font: 12px/1.5 ui-monospace, Consolas, monospace; }
  #track { height: 1400vh; }
  #stage { position: fixed; inset: 0; display: grid; place-items: center; }
  img { width: min(100vw, 177.8vh); aspect-ratio: 16 / 9; object-fit: cover; display: block; background: #ccc; }
  #fog { position: fixed; inset: 0; background: #f2f4f6; pointer-events: none; }
  #info { position: fixed; left: 16px; top: 14px; padding: 8px 12px; background: rgba(255,255,255,.8); border-radius: 4px; white-space: pre; }
  #pct { position: fixed; left: 50%; top: 10px; transform: translateX(-50%); padding: 4px 16px; background: rgba(255,255,255,.85); border-radius: 4px; font-size: 34px; font-variant-numeric: tabular-nums; letter-spacing: .02em; }
  #bar { position: fixed; left: 0; right: 0; bottom: 0; height: 44px; background: rgba(255,255,255,.85); cursor: pointer; }
  #bar em { position: absolute; bottom: 0; width: 1px; height: 8px; background: #252a32; font-style: normal; }
  #bar em.big { height: 14px; }
  #bar em::after { content: attr(data-t); position: absolute; bottom: 14px; left: 3px; font-size: 10px; }
  #bar i { position: absolute; top: 0; bottom: 0; }
  #bar b { position: absolute; top: 0; bottom: 0; width: 2px; background: #252a32; }
  #bar span { position: absolute; top: 6px; font-size: 10px; }
  button { position: fixed; right: 16px; top: 14px; font: inherit; padding: 8px 14px; border: 1px solid #252a32; background: #fff; cursor: pointer; }
</style></head><body>
<div id="track"></div>
<div id="stage"><img id="view" alt=""></div>
<div id="fog"></div>
<div id="info"></div>
<div id="pct">0,0 %</div>
<button id="play">▶ Reproducir</button>
<div id="bar"></div>
<script>
const F = ${JSON.stringify(frames)};
const view = document.getElementById('view'), fog = document.getElementById('fog'), info = document.getElementById('info'), bar = document.getElementById('bar');
for (const f of F) new Image().src = f.src;
// tramos en la barra
const zones = [[0, 0.022, '#e8eaed', 'niebla'], [0.022, ${CHUNKS[0].to}, '#c9d6e3', 'tramo 1 (Blender)'], [${CHUNKS[1].from}, ${CHUNKS[1].to}, '#b7c8d8', 'tramo 2 (Blender)'], [${CHUNKS[2].from}, ${end}, '#a7bccf', 'tramo 3 (Blender)'], [${end}, 0.92, '#d9dde2', 'tiempo real'], [0.92, 1, '#e8eaed', 'niebla']];
for (const [a, b, c, t] of zones) { const i = document.createElement('i'); i.style.cssText = 'left:' + a * 100 + '%;width:' + (b - a) * 100 + '%;background:' + c; i.title = t; bar.append(i); const s = document.createElement('span'); s.textContent = t; s.style.left = (a * 100 + 0.5) + '%'; bar.append(s); }
// regla del 0 al 100 %: marca cada 1 %, número cada 10 %
for (let k = 0; k <= 100; k++) { const e = document.createElement('em'); e.style.left = k + '%'; if (k % 10 === 0) { e.className = 'big'; e.dataset.t = k + '%'; } bar.append(e); }
const mark = document.createElement('b'); bar.append(mark);
// clic en la barra: salta a ese %
bar.onclick = (e) => scrollTo(0, (e.clientX / innerWidth) * (document.documentElement.scrollHeight - innerHeight));
const pct = document.getElementById('pct');
const pAt = () => scrollY / (document.documentElement.scrollHeight - innerHeight);
let last = -1;
function show(p) {
  let best = F[0];
  for (const f of F) if (Math.abs(f.p - p) < Math.abs(best.p - p)) best = f;
  if (best !== last) { view.src = best.src; last = best; }
  // niebla del bucle y blanco dentro de las nubes, como en la web
  const loop = p < 0.022 ? 1 - Math.max(0, (p - 0.012) / 0.01) : 0;
  fog.style.opacity = Math.max(best.white, loop);
  mark.style.left = p * 100 + '%';
  pct.textContent = (p * 100).toFixed(1).replace('.', ',') + ' %';
  info.textContent = best.alt + ' m sobre el valle\\n' + best.label;
}
addEventListener('scroll', () => show(pAt()), { passive: true });
let playing = false, t0 = 0, p0 = 0;
document.getElementById('play').onclick = (e) => {
  playing = !playing; e.target.textContent = playing ? '❚❚ Pausa' : '▶ Reproducir';
  if (playing) { t0 = performance.now(); p0 = pAt() > 0.995 ? 0 : pAt(); requestAnimationFrame(run); }
};
// reproducción: la vuelta completa en 90 s, como el ritmo tranquilo de la web
function run(now) {
  if (!playing) return;
  const p = Math.min(1, p0 + (now - t0) / 90000);
  scrollTo(0, p * (document.documentElement.scrollHeight - innerHeight));
  show(p);
  if (p < 1) requestAnimationFrame(run); else document.getElementById('play').click();
}
show(0);
</script></body></html>`;
writeFileSync(resolve(OUT, 'index.html'), html);
console.log(`media/recorrido/index.html: ${frames.length} fotogramas (${frames.filter((f) => f.label !== 'Tiempo real').length} de Blender)`);
