import * as THREE from 'three/webgpu';
import {
  Fn, instancedArray, instanceIndex, uniform, vec3, vec4, float, hash, mix, smoothstep, length, normalize,
  cos, sin, abs, select, sign, uv, varying, pow, mx_noise_vec3, time, step,
} from 'three/tsl';
import { MONOLITH } from './Monolith';
import type { Story } from '../core/Timeline';

/**
 * Planos 1–5 y bucle (plan §4.6). Compute shader TSL.
 * Cada frame la posición se calcula como función PURA de (semilla, progreso):
 * mismo progreso → misma nube, avance y retroceso sin romperse. Encima se suma
 * un buffer de desplazamiento del cursor ("mano en el humo") que decae solo.
 * La deriva ambiental (ruido en el tiempo) es de amplitud mínima.
 */
export class Particles {
  readonly object: THREE.Sprite;
  readonly core: THREE.Sprite;
  private readonly compute: THREE.ComputeNode;
  readonly u = {
    visible: uniform(0),
    alpha: uniform(0),
    spiral: uniform(0),
    compact: uniform(0),
    dissolve: uniform(0),
    rotY: uniform(0),
    cursor: uniform(new THREE.Vector3(999, 999, 999)),
    cursorRadius: uniform(0.9),
    cursorStrength: uniform(1),
    core: uniform(0),
  };

  constructor(readonly count: number) {
    const u = this.u;
    const positions = instancedArray(count, 'vec3');
    const offsets = instancedArray(count, 'vec3');
    const half = vec3(MONOLITH.w / 2, MONOLITH.h / 2, MONOLITH.d / 2);

    const update = Fn(() => {
      const i = instanceIndex;
      const s = vec3(hash(i), hash(i.add(7919)), hash(i.add(104729)));
      const s2 = vec3(hash(i.add(1299709)), hash(i.add(15485863)), hash(i.add(32452843)));

      // dispersión: profundidad real, distribución irregular
      const scatter = s.mul(2).sub(1).mul(vec3(7.5, 4.5, 6.5));
      const drift = mx_noise_vec3(scatter.mul(0.16).add(vec3(0, time.mul(0.025), 0))).mul(0.55);
      const base = scatter.add(drift);

      // gravedad en espiral hacia el centro (plano 4)
      const r = length(base.xz);
      const ang = u.spiral.mul(float(3.2).div(r.add(0.7)));
      const ca = cos(ang);
      const sa = sin(ang);
      const rs = mix(float(1), float(0.16).add(s.x.mul(0.1)), u.spiral);
      const spiral = vec3(
        base.x.mul(ca).sub(base.z.mul(sa)).mul(rs),
        base.y.mul(mix(float(1), float(0.45), u.spiral)),
        base.x.mul(sa).add(base.z.mul(ca)).mul(rs),
      );

      // objetivo: superficie del monolito (plano 5) — placeholder analítico
      // hasta tener el point cloud exportado de Houdini/Blender
      const q = s2.mul(2).sub(1);
      const w = abs(q).mul(vec3(1.0, 0.55, 1.9));
      const isX = w.x.greaterThan(w.y).and(w.x.greaterThan(w.z));
      const isY = w.y.greaterThan(w.x).and(w.y.greaterThan(w.z));
      const isZ = isX.not().and(isY.not());
      const t0 = vec3(select(isX, sign(q.x), q.x), select(isY, sign(q.y), q.y), select(isZ, sign(q.z), q.z)).mul(half);
      const cr = cos(u.rotY);
      const sr = sin(u.rotY);
      const target = vec3(t0.x.mul(cr).add(t0.z.mul(sr)), t0.y, t0.z.mul(cr).sub(t0.x.mul(sr)));

      const delay = s.z.mul(0.35);
      const k = smoothstep(delay, delay.add(0.65), u.compact);
      let pos = mix(spiral, target, k);
      // bucle: el epílogo se disuelve en partículas que se dispersan
      pos = mix(pos, scatter.mul(0.6), u.dissolve);

      // cursor como mano en el humo
      const off = offsets.element(i);
      const d = pos.add(off).sub(u.cursor);
      const dist = length(d);
      const f = float(1).sub(smoothstep(0, u.cursorRadius, dist)).mul(u.cursorStrength).mul(float(1).sub(k));
      off.addAssign(normalize(d.add(vec3(0.0001))).mul(f).mul(0.035));
      off.mulAssign(0.955);

      positions.element(i).assign(pos.add(off));
    });
    this.compute = update().compute(count);

    // ---- render: sprites instanciados, tamaños variados ----
    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    mat.positionNode = positions.toAttribute();
    const rnd = hash(instanceIndex.add(49979687));
    const big = pow(rnd, float(7));
    mat.scaleNode = mix(float(0.006), float(0.045), big);
    const shown = step(hash(instanceIndex.add(86028121)), u.visible);
    const bright = varying(mix(float(0.25), float(1.0), pow(hash(instanceIndex.add(179424673)), float(3))).mul(shown));
    const disc = smoothstep(0.5, 0.0, length(uv().sub(0.5)));
    const tint = vec3(0.86, 0.88, 0.92); // blanco frío, sin color
    const a = disc.mul(bright).mul(u.alpha).mul(mix(float(0.35), float(0.12), big));
    mat.colorNode = vec4(tint.mul(a), a);
    (mat as unknown as { emissiveNode: unknown }).emissiveNode = tint.mul(a).mul(0.5);
    this.object = new THREE.Sprite(mat);
    this.object.count = count;
    this.object.frustumCulled = false;

    // ---- el punto de luz del plano 2 ----
    const coreMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const cd = length(uv().sub(0.5)).mul(2);
    const glow = pow(float(1).sub(smoothstep(0, 1, cd)), float(6)).mul(u.core);
    coreMat.colorNode = vec4(vec3(1, 0.98, 0.95).mul(glow), glow);
    (coreMat as unknown as { emissiveNode: unknown }).emissiveNode = vec3(1, 0.98, 0.95).mul(glow).mul(2.5);
    this.core = new THREE.Sprite(coreMat);
    this.core.scale.setScalar(0.35);
  }

  update(renderer: THREE.WebGPURenderer, s: Story, rotY: number, cursorWorld: THREE.Vector3 | null) {
    const u = this.u;
    u.visible.value = s.particlesVisible;
    u.alpha.value = s.particlesAlpha + s.dissolve * 0.8;
    u.spiral.value = s.spiral;
    u.compact.value = s.compact * (1 - s.dissolve);
    u.dissolve.value = s.dissolve;
    u.rotY.value = rotY;
    u.core.value = s.coreLight;
    if (cursorWorld) u.cursor.value.copy(cursorWorld);
    this.object.visible = u.alpha.value > 0.001;
    this.core.visible = s.coreLight > 0.001;
    if (this.object.visible) renderer.compute(this.compute);
  }
}
