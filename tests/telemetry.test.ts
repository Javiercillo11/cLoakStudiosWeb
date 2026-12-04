import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boilingPoint, formatDMS, oxygen, pressure, telemetry } from '../src/data/Telemetry.ts';
import { geoToWorld } from '../src/world/journey.ts';

const near = (a: number, b: number, eps: number, msg?: string) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≉ ${b}`);

test('atmósfera estándar: valores de la tabla del plan', () => {
  near(pressure(3000), 701, 1, 'presión en la cumbre');
  near(pressure(0), 1013, 0.5, 'presión en el valle');
  near(oxygen(3000), 69, 0.6, 'oxígeno en la cumbre');
  near(oxygen(0), 100, 1e-9);
  near(boilingPoint(pressure(3000)), 90, 0.4, 'ebullición en la cumbre');
  near(boilingPoint(pressure(0)), 100, 0.1, 'ebullición en el valle');
});

test('cumbre por la mañana y valle por la tarde', () => {
  const top = telemetry(0);
  near(top.altitude, 3000, 1e-6);
  assert.equal(top.hourText, '08:00');
  near(top.temperature, -10, 1.5, 'temperatura en la cumbre');
  assert.ok(top.wind >= 40 && top.wind <= 60, `viento en la cumbre ${top.wind}`);
  near(telemetry(0.9999).pressure, 1013, 1);
  near(telemetry(0.9).temperature, 12, 2.5, 'temperatura en el valle por la tarde');
  assert.ok(telemetry(0.9).wind <= 5.5, 'viento en el valle');
  assert.ok(telemetry(0.9).minutesToSunset! > 0, 'aún queda luz al llegar abajo');
});

test('humedad y visibilidad: 100 % y menos de 100 m dentro de nubes y niebla', () => {
  const inSea = telemetry(0.25); // ≈ 2.130 m: dentro del mar de nubes
  near(inSea.humidity, 100, 0.5);
  assert.ok(inSea.visibility < 100, `visibilidad en la nube ${inSea.visibility}`);
  const fog = telemetry(0.995);
  near(fog.humidity, 100, 0.5);
  assert.ok(fog.visibility < 100);
  const clear = telemetry(0.6);
  assert.ok(clear.humidity >= 40 && clear.humidity <= 60, `humedad en aire claro ${clear.humidity}`);
  assert.ok(clear.visibility > 20000);
});

test('la velocidad de descenso depende del visitante y cambia de signo al retroceder', () => {
  assert.equal(telemetry(0.5, 0).descentRate, 0);
  const down = telemetry(0.5, 1 / 90), up = telemetry(0.5, -1 / 90);
  assert.ok(down.descentRate > 0);
  near(down.descentRate, -up.descentRate, 1e-9);
  assert.ok(down.descentRate > 10 && down.descentRate < 60, `m/s a ritmo de 90 s por vuelta: ${down.descentRate}`);
});

test('sin aleatoriedad: el mismo p devuelve los mismos datos y el bucle los repite', () => {
  assert.deepEqual(telemetry(0.37, 0.01, 120, -40), telemetry(0.37, 0.01, 120, -40));
  const w = telemetry(1.37, 0.01, 120, -40) as unknown as Record<string, number | string | null>;
  const o = telemetry(0.37, 0.01, 120, -40) as unknown as Record<string, number | string | null>;
  for (const k of Object.keys(o)) {
    if (typeof o[k] === 'number') near(w[k] as number, o[k] as number, 1e-6, k);
    else assert.equal(w[k], o[k], k);
  }
  const a = telemetry(1 - 1e-9), b = telemetry(0);
  near(a.temperature - b.temperature, 19.5, 0.05, 'entre el valle y la cumbre solo cambia la altitud');
  near(a.humidity, b.humidity, 1e-6);
  near(a.visibility, b.visibility, 1e-3);
  near(a.sunElevation, b.sunElevation, 1e-3);
});

test('coordenadas: unos segundos de arco por vuelta', () => {
  const [wx, wz] = geoToWorld(1000, 0); // 1 km al este geográfico, en coordenadas de escena
  const a = telemetry(0.5, 0, 0, 0), b = telemetry(0.5, 0, wx, wz);
  near((b.longitude - a.longitude) * 3600, 46.6, 1.5, 'segundos de arco por km al este');
  near(b.latitude, a.latitude, 1e-9, 'al este no cambia la latitud');
  assert.match(formatDMS(46.0412, 'N', 'S'), /^46° 02′ 28,3″ N$/);
});
