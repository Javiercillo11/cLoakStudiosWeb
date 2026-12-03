// Presupuesto de peso del plan: < 5 MB de carga inicial y < 25 MB en total (escritorio);
// < 3 MB y < 12 MB en móvil. Mide `dist/` tras `npm run build`, con los tamaños tal como se sirven
// (JS, CSS, HTML y JSON comprimidos con gzip; los binarios ya van comprimidos).
// Uso: node tools/assets/check-budget.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '../../dist');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const TEXT = /\.(js|css|html|json|svg|wasm)$/;
const size = (f) => (TEXT.test(f) || /\.bin$/.test(f) ? gzipSync(readFileSync(f), { level: 9 }).length : statSync(f).size);
const files = walk(DIST).map((f) => ({ path: relative(DIST, f).replaceAll('\\', '/'), bytes: size(f) }));
const sum = (re) => files.filter((f) => re.some((r) => r.test(f.path))).reduce((s, f) => s + f.bytes, 0);
const mb = (b) => (b / 1048576).toFixed(2).padStart(6) + ' MB';

// Qué descarga cada perfil (ver src/core/Quality.ts y la carga por etapas de src/main.ts).
const CORE = [/^index\.html$/, /^assets\/index-[^/]+\.(js|css)$/, /^assets\/[^/]+\.woff2$/, /^assets\/noise\/(detail32|blue64)\.bin$/, /^assets\/terrain\/(terrain\.json|height512\.bin)$/, /^assets\/fonts\//, /^assets\/brand\//, /^basis\//, /^favicon/];
const STAGE_A = [...CORE, /mountain_lod2\.glb$/, /around\.glb$/, /hero_maps_512\.ktx2$/, /full_maps_512\.ktx2$/, /_masks_512\.ktx2$/];
const BIG = /shape128\.bin$/, SMALL = /shape64\.bin$/;
// etapa B: texturas de roca y, salvo en móvil, la altura fina para las sombras
const ROCK = /^assets\/textures\/(rock|snow)_.*\.ktx2$/, HERO_H = /hero1024\.bin$/;
// el viento se descarga tras pulsar «Entrar»: cuenta en el total (un formato: Opus, o AAC en Safari)
const AUDIO = /^assets\/audio\/.*\.ogg$/;
const profiles = {
  'escritorio (alto)': { initial: [...STAGE_A, BIG], total: [...STAGE_A, BIG, AUDIO, ROCK, HERO_H, /mountain_lod0\.glb$/, /hero_maps_2048\.ktx2$/, /full_maps_2048\.ktx2$/, /hero_masks_2048\.ktx2$/, /full_masks_1024\.ktx2$/], limits: [5, 25] },
  'escritorio (medio)': { initial: [...STAGE_A, BIG], total: [...STAGE_A, BIG, AUDIO, ROCK, HERO_H, /mountain_lod1\.glb$/, /hero_maps_2048\.ktx2$/, /full_maps_1024\.ktx2$/, /hero_masks_1024\.ktx2$/, /full_masks_1024\.ktx2$/], limits: [5, 25] },
  'móvil (bajo)': { initial: [...STAGE_A, SMALL], total: [...STAGE_A, SMALL, AUDIO, ROCK, /hero_maps_2048\.ktx2$/, /full_maps_1024\.ktx2$/, /hero_masks_1024\.ktx2$/, /full_masks_1024\.ktx2$/], limits: [3, 12] },
};
// Las fuentes woff2 se cuentan solo en su subconjunto latino (el navegador no descarga los demás).
const latinOnly = (b, re) => b - files.filter((f) => /\.woff2$/.test(f.path) && !/latin-wght-normal/.test(f.path) && re.some((r) => r.test(f.path))).reduce((s, f) => s + f.bytes, 0);

let ok = true;
for (const [name, p] of Object.entries(profiles)) {
  const a = latinOnly(sum(p.initial), p.initial), t = latinOnly(sum(p.total), p.total);
  const okA = a < p.limits[0] * 1048576, okT = t < p.limits[1] * 1048576;
  ok &&= okA && okT;
  console.log(`${name.padEnd(20)} inicial ${mb(a)} (< ${p.limits[0]} MB) ${okA ? '✓' : '✗'}   total ${mb(t)} (< ${p.limits[1]} MB) ${okT ? '✓' : '✗'}`);
}
console.log('\nMayores archivos:');
for (const f of [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 10)) console.log(`  ${mb(f.bytes)}  ${f.path}`);
process.exit(ok ? 0 : 1);
