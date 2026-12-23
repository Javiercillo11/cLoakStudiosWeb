import gsap from 'gsap';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Texture,
  type TextureLoader,
} from 'three';
import { EASE } from './ease';
import { type Ground, TILT } from './room';
import { DIST } from './stage';

const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
/** Medidas del soporte real, en cm: una lámina de metacrilato doblada en L, con el cartel echado hacia atrás. */
const CM = { w: 12, h: 14, foot: 5, thick: 0.32, corner: 0.7, bend: 0.55 };
const LEAN = 0.27; // rad
/** Unidades del modelo del móvil por cm: algo menor que el real, para que el protagonista sea el móvil. */
const UNIT = 0.07;
/** Cuánto queda por detrás del móvil (unidades de su modelo). */
const BACK = 0.75;

/** Color de la lámina, el del fondo de su cartel (tools/stands/index.html); si no se indica, negra. */
const COLOR: Record<string, number> = { 'soporte-resenas': 0xf4f4f2 };

type V3 = [number, number, number];

/** Lámina doblada: `front` es la cara del cartel, `body` el resto y `rim` el canto pulido. */
function buildSheet() {
  // Perfil de la cara de fuera, de arriba al final del pie: posición (y, z) y ángulo de avance.
  const path: { y: number; z: number; a: number; s: number }[] = [];
  let [y, z, s] = [0, 0, 0];
  const put = (a: number) => path.push({ y, z, a, s });
  const go = (len: number, a: number) => {
    y -= Math.cos(a) * len;
    z += Math.sin(a) * len;
    s += len;
    put(a);
  };
  /** Tramos con las esquinas redondeadas: más finos donde la curva es más cerrada. */
  const curve = Array.from({ length: 8 }, (_, i) => CM.corner * (1 - Math.cos(((i + 1) * Math.PI) / 16)));
  put(LEAN);
  curve.forEach((c, i) => go(c - (curve[i - 1] ?? 0), LEAN));
  go(CM.h - CM.corner, LEAN);
  const front = path.length - 1;
  const turn = Math.PI / 2 + LEAN;
  for (let i = 1; i <= 10; i++) go((CM.bend * turn) / 10, LEAN - (turn * (i - 0.5)) / 10);
  path[path.length - 1].a = -Math.PI / 2;
  go(CM.foot - CM.corner, -Math.PI / 2);
  for (let i = 7; i >= 0; i--) go(curve[i] - (curve[i - 1] ?? 0), -Math.PI / 2);
  const total = s;
  const low = Math.min(...path.map((p) => p.y));
  const midZ = (Math.min(...path.map((p) => p.z)) + Math.max(...path.map((p) => p.z))) / 2;

  /** Medio ancho a la altura `t` del recorrido: se estrecha en las cuatro esquinas. */
  const half = (t: number) => {
    const d = CM.corner - Math.min(t, total - t, CM.corner);
    return CM.w / 2 - CM.corner + Math.sqrt(Math.max(CM.corner ** 2 - d * d, 0));
  };
  const rows = path.map((p) => {
    const n: V3 = [0, Math.sin(p.a), Math.cos(p.a)];
    const at = (x: number, depth: number): V3 => [x * UNIT, (p.y - low - n[1] * depth) * UNIT, (p.z - midZ - n[2] * depth) * UNIT];
    const w = half(p.s);
    return { n, l: at(-w, 0), r: at(w, 0), bl: at(-w, CM.thick), br: at(w, CM.thick), w, v: 1 - p.s / CM.h };
  });

  const part = () => ({ pos: [] as number[], nor: [] as number[], uv: [] as number[] });
  const parts = { front: part(), body: part(), rim: part() };
  /** Cuadrilátero a-b-c-d en sentido antihorario visto desde fuera, con una normal por vértice. */
  const quad = (p: ReturnType<typeof part>, v: V3[], n: V3[], uv: [number, number][] = []) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      p.pos.push(...v[i]);
      p.nor.push(...n[i]);
      p.uv.push(...(uv[i] ?? [0, 0]));
    }
  };
  const neg = (n: V3): V3 => [-n[0], -n[1], -n[2]];
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]];
    const u = (w: number, side: number) => 0.5 + (side * w) / CM.w;
    quad(i <= front ? parts.front : parts.body, [a.l, b.l, b.r, a.r], [a.n, b.n, b.n, a.n],
      [[u(a.w, -1), a.v], [u(b.w, -1), b.v], [u(b.w, 1), b.v], [u(a.w, 1), a.v]]);
    quad(parts.body, [a.br, b.br, b.bl, a.bl], [neg(a.n), neg(b.n), neg(b.n), neg(a.n)]);
    quad(parts.rim, [a.r, b.r, b.br, a.br], Array(4).fill([1, 0, 0]));
    quad(parts.rim, [a.bl, b.bl, b.l, a.l], Array(4).fill([-1, 0, 0]));
  }
  const [top, end] = [rows[0], rows[rows.length - 1]];
  quad(parts.rim, [top.bl, top.l, top.r, top.br], Array(4).fill([0, Math.cos(LEAN), -Math.sin(LEAN)]));
  quad(parts.rim, [end.l, end.bl, end.br, end.r], Array(4).fill([0, 0, -1]));

  const zs = rows.map((r) => r.l[2]);
  return {
    depth: (Math.max(...zs) - Math.min(...zs)) / 2,
    geo: Object.fromEntries(
      Object.entries(parts).map(([k, p]) => {
        const g = new BufferGeometry();
        g.setAttribute('position', new Float32BufferAttribute(p.pos, 3));
        g.setAttribute('normal', new Float32BufferAttribute(p.nor, 3));
        g.setAttribute('uv', new Float32BufferAttribute(p.uv, 2));
        return [k, g];
      }),
    ) as Record<keyof typeof parts, BufferGeometry>,
  };
}

/** Soporte de mesa con QR y NFC que acompaña al móvil en «Carta digital con QR» y «Placa NFC para reseñas». */
export class Stand {
  readonly root = new Group();
  readonly ground: Ground = { y: 0, x: 0, z: 0, w: 1, d: 1, yaw: 0, shade: 0 };
  private body = new MeshStandardMaterial({ roughness: 0.35 });
  private art = new MeshStandardMaterial({ roughness: 0.42, envMapIntensity: 0.8, emissive: 0xffffff, emissiveIntensity: 0.3 });
  private textures = new Map<string, Promise<Texture>>();
  private depth: number;
  private name = '';
  private swap?: gsap.core.Timeline;
  /** Presencia (0..1) y giro de entrada, animados. */
  private pose = { k: 0, spin: 0 };
  private place = { x: 0, y: 0, s: 1, yaw: 0 };
  /** Mientras se va no cambia de sitio, aunque el hueco ya sea el del servicio siguiente. */
  private leaving = false;

  constructor(private loader: TextureLoader) {
    const { geo, depth } = buildSheet();
    this.depth = depth;
    this.root.add(
      new Mesh(geo.front, this.art),
      new Mesh(geo.body, this.body),
      new Mesh(geo.rim, new MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.25 })),
    );
    this.root.visible = false;
  }

  get shown() {
    return this.pose.k > 0.001;
  }

  private texture(name: string) {
    let t = this.textures.get(name);
    if (!t) {
      t = this.loader.loadAsync(`${base}assets/screens/${name}.webp`).then((tex) => {
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 8;
        return tex;
      });
      this.textures.set(name, t);
    }
    return t;
  }

  /** Cambia de soporte, o lo retira si no se indica ninguno. */
  async show(name = '') {
    if (name === this.name) return;
    this.name = name;
    this.swap?.kill();
    this.leaving = this.shown;
    const tl = (this.swap = gsap.timeline());
    if (this.shown) tl.to(this.pose, { k: 0, duration: 0.25, ease: 'power2.in' });
    if (!name) return;
    const tex = await this.texture(name);
    if (this.name !== name) return; // ya se ha pasado a otro servicio
    tl.add(() => {
      this.leaving = false;
      if (!this.art.map) this.art.needsUpdate = true;
      this.art.map = this.art.emissiveMap = tex;
      this.body.color.set(COLOR[name] ?? 0x0c0c0c);
      this.art.emissiveIntensity = COLOR[name] ? 0.42 : 0.3; // el blanco se apagaba en el lado del muro
      this.pose.spin = -0.9;
    }).to(this.pose, { k: 1, spin: 0, duration: 0.8, ease: EASE }, '+=0.12');
  }

  /**
   * Sitio que le toca: punto de apoyo y escala en unidades de mundo, y giro de reposo. `eye` es la x del ojo:
   * como está más atrás, se corrige para que se vea en `x` y no se meta detrás del móvil.
   */
  aim(x: number, y: number, s: number, yaw: number, eye: number) {
    if (!this.leaving) this.place = { x: eye + ((x - eye) * (DIST + BACK * s)) / DIST, y, s, yaw };
  }

  /** `turn`: giro que se suma al de reposo; `dx`, `dy`: lo que se ha apartado de su sitio; `shade`: su sombra. */
  update(turn: number, dx = 0, dy = 0, shade = 1) {
    const { x, y, s, yaw } = this.place;
    const { k, spin } = this.pose;
    const a = yaw + turn + spin;
    // El suelo está inclinado: más atrás, más arriba.
    const z = -BACK * s;
    this.root.position.set(x + dx, y + dy - z * Math.tan(TILT), z);
    this.root.rotation.set(TILT, a, 0);
    this.root.scale.setScalar(Math.max(s * k, 1e-4));
    Object.assign(this.ground, { y, x, z, w: (CM.w / 2) * UNIT * s, d: this.depth * s, yaw: a, shade: k * shade });
  }
}
