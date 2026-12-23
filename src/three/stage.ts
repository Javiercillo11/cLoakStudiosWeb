import {
  BackSide,
  BoxGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Scene,
  type WebGLRenderer,
} from 'three';

const FOV = 28;
/** Distancia de la cámara al plano z = 0, donde un píxel es un píxel. */
export const DIST = 12;

type Box = [color: number, intensity: number, pos: [number, number, number], scale: [number, number, number]];

/**
 * Plató neutro de estudio, el único de la escena: el logo se ve con los colores de su .blend
 * (que también se ilumina solo con un HDRI de estudio) y el aluminio y el vidrio de los
 * dispositivos, con su color real.
 */
const NEUTRAL: Box[] = [
  [0xffffff, 5.5, [0, 10, 3], [12, 0.3, 9]], // gran softbox cenital
  [0xf4f6ff, 3.2, [-9, 4, 9], [8, 7, 0.3]], // relleno frontal izquierdo
  [0xffffff, 7, [11, 1, 2], [0.3, 9, 5]], // tira lateral derecha
  [0xe9ecff, 6, [-10, 2, -6], [0.3, 8, 6]], // contraluz frío
  [0xffffff, 5, [3, 3, 11], [6, 0.35, 0.3]], // tira fina frontal: brillo en cantos y cristal
  [0xffe2c2, 0.8, [-6, -6, 6], [6, 0.3, 6]], // rebote cálido desde abajo, como el de la portada
];

/** Escena única: cámara e iluminación de estudio por entorno. */
export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 1, 40);
  /** Unidades de mundo por píxel CSS en el plano z = 0. */
  unitsPerPx = 0.01;
  /** Luz cenital de los dispositivos; no se ve en la página. */
  private light = new PointLight(0xfff0dc, 0, 0, 2);
  width = 1;
  height = 1;
  pixelRatio = 1;

  constructor(gl: WebGLRenderer) {
    this.camera.position.set(0, 0, DIST);
    this.scene.environment = buildEnvironment(gl, NEUTRAL, 0x0b0b0d);
    this.scene.add(this.light);
  }

  /** Enciende (1) o apaga (0) la luz; a oscuras queda un resto de luz de ambiente. */
  setLight(power: number) {
    this.light.intensity = 15 * power;
    this.scene.environmentIntensity = 0.22 + 0.78 * power;
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.unitsPerPx = (2 * DIST * Math.tan((FOV * Math.PI) / 360)) / height;
    this.setEye(0, 0);
    // Arriba en el centro y algo por delante, para que bañe las caras frontales.
    this.light.position.set(0, this.toWorldY(13), 2.2);
  }

  /** Mueve el ojo sin mover el encuadre: el plano z = 0 se queda quieto y el resto gana paralaje. */
  setEye(x: number, y: number) {
    const { near, far } = this.camera;
    const k = near / DIST;
    const [w, h] = [(this.width * this.unitsPerPx) / 2, (this.height * this.unitsPerPx) / 2];
    this.camera.position.set(x, y, DIST);
    this.camera.projectionMatrix.makePerspective((-w - x) * k, (w - x) * k, (h - y) * k, (-h - y) * k, near, far);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  /** Convierte un punto en píxeles de viewport a coordenadas de mundo en z = 0. */
  toWorldX(px: number) {
    return (px - this.width / 2) * this.unitsPerPx;
  }
  toWorldY(py: number) {
    return -(py - this.height / 2) * this.unitsPerPx;
  }
}

/** Entorno de estudio generado en tiempo de ejecución (0 KB de descarga), prefiltrado con PMREM. */
function buildEnvironment(gl: WebGLRenderer, boxes: Box[], roomColor: number) {
  const env = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const room = new Mesh(box, new MeshBasicMaterial({ color: roomColor, side: BackSide }));
  room.scale.setScalar(40);
  env.add(room);
  for (const [color, intensity, pos, scale] of boxes) {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity) }));
    m.position.set(...pos);
    m.scale.set(...scale);
    env.add(m);
  }
  const pmrem = new PMREMGenerator(gl);
  const tex = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  env.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) (m.material as MeshBasicMaterial).dispose();
  });
  box.dispose();
  return tex;
}
