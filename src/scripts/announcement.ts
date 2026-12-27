// Anuncio activo de la app de gestión (active_announcement en Supabase): se muestra al entrar en la web, con la cuenta
// atrás hasta su fecha de fin, y desaparece al llegar a ella. Si no hay ninguno, o algo falla, la web sigue igual.
import { supabaseHeaders, supabaseTarget } from '../lib/submit';

interface Announcement {
  name: string;
  /** El mismo que va escrito en el cartel. */
  code?: string;
  discount_pct: number;
  image_pc: string;
  image_mobile: string;
  ink_pc: string;
  ink_mobile: string;
  /** Lo que queda, en ms, según el servidor: no depende del reloj del visitante. */
  ends_in: number;
}

const dialog = document.querySelector<HTMLDialogElement>('[data-ad]');
const target = supabaseTarget(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.PUBLIC_SUPABASE_ANON_KEY);

async function show(dialog: HTMLDialogElement, { url, key }: { url: string; key: string }) {
  const res = await fetch(`${url}/rest/v1/rpc/active_announcement`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...supabaseHeaders(key) },
    body: '{}',
  });
  const ad: Announcement | null = res.ok ? await res.json() : null;
  if (!ad || !(ad.ends_in > 0)) return;
  const deadline = Date.now() + ad.ends_in;

  const src = (path: string) => `${url}/storage/v1/object/public/announcements/${path}`;
  const img = dialog.querySelector<HTMLImageElement>('[data-ad-pc]')!;
  img.alt = `${ad.name}: ${ad.discount_pct.toLocaleString('es-ES')} % de descuento`;
  dialog.querySelector<HTMLSourceElement>('[data-ad-mobile]')!.srcset = src(ad.image_mobile);
  img.src = src(ad.image_pc);
  dialog.dataset.inkPc = ad.ink_pc;
  dialog.dataset.inkMobile = ad.ink_mobile;
  await img.decode(); // sin cartel no se abre nada

  const units = [...dialog.querySelectorAll<HTMLElement>('[data-ad-unit]')];
  let timer = 0;
  const tick = () => {
    const left = deadline - Date.now();
    if (left <= 0) return dialog.close();
    const s = Math.ceil(left / 1000);
    const parts: Record<string, number> = { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
    for (const u of units) u.textContent = String(parts[u.dataset.adUnit!]).padStart(2, '0');
    timer = window.setTimeout(tick, left % 1000 || 1000);
  };

  // Si mientras cargaba se ha abierto «Más detalles», espera a que se cierre.
  const other = document.querySelector<HTMLDialogElement>('dialog[open]');
  if (other) await new Promise((done) => other.addEventListener('close', done, { once: true }));
  if (deadline <= Date.now()) return;

  dialog.addEventListener('close', () => clearTimeout(timer), { once: true });
  // Cierran la X, pulsar fuera, Escape y el botón del cartel, que sigue hasta el formulario (scripts/snap.ts).
  dialog.addEventListener('click', (e) => {
    const el = e.target as Element;
    // Desde el botón del cartel se llega al formulario con el código ya escrito.
    const field = document.querySelector<HTMLInputElement>('#f-codigo');
    if (el.closest('a') && field && ad.code) {
      field.value = ad.code;
      field.dispatchEvent(new Event('input', { bubbles: true })); // y se comprueba
    }
    if (el === dialog || el.closest('[data-ad-close], a')) dialog.close();
  });
  dialog.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  dialog.showModal();
  dialog.focus({ preventScroll: true }); // que la X no salga ya marcada
  tick();
}

if (dialog && target) show(dialog, target).catch((err) => console.info('[cLoak] Anuncio no disponible.', err));
