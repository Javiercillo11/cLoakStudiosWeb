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
  type Vector3,
} from 'three';
import { buildCard, CARD } from './card';
import { EASE } from './ease';
import { damp } from './math';
import { type Ground, TILT } from './room';
import { DIST } from './stage';

const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
/** Medidas del soporte real, en cm: una lámina de metacrilato doblada en L, con el cartel echado hacia atrás. */
const CM = { w: 12, h: 14, foot: 5, thick: 0.32, corner: 0.7, bend: 0.55 };
const LEAN = 0.27; // rad
/** Unidades del modelo del móvil por cm: algo menor que el real, para que el protagonista sea el móvil. */
const UNIT = 0.07;
/** Segundos que la tarjeta enseña cada cara, y lo que tarda en darse la vuelta. */
const FLIP = { hold: 3.2, turn: 1.1 };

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

/**
 * Lo que acompaña al dispositivo: el soporte de mesa con QR y NFC de «Carta digital con QR» y «Placa NFC para reseñas»,
 * o la tarjeta de «Tu portfolio personal en tarjetas de negocio», que se da la vuelta sola para enseñar las dos caras.
 */
export class Stand {
  readonly root = new Group();
  readonly ground: Ground = { y: 0, x: 0, z: 0, w: 1, d: 1, yaw: 0, shade: 0 };
  private body = new MeshStandardMaterial({ roughness: 0.35 });
  private art = new MeshStandardMaterial({ roughness: 0.42, envMapIntensity: 0.8, emissive: 0xffffff, emissiveIntensity: 0.3 });
  private sheet = new Group();
  private sides = [0, 1].map(() => new MeshStandardMaterial({ roughness: 0.4, envMapIntensity: 0.7, emissive: 0xffffff, emissiveIntensity: 0.55 }));
  private card = buildCard(this.sides[0], this.sides[1]);
  private flip?: gsap.core.Tween;
  /** Medias vueltas dadas y segundos que faltan para la siguiente. */
  private face = 0;
  private wait = 0;
  private readonly still = !document.documentElement.classList.contains('motion');
  private textures = new Map<string, Promise<Texture>>();
  private depth: number;
  private name = '';
  private swap?: gsap.core.Timeline;
  /** Presencia (0..1) y giro de entrada, animados. */
  private pose = { k: 0, spin: 0 };
  private place = { x: 0, y: 0, z: 0, s: 1, yaw: 0 };
  /** Mientras se va no cambia de sitio, aunque el hueco ya sea el del servicio siguiente. */
  private leaving = false;

  constructor(private loader: TextureLoader) {
    const { geo, depth } = buildSheet();
    this.depth = depth;
    this.sheet.add(
      new Mesh(geo.front, this.art),
      new Mesh(geo.body, this.body),
      new Mesh(geo.rim, new MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.25 })),
    );
    this.root.add(this.sheet, this.card);
    this.card.visible = false;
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

  /** Cambia de objeto, o lo retira si no se indica ninguno. */
  async show(name = '') {
    if (name === this.name) return;
    this.name = name;
    this.swap?.kill();
    this.leaving = this.shown;
    const tl = (this.swap = gsap.timeline());
    if (this.shown) tl.to(this.pose, { k: 0, duration: 0.25, ease: 'power2.in' });
    if (!name) return;
    const isCard = name === 'tarjeta';
    const art = await Promise.all((isCard ? ['tarjeta-anverso', 'tarjeta-reverso'] : [name]).map((n) => this.texture(n)));
    if (this.name !== name) return; // ya se ha pasado a otro servicio
    tl.add(() => {
      this.leaving = false;
      this.card.visible = isCard;
      this.sheet.visible = !isCard;
      (isCard ? this.sides : [this.art]).forEach((m, i) => {
        if (!m.map) m.needsUpdate = true;
        m.map = m.emissiveMap = art[i];
      });
      this.body.color.set(COLOR[name] ?? 0x0c0c0c);
      this.art.emissiveIntensity = COLOR[name] ? 0.42 : 0.3; // el blanco se apagaba en el lado del muro
      this.pose.spin = -0.9;
      this.flip?.kill();
      this.card.rotation.y = this.face = 0;
      this.wait = FLIP.hold;
    }).to(this.pose, { k: 1, spin: 0, duration: 0.8, ease: EASE }, '+=0.12');
  }

  /** Da la vuelta a la tarjeta: sola cada cierto tiempo, o al pulsarla. */
  turnOver() {
    this.face += 1;
    this.wait = FLIP.hold + FLIP.turn;
    this.flip?.kill();
    this.flip = gsap.to(this.card.rotation, { y: this.face * Math.PI, duration: this.still ? 0 : FLIP.turn, ease: 'power2.inOut' });
  }

  /** Centro de la tarjeta en el mundo y su escala, para poner encima su botón; nada si no está a la vista. */
  cardAt(out: Vector3) {
    if (!this.card.visible || this.pose.k < 0.9 || this.leaving) return 0;
    this.root.updateMatrixWorld();
    this.card.getWorldPosition(out);
    return this.root.scale.x;
  }

  /**
   * Sitio que le toca: punto de apoyo y escala en unidades de mundo, y giro de reposo; `ahead`, cuánto queda por delante
   * del dispositivo (unidades de su modelo; negativo, por detrás). `eye` es la x del ojo: se corrige para que, a otra
   * profundidad, se siga viendo en `x`. Si ya estaba a la vista va hasta allí, no salta.
   */
  aim(x: number, y: number, s: number, yaw: number, eye: number, ahead: number, dt: number) {
    if (this.leaving) return;
    const z = ahead * s;
    const to = { x: eye + ((x - eye) * (DIST - z)) / DIST, y, z, s, yaw };
    for (const k of Object.keys(to) as (keyof typeof to)[]) this.place[k] = this.shown ? damp(this.place[k], to[k], 9, dt) : to[k];
  }

  /**
   * `turn`: giro que se suma al de reposo; `dx`, `dy`: lo que se ha apartado de su sitio; `shade`: su sombra.
   * Con `held`, la tarjeta no se da la vuelta sola: el usuario la está girando o tiene el ratón encima.
   */
  update(dt: number, turn: number, dx = 0, dy = 0, shade = 1, held = false) {
    const { x, y, z, s, yaw } = this.place;
    const { k, spin } = this.pose;
    const a = yaw + turn + spin;
    if (this.card.visible && !held && !this.still && (this.wait -= dt) <= 0) this.turnOver();
    // El suelo está inclinado: más atrás, más arriba.
    this.root.position.set(x + dx, y + dy - z * Math.tan(TILT), z);
    this.root.rotation.set(TILT, a, 0);
    this.root.scale.setScalar(Math.max(s * k, 1e-4));
    const card = this.card.visible;
    const [w, d] = card ? [CARD.w / 2, CARD.thick * 2] : [(CM.w / 2) * UNIT, this.depth];
    Object.assign(this.ground, { y, x, z, w: w * s, d: d * s, yaw: a + (card ? this.card.rotation.y : 0), shade: k * shade * (card ? 0.8 : 1) });
  }
}
