import gsap from 'gsap';
import {
  AdditiveBlending,
  Box3,
  CanvasTexture,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Mesh,
  MeshStandardMaterial,
  type Object3D,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
  VideoTexture,
  type WebGLRenderer,
} from 'three';
import { wantsPhone } from '../scripts/portrait';
import { split } from '../scripts/split';
import type { Skin, Trip } from '../scripts/travel';
import { EASE } from './ease';
import { clamp01, damp, lerp, smooth } from './math';
import { loadModel } from './models';
import { type Ground, type Room, TILT } from './room';
import { DIST, type Stage } from './stage';
import { CARD } from './card';
import { Stand } from './stand';

type Kind = 'pc' | 'ph';
interface Change {
  kind: Kind;
  screen: string;
  stand?: string;
  dir: 1 | -1;
  reason: 'slide' | 'device' | 'init';
}

const X_AXIS = new Vector3(1, 0, 0);
const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
const LID_OPEN = -1.7833; // rad (102,2°), la apertura con la que está modelado (tools/import-devices.mjs)
/** Caja visual de cada dispositivo (unidades de modelo) para encuadrarlo en su hueco. */
const BOX = { pc: { w: 3.3, h: 2.5 }, ph: { w: 1.2, h: 2.15 } };
/**
 * Dispositivo y objeto que lo acompaña (three/stand.ts): ancho del conjunto, a qué distancia de su centro va cada uno
 * (el objeto, por fuera) y cuánto queda el objeto por delante o por detrás.
 */
interface Duo {
  w: number;
  dev: number;
  stand: number;
  ahead: number;
  /** Tamaño del objeto respecto al suyo. */
  size?: number;
}
const DUO: { stand: Partial<Record<Kind, Duo>>; card: Record<Kind, Duo> } = {
  stand: { ph: { w: 2.1, dev: 0.45, stand: 0.68, ahead: -0.75 } },
  card: { pc: { w: 4.2, dev: 0.5, stand: 1.5, ahead: 1.35 }, ph: { w: 2.02, dev: 0.41, stand: 0.63, ahead: 0.2, size: 0.58 } },
};
/** Pose de reposo: el portátil, apenas desde arriba para que se vea el teclado. */
const REST = { pc: { pitch: TILT }, ph: { pitch: 0 } };
/** Giro de reposo con la sección partida: a la derecha de la pantalla y vuelto hacia el texto. */
const SPLIT_YAW = -0.2;
/** Giro que deja cada pantalla paralela a la cámara. */
const SCREEN = { pc: { tilt: -LID_OPEN - Math.PI / 2, name: 'Laptop_Screen' }, ph: { tilt: 0, name: 'Phone_Screen' } };
const KEYS_LIT = 0.85;
/**
 * Guion del paso de la portada a Servicios, en fracción de su duración: la imagen se aleja hasta el dispositivo,
 * centrado sobre negro; se cierra; entra el blanco y el dispositivo va a su sitio; aparece el texto; y se abre.
 * El móvil no tiene tapa: se da la vuelta.
 */
const PHASE = { away: [0, 0.3], close: [0.36, 0.53], light: [0.53, 0.7], move: [0.55, 0.77], text: [0.66, 0.78], open: [0.77, 1] } as const;
/** Con el dispositivo cerrado, la pantalla cambia la portada por la web del servicio. */
const SWAP = 0.6;
/** Duración (s) de ida y de vuelta. Lleva su propio tiempo: en táctil el scroll llega antes que la animación. */
const BRIDGE = { go: 3.2, back: 2.4 };
/** El tramo todo en negro (dispositivo centrado, cerrándose) va más rápido. Empieza y acaba en reposo: el cambio no se nota. */
const DARK = { from: PHASE.away[1], to: PHASE.close[1], rate: 1.5 };
/** Dispositivo cerrado y sala a oscuras: ahí un viaje entre secciones cambia de imagen y da la vuelta. */
const CLOSED = PHASE.close[1];
/** Los vídeos de las pantallas van más rápidos que como se grabaron: que se note enseguida que se mueven. */
const CLIP_RATE = 1.5;
const PITCH_MAX = 0.6;
/** Segundos sin tocarlo antes de volver a la pose de reposo. */
const SETTLE_AFTER = 2.4;
/** Píxeles a partir de los que una pulsación es un giro y no abre la web. */
const DRAG_SLOP = 6;

/**
 * Material de pantalla: mezcla dos capturas con un barrido de luz. Debajo puede llevar el vídeo de
 * la portada (`uV`), que se retira con el mismo barrido (`uIn` de 0 a 1).
 */
function createScreenMaterial(black: Texture) {
  return new ShaderMaterial({
    uniforms: {
      uA: { value: black },
      uB: { value: black },
      /** 1 si uA / uB son vídeo. */
      uClip: { value: new Vector2() },
      uMix: { value: 1 },
      uPower: { value: 0 },
      uGlow: { value: new Color(0xffe6cc) },
      uV: { value: black },
      /** Encuadre de la portada en la pantalla (1 = la llena) y ancho del fundido de sus bordes. */
      uFit: { value: new Vector2(1, 1) },
      uEdge: { value: 0 },
      uIn: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D uA; uniform sampler2D uB;
      uniform vec2 uClip; uniform float uMix; uniform float uPower; uniform vec3 uGlow;
      uniform sampler2D uV; uniform float uIn; uniform vec2 uFit; uniform float uEdge;
      // El vídeo llega en sRGB sin decodificar.
      vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
      void main() {
        float axis = (vUv.x + vUv.y * 0.3) / 1.3;
        float front = uMix * 1.3 - 0.15;
        float keep = smoothstep(front - 0.015, front + 0.015, axis);
        vec3 a = texture2D(uA, vUv).rgb;
        vec3 b = texture2D(uB, vUv).rgb;
        vec3 col = mix(mix(b, linear(b), uClip.y), mix(a, linear(a), uClip.x), keep);
        float moving = step(0.001, uMix) * step(uMix, 0.999);
        float d = (axis - front) / 0.07;
        col += uGlow * exp(-d * d) * moving;
        if (uIn < 0.999) {
          float f = uIn * 1.3 - 0.15;
          vec2 v = 0.5 + (vUv - 0.5) * uFit;
          vec2 b2 = min(v, 1.0 - v);
          float inside = clamp(min(b2.x, b2.y) / max(uEdge, 1e-4) + step(uEdge, 0.0), 0.0, 1.0);
          // Fuera de la imagen sigue el fondo de la web (#050505); con \`uEdge\` negativo, su propio borde.
          if (uEdge < 0.0) inside = 1.0;
          col = mix(col, mix(vec3(0.00152), linear(texture2D(uV, v).rgb), inside), smoothstep(f - 0.015, f + 0.015, axis));
          float e = (axis - f) / 0.07;
          col += uGlow * exp(-e * e) * step(0.001, uIn);
        }
        col *= uPower;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Isla de la cámara frontal: negra sea cual sea la luz de la escena, con la lente a la derecha.
 * La pieza no trae UV útiles, así que se dibuja a partir de su caja.
 */
function createIslandMaterial(mesh: Mesh) {
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox!;
  return new ShaderMaterial({
    uniforms: { uMin: { value: min }, uMax: { value: max } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      uniform vec3 uMin; uniform vec3 uMax;
      void main() {
        // Unidades: el alto de la isla es 1 y el origen, el centro de la lente.
        vec2 size = uMax.xy - uMin.xy;
        vP = (position.xy - vec2(uMax.x - size.y * 0.5, uMin.y + size.y * 0.5)) / size.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      float disc(vec2 c, float r) { float d = length(vP - c); float w = fwidth(d); return 1.0 - smoothstep(r - w, r + w, d); }
      void main() {
        vec3 col = vec3(0.0);
        col = mix(col, vec3(0.012, 0.013, 0.017), disc(vec2(0.0), 0.30));
        col = mix(col, vec3(0.002, 0.003, 0.008), disc(vec2(0.0), 0.23));
        col = mix(col, vec3(0.010, 0.018, 0.060), disc(vec2(0.0), 0.13));
        col = mix(col, vec3(0.16, 0.20, 0.34), disc(vec2(-0.05, 0.06), 0.045));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Portátil y smartphone del carrusel de servicios. Comparten hueco y pantalla lógica.
 * Se giran arrastrando sobre su hueco (o con las flechas del teclado) y vuelven solos
 * a su pose de reposo.
 */
export class DeviceActor {
  readonly root = new Group();
  visible = false;

  private rig = new Group();
  private models = {} as Record<Kind, Object3D>;
  private screens = {} as Record<Kind, ShaderMaterial>;
  private lid?: Object3D;
  private keys?: MeshStandardMaterial;
  private textures = new Map<string, Promise<Texture>>();
  private loader = new TextureLoader();
  /** Vídeos de las pantallas que lo tienen; se descargan la primera vez que se ven. */
  private clips = new Map<string, { video: HTMLVideoElement; tex: VideoTexture }>();
  /** Captura que hay ahora en la pantalla. */
  private screen = '';
  private black: Texture;
  private rect = { x: 0, y: 0, w: 1, h: 1 };
  /** Giro de reposo. */
  private yaw = 0;
  private kind: Kind = 'pc';
  private opened = false;
  private ready = false;
  private stand: Stand;
  /** Valores animados por GSAP. */
  private pose = { spin: 0, kick: 0, scale: 0.9 };
  /** Encuadre actual: escala, centro (documento, px) y giro de reposo; siguen a su hueco con suavidad. */
  private cur = { s: 0, x: 0, y: 0, yaw: 0 };
  /** Giro que aplica el usuario, sumado a la pose de reposo. */
  private user = { yaw: 0, pitch: 0, vy: 0, vp: 0, held: false, idle: 0 };
  private swap?: gsap.core.Timeline;
  private glass?: MeshStandardMaterial;

  /** Paso de la portada a Servicios: el vídeo se aleja y resulta estar en esta pantalla. */
  bridging = false;
  /** Con movimiento reducido o ahorro de datos se queda la captura fija. */
  private readonly clipsAllowed =
    document.documentElement.classList.contains('motion') &&
    !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  private introKind: Kind = wantsPhone ? 'ph' : 'pc';
  private heroVideo = document.querySelector<HTMLVideoElement>('[data-hero-video]');
  private heroPoster = document.querySelector<HTMLImageElement>('[data-hero-poster]');
  private heroCopy = document.querySelector<HTMLElement>('[data-hero-copy]');
  private pin = document.querySelector<HTMLElement>('[data-svc-pin]');
  private svcBody = document.querySelector<HTMLElement>('[data-svc-body]');
  private videoTex?: VideoTexture;
  private posterTex?: Texture;
  /** Foto de «El proceso» o de Contacto: ocupa el lugar de la portada en los viajes con botón (scripts/travel.ts). */
  private photo?: Texture;
  /** Cómo va la cabecera sobre esa foto. */
  private skin?: Skin;
  /** Viaje entre secciones: hasta cerrarse y, con la imagen de destino (`back`), de vuelta. */
  private trip?: Trip & { back: boolean };
  /** Imagen de la portada en pantalla: centro y ancho en píxeles, tal como la encuadra `object-fit: cover`. */
  private frame = { x: 0, y: 0, w: 1, h: 1 };
  /** Scroll en el que empieza Servicios. */
  private end = 1;
  /** Centro de cada pantalla respecto al modelo, con la tapa abierta. */
  private center = { pc: new Vector3(), ph: new Vector3() };
  /** Ancho y alto de cada pantalla (unidades de modelo). */
  private screenW = { pc: 1, ph: 1 };
  private screenH = { pc: 1, ph: 1 };
  private tmp = new Vector3();
  /** Avance del paso (0 portada, 1 Servicios): persigue al scroll. */
  private q = -1;
  private last = 0;
  /** Base de cada modelo: altura, y centro y media huella en el suelo (unidades de modelo). */
  private foot = { pc: { y: 0, z: 0, w: 1, d: 1 }, ph: { y: 0, z: 0, w: 1, d: 1 } };
  /** Dónde se apoya, para el suelo y la sombra de la sala (room.ts). */
  readonly ground: Ground = { y: 0, x: 0, z: 0, w: 1, d: 1, yaw: 0, shade: 0 };
  /** Apertura del muro y cuánto se aplica el punto de vista de Servicios (0..1). */
  opening = 1;
  look = 1;
  /** Luz sobre la piedra del muro: solo en el paso. */
  lamp = 0;
  /** Píxeles que Servicios se ha ido hacia arriba al pasar a «El proceso». */
  private offset = 0;
  private cardButton = document.querySelector<HTMLButtonElement>('[data-card-turn]');
  private process = [...document.querySelectorAll<HTMLElement>('[data-proc-item]')];
  private carried = false;
  /** Muro en el corte de «El proceso» (0..1) y cuánto se aquieta el punto de vista para casar con el de Contacto. */
  onward = 0;
  calm = 0;
  /** Llegando con un botón: el servicio de destino se pone de golpe, sin su animación. */
  private arriving = false;
  private sealing = false;
  private entry?: gsap.core.Timeline;

  constructor(
    private stage: Stage,
    private el: HTMLElement,
    private room: Room,
  ) {
    const px = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    px.needsUpdate = true;
    this.black = px;
    this.root.add(this.rig);
    this.root.visible = false;
    this.stand = new Stand(this.loader);
    stage.scene.add(this.root, this.stand.root);
  }

  /** Píxeles que lleva fijo el contenido de Servicios. */
  private pinned() {
    return this.pin?.offsetTop ?? 0;
  }

  measure() {
    const r = this.el.getBoundingClientRect();
    // Posición con Servicios recién encajado: el contenido queda fijo mientras pasan sus pantallas de scroll.
    this.rect = { x: r.left, y: r.top + scrollY - this.pinned(), w: r.width, h: r.height };
    const s = (this.el.closest('section') ?? this.el).getBoundingClientRect();
    this.yaw = split.matches ? SPLIT_YAW * (document.documentElement.classList.contains('svc-flip') ? -1 : 1) : 0;
    this.end = Math.max(1, s.top + scrollY);
    const slot = this.slot(this.kind);
    // En el contenedor: también coloca el interruptor.
    const vars = this.el.parentElement!.style;
    vars.setProperty('--dev-y', `${slot.mid - this.rect.y}px`);
    for (const k of ['pc', 'ph'] as Kind[]) {
      const box = this.box(k);
      const fit = Math.min(r.width / box.w, slot.h / box.h);
      vars.setProperty(`--${k}-w`, `${BOX[k].w * fit}px`);
      vars.setProperty(`--${k}-h`, `${BOX[k].h * fit}px`);
      if (k !== this.el.dataset.kind) continue;
      vars.setProperty('--dev-h', `${BOX[k].h * fit}px`);
      vars.setProperty('--dev-x', `${-this.standSide() * (this.duo(k)?.dev ?? 0) * fit}px`);
    }
    const img = this.heroPoster;
    if (!img?.naturalWidth) return;
    const b = img.getBoundingClientRect();
    const k = Math.max(b.width / img.naturalWidth, b.height / img.naturalHeight);
    const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
    // En % del espacio sobrante o, en móvil, en px.
    const free = [b.width - w, b.height - h];
    const [dx, dy] = getComputedStyle(img).objectPosition.split(' ').map((v, i) => (v.endsWith('%') ? (parseFloat(v) / 100) * free[i] : parseFloat(v)));
    this.frame = { x: b.left + dx + w / 2, y: b.top + scrollY + dy + h / 2, w, h };
  }

  /** Cómo se reparten el sitio el dispositivo y su acompañante, si lo hay. */
  private duo(k: Kind) {
    const { stand } = this.el.dataset;
    return stand ? DUO[stand === 'tarjeta' ? 'card' : 'stand'][k] : undefined;
  }

  /** Lado del acompañante: -1 izquierda, 1 derecha, 0 si el servicio no lleva. */
  private standSide() {
    if (!this.el.dataset.stand) return 0;
    return document.documentElement.classList.contains('svc-flip') ? -1 : 1;
  }

  get ground2() {
    return this.stand.ground;
  }

  /** Zona pulsable de la tarjeta («Girar»), encima de donde se ve. */
  placeCardButton(on: boolean) {
    const b = this.cardButton;
    if (!b) return;
    const st = this.stage;
    const scale = on ? this.stand.cardAt(this.tmp) : 0;
    if (b.hidden !== !scale) b.hidden = !scale;
    if (!scale) return;
    const near = DIST / (DIST - this.tmp.z);
    const { x, y } = this.tmp.project(st.camera);
    const { style } = b;
    style.left = `${(((x + 1) / 2) * st.width - this.rect.x).toFixed(1)}px`;
    style.top = `${(((1 - y) / 2) * st.height - (this.rect.y - this.end)).toFixed(1)}px`;
    style.width = `${((CARD.w * scale * near) / st.unitsPerPx).toFixed(1)}px`;
    style.height = `${((CARD.h * scale * near) / st.unitsPerPx).toFixed(1)}px`;
  }

  /** Con la sección partida el portátil va girado y a un lado: en perspectiva ocupa algo más que de frente. */
  private box(k: Kind) {
    // Aire alrededor.
    const m = split.matches ? (k === 'pc' ? 1.16 : 1) : k === 'pc' ? 1.08 : 1.03;
    const w = this.duo(k)?.w ?? BOX[k].w;
    return { w: w * m, h: BOX[k].h * m };
  }

  /** Centro (documento) y alto disponible en su hueco. En vertical se apoya abajo: así no tapa el pico de la roca. */
  private slot(k: Kind) {
    const { y, w, h } = this.rect;
    const box = this.box(k);
    const used = split.matches ? h : Math.min(h, (w / box.w) * box.h);
    return { mid: y + h - used / 2, h };
  }

  pauseClips(except?: string) {
    for (const [name, c] of this.clips) if (name !== except) c.video.pause();
  }

  /**
   * Reproduce el vídeo de la pantalla actual mientras se ve; hasta que arranca queda la captura.
   * Con el dispositivo sin abrir (`play` falso) solo se descarga, y espera en el primer fotograma.
   */
  private syncClip(on: boolean, play: boolean) {
    this.pauseClips(on && play ? this.screen : undefined);
    const uni = this.screens[this.kind].uniforms;
    if (on && this.clipsAllowed) {
      let clip = this.clips.get(this.screen);
      const src = document.querySelector<HTMLElement>(`[data-shot='${this.screen}']`)?.dataset.clip;
      if (!clip && src) {
        const video = document.createElement('video');
        Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'auto', src, defaultPlaybackRate: CLIP_RATE, playbackRate: CLIP_RATE });
        const tex = new VideoTexture(video);
        tex.flipY = false;
        tex.generateMipmaps = true;
        tex.minFilter = LinearMipmapLinearFilter;
        tex.anisotropy = 8;
        this.clips.set(this.screen, (clip = { video, tex }));
      }
      if (clip && !play) {
        if (clip.video.currentTime > 0 && !clip.video.seeking) clip.video.currentTime = 0;
      } else if (clip?.video.paused) clip.video.play().catch(() => {});
      if (clip && clip.video.readyState >= 2) uni.uB.value = clip.tex;
    }
    uni.uClip.value.set(+(uni.uA.value instanceof VideoTexture), +(uni.uB.value instanceof VideoTexture));
  }

  private texture(name: string) {
    let t = this.textures.get(name);
    if (!t) {
      t = this.loader.loadAsync(`${base}assets/screens/${name}.webp`).then((tex) => {
        tex.colorSpace = SRGBColorSpace;
        tex.flipY = false; // UV de glTF
        tex.anisotropy = 8;
        return tex;
      });
      this.textures.set(name, t);
    }
    return t;
  }

  async load() {
    const kind = (this.el.dataset.kind as Kind) ?? 'pc';
    const screen = this.el.dataset.screen ?? 'gym-pc';
    const [laptop, phone, first] = await Promise.all([loadModel('laptop'), loadModel('phone'), this.texture(screen)]);
    this.models = { pc: laptop, ph: phone };

    // Reflejo del cristal sobre la pantalla: solo suma el brillo del entorno.
    const glass = new MeshStandardMaterial({
      color: 0x000000,
      roughness: 0.04,
      metalness: 0,
      // Con mapa propio: `envMapIntensity` no afecta al entorno de la escena.
      envMap: this.stage.scene.environment,
      envMapIntensity: 0.3,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.glass = glass;
    for (const k of ['pc', 'ph'] as Kind[]) {
      const mat = createScreenMaterial(this.black);
      this.screens[k] = mat;
      this.models[k].traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const std = m.material as MeshStandardMaterial;
        if (std.name === 'Dev_Screen') m.material = mat;
        else if (std.name === 'Dev_Bezel') m.material = createIslandMaterial(m);
        else if (std.name === 'Dev_Glass') {
          m.material = glass;
          m.renderOrder = 2;
        } else {
          if (std.name === 'Dev_KeyTop') {
            // Las leyendas hacen de retroiluminación; se encienden al abrir.
            this.keys = std;
            std.emissiveIntensity = 0;
            if (std.map) std.map.anisotropy = 8;
          }
        }
      });
    }
    this.lid = laptop.getObjectByName('Laptop_Lid');
    // Cada modelo se centra en su caja visual para girar sobre su centro.
    laptop.position.set(0, -0.98, 0.2);
    phone.position.set(0, 0, 0);
    this.rig.add(laptop, phone);

    if (this.lid) this.lid.rotation.x = 0;
    this.root.updateMatrixWorld(true);
    for (const k of ['pc', 'ph'] as Kind[]) {
      const { min, max } = new Box3().setFromObject(this.models[k]);
      this.foot[k] = { y: min.y, z: (min.z + max.z) / 2, w: (max.x - min.x) / 2, d: (max.z - min.z) / 2 };
    }
    if (this.lid) this.lid.rotation.x = LID_OPEN;
    this.root.updateMatrixWorld(true);
    for (const k of ['pc', 'ph'] as Kind[]) {
      const m = this.models[k].getObjectByName(SCREEN[k].name) as Mesh;
      m.geometry.computeBoundingBox();
      m.geometry.boundingBox!.getCenter(this.center[k]);
      m.localToWorld(this.center[k]);
      const box = m.geometry.boundingBox!;
      this.screenW[k] = new Box3().setFromObject(m).getSize(this.tmp).x;
      box.getSize(this.tmp);
      // La tapa está inclinada: el alto se toma de la propia geometría, en proporción a su ancho.
      const [a, b] = [this.tmp.x, Math.max(this.tmp.y, this.tmp.z)];
      this.screenH[k] = (this.screenW[k] * b) / a;
    }

    this.setKind(kind);
    this.screen = screen;
    this.screens[kind].uniforms.uB.value = first;
    await this.loadHero();
    // Sigue oculto: lo enseña `update` cuando toca. Si no, se vería sobre la portada mientras se compila.
    this.ready = true;
    void this.stand.show(this.el.dataset.stand);

    document.addEventListener('svc:arrive', (e) => {
      const { view, skin } = (e as CustomEvent<{ view: HTMLCanvasElement; skin?: Skin }>).detail;
      this.show(view, skin);
      this.q = 0;
      this.arriving = true;
      queueMicrotask(() => (this.arriving = false));
    });
    document.addEventListener('svc:trip', (e) => this.depart((e as CustomEvent<Trip>).detail));
    document.addEventListener('trip:cancel', () => this.release());
    document.addEventListener('svc:change', (e) => this.onChange((e as CustomEvent<Change>).detail));
    this.bindInput();
    // El resto de capturas se descargan después, sin prisa.
    setTimeout(() => {
      document.querySelectorAll<HTMLElement>('[data-shot]').forEach((s) => this.texture(s.dataset.shot!));
    }, 1500);
  }

  private async loadHero() {
    const img = this.heroPoster;
    if (!img || !this.heroVideo) return;
    await img.decode();
    this.posterTex = await this.loader.loadAsync(img.currentSrc);
    this.videoTex = new VideoTexture(this.heroVideo);
    for (const t of [this.posterTex, this.videoTex]) {
      t.flipY = false;
      t.generateMipmaps = false;
      t.minFilter = LinearFilter;
    }
    // Al pasar de vertical a horizontal cambian la imagen y el vídeo: sus texturas y el encuadre, también
    img.addEventListener('load', () => void this.swapPoster(img));
    this.heroVideo.addEventListener('loadedmetadata', () => this.videoTex?.dispose());
    document.documentElement.classList.add('has-bridge');
  }

  private async swapPoster(img: HTMLImageElement) {
    this.introKind = img.naturalHeight > img.naturalWidth ? 'ph' : 'pc';
    this.measure();
    const src = img.currentSrc;
    const next = await this.loader.loadAsync(src);
    // Ha vuelto a cambiar mientras se descargaba
    if (src !== img.currentSrc) return next.dispose();
    next.flipY = false;
    next.generateMipmaps = false;
    next.minFilter = LinearFilter;
    this.posterTex?.dispose();
    this.posterTex = next;
  }

  /** Pone en la pantalla la foto de una sección en lugar de la portada, o la quita. */
  private show(view?: HTMLCanvasElement, skin?: Skin) {
    this.photo?.dispose();
    this.photo = undefined;
    this.skin = skin;
    if (!view) return;
    this.photo = new CanvasTexture(view);
    this.photo.flipY = false;
    this.photo.minFilter = LinearMipmapLinearFilter;
    this.photo.anisotropy = 4;
  }

  /** Empieza un viaje: desde Servicios sigue el dispositivo que está a la vista, hasta el final; desde las demás, su imagen llena la ventana. */
  private depart(trip: Trip) {
    this.trip = { ...trip, back: false };
    void this.stand.show();
    if (trip.inside) return;
    this.show(trip.from, trip.fromSkin);
    this.setKind(this.introKind);
    this.q = 0;
  }

  /** Pasos del viaje: al cerrarse, relevo de imagen; al llenar otra vez la ventana, se ha llegado. */
  private turn(trip: NonNullable<DeviceActor['trip']>) {
    if (Math.abs(this.q - (trip.back ? 0 : CLOSED)) > 1e-4) return;
    if (trip.back) {
      this.trip = undefined;
      trip.end();
      return;
    }
    trip.back = true;
    this.show(trip.dark(), trip.toSkin);
  }

  /** Tras un viaje, el dispositivo y la captura vuelven a ser los del servicio que toca. */
  private async restore() {
    const { kind, screen } = this.el.dataset as { kind: Kind; screen: string };
    if (this.kind === kind && this.screen === screen) return;
    const tex = await this.texture(screen);
    if (this.bridging || this.el.dataset.screen !== screen) return;
    this.setKind(kind);
    this.screen = screen;
    const u = this.screens[kind].uniforms;
    u.uB.value = tex;
    u.uMix.value = 1;
  }

  /** Sube las texturas antes de usarlas, para que el primer scroll no dé un tirón. */
  warm(gl: WebGLRenderer) {
    if (this.posterTex) gl.initTexture(this.posterTex);
    gl.initTexture(this.screens[this.kind].uniforms.uB.value);
  }

  /** Luz de la escena durante el paso: la portada va a oscuras y el dispositivo se ilumina al alejarse. */
  get glow() {
    return smooth(0.04, 0.26, this.q);
  }

  /**
   * Paso de Servicios a «El proceso», atado al scroll (`c` de 0 a 1): el lienzo se queda quieto, los objetos se retiran
   * hacia fuera, el muro toma el corte de la sección nueva y aparece su texto.
   */
  seal(c: number) {
    const on = c > 0.002 && c < 0.998;
    if (!on && !this.sealing) return;
    const { classList } = document.documentElement;
    if (on !== this.sealing) {
      this.sealing = on;
      classList.toggle('sealing', on);
      if (!on) {
        for (const el of [...this.process, this.svcBody]) el?.style.removeProperty('opacity');
        document.dispatchEvent(new Event('bridge:end'));
        return;
      }
    }
    classList.add('on-light', 'nav-dark');
    classList.toggle('in-room', c > 0.45);
    if (this.svcBody) this.svcBody.style.opacity = String(1 - smooth(0, 0.3, c));
    for (const el of this.process) el.style.opacity = String(smooth(0.6, 0.95, c));
  }

  /** «El proceso» se va hacia arriba con su muro: el lienzo deja de estar fijo y sube con la página, sin desfase. */
  private carry(on: boolean) {
    if (on === this.carried) return;
    this.carried = on;
    const { style } = document.querySelector<HTMLElement>('[data-stage]')!;
    const next = document.getElementById('proceso')!;
    style.position = on ? 'absolute' : '';
    style.top = on ? `${next.getBoundingClientRect().top + scrollY}px` : '';
    style.bottom = on ? 'auto' : '';
  }

  /** Devuelve la página a su estado normal, sin nada de la transición. */
  release() {
    if (this.trip) {
      const { end } = this.trip;
      this.trip = undefined;
      end();
    }
    if (!this.bridging) return;
    this.bridging = false;
    this.show();
    void this.restore();
    void this.stand.show(this.el.dataset.stand);
    document.documentElement.classList.remove('bridge', 'is-bridging');
    if (this.lid) this.lid.rotation.x = LID_OPEN;
    for (const k of ['pc', 'ph'] as Kind[]) this.screens[k].uniforms.uPower.value = 1;
    document.dispatchEvent(new Event('bridge:end'));
    this.heroCopy?.style.removeProperty('opacity');
    this.svcBody?.style.removeProperty('opacity');
  }

  /** Aleja la imagen de la portada (`e` = 0, llena la ventana) hasta la pantalla del dispositivo en la pose dada (`e` = 1). */
  private placeAway(e: number, restScale: number, x1: number, y1: number) {
    const st = this.stage;
    const k = this.kind;
    // La pantalla cubre la imagen de la portada. La del dispositivo que tiene su proporción encaja justa;
    // la otra la rebasa y la imagen se reencuadra dentro mientras se aleja, sin deformarse.
    const frame = this.photo ? { x: innerWidth / 2, y: innerHeight / 2, w: innerWidth, h: innerHeight } : this.frame;
    const [fw, fh] = [frame.w * st.unitsPerPx, frame.h * st.unitsPerPx];
    const native = k === this.introKind && !this.photo;
    const s0 = native ? fw / this.screenW[k] : Math.max(fw / this.screenW[k], fh / this.screenH[k]);
    const uni = this.screens[k].uniforms;
    if (native) uni.uFit.value.set(1, 1);
    else {
      uni.uFit.value.set((this.screenW[k] * s0) / fw, (this.screenH[k] * s0) / fh);
      uni.uFit.value.multiplyScalar(Math.pow(uni.uFit.value.y, -e));
    }
    uni.uEdge.value = this.photo ? -1 : native ? 0 : 0.08 * e;
    // Escala exponencial: se percibe como una cámara que se aleja a velocidad constante.
    const scale = s0 * Math.pow(restScale / s0, e);
    const w = (s0 - scale) / (s0 - restScale);
    const c = this.tmp;
    const at = (rx: number, s: number) => c.copy(this.center[k]).applyAxisAngle(X_AXIS, rx).multiplyScalar(s);
    // Centro de la pantalla en destino, y de ahí al actual.
    at(REST[k].pitch, restScale);
    const sx = lerp(st.toWorldX(frame.x), x1 + c.x, w);
    const sy = lerp(st.toWorldY(frame.y), y1 + c.y, w);
    const sz = lerp(0, c.z, w);
    const rx = lerp(SCREEN[k].tilt, REST[k].pitch, e);
    at(rx, scale);
    this.root.position.set(sx - c.x, sy - c.y, sz - c.z);
    this.root.scale.setScalar(scale);
    this.rig.rotation.set(rx, 0, 0);
  }

  /** Suelo y huella bajo el dispositivo en reposo. */
  private settle(scale: number, yaw: number) {
    const f = this.foot[this.kind];
    const tilt = REST[this.kind].pitch;
    const { x, y } = this.root.position;
    // Altura a la que el plano inclinado de la base corta z = 0.
    const base = y + scale * f.y * (Math.cos(tilt) + Math.sin(tilt) * Math.tan(TILT));
    Object.assign(this.ground, { y: base, x: x + Math.sin(yaw) * f.z * scale, z: Math.cos(yaw) * f.z * scale, w: f.w * scale, d: f.d * scale, yaw, shade: 1 });
  }

  /** Un fotograma del paso. Llega con el dispositivo ya puesto en su pose final, que es el destino del viaje. */
  private playBridge(q: number) {
    const st = this.stage;
    const at = ([a, b]: readonly [number, number]) => smooth(a, b, q);
    const pc = this.kind === 'pc';
    const [vw, vh] = [innerWidth, innerHeight];
    const box = BOX[this.kind];
    const mid = Math.min((vw * (split.matches ? 0.6 : 0.9)) / box.w, (vh * 0.68) / box.h) * st.unitsPerPx;
    const [cx, cy] = [st.toWorldX(vw / 2), st.toWorldY(vh * 0.52)];
    const closing = at(PHASE.close);
    const lifted = at(PHASE.open);
    const shut = closing - lifted;
    const move = at(PHASE.move);

    const to = { x: this.root.position.x, y: this.root.position.y, s: this.root.scale.x };
    const { x, y } = this.rig.rotation;
    this.placeAway(at(PHASE.away), mid, cx, cy); // también deja la imagen encuadrada en la pantalla
    if (q > PHASE.away[1]) {
      const size = mid * Math.pow(to.s / mid, move);
      this.root.position.set(lerp(cx, to.x, move), lerp(cy, to.y, move), 0);
      this.root.scale.setScalar(size);
      // Cerrado queda por debajo de su centro y casi de canto: sube y se inclina para que se vea la tapa.
      if (pc) this.root.position.y += 0.6 * shut * size;
      this.rig.rotation.set(lerp(REST[this.kind].pitch, x, move) + (pc ? 0.3 * shut : 0), y * move + (pc ? 0 : Math.PI * (closing + lifted)), 0);
    }
    if (this.lid) this.lid.rotation.x = LID_OPEN * (1 - shut);
    const on = q < SWAP ? 1 : smooth(PHASE.open[0] + 0.04, 0.95, q);
    this.screens[this.kind].uniforms.uPower.value = on;
    if (this.keys) this.keys.emissiveIntensity = KEYS_LIT * (q < SWAP ? at(PHASE.away) : on);
    // El cristal no refleja hasta el final: el brillo de la luz cruzaría la imagen.
    if (this.glass) this.glass.opacity = smooth(0.92, 1, q);

    const light = at(PHASE.light);
    this.opening = light;
    this.look = move;
    // La piedra asoma al alejarse la imagen y se recoge junto al corte cuando el muro llega a su sitio.
    this.lamp = smooth(0.03, 0.3, q) * (1 - smooth(0.62, 0.95, q));
    this.ground.shade = move * (1 - 0.7 * shut);
    const { classList } = document.documentElement;
    // Con la foto casi a pantalla completa, la cabecera es la de su sección.
    const full = this.photo && q < 0.12 ? this.skin : undefined;
    classList.toggle('on-light', full?.light ?? light > 0.35);
    classList.toggle('nav-dark', full?.nav ?? light > 0.8);
    classList.toggle('in-room', !!full?.nav);
    if (this.heroCopy) this.heroCopy.style.opacity = String(1 - smooth(0, 0.1, q));
    if (this.svcBody) this.svcBody.style.opacity = String(at(PHASE.text));
  }

  /** Arrastrar (ratón, dedo o lápiz) y flechas del teclado giran el dispositivo. */
  private bindInput() {
    const el = this.el;
    const u = this.user;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    let moved = 0;
    el.tabIndex = 0;
    el.classList.add('is-live');

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      u.held = true;
      moved = 0;
      u.vy = u.vp = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = e.timeStamp;
      // La captura va al propio enlace: si no, el navegador no le entregaría la pulsación.
      (e.target as Element).setPointerCapture(e.pointerId);
      el.classList.add('is-dragging');
    });
    el.addEventListener('pointermove', (e) => {
      if (!u.held) return;
      moved += Math.hypot(e.clientX - lastX, e.clientY - lastY);
      const dt = Math.max(1, e.timeStamp - lastT) / 1000;
      // Una pasada de lado a lado del hueco es algo más de media vuelta.
      const k = 3.6 / Math.max(240, this.rect.w);
      const dy = (e.clientX - lastX) * k;
      const dp = (e.clientY - lastY) * k * 0.7;
      u.yaw += dy;
      u.pitch = Math.min(PITCH_MAX, Math.max(-PITCH_MAX, u.pitch + dp));
      u.vy = dy / dt;
      u.vp = dp / dt;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = e.timeStamp;
    });
    const release = (e: PointerEvent) => {
      if (!u.held) return;
      u.held = false;
      u.idle = 0;
      // Si el puntero llevaba un rato quieto no hay inercia.
      if (e.timeStamp - lastT > 80) u.vy = u.vp = 0;
      el.classList.remove('is-dragging');
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);

    // Al soltar después de girarlo no se abre la web ni se da la vuelta a la tarjeta.
    el.addEventListener('click', (e) => {
      if (moved > DRAG_SLOP) e.preventDefault();
      else if ((e.target as Element).closest('[data-card-turn]')) this.stand.turnOver();
      moved = 0;
    });
    el.addEventListener('dragstart', (e) => e.preventDefault());

    el.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-0.35, 0], ArrowRight: [0.35, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[e.key];
      if (!step) return;
      // Las flechas aquí giran el dispositivo: no cambian de servicio ni de pantalla.
      e.preventDefault();
      e.stopPropagation();
      u.vy = step[0] * 6;
      u.vp = step[1] * 6;
      u.idle = 0;
    });
  }

  /** Entrada: el portátil aparece cerrado, se abre por la bisagra y la pantalla se enciende con un barrido. */
  open() {
    if (this.opened || !this.ready) return;
    this.opened = true;
    const s = this.screens[this.kind].uniforms;
    const tl = (this.entry = gsap.timeline());
    tl.to(this.pose, { scale: 1, duration: 1.0, ease: EASE }, 0);
    if (this.kind === 'pc' && this.lid) {
      this.lid.rotation.x = 0;
      tl.to(this.lid.rotation, { x: LID_OPEN, duration: 1.15, ease: 'power3.inOut' }, 0.1);
    }
    s.uPower.value = 1;
    s.uMix.value = 0;
    tl.to(s.uMix, { value: 1, duration: 0.9, ease: 'power2.inOut' }, this.kind === 'pc' ? 0.9 : 0.3);
    if (this.keys) tl.to(this.keys, { emissiveIntensity: KEYS_LIT, duration: 0.8, ease: 'power2.out' }, 0.9);
  }

  private async onChange(d: Change) {
    if (d.reason === 'init') return;
    this.measure(); // al cambiar de servicio el hueco cambia de lado
    const direct = this.arriving;
    if (direct) {
      this.swap?.progress(1);
      this.setKind(d.kind);
      void this.stand.show(); // el suyo sale al acabar el paso (`release`)
    } else void this.stand.show(d.stand);
    if (this.trip) return; // lo pone `restore` al acabar
    const tex = await this.texture(d.screen);
    if (direct || !this.opened || this.photo) {
      // Aún no ha entrado en pantalla, o lleva la foto de otra sección: se prepara el estado sin animar.
      this.setKind(d.kind);
      this.screen = d.screen;
      this.screens[d.kind].uniforms.uB.value = tex;
      return;
    }
    this.swap?.kill();
    const tl = (this.swap = gsap.timeline());

    if (d.kind !== this.kind) {
      // Cambio de dispositivo: medio giro, relevo de modelo al quedar de canto y vuelta.
      const to = d.kind;
      tl.to(this.pose, { spin: (Math.PI / 2) * d.dir, scale: 0.86, duration: 0.32, ease: 'power2.in' }, 0)
        .add(() => {
          this.setKind(to);
          this.screen = d.screen;
          const u = this.screens[to].uniforms;
          u.uA.value = tex;
          u.uB.value = tex;
          u.uMix.value = 1;
          u.uPower.value = 1;
          if (to === 'pc' && this.lid) this.lid.rotation.x = LID_OPEN;
          if (this.keys) this.keys.emissiveIntensity = KEYS_LIT;
          this.pose.spin = (-Math.PI / 2) * d.dir;
          // El dispositivo nuevo entra en su pose de reposo.
          Object.assign(this.user, { yaw: 0, pitch: 0, vy: 0, vp: 0 });
        })
        .to(this.pose, { spin: 0, scale: 1, duration: 0.48, ease: EASE });
      return;
    }
    // Mismo dispositivo: leve giro en la dirección del cambio y barrido de luz en la pantalla.
    const u = this.screens[this.kind].uniforms;
    u.uA.value = u.uMix.value > 0.5 ? u.uB.value : u.uA.value;
    u.uB.value = tex;
    this.screen = d.screen;
    u.uMix.value = 0;
    tl.to(u.uMix, { value: 1, duration: 0.6, ease: 'power2.inOut' }, 0)
      .to(this.pose, { kick: -0.3 * d.dir, duration: 0.22, ease: 'power2.out' }, 0)
      .to(this.pose, { kick: 0, duration: 0.5, ease: EASE }, 0.22);
  }

  private setKind(k: Kind) {
    this.kind = k;
    this.el.dataset.model = k;
    this.models.pc.visible = k === 'pc';
    this.models.ph.visible = k === 'ph';
  }

  update(dt: number, time: number, scroll: number, vh: number) {
    if (!this.ready) return;
    const st = this.stage;
    const r = this.rect;
    const p = clamp01(scroll / this.end);
    scroll -= this.pinned();
    const can = !!this.posterTex && this.frame.w > 1;
    const { trip } = this;
    // Más allá de Servicios el paso se da por terminado.
    if (!trip && (this.q < 0 || !can || scroll > this.end + vh * 0.5)) this.q = p;
    else {
      // En marcha cuenta el tiempo real: en un equipo lento da saltos, pero no se alarga (`dt` viene limitado).
      const rate = this.q >= DARK.from && this.q < DARK.to ? DARK.rate : 1;
      const step = (this.bridging ? Math.min(0.4, time - this.last) : dt) * rate;
      this.q += Math.min(step / BRIDGE.go, Math.max(-step / BRIDGE.back, (trip ? (trip.back ? 0 : CLOSED) : p) - this.q));
    }
    if (trip) this.turn(trip);
    this.last = time;
    const q = this.q;
    const ended = (v: number) => Math.abs(q - v) < 0.001 && Math.abs(p - v) < 0.001;
    const bridging = !!trip || (can && !ended(0) && !ended(1));
    if (bridging && !this.bridging) {
      this.bridging = true;
      // Un cambio a medias se da por terminado, y las vueltas completas no se deshacen.
      for (const t of [this.swap, this.entry]) if (t?.isActive()) t.progress(1);
      this.user.yaw = Math.atan2(Math.sin(this.user.yaw), Math.cos(this.user.yaw));
      document.documentElement.classList.add('bridge');
      if (!this.opened) {
        this.opened = true;
        this.pose.scale = 1;
        this.screens[this.kind].uniforms.uPower.value = 1;
        if (this.lid) this.lid.rotation.x = LID_OPEN;
      }
    } else if (!bridging) {
      this.release();
    }
    // Mientras se mueve, scripts/snap.ts no admite otro salto.
    document.documentElement.classList.toggle('is-bridging', !!trip || (bridging && Math.abs(p - q) > 0.001));
    this.offset = bridging ? 0 : scroll - this.end;
    // En «El proceso» sigue haciendo falta la sala, ya sin dispositivos.
    this.visible = bridging || (p > 0.001 && this.offset < vh * 2);
    const here = this.visible && this.offset < vh;
    this.carry(this.visible && !here);
    this.root.visible = here;
    this.stand.root.visible = here && this.stand.shown && !this.photo && (!this.bridging || !!trip); // no viene de otra sección con el del último servicio
    this.syncClip(here, this.opened && (!bridging || q >= PHASE.open[0]));
    if (!this.visible) {
      this.placeCardButton(false);
      this.seal(0);
      return;
    }

    // Giro del usuario: inercia al soltar y, tras un rato quieto, vuelta suave al reposo.
    const u = this.user;
    if (!u.held) {
      u.yaw += u.vy * dt;
      u.pitch = Math.min(PITCH_MAX, Math.max(-PITCH_MAX, u.pitch + u.vp * dt));
      u.vy = damp(u.vy, 0, 3.2, dt);
      u.vp = damp(u.vp, 0, 5, dt);
      u.idle += dt;
      if (u.idle > SETTLE_AFTER) {
        // Por el camino corto: nunca deshace vueltas completas.
        u.yaw = Math.atan2(Math.sin(u.yaw), Math.cos(u.yaw));
        u.yaw = damp(u.yaw, 0, 2.4, dt);
        u.pitch = damp(u.pitch, 0, 2.4, dt);
      }
    }

    const box = this.box(this.kind);
    const { mid, h } = this.slot(this.kind);
    const fit = Math.min(r.w / box.w, h / box.h);
    const c = this.cur;
    const side = this.standSide();
    const duo = this.duo(this.kind);
    const to = { s: fit, x: r.x + r.w / 2 - side * (duo?.dev ?? 0) * fit, y: mid, yaw: this.yaw };
    if (!c.s) Object.assign(c, to);
    c.s = damp(c.s, to.s, 10, dt);
    c.x = damp(c.x, to.x, 5, dt);
    c.y = damp(c.y, to.y, 8, dt);
    c.yaw = damp(c.yaw, to.yaw, 5, dt);
    const scale = this.cur.s * st.unitsPerPx * this.pose.scale;
    // Su sitio con Servicios encajado.
    this.root.position.set(st.toWorldX(c.x), st.toWorldY(c.y - this.end), 0);
    this.root.scale.setScalar(scale);
    const rest = REST[this.kind];
    // El ojo no está en el centro: se gira lo mismo para que el dispositivo se vea como si lo estuviera.
    const face = c.yaw + Math.atan(this.room.eye.x / DIST);
    this.rig.rotation.set(rest.pitch + u.pitch, face + u.yaw + this.pose.spin + this.pose.kick, 0);
    this.settle(scale, face + u.yaw + this.pose.spin);
    // El acompañante se apoya en el mismo suelo que el dispositivo y gira con él, algo más vuelto hacia el centro.
    if (duo) {
      const s = fit * st.unitsPerPx;
      const x = st.toWorldX(r.x + r.w / 2 + side * duo.stand * fit);
      const y = st.toWorldY(mid - this.end) + s * this.foot[this.kind].y * (Math.cos(rest.pitch) + Math.sin(rest.pitch) * Math.tan(TILT));
      this.stand.aim(x, y, s * (duo.size ?? 1), this.yaw - side * 0.22 + Math.atan(this.room.eye.x / DIST), this.room.eye.x, duo.ahead, dt);
    }
    // Al irse a «El proceso» salen por su lado (o hacia abajo en vertical), sin sombra ya.
    const gone = this.bridging ? 0 : clamp01(this.offset / vh);
    const out = smooth(0, 0.62, gone);
    const away = this.root.position.x < 0 ? -1 : 1;
    const dx = split.matches ? away * st.width * st.unitsPerPx * 0.62 * out : 0;
    const dy = split.matches ? 0 : -st.height * st.unitsPerPx * 0.9 * out;
    this.root.position.x += dx;
    this.root.position.y += dy;
    this.rig.rotation.y -= away * 0.7 * out;
    this.ground.shade *= 1 - smooth(0, 0.3, gone);
    this.stand.update(dt, u.yaw - away * 0.7 * out, dx, dy, 1 - smooth(0, 0.3, gone), u.idle < SETTLE_AFTER || !!this.cardButton?.matches(':hover, :focus-visible'));
    this.placeCardButton(!this.bridging && gone < 0.02);

    const uni = this.screens[this.kind].uniforms;
    uni.uIn.value = can && q < SWAP ? 0 : 1;
    if (uni.uIn.value < 1) {
      const v = this.heroVideo!;
      const live = v.classList.contains('is-on') && v.readyState >= 2;
      if (live) this.videoTex!.needsUpdate = true;
      uni.uV.value = this.photo ?? (live ? this.videoTex! : this.posterTex!);
    }
    if (!this.bridging) {
      if (this.glass) this.glass.opacity = 1;
      this.opening = 1;
      this.onward = smooth(0.08, 0.92, gone);
      this.calm = smooth(vh, vh * 1.4, this.offset);
      this.look = 1;
      this.lamp = 0;
      this.seal(gone);
      return;
    }
    this.onward = this.calm = 0;
    this.playBridge(q);
  }
}
