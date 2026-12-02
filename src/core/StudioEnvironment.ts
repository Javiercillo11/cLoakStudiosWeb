import * as THREE from 'three/webgpu';

/**
 * HDRI de estudio (plan §4.1, §13.6) — PLACEHOLDER EN TIEMPO REAL.
 * Caja negra con softboxes emisivos (key, fill, rim strip) pre-filtrada con PMREM.
 * Se sustituirá por el HDRI equirectangular de 2K/32 bits renderizado en Blender
 * (`public/assets/studio.hdr`), con el mismo rig documentado en art-direction/.
 */
export function buildStudioEnvironment(renderer: THREE.WebGPURenderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x000000);
  const box = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: 0x020202, side: THREE.BackSide }));
  env.add(box);

  const softbox = (w: number, h: number, intensity: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
    return m;
  };
  softbox(2.2, 7, 14, [-6, 1.2, 4]); // key: alto, lateral → reflejo alargado
  softbox(3, 3.5, 1.2, [7, -0.5, 3]); // fill: bajo
  softbox(0.35, 8, 22, [4.5, 0.5, -6]); // rim strip
  softbox(6, 0.25, 6, [0, 5.5, 2]); // tira cenital fina

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.0, 0.1, 100);
  pmrem.dispose();
  box.geometry.dispose();
  return rt.texture;
}
