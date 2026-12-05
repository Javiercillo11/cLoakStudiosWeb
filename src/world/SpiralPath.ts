import { altitude, keyed, spiralAngle, wrap01 } from './journey';
import type { Terrain } from './Terrain';

const SAMPLES = 1536;
const EYE = 3; // la altitud 0 del altímetro es la cámara a 3 m del suelo del valle

// Dirección de cámara por plano (provisional: la versión definitiva es la curva ajustada en Blender).
// Distancia horizontal a la roca.
const clearance = keyed([
  [0, 260], [0.08, 620], [0.16, 820], [0.22, 1350], [0.3, 1550], [0.38, 1250], [0.42, 1150], [0.47, 1150], [0.53, 1150],
  [0.58, 1500], [0.615, 1900], [0.66, 1500], [0.72, 1250], [0.8, 1200], [0.92, 1100], [1, 900],
]);
// Altura del punto del eje al que mira la cámara: la cima arriba, el cuerpo de la montaña al bajar.
// Entre el 29 % y el 38 % la cámara va justo bajo el techo de nubes: mira ≈ 9° hacia abajo para que la imagen sea
// montaña y el techo quede en una franja estrecha arriba. (El 25 % conserva su valor: el tramo 1 ya está renderizado.)
const aimHeight = keyed([[0, 2700], [0.08, 2640], [0.2, 2350], [0.25, 2044.4], [0.29, 1400], [0.38, 1400], [0.43, 2050], [0.47, 2150], [0.53, 1950], [0.6, 1600], [0.8, 1320], [0.92, 1250], [1, 1200]]);
// Adelanto del objetivo en el sentido de la marcha, como fracción del radio (0 = el eje exacto).
const aimLead = keyed([[0, 0.02], [0.2, 0.1], [0.5, 0.12], [0.9, 0.1], [1, 0.06]]);

// Despeje mínimo: horizontal (ningún terreno más alto que la cámara a menos de esta distancia) y vertical.
// Amplio a propósito: la montaña se contempla desde fuera, nunca se roza.
const sideClear = keyed([[0, 260], [0.8, 260], [0.92, 120], [1, 14]]);
const underClear = keyed([[0, 140], [0.8, 140], [0.9, 50], [0.97, 10], [1, 2]]);

export interface Pose { x: number; y: number; z: number; tx: number; ty: number; tz: number }

/**
 * Hélice cónica provisional calculada sobre el mapa de alturas:
 * θ(p) = 3·2π·p (antihorario), y(p) = altitud, r(p) = sección de la montaña a esa altura + distancia de plano.
 * Es función pura de p. La versión definitiva es la curva ajustada en Blender (SpiralCamera).
 */
export class SpiralPath {
  private radius = new Float32Array(SAMPLES + 1);
  /** Altura del terreno donde acaba el recorrido: el 0 del altímetro. */
  readonly floor: number;

  constructor(private terrain: Terrain) {
    const P = (i: number) => Math.min(i / SAMPLES, 0.999999);
    // suelo de referencia provisional: el valle al final del recorrido (se recalcula al terminar)
    let floor = terrain.heightAt(5900, 0);
    const raw = new Float32Array(SAMPLES + 1);
    for (let i = 0; i <= SAMPLES; i++) {
      const p = P(i), th = spiralAngle(p), y = altitude(p);
      // radio de la sección de la montaña a la altura y, mirando desde fuera hacia el eje
      let rs = 0;
      for (let r = 5000; r > 0; r -= 20) {
        if (terrain.heightAt(Math.cos(th) * r, -Math.sin(th) * r) >= y - 6) { rs = r; break; }
      }
      raw[i] = Math.min(6700, rs + clearance(p));
    }
    const smooth = (src: Float32Array, dst: Float32Array) => {
      const R = 22, sigma = 8;
      for (let i = 0; i <= SAMPLES; i++) {
        let s = 0, w = 0;
        for (let k = -R; k <= R; k++) {
          const j = Math.min(SAMPLES, Math.max(0, i + k)), g = Math.exp(-(k * k) / (2 * sigma * sigma));
          s += src[j] * g; w += g;
        }
        dst[i] = s / w;
      }
    };
    // suavizado gaussiano: la roca es rugosa, la cámara no
    smooth(raw, this.radius);

    // Despeje garantizado: todo el terreno a menos de `side` metros en horizontal queda al menos `under` metros
    // por debajo de la cámara. Si no, la cámara se abre hacia fuera. Así nunca roza una loma ni deja de bajar.
    const tmp = new Float32Array(SAMPLES + 1);
    const highest = (th: number, r: number, side: number) => {
      const cx = Math.cos(th) * r, cz = -Math.sin(th) * r, step = Math.max(12, side / 4);
      let m = -Infinity;
      for (let dz = -side; dz <= side; dz += step) for (let dx = -side; dx <= side; dx += step) {
        if (dx * dx + dz * dz > side * side) continue;
        const h = terrain.heightAt(cx + dx, cz + dz);
        if (h > m) m = h;
      }
      return m;
    };
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i <= SAMPLES; i++) {
        const p = P(i), th = spiralAngle(p), y = altitude(p) + floor + EYE, side = sideClear(p), under = underClear(p);
        let r = this.radius[i];
        while (r < 7100 && highest(th, r, side) > y - under) r += 20;
        this.radius[i] = r;
      }
      // envolvente superior suave: dilatación (máximo en ventana) y después gaussiana del mismo ancho.
      // El resultado es continuo y nunca queda por debajo del radio exigido.
      const W = 22;
      for (let i = 0; i <= SAMPLES; i++) {
        let m = 0;
        for (let k = -W; k <= W; k++) m = Math.max(m, this.radius[Math.min(SAMPLES, Math.max(0, i + k))]);
        tmp[i] = m;
      }
      smooth(tmp, this.radius);
      const th1 = spiralAngle(P(SAMPLES));
      floor = terrain.heightAt(Math.cos(th1) * this.radius[SAMPLES], -Math.sin(th1) * this.radius[SAMPLES]);
    }
    this.floor = floor;
  }

  private r(p: number) {
    const f = wrap01(p) * SAMPLES, i = Math.min(SAMPLES - 1, f | 0), t = f - i;
    return this.radius[i] * (1 - t) + this.radius[i + 1] * t;
  }

  /** Posición y objetivo de la cámara en p. Escribe en `out` para no crear objetos por frame. */
  pose(p: number, out: Pose): Pose {
    const q = wrap01(p), th = spiralAngle(q), r = this.r(q);
    const cx = Math.cos(th), sz = -Math.sin(th);
    out.x = cx * r; out.z = sz * r;
    // sobre el valle la cámara sigue el suelo para no atravesarlo
    const ground = this.terrain.heightAt(out.x, out.z);
    out.y = Math.max(altitude(q) + this.floor + EYE, ground + EYE + 1.5);

    // La cámara gira alrededor de la montaña mirándola siempre: el objetivo está sobre el eje, a la altura del
    // cuerpo de la montaña que queda a la vista, con un ligero adelanto en el sentido de la marcha.
    const txn = -Math.sin(th), tzn = -Math.cos(th);
    const lead = aimLead(q) * r;
    out.tx = txn * lead; out.tz = tzn * lead;
    out.ty = aimHeight(q);
    return out;
  }
}
