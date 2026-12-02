import * as THREE from 'three/webgpu';
import { createRenderer } from './core/Renderer';
import { ScrollController } from './core/ScrollController';
import { createStory, evaluate, currentShot } from './core/Timeline';
import { PROFILES, detectTier, prefersStatic, AdaptiveDpr } from './core/Quality';
import { CameraRig } from './core/CameraRig';
import { buildStudioEnvironment } from './core/StudioEnvironment';
import { Loader } from './core/Loader';
import { Void } from './scenes/Void';
import { Particles } from './scenes/Particles';
import { Monolith, MONOLITH } from './scenes/Monolith';
import { Fracture } from './scenes/Fracture';
import { createPipeline } from './post/Pipeline';
import { AudioEngine } from './audio/AudioEngine';
import { createOverlay } from './ui/Overlay';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);

function showFallback(reason: string) {
  const el = document.createElement('div');
  el.className = 'fallback';
  el.innerHTML = `<div><p>Génesis — cLoak Studios</p><p><a href="mailto:hola@cloakstudios.app">hola@cloakstudios.app</a></p></div>`;
  document.body.appendChild(el);
  canvas.remove();
  document.getElementById('scroll-track')?.remove();
  console.info('[genesis] versión estática:', reason);
}

async function boot() {
  const isStatic = prefersStatic() || params.has('static');
  const tier = await detectTier();
  const quality = { ...PROFILES[tier] };
  const forcedParticles = Number(params.get('particles'));
  if (forcedParticles > 0) quality.particles = Math.floor(forcedParticles);

  let renderer: THREE.WebGPURenderer, backend: string;
  try {
    ({ renderer, backend } = await createRenderer(canvas, params.has('webgl')));
  } catch (e) {
    return showFallback(`sin WebGPU/WebGL: ${(e as Error).message}`);
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050505);
  scene.environment = buildStudioEnvironment(renderer);
  scene.environmentIntensity = 1;

  const rig = new CameraRig();
  const camera = rig.camera;
  const voidScene = new Void();
  const particles = new Particles(quality.particles);
  const monolith = new Monolith(quality);
  const fracture = new Fracture();
  scene.add(voidScene.beam, particles.object, particles.core, monolith.group, fracture.mesh, fracture.logo);

  const { pipeline, uniforms: post } = createPipeline(renderer, scene, camera, quality);
  const loader = new Loader(renderer);
  const scroll = new ScrollController();
  const story = createStory();
  const audio = new AudioEngine();
  const dpr = new AdaptiveDpr(quality.maxDpr, tier === 'low' ? 33.3 : 16.6);

  const resize = () => {
    renderer.setPixelRatio(dpr.dpr);
    renderer.setSize(innerWidth, innerHeight, false);
    rig.resize(innerWidth, innerHeight);
  };
  addEventListener('resize', resize);
  resize();

  // ---- cursor → mundo ----
  const ndc = new THREE.Vector2(0, 0);
  const ray = new THREE.Raycaster();
  const planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const planeFront = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(MONOLITH.d / 2 + 0.35));
  const cursorWorld = new THREE.Vector3();
  const flashWorld = new THREE.Vector3(0, 0.3, 0.6);
  let pointerActive = false;
  addEventListener('pointermove', (e) => {
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    rig.setPointer(ndc.x, ndc.y);
    pointerActive = true;
  });
  addEventListener('deviceorientation', (e) => {
    if (e.gamma == null || e.beta == null) return;
    ndc.set(Math.max(-1, Math.min(1, e.gamma / 30)), Math.max(-1, Math.min(1, (45 - e.beta) / 30)));
    rig.setPointer(ndc.x, ndc.y);
  });
  let wheelAt = 0;
  addEventListener('wheel', () => (wheelAt = performance.now()), { passive: true });
  addEventListener('touchmove', () => (wheelAt = performance.now()), { passive: true });

  // ---- estático (reduced motion / ?static): un render del monolito final ----
  if (isStatic) {
    document.getElementById('scroll-track')?.remove();
    evaluate(0.62, story);
    rig.update(0.62, 1, 0);
    monolith.update(story, 0, true);
    pipeline.render();
    return;
  }

  // precompilación durante la carga (plan §6.3)
  await loader.precompile(scene, camera);

  createOverlay(() => audio.start(), audio.muted, (m) => audio.setMuted(m));

  const info = { progress: 0, shot: '', backend, tier, dpr: dpr.dpr };
  let stats: { update: () => void } | null = null;
  if (location.hash.includes('debug')) {
    const { createDebug } = await import('./core/Debug');
    const m = monolith.stone.uniforms;
    stats = createDebug({
      renderer, info, scroll,
      jump: (p) => scroll.jump(p),
      folders: [
        { title: 'Mármol', target: { veinScale: m.veinScale, veinWidth: m.veinWidth, polishedRoughness: m.polishedRoughness, rawRoughness: m.rawRoughness, smudge: m.smudge, scratches: m.scratches, crackIntensity: m.crackIntensity }, ranges: { veinScale: [0.2, 3], veinWidth: [0.005, 0.1], crackIntensity: [0, 20], smudge: [0, 2], scratches: [0, 2] } },
        { title: 'Post', target: { bloomStrength: post.bloomStrength, grain: post.grain, vignette: post.vignette, focalLength: post.focalLength }, ranges: { bloomStrength: [0, 3], grain: [0, 0.2], focalLength: [0.05, 1] } },
        { title: 'Partículas', target: { cursorRadius: particles.u.cursorRadius, cursorStrength: particles.u.cursorStrength }, ranges: { cursorRadius: [0.1, 3], cursorStrength: [0, 4] } },
      ],
    }).stats;
  }

  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    const frameMs = now - last;
    last = now;

    scroll.update(now, dt);
    const p = scroll.progress;
    evaluate(p, story);
    rig.update(p, dt, story.macro);

    ray.setFromCamera(ndc, camera);
    const hasCursor = pointerActive && ray.ray.intersectPlane(planeZ0, cursorWorld) !== null;
    if (ray.ray.intersectPlane(planeFront, flashWorld)) monolith.setCursorWorld(flashWorld);
    if (hasCursor) fracture.setCursor(cursorWorld);

    const wheelActive = now - wheelAt < 250;
    voidScene.update(story);
    monolith.update(story, dt, wheelActive);
    particles.update(renderer, story, monolith.mesh.rotation.y, hasCursor ? cursorWorld : null);
    fracture.update(story, dt, story.crack);

    // post: DOF solo en el macro, aberración solo en la fractura
    post.bokeh.value = story.macro * 6;
    post.focus.value = rig.focusDistance;
    post.chromatic.value = story.chromatic * 1.2;
    scene.environmentIntensity = 0.25 + 0.75 * Math.min(1, story.polish * 1.5 + (story.monolithReveal > 0 ? 0.2 : 0));

    audio.update(story);
    loader.tick();
    pipeline.render();

    if (dpr.sample(frameMs)) resize();
    if (stats) {
      stats.update();
      info.progress = p;
      info.shot = currentShot(p).name;
      info.dpr = dpr.dpr;
    }
  };
  renderer.setAnimationLoop(loop);

  // un solo bucle, pausado con la pestaña oculta (plan §6.3)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) last = performance.now();
    renderer.setAnimationLoop(document.hidden ? null : loop);
  });
}

boot();
