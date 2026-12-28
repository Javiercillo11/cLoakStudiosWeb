// Vídeo de la portada. Con movimiento reducido o ahorro de datos se queda la imagen (primer fotograma).
const root = document.documentElement;
const hero = document.querySelector<HTMLElement>('#portada');
const video = document.querySelector<HTMLVideoElement>('[data-hero-video]');

if (hero && video) {
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const allowed = root.classList.contains('motion') && !saveData;
  video.addEventListener('playing', () => video.classList.add('is-on'));

  // En la portada la luz de los dispositivos está apagada: se enciende al dejarla (three/index.ts).
  new IntersectionObserver(([e]) => root.classList.toggle('on-hero', e.intersectionRatio > 0.5), { threshold: [0.5, 0.51] }).observe(hero);

  // El navegador elige el corte del vídeo (vertical u horizontal) solo al cargarlo: al girar el móvil o cambiar la ventana
  // hay que volver a pedirlo. Con el horizontal en vertical, la puerta queda detrás del texto y no se lee.
  let visible = true;
  matchMedia('(max-aspect-ratio: 2/3)').addEventListener('change', () => {
    video.classList.remove('is-on');
    if (!allowed) return;
    video.load();
    if (visible) video.play().catch(() => {});
  });

  if (allowed) {
    // Fuera de la portada el vídeo no gasta: se para y sigue al volver.
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) video.play().catch(() => {});
      else video.pause();
    }).observe(hero);
  }
}
