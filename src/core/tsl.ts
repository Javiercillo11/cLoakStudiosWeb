// @ts-nocheck — TSL
import { clamp, float } from 'three/tsl';

/**
 * smoothstep seguro: admite bordes invertidos (a > b), cuyo resultado es indefinido en GLSL y WGSL.
 * Se calcula con la fórmula explícita, que sí está definida en ambos sentidos.
 */
export const sstep = (a: any, b: any, x: any) => {
  const t = clamp(float(x).sub(a).div(float(b).sub(a)), 0.0, 1.0).toVar();
  return t.mul(t).mul(float(3.0).sub(t.mul(2.0)));
};
