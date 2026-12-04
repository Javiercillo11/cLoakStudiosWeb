import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATIONS, SHOTS, TURNS, altitude, daylight, fogOverride, loopFog, CHUNKS, heading, localHour, formatHour, loopLogo, spiralAngle, stationState, sunAzimuth, sunElevation,
} from '../src/world/journey.ts';

const near = (a: number, b: number, eps: number, msg?: string) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≉ ${b}`);

test('la espiral da tres vueltas en sentido constante', () => {
  near(spiralAngle(1) - spiralAngle(0), TURNS * 2 * Math.PI, 1e-9);
  let prev = spiralAngle(0);
  for (let i = 1; i <= 1000; i++) { const a = spiralAngle(i / 1000); assert.ok(a > prev); prev = a; }
  near(heading(0), 0, 1e-9);
  near(heading(1 / 6), 180, 1e-6);
});

test('la altitud baja de 3.000 m a 0 m de forma monótona y respeta los actos', () => {
  near(altitude(0), 3000, 1e-6);
  near(altitude(0.2), 2600, 1e-6);
  near(altitude(0.4), 1830, 1e-6);
  near(altitude(0.8), 600, 1e-6);
  assert.ok(altitude(0.99999) < 1);
  let prev = altitude(0);
  for (let i = 1; i < 2000; i++) { const h = altitude(i / 2000); assert.ok(h <= prev + 1e-9, `sube en p=${i / 2000}`); prev = h; }
  // más lenta arriba que en las laderas
  assert.ok(altitude(0) - altitude(0.1) < altitude(0.5) - altitude(0.6));
});

test('el bucle es continuo: p → 1 coincide con p = 0 en luz, niebla y hora', () => {
  const a = 1 - 1e-7;
  near(sunElevation(a), sunElevation(0), 1e-3, 'elevación solar');
  near(sunAzimuth(a), sunAzimuth(0), 1e-3, 'azimut solar');
  near(daylight(a), daylight(0), 1e-4, 'luz de día');
  near(fogOverride(a), 1, 1e-9);
  near(fogOverride(0), 1, 1e-9);
  assert.equal(formatHour(localHour(a)), formatHour(localHour(0)));
  assert.equal(formatHour(localHour(0)), '08:00');
});

test('la niebla del bucle solo actúa en 92–100 % y 0–5 %', () => {
  for (let p = 0.051; p < 0.92; p += 0.01) assert.equal(loopFog(p), 0);
  assert.ok(fogOverride(0.96) > 0 && fogOverride(0.96) < 1);
  assert.ok(fogOverride(0.03) > 0 && fogOverride(0.03) < 1);
});

test('los tramos prerrenderizados se tocan y los cambios con nube caen dentro de ella', () => {
  for (let i = 1; i < CHUNKS.length; i++) assert.equal(CHUNKS[i].from, CHUNKS[i - 1].to);
  // mar de nubes en la escena: base 2.060, techo 2.250 (+49 m de suelo): el cambio cima → ladera, dentro
  const y = (p: number) => altitude(p) + 49;
  assert.ok(y(CHUNKS[0].to) < 2200 && y(CHUNKS[0].to) > 2070, `cambio 1 a ${y(CHUNKS[0].to)} m`);
  // bajo el techo la cámara no lo roza (base irregular hasta ≈ 2.000 m)
  for (let p = 0.272; p < 0.4; p += 0.005) assert.ok(y(p) < 1960, `p=${p}: ${y(p)} m`);
  // el último tramo acaba dentro de la niebla del valle (techo ≈ 680 m, banco seguro alrededor de la cámara)
  assert.ok(y(CHUNKS[CHUNKS.length - 1].to) < 760, `cambio final a ${y(CHUNKS[CHUNKS.length - 1].to)} m`);
  assert.equal(loopFog(0.5), 0);
});

test('el descenso es siempre de día: mañana en la cumbre, tarde en el valle, sin noche', () => {
  assert.equal(formatHour(localHour(0)), '08:00');
  assert.ok(localHour(0.9) > 16 && localHour(0.9) < 18.75, 'el valle se alcanza antes del ocaso');
  assert.ok(sunElevation(0.475) > 40, 'mediodía sobre la roca');
  for (let i = 0; i <= 1000; i++) {
    assert.ok(sunElevation(i / 1000) >= 13.9, `el sol no baja en p=${i / 1000}`);
    assert.equal(daylight(i / 1000), 1);
  }
});

test('el logo del bucle cubre el salto y solo aparece dentro de la niebla', () => {
  assert.equal(loopLogo(0), 1);
  assert.ok(Math.abs(loopLogo(1 - 1e-9) - 1) < 1e-6);
  assert.equal(loopLogo(0.5), 0);
  assert.equal(loopLogo(0.94), 0);
  assert.equal(loopLogo(0.05), 0);
  // el logo nunca se ve sin niebla detrás
  for (let i = 0; i <= 1000; i++) { const p = i / 1000; if (loopLogo(p) > 0.02) assert.ok(fogOverride(p) > 0.55, `p=${p}`); }
});

test('guion: nueve planos, seis estaciones y menos de 60 palabras de texto narrativo', () => {
  assert.equal(SHOTS.length, 8); // planos 1–8; el plano 0 es la entrada
  assert.equal(STATIONS.length, 6);
  for (const s of STATIONS) assert.ok(s.phrase.split(/\s+/).length < 8, s.phrase);
  const words = STATIONS.reduce((n, s) => n + s.phrase.split(/\s+/).length, 0) + '¿Damos otra vuelta?'.split(/\s+/).length + 'Entrar'.split(/\s+/).length + 1;
  assert.ok(words < 60, `${words} palabras`);
  // los planos cubren [0,1) sin huecos
  for (let i = 1; i < SHOTS.length; i++) assert.equal(SHOTS[i].from, SHOTS[i - 1].to);
});

test('las estaciones aparecen letra a letra y se desvanecen al salir', () => {
  assert.equal(stationState(0.04).index, -1);
  const mid = stationState(0.3);
  assert.equal(mid.index, 1);
  near(mid.reveal, 1, 1e-9);
  near(mid.opacity, 1, 1e-9);
  const start = stationState(0.2 + 0.2 * 0.15);
  assert.ok(start.reveal > 0 && start.reveal < 1);
  assert.ok(stationState(0.399).opacity < 0.05);
});
