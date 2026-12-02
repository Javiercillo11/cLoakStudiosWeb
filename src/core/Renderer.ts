import * as THREE from 'three/webgpu';

export type Backend = 'webgpu' | 'webgl2';

/** WebGPURenderer con fallback automático a WebGL 2. El tone mapping AgX se aplica en el compositor final. */
export async function createRenderer(canvas: HTMLCanvasElement, forceWebGL = false) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(0xf2f4f6));
  await renderer.init();
  const backend: Backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  return { renderer, backend };
}
