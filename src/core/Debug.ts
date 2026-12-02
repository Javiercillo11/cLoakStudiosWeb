import { Pane } from 'tweakpane';
import Stats from 'stats-gl';
import type * as THREE from 'three/webgpu';
import { SHOTS } from './Timeline';

/**
 * Panel de tweaking en vivo (plan §2.3, §12). Solo con `#debug` en la URL.
 * Atajos: teclas 0–9, «-» (plano 10) y «=» (plano 11) saltan a cada plano.
 */
export function isDebug() {
  return location.hash.includes('debug');
}

export interface DebugBindings {
  renderer: THREE.WebGPURenderer;
  jump: (p: number) => void;
  info: { progress: number; shot: string; backend: string; tier: string; dpr: number };
  folders: { title: string; target: Record<string, { value: number }>; ranges?: Record<string, [number, number]> }[];
  scroll: { maxSpeed: number };
}

export function createDebug(b: DebugBindings) {
  const stats = new Stats({ trackGPU: true, horizontal: false });
  stats.init(b.renderer);
  document.body.appendChild(stats.dom);

  const pane = new Pane({ title: 'Génesis · debug' });
  const info = pane.addFolder({ title: 'Estado' });
  info.addBinding(b.info, 'progress', { readonly: true, format: (v: number) => v.toFixed(4) });
  info.addBinding(b.info, 'shot', { readonly: true });
  info.addBinding(b.info, 'backend', { readonly: true });
  info.addBinding(b.info, 'tier', { readonly: true });
  info.addBinding(b.info, 'dpr', { readonly: true, format: (v: number) => v.toFixed(2) });
  info.addBinding(b.scroll, 'maxSpeed', { min: 0.01, max: 0.5, label: 'vel. máx' });

  const shots = pane.addFolder({ title: 'Saltar a plano' });
  for (const s of SHOTS) {
    shots.addButton({ title: `${s.id} · ${s.name}` }).on('click', () => b.jump((s.range[0] + s.range[1]) / 2));
  }
  for (const f of b.folders) {
    const folder = pane.addFolder({ title: f.title, expanded: false });
    for (const key of Object.keys(f.target)) {
      const [min, max] = f.ranges?.[key] ?? [0, 1];
      folder.addBinding(f.target[key], 'value', { label: key, min, max });
    }
  }

  addEventListener('keydown', (e) => {
    const map: Record<string, number> = { '-': 10, '=': 11 };
    const id = /^[0-9]$/.test(e.key) ? Number(e.key) : map[e.key];
    if (id === undefined) return;
    const s = SHOTS[id];
    b.jump((s.range[0] + s.range[1]) / 2);
  });

  return { stats, pane };
}
