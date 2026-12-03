import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { asset } from '../core/assets';

export interface TerrainMeta {
  extent: number;
  maxHeight: number;
  peak: number;
  size: number;
  shoulder: { angle: number; r: number; alt: number };
  river: [number, number][];
  village: [number, number];
}

/**
 * Mapa de alturas de la montaña en CPU y GPU.
 * Convención: x = este, z = sur, y = arriba; la fila 0 del mapa es z = −extent/2.
 */
export class Terrain {
  readonly half: number;
  readonly cell: number;
  /** Altura en metros como textura RedFormat/HalfFloat con filtrado lineal. */
  readonly texture: THREE.DataTexture;
  /** Altura de la zona central (10 km) a 1024²: celdas de ~10 m para las sombras proyectadas. Llega en la etapa B. */
  readonly heroTexture: THREE.DataTexture;
  /** 1 cuando `heroTexture` ya tiene datos. */
  readonly heroReady = uniform(0);

  private constructor(readonly meta: TerrainMeta, readonly heights: Float32Array) {
    this.half = meta.extent / 2;
    this.cell = meta.extent / meta.size;
    const half = new Uint16Array(heights.length);
    for (let i = 0; i < heights.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i]);
    const tex = new THREE.DataTexture(half, meta.size, meta.size, THREE.RedFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    this.texture = tex;
    const hero = new THREE.DataTexture(new Uint16Array(1024 * 1024), 1024, 1024, THREE.RedFormat, THREE.HalfFloatType);
    hero.minFilter = hero.magFilter = THREE.LinearFilter;
    hero.wrapS = hero.wrapT = THREE.ClampToEdgeWrapping;
    hero.needsUpdate = true;
    this.heroTexture = hero;
  }

  /** Descarga la altura fina de la zona central y la sube a la GPU. */
  async loadHero() {
    const buf: ArrayBuffer = await fetch(asset('terrain/hero1024.bin')).then((r) => r.arrayBuffer());
    const raw = new Uint16Array(buf);
    const data = this.heroTexture.image.data as Uint16Array;
    for (let i = 0; i < raw.length; i++) data[i] = THREE.DataUtils.toHalfFloat((raw[i] / 65535) * this.meta.maxHeight);
    this.heroTexture.needsUpdate = true;
    this.heroReady.value = 1;
  }

  static async load(): Promise<Terrain> {
    const [meta, buf] = await Promise.all([
      fetch(asset('terrain/terrain.json')).then((r) => r.json() as Promise<TerrainMeta>),
      fetch(asset('terrain/height512.bin')).then((r) => r.arrayBuffer()),
    ]);
    const raw = new Uint16Array(buf);
    const heights = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) heights[i] = (raw[i] / 65535) * meta.maxHeight;
    return new Terrain(meta, heights);
  }

  /** Altura bilineal en metros. */
  heightAt(x: number, z: number): number {
    const n = this.meta.size;
    const fx = Math.min(n - 1.001, Math.max(0, (x + this.half) / this.cell - 0.5));
    const fz = Math.min(n - 1.001, Math.max(0, (z + this.half) / this.cell - 0.5));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, k = iz * n + ix, h = this.heights;
    return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - tz) + (h[k + n] * (1 - tx) + h[k + n + 1] * tx) * tz;
  }
}
