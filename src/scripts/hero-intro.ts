// Intro del hero, al estilo de igloo.inc: al terminar la pantalla de carga, la
// escena aparece como una malla de alambre con líneas de construcción numeradas;
// un frente luminoso la va materializando desde el portal hacia fuera mientras la
// cámara entra y aterriza en el encuadre del diseño.
//
// Cómo funciona:
//  - Todos los materiales de la escena reciben un radio de revelado (uReveal)
//    medido desde el centro del portal: lo que queda fuera se descarta, y justo en
//    el frente se suma un brillo violeta.
//  - Cada malla lleva sus aristas como líneas: se ven fuera del radio, brillan en
//    el frente y desaparecen dentro.
//  - La niebla del resto de la página (Hero.astro) se abre con el mismo progreso.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  EdgesGeometry,
  LineSegments,
  Material,
  Mesh,
  Object3D,
  OneFactor,
  PerspectiveCamera,
  Points,
  Quaternion,
  Scene,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';

/**
 * Tiempos de la intro (s). Los comparte la cuadrícula 2D de la página
 * (intro-overlay.ts) para que el frente avance a la vez en 3D y en 2D.
 */
export const INTRO_T = {
  wireIn: 1.6, // la malla blanca termina de aparecer
  consIn: [0.5, 2.2] as const, // líneas de construcción naranjas
  consOut: [4.8, 6.4] as const,
  revealStart: 1.9, // el frente sale del centro del portal
  revealEnd: 6.2, // ha llegado a todo
  end: 7.2,
};
const T_WIRE = INTRO_T.wireIn;
const T_REVEAL_START = INTRO_T.revealStart;
const T_REVEAL_END = INTRO_T.revealEnd;
const T_END = INTRO_T.end;
const R_MAX = 12; // m desde el centro del portal (alcanza portátil y móvil, junto a la cámara)

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

export interface HeroIntro {
  /** Arranca la intro; `onTick` recibe el progreso del revelado (0–1). */
  play(onTick: (p: number) => void, speed?: number): Promise<void>;
  /** Llamar en cada fotograma con el tiempo de la escena (s). */
  update(t: number): void;
}

export function setupIntro(scene: Scene, model: Object3D, camera: PerspectiveCamera, center: Vector3, light: boolean): HeroIntro {
  const REVEAL = {
    uReveal: { value: -1 },
    uRevealCenter: { value: center.clone() },
    uWire: { value: 0 },
    uWireR: { value: 0 }, // radio hasta el que ya se ha dibujado la malla
    uCons: { value: 0 },
  };

  // ── Revelado en todos los materiales ──
  const patchShader = (m: ShaderMaterial) => {
    if (!m.vertexShader.includes('void main(){') || !m.fragmentShader.includes('void main(){')) return;
    m.uniforms = { ...m.uniforms, uReveal: REVEAL.uReveal, uRevealCenter: REVEAL.uRevealCenter };
    m.vertexShader =
      'varying vec3 vRevealPos;\n' + m.vertexShader.replace('void main(){', 'void main(){ vRevealPos = (modelMatrix*vec4(position,1.0)).xyz;');
    m.fragmentShader =
      'varying vec3 vRevealPos;\nuniform float uReveal;\nuniform vec3 uRevealCenter;\n' +
      m.fragmentShader.replace('void main(){', 'void main(){ if (distance(vRevealPos, uRevealCenter) > uReveal) discard;');
    m.needsUpdate = true;
  };
  const patchBuiltin = (m: Material) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uReveal = REVEAL.uReveal;
      sh.uniforms.uRevealCenter = REVEAL.uRevealCenter;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRevealPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRevealPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRevealPos;\nuniform float uReveal;\nuniform vec3 uRevealCenter;')
        .replace('void main() {', 'void main() {\n  float rvD = distance(vRevealPos, uRevealCenter);\n  if (rvD > uReveal) discard;')
        .replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n  gl_FragColor.rgb += vec3(1.0, 0.97, 1.0) * exp(-max(uReveal - rvD, 0.0) / 0.35) * 1.8;',
        );
    };
    m.customProgramCacheKey = () => 'hero-reveal';
    m.needsUpdate = true;
  };
  const patched = new Set<Material>();
  scene.traverse((obj) => {
    const r = obj as Mesh | Points;
    if (!(r as Mesh).isMesh && !(r as Points).isPoints) return;
    const mats = Array.isArray(r.material) ? r.material : [r.material];
    for (const m of mats) {
      if (patched.has(m)) continue;
      patched.add(m);
      if ((m as ShaderMaterial).isShaderMaterial) patchShader(m as ShaderMaterial);
      else patchBuiltin(m);
    }
  });

  // ── Malla de alambre (aristas de cada modelo) ──
  const wireMat = new ShaderMaterial({
    uniforms: { uReveal: REVEAL.uReveal, uRevealCenter: REVEAL.uRevealCenter, uWire: REVEAL.uWire, uWireR: REVEAL.uWireR },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; uniform float uReveal, uWire, uWireR; uniform vec3 uRevealCenter;
      void main(){
        float d = distance(vW, uRevealCenter);
        float drawn = smoothstep(uWireR, uWireR - 0.5, d);   // la malla se dibuja desde el centro
        float outside = step(uReveal, d) * drawn;
        float front = exp(-abs(d - uReveal) / 0.2) * step(0.0, uReveal);
        vec3 c = (vec3(0.9, 0.9, 0.95) * 0.7 * outside + vec3(1.0) * front * 1.8) * uWire;
        gl_FragColor = vec4(c, min(1.0, max(c.r, max(c.g, c.b))));
      }`,
  });
  const wires: LineSegments[] = [];
  model.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    // Las teclas son cientos de aristas juntas: en alambre serían una mancha
    if (mesh.name === 'Keys' || mesh.name === 'Trackpad') return;
    const lines = new LineSegments(new EdgesGeometry(mesh.geometry, 24), wireMat);
    lines.renderOrder = 10;
    mesh.add(lines);
    wires.push(lines);
  });

  // ── Líneas de construcción con números (como las cotas de igloo.inc) ──
  const cons = new Object3D();
  const consMat = new ShaderMaterial({
    uniforms: { uCons: REVEAL.uCons },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: /* glsl */ `void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `uniform float uCons; void main(){ vec3 c = vec3(1.0, 0.42, 0.08) * 0.85 * uCons; gl_FragColor = vec4(c, max(c.r, max(c.g, c.b))); }`,
  });
  const labels: SpriteMaterial[] = [];
  if (!light) {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pts: number[] = [];
    const nodes: Vector3[] = [];
    for (let i = 0; i < 16; i++)
      nodes.push(new Vector3(center.x + (rnd() - 0.5) * 9, center.y + (rnd() - 0.5) * 5, center.z + (rnd() - 0.2) * 7));
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const b = nodes[(i * 5 + 3) % nodes.length];
      const c = nodes[(i * 7 + 1) % nodes.length];
      pts.push(a.x, a.y, a.z, b.x, b.y, b.z, a.x, a.y, a.z, c.x, c.y, c.z);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    cons.add(new LineSegments(g, consMat));
    // Números en algunos nodos
    nodes.slice(0, 10).forEach((p, i) => {
      const cv = document.createElement('canvas');
      cv.width = 64;
      cv.height = 32;
      const ctx = cv.getContext('2d')!;
      ctx.font = '600 20px "JetBrains Mono Variable", monospace';
      ctx.fillStyle = '#ff8a3d';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(((i * 37 + 11) % 89) + 10), 6, 16);
      const tex = new CanvasTexture(cv);
      tex.colorSpace = SRGBColorSpace;
      const sm = new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
      labels.push(sm);
      const s = new Sprite(sm);
      s.position.copy(p);
      const d = p.distanceTo(camera.position);
      s.scale.set(0.035 * d, 0.0175 * d, 1);
      cons.add(s);
    });
  }
  cons.renderOrder = 11;
  scene.add(cons);

  // ── Cámara: entra desde más lejos y aterriza en el encuadre del diseño ──
  const camEnd = camera.position.clone();
  const qEnd = camera.quaternion.clone();
  const camStart = camEnd.clone().add(new Vector3(1.2, 0.9, 5.5));
  const look = new PerspectiveCamera();
  look.position.copy(camStart);
  look.lookAt(center.clone().lerp(camEnd.clone().setZ(0), 0.5));
  const qStart = look.quaternion.clone();
  const tmpQ = new Quaternion();
  camera.position.copy(camStart);
  camera.quaternion.copy(qStart);

  let t0 = -1;
  let speed = 1;
  let tick: ((p: number) => void) | null = null;
  let resolve: (() => void) | null = null;
  let finished = false;

  const finish = () => {
    finished = true;
    REVEAL.uReveal.value = 1e4;
    REVEAL.uWire.value = 0;
    REVEAL.uCons.value = 0;
    wires.forEach((w) => (w.visible = false));
    cons.visible = false;
    camera.position.copy(camEnd);
    camera.quaternion.copy(qEnd);
    tick?.(1);
    resolve?.();
  };

  return {
    play(onTick, s = 1) {
      tick = onTick;
      speed = s > 0 ? s : 1;
      return new Promise((res) => {
        resolve = res;
        t0 = -2; // se fija en el siguiente fotograma
      });
    },
    update(t) {
      if (finished || t0 === -1) return;
      if (t0 === -2) t0 = t;
      const e = (t - t0) * speed;
      if (e >= T_END) return finish();
      REVEAL.uWireR.value = smooth(0, T_WIRE, e) * (R_MAX + 1);
      REVEAL.uWire.value = smooth(0, 0.3, e) * (1 - smooth(T_REVEAL_END - 0.4, T_END, e));
      REVEAL.uCons.value = smooth(INTRO_T.consIn[0], INTRO_T.consIn[1], e) * (1 - smooth(INTRO_T.consOut[0], INTRO_T.consOut[1], e));
      labels.forEach((l) => (l.opacity = REVEAL.uCons.value * 0.9));
      const p = easeInOut(Math.min(1, Math.max(0, (e - T_REVEAL_START) / (T_REVEAL_END - T_REVEAL_START))));
      REVEAL.uReveal.value = e < T_REVEAL_START ? -1 : p * R_MAX;
      const k = easeOut(Math.min(1, e / (T_END - 0.2)));
      camera.position.lerpVectors(camStart, camEnd, k);
      camera.quaternion.copy(tmpQ.slerpQuaternions(qStart, qEnd, k));
      tick?.(p);
    },
  };
}

/** Color de la niebla (el del fondo de la web). */
export const INTRO_FOG = new Color('#07041a');
