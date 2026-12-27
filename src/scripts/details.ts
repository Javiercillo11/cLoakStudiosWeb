// «Más detalles» de un servicio: panel con lo que incluye, los pasos y las preguntas frecuentes. Cada página trae en su
// HTML solo los de su servicio (así Google ve en cada una un texto propio); los demás se piden a la suya al abrirlos.
const dialog = document.querySelector<HTMLDialogElement>('[data-details]');

if (dialog) {
  const box = dialog.querySelector<HTMLElement>('[data-details-scroll]')!;
  const pages = new Map<string, Promise<HTMLElement>>();
  const own = box.querySelector<HTMLElement>('[data-details-body]');
  if (own) pages.set(own.dataset.path!, Promise.resolve(own));

  const load = (path: string) => {
    let page = pages.get(path);
    if (!page) {
      page = fetch(path).then(async (r) => {
        const body = new DOMParser().parseFromString(await r.text(), 'text/html').querySelector<HTMLElement>('[data-details-body]');
        if (!r.ok || !body) throw new Error(`Sin detalles en ${path}`);
        return document.adoptNode(body);
      });
      page.catch(() => pages.delete(path));
      pages.set(path, page);
    }
    return page;
  };

  const linkOf = (e: Event) => (e.target as Element).closest?.<HTMLAnchorElement>('[data-details-open]');
  const ahead = (e: Event) => {
    const a = linkOf(e);
    if (a) load(a.pathname).catch(() => {});
  };
  document.addEventListener('pointerover', ahead);
  document.addEventListener('focusin', ahead);

  document.addEventListener('click', async (e) => {
    const a = linkOf(e);
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    try {
      box.replaceChildren(await load(a.pathname));
    } catch {
      location.href = a.href;
      return;
    }
    if (dialog.open) return;
    dialog.showModal();
    box.scrollTop = 0;
  });

  /** Sale por donde entró, con la misma animación al revés, y entonces se cierra. */
  let closing: Promise<void> | undefined;
  const animations = () => dialog.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation);
  const close = () =>
    (closing ??= (async () => {
      const opening = animations();
      // Si aún estaba entrando, se da la vuelta desde donde vaya.
      if (opening.length) opening.forEach((a) => a.reverse());
      else dialog.classList.add('is-closing');
      // Sin movimiento permitido no hay ninguna. El tope es por si el equipo va tan cargado que apenas pinta: nunca se queda a medias.
      await Promise.race([
        Promise.allSettled(animations().map((a) => a.finished)),
        new Promise((done) => setTimeout(done, 1000)),
      ]);
      dialog.close();
      dialog.classList.remove('is-closing');
      closing = undefined;
    })());

  // Cierra la X, pulsar fuera, Escape y «Pedir presupuesto», que sigue hasta el formulario (scripts/snap.ts) al terminar de salir.
  dialog.addEventListener('click', async (e) => {
    if (!dialog.open) return;
    const el = e.target as Element;
    const link = el.closest<HTMLAnchorElement>('a[href^="#"]');
    if (link) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (closing) return;
      await close();
      link.click();
    } else if (el === dialog || el.closest('[data-details-close]')) close();
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  // Lo de detrás no se mueve.
  dialog.addEventListener('wheel', (e) => box.contains(e.target as Node) || e.preventDefault(), { passive: false });
}
