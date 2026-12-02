// npm run budget — falla si el build supera los presupuestos del plan §6.1
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const MB = 1024 * 1024;
const BUDGET = { initialMB: 5, totalMB: 25 };
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk('dist');
const size = (f) => (/\.(js|css|html|json|bin)$/.test(f) ? gzipSync(readFileSync(f)).length : statSync(f).size);
const total = files.reduce((s, f) => s + size(f), 0);
const initial = files.filter((f) => /index.*\.(js|css)$|\.html$/.test(f)).reduce((s, f) => s + size(f), 0);
console.log(`carga inicial: ${(initial / MB).toFixed(2)} MB (máx ${BUDGET.initialMB}) · total: ${(total / MB).toFixed(2)} MB (máx ${BUDGET.totalMB})`);
if (initial > BUDGET.initialMB * MB || total > BUDGET.totalMB * MB) {
  console.error('✗ Presupuesto superado');
  process.exit(1);
}
console.log('✓ Dentro de presupuesto');
