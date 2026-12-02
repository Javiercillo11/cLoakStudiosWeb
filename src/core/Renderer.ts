import * as THREE from 'three/webgpu';

/** WebGPURenderer con fallback automático a WebGL 2, AgX y salida sRGB (plan §1, §4.1). */
export async function createRenderer(canvas: HTMLCanvasElement, forceWebGL = false) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(0x050505));
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
  return { renderer, backend };
}
