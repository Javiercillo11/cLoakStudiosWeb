// Desplegable propio sobre un <select> nativo (mejora progresiva).
// La lista nativa del sistema no admite estilos; esta sigue la estética de la web
// (título y pista en dos líneas, punto de selección, resaltado violeta) y el
// <select> queda oculto pero vivo: guarda el valor, se valida, se envía y recibe
// los eventos `change`, así que el resto del formulario no cambia.
// Sin JavaScript se ve el <select> nativo.
//
// Accesible como listbox (WAI-ARIA): Enter/Espacio/↓ abren; ↑/↓/Inicio/Fin
// mueven; Enter/Espacio eligen; Escape o Tab cierran.

let uid = 0;

export function enhanceSelect(select: HTMLSelectElement) {
  const id = `sm-${++uid}`;
  const wrap = select.closest<HTMLElement>('.select') ?? select.parentElement!;
  wrap.classList.add('select--menu');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'control select__control select-menu__button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', `${id}-list`);
  const label = document.querySelector<HTMLLabelElement>(`label[for="${select.id}"]`);
  if (label) {
    label.id ||= `${id}-label`;
    button.setAttribute('aria-labelledby', `${label.id} ${id}-value`);
  }
  const valueEl = document.createElement('span');
  valueEl.id = `${id}-value`;
  valueEl.className = 'select-menu__value';
  button.append(valueEl);

  const list = document.createElement('ul');
  list.id = `${id}-list`;
  list.className = 'select-menu__list';
  list.setAttribute('role', 'listbox');
  list.tabIndex = -1;
  if (label) list.setAttribute('aria-labelledby', label.id);

  const opts = [...select.options].filter((o) => !o.disabled && o.value);
  const items = opts.map((o, i) => {
    const li = document.createElement('li');
    li.id = `${id}-opt-${i}`;
    li.className = 'select-menu__option';
    li.setAttribute('role', 'option');
    li.dataset.value = o.value;
    const title = document.createElement('span');
    title.className = 'select-menu__title';
    title.textContent = o.dataset.title ?? o.text;
    li.append(title);
    if (o.dataset.hint) {
      const hint = document.createElement('span');
      hint.className = 'select-menu__hint';
      hint.textContent = o.dataset.hint;
      li.append(hint);
    }
    return li;
  });
  list.append(...items);
  wrap.append(button, list);

  // El <select> sigue ahí para el formulario, pero fuera de la vista y del tabulador
  select.classList.add('select-menu__native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  // Quien enfoque el <select> (la etiqueta, la validación) acaba en el botón
  select.addEventListener('focus', () => button.focus());

  const placeholder = [...select.options].find((o) => !o.value)?.text ?? '';
  let active = -1;

  function sync() {
    const i = opts.findIndex((o) => o.value === select.value);
    valueEl.textContent = i >= 0 ? (opts[i].dataset.title ?? opts[i].text) : placeholder;
    button.classList.toggle('is-placeholder', i < 0);
    items.forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
  }
  function setActive(i: number) {
    active = Math.max(0, Math.min(items.length - 1, i));
    items.forEach((li, k) => li.classList.toggle('is-active', k === active));
    list.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  }
  function open() {
    if (wrap.classList.contains('is-open')) return;
    wrap.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    const i = opts.findIndex((o) => o.value === select.value);
    setActive(i >= 0 ? i : 0);
    list.focus({ preventScroll: true });
  }
  function close(focusButton = true) {
    if (!wrap.classList.contains('is-open')) return;
    wrap.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
    if (focusButton) button.focus({ preventScroll: true });
  }
  function choose(i: number) {
    const value = opts[i].value;
    if (select.value !== value) {
      select.value = value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    sync();
    close();
  }

  button.addEventListener('click', () => (wrap.classList.contains('is-open') ? close() : open()));
  button.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      open();
    }
  });
  list.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive(active + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive(active - 1);
        break;
      case 'Home':
        e.preventDefault();
        setActive(0);
        break;
      case 'End':
        e.preventDefault();
        setActive(items.length - 1);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
        break;
      case 'Escape':
        e.preventDefault();
        close();
        break;
      case 'Tab':
        close(false);
        break;
    }
  });
  items.forEach((li, i) => {
    li.addEventListener('pointerenter', () => setActive(i));
    li.addEventListener('click', () => choose(i));
  });
  document.addEventListener('pointerdown', (e) => {
    if (!wrap.contains(e.target as Node)) close(false);
  });
  list.addEventListener('focusout', (e) => {
    if (!wrap.contains(e.relatedTarget as Node)) close(false);
  });

  // El valor también cambia desde fuera (CTA de las tarjetas, reinicio del formulario)
  select.addEventListener('change', sync);
  select.form?.addEventListener('reset', () => setTimeout(sync));
  // Estado de error: el formulario lo marca en el <select>; se copia al botón
  new MutationObserver(() => {
    const invalid = select.getAttribute('aria-invalid');
    if (invalid) button.setAttribute('aria-invalid', invalid);
    else button.removeAttribute('aria-invalid');
  }).observe(select, { attributes: true, attributeFilter: ['aria-invalid'] });

  sync();
  return { sync };
}
