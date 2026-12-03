// @ts-nocheck — TSL
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, dot, float, fract, max, mix, normalize, positionWorld, pow, reflect, texture3D, transformNormalToView, uv, vec3,
} from 'three/tsl';
import { sstep } from '../core/tsl';
import { env, skyColor } from './Atmosphere';
import type { NoiseSet } from './Noise';
import type { Terrain } from './Terrain';

/**
 * Río helado: una cinta de malla sobre el cauce. Orillas de hielo (especular, con grietas) y un canal de
 * deshielo abierto en el centro cuya superficie fluye (mapa de flujo) y refleja el cielo.
 */
export function createRiver(terrain: Terrain, noise: NoiseSet): THREE.Mesh {
  const pts = terrain.meta.river, n = pts.length, W = 46;
  const pos = new Float32Array(n * 2 * 3), uvs = new Float32Array(n * 2 * 2), idx: number[] = [];
  let len = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], c = pts[i];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    if (i > 0) len += Math.hypot(c[0] - pts[i - 1][0], c[1] - pts[i - 1][1]);
    // el nivel del agua es el del fondo del cauce más medio metro; la cinta nunca asoma sobre las orillas
    const y = terrain.heightAt(c[0], c[1]) + 0.7;
    for (let s = 0; s < 2; s++) {
      const k = (i * 2 + s) * 3, o = (s ? 1 : -1) * W * 0.5;
      pos[k] = c[0] - tz * o; pos[k + 1] = y; pos[k + 2] = c[1] + tx * o;
      uvs[(i * 2 + s) * 2] = s; uvs[(i * 2 + s) * 2 + 1] = len / W;
    }
    if (i < n - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
  const u = uv();
  const wp = positionWorld;
  const big = texture3D(noise.shape, vec3(u.y.mul(0.05), 0.31, u.x.mul(0.2))).r;
  // canal abierto serpenteando dentro del cauce
  const centre = float(0.5).add(big.sub(0.5).mul(0.42));
  const channel = sstep(0.2, 0.11, abs(u.x.sub(centre)));
  // agua: ondas que bajan con la corriente
  const flow = env.time.mul(0.06);
  const w1 = texture3D(noise.detail, vec3(u.x.mul(1.7), u.y.mul(0.6).sub(flow), 0.2)).r;
  const w2 = texture3D(noise.detail, vec3(u.x.mul(3.1).add(0.4), u.y.mul(1.3).sub(flow.mul(1.7)), 0.7)).r;
  const cracks = sstep(0.52, 0.47, abs(texture3D(noise.detail, vec3(wp.x.div(14.0), 0.5, wp.z.div(14.0))).r.sub(0.5)).mul(6.0).add(0.3));
  const iceTone = mix(float(0.5), float(0.78), texture3D(noise.shape, vec3(wp.x.div(90.0), 0.2, wp.z.div(90.0))).r);
  const iceCol = vec3(0.9, 0.95, 1.0).mul(iceTone).mul(mix(float(1.0), float(0.7), cracks.mul(0.5)));
  const waterCol = vec3(0.02, 0.024, 0.03);
  mat.colorNode = mix(iceCol, waterCol, channel);
  mat.roughnessNode = mix(mix(float(0.16), float(0.4), cracks), float(0.04), channel);
  const nW = normalize(vec3(w1.sub(0.5).mul(0.22).mul(channel), 1.0, w2.sub(0.5).mul(0.22).mul(channel)));
  mat.normalNode = transformNormalToView(nW);
  // reflejo del cielo por Fresnel: el río «brilla» incluso sin sol directo
  const V = normalize(cameraPosition.sub(wp));
  const R = reflect(V.negate(), nW);
  const fres = pow(float(1.0).sub(max(dot(nW, V), 0.0)), 5.0);
  const sky = skyColor(normalize(vec3(R.x, abs(R.y).add(0.03), R.z)));
  // el sol bajo deja un reguero de destellos sobre el agua y el hielo pulido
  const glitter = pow(max(dot(R, env.keyDir), 0.0), 90.0).mul(env.keyIntensity).mul(mix(float(0.6), float(2.4), channel));
  mat.emissiveNode = sky.mul(mix(mix(float(0.1), float(0.6), fres), mix(float(0.3), float(0.95), fres), channel)).add(env.keyColor.mul(glitter));
  // bordes de la cinta fundidos con la nieve de la orilla
  mat.transparent = true;
  mat.opacityNode = sstep(0.0, 0.14, u.x).mul(sstep(1.0, 0.86, u.x));
  mat.depthWrite = false;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}
