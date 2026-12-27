// Arranque de la página: carga diferida de la isla 3D.
import './visits'; // antes que address, que puede cambiar la ruta
import './address';
import './reveal';
import './snap';
import './announcement';
const root = document.documentElement;
const canvas = document.querySelector<HTMLCanvasElement>('[data-stage]');

async function start3D() {
  if (!canvas || !root.classList.contains('gl-pending')) return;
  try {
    const { boot } = await import('../three/index');
    await boot(canvas);
  } catch (err) {
    // Sin WebGL (o si falla la carga) quedan las capturas de respaldo.
    root.classList.remove('gl-pending', 'gl-on', 'bridge', 'has-bridge', 'has-room');
    console.info('[cLoak] 3D no disponible, se usan las imágenes de respaldo.', err);
  }
}

// Tras el primer pintado, para no competir con el contenido.
requestAnimationFrame(() => setTimeout(start3D, 0));
