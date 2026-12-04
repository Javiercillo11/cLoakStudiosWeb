/**
 * Telemetría del viaje: funciones puras de p (y de la velocidad del scroll).
 * Modelos físicos con valores reales de la atmósfera estándar; sin aleatoriedad, para que el bucle
 * repita exactamente los mismos datos. La interfaz solo pinta lo que devuelve `telemetry()`.
 */
import {
  MOUNTAIN_LAT, MOUNTAIN_LON, altitude, clamp, fogOverride, formatHour, heading, lerp, localHour, smoothstep,
  sunAzimuth, sunElevation, worldToGeo, wrap01,
} from '../world/journey.ts';

// ── Atmósfera estándar (ISA) ─────────────────────────────────────────────────
export const P0 = 1013.25; // hPa al nivel del valle
export const LAPSE = 6.5; // °C por cada 1.000 m

/** Fórmula barométrica de la troposfera. Altura en metros, presión en hPa. */
export const pressure = (h: number) => P0 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
/** Oxígeno disponible respecto al nivel del valle, en %. */
export const oxygen = (h: number) => (pressure(h) / P0) * 100;
/** Punto de ebullición del agua (°C) a la presión dada: ecuación de Antoine invertida. */
export function boilingPoint(hPa: number) {
  const mmHg = hPa * 0.750062;
  return 1730.63 / (8.07131 - Math.log10(mmHg)) - 233.426;
}
/** Presión de vapor de saturación (hPa) sobre agua, fórmula de Magnus. */
export const saturationVapour = (tC: number) => 6.1094 * Math.exp((17.625 * tC) / (tC + 243.04));

/** Temperatura a nivel del valle según la hora: mínima antes del alba, máxima a media tarde. */
const valleyTemperature = (hour: number) => 10.5 + 3.5 * Math.cos((2 * Math.PI * (hour - 15)) / 24);
/** Temperatura del aire (°C): gradiente estándar de −6,5 °C/km más la variación entre día y noche. */
export const temperature = (h: number, hour: number) => valleyTemperature(hour) - (LAPSE * h) / 1000;

// ── Capas de nubes (alturas en metros; las mismas que usa el render) ─────────
export const CLOUD_LAYERS = {
  // la niebla del valle se pega al suelo: para la telemetría cuenta su parte densa
  fog: { base: 0, top: 140, type: 'Estrato' },
  // altitudes sobre el valle: las mismas capas que se atraviesan en el recorrido (journey.ts)
  sea: { base: 2010, top: 2200, type: 'Estratocúmulo' },
  high: { base: 2880, top: 3700, type: 'Altocúmulo' },
} as const;

/** Proximidad a una nube en [0,1]: 1 dentro, cae a 0 a `reach` metros de la capa. */
function cloudProximity(h: number, reach = 260) {
  let best = 0;
  for (const l of Object.values(CLOUD_LAYERS)) {
    const d = h < l.base ? l.base - h : h > l.top ? h - l.top : 0;
    best = Math.max(best, 1 - clamp(d / reach));
  }
  return best;
}

/** Ráfagas deterministas: suma de senos de p, nunca aleatoria. */
const gust = (p: number) => 0.5 + 0.25 * Math.sin(p * 131.9) + 0.15 * Math.sin(p * 311.3 + 1.7) + 0.1 * Math.sin(p * 733.1 + 0.4);

export interface Telemetry {
  altitude: number; // m
  latitude: number; // grados decimales
  longitude: number;
  heading: number; // grados
  hour: number; // hora local decimal
  hourText: string;
  temperature: number; // °C
  pressure: number; // hPa
  oxygen: number; // %
  boiling: number; // °C
  humidity: number; // %
  wind: number; // km/h
  visibility: number; // m
  descentRate: number; // m/s, positivo al bajar
  sunElevation: number; // grados
  sunAzimuth: number;
  minutesToSunset: number | null;
}

/** Hora del ocaso del día del viaje (equinoccio a 46° N). El recorrido termina antes: el sol no llega a ponerse. */
export const SUNSET_HOUR = 18.75;

/** Derivada de la altitud respecto a p (m por unidad de progreso). */
export function altitudeSlope(p: number) {
  const e = 1e-4, q = clamp(wrap01(p), e, 1 - e);
  return (altitude(q + e) - altitude(q - e)) / (2 * e);
}

/**
 * @param p progreso en [0,1)
 * @param velocity velocidad del progreso (unidades de p por segundo, con signo)
 * @param x, z posición de la cámara en metros respecto al eje (este, sur)
 */
export function telemetry(p: number, velocity = 0, x = 0, z = 0): Telemetry {
  const q = wrap01(p);
  const h = altitude(q), hour = localHour(q);
  const pr = pressure(h);
  const near = Math.max(cloudProximity(h), fogOverride(q));
  // humedad: 40–60 % en aire claro (más seco arriba y a mediodía), 100 % dentro de nubes y niebla
  const clear = 50 + 10 * Math.cos((2 * Math.PI * (hour - 4)) / 24) * (1 - h / 6000);
  const humidity = lerp(clear, 100, smoothstep(0, 1, near));
  // viento: 40–60 km/h en la cumbre, 0–5 en el valle
  const strength = Math.pow(clamp(h / 3000), 1.35);
  const wind = lerp(2.5 * gust(q) * 2, 40 + 20 * gust(q), strength);
  // visibilidad: > 100 km sobre las nubes, < 100 m dentro de la niebla
  const inside = Math.max(smoothstep(0.55, 1, cloudProximity(h, 60)), fogOverride(q));
  const clearVis = 30000 + 110000 * smoothstep(2540, 2900, h) + 15000 * smoothstep(600, 2000, h);
  const visibility = Math.exp(lerp(Math.log(clearVis), Math.log(60), inside));
  const el = sunElevation(q);
  const geo = worldToGeo(x, z); // este y sur geográficos
  const lat = MOUNTAIN_LAT - geo[1] / 111320;
  return {
    altitude: h,
    latitude: lat,
    longitude: MOUNTAIN_LON + geo[0] / (111320 * Math.cos((lat * Math.PI) / 180)),
    heading: heading(q),
    hour,
    hourText: formatHour(hour),
    temperature: temperature(h, hour),
    pressure: pr,
    oxygen: (pr / P0) * 100,
    boiling: boilingPoint(pr),
    humidity,
    wind,
    visibility,
    descentRate: -altitudeSlope(q) * velocity,
    sunElevation: el,
    sunAzimuth: sunAzimuth(q),
    minutesToSunset: el > 0 && hour < SUNSET_HOUR ? Math.round((SUNSET_HOUR - hour) * 60) : null,
  };
}

/** Coordenadas en grados, minutos y segundos: 46° 02′ 28,3″ N */
export function formatDMS(value: number, pos: string, neg: string) {
  const a = Math.abs(value), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
  return `${d}° ${String(m).padStart(2, '0')}′ ${s.toFixed(1).padStart(4, '0').replace('.', ',')}″ ${value >= 0 ? pos : neg}`;
}
