import * as THREE from 'three/webgpu';
import type { Card } from '../ui/state.svelte';
import { CLOUD_LAYERS, SUNSET_HOUR } from './Telemetry';
import { CloudProbe, cloudCard, type LayerParams } from './CloudProbe';
import { constellationAt, localSiderealTime } from './stars';
import { MOUNTAIN_LAT, MOUNTAIN_LON, localHour, sunAzimuth, sunElevation, worldToGeo, wrap01 } from '../world/journey';
import type { Terrain } from '../world/Terrain';
import { forestAt, riverDistance, slopeAt } from '../world/zones';

const dec = (v: number, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');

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

  /** Ficha del punto señalado, o null si no hay nada que contar. */
  pick(camera: THREE.PerspectiveCamera, x: number, y: number, p: number): Card | null {
    const { origin: o, dir: d } = this.ray(camera, x, y);
    const q = wrap01(p), hour = localHour(q), ctx = this.ctx;
    const tGround = this.terrainHit(o, d);

    // sol
    const el = sunElevation(q);
    if (el > -0.5 && d.dot(ctx.sunDir) > Math.cos((2.4 * Math.PI) / 180)) {
      const mins = hour < SUNSET_HOUR ? Math.round((SUNSET_HOUR - hour) * 60) : 0;
      return { x, y, title: 'Sol', lines: [['Elevación', `${dec(el)}°`], ['Azimut', `${dec(sunAzimuth(q), 0)}°`], ['Ocaso', mins > 0 ? `en ${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min` : 'inminente']] };
    }

    // nube
    const hit = ctx.probe.march(o.x, o.y, o.z, d.x, d.y, d.z, Math.min(tGround, 16000), ctx.layers(), ctx.wind(), (a, b) => ctx.terrain.heightAt(a, b), ctx.holeAt);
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
      if (slopeAt(ctx.terrain, hx, hz, 24) > 1.05) {
        return { x, y, title: 'Roca · ortogneis', lines: [['Edad', '≈ 290 millones de años'], ['Origen', 'granito varisco metamorfizado'], ['Plegamiento', 'alpino, hace ≈ 35 Ma'], ['Altitud', `${alt} m`]] };
      }
      return null;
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

  /** Punto (x, z) donde el rayo corta la superficie del mar de nubes, para abrir el hueco. NaN si no lo corta. */
  seaPoint(camera: THREE.PerspectiveCamera, x: number, y: number, out: { x: number; z: number }) {
    const { origin: o, dir: d } = this.ray(camera, x, y);
    const top = CLOUD_LAYERS.sea.top - 110, base = CLOUD_LAYERS.sea.base;
    let t = NaN;
    if (o.y > top && d.y < -0.01) t = (top - o.y) / d.y; // desde arriba: sobre la superficie
    else if (o.y <= top && o.y >= base) t = 320; // dentro de la capa: justo delante
    if (!(t > 0 && t < 9000) || t > this.terrainHit(o, d, 9000)) { out.x = NaN; out.z = NaN; return out; }
    out.x = o.x + d.x * t; out.z = o.z + d.z * t;
    return out;
  }
}
