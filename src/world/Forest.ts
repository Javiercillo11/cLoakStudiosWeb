// @ts-nocheck — TSL
import * as THREE from 'three/webgpu';
import { float, instanceIndex, mix, normalize, positionLocal, texture, transformNormalToView, uv, vec3, hash } from 'three/tsl';
import type { Terrain } from './Terrain';
import { forestAt } from './zones';

/** Silueta de abeto cargado de nieve (vista lateral) y copa vista desde arriba, en una sola textura. */
function treeAtlas(): THREE.CanvasTexture {
  const S = 256, c = document.createElement('canvas');
  c.width = S * 2; c.height = S;
  const g = c.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  // lateral: pisos de ramas oscuros con nieve encima
  const tiers = 9;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y0 = S * (0.04 + t * 0.82), hh = S * 0.17, half = S * (0.035 + t * 0.4) * (0.9 + rnd() * 0.2);
    g.fillStyle = `rgb(${58 + rnd() * 20},${62 + rnd() * 20},${66 + rnd() * 20})`;
    g.beginPath(); g.moveTo(S / 2, y0); g.lineTo(S / 2 + half, y0 + hh); g.lineTo(S / 2 - half, y0 + hh); g.closePath(); g.fill();
    g.fillStyle = 'rgb(236,239,242)';
    g.beginPath(); g.moveTo(S / 2, y0 - 2); g.lineTo(S / 2 + half * 0.82, y0 + hh * 0.72); g.lineTo(S / 2 + half * 0.3, y0 + hh * 0.5); g.lineTo(S / 2 - half * 0.25, y0 + hh * 0.62); g.lineTo(S / 2 - half * 0.8, y0 + hh * 0.74); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgb(50,50,52)';
  g.fillRect(S / 2 - 4, S * 0.9, 8, S * 0.1);
  // cenital: estrella de ramas nevadas
  g.save(); g.translate(S * 1.5, S / 2);
  for (let k = 0; k < 14; k++) {
    g.rotate((Math.PI * 2) / 14);
    const len = S * (0.36 + rnd() * 0.1);
    g.fillStyle = k % 2 ? 'rgb(226,230,234)' : 'rgb(96,100,106)';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(len, -S * 0.07); g.lineTo(len * 1.05, S * 0.07); g.closePath(); g.fill();
  }
  g.fillStyle = 'rgb(240,242,245)'; g.beginPath(); g.arc(0, 0, S * 0.14, 0, Math.PI * 2); g.fill();
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Tres tarjetas por árbol: dos verticales cruzadas y una horizontal para la vista desde arriba. */
function impostorGeometry() {
  const p: number[] = [], u: number[] = [], n: number[] = [], idx: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], u0: number, u1: number, nor: number[]) => {
    const k = p.length / 3;
    p.push(...a, ...b, ...c, ...d); u.push(u0, 0, u1, 0, u1, 1, u0, 1);
    for (let i = 0; i < 4; i++) n.push(...nor);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], 0, 0.5, [0, 0.6, 1]);
  quad([0, 0, -0.5], [0, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5], 0, 0.5, [1, 0.6, 0]);
  quad([-0.42, 0.3, 0.42], [0.42, 0.3, 0.42], [0.42, 0.3, -0.42], [-0.42, 0.3, -0.42], 0.5, 1, [0, 1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setIndex(idx);
  return g;
}

export const FOREST_SPAN = 16400;

/** Máscara de densidad de bosque (512², R8) para oscurecer el suelo bajo las copas en el material del terreno. */
export function forestMask(terrain: Terrain): THREE.DataTexture {
  const N = 512, data = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    data[j * N + i] = forestAt(terrain, ((i + 0.5) / N - 0.5) * FOREST_SPAN, ((j + 0.5) / N - 0.5) * FOREST_SPAN) * 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Bosque de abetos instanciados. La siembra es función pura del terreno (misma rejilla, misma semilla),
 * así que el bosque es idéntico en cada vuelta. Árboles como impostores de tarjetas, baratos en móvil.
 */
export function createForest(terrain: Terrain, maxTrees: number): THREE.InstancedMesh {
  const STEP = 12, R = 8200;
  const hsh = (a: number, b: number) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const spots: number[] = [];
  const COARSE = 10; // primero celdas de 120 m: la mayor parte del terreno no tiene bosque
  for (let cj = -R / (STEP * COARSE); cj < R / (STEP * COARSE); cj++) for (let ci = -R / (STEP * COARSE); ci < R / (STEP * COARSE); ci++) {
    const x0 = ci * STEP * COARSE, z0 = cj * STEP * COARSE, half = STEP * COARSE * 0.5;
    if (forestAt(terrain, x0 + half, z0 + half) <= 0 && forestAt(terrain, x0, z0) <= 0 && forestAt(terrain, x0 + half * 2, z0 + half * 2) <= 0) continue;
    for (let j = 0; j < COARSE; j++) for (let i = 0; i < COARSE; i++) {
      const gi = ci * COARSE + i, gj = cj * COARSE + j;
      const x = (gi + hsh(gi, gj)) * STEP, z = (gj + hsh(gj + 91, gi - 17)) * STEP;
      const d = forestAt(terrain, x, z);
      if (d > hsh(gi * 3 + 1, gj * 5 + 2)) spots.push(x, terrain.heightAt(x, z), z, 13 + 15 * hsh(gi + 5, gj + 9) * (0.6 + 0.4 * d), hsh(gi - 3, gj + 4));
    }
  }
  let count = spots.length / 5;
  const stride = Math.max(1, Math.ceil(count / maxTrees));
  const mesh = new THREE.InstancedMesh(impostorGeometry(), undefined, Math.ceil(count / stride));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let k = 0;
  for (let i = 0; i < count; i += stride) {
    const o = i * 5, h = spots[o + 3] * (stride > 1 ? 1.12 : 1);
    q.setFromAxisAngle(up, spots[o + 4] * Math.PI);
    m.compose(t.set(spots[o], spots[o + 1] - 0.6, spots[o + 2]), q, s.set(h * 0.56, h, h * 0.56));
    mesh.setMatrixAt(k++, m);
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;

  const atlas = treeAtlas();
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, metalness: 0, roughness: 0.92 });
  const tx = texture(atlas, uv());
  const tone = mix(float(0.82), float(1.08), hash(instanceIndex));
  mat.colorNode = tx.rgb.mul(tone);
  mat.opacityNode = tx.a;
  // normales abombadas hacia arriba: las tarjetas reciben la luz como una copa, no como un plano
  mat.normalNode = transformNormalToView(normalize(vec3(positionLocal.x, float(0.9), positionLocal.z)));
  mesh.material = mat;
  return mesh;
}
