import * as THREE from 'three/webgpu';
import { uniform, vec3, float, abs, dot, normalView, positionViewDirection, pow, mx_noise_float, positionLocal, time, smoothstep, vec4 } from 'three/tsl';
import type { Story } from '../core/Timeline';
import { local, smoothstep as ss } from '../core/Timeline';

/**
 * Planos 0–1: vacío. El grano y la viñeta viven en el post-procesado.
 * Haz volumétrico barato (plan §4.6): un cilindro con brillo por incidencia
 * y ruido 3D animado. No debe leerse como un cono sólido (§13.2 A).
 */
export class Void {
  readonly beam: THREE.Mesh;
  private readonly intensity = uniform(0);

  constructor() {
    const geo = new THREE.CylinderGeometry(0.22, 0.5, 16, 48, 1, true);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const facing = pow(abs(dot(normalView, positionViewDirection)), float(2.5));
    const n = mx_noise_float(positionLocal.mul(vec3(1.2, 0.25, 1.2)).add(vec3(0, time.mul(-0.05), 0))).mul(0.5).add(0.5);
    const ends = smoothstep(8, 3, abs(positionLocal.y));
    const a = facing.mul(n).mul(ends).mul(this.intensity).mul(0.05);
    mat.colorNode = vec4(vec3(0.85, 0.88, 0.95).mul(a), a);
    this.beam = new THREE.Mesh(geo, mat);
    this.beam.rotation.z = 0.32;
    this.beam.position.set(0.4, 1.2, -1.5);
  }

  update(s: Story) {
    const p = s.progress;
    const v = ss(0.03, 0.1, p) * (1 - ss(0.6, 1, local(p, 'monolith')));
    this.intensity.value = v;
    this.beam.visible = v > 0.001;
  }
}
