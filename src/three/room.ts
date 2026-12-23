import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  Mesh,
  Points,
  Scene,
  ShaderMaterial,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three';
import { split } from '../scripts/split';
import { damp, smooth } from './math';
import { DIST, type Stage } from './stage';

/**
 * El fondo de Servicios: un muro negro partido por el rayo y, detrás, una sala blanca de la que sale la luz.
 * La forma del corte es la de `--light-shape` (base.css), que sigue siendo la referencia del texto; aquí gana
 * grosor, suelo, luz y paralaje. Todo son sombreadores propios sin luces ni sombras de Three.js: el coste es fijo.
 */
const FRONT = -1.7; // z de la cara del muro: justo detrás de los dispositivos
/** Grosor del muro, y cuánta luz recibe su canto. En vertical se mira desde abajo: con el mismo grosor parecería una viga. */
const THICK = { wide: 3, tall: 1.5 };
const TONE = { wide: 1, tall: 0.62 };
/** Inclinación del suelo: la misma con la que se posa el portátil (REST en devices.ts). */
export const TILT = 0.16;
const HINGE = 0.42; // rad que cede el muro hacia la sala al cambiar de forma
const MORPH = 0.95; // s
const FAR = 30;
const DUST = 90;

/** Apoyo del dispositivo en el suelo, en unidades de mundo. */
export interface Ground {
  /** Altura del suelo en z = 0. */
  y: number;
  x: number;
  z: number;
  /** Media huella: ancho y fondo. */
  w: number;
  d: number;
  yaw: number;
  /** Intensidad de su sombra. */
  shade: number;
}

export interface RoomState {
  /** 0, el muro tapa la sala entera; 1, en su sitio. */
  opening: number;
  /** Cuánto del punto de vista de Servicios se aplica. */
  look: number;
  /** Luz sobre la piedra durante el paso desde la portada. */
  lamp: number;
  /** Paso del corte de Servicios al de «El proceso» (0..1). */
  onward: number;
  /** 1, el punto de vista no se mueve. */
  calm: number;
  ground: Ground;
  /** Otro objeto junto al dispositivo, con su propia sombra. */
  ground2: Ground;
}

/** Distancia al corte del muro (cuatro vértices). */
const EDGE = /* glsl */ `
  uniform vec2 uEdge[4];
  float seg(vec2 p, vec2 a, vec2 b) { vec2 v = b - a, w = p - a; return length(w - v * clamp(dot(w, v) / max(dot(v, v), 1e-5), 0.0, 1.0)); }
  float edge(vec2 p) { return min(min(seg(p, uEdge[0], uEdge[1]), seg(p, uEdge[1], uEdge[2])), seg(p, uEdge[2], uEdge[3])); }`;

const BLACK = '0.0196'; // --space (#050505), ya en sRGB: los sombreadores escriben el color final

const NOISE = /* glsl */ `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

/**
 * Piedra negra ahumada: `glow` es la luz que la roza junto al corte y `lamp`, la que la descubre entera en el paso
 * desde la portada. Es la misma mancha en los dos casos, para que uno acabe en el otro.
 */
const STONE = /* glsl */ `
  const vec3 WARM = vec3(1.0, 0.94, 0.86);
  float rough(vec2 p) { return noise(p) * 0.5 + noise(p * 2.3 + 4.1) * 0.3 + noise(p * 5.1 + 9.7) * 0.2; }
  vec3 stone(vec2 p, float d, float lamp) {
    float smoke = smoothstep(0.25, 0.8, rough(p * 5.0));
    float glow = exp(-d / 0.03) * 0.42 + exp(-d / 0.42) * 0.14 * smoke + exp(-d / 0.9) * 0.035;
    if (lamp > 0.002) glow = max(glow, lamp * (0.003 + 0.05 * smoke * smoothstep(0.22, 0.72, rough(p * 0.9 + 20.0))));
    return vec3(${BLACK}) + glow * WARM;
  }`;

export class Room {
  readonly scene = new Scene();
  /** Desplazamiento del ojo en reposo; devices.ts gira el dispositivo lo mismo para que se siga viendo igual. */
  readonly eye = new Vector2();

  private wall = new Group();
  private back: ShaderMaterial;
  private front: Mesh<BufferGeometry, ShaderMaterial>;
  private side: Mesh<BufferGeometry, ShaderMaterial>;
  private dust: Points<BufferGeometry, ShaderMaterial>;
  private shape = document.querySelector<HTMLElement>('.svc__light')!;
  private from = { pts: [] as Vector2[], eye: new Vector2() };
  private to = { pts: [] as Vector2[], eye: new Vector2() };
  /** Corte y ojo de «El proceso», al que pasa el muro al salir de Servicios. */
  private next?: { pts: Vector2[]; eye: Vector2 };
  private pts = Array.from({ length: 4 }, () => new Vector2());
  private t = 1;
  private pointer = new Vector2();
  private sway = new Vector2();
  private floor = Number.NaN;
  private size = new Vector2(1, 1);
  private readonly calm = !document.documentElement.classList.contains('motion');
  private tone = { value: 1 };
  private shared = {
    uEdge: { value: this.pts },
    uFloor: { value: 0 },
    uTime: { value: 0 },
    /** Luz sobre la piedra (0..1). */
    uLamp: { value: 0 },
    /** Lo que se ha apartado el muro: la mancha de la piedra viaja con él. */
    uShift: { value: new Vector2() },
  };

  constructor(private stage: Stage) {
    this.back = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        ...this.shared,
        uEye: { value: new Vector3() },
        uSize: { value: this.size },
        uDev: { value: new Vector3() },
        uHalf: { value: new Vector2(1, 1) },
        uShade: { value: 0 },
        uDev2: { value: new Vector3() },
        uHalf2: { value: new Vector2(1, 1) },
        uShade2: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vP; uniform vec2 uSize;
        void main() { vP = position.xy * uSize * 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform vec2 uSize; uniform vec3 uEye; uniform float uFloor;
        uniform vec3 uDev; uniform vec2 uHalf; uniform float uShade;
        uniform vec3 uDev2; uniform vec2 uHalf2; uniform float uShade2;
        ${NOISE}
        float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
        // Sombra de un objeto: de contacto y otra larga hacia la cámara, porque la luz está detrás.
        float shadow(vec2 hit, vec3 dev, vec2 size, float shade) {
          vec2 p = hit - dev.xy;
          float c = cos(dev.z), s = sin(dev.z);
          vec2 r = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          float touch = 1.0 - smoothstep(-0.06, 0.2, box(r, size));
          float long_ = 1.0 - smoothstep(-0.35, 1.25, box(r - vec2(0.0, 0.55), size + vec2(-0.1, 0.1)));
          return 1.0 - shade * (1.0 - (1.0 - 0.5 * touch) * (1.0 - 0.34 * long_));
        }
        void main() {
          vec3 dir = vec3(vP, 0.0) - uEye;
          vec3 n = vec3(0.0, cos(${TILT}), sin(${TILT}));
          float k = (uFloor * n.y - dot(n, uEye)) / dot(n, dir);
          vec3 hit = uEye + dir * k;
          const float END = -13.0;
          bool onFloor = k > 0.0 && hit.z > END;
          vec3 wall = uEye + dir * ((END - uEye.z) / dir.z);
          // Fondo sin esquina, como el de un plató: el suelo se oscurece al alejarse y sube curvándose.
          float up = max(wall.y - (uFloor - END * tan(${TILT})), 0.0);
          float v = onFloor ? mix(0.895, 0.985, smoothstep(END, -1.0, hit.z)) : mix(0.895, 0.985, 1.0 - exp(-up * 0.42));
          // La luz viene del fondo, algo a la derecha; las esquinas caen.
          vec2 q = (vP - vec2(uSize.x * 0.16, 0.2)) / vec2(6.5, 4.6);
          v -= 0.075 * smoothstep(0.35, 1.5, dot(q, q));
          vec3 col = v * vec3(1.0, 0.996, 0.988);

          if (onFloor) {
            // Donde se juntan manda la más oscura: no se suman.
            col *= min(shadow(hit.xz, uDev, uHalf, uShade), shadow(hit.xz, uDev2, uHalf2, uShade2));
          }
          // Tramado: sin él, un degradado tan suave hace escalones.
          col += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * step(0.022, col.r);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const quad = new BufferGeometry();
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const backdrop = new Mesh(quad, this.back);
    backdrop.renderOrder = -1;

    const frontMat = new ShaderMaterial({
      uniforms: this.shared,
      vertexShader: /* glsl */ `
        varying vec2 vL; varying vec3 vW;
        void main() { vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vL; varying vec3 vW; uniform float uLamp; uniform vec2 uShift;
        ${NOISE} ${EDGE} ${STONE}
        void main() {
          // La luz del paso cae hacia los lados.
          vec3 col = stone(vL - uShift, edge(vL), uLamp * (0.3 + 0.7 * exp(-dot(vW.xy, vW.xy) / 16.0)));
          col += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * step(0.022, col.r);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sideMat = new ShaderMaterial({
      uniforms: { ...this.shared, uTone: this.tone },
      vertexShader: /* glsl */ `
        attribute vec3 aSide; varying vec3 vS;
        void main() { vS = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vS; uniform float uTone;
        ${NOISE} ${STONE}
        void main() {
          // vS: a lo largo del corte, profundidad (0 delante, 1 sala) y cuánto mira hacia el suelo iluminado.
          float grit = rough(vec2(vS.x * 3.2, vS.y * 5.1));
          float vein = smoothstep(0.42, 0.5, noise(vec2(vS.x * 1.7 + vS.y * 1.35, vS.y * 2.25 - vS.x * 0.4)));
          float v = mix(0.13, 0.8, pow(vS.y, 0.8)) * (0.82 + 0.18 * vS.z) * (0.72 + 0.42 * grit) * (0.93 + 0.07 * vein);
          gl_FragColor = vec4(uTone * min(v, 0.93) * vec3(1.0, 0.975, 0.945), 1.0);
        }`,
    });
    const dyn = (g: BufferGeometry, name: string, n: number, size: number) =>
      g.setAttribute(name, new BufferAttribute(new Float32Array(n * size), size).setUsage(DynamicDrawUsage));
    const fg = new BufferGeometry();
    dyn(fg, 'position', 6, 3);
    fg.setIndex(new BufferAttribute(new Uint16Array(12), 1).setUsage(DynamicDrawUsage));
    this.front = new Mesh(fg, frontMat);
    const sg = new BufferGeometry();
    dyn(sg, 'position', 12, 3);
    dyn(sg, 'aSide', 12, 3);
    sg.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7, 8, 9, 10, 10, 9, 11]);
    this.side = new Mesh(sg, sideMat);
    frontMat.side = sideMat.side = 2;
    this.side.renderOrder = 1;
    this.front.renderOrder = 2;
    this.wall.add(this.front, this.side);

    // Polvo en la luz que se cuela: solo se ve sobre el negro, cerca del corte.
    const dg = new BufferGeometry();
    dg.setAttribute('position', new BufferAttribute(Float32Array.from({ length: DUST * 3 }, () => Math.random()), 3));
    this.dust = new Points(
      dg,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...this.shared, uSize: { value: this.size }, uPx: { value: 1 } },
        vertexShader: /* glsl */ `
          uniform float uTime; uniform vec2 uSize; uniform float uPx; varying float vA;
          ${EDGE}
          void main() {
            vec3 r = position;
            vec2 p = (fract(r.xy + vec2(sin(uTime * 0.11 + r.z * 40.0) * 0.012, uTime * (0.004 + 0.008 * r.z))) - 0.5) * uSize * 1.15;
            vA = exp(-edge(p) / 0.6) * (0.35 + 0.45 * sin(uTime * (0.5 + r.x) + r.y * 40.0));
            gl_Position = projectionMatrix * viewMatrix * vec4(p, ${FRONT.toFixed(1)} + 0.1 + r.z * 1.4, 1.0);
            gl_PointSize = uPx * (1.2 + 2.2 * r.z);
          }`,
        fragmentShader: /* glsl */ `
          varying float vA;
          void main() { gl_FragColor = vec4(1.0, 0.95, 0.88, max(vA, 0.0) * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5))); }`,
      }),
    );
    this.dust.renderOrder = 3;
    for (const o of [backdrop, this.front, this.side, this.dust]) o.frustumCulled = false;
    this.scene.add(backdrop, this.wall, this.dust);

    if (!this.calm)
      addEventListener(
        'pointermove',
        (e) => e.pointerType === 'mouse' && this.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
        { passive: true },
      );
    // En los viajes con botón (scripts/travel.ts) la escena está a oscuras: el muro se coloca sin girar, o se vería la sala.
    document.addEventListener('svc:change', () => this.measure(!document.documentElement.classList.contains('is-leaving')));
  }

  /** Quita lo prescindible en equipos justos. */
  simplify() {
    this.dust.visible = false;
  }

  /** Lee del CSS la forma del corte y la coloca en la cara del muro. */
  measure(animate = false) {
    const nums = [...getComputedStyle(this.shape).clipPath.matchAll(/(-?[\d.]+)(px|%)/g)];
    if (nums.length < 16) return;
    const { offsetWidth: w, offsetHeight: h } = this.shape;
    const u = this.stage.unitsPerPx;
    const flip = document.documentElement.classList.contains('svc-flip');
    // Con el ojo a la derecha del corte se ve su canto; en vertical, por debajo.
    const eye = split.matches ? new Vector2(flip ? 1.3 : 3, 0) : new Vector2(0, -0.7);
    const at = (i: number) => {
      const [x, y] = [0, 1].map((k) => {
        const [, n, unit] = nums[i * 2 + k];
        return unit === '%' ? (Number(n) / 100) * (k ? h : w) : Number(n);
      });
      // Del píxel (plano z = 0) a la cara del muro, vista desde el ojo en reposo.
      return new Vector2(this.stage.toWorldX(x), this.stage.toWorldY(y)).sub(eye).multiplyScalar((DIST - FRONT) / DIST).add(eye);
    };
    // Vértices del polígono CSS que forman el corte: en ancho, el borde izquierdo; en vertical, el superior.
    const pts = (split.matches ? [0, 7, 6, 5] : [0, 1, 2, 3]).map(at);
    // Se prolongan los extremos: al moverse el ojo no debe verse dónde acaban.
    const extend = (p: Vector2[]) => {
      p[0].add(p[0].clone().sub(p[1]).multiplyScalar(0.7));
      p[3].add(p[3].clone().sub(p[2]).multiplyScalar(0.7));
    };
    extend(pts);
    const wall = document.querySelector<HTMLElement>('[data-wall-room]');
    if (wall) {
      const box = wall.getBoundingClientRect();
      const top = box.top - wall.closest('section')!.getBoundingClientRect().top;
      const n = getComputedStyle(wall).getPropertyValue('--cut').match(/-?[\d.]+/g)!.map(Number);
      const see = split.matches ? new Vector2(1.9, 0) : new Vector2(0, -0.7);
      const to = [0, 1, 2, 3].map((i) =>
        new Vector2(this.stage.toWorldX(box.left + (n[i * 2] / 100) * box.width), this.stage.toWorldY(top + (n[i * 2 + 1] / 100) * box.height))
          .sub(see).multiplyScalar((DIST - FRONT) / DIST).add(see),
      );
      extend(to);
      this.next = { pts: to, eye: see };
    }
    this.size.set(this.stage.width * u, this.stage.height * u);
    if (this.to.pts.length && animate && !this.calm) {
      if (pts.every((p, i) => p.distanceTo(this.to.pts[i]) < 0.01)) return;
      this.from = { pts: this.pts.map((p) => p.clone()), eye: this.eye.clone() };
      this.t = 0;
    } else this.t = 1;
    this.to = { pts, eye };
    if (this.t === 1) this.from = this.to;
  }

  /**
   * Coloca muro, luz y ojo. `opening`: 0, cerrado; 1, en el corte. `onward`: 1, en el corte de «El proceso». El ojo es el de la cámara, que comparte con los dispositivos.
   */
  update(dt: number, time: number, { opening: open, look, lamp, onward, calm, ground: g, ground2: g2 }: RoomState) {
    if (!this.to.pts.length) return;
    this.t = Math.min(1, this.t + dt / MORPH);
    const m = smooth(0, 1, this.t);
    const wide = split.matches;
    const shut = 1 - open;
    this.eye.lerpVectors(this.from.eye, this.to.eye, m);
    if (this.next) this.eye.lerp(this.next.eye, onward);
    const shift = wide ? new Vector2(shut * this.size.x * 0.95, 0) : new Vector2(0, -shut * this.size.y * 1.25);
    this.pts.forEach((p, i) => {
      p.lerpVectors(this.from.pts[i], this.to.pts[i], m);
      if (this.next) p.lerp(this.next.pts[i], onward);
      p.add(shift);
    });
    // La mancha va pegada al muro.
    this.shared.uShift.value.set(wide ? -open * this.size.x * 0.95 : 0, wide ? 0 : open * this.size.y * 1.25);
    this.shared.uLamp.value = lamp;
    this.build(wide);

    // Mientras cambia, el muro cede hacia la sala como una puerta con la bisagra fuera de la pantalla.
    // Cerrado no gira: por sus bordes se vería la sala.
    const swing = HINGE * (Math.sin(Math.PI * m) * (this.t < 1 ? open : 0) + Math.sin(Math.PI * open) + Math.sin(Math.PI * onward));
    const hinge = wide ? -this.size.x * 0.62 : this.size.y * 0.66;
    const [sin, cos] = [Math.sin(swing), Math.cos(swing)];
    if (wide) {
      this.wall.rotation.set(0, swing, 0);
      this.wall.position.set(hinge - (cos * hinge + sin * FRONT), 0, FRONT - (-sin * hinge + cos * FRONT));
    } else {
      this.wall.rotation.set(swing, 0, 0);
      this.wall.position.set(0, hinge - (cos * hinge - sin * FRONT), FRONT - (sin * hinge + cos * FRONT));
    }

    // Paralaje: el ratón mueve el ojo; sin ratón, un vaivén mínimo.
    const idle = this.calm ? 0 : 1;
    this.sway.x = damp(this.sway.x, this.pointer.x * 0.95 + Math.sin(time * 0.32) * 0.14 * idle, 3, dt);
    this.sway.y = damp(this.sway.y, this.pointer.y * 0.4 + Math.sin(time * 0.23) * 0.07 * idle, 3, dt);
    const ex = (this.eye.x + this.sway.x * (1 - calm)) * look;
    const ey = (this.eye.y + this.sway.y * (1 - calm)) * look;
    this.stage.setEye(ex, ey);

    this.floor = Number.isNaN(this.floor) ? g.y : damp(this.floor, g.y, 7, dt);
    this.shared.uTime.value = this.calm ? 0 : time;
    this.dust.material.uniforms.uPx.value = this.stage.pixelRatio;
    const b = this.back.uniforms;
    b.uEye.value.set(ex, ey, DIST);
    b.uDev.value.set(g.x, g.z, g.yaw);
    b.uHalf.value.set(g.w, g.d);
    this.shared.uFloor.value = this.floor;
    b.uShade.value = g.shade;
    b.uDev2.value.set(g2.x, g2.z, g2.yaw);
    b.uHalf2.value.set(g2.w, g2.d);
    b.uShade2.value = g2.shade;
  }

  /** Geometría del muro: cara y canto. Son 18 vértices, así que se rehace en cada fotograma. */
  private build(wide: boolean) {
    const p = this.pts;
    this.tone.value = wide ? TONE.wide : TONE.tall;
    const far = wide
      ? [new Vector2(-FAR, p[3].y), new Vector2(-FAR, p[0].y)]
      : [new Vector2(p[3].x, FAR), new Vector2(p[0].x, FAR)];
    const outline = [...p, ...far];
    const pos = this.front.geometry.attributes.position as BufferAttribute;
    outline.forEach((v, i) => pos.setXYZ(i, v.x, v.y, FRONT));
    pos.needsUpdate = true;
    const index = this.front.geometry.index!;
    const tris = ShapeUtils.triangulateShape(outline, []).flat();
    for (let i = 0; i < index.count; i++) index.setX(i, tris[i] ?? 0);
    index.needsUpdate = true;

    const sp = this.side.geometry.attributes.position as BufferAttribute;
    const sa = this.side.geometry.attributes.aSide as BufferAttribute;
    let along = 0;
    for (let s = 0; s < 3; s++) {
      const [a, b] = [p[s], p[s + 1]];
      const len = a.distanceTo(b) || 1;
      const down = 0.5 + 0.5 * (wide ? (a.x - b.x) / len : 1);
      [a, a, b, b].forEach((v, i) => {
        sp.setXYZ(s * 4 + i, v.x, v.y, FRONT - (i % 2) * (wide ? THICK.wide : THICK.tall));
        sa.setXYZ(s * 4 + i, along + (i > 1 ? len : 0), i % 2, down);
      });
      along += len;
    }
    sp.needsUpdate = sa.needsUpdate = true;
  }
}
