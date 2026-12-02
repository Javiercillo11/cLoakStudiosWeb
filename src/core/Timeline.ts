/**
 * Línea de tiempo maestra (plan §3.1).
 * Un único `progress ∈ [0,1]` alimenta todo. Cada plano declara su rango y
 * recibe un `localProgress ∈ [0,1]`. Las funciones son puras: el mismo
 * progreso produce siempre el mismo estado, en cualquier dirección.
 */
export const SHOTS = [
  { id: 0, key: 'entry', name: 'Entrada', range: [0.0, 0.03] },
  { id: 1, key: 'void', name: 'Vacío', range: [0.03, 0.1] },
  { id: 2, key: 'birth', name: 'Primer nacimiento', range: [0.1, 0.17] },
  { id: 3, key: 'split', name: 'División', range: [0.17, 0.24] },
  { id: 4, key: 'gravity', name: 'Gravedad', range: [0.24, 0.31] },
  { id: 5, key: 'monolith', name: 'Formación del monolito', range: [0.31, 0.39] },
  { id: 6, key: 'polish', name: 'Pulido', range: [0.39, 0.48] },
  { id: 7, key: 'macro', name: 'Macro', range: [0.48, 0.58] },
  { id: 8, key: 'reflection', name: 'Reflejo', range: [0.58, 0.67] },
  { id: 9, key: 'crack', name: 'Grieta', range: [0.67, 0.75] },
  { id: 10, key: 'fracture', name: 'Fractura', range: [0.75, 0.86] },
  { id: 11, key: 'epilogue', name: 'Epílogo', range: [0.86, 1.0] },
] as const;

export type ShotKey = (typeof SHOTS)[number]['key'];

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Progreso local de un plano (0 antes, 1 después). */
export function local(progress: number, key: ShotKey): number {
  const s = SHOTS.find((x) => x.key === key)!;
  return clamp01((progress - s.range[0]) / (s.range[1] - s.range[0]));
}

/** ¿Está el progreso dentro de [desde, hasta] de planos (con margen)? */
export function within(progress: number, from: ShotKey, to: ShotKey = from, margin = 0.01): boolean {
  const a = SHOTS.find((x) => x.key === from)!.range[0] - margin;
  const b = SHOTS.find((x) => x.key === to)!.range[1] + margin;
  return progress >= a && progress <= b;
}

export function currentShot(progress: number) {
  return SHOTS.find((s) => progress >= s.range[0] && progress < s.range[1]) ?? SHOTS[SHOTS.length - 1];
}

/**
 * Estado derivado del progreso: todos los "mandos" de la experiencia.
 * Pura, sin asignaciones: escribe sobre un objeto reutilizado.
 */
export interface Story {
  progress: number;
  particlesVisible: number; // fracción de partículas visibles
  particlesAlpha: number;
  coreLight: number; // el punto de luz del plano 2
  spiral: number; // gravedad (plano 4)
  compact: number; // compactación hacia el monolito (plano 5)
  monolithReveal: number; // crossfade nube → malla
  polish: number; // frente de pulido (plano 6)
  macro: number; // linterna + DOF (plano 7)
  floor: number; // suelo reflectante (plano 8)
  crack: number; // emisión de la grieta (plano 9)
  fracture: number; // separación de fragmentos (plano 10)
  logo: number;
  epilogue: number; // deriva (plano 11)
  dissolve: number; // fin del bucle → negro
  chromatic: number;
}

export function createStory(): Story {
  return {
    progress: 0, particlesVisible: 0, particlesAlpha: 0, coreLight: 0, spiral: 0, compact: 0,
    monolithReveal: 0, polish: 0, macro: 0, floor: 0, crack: 0, fracture: 0, logo: 0,
    epilogue: 0, dissolve: 0, chromatic: 0,
  };
}

export function evaluate(p: number, out: Story): Story {
  out.progress = p;
  const birth = local(p, 'birth');
  const split = local(p, 'split');
  const mono = local(p, 'monolith');
  out.coreLight = smoothstep(0.05, 0.5, birth) * (1 - smoothstep(0.0, 0.6, split));
  out.particlesVisible = lerp(0.002, 0.04, local(p, 'void')) + smoothstep(0, 1, birth) * 0.06 + smoothstep(0, 1, split) * 0.9;
  out.particlesAlpha = smoothstep(0.03, 0.1, p) * (1 - smoothstep(0.55, 1.0, mono));
  out.spiral = smoothstep(0, 1, local(p, 'gravity'));
  out.compact = smoothstep(0.0, 0.7, mono);
  out.monolithReveal = smoothstep(0.45, 0.95, mono) * (1 - smoothstep(0.05, 0.12, local(p, 'fracture')));
  out.polish = smoothstep(0.05, 0.95, local(p, 'polish'));
  out.macro = smoothstep(0.0, 0.25, local(p, 'macro')) * (1 - smoothstep(0.8, 1.0, local(p, 'macro')));
  out.floor = smoothstep(0.0, 0.3, local(p, 'reflection')) * (1 - smoothstep(0.75, 1.0, local(p, 'reflection')));
  out.crack = smoothstep(0.1, 0.9, local(p, 'crack'));
  const fr = local(p, 'fracture');
  out.fracture = smoothstep(0.05, 1.0, fr);
  out.chromatic = Math.sin(Math.PI * clamp01(fr)) * 0.9;
  out.logo = smoothstep(0.35, 0.85, fr);
  const ep = local(p, 'epilogue');
  out.epilogue = ep;
  out.dissolve = smoothstep(0.7, 1.0, ep);
  return out;
}
