import * as THREE from 'three/webgpu';

const N = 256;
/** Lado del campo en metros (se repite fuera; el mar de nubes es mucho mayor que la zona interactiva). */
export const HOLE_SPAN = 12000;

/**
 * Hueco del cursor en el mar de nubes: campo 2D de 256² que resta densidad.
 * Vive en «espacio de viento»: se desplaza con las nubes y se disipa solo en unos segundos.
 */
export class HoleField {
  readonly texture: THREE.DataTexture;
  private data = new Uint8Array(N * N);
  private field = new Float32Array(N * N);
  private energy = 0;
  /** segundos que tarda un hueco en cerrarse a ~1/3 */
  decay = 3.2;

  constructor() {
    const t = new THREE.DataTexture(this.data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.needsUpdate = true;
    this.texture = t;
  }

  /**
   * @param x,z punto de mundo donde el rayo del cursor corta el mar de nubes (o NaN si no lo corta)
   * @param windX,windZ desplazamiento acumulado del viento (el mismo que usa el shader)
   * @param radius radio del hueco en metros
   */
  update(dt: number, x: number, z: number, windX: number, windZ: number, radius = 360, rate = 3.0) {
    const f = this.field;
    if (this.energy > 0.001) {
      const k = Math.exp(-dt / this.decay);
      let e = 0;
      for (let i = 0; i < f.length; i++) { f[i] *= k; if (f[i] > e) e = f[i]; }
      this.energy = e;
    }
    if (Number.isFinite(x)) {
      const cell = HOLE_SPAN / N;
      const cx = (x + windX) / cell + N / 2, cz = (z + windZ) / cell + N / 2, r = radius / cell, R = Math.ceil(r);
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const dx = Math.floor(cx) + i + 0.5 - cx, dz = Math.floor(cz) + j + 0.5 - cz;
        const d = Math.hypot(dx, dz) / r;
        if (d >= 1) continue;
        const w = (1 - d * d) * (1 - d * d);
        const k = (((Math.floor(cz) + j) % N) + N) % N * N + ((((Math.floor(cx) + i) % N) + N) % N);
        f[k] = Math.min(1, f[k] + w * rate * dt);
      }
      this.energy = Math.max(this.energy, 0.01);
    }
    if (this.energy > 0.001 || this.dirty) {
      const d = this.data;
      for (let i = 0; i < f.length; i++) d[i] = f[i] * 255;
      this.texture.needsUpdate = true;
      this.dirty = this.energy > 0.001;
    }
  }
  private dirty = false;

  /** Valor del campo en un punto de mundo (para la sonda de CPU). */
  sample(x: number, z: number, windX: number, windZ: number) {
    const cell = HOLE_SPAN / N;
    const i = ((Math.floor((x + windX) / cell + N / 2) % N) + N) % N, j = ((Math.floor((z + windZ) / cell + N / 2) % N) + N) % N;
    return this.field[j * N + i];
  }
}
