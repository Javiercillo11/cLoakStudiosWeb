import { marble } from './marble';
/**
 * Variantes post-lanzamiento (obsidiana, cristal, oro cepillado, hielo) se
 * añaden aquí como datos: cambiar de preset es cambiar datos, no shader (plan §4.2).
 */
export const PRESETS = { marble } as const;
export type PresetKey = keyof typeof PRESETS;
