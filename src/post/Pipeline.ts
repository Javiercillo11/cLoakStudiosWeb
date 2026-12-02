import * as THREE from 'three/webgpu';
import { pass, mrt, output, emissive, uniform, vec2, vec3, vec4, float, screenUV, length, smoothstep, mix, renderOutput, rand, time, fract, Fn } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { chromaticAberration } from 'three/addons/tsl/display/ChromaticAberrationNode.js';
import type { QualityProfile } from '../core/Quality';

/**
 * Cadena de post-procesado (plan §4.9):
 * MRT (color + emisión) → bloom selectivo de lo emisivo → DOF (plano 7) →
 * aberración cromática (solo fractura) → AgX → grano animado + viñeta.
 */
export function createPipeline(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, q: QualityProfile) {
  const u = {
    bloomStrength: uniform(0.9),
    focus: uniform(1.2),
    focalLength: uniform(0.35),
    bokeh: uniform(0),
    chromatic: uniform(0),
    grain: uniform(0.045),
    vignette: uniform(0.35),
  };

  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({ output, emissive: vec4(emissive, 1) }));
  const color = scenePass.getTextureNode('output');
  const emis = scenePass.getTextureNode('emissive');

  let c: any = color; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (q.bloom) {
    const b = bloom(emis, 1, 0.45, 0.0);
    b.strength = u.bloomStrength;
    c = c.add(b);
  }
  if (q.dof) {
    const blurred: any = dof(c, scenePass.getViewZNode(), u.focus, u.focalLength, u.bokeh);
    c = mix(c, blurred, smoothstep(0.0, 0.05, u.bokeh));
  }
  c = chromaticAberration(c, u.chromatic, vec2(0.5, 0.5), float(1.1));

  const finalNode = Fn(() => {
    const mapped = renderOutput(c, THREE.AgXToneMapping, THREE.SRGBColorSpace);
    const n = rand(screenUV.add(fract(time.mul(0.731)))).sub(0.5).mul(u.grain);
    const v = smoothstep(0.95, 0.25, length(screenUV.sub(0.5)).mul(1.15));
    const vig = mix(float(1).sub(u.vignette), float(1), v);
    return vec4(mapped.rgb.mul(vig).add(vec3(n)), 1);
  })();

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = finalNode;
  return { pipeline, uniforms: u };
}
