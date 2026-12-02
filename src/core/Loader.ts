import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Cola de carga por actos (plan §6.3): KTX2 + meshopt, precompilación de
 * shaders y subida escalonada de texturas a la GPU (una por frame).
 */
export class Loader {
  readonly gltf: GLTFLoader;
  private readonly uploads: THREE.Texture[] = [];

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
    this.gltf = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  /** Carga opcional: si el asset aún no existe (placeholder), devuelve null. */
  async tryGltf(url: string) {
    try {
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok || !(head.headers.get('content-type') ?? '').match(/gltf|octet|model/)) return null;
      return await this.gltf.loadAsync(url);
    } catch {
      return null;
    }
  }

  queueUpload(tex: THREE.Texture) {
    this.uploads.push(tex);
  }

  /** Llamar una vez por frame: sube como mucho una textura. */
  tick() {
    const t = this.uploads.shift();
    if (t) this.renderer.initTexture(t);
  }

  /** Precompila todo lo de la escena (evita tirones de 100–500 ms al aparecer). */
  async precompile(scene: THREE.Scene, camera: THREE.Camera) {
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    await this.renderer.compileAsync(scene, camera);
    for (const o of hidden) o.visible = false;
  }
}
