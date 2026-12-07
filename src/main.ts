import * as THREE from 'three/webgpu';
import { mount } from 'svelte';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/cormorant-garamond/wght.css';
import './style.css';
import { Input } from './core/Input';
import { params } from './core/params';
import { Progress } from './core/Progress';
import { AdaptiveScale, profileFor } from './core/Quality';
import { initLoaders, loadDataMap, loadGeometry, loadTile } from './core/loaders';
import { createRenderer } from './core/Renderer';
import { CloudProbe } from './data/CloudProbe';
import { Hover } from './data/Hover';
import { telemetry } from './data/Telemetry';
import { Hud, formatAltitude } from './hud/Hud';
import App from './ui/App.svelte';
import { ui } from './ui/state.svelte';
import { env, updateEnv } from './world/Atmosphere';
import { Clouds } from './world/Clouds';
import { Compositor } from './world/Compositor';
import { DayCycle } from './world/DayCycle';
import { FOREST_SPAN, createForest, forestMask } from './world/Forest';
import { createRiver } from './world/River';
import { Stars } from './world/Stars';
import { Village } from './world/Village';
import { HoleField } from './world/HoleField';
import { FORM_P, FORM_TURN, FORM_WIDE, altitude, fogOverride, formPose, loopLogo, setTramos, smoothstep, stationState } from './world/journey';
import { OVERSCAN, Prerender } from './world/Prerender';
import { SequenceView } from './world/SequenceView';
import { Wind } from './audio/Wind';
import { shouldTrack, trackView, viewInfo, viewPath } from './lib/analytics/track-view';
import { supabaseTarget } from './lib/contact/submit';
import { createMountainMaterial } from './world/Mountain';
import { loadNoise } from './world/Noise';
import { TerrainShadow, sunVisibility } from './world/Shadows';
import { SpiralPath, type Pose } from './world/SpiralPath';
import { Terrain } from './world/Terrain';

const LOOK_DEG = 3;

// Contador de visitas de la app de gestión (rpc/track_view): una llamada por página vista, sin cookies ni
// identificadores; solo la ruta y categorías agregadas (origen, dispositivo, navegador, idioma). No cuenta en desarrollo, en navegadores automatizados ni a quien pide no ser rastreado.
{
  const target = supabaseTarget(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.PUBLIC_SUPABASE_ANON_KEY);
  if (target && shouldTrack({ dev: import.meta.env.DEV, webdriver: navigator.webdriver, doNotTrack: navigator.doNotTrack })) {
    void trackView(target, viewPath(location.pathname, import.meta.env.BASE_URL),
      viewInfo({ referrer: document.referrer, host: location.hostname, userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints, language: navigator.language }));
  }
}

const STATIC = document.documentElement.classList.contains('static');
const BOOT_T0 = performance.now();
const progressHolder: { start?: () => void; input?: Input } = {};
const wind = new Wind();
// Durante la experiencia 3D el contenido real está oculto a la vista: sus enlaces salen del orden del tabulador
// para que el foco del teclado nunca caiga en algo invisible (los lectores de pantalla los siguen leyendo).
const hiddenLinks = STATIC ? [] : [...document.querySelectorAll<HTMLElement>('#static a')];
for (const a of hiddenLinks) a.tabIndex = -1;
if (!STATIC) {
  mount(App, { target: document.getElementById('app')! });
  // Sin botón de entrada, el audio (y la inclinación en móvil) se activan con el primer gesto del visitante:
  // los navegadores no dejan sonar nada antes de un clic, un toque o una tecla.
  const unlock = () => {
    wind.unlock(ui.muted);
    void progressHolder.input?.enableTilt();
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) removeEventListener(ev, unlock);
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) addEventListener(ev, unlock, { passive: true });
}

async function boot() {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const { renderer, backend } = await createRenderer(canvas, params.webgl);
  ui.backend = backend;
  initLoaders(renderer);
  const quality = { ...profileFor(backend) };
  if (params.rock === 0) quality.rockDetail = false;
  if (params.ss !== null) quality.supersample = params.ss;
  if (params.bake === 2048 || params.bake === 4096) quality.bakeSize = params.bake;
  if (params.pixels !== null) { quality.maxPixels = params.pixels; quality.dpr = 4; }

  // ── Etapa A: lo mínimo para entrar. El primer plano es niebla: bastan la malla ligera y mapas de 512² ──
  // barra de progreso: cada recurso cargado y cada plano precompilado cuenta un paso
  const STEPS = 9 + 8 + 5;
  let done = 0;
  const step = () => { ui.progress = Math.min(1, ++done / STEPS); };
  const track = <T>(p: Promise<T>) => p.then((v) => { step(); return v; });
  const [terrain, noise, hud, geoLow, geoAround, heroMaps, fullMaps, heroMasks, fullMasks] = await Promise.all([
    track(Terrain.load()), track(loadNoise(quality.tier === 'low')), track(Hud.create()),
    track(loadGeometry('meshes/mountain_lod2.glb')), track(loadGeometry('meshes/around.glb')),
    track(loadDataMap('terrain/hero_maps_512.ktx2')), track(loadDataMap('terrain/full_maps_512.ktx2')),
    track(loadDataMap('terrain/hero_masks_512.ktx2')), track(loadDataMap('terrain/full_masks_512.ktx2')),
  ]);
  // Tramos prerrenderizados (cima y ladera): se descargan por partes; mientras falte un fotograma se ve la escena
  // en tiempo real, que sigue la misma cámara.
  const tramos = params.prerender ? new Prerender(quality.tier === 'low') : null;
  setTramos(!!tramos);
  void tramos?.load();
  const seqView = tramos ? new SequenceView() : null;
  // El altímetro y las frases se pintan ahora en HTML (nítidos a cualquier resolución); el HUD de WebGL queda apagado.
  hud.visible = false;
  const terrainShadow = new TerrainShadow(terrain, quality.tier === 'low' ? 512 : 1024, quality.shadowSteps);
  terrainShadow.every = quality.tier === 'high' ? 2 : 4;
  const hole = new HoleField();
  const clouds = new Clouds(terrain, quality, noise, hole, terrainShadow);
  clouds.shadowEvery = quality.cloudShadowEvery;
  const compositor = new Compositor(renderer, clouds, hud.target.texture);
  compositor.u.view.value = { cloud: 1, trans: 2, depth: 3, reproj: 1 }[params.view ?? ''] ?? 0;
  clouds.u.debug.value = params.view === 'reproj' ? 1 : 0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(48, 1, 2, 90000);

  const mountainMat = createMountainMaterial(terrain, noise, heroMaps, fullMaps, heroMasks, fullMasks, { texture: forestMask(terrain), span: FOREST_SPAN }, quality.rockDetail, quality.bakeSize);
  mountainMat.bake(renderer);
  const mat = mountainMat.material;
  const mountain = new THREE.Mesh(geoLow, mat);
  const around = new THREE.Mesh(geoAround, mat);
  mountain.frustumCulled = around.frustumCulled = false;
  scene.add(mountain, around);
  // Pase previo de profundidad: el material de la montaña es caro y las aristas se tapan unas a otras. Primero se
  // dibuja solo la profundidad (barato) y después el color únicamente en los píxeles que quedan a la vista.
  const depthOnly = new THREE.MeshBasicNodeMaterial();
  depthOnly.colorWrite = false;
  const preMountain = new THREE.Mesh(geoLow, depthOnly), preAround = new THREE.Mesh(geoAround, depthOnly);
  preMountain.frustumCulled = preAround.frustumCulled = false;
  preMountain.renderOrder = preAround.renderOrder = -10;
  if (params.prepass !== 0) { scene.add(preMountain, preAround); mat.depthFunc = THREE.EqualDepth; mat.depthWrite = false; }

  const stars = new Stars();
  const village = new Village(terrain, new THREE.MeshStandardNodeMaterial({ color: 0x9aa0a8, roughness: 0.9 }));
  const forest = createForest(terrain, quality.trees);
  const river = createRiver(terrain, noise);
  scene.add(stars.object, village.group, forest, river);

  // Bajo un tramo prerrenderizado el relieve ya está en la imagen de Blender: de la escena en tiempo real solo hacen
  // falta el cielo y la profundidad de la montaña (para el cielo y para que las nubes queden detrás de la roca). Ahí
  // la montaña se dibuja con un material barato (era lo que más tiempo se llevaba) y el pueblo y el río no se dibujan.
  // Los árboles sí: cuestan poco y la bruma baja tiene que quedar detrás de sus copas, como en el render.
  const liteMat = new THREE.MeshBasicNodeMaterial({ color: 0xb4bac2 });
  let lite = false;
  function setLite(on: boolean) {
    if (on === lite || params.lite === 0) return;
    lite = on;
    (mountain as THREE.Mesh).material = (around as THREE.Mesh).material = on ? liteMat : mat;
    preMountain.visible = preAround.visible = !on;
    village.group.visible = river.visible = !on;
  }

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  // el rebote del suelo nevado es blanco pero más débil que el cielo: las caras en sombra caen a gris perla
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb9c1cc, 1);
  // la luz principal lleva la sombra del relieve y de las nubes en su propio color
  (sun as unknown as { colorNode: unknown }).colorNode = env.keyColor.mul(env.keyIntensity).mul(sunVisibility(terrainShadow, clouds.shadowTarget.texture));
  scene.add(sun, sun.target, hemi);

  const day = new DayCycle();
  const path = new SpiralPath(terrain);
  const progress = new Progress(document.getElementById('scroll-spacer')!);
  const input = new Input();
  progressHolder.input = input;
  progressHolder.start = () => progress.start();
  const pose: Pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
  const windNow: [number, number, number] = [0, 0, 0];
  const hover = new Hover({
    terrain,
    probe: new CloudProbe(noise.shapeData, noise.shapeSize),
    layers: () => clouds.layerA.map((a, i) => ({ base: a.x, top: a.y, scale: a.z, cover: clouds.layerB[i].x, follow: clouds.layerB[i].y > 0.5 })),
    wind: () => windNow,
    holeAt: (x, z) => hole.sample(x, z, windNow[0], windNow[2]),
    sunDir: day.sunDir,
    floor: path.floor,
  });
  const seaPoint = { x: NaN, z: NaN };
  let cardFor = -1, cardP = -1, started = false;
  const target = new THREE.Vector3();
  // cámara de las nubes en tiempo real sobre un fotograma prerrenderizado: la del render (sin la mirada del cursor,
  // que en el fotograma es un desplazamiento de la imagen) con el mismo recorte y desplazamiento que SequenceView
  const overlayCam = new THREE.PerspectiveCamera(48, 1, 2, 90000);
  const overlayTarget = new THREE.Vector3();
  const formView = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
  /** Sentido vertical de uv en pantalla (1 hacia arriba) para el desplazamiento del fotograma; se ajusta a mano. */
  let overlayUvUp = -1;
  const framePose: Pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
  const frameOverlayCam = (imageAspect: number, sx: number, sy: number, dx: number, dy: number, fp: number, form: boolean) => {
    // La cámara del render: la del fotograma que se ve (su p exacto, o su t en el formulario), no la del scroll. El
    // fotograma avanza a saltos y la escena en tiempo real (su profundidad sitúa la bruma y las nubes) tiene que dar
    // los mismos saltos: con la cámara del scroll la bruma se desliza sobre la imagen y dibuja el bosque desplazado.
    // Sin la mirada del cursor ni el giro de la panorámica.
    if (params.cam) { overlayCam.position.copy(camera.position); overlayTarget.copy(target); }
    else {
      path.pose(form ? FORM_P : fp, framePose);
      if (form) formPose(framePose, fp, framePose);
      overlayCam.position.set(framePose.x, framePose.y, framePose.z);
      overlayTarget.set(framePose.tx, framePose.ty, framePose.tz);
    }
    overlayCam.lookAt(overlayTarget);
    overlayCam.updateMatrixWorld();
    // el fotograma tiene 48° de campo vertical; en pantalla se ve la fracción (sx, sy) desplazada (dx, dy)
    const t = Math.tan((24 * Math.PI) / 180), n = overlayCam.near;
    const l = (-0.5 * sx + dx) * 2 * t * imageAspect, r = (0.5 * sx + dx) * 2 * t * imageAspect;
    const b = (-0.5 * sy + overlayUvUp * dy) * 2 * t, tp = (0.5 * sy + overlayUvUp * dy) * 2 * t;
    overlayCam.coordinateSystem = renderer.coordinateSystem;
    overlayCam.projectionMatrix.makePerspective(l * n, r * n, tp * n, b * n, n, overlayCam.far, renderer.coordinateSystem);
    overlayCam.projectionMatrixInverse.copy(overlayCam.projectionMatrix).invert();
  };
  const sunScreen = new THREE.Vector3();

  const adaptive = new AdaptiveScale(quality.tier === 'low' ? 33.3 : 16.7);
  function resize() {
    const w = innerWidth, h = innerHeight;
    // resolución de render: la de la pantalla (con supersampling si cabe), sin pasar del tope de píxeles del perfil
    const wanted = Math.min(devicePixelRatio * quality.supersample, quality.dpr);
    const capped = Math.min(wanted, Math.sqrt((quality.maxPixels * 1e6) / (w * h)));
    const dpr = Math.max(0.5, capped * adaptive.scale);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    compositor.setSize(pw, ph);
    clouds.setSize(pw, ph);
    hud.setSize(w, h, dpr);
    camera.aspect = w / h;
    // en vertical se abre el campo de visión para no perder la montaña
    camera.fov = w / h < 1 ? 62 : 48;
    camera.updateProjectionMatrix();
    ui.compact = w < 640;
  }
  addEventListener('resize', resize);
  resize();

  let last = performance.now(), frame = 0, time = 0, uiClock = 0;
  const frameTimes = new Float32Array(120);
  const api = {
    tramos, seqView, backend, params, progress, terrainShadow, clouds, compositor, env, day, camera, scene, renderer, hud, input, ui, hover, hole, forest, village, quality, adaptive, mountain, wind,
    /** etapa de carga: 'a' al entrar, 'b' con la calidad final */
    stage: 'a',
    get p() { return progress.value; },
    setP(p: number) { progress.jump(p); },
    frameMs() { let s = 0; for (const v of frameTimes) s += v; return s / frameTimes.length; },
    frames: 0,
    exposureScale: 2.0,
    /** sentido vertical del desplazamiento de la cámara de nubes sobre el fotograma (depuración) */
    set overlayUvUp(v: number) { overlayUvUp = v; },
    step: null as null | ((n?: number, dtMs?: number) => Promise<number>),
  };
  (window as unknown as { __espiral: typeof api }).__espiral = api;

  let forcedP: number | null = null, sceneHidden = false;
  // formulario de contacto: avance de la transición (lineal) y si el scroll está retenido
  let formRaw = 0, formLocked = false, overlayOn = false, wasVeiled = false;
  const ease = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v * v * v * (v * (v * 6 - 15) + 10); };
  // la apertura del formulario: primero el recorrido va al punto del botón (FORM_P), luego la cámara se retira
  const FORM_SECONDS = 3.6, FORM_GLIDE = 0.25;
  // Curva del movimiento de cámara: arranque y frenada suaves con el pico de velocidad más bajo posible (1,5× la media;
  // la quíntica llega a 1,875×). La retirada son 72 fotogramas en ≈ 2,7 s: en el centro avanza ≈ 40 por segundo, uno
  // por fotograma de pantalla, sin saltarse imágenes.
  const easeCam = (x: number) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };
  function tick(now: number) {
    debugHooks?.begin();
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    frameTimes[frame % frameTimes.length] = now - last;
    // resolución adaptativa: solo con el bucle real, no en verificación ni al precompilar
    if (!params.manual && forcedP === null && document.visibilityState === 'visible' && adaptive.sample(now - last)) resize();
    last = now;
    // Formulario: mientras está abierto el recorrido se detiene y la cámara se retira a una vista panorámica.
    // también durante la animación de la bienvenida (escritura y aparición): no se puede bajar hasta que acaba
    const lock = ui.form || ui.more || (ui.intro && ui.entered && !params.nohud);
    if (lock !== formLocked) { formLocked = lock; if (formLocked) progress.lenis?.stop(); else progress.lenis?.start(); }
    formRaw = Math.min(1, Math.max(0, formRaw + (ui.form ? dt : -dt) / FORM_SECONDS));
    const ft = ease(formRaw);
    if (ui.formT !== ft) ui.formT = ft;
    // recorrido hasta el punto del botón y retirada de la cámara a la panorámica (la animación prerrenderizada)
    const glide = easeCam(formRaw / FORM_GLIDE), camT = easeCam((formRaw - FORM_GLIDE) / (1 - FORM_GLIDE));
    progress.update(now, dt);
    input.update(dt);
    const pScroll = forcedP ?? progress.value;
    const p = glide > 0 ? pScroll + (FORM_P - pScroll) * glide : pScroll;
    time = params.t ?? time + dt;
    if (progress.wrapped) clouds.reset();

    day.update(p);
    updateEnv(day, p, time);
    clouds.update(p, time);
    if (params.noclouds) for (const b of clouds.layerB) b.x = 0;
    clouds.setMotion(progress.velocity);
    terrainShadow.update(renderer, day.keyDir);
    // en el formulario la imagen se oscurece un poco y gana bruma: otro punto del recorrido, el mismo mundo
    compositor.u.exposure.value = day.exposure * api.exposureScale * (1 - 0.2 * camT);
    env.haze.value *= 1 + 1.8 * camT;

    path.pose(p, pose);
    if (params.cam) { camera.position.set(params.cam[0], params.cam[1], params.cam[2]); target.set(params.cam[3], params.cam[4], params.cam[5]); } else { camera.position.set(pose.x, pose.y, pose.z); target.set(pose.tx, pose.ty, pose.tz); }
    if (camT > 0 && !params.cam) {
      // vista panorámica: más lejos y más alta, con un cuarto de giro suave; la montaña entera, de fuera
      formPose(pose, camT, formView);
      camera.position.set(formView.x, formView.y, formView.z);
      target.set(formView.tx, formView.ty, formView.tz);
    }
    camera.lookAt(target);
    // con el panel a la derecha la montaña se va al tercio izquierdo (en pantallas estrechas el panel va encima)
    if (camT > 0 && innerWidth > FORM_WIDE) camera.rotateY(-FORM_TURN * camT);
    // la mirada del cursor se suma como rotación local: girar la cabeza, no moverse
    camera.rotateY((-input.lookX * LOOK_DEG * Math.PI) / 180);
    camera.rotateX((-input.lookY * LOOK_DEG * 0.7 * Math.PI) / 180);
    camera.updateMatrixWorld();

    stars.update(p, camera);
    sun.position.copy(day.keyDir).multiplyScalar(1000);
    sun.color.copy(day.keyColor);
    sun.intensity = day.keyIntensity;
    // ambiente: el cielo desde arriba y el rebote de la nieve desde abajo
    hemi.intensity = 1;
    hemi.color.copy(day.skyIrradiance);
    hemi.groundColor.copy(day.groundBounce);

    // hueco en el mar de nubes: sigue al cursor (o al dedo) y se cierra solo con el viento
    const w = clouds.u.wind.value;
    windNow[0] = w.x; windNow[1] = w.y; windNow[2] = w.z;
    const pointing = ui.entered && (input.coarse ? input.pressed : input.over);
    if (pointing && fogOverride(p) <= 0.12) hover.seaPoint(camera, input.x, input.y, seaPoint); else seaPoint.x = NaN;
    hole.update(dt, seaPoint.x, seaPoint.z, w.x, w.z);

    // ficha de datos: se abre cuando el cursor lleva 150 ms quieto (pulsación larga en táctil)
    // sobre los bloques de telemetría no se abren fichas
    const onReadout = input.y < 170 && (input.x < 340 || input.x > innerWidth - 340);
    // dentro de la niebla del bucle (bienvenida y logo) no hay nada que señalar: las fichas esperan a que se vea la montaña
    const inFog = fogOverride(p) > 0.12 || stationState(p).index === 5; // la estación de contacto tampoco señala nada, como la bienvenida
    const wantCard = ui.data && pointing && !onReadout && !inFog && input.still > (input.coarse ? 0.45 : 0.15) && Math.abs(progress.velocity) < 0.002;
    // la ficha describe lo que hay bajo el cursor en este punto del recorrido: si p cambia, se vuelve a medir
    if (!wantCard || Math.abs(p - cardP) > 1e-4) { if (ui.card) ui.card = null; cardFor = -1; cardP = p; }
    else if (cardFor !== input.moves) { cardFor = input.moves; cardP = p; ui.card = hover.pick(camera, input.x, input.y, p, tramos?.rockAt(input.x, input.y)); }

    if (hud.visible) { hud.update(p); hud.render(renderer); }
    // tinta de día, nieve de noche: sigue a la luminancia de la escena
    const light = 1 - Math.min(1, Math.max(0, (day.day - 0.3) / 0.3));
    compositor.u.hudColor.value.setRGB(0.145 + light * 0.8, 0.165 + light * 0.79, 0.196 + light * 0.77); // valores de pantalla
    compositor.u.hudVeil.value = 0; // sin velo: se confundía con un corte de la montaña
    // sol en pantalla para el destello de lente (solo al alba, con el sol bajo y delante de la cámara)
    sunScreen.copy(day.sunDir).multiplyScalar(50000).add(camera.position).project(camera);
    const onScreen = sunScreen.z < 1 && Math.abs(sunScreen.x) < 1.1 && Math.abs(sunScreen.y) < 1.1;
    compositor.u.sunUv.value.set(sunScreen.x * 0.5 + 0.5, -sunScreen.y * 0.5 + 0.5);
    compositor.u.flare.value = onScreen ? day.warmth * day.day : 0;
    compositor.u.aspect.value = camera.aspect;
    // Mientras un tramo prerrenderizado tapa la pantalla, la escena en tiempo real no se dibuja (la GPU queda libre).
    // Al volver a dibujarla, la reproyección temporal de las nubes empieza de cero.
    tramos?.update(p, input.lookX, input.lookY, camT, ui.more);
    const hidden = !!tramos?.covers && forcedP === null;
    const g = hidden ? tramos?.gpu : null;
    // la reproyección temporal de las nubes empieza de cero al cambiar de cámara (la del render no lleva la mirada)
    if (!!g?.overlay !== overlayOn) { overlayOn = !!g?.overlay; clouds.reset(); }
    // la niebla de «Descubre más» tapa toda la pantalla: no se dibuja nada debajo
    const veiled = ui.moreCover > 0.999 && forcedP === null;
    // al retirarse, las nubes en tiempo real empiezan de cero
    if (wasVeiled && !veiled) clouds.reset();
    wasVeiled = veiled;
    if (veiled) { /* nada */ }
    else if (!hidden) { setLite(false); if (sceneHidden) clouds.reset(); compositor.render(scene, camera, frame); }
    else if (g && seqView) {
      const ia = g.frame.bmp.width / g.frame.bmp.height, sa = innerWidth / innerHeight;
      seqView.frame(ia, sa, OVERSCAN, g.dx, g.dy);
      setLite(g.overlay);
      if (g.overlay) {
        // cielo, nubes y bruma en tiempo real con el relieve del render (valle, fondo, formulario y final de la ladera)
        seqView.render(renderer, g.frame.bmp, g.frame.mask, g.fog, time, g.frame.maskFade, compositor.seqTarget, 1 - 0.2 * camT);
        frameOverlayCam(ia, Math.min(1, sa / ia) / OVERSCAN, Math.min(1, ia / sa) / OVERSCAN, g.dx, g.dy, g.frame.p, g.form);
        compositor.renderOverlay(scene, overlayCam, frame, g.rt, !g.alpha);
      } else seqView.render(renderer, g.frame.bmp, g.frame.mask, g.fog, time, g.frame.maskFade);
    }
    sceneHidden = hidden;

    // viento: sigue a la altitud, sube al atravesar nubes y con la velocidad del descenso
    const h = altitude(p);
    // (altitudes sobre el valle: mar de nubes 2.010–2.200 m, con torres hasta ≈ 2.500; nubes altas sobre 2.830 m)
    const inCloud = Math.max(fogOverride(p), smoothstep(1960, 2040, h) * (1 - smoothstep(2200, 2380, h)), smoothstep(2820, 2960, h) * 0.6);
    wind.update(h / 3000, inCloud, fogOverride(p), Math.abs(progress.velocity), ui.muted);
    // Bienvenida: solo al llegar, antes del primer scroll. Después, ese hueco en la niebla es del logo del bucle.
    const away = Math.abs(progress.unwrapped);
    if (away > 0.06) started = true;
    ui.welcome = started || params.nohud ? 0 : 1 - smoothstep(0.003, 0.02, away);
    ui.logo = started ? loopLogo(p) : 0;
    // frase de la estación y altímetro (cada frame: la aparición letra a letra sigue al scroll)
    const station = stationState(p);
    ui.phrase = params.nohud ? -1 : station.index;
    ui.reveal = station.reveal;
    ui.phraseOpacity = station.opacity * (1 - ft);
    const altText = formatAltitude(h);
    if (ui.altitude !== altText) ui.altitude = altText;

    // la interfaz se actualiza a ~12 Hz: la telemetría no necesita 60 fps
    uiClock += dt;
    if (uiClock > 0.08 || frame < 2) {
      uiClock = 0;
      ui.p = p;
      ui.light = light > 0.5;
      ui.tel = telemetry(p, progress.velocity, camera.position.x, camera.position.z);
      const st = stationState(p);
      ui.contact = (st.index === 5 ? st.opacity * smoothstep(0.6, 1, st.reveal) : 0) * (1 - Math.min(1, formRaw * 3));
    }
    frame++;
    api.frames = frame;
    debugHooks?.end();
  }

  /** Trayectoria muestreada (posición y objetivo cada 1/2160 de vuelta) para llevarla a Blender. */
  const exportPath = () => {
    const out: number[][] = [], q: Pose = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
    for (let i = 0; i <= 2160; i++) { path.pose(Math.min(i / 2160, 0.999999), q); out.push([q.x, q.y, q.z, q.tx, q.ty, q.tz].map((v) => Math.round(v * 100) / 100)); }
    return JSON.stringify({ fps: 24, seconds: 90, fov: camera.fov, axes: 'x este, y arriba, z sur', samples: out });
  };
  (api as unknown as { exportPath: typeof exportPath }).exportPath = exportPath;
  let debugHooks: { begin(): void; end(): void } | null = null;
  if (params.debug) {
    const { initDebug } = await import('./core/Debug');
    debugHooks = await initDebug({ renderer, compositor: compositor as never, clouds: clouds as never, api, exportPath });
  }

  // ── Precompilación: un frame en cada plano clave deja compilados todos los shaders antes de «Entrar» ──
  for (const key of [0, 0.14, 0.3, 0.47, 0.62, 0.74, 0.86, 0.97]) {
    forcedP = key;
    tick(last + 16);
    step();
    await new Promise((r) => setTimeout(r, 0));
  }
  forcedP = null;
  clouds.reset();
  frameTimes.fill(0);

  if (params.manual) {
    // Verificación: avanza n frames seguidos y espera a que la GPU termine; devuelve los ms por frame.
    let clock = performance.now();
    api.step = async (n = 1, dtMs = 1000 / 60) => {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) { last = clock; clock += dtMs; tick(clock); }
      const device = (renderer.backend as unknown as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }).device;
      if (device) await device.queue.onSubmittedWorkDone();
      else (renderer.getContext() as unknown as WebGL2RenderingContext).finish();
      return (performance.now() - t0) / n;
    };
  } else {
    last = performance.now();
    renderer.setAnimationLoop(tick);
    // pausa con la pestaña oculta: al volver no cuenta el tiempo transcurrido
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') last = performance.now(); });
  }

  // ── Etapa B: calidad final. La web no se abre hasta que todo está cargado ──
  const nextFrame = () => new Promise<void>((r) => (params.manual ? setTimeout(r, 0) : requestAnimationFrame(() => r())));
  try {
    if (quality.lod < 2) {
      const geo = await loadGeometry(`meshes/mountain_lod${quality.lod}.glb`);
      await nextFrame();
      mountain.geometry.dispose();
      mountain.geometry = geo;
      preMountain.geometry = geo;
    }
    step();
    // las texturas se suben a la GPU de una en una, cada una en su frame
    const hero = await loadDataMap(`terrain/hero_maps_${quality.heroMaps}.ktx2`);
    renderer.initTexture(hero);
    await nextFrame();
    mountainMat.setMaps(hero);
    step();
    {
      const full = await loadDataMap(`terrain/full_maps_${quality.fullMaps}.ktx2`);
      renderer.initTexture(full);
      await nextFrame();
      mountainMat.setMaps(undefined, full);
    }
    step();
    for (const [file, hero] of [[`terrain/hero_masks_${quality.heroMasks}.ktx2`, true], ['terrain/full_masks_1024.ktx2', false]] as const) {
      const m = await loadDataMap(file);
      renderer.initTexture(m);
      await nextFrame();
      if (hero) mountainMat.setMaps(undefined, undefined, m); else mountainMat.setMaps(undefined, undefined, undefined, m);
    }
    step();
    {
      const [col, nrm, nrmB, snowT] = await Promise.all([loadTile('textures/rock_a_col.ktx2', true), loadTile('textures/rock_a_nrm.ktx2', false), loadTile('textures/rock_b_nrm.ktx2', false), loadTile('textures/snow_ab.ktx2', false)]);
      for (const t of [col, nrm, nrmB, snowT]) t.anisotropy = params.aniso ?? 4;
      for (const t of [col, nrm, nrmB, snowT]) renderer.initTexture(t);
      await nextFrame();
      mountainMat.setTiles(col, nrm, nrmB, snowT);
      if (quality.tier !== 'low') await terrain.loadHero();
    }
    // con los mapas definitivos y la altura fina ya cargados, se hornea el material a su resolución final
    await nextFrame();
    mountainMat.bake(renderer);
    mountainMat.release();
    step();
    api.stage = 'b';
    document.documentElement.dataset.stage = 'b';
  } catch (e) {
    console.warn('[espiral] no se pudo cargar la calidad final; se mantiene la inicial', e);
  }

  // Todo listo: la barra llega al final, la portada se funde y el recorrido queda abierto, sin botón.
  ui.progress = 1;
  // la portada (logo y barra) dura al menos 2 s, o lo que tarde la carga si es más
  await new Promise((r) => setTimeout(r, params.noenter ? 0 : Math.max(0, 2000 - (performance.now() - BOOT_T0))));
  ui.ready = true;
  ui.entered = true;
  if (params.noenter) ui.gateGone = true; // verificación: sin fundido de portada
  progress.start();
  // formLocked lo vuelve a parar en el primer frame si la bienvenida aún se está animando
  formLocked = false;
  // por si la bienvenida no llega a montarse: el scroll nunca se queda retenido
  setTimeout(() => (ui.intro = false), 12000);
  document.documentElement.dataset.ready = '1';
}

if (!STATIC) boot().catch((e) => {
  console.error(e);
  // sin GPU utilizable: se muestra la versión estática con el mismo contenido
  document.documentElement.classList.add('static');
  for (const a of hiddenLinks) a.removeAttribute('tabindex');
  ui.error = 'No se ha podido iniciar la experiencia 3D en este navegador.';
  document.documentElement.dataset.error = String(e?.message ?? e);
});
