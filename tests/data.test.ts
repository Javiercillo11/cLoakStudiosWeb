import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CloudProbe, cloudCard } from '../src/data/CloudProbe.ts';
import { STARS, celestialMatrix, constellationAt, equatorialToWorld, equatorialVector, localSiderealTime } from '../src/data/stars.ts';

const near = (a: number, b: number, eps: number, msg?: string) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≉ ${b}`);

test('la Polar queda a la altura de la latitud, al norte, a cualquier hora', () => {
  for (const lst of [0, 6, 13.3, 21]) {
    const [x, y, z] = equatorialToWorld(2.53, 89.26, lst, 46.04);
    near((Math.asin(y) * 180) / Math.PI, 46.04, 0.8, 'altura de la Polar');
    assert.ok(z < 0 && Math.abs(x) < 0.02, 'al norte (−z)');
  }
});

test('la matriz celeste equivale a transformar estrella a estrella', () => {
  const lst = localSiderealTime(23 + 10 / 60, 7.61), m = celestialMatrix(lst, 46.04);
  for (const s of STARS.slice(0, 20)) {
    const e = equatorialVector(s.ra, s.dec), w = equatorialToWorld(s.ra, s.dec, lst, 46.04);
    near(m[0] * e[0] + m[1] * e[1] + m[2] * e[2], w[0], 1e-9);
    near(m[3] * e[0] + m[4] * e[1] + m[5] * e[2], w[1], 1e-9);
    near(m[6] * e[0] + m[7] * e[1] + m[8] * e[2], w[2], 1e-9);
  }
});

test('a las 23:10 del equinoccio Leo culmina al sur y Orión se pone por el oeste', () => {
  const lst = localSiderealTime(23 + 10 / 60, 7.61);
  near(lst, 10.7, 0.15, 'tiempo sidéreo local');
  const [rx, ry, rz] = equatorialToWorld(10.139, 11.97, lst, 46.04); // Régulo
  assert.ok(ry > 0.8, `Régulo alto, sen(alt) = ${ry}`);
  assert.ok(rz > 0 && Math.abs(rx) < 0.25, 'cerca del meridiano, al sur (+z)');
  assert.equal(constellationAt([rx, ry, rz], lst, 46.04)?.name, 'Leo');
  const [ox, oy] = equatorialToWorld(5.604, -1.2, lst, 46.04); // Alnilam
  assert.ok(ox < 0 && oy > 0 && oy < 0.35, 'Orión baja por el oeste (−x)');
  assert.equal(constellationAt([0, -1, 0], lst, 46.04), null);
});

test('la sonda de nubes es determinista y respeta el perfil de la capa', () => {
  const data = new Uint8Array(128 ** 3);
  for (let i = 0; i < data.length; i++) data[i] = (Math.imul(i, 2654435761) >>> 24) & 255; // ruido fijo
  const probe = new CloudProbe(data);
  const L = { base: 2060, top: 2540, scale: 1 / 4200, cover: 0.9, follow: false };
  const wind: [number, number, number] = [45, 3, 17.5];
  assert.equal(probe.density(100, 2300, 50, L, wind, 0), probe.density(100, 2300, 50, L, wind, 0));
  assert.equal(probe.density(100, 3200, 50, L, wind, 0), 0, 'fuera de la capa no hay nube');
  assert.equal(probe.density(100, 1500, 50, L, wind, 0), 0);
  assert.ok(probe.density(100, 2300, 50, L, wind, 0, 1) <= probe.density(100, 2300, 50, L, wind, 0, 0), 'el hueco resta densidad');
  const s = probe.shape(0.3, 0.6, 0.9);
  near(probe.shape(1.3, -0.4, 2.9), s, 1e-9, 'el ruido es periódico');
});

test('la ficha de nube da valores dentro de los rangos del plan', () => {
  for (const density of [0, 0.3, 0.7, 1]) {
    const card = cloudCard({ layer: 1, density, x: 0, y: 2400, z: 0, t: 500 }, 2400, 9.5);
    assert.match(card.title, /^Estratocúmulo/);
    const get = (k: string) => card.lines.find((l) => l[0] === k)![1];
    const lwc = Number(get('Agua líquida').split(' ')[0].replace(',', '.'));
    assert.ok(lwc >= 0.1 && lwc <= 0.5, `agua líquida ${lwc}`);
    const t = Number(get('Agua líquida').split('· ')[1].split(' ')[0]);
    assert.ok(t >= 100 && t <= 500, `masa ${t} t/km³`);
    const drops = Number(get('Gotas').split(' ')[0]);
    assert.ok(drops >= 100 && drops <= 300);
    const [ph, albedo] = get('pH · albedo').split(' · ').map((v) => Number(v.replace(',', '.')));
    assert.ok(ph >= 4.5 && ph <= 5.6 && albedo >= 0.4 && albedo <= 0.8);
    assert.match(get('Fase'), /mixta/); // a 2.400 m por la mañana la nube está por debajo de 0 °C
  }
  assert.match(cloudCard({ layer: 0, density: 0.5, x: 0, y: 40, z: 0, t: 90 }, 40, 23).lines[0][1], /líquida/);
  assert.equal(cloudCard({ layer: 2, density: 0.5, x: 0, y: 3200, z: 0, t: 90 }, 3200, 7).note, 'Valores modelados con rangos típicos de la atmósfera');
});
