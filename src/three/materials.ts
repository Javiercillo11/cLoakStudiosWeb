import { Color, Matrix4, MeshStandardMaterial, Vector2 } from 'three';

export interface SymbolUniforms {
  uColA: { value: Color };
  uColB: { value: Color };
  uSweep: { value: number };
  uSweepI: { value: number };
  uSweepCol: { value: Color };
  uReveal: { value: number };
  uEdgeI: { value: number };
  uDim: { value: number };
  uDir: { value: Vector2 };
  /** Deshace la cuantización de la malla: lleva `position` a unidades de modelo. */
  uObj: { value: Matrix4 };
}

export const createSymbolUniforms = (): SymbolUniforms => ({
  // Rampa del material «Cloak_Degradado» de cloak_logo_robusto.blend (valores lineales).
  uColA: { value: new Color().setRGB(0.55, 0.17, 0.89) }, // abajo
  uColB: { value: new Color().setRGB(0.91, 0.11, 0.85) }, // arriba
  uSweep: { value: -3 },
  uSweepI: { value: 0 },
  uSweepCol: { value: new Color(0xff5cf4) },
  uReveal: { value: 3 },
  uEdgeI: { value: 0 },
  uDim: { value: 1 },
  uDir: { value: new Vector2(0.82, 0.57) },
  uObj: { value: new Matrix4() },
});

/**
 * Material de la C, el mismo del .blend: Principled con metallic 0,5 y roughness 0,25, y el
 * color en rampa lineal de abajo arriba. Encima solo se añaden los efectos de la animación de
 * carga (revelado y barrido de luz), que se calculan en espacio de objeto.
 */
export function createSymbolMaterial(u: SymbolUniforms, simple = false) {
  const mat = new MeshStandardMaterial({ metalness: 0.5, roughness: simple ? 0.4 : 0.25 });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nuniform mat4 uObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = (uObj * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vObj;
        uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uSweepCol;
        uniform float uSweep; uniform float uSweepI; uniform float uReveal; uniform float uEdgeI; uniform float uDim;
        uniform vec2 uDir;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float cAxis = dot(vObj.xy, uDir);
        if (cAxis > uReveal) discard;
        // La C mide 2 unidades de alto: rampa lineal de -1 a 1, como Generated.Z en Blender.
        diffuseColor.rgb = mix(uColA, uColB, clamp(vObj.y * 0.5 + 0.5, 0.0, 1.0));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float cBand = smoothstep(0.42, 0.0, abs(cAxis - uSweep));
        totalEmissiveRadiance += uSweepCol * cBand * cBand * uSweepI;
        float cEdge = smoothstep(0.3, 0.0, uReveal - cAxis);
        totalEmissiveRadiance += uSweepCol * cEdge * uEdgeI;`,
      )
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= uDim;');
  };
  // Clave de caché distinta para que three no comparta programa con materiales sin inyección.
  mat.customProgramCacheKey = () => 'cloak-symbol';
  return mat;
}
