import * as THREE from 'three/webgpu';
import { fetchBytes } from '../core/assets';

/** Texturas de ruido compartidas por nubes, montaña y sonda de CPU. Mismos datos, misma semilla. */
export interface NoiseSet {
  shape: THREE.Data3DTexture;
  detail: THREE.Data3DTexture;
  blue: THREE.DataTexture;
  /** Datos crudos de la forma (R8) para muestrear en CPU, y su lado (128 o 64). */
  shapeData: Uint8Array;
  shapeSize: number;
}

function tex3(data: Uint8Array, n: number) {
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** @param small usa la forma de 64³ (móvil): seis veces menos descarga, misma semilla */
export async function loadNoise(small = false): Promise<NoiseSet> {
  const size = small ? 64 : 128;
  const [shape, detail, blue] = await Promise.all([fetchBytes(`noise/shape${size}.bin`), fetchBytes('noise/detail32.bin'), fetchBytes('noise/blue64.bin')]);
  const blueTex = new THREE.DataTexture(blue, 64, 64, THREE.RedFormat, THREE.UnsignedByteType);
  blueTex.minFilter = blueTex.magFilter = THREE.NearestFilter;
  blueTex.wrapS = blueTex.wrapT = THREE.RepeatWrapping;
  blueTex.needsUpdate = true;
  return { shape: tex3(shape, size), detail: tex3(detail, 32), blue: blueTex, shapeData: shape, shapeSize: size };
}
