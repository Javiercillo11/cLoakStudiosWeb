// @ts-nocheck — TSL
import { Fn, clamp, float, max, min, mix, positionWorld, pow, texture, vec3 } from 'three/tsl';
import { sstep } from '../core/tsl';
import type * as THREE from 'three/webgpu';
import { env } from './Atmosphere';
import { CLOUD_SHADOW_SPAN, HIGH_BASE, HIGH_TOP, SEA_BASE, SEA_TOP } from './Clouds';
import type { Terrain } from './Terrain';

/**
 * Visibilidad de la luz principal en un punto de mundo:
 * - Sombra del relieve: se recorre el mapa de alturas hacia la luz (penumbra ancha, sin mapas de sombra).
 * - Sombra de las nubes: mismo ruido que las nubes, leído del mapa de 512² y corregido por la inclinación del sol.
 * Se aplica como color de la luz direccional, así que afecta por igual a montaña, bosque y pueblo.
 */
export function sunVisibility(terrain: Terrain, cloudShadow: THREE.Texture, steps: number) {
  const half = terrain.half, extent = terrain.meta.extent;
  return Fn(() => {
    const L = env.keyDir;
    const wp = positionWorld;

    // relieve: el rayo sale algo levantado de la superficie y avanza con paso creciente
    const vis = float(1.0).toVar();
    let t = 28;
    for (let i = 0; i < steps; i++) {
      const p = wp.add(L.mul(t)).add(vec3(0.0, 6.0, 0.0));
      const h = texture(terrain.texture, p.xz.add(half).div(extent)).level(0).r;
      // cuánto queda el rayo por encima del terreno, relativo a la distancia: penumbra proporcional
      vis.assign(min(vis, clamp(p.y.sub(h).div(t).mul(9.0).add(0.5), 0.0, 1.0)));
      t *= 1.42;
    }

    // nubes: punto donde el rayo hacia la luz cruza cada capa
    const ly = max(L.y, 0.12);
    const layer = (base: number, top: number, channel: 'r' | 'g') => {
      const mid = (base + top) / 2;
      const q = wp.add(L.mul(float(mid).sub(wp.y).div(ly)));
      const T = texture(cloudShadow, q.xz.div(CLOUD_SHADOW_SPAN).add(0.5)).level(0)[channel];
      // camino inclinado: más nube atravesada con el sol bajo
      const slant = pow(T, float(1.0).div(ly).min(3.0));
      return mix(float(1.0), slant, sstep(float(mid), float(base - 60), wp.y));
    };
    const clouds = layer(SEA_BASE, SEA_TOP, 'r').mul(mix(float(1.0), layer(HIGH_BASE, HIGH_TOP, 'g'), 0.6));
    return sstep(0.0, 1.0, vis).mul(clouds);
  })();
}
