import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSky, skyRadiance, sunTransmittance, SKY_D } from '../src/world/SkyModel.ts';

test('el cielo es azul en el cenit y más claro y neutro en el horizonte', () => {
  const sun: [number, number, number] = [Math.cos(0.6), Math.sin(0.6), 0];
  const z = skyRadiance([0, 1, 0], sun), h = skyRadiance([-0.9998, 0.02, 0], sun);
  assert.ok(z[2] > z[1] && z[1] > z[0], `cenit azul: ${z}`);
  assert.ok(h[0] + h[1] + h[2] > z[0] + z[1] + z[2], 'horizonte más claro');
  assert.ok(h[2] / h[0] < z[2] / z[0], 'horizonte menos saturado');
});

test('el sol bajo llega más cálido y más débil', () => {
  const lo = sunTransmittance(14), hi = sunTransmittance(44);
  assert.ok(lo[0] > lo[1] && lo[1] > lo[2]);
  assert.ok(lo[2] / lo[0] < hi[2] / hi[0]);
  assert.ok(lo[1] < hi[1]);
});

test('la tabla no tiene valores negativos ni no finitos y la luz ambiente es azulada', () => {
  const { data, irradiance } = buildSky();
  for (let i = 0; i < data.length; i++) assert.ok(Number.isFinite(data[i]) && data[i] >= 0);
  assert.equal(irradiance.length, SKY_D);
  for (const e of irradiance) assert.ok(e[2] > e[0] && e[0] > 0);
});
