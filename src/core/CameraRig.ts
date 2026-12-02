import * as THREE from 'three/webgpu';
import { smoothstep } from './Timeline';

/**
 * Cámara (plan §3.2, §13.4).
 * PLACEHOLDER: las claves de abajo son un blockout hasta que exista la cámara
 * del animatic de Blender. Cuando llegue `public/assets/camera.glb`, se usa
 * `useGltfCamera()` y la cámara pasa a `mixer.setTime(progress * duración)`.
 * Las interacciones (cursor) se suman encima como offset suavizado.
 */
type Key = { t: number; pos: [number, number, number]; look: [number, number, number]; mm: number };

const KEYS: Key[] = [
  { t: 0.0, pos: [0, 0, 14], look: [0, 0, 0], mm: 50 },
  { t: 0.1, pos: [0, 0, 13], look: [0, 0, 0], mm: 50 },
  { t: 0.24, pos: [0.4, 0.1, 11], look: [0, 0, 0], mm: 50 },
  { t: 0.31, pos: [0, 0.3, 12.5], look: [0, 0, 0], mm: 60 },
  { t: 0.39, pos: [0, 0.15, 12], look: [0, 0, 0], mm: 65 },
  { t: 0.47, pos: [2.6, -0.5, 6.5], look: [0, 0.1, 0], mm: 65 },
  { t: 0.52, pos: [0.55, 0.45, 1.45], look: [0.12, 0.5, 0.17], mm: 100 },
  { t: 0.58, pos: [-0.3, 0.05, 1.15], look: [-0.18, 0.15, 0.17], mm: 110 },
  { t: 0.62, pos: [0, -0.2, 13], look: [0, -0.4, 0], mm: 65 },
  { t: 0.67, pos: [0.4, -0.1, 12], look: [0, -0.3, 0], mm: 65 },
  { t: 0.72, pos: [0.7, 0.6, 5], look: [0, 0.35, 0], mm: 70 },
  { t: 0.78, pos: [0, 0.2, 10], look: [0, 0, 0], mm: 45 },
  { t: 0.88, pos: [0, 0, 11], look: [0, 0, 0], mm: 45 },
  { t: 1.0, pos: [0, 0, 14], look: [0, 0, 0], mm: 45 },
];

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private readonly look = new THREE.Vector3();
  private readonly offset = new THREE.Vector2();
  private readonly pointer = new THREE.Vector2();
  private mixer: THREE.AnimationMixer | null = null;
  private clipDuration = 0;
  private gltfCamera: THREE.PerspectiveCamera | null = null;
  focusDistance = 10;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.02, 200);
    this.camera.filmGauge = 36;
  }

  setPointer(x: number, y: number) {
    this.pointer.set(x, y);
  }

  useGltfCamera(cam: THREE.PerspectiveCamera, mixer: THREE.AnimationMixer, duration: number) {
    this.gltfCamera = cam;
    this.mixer = mixer;
    this.clipDuration = duration;
  }

  update(p: number, dt: number, macro: number) {
    const cam = this.camera;
    if (this.mixer && this.gltfCamera) {
      this.mixer.setTime(p * this.clipDuration);
      this.gltfCamera.updateWorldMatrix(true, false);
      cam.position.setFromMatrixPosition(this.gltfCamera.matrixWorld);
      cam.quaternion.setFromRotationMatrix(this.gltfCamera.matrixWorld);
      cam.fov = this.gltfCamera.fov;
    } else {
      let i = 0;
      while (i < KEYS.length - 2 && p > KEYS[i + 1].t) i++;
      const a = KEYS[i];
      const b = KEYS[i + 1];
      const e = smoothstep(0, 1, (p - a.t) / (b.t - a.t));
      cam.position.set(a.pos[0] + (b.pos[0] - a.pos[0]) * e, a.pos[1] + (b.pos[1] - a.pos[1]) * e, a.pos[2] + (b.pos[2] - a.pos[2]) * e);
      this.look.set(a.look[0] + (b.look[0] - a.look[0]) * e, a.look[1] + (b.look[1] - a.look[1]) * e, a.look[2] + (b.look[2] - a.look[2]) * e);
      cam.setFocalLength(a.mm + (b.mm - a.mm) * e);
      // offset de cursor suavizado (más pequeño en macro para no marear)
      const amp = 0.12 * (1 - macro * 0.85);
      const k = 1 - Math.exp(-dt * 2.5);
      this.offset.x += (this.pointer.x * amp - this.offset.x) * k;
      this.offset.y += (this.pointer.y * amp - this.offset.y) * k;
      cam.position.x += this.offset.x;
      cam.position.y += this.offset.y;
      cam.lookAt(this.look);
      this.focusDistance = cam.position.distanceTo(this.look);
    }
    cam.updateProjectionMatrix();
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
