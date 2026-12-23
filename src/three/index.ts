import { DeviceActor } from './devices';
import { damp } from './math';
import { Quality } from './quality';
import { Renderer } from './renderer';
import { Room } from './room';
import { Stage } from './stage';

/** Arranca la isla 3D. Lanza si WebGL no está disponible. */
export async function boot(canvas: HTMLCanvasElement): Promise<void> {
  const root = document.documentElement;
  const renderer = new Renderer(canvas);
  const stage = new Stage(renderer.gl);
  const room = new Room(stage);
  let devices: DeviceActor | undefined;

  const quality = new Quality(renderer, {
    simplifyMaterials: () => room.simplify(),
    fallback: () => {
      renderer.stop();
      devices?.release();
      devices?.seal(0);
      devices?.pauseClips();
      devices?.placeCardButton(false);
      root.classList.remove('gl-on', 'gl-pending', 'has-bridge', 'has-room');
    },
  });

  const measureDom = () => {
    room.measure();
    devices?.measure();
  };
  const measure = () => {
    stage.pixelRatio = renderer.pixelRatio;
    stage.resize(renderer.width, renderer.height);
    measureDom();
    renderer.setWanted(true);
  };
  renderer.addResizeListener(measure);
  measure();
  // El layout cambia al cargar fuentes o contenido: se vuelve a medir.
  new ResizeObserver(measureDom).observe(document.body);

  let scroll = scrollY;
  let idle = 0;
  addEventListener(
    'scroll',
    () => {
      scroll = scrollY;
      renderer.setWanted(true);
    },
    { passive: true },
  );

  // En la portada la luz está apagada: se enciende al llegar a Servicios.
  let power = root.classList.contains('on-hero') ? 0 : 1;
  renderer.setFrame((dt, time) => {
    const onHero = root.classList.contains('on-hero');
    devices?.update(dt, time, scroll, renderer.height);
    power = devices?.bridging ? devices.glow : damp(power, onHero ? 0 : 1, 6, dt);
    stage.setLight(power);
    const { gl } = renderer;
    if (devices?.visible) {
      room.update(dt, time, devices);
      // Primero la sala; el dispositivo va siempre por delante.
      gl.render(room.scene, stage.camera);
      gl.autoClear = false;
      gl.clearDepth();
      gl.render(stage.scene, stage.camera);
      gl.autoClear = true;
      root.classList.add('has-room');
    } else gl.clear();
    // Sin nada visible no se dibuja: el bucle se reanuda con el siguiente scroll.
    idle = devices?.visible ? 0 : idle + dt;
    if (idle > 0.4) renderer.setWanted(false);
    else quality.sample(dt);
  });

  // Compila los programas antes del primer frame para evitar un tirón al aparecer.
  await renderer.gl.compileAsync(stage.scene, stage.camera);
  renderer.start();
  root.classList.add('gl-on');

  const deviceEl = document.querySelector<HTMLElement>('[data-device]');
  if (!deviceEl) return;
  // Los dispositivos hacen falta ya en el primer scroll, pero no deben competir con la carga de la portada.
  if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
  const actor = new DeviceActor(stage, deviceEl, room);
  await actor.load();
  actor.measure();
  await Promise.all([stage.scene, room.scene].map((s) => renderer.gl.compileAsync(s, stage.camera)));
  actor.warm(renderer.gl);
  devices = actor;
  renderer.setWanted(true);
  document.addEventListener('svc:trip', () => renderer.setWanted(true));
  // El muro de «El proceso», para su foto (scripts/travel.ts): se dibuja y se copia; el siguiente fotograma lo repone.
  document.addEventListener('room:photo', (e) => {
    const bare = { ...actor.ground, shade: 0 };
    room.update(0, performance.now() / 1000, { opening: 1, look: 1, lamp: 0, onward: 1, calm: 0, ground: bare, ground2: bare });
    renderer.gl.render(room.scene, stage.camera);
    (e as CustomEvent<(c: HTMLCanvasElement) => void>).detail(canvas);
  });
  // Si se llega a Servicios sin pasar por la portada, el portátil se abre al verse.
  const enter = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting || actor.bridging) return;
      enter.disconnect();
      actor.open();
    },
    { threshold: 0.45 },
  );
  enter.observe(deviceEl);
}
