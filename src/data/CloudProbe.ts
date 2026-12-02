/**
 * Sonda de nubes en CPU: recorre el rayo del cursor con una copia reducida (64³) del ruido de las nubes,
 * la misma semilla y las mismas fórmulas que el shader. Así no hace falta leer píxeles de la GPU.
 */
import { saturationVapour, temperature, pressure } from './Telemetry.ts';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (v: number) => v - Math.floor(v);

export interface LayerParams { base: number; top: number; scale: number; cover: number; follow: boolean }
export interface ProbeHit { layer: number; density: number; x: number; y: number; z: number; t: number }

export class CloudProbe {
  private vol: Uint8Array;
  private n = 64;

  /** @param shape forma de las nubes (R8, 128³ o 64³). La de 128³ se reduce a 64³ promediando 2×2×2. */
  constructor(shape: Uint8Array, size = 128) {
    if (size === 64) { this.vol = shape; return; }
    const n = 64, src = 128, out = new Uint8Array(n * n * n);
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0;
      for (let c = 0; c < 8; c++) s += shape[(z * 2 + (c >> 2)) * src * src + (y * 2 + ((c >> 1) & 1)) * src + x * 2 + (c & 1)];
      out[(z * n + y) * n + x] = s >> 3;
    }
    this.vol = out;
  }

  /** Ruido de forma en coordenadas de textura (periódico), interpolación trilineal. */
  shape(u: number, v: number, w: number) {
    const n = this.n, fx = fract(u) * n - 0.5, fy = fract(v) * n - 0.5, fz = fract(w) * n - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz), tx = fx - x0, ty = fy - y0, tz = fz - z0;
    const m = (a: number) => ((a % n) + n) % n;
    const at = (x: number, y: number, z: number) => this.vol[(m(z) * n + m(y)) * n + m(x)];
    const l = (a: number, b: number, t: number) => a + (b - a) * t;
    return l(
      l(l(at(x0, y0, z0), at(x0 + 1, y0, z0), tx), l(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), tx), ty),
      l(l(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), tx), l(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), tx), ty),
      tz,
    ) / 255;
  }

  /** Densidad normalizada (0–1) de una capa en un punto: réplica del shader sin la erosión de detalle. */
  density(x: number, y: number, z: number, L: LayerParams, wind: readonly [number, number, number], ground: number, hole = 0) {
    const s = L.scale, thick = L.top - L.base;
    const wx = wind[0] * s, wy = wind[1] * s, wz = wind[2] * s;
    const big = this.shape(x * s * 0.17 + 0.31 + wx * 0.3, y * s * 0.17 + 0.12 + wy * 0.3, z * s * 0.17 + 0.73 + wz * 0.3);
    const mid = this.shape(x * s * 0.61 + 0.53 + wx * 0.6, z * s * 0.61 + 0.27 + wy * 0.6, y * s * 0.61 + 0.11 + wz * 0.6);
    const lift = L.follow ? 0 : ((big - 0.5) * 0.5 + (mid - 0.5) * 0.3) * thick;
    const base = (L.follow ? ground : L.base) + lift;
    // torres de cúmulo: mismo término que el shader
    const tower = L.follow ? 0 : smooth(0.52, 0.78, big) * 1.25;
    const hf = (y - base) / (thick * (1 + tower));
    const profile = L.follow
      ? Math.exp(hf * -2.6) * smooth(1.0, 0.7, hf) * smooth(-0.02, 0.02, hf)
      : smooth(0.0, 0.2, hf) * smooth(1.0, 0.4, hf);
    if (profile <= 0) return 0;
    const n = this.shape(x * s + wx, y * s * 1.9 + wy, z * s + wz);
    let cover = clamp(L.cover + (big - 0.5) * 0.42);
    cover *= 1 - 0.97 * smooth(0.12, 0.6, hole);
    return clamp((n * profile - (1 - cover)) / Math.max(cover, 0.001));
  }

  /**
   * Recorre el rayo hasta `maxT` y devuelve el primer punto con nube.
   * `groundAt` da la altura del terreno; `holeAt` el campo de huecos.
   */
  march(
    ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number,
    layers: readonly LayerParams[], wind: readonly [number, number, number],
    groundAt: (x: number, z: number) => number, holeAt: (x: number, z: number) => number,
  ): ProbeHit | null {
    let best: ProbeHit | null = null;
    for (let k = 0; k < layers.length; k++) {
      const L = layers[k];
      if (L.cover < 0.02 || Math.abs(dy) < 1e-4) continue;
      const margin = (L.top - L.base) * 0.42;
      const lo = L.follow ? 0 : L.base - margin, hi = L.follow ? L.top + 260 : L.top + margin;
      const ta = (lo - oy) / dy, tb = (hi - oy) / dy;
      const t0 = Math.max(Math.min(ta, tb), 0), t1 = Math.min(Math.max(ta, tb), maxT, best ? best.t : Infinity);
      if (t1 <= t0) continue;
      const steps = 72, span = t1 - t0;
      for (let i = 0; i < steps; i++) {
        const a = (i + 0.5) / steps, t = t0 + a * (a * 0.75 + 0.25) * span;
        const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
        const d = this.density(x, y, z, L, wind, L.follow ? groundAt(x, z) : 0, k === 1 ? holeAt(x, z) : 0);
        if (d > 0.06) { best = { layer: k, density: d, x, y, z, t }; break; }
      }
    }
    if (!best) return null;
    // afina: avanza un poco dentro de la nube para medir su interior y no el borde exacto
    const L = layers[best.layer];
    let acc = best.density, cnt = 1;
    for (let i = 1; i <= 3; i++) {
      const t = best.t + i * 35, x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      acc += this.density(x, y, z, L, wind, L.follow ? groundAt(x, z) : 0, best.layer === 1 ? holeAt(x, z) : 0); cnt++;
    }
    best.density = acc / cnt;
    return best;
  }
}

const LAYER_INFO = [
  { type: 'Estrato', drops: [150, 300], radius: [5, 7], nuclei: 'sulfatos, polvo mineral' },
  { type: 'Estratocúmulo', drops: [100, 300], radius: [6, 10], nuclei: 'sulfatos, sal marina' },
  { type: 'Altocúmulo', drops: [100, 220], radius: [5, 8], nuclei: 'polvo mineral, sulfatos' },
] as const;

const dec = (v: number, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Ficha de composición de la nube en el punto señalado. Todo sale de la densidad, la capa y la altitud. */
export function cloudCard(hit: ProbeHit, altitudeAboveValley: number, hour: number) {
  const info = LAYER_INFO[hit.layer], d = clamp(hit.density);
  const tC = temperature(altitudeAboveValley, hour);
  const phase = tC > 0 ? 'líquida' : tC > -38 ? 'mixta' : 'hielo';
  const lwc = lerp(0.1, 0.5, d); // g/m³
  const drops = lerp(info.drops[0], info.drops[1], d);
  const radius = lerp(info.radius[0], info.radius[1], Math.sqrt(d));
  const es = saturationVapour(tC), pr = pressure(altitudeAboveValley);
  return {
    title: `${info.type} · ${Math.round(altitudeAboveValley / 10) * 10} m`,
    lines: [
      ['Fase', `${phase} · ${dec(tC)} °C`],
      ['Agua líquida', `${dec(lwc, 2)} g/m³ · ${Math.round(lwc * 100) * 10} t/km³`],
      ['Gotas', `${Math.round(drops / 5) * 5} /cm³ · ${dec(radius)} µm`],
      ['Aire', 'N₂ 78,08 · O₂ 20,95 · Ar 0,93 · CO₂ ≈ 0,04 %'],
      ['Vapor', `saturado · ${dec(es)} hPa (${dec((es / pr) * 100, 2)} %)`],
      ['Núcleos', info.nuclei],
      ['pH · albedo', `${dec(lerp(5.6, 4.5, d))} · ${dec(lerp(0.4, 0.8, d), 2)}`],
    ] as [string, string][],
    note: 'Valores modelados con rangos típicos de la atmósfera',
  };
}
