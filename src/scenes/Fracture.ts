import * as THREE from 'three/webgpu';
import { attribute, positionLocal, vec3, abs, step, max } from 'three/tsl';
import { createStoneMaterial } from '../materials/MonolithMaterial';
import { marble } from '../materials/presets/marble';
import { MONOLITH } from './Monolith';
import type { Story } from '../core/Timeline';

const NX = 6, NY = 17, NZ = 3; // 306 fragmentos
const N = NX * NY * NZ;

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Planos 10–11: fractura y epílogo (plan §4.5, §4.8).
 * PLACEHOLDER: ~300 piezas de rejilla con jitter. La versión final viene de
 * Cell Fracture / Voronoi (Houdini) como animación glTF y se reproduce con
 * mixer.setTime(progress). La coreografía de aquí ya es determinista y
 * reversible, y se dibuja en 1 draw call (InstancedMesh).
 * El material es el mismo que el del monolito (vetas continuas entre
 * fragmentos): cara exterior pulida, cara interior rugosa gris.
 * Epílogo: deriva + empuje del cursor (Rapier llegará en producción).
 */
export class Fracture {
  readonly mesh: THREE.InstancedMesh;
  readonly logo: THREE.Mesh;
  readonly stone;
  private readonly origins = new Float32Array(N * 3);
  private readonly dirs = new Float32Array(N * 3);
  private readonly axes = new Float32Array(N * 3);
  private readonly rnd = new Float32Array(N);
  private readonly push = new Float32Array(N * 3);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();

  constructor() {
    const sx = MONOLITH.w / NX, sy = MONOLITH.h / NY, sz = MONOLITH.d / NZ;
    const geo = new THREE.BoxGeometry(sx * 0.985, sy * 0.985, sz * 0.985);
    const rand = mulberry(20261201);
    let k = 0;
    for (let x = 0; x < NX; x++)
      for (let y = 0; y < NY; y++)
        for (let z = 0; z < NZ; z++, k++) {
          const ox = -MONOLITH.w / 2 + sx * (x + 0.5);
          const oy = -MONOLITH.h / 2 + sy * (y + 0.5);
          const oz = -MONOLITH.d / 2 + sz * (z + 0.5);
          this.origins.set([ox, oy, oz], k * 3);
          this.v.set(ox + (rand() - 0.5) * 0.4, oy * 0.6 + (rand() - 0.5) * 0.4, oz * 3 + (rand() - 0.5) * 0.8).normalize();
          this.dirs.set([this.v.x, this.v.y, this.v.z], k * 3);
          this.v.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
          this.axes.set([this.v.x, this.v.y, this.v.z], k * 3);
          this.rnd[k] = rand();
        }
    geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(this.origins, 3));

    const origin = attribute('aOrigin', 'vec3');
    const p = positionLocal.add(origin);
    const h = vec3(MONOLITH.w / 2, MONOLITH.h / 2, MONOLITH.d / 2).sub(0.004);
    const outer = max(max(step(h.x, abs(p.x)), step(h.y, abs(p.y))), step(h.z, abs(p.z)));
    this.stone = createStoneMaterial(marble, p, outer);
    this.stone.uniforms.polish.value = 1;
    this.mesh = new THREE.InstancedMesh(geo, this.stone.material, N);
    this.mesh.frustumCulled = false;

    // ---- logo dorado (PLACEHOLDER: emblema extruido con bisel real) ----
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.42, 0.55, Math.PI * 2 - 0.55, false);
    shape.absarc(0, 0, 0.29, Math.PI * 2 - 0.55, 0.55, true);
    const lgeo = new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.018, bevelSegments: 4, curveSegments: 64 });
    lgeo.center();
    const gold = new THREE.MeshPhysicalNodeMaterial({ color: new THREE.Color(...marble.gold), metalness: 1, roughness: 0.22, clearcoat: 0.3, clearcoatRoughness: 0.08, anisotropy: 0.35 });
    this.logo = new THREE.Mesh(lgeo, gold);
  }

  /** Empuje del cursor en el epílogo (cuerpo cinemático invisible, simplificado). */
  setCursor(point: THREE.Vector3, radius = 0.8) {
    this.cursor.copy(point);
    this.cursorRadius = radius;
  }
  private cursor = new THREE.Vector3(999, 999, 999);
  private cursorRadius = 0.8;

  update(s: Story, dt: number, crack: number) {
    const f = s.fracture;
    const ep = s.epilogue;
    const visible = f > 0.0 && s.dissolve < 0.999;
    this.mesh.visible = visible;
    this.logo.visible = s.logo > 0.001 && s.dissolve < 0.999;
    this.stone.uniforms.crack.value = Math.max(crack * (1 - f * 0.7), 0);
    if (!visible) return;

    const shrink = 1 - s.dissolve;
    const decay = Math.exp(-dt * 1.8);
    for (let k = 0; k < N; k++) {
      const i = k * 3;
      const r = this.rnd[k];
      // separación escalonada: desde la grieta central hacia fuera
      const stagger = Math.abs(this.origins[i + 1]) / (MONOLITH.h / 2) * 0.25 + r * 0.15;
      let t = (f * 1.4 - stagger) / 1.0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const e = t * t * (3 - 2 * t);
      const dist = e * (0.9 + r * 1.6) + ep * (0.8 + r * 1.2);

      // empuje del cursor solo en el epílogo (no es timeline: decae solo)
      if (ep > 0) {
        this.v.set(this.origins[i] + this.dirs[i] * dist + this.push[i], this.origins[i + 1] + this.dirs[i + 1] * dist + this.push[i + 1], this.origins[i + 2] + this.dirs[i + 2] * dist + this.push[i + 2]);
        this.a.copy(this.v).sub(this.cursor);
        const d = this.a.length();
        if (d < this.cursorRadius && d > 1e-4) {
          const force = (1 - d / this.cursorRadius) * dt * 1.4;
          this.push[i] += (this.a.x / d) * force;
          this.push[i + 1] += (this.a.y / d) * force;
          this.push[i + 2] += (this.a.z / d) * force;
        }
      }
      this.push[i] *= decay; this.push[i + 1] *= decay; this.push[i + 2] *= decay;

      this.v.set(
        this.origins[i] + this.dirs[i] * dist + this.push[i],
        this.origins[i + 1] + this.dirs[i + 1] * dist + this.push[i + 1],
        this.origins[i + 2] + this.dirs[i + 2] * dist + this.push[i + 2],
      );
      this.a.set(this.axes[i], this.axes[i + 1], this.axes[i + 2]);
      this.q.setFromAxisAngle(this.a, e * (0.6 + r * 2.2) + ep * (0.4 + r));
      this.sc.setScalar(shrink);
      this.m.compose(this.v, this.q, this.sc);
      this.mesh.setMatrixAt(k, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    // el logo emerge como foco desde el centro
    const lp = s.logo;
    this.logo.scale.setScalar((0.6 + 0.4 * lp) * lp * shrink);
    this.logo.rotation.y = (1 - lp) * 1.2 + Math.sin(s.progress * 20) * 0.08;
    this.logo.position.z = 0.2 * lp;
  }
}
