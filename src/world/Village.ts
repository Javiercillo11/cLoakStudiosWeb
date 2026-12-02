// @ts-nocheck — TSL
import * as THREE from 'three/webgpu';
import { cameraPosition, float, instancedBufferAttribute, length, positionWorld, uv, vec3 } from 'three/tsl';
import { sstep } from '../core/tsl';
import { env } from './Atmosphere';
import type { Terrain } from './Terrain';

/**
 * Pueblo del valle: casas bajas con tejado nevado y luces lejanas. De noche las luces son puntos emisivos
 * blancos (con una calidez casi imperceptible) que el bloom convierte en halos.
 */
export class Village {
  readonly group = new THREE.Group();
  /** Posiciones de las luces (para la telemetría y el hover). */
  readonly center: THREE.Vector3;

  constructor(terrain: Terrain, houseMaterial: THREE.Material) {
    const [vx, vz] = terrain.meta.village;
    this.center = new THREE.Vector3(vx, terrain.heightAt(vx, vz), vz);
    let seed = 20261202;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

    // casas: prisma con tejado a dos aguas; calles a lo largo del valle
    const houses = 46;
    const geo = new THREE.BufferGeometry();
    const w = 0.5, h = 0.5, r = 0.9;
    // caja (sin base) + tejado
    const v = [
      -w, 0, -w, w, 0, -w, w, h, -w, -w, h, -w, // norte
      w, 0, w, -w, 0, w, -w, h, w, w, h, w, // sur
      -w, 0, w, -w, 0, -w, -w, h, -w, -w, h, w, // oeste
      w, 0, -w, w, 0, w, w, h, w, w, h, -w, // este
      -w * 1.12, h, -w * 1.12, w * 1.12, h, -w * 1.12, w * 1.12, r, 0, -w * 1.12, r, 0, // faldón norte
      w * 1.12, h, w * 1.12, -w * 1.12, h, w * 1.12, -w * 1.12, r, 0, w * 1.12, r, 0, // faldón sur
    ];
    const idx: number[] = [];
    for (let q = 0; q < 6; q++) idx.push(q * 4, q * 4 + 2, q * 4 + 1, q * 4, q * 4 + 3, q * 4 + 2);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(geo, houseMaterial, houses);
    const lightPos: number[] = [], lightLum: number[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    // el valle corre tangente a la montaña: las calles siguen esa dirección
    const along = new THREE.Vector2(-vz, vx).normalize(), across = new THREE.Vector2(vx, vz).normalize();
    for (let i = 0; i < houses; i++) {
      const a = (rnd() - 0.5) * 520, c = (rnd() - 0.5) * 170 + Math.sin(a / 90) * 30;
      const x = vx + along.x * a + across.x * c, z = vz + along.y * a + across.y * c;
      const y = terrain.heightAt(x, z) - 0.4;
      const sx = 7 + rnd() * 6, sy = 5 + rnd() * 5, sz = 9 + rnd() * 8;
      q.setFromAxisAngle(up, Math.atan2(along.x, along.y) + (rnd() - 0.5) * 0.5);
      m.compose(t.set(x, y, z), q, s.set(sx, sy, sz));
      mesh.setMatrixAt(i, m);
      // una o dos ventanas encendidas por casa, y alguna farola
      const k = 1 + (rnd() > 0.55 ? 1 : 0);
      for (let j = 0; j < k; j++) { lightPos.push(x + (rnd() - 0.5) * sx, y + sy * (0.25 + rnd() * 0.35), z + (rnd() - 0.5) * sz); lightLum.push(0.5 + rnd() * 0.9); }
      if (rnd() > 0.6) { lightPos.push(x + across.x * 14, y + 6, z + across.y * 14); lightLum.push(1.5); }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    // unas pocas luces sueltas valle adelante: granjas aisladas
    for (let i = 0; i < 9; i++) {
      const a = 700 + rnd() * 2600, c = (rnd() - 0.5) * 500;
      const x = vx + along.x * a * (i % 2 ? 1 : -1) + across.x * c, z = vz + along.y * a * (i % 2 ? 1 : -1) + across.y * c;
      lightPos.push(x, terrain.heightAt(x, z) + 4, z); lightLum.push(0.6 + rnd() * 0.6);
    }

    const n = lightLum.length;
    const aPos = new THREE.InstancedBufferAttribute(new Float32Array(lightPos), 3), aLum = new THREE.InstancedBufferAttribute(new Float32Array(lightLum), 1);
    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    mat.sizeAttenuation = false;
    mat.positionNode = instancedBufferAttribute(aPos);
    const l = instancedBufferAttribute(aLum);
    const dist = length(positionWorld.sub(cameraPosition));
    // de lejos son un punto de ~2 px; de cerca crecen hasta un halo
    mat.scaleNode = float(0.0042).add(float(0.022).mul(sstep(900.0, 60.0, dist)));
    const d = length(uv().sub(0.5)).mul(2.0);
    const core = sstep(1.0, 0.0, d).pow(3.0);
    const night = float(1.0).sub(env.day).pow(2.0);
    // la bruma del valle apaga las luces lejanas
    const haze = float(1.0).div(dist.div(4200.0).add(1.0));
    mat.colorNode = vec3(1.0, 0.965, 0.9).mul(l).mul(core).mul(night).mul(haze).mul(40.0);
    mat.opacityNode = float(1.0);
    const lights = new THREE.Sprite(mat);
    lights.count = n;
    lights.frustumCulled = false;
    this.group.add(lights);
  }
}
