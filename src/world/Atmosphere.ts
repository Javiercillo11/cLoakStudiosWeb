// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos; la lógica tipada vive fuera de los shaders.
import * as THREE from 'three/webgpu';
import { Fn, abs, acos, asin, clamp, dot, float, max, mix, normalize, pow, sign, sqrt, texture3D, uniform, vec2, vec3 } from 'three/tsl';
import { sstep } from '../core/tsl';
import type { DayCycle } from './DayCycle';
import { clearSky, fogOverride, keyed, wrap01 } from './journey';
import { SKY_D, SKY_H, SKY_W, buildSky } from './SkyModel';
import { params } from '../core/params';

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
  /** Posición del sol en la tabla de cielo (0–1 entre la elevación mínima y la máxima). */
  skyW: uniform(0.5),
  /** Irradiancia del cielo sobre un plano horizontal (luz ambiente de nubes y bruma). */
  skyIrr: uniform(new THREE.Color(0.2, 0.3, 0.5)),
  /** Rebote del suelo nevado. */
  groundBounce: uniform(new THREE.Color(0.5, 0.5, 0.5)),
  /** Densidad de la bruma de perspectiva aérea (1/m). */
  haze: uniform(1 / 60000),
  /** Niebla total del bucle, 0–1. */
  fogOverride: uniform(0),
  /** Color de la niebla del bucle: el mismo en p = 0 y p = 1. */
  fogColor: uniform(new THREE.Color(1, 1, 1)),
  /** Reloj del viento en segundos. */
  time: uniform(0),
  /** Con el cielo cubierto por defecto: 1 donde se ve el cielo de main (clearSky en journey.ts). */
  clear: uniform(0),
};

// Bruma: aire limpio a mediodía, más densa al alba y de noche.
const hazeCurve = keyed([[0, 1 / 30000], [0.2, 1 / 42000], [0.45, 1 / 80000], [0.6, 1 / 70000], [0.75, 1 / 36000], [0.86, 1 / 22000], [1, 1 / 30000]]);

/** Luminancia de la niebla del bucle: función solo de la luz en p, idéntica en ambos extremos. */
export const LOOP_FOG_LUMINANCE = 0.93;

// Tabla de cielo: se calcula una vez al arrancar (≈ 0,5 s) y cubre todas las elevaciones del sol del recorrido.
const sky = buildSky();
const skyTex = new THREE.Data3DTexture(sky.data, SKY_W, SKY_H, SKY_D);
skyTex.format = THREE.RGBAFormat;
skyTex.type = THREE.FloatType;
skyTex.minFilter = skyTex.magFilter = THREE.LinearFilter;
skyTex.wrapS = skyTex.wrapT = skyTex.wrapR = THREE.ClampToEdgeWrapping;
skyTex.needsUpdate = true;

export function updateEnv(day: DayCycle, p: number, time: number) {
  if (!day.irradianceTable.length) day.irradianceTable = sky.irradiance;
  env.skyW.value = day.skyW;
  env.skyIrr.value.copy(day.skyIrradiance);
  env.groundBounce.value.copy(day.groundBounce);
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
  env.clear.value = params.overcast ? clearSky(p) : 1;
}

/** Cielo sin sol: consulta de la tabla (acimut respecto al sol, elevación con más detalle en el horizonte). */
export const skyDome: (rd: N) => N = Fn(([rd]: [N]) => {
  if (params.arctic) {
    // cielo blanco: cenit blanco y horizonte gris perla, sin componente azul
    const lum = mix(float(0.855), float(1.04), pow(max(rd.y, 0.0), 0.6));
    return vec3(mix(lum, float(0.855 * 0.86), sstep(0.0, -0.35, rd.y)));
  }
  if (params.overcast) {
    // Cielo cubierto: velo alto de nube. Luminancia del cielo físico en esa dirección (más claro hacia el sol y el
    // horizonte), sin su color, y algo aplanada hacia el blanco: no se ve azul ni por los claros de las nubes.
    const elO = asin(clamp(rd.y, -1.0, 1.0));
    const vO = sign(elO).mul(sqrt(abs(elO).div(Math.PI / 2))).mul(0.5).add(0.5);
    const aO = normalize(rd.xz.add(vec2(1e-5, 0.0))), bO = normalize(env.sunDir.xz.add(vec2(1e-5, 0.0)));
    const uO = acos(clamp(dot(aO, bO), -1.0, 1.0)).div(Math.PI);
    const tx = (x: N, n: number) => x.mul((n - 1) / n).add(0.5 / n);
    const phys = texture3D(skyTex, vec3(tx(uO, SKY_W), tx(max(vO, 0.5), SKY_H), tx(env.skyW, SKY_D))).level(0).rgb;
    const horizon = texture3D(skyTex, vec3(tx(uO, SKY_W), tx(float(0.52), SKY_H), tx(env.skyW, SKY_D))).level(0).rgb;
    const lum = dot(phys, vec3(0.2126, 0.7152, 0.0722)), lumH = dot(horizon, vec3(0.2126, 0.7152, 0.0722));
    // el cenit de un cielo cubierto es tan claro como el horizonte o más; bajo el horizonte, gris perla
    const flat = mix(lum, max(lum, lumH).mul(1.06), 0.7);
    const overcast = vec3(mix(flat, lumH.mul(0.86), sstep(0.0, -0.35, rd.y)));
    // en el valle y el fondo, el cielo blanco de main (Arctic White)
    const lumA = mix(float(0.855), float(1.04), pow(max(rd.y, 0.0), 0.6));
    const arctic = vec3(mix(lumA, float(0.855 * 0.86), sstep(0.0, -0.35, rd.y)));
    return mix(overcast, arctic, env.clear);
  }
  const el = asin(clamp(rd.y, -1.0, 1.0));
  const v = sign(el).mul(sqrt(abs(el).div(Math.PI / 2))).mul(0.5).add(0.5);
  const a = normalize(rd.xz.add(vec2(1e-5, 0.0))), b = normalize(env.sunDir.xz.add(vec2(1e-5, 0.0)));
  const u = acos(clamp(dot(a, b), -1.0, 1.0)).div(Math.PI);
  const texel = (x: N, n: number) => x.mul((n - 1) / n).add(0.5 / n);
  return texture3D(skyTex, vec3(texel(u, SKY_W), texel(v, SKY_H), texel(env.skyW, SKY_D))).level(0).rgb;
}) as any;

/** Cielo completo: tabla física más el disco solar y su aureola más cerrada (la aureola ancha ya la da Mie). */
export const skyColor: (rd: N) => N = Fn(([rd]: [N]) => {
  const mu = max(dot(rd, env.sunDir), 0.0);
  const aureole = pow(mu, 900.0).mul(1.2).add(pow(mu, 120.0).mul(0.12));
  // con el cielo cubierto el disco solar se ve velado, como tras una nube alta
  const disc = sstep(0.99986, 0.99996, mu).mul(params.overcast ? mix(float(4.0), float(14.0), env.clear) : 14.0);
  const sun = env.keyColor.mul(env.keyIntensity.mul(0.27)).mul(aureole.add(disc));
  return skyDome(rd).add(sun);
}) as any;

/** Luz que el aire añade entre la cámara y un punto lejano: el cielo junto al horizonte en esa dirección. */
export const hazeColor: (rd?: N) => N = (rd?: N) => (rd ? skyDome(normalize(vec3(rd.x, max(rd.y, 0.0).mul(0.5).add(0.05), rd.z))) : env.skyIrr.mul(1 / Math.PI));

export const up3 = vec3(0, 1, 0);
