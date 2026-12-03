import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { asset, retry } from './assets';

let ktx2: KTX2Loader | null = null;
let gltf: GLTFLoader | null = null;

/** Debe llamarse una vez, con el renderer ya inicializado (KTX2 necesita saber qué formatos acepta la GPU). */
export function initLoaders(renderer: THREE.WebGPURenderer) {
  ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(renderer);
  gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

/** Mapa de datos (normal, oclusión, curvatura) en KTX2: lineal, con mipmaps propios. */
export async function loadDataMap(path: string): Promise<THREE.Texture> {
  const tex = await retry(() => ktx2!.loadAsync(asset(path)));
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 16;
  return tex;
}

/** Geometría de una malla glTF comprimida con meshopt (solo posiciones); calcula las normales de vértice. */
export async function loadGeometry(path: string): Promise<THREE.BufferGeometry> {
  const file = await retry(() => gltf!.loadAsync(asset(path)));
  let found: THREE.Mesh | null = null;
  file.scene.updateMatrixWorld(true);
  file.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !found) found = o as THREE.Mesh; });
  if (!found) throw new Error(`Sin malla en ${path}`);
  const mesh = found as THREE.Mesh, g = mesh.geometry;
  // las posiciones llegan cuantizadas a 16 bits con la escala en el nodo: primero a float, después la transformación
  const p = g.getAttribute('position');
  const f = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); f[i * 3] = v.x; f[i * 3 + 1] = v.y; f[i * 3 + 2] = v.z; }
  g.setAttribute('position', new THREE.BufferAttribute(f, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Textura de material en mosaico (KTX2): albedo en sRGB o datos lineales, con repetición. */
export async function loadTile(path: string, srgb: boolean): Promise<THREE.Texture> {
  const tex = await retry(() => ktx2!.loadAsync(asset(path)));
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  return tex;
}
