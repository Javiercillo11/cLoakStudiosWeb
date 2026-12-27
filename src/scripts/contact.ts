// Formulario de contacto: validación con mensajes de texto, protección contra
// spam (campo trampa + tiempo mínimo) y confirmación de envío.
import { submitContact, supabaseTarget } from '../lib/submit';
import { watchDiscountCode } from './discount';
import './wall';

const accessKey = import.meta.env.PUBLIC_WEB3FORMS_ACCESS_KEY ?? '';
const supabase = supabaseTarget(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.PUBLIC_SUPABASE_ANON_KEY);
const connected = Boolean(accessKey || supabase);

// La app solo admite web, app, qr y otro, y «qr» exige el nombre del negocio, que aquí no se pide:
// carta, reseñas y portfolio entran como «otro», con el servicio elegido en los detalles.
const LEAD_SERVICE: Record<string, string> = { web: 'web', gestion: 'app' };

function send(data: Record<string, string>, service: string) {
  const [name, email, message] = [data.nombre.trim(), data.email.trim().toLowerCase(), data.mensaje.trim()];
  const code = data.codigo.trim().toUpperCase();
  return submitContact(
    {
      web3forms: accessKey
        ? {
            access_key: accessKey,
            subject: `Nueva solicitud desde cLoak Studios — ${service}`,
            from_name: 'Web cLoak Studios',
            Servicio: service,
            name,
            email,
            'Descripción del proyecto': message,
            ...(code && { 'Código de descuento': code }),
            'Privacidad aceptada': 'Sí',
          }
        : undefined,
      supabase: supabase
        ? {
            ...supabase,
            args: {
              p_service: LEAD_SERVICE[data.servicio] ?? 'otro',
              p_name: name,
              p_email: email,
              p_message: message,
              p_details: [{ label: 'Servicio', value: service }],
              // La app comprueba si es válido y guarda su descuento con la solicitud.
              ...(code && { p_discount_code: code }),
            },
          }
        : undefined,
    },
    'live',
  );
}

const form = document.querySelector<HTMLFormElement>('[data-form]');
const done = document.querySelector<HTMLElement>('[data-done]');

if (form && done) {
  const status = form.querySelector<HTMLElement>('[data-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const loadedAt = Date.now();
  const fields = ['nombre', 'email', 'servicio', 'mensaje', 'privacidad'] as const;
  type Field = (typeof fields)[number];
  const control = (n: Field) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

  const rules: Record<Field, (v: string) => string> = {
    nombre: (v) => (v.length < 2 ? 'Escribe tu nombre.' : ''),
    email: (v) =>
      !v ? 'Escribe tu email para poder responderte.' : /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(v) ? '' : 'Revisa el email: debe tener un formato como nombre@dominio.com.',
    servicio: (v) => (v ? '' : 'Elige el servicio que te interesa.'),
    mensaje: (v) => (v.length < 10 ? 'Cuéntanos un poco más: al menos 10 caracteres.' : ''),
    privacidad: (v) => (v ? '' : 'Acepta la política de privacidad para enviar la solicitud.'),
  };

  function validate(name: Field) {
    const el = control(name);
    const value = el instanceof HTMLInputElement && el.type === 'checkbox' ? (el.checked ? 'on' : '') : el.value.trim();
    const msg = rules[name](value);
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

  if (supabase) watchDiscountCode(form.elements.namedItem('codigo') as HTMLInputElement, supabase);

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

    submit.disabled = true;
    status.dataset.kind = 'info';
    status.textContent = 'Enviando…';
    try {
      if (connected && !spam) {
        const service = (control('servicio') as HTMLSelectElement).selectedOptions[0].text;
        const result = await send(data, service);
        // Basta con que llegue por uno de los dos canales; el fallo del otro queda en la consola.
        if (!result.ok) throw new Error(result.detail ?? result.reason);
        if (!result.test && result.failed) console.warn('Un canal de envío ha fallado:', result.failed);
      }
      if (!connected) {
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
    } catch (err) {
      console.warn('Solicitud no enviada:', err);
      status.dataset.kind = 'error';
      status.textContent = 'No se ha podido enviar. Vuelve a intentarlo o escríbenos por WhatsApp.';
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

// Lo mismo llegando desde la página de un servicio: /?servicio=carta#contacto
const asked = new URLSearchParams(location.search).get('servicio');
const list = document.querySelector<HTMLSelectElement>('#f-servicio');
if (asked && list && [...list.options].some((o) => o.value === asked)) {
  list.value = asked;
  list.dispatchEvent(new Event('change', { bubbles: true }));
}
