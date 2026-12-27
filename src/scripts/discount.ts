// Código de descuento del formulario: al escribirlo se pregunta a la app si vale (check_discount_code en Supabase).
// Es solo un aviso: no impide enviar, y si la consulta falla no se muestra nada.
import { supabaseHeaders, type SupabaseTarget } from '../lib/submit';

const WAIT = 500; // ms sin teclear antes de preguntar

export function watchDiscountCode(input: HTMLInputElement, target: SupabaseTarget) {
  const box = input.closest<HTMLElement>('[data-code]')!;
  const error = document.querySelector<HTMLElement>('[data-error-for="codigo"]')!;
  const live = box.querySelector<HTMLElement>('[data-code-live]')!;
  let timer = 0;
  let request: AbortController | undefined;

  const show = (state: '' | 'checking' | 'ok' | 'bad') => {
    box.dataset.state = state;
    error.textContent = state === 'bad' ? 'Código no válido o caducado.' : '';
    live.textContent = state === 'ok' ? 'Código válido.' : '';
    if (state === 'bad') input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  async function check(code: string, { signal }: AbortController) {
    try {
      const res = await fetch(`${target.url}/rest/v1/rpc/check_discount_code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...supabaseHeaders(target.key) },
        body: JSON.stringify({ p_code: code }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      const valid: unknown = res.ok ? await res.json() : null;
      if (!signal.aborted) show(valid === true ? 'ok' : valid === false ? 'bad' : '');
    } catch {
      if (!signal.aborted) show('');
    }
  }

  const update = () => {
    clearTimeout(timer);
    request?.abort(); // la respuesta de lo que había antes ya no cuenta
    const code = input.value.trim().toUpperCase();
    if (!code) return show('');
    show('checking');
    const current = (request = new AbortController());
    timer = window.setTimeout(() => check(code, current), WAIT);
  };
  input.addEventListener('input', update);
  input.form?.addEventListener('reset', () => setTimeout(update)); // tras vaciarse los campos
}
