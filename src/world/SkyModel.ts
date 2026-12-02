/**
 * Cielo físico en CPU: dispersión simple de Rayleigh y Mie con absorción de ozono y un término isótropo que
 * aproxima la dispersión múltiple. Sin dependencias (se prueba con node:test).
 *
 * Todo sale del mismo modelo: el color del cielo en cada dirección, el color del sol al atravesar el aire,
 * la luz ambiente que el cielo deja sobre el suelo y, en el compositor, la perspectiva aérea.
 * Unidades: radiancia por unidad de irradiancia solar fuera de la atmósfera, multiplicada por SUN_E0.
 */
const RG = 6360e3, RT = 6460e3;
const BR = [5.802e-6, 13.558e-6, 33.1e-6], HR = 8000; // Rayleigh (1/m) y altura de escala
const BM_S = 3.996e-6, BM_E = 4.44e-6, HM = 1200, G = 0.8; // Mie: dispersión, extinción, altura de escala, anisotropía
const BO = [0.65e-6, 1.881e-6, 0.085e-6]; // ozono (absorción)

/** Coeficientes de Rayleigh, para la perspectiva aérea del compositor. */
export const RAYLEIGH = BR;
/** Altitud real del observador (m): el valle inventado está a 1.500 m y el recorrido medio a 1.000 m sobre él. */
export const OBSERVER = 2500;
/** Irradiancia solar fuera de la atmósfera, en las unidades de luz de la escena. */
export const SUN_E0 = 5.2;
/** Tabla: acimut respecto al sol (0–180°) × elevación (−90–90°, más densa en el horizonte) × elevación del sol. */
export const SKY_W = 64, SKY_H = 32;
export const SUN_EL_MIN = 10, SUN_EL_MAX = 48, SKY_D = SUN_EL_MAX - SUN_EL_MIN + 1;

type V3 = [number, number, number];

/** Distancia a la esfera de radio R desde p (dentro) en la dirección d; −1 si no la corta por delante. */
function hit(py: number, d: V3, R: number, near: boolean) {
  const b = py * d[1], c = py * py - R * R, disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc), t = near ? -b - s : -b + s;
  return t > 0 ? t : -1;
}

/** Transmitancia desde el punto (x, y, z) —y medido desde el centro de la Tierra— hasta el borde de la atmósfera. */
function transmittance(x: number, y: number, z: number, d: V3, n: number, out: V3): V3 {
  // se lleva el problema al plano: solo importan el radio y el ángulo con la vertical local
  const r = Math.hypot(x, y, z), mu = (x * d[0] + y * d[1] + z * d[2]) / r, dl: V3 = [Math.sqrt(Math.max(0, 1 - mu * mu)), mu, 0];
  if (hit(r, dl, RG, true) > 0) { out[0] = out[1] = out[2] = 0; return out; }
  const tTop = hit(r, dl, RT, false), ds = tTop / n;
  let oR = 0, oM = 0, oO = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) * ds, h = Math.hypot(dl[0] * t, r + dl[1] * t) - RG;
    oR += Math.exp(-h / HR) * ds; oM += Math.exp(-h / HM) * ds; oO += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * ds;
  }
  for (let c = 0; c < 3; c++) out[c] = Math.exp(-(BR[c] * oR + BM_E * oM + BO[c] * oO));
  return out;
}

/** Color del sol al llegar al observador (transmitancia), para una elevación en grados. */
export function sunTransmittance(elevationDeg: number, out: V3 = [0, 0, 0]): V3 {
  const e = (elevationDeg * Math.PI) / 180;
  return transmittance(0, RG + OBSERVER, 0, [Math.cos(e), Math.sin(e), 0], 24, out);
}

const tmp: V3 = [0, 0, 0];
/** Radiancia del cielo en la dirección `view` con el sol en `sun` (unitarios; y = arriba). */
export function skyRadiance(view: V3, sun: V3, out: V3 = [0, 0, 0]): V3 {
  const y0 = RG + OBSERVER;
  const tGround = hit(y0, view, RG, true), tMax = tGround > 0 ? tGround : hit(y0, view, RT, false);
  const mu = view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2];
  const pR = (3 / (16 * Math.PI)) * (1 + mu * mu);
  const pM = ((3 / (8 * Math.PI)) * ((1 - G * G) * (1 + mu * mu))) / ((2 + G * G) * Math.pow(1 + G * G - 2 * G * mu, 1.5));
  const N = 16;
  let oR = 0, oM = 0, oO = 0, L0 = 0, L1 = 0, L2 = 0, prev = 0;
  for (let i = 0; i < N; i++) {
    // muestreo más denso cerca del observador, donde el aire pesa más
    const f = (i + 0.5) / N, t = tMax * f * f, ds = tMax * ((i + 1) / N) ** 2 - prev;
    prev += ds;
    const px = view[0] * t, py = y0 + view[1] * t, pz = view[2] * t, h = Math.hypot(px, py, pz) - RG;
    const dR = Math.exp(-h / HR), dM = Math.exp(-h / HM), dO = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
    oR += dR * ds * 0.5; oM += dM * ds * 0.5; oO += dO * ds * 0.5;
    transmittance(px, py, pz, sun, 6, tmp);
    for (let c = 0; c < 3; c++) {
      const tv = Math.exp(-(BR[c] * oR + BM_E * oM + BO[c] * oO));
      // dispersión simple + un término isótropo por la luz que ya ha rebotado en el aire y en la nieve
      const s = (BR[c] * dR * pR + BM_S * dM * pM) * tmp[c] + (BR[c] * dR + BM_S * dM) * (0.045 * (0.25 + 0.75 * tmp[c]));
      const v = tv * s * ds * SUN_E0;
      if (c === 0) L0 += v; else if (c === 1) L1 += v; else L2 += v;
    }
    oR += dR * ds * 0.5; oM += dM * ds * 0.5; oO += dO * ds * 0.5;
  }
  if (tGround > 0) {
    // por debajo del horizonte se ve el suelo nevado a través del aire
    const lit = Math.max(sun[1], 0) * 0.55 / Math.PI;
    sunTransmittance((Math.asin(Math.min(1, Math.max(-1, sun[1]))) * 180) / Math.PI, tmp);
    L0 += Math.exp(-(BR[0] * oR + BM_E * oM)) * lit * tmp[0] * SUN_E0;
    L1 += Math.exp(-(BR[1] * oR + BM_E * oM)) * lit * tmp[1] * SUN_E0;
    L2 += Math.exp(-(BR[2] * oR + BM_E * oM)) * lit * tmp[2] * SUN_E0;
  }
  out[0] = L0; out[1] = L1; out[2] = L2;
  return out;
}

/** Elevación de la fila j de la tabla (radianes): v = ½ + ½·signo(e)·√(|e| / 90°). */
export const rowElevation = (j: number) => { const s = ((j + 0.5) / SKY_H) * 2 - 1; return Math.sign(s) * s * s * (Math.PI / 2); };

/** Una capa de la tabla (SKY_W × SKY_H, RGBA en coma flotante) para una elevación del sol. */
export function skyLayer(sunElevationDeg: number, out: Float32Array, offset = 0) {
  const se = (sunElevationDeg * Math.PI) / 180, sun: V3 = [Math.cos(se), Math.sin(se), 0], view: V3 = [0, 0, 0], L: V3 = [0, 0, 0];
  for (let j = 0; j < SKY_H; j++) {
    const e = rowElevation(j), ce = Math.cos(e), sn = Math.sin(e);
    for (let i = 0; i < SKY_W; i++) {
      const az = ((i + 0.5) / SKY_W) * Math.PI;
      view[0] = Math.cos(az) * ce; view[1] = sn; view[2] = Math.sin(az) * ce;
      skyRadiance(view, sun, L);
      const k = offset + (j * SKY_W + i) * 4;
      out[k] = L[0]; out[k + 1] = L[1]; out[k + 2] = L[2]; out[k + 3] = 1;
    }
  }
}

/** Irradiancia que el cielo deja sobre un plano horizontal, integrando una capa de la tabla. */
export function skyIrradiance(layer: Float32Array, offset = 0, out: V3 = [0, 0, 0]): V3 {
  out[0] = out[1] = out[2] = 0;
  for (let j = SKY_H / 2; j < SKY_H; j++) {
    const e = rowElevation(j), de = Math.abs(rowElevation(Math.min(SKY_H - 1, j + 1)) - rowElevation(j - 1)) / (j === SKY_H - 1 ? 1 : 2);
    const w = Math.sin(e) * Math.cos(e) * de * ((2 * Math.PI) / SKY_W);
    for (let i = 0; i < SKY_W; i++) { const k = offset + (j * SKY_W + i) * 4; out[0] += layer[k] * w; out[1] += layer[k + 1] * w; out[2] += layer[k + 2] * w; }
  }
  return out;
}

/** Tabla completa para todas las elevaciones del sol del recorrido, y la luz ambiente de cada una. */
export function buildSky() {
  const data = new Float32Array(SKY_W * SKY_H * SKY_D * 4), irradiance: V3[] = [];
  for (let d = 0; d < SKY_D; d++) {
    const off = d * SKY_W * SKY_H * 4;
    skyLayer(SUN_EL_MIN + d, data, off);
    irradiance.push(skyIrradiance(data, off));
  }
  return { data, irradiance };
}
