import * as THREE from 'three/webgpu';
import { daylight, geoToWorld, keyed, smoothstep, sunAzimuth, sunElevation, wrap01 } from './journey';

const xz: [number, number] = [0, 0];

/**
 * Estado de la luz en p: dirección del sol (o de la luna de noche), intensidades y exposición.
 * Arctic White: todo neutro; el alba solo añade un matiz cálido casi imperceptible.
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

  private static exposureCurve = keyed([[0, 1.0], [0.2, 0.98], [0.475, 0.92], [0.72, 1.0], [1, 1.0]]);

  update(p: number) {
    const q = wrap01(p);
    const el = (sunElevation(q) * Math.PI) / 180, az = (sunAzimuth(q) * Math.PI) / 180;
    // azimut desde el norte en sentido horario hacia el este, llevado a la orientación de la escena
    geoToWorld(Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), xz);
    this.sunDir.set(xz[0], Math.sin(el), xz[1]);
    const day = (this.day = daylight(q));
    const elDeg = sunElevation(q);

    // Luna fija alta al sur-suroeste: da relieve a la noche ártica.
    const sunUp = smoothstep(-1.5, 2.5, elDeg);
    const moonUp = 1 - smoothstep(-9, -4, elDeg);
    if (sunUp > 0 || moonUp <= 0) this.keyDir.copy(this.sunDir);
    else { geoToWorld(-0.42, 0.62, xz); this.keyDir.set(xz[0], 0.66, xz[1]).normalize(); }
    if (this.keyDir.y < 0.02) { this.keyDir.y = 0.02; this.keyDir.normalize(); }

    // El sol rasante atraviesa más atmósfera y llega más débil.
    const lowSun = smoothstep(0, 22, elDeg);
    this.warmth = (1 - smoothstep(2, 16, elDeg)) * sunUp;
    const sunI = sunUp * (0.55 + 0.45 * lowSun) * 3.7;
    const moonI = moonUp * 0.3;
    this.keyIntensity = sunI + moonI;
    // matiz cálido subordinado al blanco: saturación por debajo del 3 %
    this.keyColor.setRGB(1, 1 - 0.022 * this.warmth, 1 - 0.05 * this.warmth);
    if (sunUp <= 0) this.keyColor.setRGB(0.93, 0.96, 1.0);

    // el cielo queda un punto por debajo de la nieve al sol: se separan por luminancia, no por color
    // de noche el cielo queda por debajo de la nieve a la luz de la luna: fondo oscuro para las estrellas
    this.zenith = 0.018 + day * 1.02;
    this.horizon = 0.03 + day * 0.825;
    this.ambientIntensity = 0.075 + day * 0.925;
    this.ambientColor.setRGB(0.97 - 0.03 * (1 - day), 0.985 - 0.015 * (1 - day), 1.0);
    this.exposure = DayCycle.exposureCurve(q);
    this.stars = 1 - smoothstep(-10, -3, elDeg);
  }
}
