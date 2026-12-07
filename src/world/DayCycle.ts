import * as THREE from 'three/webgpu';
import { clearSky, daylight, geoToWorld, keyed, smoothstep, sunAzimuth, sunElevation, wrap01 } from './journey';
import { SUN_E0, SUN_EL_MAX, SUN_EL_MIN, sunTransmittance } from './SkyModel';
import { params } from '../core/params';

const WHITE = new THREE.Color(1, 1, 1), ARCTIC_SKY = new THREE.Color(0.6, 0.6, 0.6), ARCTIC_BOUNCE = new THREE.Color(0.3, 0.33, 0.37);

const xz: [number, number] = [0, 0];

/**
 * Estado de la luz en p: dirección del sol (o de la luna de noche), intensidades y exposición.
 * Los colores salen del modelo de cielo: el sol llega más cálido y débil cuanto más aire atraviesa.
 */
export class DayCycle {
  /** Dirección hacia la luz principal (sol de día, luna de noche), en mundo. */
  readonly keyDir = new THREE.Vector3();
  /** Dirección hacia el sol aunque esté bajo el horizonte (disco y aureola). */
  readonly sunDir = new THREE.Vector3();
  readonly keyColor = new THREE.Color();
  readonly ambientColor = new THREE.Color();
  keyIntensity = 1;
  ambientIntensity = 1;
  /** 0 noche, 1 día. */
  day = 1;
  /** Luminancia del cenit y del horizonte (lineal, antes de exposición). */
  zenith = 1;
  horizon = 1;
  exposure = 1;
  /** Calidez del alba, 0–1. */
  warmth = 0;
  stars = 0;
  /** Elevación del sol en grados y su posición (0–1) en la tabla de cielo. */
  sunElevationDeg = 30;
  skyW = 0.5;
  /** Irradiancia del cielo sobre un plano horizontal y rebote del suelo nevado (luz que llega desde abajo). */
  readonly skyIrradiance = new THREE.Color();
  readonly groundBounce = new THREE.Color();
  /** Irradiancia del cielo por elevación del sol (una entrada por grado); la rellena Atmosphere al construir la tabla. */
  irradianceTable: [number, number, number][] = [];

  private static t3: [number, number, number] = [0, 0, 0];
  private static exposureCurve = keyed([[0, 1.0], [0.2, 0.98], [0.475, 0.92], [0.72, 1.0], [1, 1.0]]);

  update(p: number) {
    const q = wrap01(p);
    const el = (sunElevation(q) * Math.PI) / 180, az = (sunAzimuth(q) * Math.PI) / 180;
    // azimut desde el norte en sentido horario hacia el este, llevado a la orientación de la escena
    geoToWorld(Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), xz);
    this.sunDir.set(xz[0], Math.sin(el), xz[1]);
    this.day = daylight(q);
    const elDeg = sunElevation(q);

    // Luna fija alta al sur-suroeste: da relieve a la noche ártica.
    const sunUp = smoothstep(-1.5, 2.5, elDeg);
    const moonUp = 1 - smoothstep(-9, -4, elDeg);
    if (sunUp > 0 || moonUp <= 0) this.keyDir.copy(this.sunDir);
    else { geoToWorld(-0.42, 0.62, xz); this.keyDir.set(xz[0], 0.66, xz[1]).normalize(); }
    if (this.keyDir.y < 0.02) { this.keyDir.y = 0.02; this.keyDir.normalize(); }

    this.warmth = (1 - smoothstep(2, 16, elDeg)) * sunUp;
    this.sunElevationDeg = elDeg;
    const w = Math.min(1, Math.max(0, (elDeg - SUN_EL_MIN) / (SUN_EL_MAX - SUN_EL_MIN)));
    this.skyW = w;
    // sol: irradiancia fuera de la atmósfera por la transmitancia del aire que atraviesa
    const t = sunTransmittance(Math.max(elDeg, 1), DayCycle.t3), m = Math.max(t[0], t[1], t[2], 1e-4);
    this.keyIntensity = SUN_E0 * m * sunUp;
    this.keyColor.setRGB(t[0] / m, t[1] / m, t[2] / m);
    // cielo: la luz ambiente es azul; las sombras de la nieve también
    const tab = this.irradianceTable;
    if (tab.length) {
      const f = w * (tab.length - 1), i = Math.min(tab.length - 2, f | 0), k = f - i;
      const r = tab[i][0] + (tab[i + 1][0] - tab[i][0]) * k, g = tab[i][1] + (tab[i + 1][1] - tab[i][1]) * k, b = tab[i][2] + (tab[i + 1][2] - tab[i][2]) * k;
      // El modelo es de cielo despejado y dispersión casi simple: da una luz ambiente más azul que la real. Con nubes
      // y rebotes múltiples el relleno es más neutro: se lleva a medio camino de su luminancia.
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b, S = params.overcast ? 0 : 0.5, G = 1.3;
      this.skyIrradiance.setRGB((l + (r - l) * S) * G, (l + (g - l) * S) * G, (l + (b - l) * S) * G);
    }
    // rebote: la nieve de alrededor devuelve hacia arriba parte del sol y del cielo que recibe
    const sinEl = Math.max(0, this.sunDir.y), s = this.skyIrradiance, kI = this.keyIntensity * sinEl * 0.5;
    this.groundBounce.setRGB(0.42 * (this.keyColor.r * kI + s.r), 0.42 * (this.keyColor.g * kI + s.g), 0.42 * (this.keyColor.b * kI + s.b));
    if (params.arctic) {
      // Arctic White: sol neutro, ambiente blanco y rebote gris perla, como antes del rediseño
      this.keyColor.setRGB(1, 1, 1);
      this.keyIntensity = sunUp * (0.55 + 0.45 * smoothstep(0, 22, elDeg)) * 3.7;
      // relleno contenido: con más ambiente la nieve se va al blanco y pierde el modelado
      this.skyIrradiance.setRGB(0.6, 0.6, 0.6);
      this.groundBounce.setRGB(0.3, 0.33, 0.37);
    }
    // cielo cubierto por defecto: en el valle y el fondo, la luz de main (Arctic White) para sus nubes y su bruma
    const c = params.overcast ? clearSky(p) : 0;
    if (c > 0) {
      this.keyColor.lerp(WHITE, c);
      this.keyIntensity += (sunUp * (0.55 + 0.45 * smoothstep(0, 22, elDeg)) * 3.7 - this.keyIntensity) * c;
      this.skyIrradiance.lerp(ARCTIC_SKY, c);
      this.groundBounce.lerp(ARCTIC_BOUNCE, c);
    }
    this.ambientIntensity = 1;
    this.ambientColor.copy(this.skyIrradiance);
    this.zenith = 1; this.horizon = 1;
    this.exposure = DayCycle.exposureCurve(q);
    this.stars = 1 - smoothstep(-10, -3, elDeg);
  }
}
