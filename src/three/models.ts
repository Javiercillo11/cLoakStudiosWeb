import type { Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<Group>>();
const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

/** Carga (una sola vez) un GLB de /assets/3d. */
export function loadModel(name: string): Promise<Group> {
  let p = cache.get(name);
  if (!p) {
    p = loader.loadAsync(`${base}assets/3d/${name}.glb`).then((g) => g.scene);
    cache.set(name, p);
  }
  return p;
}
