import * as THREE from 'three/webgpu';
import type { Card } from '../ui/state.svelte';
import { SUNSET_HOUR, temperature } from './Telemetry';
import { SEA_BASE, SEA_TOP } from '../world/Clouds';
import { CloudProbe, cloudCard, type LayerParams } from './CloudProbe';
import { constellationAt, localSiderealTime } from './stars';
import { MOUNTAIN_LAT, MOUNTAIN_LON, localHour, sunAzimuth, sunElevation, worldToGeo, wrap01 } from '../world/journey';
import type { Terrain } from '../world/Terrain';
import { forestAt, riverDistance, slopeAt } from '../world/zones';

const dec = (v: number, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const sstep = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

export interface HoverContext {
  terrain: Terrain;
  probe: CloudProbe;
  /** parámetros actuales de las capas (los mismos uniformes del shader) */
  layers: () => LayerParams[];
  wind: () => [number, number, number];
  holeAt: (x: number, z: number) => number;
  sunDir: THREE.Vector3;
  /** altura del terreno del valle donde acaba el recorrido (el 0 del altímetro) */
  floor: number;
}

/**
 * Qué hay bajo el cursor y su ficha de datos. Se evalúa solo cuando el cursor se detiene:
 * todo se calcula en CPU con los mismos modelos que pinta la GPU.
 */
export class Hover {
  private dir = new THREE.Vector3();
  private origin = new THREE.Vector3();
  private ndc = new THREE.Vector3();

  constructor(private ctx: HoverContext) {}

  /** Rayo de mundo que pasa por un punto de la pantalla (píxeles CSS). */
  ray(camera: THREE.PerspectiveCamera, x: number, y: number) {
    this.origin.setFromMatrixPosition(camera.matrixWorld);
    this.ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1, 0.5).unproject(camera);
    this.dir.copy(this.ndc).sub(this.origin).normalize();
    return { origin: this.origin, dir: this.dir };
  }

  /** Primer corte del rayo con el terreno (distancia en metros) o Infinity. */
  terrainHit(o: THREE.Vector3, d: THREE.Vector3, maxT = 24000) {
    const t = this.ctx.terrain;
    let prev = 0, step = 12;
    for (let s = step; s < maxT; s += step) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      if (Math.abs(x) > t.half || Math.abs(z) > t.half) return Infinity;
      if (y < t.heightAt(x, z)) {
        let a = prev, b = s;
        for (let i = 0; i < 8; i++) { const m = (a + b) / 2; if (o.y + d.y * m < t.heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
        return b;
      }
      prev = s; step = Math.min(160, step * 1.06);
    }
    return Infinity;
  }

  /**
   * Ficha del punto señalado, o null si no hay nada que contar.
   * `rock` (0–1) es lo que muestra la imagen prerrenderizada bajo el cursor, si la hay: 1 roca o nieve, 0 nube o
   * cielo. Manda sobre las nubes en tiempo real, que no son las mismas que se ven en la imagen.
   */
  pick(camera: THREE.PerspectiveCamera, x: number, y: number, p: number, rock?: number): Card | null {
    const { origin: o, dir: d } = this.ray(camera, x, y);
    const q = wrap01(p), hour = localHour(q), ctx = this.ctx;
    const tGround = this.terrainHit(o, d);

    // sol
    const el = sunElevation(q);
    if (el > -0.5 && d.dot(ctx.sunDir) > Math.cos((2.4 * Math.PI) / 180)) {
      const mins = hour < SUNSET_HOUR ? Math.round((SUNSET_HOUR - hour) * 60) : 0;
      return { x, y, title: 'Sol', lines: [['Elevación', `${dec(el)}°`], ['Azimut', `${dec(sunAzimuth(q), 0)}°`], ['Ocaso', mins > 0 ? `en ${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min` : 'inminente']] };
    }

    // nube vista en la imagen prerrenderizada: el mar de nubes (por debajo del horizonte) o el techo alto
    if (rock !== undefined && rock < 0.5) {
      const below = d.y < 0.02;
      let t = 600;
      if (below && o.y > SEA_TOP && d.y < -0.005) t = (SEA_TOP - o.y) / d.y;
      const cy = below ? Math.min(o.y + d.y * t, SEA_TOP) : Math.max(4200, o.y + 600);
      return { x, y, ...cloudCard({ layer: below ? 1 : 2, density: below ? 0.75 : 0.45, x: o.x + d.x * t, y: cy, z: o.z + d.z * t, t }, Math.max(0, cy - ctx.floor), hour) };
    }

    // nube
    const hit = rock !== undefined && rock >= 0.5 ? null : ctx.probe.march(o.x, o.y, o.z, d.x, d.y, d.z, Math.min(tGround, 16000), ctx.layers(), ctx.wind(), (a, b) => ctx.terrain.heightAt(a, b), ctx.holeAt);
    if (hit) return { x, y, ...cloudCard(hit, Math.max(0, hit.y - ctx.floor), hour) };

    // terreno: río, bosque o roca
    if (Number.isFinite(tGround)) {
      const hx = o.x + d.x * tGround, hz = o.z + d.z * tGround, h = ctx.terrain.heightAt(hx, hz);
      const alt = Math.max(0, Math.round((h - ctx.floor) / 10) * 10);
      if (riverDistance(ctx.terrain, hx, hz) < 75) {
        return { x, y, title: 'Río · deshielo', lines: [['Caudal', '3,8 m³/s'], ['Agua', '0,6 °C'], ['Hielo', 'orillas heladas, canal abierto'], ['Altitud', `${alt} m`]] };
      }
      if (forestAt(ctx.terrain, hx, hz) > 0.35) {
        return { x, y, title: 'Bosque · abeto rojo', lines: [['Especie', 'Picea abies'], ['CO₂ fijado', '≈ 9 t por hectárea y año'], ['Altitud', `${alt} m`]] };
      }
      return this.ground(x, y, hx, hz, h, alt, hour);
    }

    // cielo: con el cielo cubierto siempre hay un techo de nube alta
    if (d.y > 0.02 && el > -6) {
      const cy = Math.max(4200, o.y + 800);
      return { x, y, ...cloudCard({ layer: 2, density: 0.4, x: o.x, y: cy, z: o.z, t: 0 }, cy - ctx.floor, hour) };
    }

    // estrellas
    if (el < -6 && d.y > 0.06) {
      const lst = localSiderealTime(hour, MOUNTAIN_LON);
      const g = worldToGeo(d.x, d.z);
      const c = constellationAt([g[0], d.y, g[1]], lst, MOUNTAIN_LAT);
      if (c) return { x, y, title: c.name, lines: [['Estrellas', `${c.stars} visibles a simple vista`], ['Más brillante', `magnitud ${dec(c.brightest)}`], ['Altura', `${dec((Math.asin(d.y) * 180) / Math.PI, 0)}° sobre el horizonte`]] };
    }
    return null;
  }

  /**
   * Suelo de montaña: nieve (manto, acumulación o cornisa), corredor, roca, pedrera o prado. Mismas reglas que el
   * reparto de nieve del render y de la web (tools/terrain/snow.mjs): pendiente, concavidad y viento en las aristas.
   */
  private ground(x: number, y: number, hx: number, hz: number, h: number, alt: number, hour: number): Card | null {
    const t = this.ctx.terrain;
    const e = 10, gx = (t.heightAt(hx + e, hz) - t.heightAt(hx - e, hz)) / (2 * e), gz = (t.heightAt(hx, hz + e) - t.heightAt(hx, hz - e)) / (2 * e);
    const s = Math.hypot(gx, gz), up = 1 / Math.sqrt(1 + s * s), deg = Math.round((Math.atan(s) * 180) / Math.PI);
    // concavidad: media de un anillo de 40 m menos el punto (positiva en canales y repisas, negativa en aristas)
    let ring = 0;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; ring += t.heightAt(hx + Math.cos(a) * 40, hz + Math.sin(a) * 40); }
    const conc = Math.max(-1, Math.min(1, (ring / 8 - h) / 5)), hollow = Math.max(0, conc), ridge = Math.max(0, -conc);
    const hold = sstep(0.42, 0.68, up);
    const thick = Math.max(0, hold * (1.6 + 1.4 * hollow) + hollow * sstep(0.26, 0.44, up) * 1.5 - ridge * hold * 0.9);
    // orientación de la ladera (hacia donde cae), en rumbo geográfico
    const g = worldToGeo(-gx, -gz), aspect = COMPASS[Math.round(((Math.atan2(g[0], -g[1]) * 180) / Math.PI + 360) % 360 / 45) % 8];
    const tC = temperature(alt, hour);
    const where: [string, string] = ['Altitud · ladera', `${alt} m · ${aspect} · ${deg}°`];

    if (h > 900 && thick > 0.35) {
      const dens = Math.round((260 + 45 * thick) / 10) * 10;
      const swe = Math.round(thick * dens);
      if (ridge > 0.45) {
        return { x, y, title: 'Arista · cornisa de nieve', lines: [['Espesor', `≈ ${dec(Math.max(0.4, thick), 1)} m`], ['Vuelo', `≈ ${dec(0.8 + ridge * 2.2)} m a sotavento`], ['Nieve', 'costra de viento, granos redondeados'], ['Temperatura', `${dec(Math.min(-0.5, tC))} °C`], where], note: 'Se forma donde el viento barre la cresta y deposita la nieve al otro lado' };
      }
      return { x, y, title: hollow > 0.4 ? 'Nieve · acumulación' : 'Nieve · manto venteado', lines: [['Espesor', `≈ ${dec(thick, 1)} m`], ['Densidad', `${dens} kg/m³`], ['Agua equivalente', `${swe} mm`], ['Temperatura', `${dec(Math.min(-0.5, tC))} °C`], ['Albedo', dec(hollow > 0.4 ? 0.86 : 0.78, 2)], where], note: 'Reparto modelado por pendiente, concavidad y viento' };
    }
    if (s > 1.05 && hollow > 0.5) {
      return { x, y, title: 'Corredor · canal de aludes', lines: [['Pendiente', `${deg}°`], ['Roca', 'ortogneis fracturado'], ['Actividad', tC > -2 ? 'caída de piedras al sol' : 'purgas de nieve tras nevada'], where] };
    }
    if (s > 1.05) {
      return { x, y, title: 'Roca · ortogneis', lines: [['Edad', '≈ 290 millones de años'], ['Origen', 'granito varisco metamorfizado'], ['Plegamiento', 'alpino, hace ≈ 35 Ma'], where] };
    }
    if (h > 700 && s > 0.45) {
      return { x, y, title: 'Canchal · pedrera', lines: [['Bloques', 'gneis, 0,2–2 m'], ['Origen', 'gelifracción: el hielo abre la roca'], ['Pendiente', `${deg}° (ángulo de reposo ≈ 35°)`], where] };
    }
    if (h <= 950) {
      return { x, y, title: 'Prado alpino', lines: [['Especies', 'Festuca, Nardus, genciana'], ['Suelo', 'helado hasta abril'], where] };
    }
    return null;
  }

  /** Punto (x, z) donde el rayo corta la superficie del mar de nubes, para abrir el hueco. NaN si no lo corta. */
  seaPoint(camera: THREE.PerspectiveCamera, x: number, y: number, out: { x: number; z: number }) {
    const { origin: o, dir: d } = this.ray(camera, x, y);
    const top = SEA_TOP - 110, base = SEA_BASE;
    let t = NaN;
    if (o.y > top && d.y < -0.01) t = (top - o.y) / d.y; // desde arriba: sobre la superficie
    else if (o.y <= top && o.y >= base) t = 320; // dentro de la capa: justo delante
    if (!(t > 0 && t < 9000) || t > this.terrainHit(o, d, 9000)) { out.x = NaN; out.z = NaN; return out; }
    out.x = o.x + d.x * t; out.z = o.z + d.z * t;
    return out;
  }
}
