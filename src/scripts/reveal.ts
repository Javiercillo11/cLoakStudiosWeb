// Revelado de elementos `[data-reveal]` al entrar en el viewport.
// Solo actúa con movimiento permitido; en otro caso el contenido ya es visible.
import gsap from 'gsap';

if (document.documentElement.classList.contains('motion')) {
  const io = new IntersectionObserver(
    (entries) => {
      const shown = entries.filter((e) => e.isIntersecting).map((e) => e.target);
      if (!shown.length) return;
      shown.forEach((el) => io.unobserve(el));
      // La clase retira el estado inicial de CSS; GSAP anima desde él y limpia sus estilos al acabar.
      shown.forEach((el) => el.classList.add('is-in'));
      gsap.fromTo(
        shown,
        { opacity: 0, y: 24 },
        { opacity: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08, overwrite: true, clearProps: 'opacity,transform' },
      );
    },
    { rootMargin: '0px 0px -12% 0px' },
  );
  const contact = document.querySelector<HTMLElement>('#contacto');
  document.querySelectorAll('[data-reveal]').forEach((el) => contact?.contains(el) || io.observe(el));

  // Contacto espera a estar casi encajado: hasta entonces el muro está entrando (scripts/wall.ts).
  // Entonces aparece el titular y los campos entran uno tras otro.
  if (contact) {
    const enter = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        enter.disconnect();
        const items = contact.querySelectorAll('[data-reveal]');
        const form = contact.querySelector<HTMLElement>('[data-form]')!;
        for (const el of [...items, form]) el.classList.add('is-in');
        const from = { opacity: 0, y: 20 };
        const to = { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out', stagger: 0.07, clearProps: 'opacity,transform' };
        gsap.fromTo(items, from, { ...to });
        gsap.fromTo(form.querySelectorAll(':scope > :is(.field, .btn, .form__note)'), from, { ...to, delay: 0.15 });
      },
      { rootMargin: '0px 0px -72% 0px' },
    );
    enter.observe(contact);
    // Llegando por un botón ya se ve entero en la pantalla del dispositivo (scripts/travel.ts): no vuelve a entrar.
    document.addEventListener('contact:ready', () => {
      enter.disconnect();
      for (const el of contact.querySelectorAll('[data-reveal], [data-form]')) el.classList.add('is-in');
    });
  }
}
