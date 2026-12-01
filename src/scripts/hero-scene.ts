// Escena 3D del hero, en tiempo real con three.js.
//
// Solo es 3D lo que tiene que verse nítido: portátil, móvil, portal (con su panel
// de gráficas) y los cristales que lo rodean. Modelos: cLoak Studios/3d/hero.blend
// → public/hero3d/hero.glb. La roca, el planeta, los asteroides y la tarjeta de
// métricas siguen siendo las imágenes del diseño (Hero.astro).
//
// La cámara reproduce la de Diseño/principal.jpeg: en Blender (0,-10,0) mirando +Y
// con 50 mm, en three (0,0,10) mirando -Z. El lienzo ocupa exactamente la
// composición de 734×452 px (recorte x 436–1170, y 26–478 de la referencia).
//
// Movimiento mínimo, solo para que la escena «respire»: el portal y la cámara no
// se mueven; el portátil y el móvil flotan muy poco; los cristales giran despacio
// alrededor del portal; la neblina y el interior del portal fluyen.
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CustomBlending,
  OneFactor,
  DirectionalLight,
  EllipseCurve,
  Euler,
  Group,
  LoadingManager,
  HalfFloatType,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Points,
  Quaternion,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Timer,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface HeroSceneOptions {
  canvas: HTMLCanvasElement;
  /** Rectángulo de la composición del diseño (734×452); el lienzo lo ocupa entero. */
  frame: HTMLElement;
  /** Carpeta de recursos con el prefijo de despliegue, terminada en «/». */
  assets: string;
  lang: 'es' | 'en';
  reducedMotion: boolean;
  /** Avance de la descarga y preparación (0–1), para la pantalla de entrada. */
  onProgress?: (p: number) => void;
}

// ── Cámara del diseño ───────────────────────────────────────────
const REF_W = 734;
const REF_H = 452;
const H_FOV = 2 * Math.atan(18 / 50); // 50 mm sobre sensor de 36 mm
const V_FOV = (2 * Math.atan(Math.tan(H_FOV / 2) * (REF_H / REF_W)) * 180) / Math.PI;
const F_PX = (50 / 36) * REF_W; // focal en px de la referencia

/** Punto 3D a `d` metros de la cámara que se ve en (u, v) px de la referencia. */
const unproject = (u: number, v: number, d: number) =>
  new Vector3(((u - REF_W / 2) * d) / F_PX, ((REF_H / 2 - v) * d) / F_PX, 10 - d);

const UV_VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

const NOISE = /* glsl */ `
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
  }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ v += a*noise(p); p = p*2.03 + 17.1; a *= 0.5; } return v; }
`;

/**
 * Interior del portal. El color y la distribución de luz salen del propio diseño
 * (public/hero3d/portal-guide.webp, ver scripts/build-portal-guide.mjs: el hueco
 * de Diseño/principal.jpeg enderezado y suavizado); encima, el shader pinta el
 * detalle nítido de la nebulosa y las estrellas, y lo hace fluir muy despacio.
 */
function nebulaMaterial(guide: Texture) {
  return new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, tGuide: { value: guide } },
    vertexShader: UV_VS,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uTime; uniform sampler2D tGuide;
      ${NOISE}
      void main(){
        float t = uTime*0.045;
        // El portal está vivo: la nube del diseño se arremolina despacio
        vec2 flow = vec2(fbm(vUv*3.0 + vec2(t, -t*0.7)), fbm(vUv*3.0 + vec2(4.1 - t*0.8, 2.3 + t))) - 0.5;
        vec2 swirl = vec2(-(vUv.y - 0.5), vUv.x - 0.5) * sin(uTime*0.12) * 0.04;
        vec2 gu = clamp(vec2(0.06 + vUv.x*0.88, 0.06 + vUv.y*0.88) + flow*0.07 + swirl, 0.0, 1.0);
        vec3 g = texture2D(tGuide, gu).rgb * (0.92 + 0.12*sin(uTime*0.7 + vUv.y*3.0)); // color del diseño (lineal), respira
        vec2 p = vUv*vec2(5.0, 5.4);
        vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, 1.3) - t));
        float n = fbm(p*1.6 + 2.2*q);
        float fil = fbm(p*4.2 + q*3.0 - t*2.0);
        // Filamentos: más contraste donde el diseño es claro
        float lum = max(g.r, max(g.g, g.b));
        float detail = 0.5 + 0.9*n + 0.6*(fil - 0.5);
        vec3 col = g * mix(1.0, detail, 0.8) * 1.35;
        col += g * smoothstep(0.58, 0.88, fil) * 0.7;           // vetas claras
        // Morados oscuros con vacíos casi negros, como en el diseño
        col *= 0.25 + 0.95 * smoothstep(0.32, 0.72, n);
        col = pow(col, vec3(1.18));
        // Nebulosa también en las cuatro esquinas del hueco (arriba quedaban vacías)
        float cd = min(min(length(vUv), length(vUv - vec2(1.0, 0.0))), min(length(vUv - vec2(0.0, 1.0)), length(vUv - 1.0)));
        float corner = exp(-cd / 0.17);
        col += vec3(0.16, 0.035, 0.55) * corner * (0.35 + 0.9 * fil) * (0.5 + 0.6 * n);
        col += vec3(0.25, 0.03, 0.85) * smoothstep(0.62, 0.9, fil) * lum * 0.5;
        // Estrellas finas
        vec2 sg = vUv*vec2(230.0, 250.0); vec2 id = floor(sg); float h = hash(id);
        float s = step(0.993, h) * smoothstep(0.3, 0.0, length(fract(sg) - 0.5));
        col += vec3(0.85, 0.8, 1.0) * s * (0.25 + lum*2.0) * (0.6 + 0.4*sin(uTime*1.5 + h*40.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

/** Neblina suave (aditiva): resplandor violeta que se escapa del portal. */
function mistMaterial(seed: number, opacity: number) {
  return new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSeed: { value: seed }, uOpacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: UV_VS,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uTime, uSeed, uOpacity;
      ${NOISE}
      void main(){
        vec2 p = vUv*vec2(2.0, 2.4) + uSeed;
        float t = uTime*0.02;
        float w = fbm(p*1.3 + vec2(t, -t*0.6));
        float n = fbm(p + vec2(t*0.8 + w, t*1.2));
        // Elipse suave algo por debajo del centro (la neblina pesa)
        vec2 c = (vUv - vec2(0.5, 0.42)) * vec2(1.0, 1.15);
        float shape = smoothstep(0.5, 0.12, length(c));
        float a = smoothstep(0.3, 0.8, n) * shape * uOpacity;
        vec3 col = mix(vec3(0.12,0.01,0.80), vec3(0.30,0.05,1.0), smoothstep(0.5, 0.9, n));
        gl_FragColor = vec4(col*a, max(col.r*a, max(col.g*a, col.b*a)));
      }`,
  });
}

/** Polvo luminoso muy discreto que sale del portal. */
function makeParticles(count: number, w: number, h: number) {
  const geo = new BufferGeometry();
  const start = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const seed = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    start.set([(Math.random() - 0.5) * w, (Math.random() - 0.5) * h, -0.1], i * 3);
    vel.set([(Math.random() - 0.5) * 0.6, (Math.random() - 0.4) * 0.3, 0.6 + Math.random() * 1.6], i * 3);
    seed.set([Math.random(), 0.025 + Math.random() * 0.03], i * 2);
  }
  geo.setAttribute('position', new BufferAttribute(start, 3));
  geo.setAttribute('aVel', new BufferAttribute(vel, 3));
  geo.setAttribute('aSeed', new BufferAttribute(seed, 2));
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 60 } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: /* glsl */ `
      attribute vec3 aVel; attribute vec2 aSeed; uniform float uTime, uScale; varying float vA;
      void main(){
        float t = fract(uTime*aSeed.y + aSeed.x);
        vec3 p = position + aVel*t;
        vec4 mv = modelViewMatrix*vec4(p, 1.0);
        vA = sin(3.14159*t) * (0.35 + 0.4*aSeed.x);
        gl_PointSize = uScale * (0.5 + aSeed.x) / -mv.z;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d)*vA; gl_FragColor = vec4(vec3(0.8,0.7,1.0)*a, a); }`,
  });
  return new Points(geo, mat);
}

/** Órbita del diseño (pasa delante del portal y detrás del portátil y el móvil). */
function makeOrbit() {
  const pts = new EllipseCurve(0, 0, 0.38, 0.38, 0, Math.PI * 2, false, 0).getPoints(240).map((p) => new Vector3(p.x, 0, p.y));
  const geo = new TubeGeometry(new CatmullRomCurve3(pts, true), 400, 0.0011, 6, true);
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: UV_VS,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uTime;
      void main(){
        float d = fract(fract(uTime*0.05) - vUv.x);
        float trail = exp(-d*7.0);
        float a = 0.18 + trail*0.9;
        vec3 c = vec3(0.58,0.40,1.0)*a + vec3(1.0)*pow(trail, 10.0)*0.6;
        gl_FragColor = vec4(c, min(1.0, max(c.r, max(c.g, c.b))));
      }`,
  });
  return new Mesh(geo, mat);
}

/**
 * Resplandor (bloom) que respeta la transparencia del lienzo: la escena se pinta
 * en un buffer HDR, se extraen las luces, se difuminan en tres escalas y se
 * suman. El alfa final es max(alfa de la escena, brillo del halo), así el halo
 * violeta se ve sobre la web sin velar el resto.
 */
function makeBloom(renderer: WebGLRenderer, threshold: number, strength: number) {
  const rt = (samples = 0) => new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples });
  const sceneRT = rt(4);
  const levels = [0, 1, 2].map(() => [rt(), rt()] as const);
  const uv = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const bright = new ShaderMaterial({
    uniforms: { tMap: { value: null }, uThreshold: { value: threshold } },
    vertexShader: uv,
    fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tMap; uniform float uThreshold;
      void main(){ vec3 c = min(texture2D(tMap, vUv).rgb, vec3(2.5)); float l = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 0.35, l), 1.0); }`,
  });
  const blur = new ShaderMaterial({
    uniforms: { tMap: { value: null }, uDir: { value: new Vector2() } },
    vertexShader: uv,
    fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uDir;
      void main(){ vec3 c = texture2D(tMap, vUv).rgb * 0.227;
        c += (texture2D(tMap, vUv + uDir*1.385).rgb + texture2D(tMap, vUv - uDir*1.385).rgb) * 0.316;
        c += (texture2D(tMap, vUv + uDir*3.231).rgb + texture2D(tMap, vUv - uDir*3.231).rgb) * 0.070;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const final = new ShaderMaterial({
    uniforms: { tScene: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, uStrength: { value: strength } },
    vertexShader: uv,
    fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tScene, tB0, tB1, tB2; uniform float uStrength;
      vec3 toSRGB(vec3 c){ c = max(c, 0.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
      void main(){
        vec4 s = texture2D(tScene, vUv);
        vec3 b = (texture2D(tB0, vUv).rgb*0.9 + texture2D(tB1, vUv).rgb*0.6 + texture2D(tB2, vUv).rgb*0.25) * uStrength;
        vec3 c = s.rgb + b;
        float a = clamp(max(s.a, max(c.r, max(c.g, c.b))), 0.0, 1.0);
        // Salida premultiplicada en sRGB
        vec3 straight = c / max(a, 1e-4);
        gl_FragColor = vec4(toSRGB(min(straight, vec3(1.0))) * a, a);
      }`,
    transparent: true,
  });
  const quad = new FullScreenQuad();
  const pass = (m: ShaderMaterial, target: WebGLRenderTarget | null) => {
    quad.material = m;
    renderer.setRenderTarget(target);
    quad.render(renderer);
  };
  return {
    final,
    setSize(w: number, h: number) {
      sceneRT.setSize(w, h);
      levels.forEach(([a, b], i) => {
        const d = 2 ** (i + 1);
        a.setSize(Math.max(1, w / d), Math.max(1, h / d));
        b.setSize(Math.max(1, w / d), Math.max(1, h / d));
      });
    },
    render(scene: Scene, camera: PerspectiveCamera) {
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(scene, camera);
      let src: Texture = sceneRT.texture;
      levels.forEach(([a, b], i) => {
        if (i === 0) {
          bright.uniforms.tMap.value = src;
          pass(bright, a);
        } else {
          blur.uniforms.tMap.value = src;
          blur.uniforms.uDir.value.set(0, 0);
          pass(blur, a);
        }
        for (let k = 0; k < 2; k++) {
          blur.uniforms.tMap.value = a.texture;
          blur.uniforms.uDir.value.set(1 / a.width, 0);
          pass(blur, b);
          blur.uniforms.tMap.value = b.texture;
          blur.uniforms.uDir.value.set(0, 1 / a.height);
          pass(blur, a);
        }
        src = a.texture;
      });
      final.uniforms.tScene.value = sceneRT.texture;
      final.uniforms.tB0.value = levels[0][0].texture;
      final.uniforms.tB1.value = levels[1][0].texture;
      final.uniforms.tB2.value = levels[2][0].texture;
      renderer.setRenderTarget(null);
      renderer.clear();
      pass(final, null);
    },
  };
}

interface Floater {
  obj: Object3D;
  pos: Vector3;
  quat: Quaternion;
  amp: number;
  rot: number;
  speed: number;
  phase: number;
}

export async function initHeroScene(o: HeroSceneOptions) {
  const renderer = new WebGLRenderer({ canvas: o.canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  // Entorno solo para los metales: se asigna material a material (envMap), porque
  // envMapIntensity no escala scene.environment.
  const room = new RoomEnvironment();
  const envMap = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();

  const camera = new PerspectiveCamera(V_FOV, REF_W / REF_H, 0.05, 200);
  camera.position.set(0, 0, 10);

  // Luz: todo baña en violeta desde el portal; un toque frío arriba a la izquierda
  scene.add(new HemisphereLight(0x6c3cff, 0x0c0620, 0.45));
  const key = new DirectionalLight(0x7a50ff, 0.8);
  key.position.set(-3, 4, 12);
  scene.add(key);
  const portalBack = new DirectionalLight(0x7c3aed, 1.0); // contraluz desde el portal
  portalBack.position.set(0.5, 0.6, -6);
  scene.add(portalBack);
  const rimR = new DirectionalLight(0x9a7cff, 3.6);
  rimR.position.set(5, 1.5, 4);
  scene.add(rimR);
  const rimL = new DirectionalLight(0xa47dff, 1.4);
  rimL.position.set(-5, -1, 6);
  scene.add(rimL);

  // Hueco del portal (Blender: 3,2466 × 3,5 m)
  const OPEN_W = 3.2466;
  const OPEN_H = 3.5;

  // ── Modelos ── (el gestor informa del avance a la pantalla de entrada)
  const manager = new LoadingManager();
  manager.onProgress = (_url, loaded, total) => o.onProgress?.((loaded / total) * 0.85);
  const texLoader = new TextureLoader(manager);
  const loadTex = (name: string) =>
    texLoader.loadAsync(`${o.assets}${name}-${o.lang}.webp`).then((t: Texture) => {
      t.colorSpace = SRGBColorSpace;
      t.flipY = false; // UV de glTF
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    });
  const [gltf, texLaptop, texPhone, texDash, texGlassUi, texGuide] = await Promise.all([
    new GLTFLoader(manager).loadAsync(`${o.assets}hero.glb`),
    loadTex('laptop'),
    loadTex('phone'),
    loadTex('dash'),
    texLoader.loadAsync(`${o.assets}glassui.webp`).then((t: Texture) => {
      t.colorSpace = SRGBColorSpace;
      t.flipY = false;
      return t;
    }),
    texLoader.loadAsync(`${o.assets}portal-guide.webp`).then((t: Texture) => {
      t.colorSpace = SRGBColorSpace;
      t.flipY = false;
      return t;
    }),
  ]);
  const model = gltf.scene;
  scene.add(model);

  // La tarjeta de métricas es la imagen del diseño (Hero.astro)
  const cardNode = model.getObjectByName('Card');
  if (cardNode) cardNode.visible = false;

  const screens: Record<string, Texture> = { Screen_laptop: texLaptop, Screen_phone: texPhone, Screen_dash: texDash };
  const nebula = nebulaMaterial(texGuide);
  // Borde luminoso del hueco: como en el diseño, tenue arriba, intenso en los
  // laterales (sobre todo abajo a la izquierda) y en la base.
  function lipMaterial(w: number, h: number) {
    return new ShaderMaterial({
      uniforms: { uHalf: { value: new Vector2(w / 2, h / 2) } },
      vertexShader: /* glsl */ `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos; uniform vec2 uHalf;
        void main(){
          vec2 q = vPos.xy / uHalf;              // −1..1
          float top = smoothstep(0.85, 1.0, q.y);
          float left = smoothstep(-0.85, -1.0, q.x), right = smoothstep(0.85, 1.0, q.x);
          float bottom = smoothstep(-0.85, -1.0, q.y);
          float k = 0.15*top + left*mix(1.6, 0.8, q.y*0.5 + 0.5) + right*mix(0.45, 0.75, q.y*0.5 + 0.5) + bottom*0.5;
          gl_FragColor = vec4(vec3(0.30, 0.09, 1.0) * k * 1.4, 1.0); // violeta intenso; el halo lo da el bloom
        }`,
    });
  }

  // Frente del marco (medido: 18,10,40): violeta muy oscuro, con el resplandor
  // del borde luminoso hacia fuera y un hilo de brillo en el canto exterior.
  function frameMaterial(w: number, h: number, bar: number) {
    return new ShaderMaterial({
      uniforms: { uIn: { value: new Vector2(w / 2, h / 2) }, uBar: { value: bar } },
      vertexShader: /* glsl */ `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos; uniform vec2 uIn; uniform float uBar;
        void main(){
          vec2 a = abs(vPos.xy);
          vec2 outer = uIn + uBar;
          float dOut = min(outer.x - a.x, outer.y - a.y);
          float dIn = max(a.x - uIn.x, a.y - uIn.y);
          vec2 q = vPos.xy / uIn;
          // El resplandor interior es más fuerte a la izquierda y abajo, como el borde
          float side = q.y > 0.97 ? 0.25 : (q.x < -0.97 ? 1.0 : (q.y < -0.97 ? 0.8 : 0.6));
          // Metal oscuro con el detalle del diseño: bisel claro junto al hueco,
          // un reflejo brillante a lo largo de cada barra y un hilo de luz en el canto
          float u = clamp(dIn / uBar, 0.0, 1.0);           // 0 junto al hueco, 1 en el canto
          float front = step(-0.02, vPos.z);
          // Casi negro, como en el diseño: el detalle es solo un brillo tenue
          vec3 col = mix(vec3(0.006, 0.003, 0.014), vec3(0.002, 0.001, 0.006), u);
          col += vec3(0.07, 0.012, 0.32) * exp(-max(dIn, 0.0) / 0.03) * side;
          col += vec3(0.12, 0.08, 0.26) * pow(1.0 - u, 5.0) * 0.35 * front;          // bisel interior
          col += vec3(0.07, 0.05, 0.15) * exp(-pow(u - 0.58, 2.0) / 0.012) * 0.3 * front * (0.6 + 0.4 * q.y); // reflejo
          col += vec3(0.16, 0.12, 0.30) * exp(-max(dOut, 0.0) / 0.01) * front;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
  }

  // Caras interiores del túnel del portal: la izquierda brilla (la ve la cámara
  // y recibe la luz), la base algo menos, la derecha poco y la superior casi nada.
  function tubeMaterial(w: number, h: number) {
    return new ShaderMaterial({
      uniforms: { uHalf: { value: new Vector2(w / 2, h / 2) } },
      vertexShader: /* glsl */ `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos; uniform vec2 uHalf;
        void main(){
          vec2 q = vPos.xy / uHalf;
          float left = smoothstep(-0.97, -1.0, q.x), right = smoothstep(0.97, 1.0, q.x);
          float top = smoothstep(0.97, 1.0, q.y), bottom = smoothstep(-0.97, -1.0, q.y);
          // Esquinas: un poco de luz violeta también en el techo del túnel
          float nearCorner = smoothstep(0.75, 0.97, abs(q.x)) * smoothstep(0.75, 0.97, abs(q.y));
          float k = left*0.9 + bottom*0.55 + right*0.12 + top*0.03 + nearCorner * 0.35;
          // Más luz junto a la boca del portal (z cerca de 0) que al fondo
          k *= mix(1.0, 0.45, clamp(-vPos.z / 0.55, 0.0, 1.0));
          gl_FragColor = vec4(vec3(0.09, 0.005, 0.48) * k + vec3(0.003, 0.001, 0.008), 1.0);
        }`,
    });
  }

  // Cristal: tinte violeta tenue, cantos que brillan (más a la izquierda y arriba,
  // de donde viene la luz del portal) y un poco de fresnel.
  const glassMaterial = (half: Vector2) =>
    new ShaderMaterial({
      uniforms: { uHalf: { value: half } },
      transparent: true,
      depthWrite: false,
      // Suma premultiplicada: color y alfa se añaden tal cual
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      vertexShader: /* glsl */ `
        varying vec3 vPos, vN, vV;
        void main(){ vPos = position; vN = normalize(normalMatrix*normal);
          vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos, vN, vV; uniform vec2 uHalf;
        void main(){
          float m = min(uHalf.x, uHalf.y);
          float e = min(uHalf.x - abs(vPos.x), uHalf.y - abs(vPos.y));
          float edge = exp(-e / (0.05*m));
          float side = mix(0.45, 1.0, step(vPos.x, 0.0)) * mix(0.6, 1.0, step(0.0, vPos.y));
          float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
          float body = 0.04 + 0.04*(0.5 - 0.5*vPos.y/uHalf.y) + 0.03*(0.5 - 0.5*vPos.x/uHalf.x);
          vec3 col = vec3(0.07,0.012,0.40)*body*5.0 + vec3(0.45,0.2,1.0)*edge*side*1.6 + vec3(0.2,0.03,0.9)*fres*0.035;
          // Alfa = brillo: el lienzo sigue siendo transparente detrás del cristal
          gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
        }`,
    });
  const glassUi = new MeshBasicMaterial({
    map: texGlassUi,
    transparent: true,
    opacity: 0.6,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    depthWrite: false,
    toneMapped: false,
  });
  // Marcos de pantalla: negro brillante (en el diseño apenas se distinguen)
  const bezel = new MeshStandardMaterial({ color: new Color(0.004, 0.002, 0.01), roughness: 0.25, metalness: 0.2, envMap, envMapIntensity: 0.15 });

  model.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    if ((mesh.material as Material).name === 'GlassBlack') {
      mesh.material = bezel;
      return;
    }
    if (mesh.name === 'Keys') {
      // Teclas negras satinadas, con un leve brillo violeta en los cantos
      mesh.material = new MeshStandardMaterial({ color: new Color(0.006, 0.004, 0.012), roughness: 0.5, metalness: 0.1, emissive: new Color(0.012, 0.004, 0.035) });
      return;
    }
    if (mesh.name === 'Trackpad') {
      mesh.material = new MeshStandardMaterial({ color: new Color(0.02, 0.012, 0.05), roughness: 0.3, metalness: 0.4 });
      return;
    }
    if (mesh.name === 'Base') {
      // Bandeja del teclado: aluminio grafito-violeta, más oscura que el filo de la tapa
      // Sin reflejo de entorno: vista casi de canto, el entorno gris de estudio la
      // volvería gris (Fresnel); así queda grafito y solo brilla con las luces violetas
      mesh.material = new MeshStandardMaterial({ color: new Color(0.05, 0.03, 0.11), metalness: 0.7, roughness: 0.42 });
      return;
    }
    if (mesh.name === 'Phone_body' || mesh.name === 'Btn' || mesh.name === 'Btn001') {
      // Cuerpo del móvil: oscuro con un filo lavanda (lo da la luz lateral)
      mesh.material = new MeshStandardMaterial({ color: new Color(0.05, 0.025, 0.14), metalness: 1, roughness: 0.3, envMap, envMapIntensity: 0.6 });
      return;
    }
    if (mesh.name === 'Dash_body') {
      mesh.material = bezel;
      return;
    }
    const name = (mesh.material as Material).name;
    if (name === 'Screen_glassui') {
      mesh.material = glassUi;
      mesh.renderOrder = 3;
    } else if (screens[name]) mesh.material = new MeshBasicMaterial({ map: screens[name], toneMapped: false });
    else if (name === 'Nebula') mesh.material = nebula;
    else if (name === 'PortalGlow') mesh.material = lipMaterial(OPEN_W, OPEN_H);
    else if (name === 'Glass') {
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox!;
      mesh.material = glassMaterial(new Vector2((bb.max.x - bb.min.x) / 2, (bb.max.y - bb.min.y) / 2));
      mesh.renderOrder = 2;
    } else if (name === 'PortalSide') {
      // Cara lateral exterior del marco: violeta oscuro, más claro arriba, con
      // una línea de brillo en el canto delantero (como en el diseño).
      mesh.material = new ShaderMaterial({
        vertexShader: /* glsl */ `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `varying vec3 vPos;
          void main(){
            float front = exp(-abs(vPos.z) / 0.025);          // canto delantero (z = 0)
            float up = clamp(vPos.y / 3.7 + 0.5, 0.0, 1.0);
            vec3 col = mix(vec3(0.003, 0.0015, 0.008), vec3(0.008, 0.004, 0.02), up) + vec3(0.16, 0.12, 0.28) * front;
            gl_FragColor = vec4(col, 1.0);
          }`,
      });
    } else if (name === 'PortalTube') {
      mesh.material = tubeMaterial(OPEN_W, OPEN_H);
    } else {
      const m = mesh.material as MeshStandardMaterial;
      m.envMap = envMap;
      if (name === 'PortalMetal') {
        mesh.material = frameMaterial(OPEN_W, OPEN_H, 0.12);
      } else if (m.metalness > 0.5) {
        // Tapa del portátil: grafito casi negro, como en el diseño; los filos
        // lavanda los ponen las luces de contorno al rozar los biseles
        m.color = new Color(0.05, 0.03, 0.11);
        m.roughness = 0.28;
        m.envMapIntensity = 1.0;
      }
    }
  });

  const byName = (n: string) => model.getObjectByName(n);
  const portal = byName('Portal')!;

  // ── Neblina y polvo en el marco local del portal (hueco 3,25 × 3,5 m; delante = +Z) ──
  const fx = new Group();
  portal.add(fx);
  const mists: ShaderMaterial[] = [];
  const sheets: [number, number, number, number][] = [
    // z, ancho, alto (× hueco), opacidad
    [0.1, 0.98, 0.98, 0.14],
    [0.5, 1.15, 1.05, 0.08],
    [-0.9, 1.9, 1.5, 0.1], // aura detrás del marco
  ];
  sheets.forEach(([z, sw, sh, op], i) => {
    const m = mistMaterial(i * 3.7 + 1.3, op);
    mists.push(m);
    const p = new Mesh(new PlaneGeometry(OPEN_W * sw, OPEN_H * sh), m);
    p.position.set(0, -0.25, z);
    p.renderOrder = 4;
    fx.add(p);
  });
  // Halo del portal: el resplandor violeta que se derrama alrededor del marco
  // (más fuerte a la izquierda y abajo, como en el diseño).
  const haloMat = new ShaderMaterial({
    uniforms: { uHalf: { value: new Vector2(OPEN_W / 2 + 0.12, OPEN_H / 2 + 0.12) }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    vertexShader: UV_VS.replace('vUv = uv;', 'vUv = uv; vP = position.xy;').replace('varying vec2 vUv;', 'varying vec2 vUv; varying vec2 vP;'),
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec2 vP; uniform vec2 uHalf; uniform float uTime;
      void main(){
        vec2 d = abs(vP) - uHalf;
        float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
        float out_ = max(dist, 0.0);
        float g = exp(-out_ / 0.55) * step(0.0, dist);
        float w = mix(1.0, 0.45, smoothstep(-uHalf.x, uHalf.x, vP.x)) * mix(1.15, 0.6, smoothstep(-uHalf.y, uHalf.y, vP.y));
        vec3 col = vec3(0.07, 0.012, 0.30) * g * w * (0.9 + 0.1*sin(uTime*0.5));
        gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
      }`,
  });
  // La geometría se desplaza (no el objeto) para que vP siga en coordenadas del portal
  const halo = new Mesh(new PlaneGeometry(OPEN_W + 6, OPEN_H + 5).translate(0, -0.3, 0), haloMat);
  // Detrás del marco entero (su fondo llega a −0,65): si no, tiñe la cara lateral
  halo.position.set(0, 0, -0.72);
  halo.renderOrder = 1;
  fx.add(halo);
  mists.push(haloMat);

  const particles = makeParticles(o.reducedMotion ? 0 : 140, OPEN_W, OPEN_H);
  particles.renderOrder = 5;
  fx.add(particles);

  // ── Órbita (SVG del diseño: centro 346,262; rx 298, ry 44; girada −9°) ──
  const orbit = makeOrbit();
  orbit.position.copy(unproject(346, 262, 1.3));
  orbit.rotation.set(Math.asin(44 / 298), 0, (9 * Math.PI) / 180);
  orbit.renderOrder = 6;
  scene.add(orbit);

  // ── Movimiento ──
  const floaters: Floater[] = [];
  const addFloat = (n: string, amp: number, rot: number, speed: number, phase: number) => {
    const obj = byName(n);
    if (obj) floaters.push({ obj, pos: obj.position.clone(), quat: obj.quaternion.clone(), amp, rot, speed, phase });
  };
  addFloat('Laptop', 0.0025, 0.004, 0.55, 0);
  addFloat('Phone', 0.002, 0.006, 0.6, 2.1);
  addFloat('Dash', 0.012, 0.004, 0.45, 1.3);

  // Cristales: giran despacio alrededor del eje vertical del portal (arco corto,
  // ida y vuelta) y sobre sí mismos, sin salirse de su sitio en el diseño.
  const portalCenter = portal.getWorldPosition(new Vector3());
  // Radio horizontal del portal (marco de 3,49 m de ancho y 0,65 m de fondo)
  const PORTAL_R = Math.hypot(OPEN_W / 2 + 0.12, 0.65);
  const glasses = ['Glass_L1', 'Glass_L2', 'Glass_L3', 'Glass_L4', 'Glass_R1', 'Glass_R2']
    .map((n, i) => {
      const obj = byName(n);
      if (!obj) return null;
      // Órbita ceñida al portal: elipse por fuera del marco (pasa por delante y
      // por detrás, donde el portal la tapa), a la altura que cada cristal tiene
      // en el diseño y empezando por su lado. El radio nunca baja de lo necesario
      // para que el cristal, mida lo que mida, no atraviese el marco.
      const ox = obj.position.x - portalCenter.x, oz = obj.position.z - portalCenter.z;
      const mesh = obj as Mesh;
      mesh.geometry.computeBoundingBox();
      const size = mesh.geometry.boundingBox!.getSize(new Vector3());
      const minR = PORTAL_R + Math.max(size.x, size.y) / 2 + 0.25;
      const rx = Math.max(minR, OPEN_W / 2 + 0.55 + (i % 3) * 0.22);
      const rz = Math.max(minR, 1.0 + (i % 2) * 0.35);
      return { obj, pos: obj.position.clone(), quat: obj.quaternion.clone(), phase: i * 1.3, speed: 0.18 + i * 0.02, rx, rz, a0: Math.atan2(oz, ox) };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null);

  const ORBIT_SPEED = (Math.PI * 2) / 120; // una vuelta cada 2 minutos
  const tmpQ = new Quaternion();
  const tmpE = new Euler();
  const yAxis = new Vector3(0, 1, 0);

  // Resplandor violeta (bloom) sobre fondo transparente
  const bloom = makeBloom(renderer, 1.15, 0.8);
  const render = () => bloom.render(scene, camera);

  function resize() {
    const r = o.frame.getBoundingClientRect();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, r.width < 600 ? 1.5 : 2));
    renderer.setSize(Math.round(r.width), Math.round(r.height), false);
    const pr = renderer.getPixelRatio();
    bloom.setSize(Math.round(r.width * pr), Math.round(r.height * pr));
    (particles.material as ShaderMaterial).uniforms.uScale.value = 0.004 * r.width * renderer.getPixelRatio();
  }

  const timer = new Timer();
  timer.connect(document);
  let running = false;
  let raf = 0;

  function frame() {
    timer.update();
    const t = timer.getElapsed();

    nebula.uniforms.uTime.value = t;
    for (const m of mists) m.uniforms.uTime.value = t;
    (particles.material as ShaderMaterial).uniforms.uTime.value = t;
    (orbit.material as ShaderMaterial).uniforms.uTime.value = t;

    for (const f of floaters) {
      const s = t * f.speed + f.phase;
      f.obj.position.set(f.pos.x, f.pos.y + Math.sin(s) * f.amp, f.pos.z);
      tmpE.set(Math.sin(s * 0.8) * f.rot, Math.cos(s * 0.6) * f.rot, 0);
      f.obj.quaternion.copy(f.quat).multiply(tmpQ.setFromEuler(tmpE));
    }
    for (const g of glasses) {
      // Vuelta completa alrededor del eje vertical del portal (2 min), partiendo
      // de su sitio en el diseño, con un leve vaivén propio.
      const s = t * g.speed + g.phase;
      const ang = t * ORBIT_SPEED;
      const a = g.a0 - ang;
      g.obj.position.set(portalCenter.x + Math.cos(a) * g.rx, g.pos.y, portalCenter.z + Math.sin(a) * g.rz);
      g.obj.position.y = g.pos.y + Math.sin(s * 1.3) * 0.04;
      tmpQ.setFromAxisAngle(yAxis, ang + Math.sin(s * 0.7) * 0.08);
      g.obj.quaternion.copy(tmpQ).multiply(g.quat);
    }

    render();
    if (running) raf = requestAnimationFrame(frame);
  }

  resize();
  new ResizeObserver(() => {
    resize();
    if (!running) render();
  }).observe(o.frame);

  // Solo se anima cuando la escena está a la vista y la pestaña activa
  let visible = true;
  const start = () => {
    if (running || o.reducedMotion || !visible || document.hidden) return;
    running = true;
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) start();
    else stop();
  }).observe(o.frame);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));

  if (import.meta.env.DEV) (window as unknown as { __hero: unknown }).__hero = { scene, render, bloom };

  // Compila los shaders antes del primer fotograma (sin tirones al aparecer)
  await renderer.compileAsync(scene, camera);
  o.onProgress?.(0.95);
  frame();
  o.onProgress?.(1);
  start();
  return { renderer, scene, camera };
}
