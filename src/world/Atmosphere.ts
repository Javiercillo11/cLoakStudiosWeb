// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos; la lógica tipada vive fuera de los shaders.
import * as THREE from 'three/webgpu';
import { Fn, dot, float, max, mix, pow, uniform, vec3 } from 'three/tsl';
import { sstep } from '../core/tsl';
import type { DayCycle } from './DayCycle';
import { fogOverride, keyed, wrap01 } from './journey';

type N = any; // nodos TSL (los tipos de @types/three no cubren bien las cadenas de Fn)

/** Uniformes de ambiente compartidos por cielo, nubes, montaña y compositor. */
export const env = {
  sunDir: uniform(new THREE.Vector3(0, 1, 0)),
  keyDir: uniform(new THREE.Vector3(0, 1, 0)),
  keyColor: uniform(new THREE.Color(1, 1, 1)),
  keyIntensity: uniform(1),
  ambientColor: uniform(new THREE.Color(1, 1, 1)),
  ambientIntensity: uniform(1),
  zenith: uniform(1),
  horizon: uniform(1),
  day: uniform(1),
  warmth: uniform(0),
  stars: uniform(0),
  /** Densidad de la bruma de perspectiva aérea (1/m). */
  haze: uniform(1 / 60000),
  /** Niebla total del bucle, 0–1. */
  fogOverride: uniform(0),
  /** Color de la niebla del bucle: el mismo en p = 0 y p = 1. */
  fogColor: uniform(new THREE.Color(1, 1, 1)),
  /** Reloj del viento en segundos. */
  time: uniform(0),
};

// Bruma: aire limpio a mediodía, más densa al alba y de noche.
const hazeCurve = keyed([[0, 1 / 30000], [0.2, 1 / 42000], [0.45, 1 / 80000], [0.6, 1 / 70000], [0.75, 1 / 36000], [0.86, 1 / 22000], [1, 1 / 30000]]);

/** Luminancia de la niebla del bucle: función solo de la luz en p, idéntica en ambos extremos. */
export const LOOP_FOG_LUMINANCE = 0.93;

export function updateEnv(day: DayCycle, p: number, time: number) {
  env.sunDir.value.copy(day.sunDir);
  env.keyDir.value.copy(day.keyDir);
  env.keyColor.value.copy(day.keyColor);
  env.keyIntensity.value = day.keyIntensity;
  env.ambientColor.value.copy(day.ambientColor);
  env.ambientIntensity.value = day.ambientIntensity;
  env.zenith.value = day.zenith;
  env.horizon.value = day.horizon;
  env.day.value = day.day;
  env.warmth.value = day.warmth;
  env.stars.value = day.stars;
  env.haze.value = hazeCurve(wrap01(p));
  env.fogOverride.value = fogOverride(p);
  // La niebla se ilumina con la luz ambiente del momento: gris de noche, blanca al alba.
  const l = LOOP_FOG_LUMINANCE * (0.08 + 0.92 * day.day);
  env.fogColor.value.setRGB(l, l * (1 - 0.012 * day.warmth), l * (1 - 0.028 * day.warmth));
  env.time.value = time;
}

/**
 * Cielo blanco. Distribución de luminancia de cielo cubierto sobre suelo nevado (CIE con albedo alto):
 * cenit blanco y horizonte gris perla muy suave; aureola de Mie y disco solar velado.
 * Sin componente azul: los coeficientes de dispersión son neutros.
 */
export const skyColor: (rd: N) => N = Fn(([rd]: [N]) => {
  const up = max(rd.y, 0.0);
  // L(γ) = Lz · (1 + b·sin γ) / (1 + b); b bajo por el rebote blanco de la nieve
  const grad = pow(up, 0.6);
  const base = mix(env.horizon, env.zenith, grad);
  // bajo el horizonte: bruma del valle, algo más oscura
  const below = sstep(0.0, -0.35, rd.y);
  const lum = mix(base, env.horizon.mul(0.86), below);

  const mu = max(dot(rd, env.sunDir), 0.0);
  const sunVisible = sstep(-0.09, 0.03, env.sunDir.y);
  const aureole = pow(mu, 420.0).mul(1.6).add(pow(mu, 48.0).mul(0.42)).add(pow(mu, 6.0).mul(0.13));
  const disc = sstep(0.99986, 0.99996, mu).mul(14.0);
  const sun = env.keyColor.mul(aureole.add(disc).mul(sunVisible).mul(float(0.35).add(env.day.mul(0.65))));
  return env.ambientColor.mul(lum).add(sun);
}) as any;

/** Color de la bruma lejana: el del cielo en el horizonte, sin sol. */
export const hazeColor: () => N = () => env.ambientColor.mul(mix(env.horizon, env.zenith, 0.25));

export const up3 = vec3(0, 1, 0);
