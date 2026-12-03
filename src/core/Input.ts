/**
 * Puntero e inclinación del dispositivo.
 * - `look` es la mirada con inercia de muelle (±1 en cada eje ≈ ±3° en la cámara): girar la cabeza, no moverse.
 * - En móvil la inclinación sustituye al cursor (el permiso de iOS se pide en el clic de «Entrar»).
 */
export class Input {
  /** posición del puntero en píxeles CSS */
  x = innerWidth / 2;
  y = innerHeight / 2;
  /** objetivo de mirada en [-1,1] */
  private tx = 0;
  private ty = 0;
  lookX = 0;
  lookY = 0;
  private vx = 0;
  private vy = 0;
  /** segundos que el puntero lleva quieto (reloj del bucle) y contador de movimientos */
  still = 0;
  moves = 0;
  /** el puntero está sobre la escena (no sobre un control) */
  over = false;
  /** pulsación mantenida (táctil): abre la ficha con pulsación larga */
  pressed = false;
  pressedSince = 0;
  coarse = matchMedia('(pointer: coarse)').matches;
  private tilt0: { b: number; g: number } | null = null;

  constructor(target: HTMLElement | Window = window) {
    const move = (e: PointerEvent) => {
      if (Math.abs(e.clientX - this.x) + Math.abs(e.clientY - this.y) > 1.5) { this.still = 0; this.moves++; }
      this.x = e.clientX; this.y = e.clientY;
      this.over = !(e.target instanceof Element && e.target.closest('a,button'));
      if (e.pointerType === 'mouse') { this.tx = (e.clientX / innerWidth) * 2 - 1; this.ty = (e.clientY / innerHeight) * 2 - 1; }
    };
    target.addEventListener('pointermove', move as EventListener, { passive: true });
    target.addEventListener('pointerdown', ((e: PointerEvent) => { move(e); this.pressed = true; this.pressedSince = performance.now(); this.still = 0; this.moves++; }) as EventListener, { passive: true });
    const up = () => { this.pressed = false; if (this.coarse) this.over = false; };
    target.addEventListener('pointerup', up, { passive: true });
    target.addEventListener('pointercancel', up, { passive: true });
    document.addEventListener('pointerleave', () => (this.over = false));
  }

  /** Debe llamarse dentro de un gesto del usuario (clic de «Entrar»). */
  async enableTilt() {
    if (!this.coarse || typeof DeviceOrientationEvent === 'undefined') return;
    const req = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    try { if (req && (await req()) !== 'granted') return; } catch { return; }
    addEventListener('deviceorientation', (e) => {
      if (e.beta == null || e.gamma == null) return;
      if (!this.tilt0) this.tilt0 = { b: e.beta, g: e.gamma };
      // ±18° de inclinación recorren toda la mirada
      this.tx = Math.max(-1, Math.min(1, (e.gamma - this.tilt0.g) / 18));
      this.ty = Math.max(-1, Math.min(1, (e.beta - this.tilt0.b) / 18));
    }, { passive: true });
  }

  update(dt: number) {
    this.still += dt;
    // muelle críticamente amortiguado
    const k = 26, c = 2 * Math.sqrt(k), h = Math.min(dt, 0.05);
    this.vx += ((this.tx - this.lookX) * k - this.vx * c) * h; this.lookX += this.vx * h;
    this.vy += ((this.ty - this.lookY) * k - this.vy * c) * h; this.lookY += this.vy * h;
  }
}
