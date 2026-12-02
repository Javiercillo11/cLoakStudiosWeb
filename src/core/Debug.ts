import type * as THREE from 'three/webgpu';

export interface DebugTargets {
  renderer: THREE.WebGPURenderer;
  compositor: { u: Record<string, { value: unknown }> };
  clouds: { layerA: THREE.Vector4[]; layerB: THREE.Vector4[]; u: Record<string, { value: unknown }> };
  api: { exposureScale: number; setP(p: number): void; p: number };
  exportPath: () => string;
}

/**
 * Panel de ajuste en vivo (solo con #debug en la URL): Tweakpane para nubes y luz, stats-gl para medir cada frame.
 * Se carga de forma diferida, así que no pesa en la experiencia normal.
 */
export async function initDebug(t: DebugTargets) {
  const [{ Pane }, { default: Stats }] = await Promise.all([import('tweakpane'), import('stats-gl')]);
  const stats = new Stats({ trackGPU: true });
  stats.init(t.renderer);
  document.body.appendChild(stats.dom);
  stats.dom.style.cssText += ';top:auto;bottom:0;left:auto;right:0;z-index:20';

  const pane = new Pane({ title: 'Espiral' }) as unknown as {
    element: HTMLElement;
    addFolder(o: { title: string; expanded?: boolean }): { addBinding(obj: object, key: string, opt?: object): { on(e: string, cb: () => void): void }; addButton(o: { title: string }): { on(e: string, cb: () => void): void } };
  };
  pane.element.parentElement!.style.cssText += ';z-index:20;pointer-events:auto';

  const viaje = pane.addFolder({ title: 'Viaje' });
  const jump = { p: t.api.p };
  viaje.addBinding(jump, 'p', { min: 0, max: 0.999, step: 0.001 }).on('change', () => t.api.setP(jump.p));
  viaje.addButton({ title: 'Exportar trayectoria (JSON para Blender)' }).on('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([t.exportPath()], { type: 'application/json' }));
    a.download = 'spiral-path.json';
    a.click();
  });

  const luz = pane.addFolder({ title: 'Luz y etalonaje' });
  luz.addBinding(t.api, 'exposureScale', { min: 0.5, max: 4, step: 0.01, label: 'exposición' });
  for (const [key, label, min, max] of [['white', 'punto blanco', 0.7, 1], ['contrast', 'contraste', 0.8, 1.5], ['grain', 'grano', 0, 0.1], ['vignette', 'viñeta', 0, 0.5]] as const) {
    luz.addBinding(t.compositor.u[key], 'value', { min, max, step: 0.001, label });
  }

  const nubes = pane.addFolder({ title: 'Nubes (se recalculan con p)', expanded: false });
  ['niebla', 'mar', 'altas'].forEach((name, i) => {
    nubes.addBinding(t.clouds.layerA[i], 'w', { min: 0, max: 0.1, step: 0.001, label: `${name} · densidad` });
    nubes.addBinding(t.clouds.layerB[i], 'w', { min: 4, max: 96, step: 1, label: `${name} · pasos` });
  });
  nubes.addBinding(t.clouds.u.blend, 'value', { min: 0.02, max: 1, step: 0.005, label: 'mezcla temporal' });
  return { begin: () => stats.begin(), end: () => { stats.end(); stats.update(); } };
}
