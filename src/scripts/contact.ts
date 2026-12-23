// Formulario de contacto: validación con mensajes de texto, protección contra
// spam (campo trampa + tiempo mínimo) y confirmación de envío.
import './wall';

const form = document.querySelector<HTMLFormElement>('[data-form]');
const done = document.querySelector<HTMLElement>('[data-done]');

if (form && done) {
  const status = form.querySelector<HTMLElement>('[data-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const loadedAt = Date.now();
  const fields = ['nombre', 'email', 'servicio', 'mensaje'] as const;
  type Field = (typeof fields)[number];
  const control = (n: Field) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

  const rules: Record<Field, (v: string) => string> = {
    nombre: (v) => (v.length < 2 ? 'Escribe tu nombre.' : ''),
    email: (v) =>
      !v ? 'Escribe tu email para poder responderte.' : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? '' : 'Revisa el email: debe tener un formato como nombre@dominio.com.',
    servicio: (v) => (v ? '' : 'Elige el servicio que te interesa.'),
    mensaje: (v) => (v.length < 10 ? 'Cuéntanos un poco más: al menos 10 caracteres.' : ''),
  };

  function validate(name: Field) {
    const el = control(name);
    const msg = rules[name](el.value.trim());
    form!.querySelector<HTMLElement>(`[data-error-for="${name}"]`)!.textContent = msg;
    if (msg) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
    return !msg;
  }

  fields.forEach((n) => {
    const el = control(n);
    el.addEventListener('blur', () => validate(n));
    // Mientras se corrige, el error desaparece en cuanto el valor es válido.
    el.addEventListener('input', () => el.hasAttribute('aria-invalid') && validate(n));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bad = fields.filter((n) => !validate(n));
    if (bad.length) {
      status.dataset.kind = 'error';
      status.textContent = bad.length === 1 ? 'Hay un campo por revisar.' : `Hay ${bad.length} campos por revisar.`;
      control(bad[0]).focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    // Un bot rellena el campo oculto o envía al instante: se descarta en silencio.
    const spam = Boolean(data.web) || Date.now() - loadedAt < 2500;
    const endpoint = form.dataset.endpoint;

    submit.disabled = true;
    status.dataset.kind = 'info';
    status.textContent = 'Enviando…';
    try {
      if (endpoint && !spam) {
        const { web: _trap, ...payload } = data;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(String(res.status));
      }
      if (!endpoint) {
        // Envío aún sin conectar: se confirma la validación sin fingir una entrega.
        done.querySelector('[data-done-title]')!.textContent = 'Formulario validado';
        done.querySelector('[data-done-text]')!.textContent =
          'El envío todavía no está conectado a ningún servicio, así que esta solicitud no ha salido del navegador.';
      }
      if (document.documentElement.classList.contains('motion')) {
        submit.style.width = `${submit.offsetWidth}px`; // punto de partida para encogerlo
        void submit.offsetWidth;
        submit.classList.add('is-ok');
        await new Promise((r) => setTimeout(r, 750));
      }
      form.hidden = true;
      done.hidden = false;
      submit.classList.remove('is-ok');
      submit.style.removeProperty('width');
      done.focus();
      status.textContent = '';
    } catch {
      status.dataset.kind = 'error';
      status.textContent = 'No se ha podido enviar. Comprueba tu conexión y vuelve a intentarlo.';
    } finally {
      submit.disabled = false;
    }
  });

  done.querySelector('[data-again]')!.addEventListener('click', () => {
    form.reset();
    done.hidden = true;
    form.hidden = false;
    control('nombre').focus();
  });
}

// «Pedir presupuesto» de un servicio: llega al formulario con ese servicio ya elegido.
document.addEventListener('click', (e) => {
  const id = (e.target as Element).closest<HTMLElement>('[data-service]')?.dataset.service;
  const select = document.querySelector<HTMLSelectElement>('#f-servicio');
  if (!id || !select) return;
  select.value = id;
  select.dispatchEvent(new Event('change', { bubbles: true }));
});
