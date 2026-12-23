// Bocetos de intro: cinco propuestas de animación para el logo y para la entrada del portátil,
// con los modelos reales de la web. Solo lo usa la página /bocetos/ (no forma parte del sitio).
import gsap from 'gsap';
import {
  ACESFilmicToneMapping,
  type Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  Group,
  type Object3D,
  SRGBColorSpace,
  TextureLoader,
  WebGLRenderer,
} from 'three';
import { EASE } from './ease';
import { createSymbolMaterial, createSymbolUniforms } from './materials';
import { loadModel } from './models';
import { Stage } from './stage';

const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
const LOCKUP_CX = 1.3919;
const LID_OPEN = -1.885;
const TAU = Math.PI * 2;

/** Todo lo animable. Cada boceto parte de `rest()` y mueve lo que necesita. */
interface State {
  logo: { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number; dim: number; word: number };
  /** Desplazamientos de cada pieza del logo respecto a su sitio. */
  c: { x: number; y: number; ry: number };
  cloak: { x: number; y: number; z: number };
  studios: { x: number; y: number; z: number };
  laptop: { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number; lid: number; screen: number; keys: number; on: number };
  env: number;
}
const rest = (): State => ({
  logo: { x: 0, y: 0, z: 0, rx: 0.06, ry: -0.2, rz: 0, s: 1, dim: 1, word: 1 },
  c: { x: 0, y: 0, ry: 0 },
  cloak: { x: 0, y: 0, z: 0 },
  studios: { x: 0, y: 0, z: 0 },
  laptop: { x: 0, y: 0, z: 0, rx: 0.16, ry: 0, rz: 0, s: 1, lid: 0, screen: 0, keys: 0, on: 0 },
  env: 1,
});

type Uniforms = ReturnType<typeof createSymbolUniforms>;
type Build = (tl: gsap.core.Timeline, s: State, u: Uniforms) => void;

/** Momento en que el logo cede el sitio y entra el portátil. */
const T2 = 3.3;

/** Salida común del logo: se recoge arriba a la izquierda, donde vive el logo de la cabecera. */
function dock(tl: gsap.core.Timeline, s: State) {
  tl.to(s.logo, { x: -3.9, y: 2.35, s: 0.2, ry: 0, rx: 0, word: 0, duration: 0.85, ease: EASE }, T2 - 0.3);
}

export const SKETCHES: Array<{ id: string; name: string; logo: string; laptop: string; build: Build }> = [
  {
    id: 'barrido',
    name: 'Barrido de luz',
    logo: 'Una franja de luz recorre la C y la va descubriendo mientras gira hasta quedar de frente. El rótulo aparece al final.',
    laptop: 'Llega cerrado, se abre por la bisagra y la pantalla se enciende con un barrido. Después se ilumina el teclado.',
    build(tl, s, u) {
      Object.assign(s.logo, { rx: 0.42, ry: -1.05, rz: -0.08, s: 1.15, word: 0 });
      u.uReveal.value = -2.2;
      u.uEdgeI.value = 3;
      tl.to(u.uReveal, { value: 2.4, duration: 1.4, ease: 'power2.inOut' }, 0.1)
        .to(u.uEdgeI, { value: 0, duration: 0.5 }, 1.25)
        .to(s.logo, { rx: 0.06, ry: -0.2, rz: 0, s: 1, duration: 2.2, ease: EASE }, 0.1)
        .to(s.logo, { word: 1, duration: 0.8, ease: 'power2.out' }, 1.1)
        .fromTo(u.uSweep, { value: -2.3 }, { value: 2.5, duration: 1, ease: 'power1.inOut' }, 1.4)
        .to(u.uSweepI, { value: 1.5, duration: 0.3 }, 1.4)
        .to(u.uSweepI, { value: 0, duration: 0.45 }, 1.95);
      dock(tl, s);
      Object.assign(s.laptop, { s: 0.88 });
      tl.to(s.laptop, { on: 1, duration: 0.4 }, T2 + 0.2)
        .to(s.laptop, { s: 1, duration: 1, ease: EASE }, T2 + 0.2)
        .to(s.laptop, { lid: 1, duration: 1.15, ease: 'power3.inOut' }, T2 + 0.4)
        .to(s.laptop, { screen: 1, duration: 0.8, ease: 'power2.inOut' }, T2 + 1.25)
        .to(s.laptop, { keys: 1, duration: 0.8, ease: 'power2.out' }, T2 + 1.5);
    },
  },
  {
    id: 'ensamblaje',
    name: 'Ensamblaje',
    logo: 'El logo se monta por piezas: la C entra girando desde la izquierda, «cLoak» cae desde arriba y «STUDIOS» sube desde abajo, y encajan con un destello.',
    laptop: 'Entra volando desde la derecha, girado, se asienta de frente y se abre. El teclado se enciende al encajar.',
    build(tl, s, u) {
      Object.assign(s.c, { x: -9, ry: -TAU });
      Object.assign(s.cloak, { y: 4.5, z: 2 });
      Object.assign(s.studios, { y: -4.5, z: 2 });
      tl.to(s.c, { x: 0, ry: 0, duration: 1.5, ease: 'power3.out' }, 0.1)
        .to(s.cloak, { y: 0, z: 0, duration: 1.1, ease: 'back.out(1.5)' }, 0.75)
        .to(s.studios, { y: 0, z: 0, duration: 1.1, ease: 'back.out(1.5)' }, 0.95)
        .fromTo(s.logo, { s: 1 }, { s: 1.06, duration: 0.14, yoyo: true, repeat: 1 }, 1.95)
        .fromTo(u.uSweep, { value: -2.3 }, { value: 2.5, duration: 0.7, ease: 'power1.inOut' }, 1.9)
        .to(u.uSweepI, { value: 1.8, duration: 0.2 }, 1.9)
        .to(u.uSweepI, { value: 0, duration: 0.4 }, 2.3);
      dock(tl, s);
      Object.assign(s.laptop, { x: 9, ry: 1.5, rz: 0.25 });
      tl.set(s.laptop, { on: 1 }, T2 + 0.15)
        .to(s.laptop, { x: 0, ry: 0, rz: 0, duration: 1.3, ease: 'power3.out' }, T2 + 0.15)
        .to(s.laptop, { lid: 1, duration: 0.9, ease: 'back.out(1.2)' }, T2 + 1.1)
        .to(s.laptop, { screen: 1, duration: 0.5 }, T2 + 1.7)
        .to(s.laptop, { keys: 1, duration: 0.35 }, T2 + 1.75);
    },
  },
  {
    id: 'giro',
    name: 'Giro',
    logo: 'La C llega de canto girando rápido sobre sí misma, como una moneda, y va frenando hasta quedar de frente. El rótulo se despliega cuando se detiene.',
    laptop: 'Aparece de espaldas, con la C de la tapa a la vista, y da media vuelta mientras se abre hasta mostrar la pantalla.',
    build(tl, s) {
      Object.assign(s.logo, { ry: TAU * 2.5 + Math.PI / 2, s: 0.55, word: 0, rx: 0 });
      Object.assign(s.cloak, { x: -1.6 });
      Object.assign(s.studios, { x: -1.6 });
      tl.to(s.logo, { ry: -0.2, rx: 0.06, duration: 2.3, ease: 'expo.out' }, 0.1)
        .to(s.logo, { s: 1, duration: 1.6, ease: 'power3.out' }, 0.1)
        .to(s.logo, { word: 1, duration: 0.6 }, 1.5)
        .to(s.cloak, { x: 0, duration: 0.8, ease: EASE }, 1.5)
        .to(s.studios, { x: 0, duration: 0.8, ease: EASE }, 1.62);
      dock(tl, s);
      Object.assign(s.laptop, { ry: Math.PI + 0.5, lid: 0.55, s: 0.9 });
      tl.to(s.laptop, { on: 1, duration: 0.35 }, T2 + 0.2)
        .to(s.laptop, { ry: 0, s: 1, duration: 2.3, ease: 'power2.inOut' }, T2 + 0.3)
        .to(s.laptop, { lid: 1, duration: 1.6, ease: 'power2.inOut' }, T2 + 0.9)
        .to(s.laptop, { screen: 1, duration: 0.7 }, T2 + 1.6)
        .to(s.laptop, { keys: 1, duration: 0.7 }, T2 + 2.0);
    },
  },
  {
    id: 'encendido',
    name: 'Encendido',
    logo: 'Todo empieza a oscuras, con el logo apenas insinuado. La luz parpadea y se enciende mientras la cámara se acerca despacio.',
    laptop: 'Se abre a oscuras: lo primero que se ve es la luz de la pantalla saliendo por la rendija. Después se enciende la sala.',
    build(tl, s) {
      s.env = 0.04;
      Object.assign(s.logo, { z: -4.5, ry: -0.32 });
      tl.to(s.logo, { z: 0, ry: -0.2, duration: 3, ease: 'power1.out' }, 0)
        .to(s, { env: 0.6, duration: 0.07 }, 0.7)
        .to(s, { env: 0.06, duration: 0.07 }, 0.8)
        .to(s, { env: 0.85, duration: 0.06 }, 0.95)
        .to(s, { env: 0.25, duration: 0.06 }, 1.03)
        .to(s, { env: 1, duration: 0.7, ease: 'power2.out' }, 1.15);
      dock(tl, s);
      tl.to(s, { env: 0.05, duration: 0.5 }, T2 - 0.3)
        .set(s.laptop, { on: 1, screen: 1 }, T2 + 0.3)
        .to(s.laptop, { lid: 1, duration: 1.8, ease: 'power2.inOut' }, T2 + 0.3)
        .to(s, { env: 1, duration: 0.9, ease: 'power2.out' }, T2 + 2.0)
        .to(s.laptop, { keys: 1, duration: 0.6 }, T2 + 2.0);
    },
  },
  {
    id: 'caida',
    name: 'Caída y rebote',
    logo: 'La C cae desde arriba y rebota al aterrizar. Del impacto sale el rótulo, que se desliza desde detrás de ella.',
    laptop: 'Sube desde abajo con un pequeño rebote, la tapa se abre de golpe y el conjunto se inclina un instante hacia ti.',
    build(tl, s) {
      Object.assign(s.logo, { y: 6.5, rz: 0.35, word: 0 });
      Object.assign(s.cloak, { x: -2.6 });
      Object.assign(s.studios, { x: -2.6 });
      tl.to(s.logo, { y: 0, duration: 1.3, ease: 'bounce.out' }, 0.1)
        .to(s.logo, { rz: 0, duration: 1.3, ease: 'elastic.out(1, 0.5)' }, 0.25)
        .to(s.logo, { word: 1, duration: 0.4 }, 1.25)
        .to(s.cloak, { x: 0, duration: 0.9, ease: 'back.out(1.6)' }, 1.25)
        .to(s.studios, { x: 0, duration: 0.9, ease: 'back.out(1.6)' }, 1.4);
      dock(tl, s);
      Object.assign(s.laptop, { y: -6.5 });
      tl.set(s.laptop, { on: 1 }, T2 + 0.15)
        .to(s.laptop, { y: 0, duration: 1, ease: 'back.out(1.4)' }, T2 + 0.15)
        .to(s.laptop, { lid: 1, duration: 0.6, ease: 'back.out(1.8)' }, T2 + 0.95)
        .to(s.laptop, { screen: 1, duration: 0.35 }, T2 + 1.35)
        .to(s.laptop, { keys: 1, duration: 0.5 }, T2 + 1.45)
        .to(s.laptop, { rx: 0.34, duration: 0.5, ease: 'power2.out' }, T2 + 1.5)
        .to(s.laptop, { rx: 0.16, duration: 0.9, ease: EASE }, T2 + 2.0);
    },
  },
];

/** Monta la escena en `canvas` y devuelve cómo reproducir cada boceto. */
export async function mountSketches(canvas: HTMLCanvasElement) {
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  gl.setClearColor(0x000000, 1);
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = 1.05;
  gl.outputColorSpace = SRGBColorSpace;
  const stage = new Stage(gl);

  const [cModel, word, laptop, shot] = await Promise.all([
    loadModel('c-symbol'),
    loadModel('wordmark'),
    loadModel('laptop'),
    new TextureLoader().loadAsync(`${base}assets/screens/web-pc.webp`),
  ]);
  shot.colorSpace = SRGBColorSpace;
  shot.flipY = false;
  shot.anisotropy = 8;

  // --- logo
  const uniforms = createSymbolUniforms();
  let cMesh!: Mesh;
  cModel.traverse((o) => {
    if ((o as Mesh).isMesh) cMesh = o as Mesh;
  });
  cMesh.updateMatrix();
  uniforms.uObj.value.copy(cMesh.matrix);
  cMesh.material = createSymbolMaterial(uniforms);
  const cPivot = new Group();
  cPivot.add(cMesh);
  const wordMats: MeshStandardMaterial[] = [];
  word.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    (m.material as MeshStandardMaterial).transparent = true;
    wordMats.push(m.material as MeshStandardMaterial);
  });
  const cloak = word.getObjectByName('Word_cLoak')!;
  const studios = word.getObjectByName('Word_Studios')!;
  const home = { cloak: cloak.position.clone(), studios: studios.position.clone() };
  const body = new Group();
  body.position.x = -LOCKUP_CX;
  body.add(cPivot, word);
  const logo = new Group();
  logo.add(body);

  // --- portátil
  const screen = new MeshBasicMaterial({ map: shot });
  let keys: MeshStandardMaterial | undefined;
  const hidden: Object3D[] = [];
  laptop.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mat = m.material as MeshStandardMaterial;
    if (mat.name === 'Dev_Screen') m.material = screen;
    else if (mat.name === 'Dev_Glass') hidden.push(m);
    else if (mat.name === 'Dev_KeyTop') keys = mat;
  });
  hidden.forEach((o) => (o.visible = false));
  const lid = laptop.getObjectByName('Laptop_Lid')!;
  laptop.position.set(0, -0.98, 0.2);
  const rig = new Group();
  rig.add(laptop);
  stage.scene.add(logo, rig);

  let state = rest();
  let tl: gsap.core.Timeline | undefined;
  const LOGO_SCALE = 1.3;
  const LAPTOP_SCALE = 1.7;

  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    gl.setSize(w, h, false);
    stage.resize(w, h);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  gl.setAnimationLoop(() => {
    const s = state;
    // En pantallas estrechas todo se reduce para que quepa el logo completo.
    const fit = Math.min(1, canvas.clientWidth / canvas.clientHeight / 1.6);
    logo.position.set(s.logo.x * fit, s.logo.y, s.logo.z);
    logo.rotation.set(s.logo.rx, s.logo.ry, s.logo.rz);
    logo.scale.setScalar(s.logo.s * LOGO_SCALE * fit);
    cPivot.position.set(s.c.x, s.c.y, 0);
    cPivot.rotation.y = s.c.ry;
    cloak.position.set(home.cloak.x + s.cloak.x, home.cloak.y + s.cloak.y, home.cloak.z + s.cloak.z);
    studios.position.set(home.studios.x + s.studios.x, home.studios.y + s.studios.y, home.studios.z + s.studios.z);
    uniforms.uDim.value = s.logo.dim;
    word.visible = s.logo.word > 0.01;
    for (const m of wordMats) m.opacity = s.logo.word;

    rig.visible = s.laptop.on > 0.01;
    rig.position.set(s.laptop.x * fit, s.laptop.y, s.laptop.z);
    rig.rotation.set(s.laptop.rx, s.laptop.ry, s.laptop.rz);
    rig.scale.setScalar(s.laptop.s * LAPTOP_SCALE * fit * (0.9 + 0.1 * s.laptop.on));
    lid.rotation.x = LID_OPEN * s.laptop.lid;
    screen.color.setScalar(s.laptop.screen);
    if (keys) keys.emissiveIntensity = 0.85 * s.laptop.keys;
    stage.scene.environmentIntensity = s.env;
    gl.render(stage.scene, stage.camera);
  });

  return {
    /** Reproduce el boceto `i` desde el principio, en bucle. */
    play(i: number) {
      tl?.kill();
      state = rest();
      Object.assign(uniforms.uReveal, { value: 3 });
      uniforms.uEdgeI.value = 0;
      uniforms.uSweepI.value = 0;
      tl = gsap.timeline({ repeat: -1, repeatDelay: 1.6 });
      // Cada vuelta parte del estado inicial del boceto.
      const s = state;
      SKETCHES[i].build(tl, s, uniforms);
      tl.to({}, { duration: 0.01 }, T2 + 3.6);
    },
  };
}
