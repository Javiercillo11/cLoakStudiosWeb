/**
 * Overlays mínimos en DOM: «Entrar» (desbloquea audio y DeviceOrientation en iOS)
 * y botón de silencio siempre visible. El texto narrativo irá en WebGL (SDF)
 * cuando el storyboard fije los textos — no se inventan aquí (§13.10).
 */
export function createOverlay(onEnter: () => Promise<void> | void, muted: boolean, onMute: (m: boolean) => void) {
  const enter = document.createElement('button');
  enter.className = 'enter';
  enter.textContent = 'Entrar';
  enter.setAttribute('aria-label', 'Entrar en Génesis (activa el sonido)');
  document.body.appendChild(enter);

  const mute = document.createElement('button');
  mute.className = 'mute';
  const label = (m: boolean) => {
    mute.textContent = m ? 'sonido: no' : 'sonido: sí';
    mute.setAttribute('aria-pressed', String(m));
  };
  label(muted);
  mute.addEventListener('click', () => {
    muted = !muted;
    label(muted);
    onMute(muted);
  });

  enter.addEventListener('click', async () => {
    const DOE = (globalThis as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    try { await DOE?.requestPermission?.(); } catch { /* denegado: se usa el toque */ }
    await onEnter();
    enter.classList.add('gone');
    document.body.appendChild(mute);
    setTimeout(() => enter.remove(), 1200);
  });
}
