import * as THREE from 'three/webgpu';
import {
  uniform, vec3, float, abs, mix, smoothstep, step, exp, clamp,
  mx_noise_float, mx_fractal_noise_float, mx_fractal_noise_vec3, bumpMap,
} from 'three/tsl';
import type { StonePreset } from './presets/marble';

type NodeAny = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Un único MeshPhysicalNodeMaterial parametrizado por preset (plan §4.2).
 *
 * PLACEHOLDER PROCEDURAL: vetas, poros y microarañazos salen de ruido mientras
 * no existan los mapas escaneados (albedo/normal/rugosidad 4K, ver
 * art-direction/materials/black-marble). El storyboard prohíbe lo procedural
 * puro en el look final: estas funciones se reemplazan por texturas KTX2
 * manteniendo los mismos uniforms y la misma máscara de vetas.
 *
 * @param space  coordenada en espacio del monolito completo (vec3), para que
 *               las vetas sean continuas entre fragmentos.
 * @param outer  1 = cara exterior, 0 = cara interior de fractura (opcional).
 */
export function createStoneMaterial(preset: StonePreset, space: NodeAny, outer: NodeAny = float(1)) {
  const u = {
    polish: uniform(0), // altura normalizada del frente de pulido (0 → bruto, 1 → pulido)
    crack: uniform(0),
    reveal: uniform(1),
    veinScale: uniform(preset.veinScale),
    veinWidth: uniform(preset.veinWidth),
    polishedRoughness: uniform(preset.polishedRoughness),
    rawRoughness: uniform(preset.rawRoughness),
    crackIntensity: uniform(preset.crackIntensity),
    smudge: uniform(1),
    scratches: uniform(1),
  };

  const p = vec3(space);

  // ---- vetas (máscara compartida: color, pulido, grieta, fractura) ----
  const warp = mx_fractal_noise_vec3(p.mul(0.7), 3, 2, 0.5).mul(0.55);
  const vp = p.add(warp).mul(vec3(1.1, 0.42, 1.1)).mul(u.veinScale);
  const vn = mx_fractal_noise_float(vp.mul(2.2), 4, 2.1, 0.5);
  const continuity = smoothstep(-0.15, 0.35, mx_noise_float(p.mul(0.85)));
  const vein = float(1).sub(smoothstep(0, u.veinWidth, abs(vn))).mul(continuity).mul(outer);

  // vetas grafito finas secundarias (no doradas)
  const vn2 = mx_fractal_noise_float(p.add(warp.mul(0.7)).mul(vec3(3.5, 1.6, 3.5)), 3, 2, 0.5);
  const graphiteVein = float(1).sub(smoothstep(0, 0.02, abs(vn2))).mul(0.6);

  // ---- máscara de pulido con frente irregular (plan §4.3) ----
  const front = mix(float(-1.7), float(1.7), u.polish);
  const edgeNoise = mx_fractal_noise_float(p.mul(2.6), 3, 2, 0.5).mul(0.22);
  const py = p.y.add(edgeNoise);
  const polished = float(1).sub(smoothstep(front.sub(0.05), front.add(0.05), py)).mul(outer);
  const frontGlow = exp(abs(py.sub(front)).mul(-45)).mul(step(0.001, u.polish)).mul(step(u.polish, 0.999)).mul(outer);

  // ---- imperfecciones ----
  const smudge = smoothstep(0.35, 0.75, mx_noise_float(p.mul(vec3(5, 7, 5)))).mul(0.14).mul(u.smudge);
  const sn = mx_noise_float(vec3(p.x.mul(1.3).add(p.y).mul(140), p.z.mul(6), p.y.mul(3)));
  const scratch = float(1).sub(smoothstep(0, 0.05, abs(sn)))
    .mul(smoothstep(0.25, 0.6, mx_noise_float(p.mul(3.1))))
    .mul(0.18).mul(u.scratches);
  const pores = mx_fractal_noise_float(p.mul(38), 3, 2, 0.55);

  // ---- canales ----
  const mineral = mx_fractal_noise_float(p.mul(3), 3, 2, 0.5).mul(0.5).add(0.5);
  const black = mix(vec3(...preset.baseDark), vec3(...preset.baseGraphite), mineral);
  const withGraphite = mix(black, vec3(0.09, 0.09, 0.095), graphiteVein.mul(0.5));
  const rawTone = mix(vec3(0.035, 0.034, 0.033), vec3(0.06, 0.058, 0.055), pores.mul(0.5).add(0.5));
  const outerColor = mix(rawTone, withGraphite, polished);
  const innerColor = mix(vec3(0.045, 0.044, 0.043), vec3(0.08, 0.078, 0.075), pores.mul(0.5).add(0.5));
  const stoneColor = mix(innerColor, outerColor, outer);
  const gold = vec3(...preset.gold);

  const mat = new THREE.MeshPhysicalNodeMaterial();
  mat.colorNode = mix(stoneColor, gold, vein);
  mat.metalnessNode = vein;
  const outerRough = mix(u.rawRoughness.add(pores.mul(0.08)), u.polishedRoughness.add(smudge).add(scratch), polished);
  mat.roughnessNode = clamp(mix(mix(float(preset.innerRoughness), outerRough, outer), float(preset.goldRoughness), vein), 0.04, 1);
  mat.clearcoatNode = polished.mul(float(1).sub(vein.mul(0.5)));
  mat.clearcoatRoughnessNode = float(0.03).add(smudge.mul(0.6)).add(scratch.mul(0.4));
  mat.normalNode = bumpMap(pores.mul(float(1).sub(polished).mul(0.9).add(0.1)).add(scratch.mul(0.3)), float(0.012));

  // grieta: la luz sale de dentro siguiendo las vetas (plan §4.5)
  const crackColor = vec3(...preset.crackColor);
  const crackMask = vein.mul(smoothstep(0.0, 1.0, u.crack.mul(1.4).sub(abs(p.y).mul(0.35))));
  mat.emissiveNode = crackColor.mul(crackMask.mul(u.crackIntensity)).add(vec3(0.9, 0.92, 1).mul(frontGlow.mul(0.35)));

  // crossfade nube → malla: disolución tramada (alpha test)
  const thr = mx_noise_float(p.mul(9)).mul(0.5).add(0.5);
  mat.opacityNode = step(thr, u.reveal.mul(1.02));
  mat.alphaTest = 0.5;

  return { material: mat, uniforms: u, veinNode: vein };
}

