// Vídeo de la portada. Con movimiento reducido o ahorro de datos se queda la imagen (primer fotograma).
const root = document.documentElement;
const hero = document.querySelector<HTMLElement>('#portada');
const video = document.querySelector<HTMLVideoElement>('[data-hero-video]');

if (hero && video) {
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const allowed = root.classList.contains('motion') && !saveData;
  video.addEventListener('playing', () => video.classList.add('is-on'), { once: true });

  // En la portada la luz de los dispositivos está apagada: se enciende al dejarla (three/index.ts).
  new IntersectionObserver(([e]) => root.classList.toggle('on-hero', e.intersectionRatio > 0.5), { threshold: [0.5, 0.51] }).observe(hero);

  if (allowed) {
    // Fuera de la portada el vídeo no gasta: se para y sigue al volver.
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting) video.play().catch(() => {});
      else video.pause();
    }).observe(hero);
  }
}
