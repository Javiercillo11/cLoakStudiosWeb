// @ts-nocheck — TSL
import * as THREE from 'three/webgpu';
import { cameraPosition, float, instancedBufferAttribute, length, normalize, positionWorld, sin, uv, vec3 } from 'three/tsl';
import { sstep } from '../core/tsl';
import { STARS, celestialMatrix, equatorialVector, localSiderealTime } from '../data/stars';
import { env } from './Atmosphere';
import { MOUNTAIN_LAT, MOUNTAIN_LON, NORTH_OFFSET_DEG, localHour } from './journey';

const NC = Math.cos((NORTH_OFFSET_DEG * Math.PI) / 180), NS = Math.sin((NORTH_OFFSET_DEG * Math.PI) / 180);

const RADIUS = 60000;

/**
 * Cúpula de estrellas: las brillantes están en su posición real (ascensión recta y declinación) y la esfera
 * entera gira con el tiempo sidéreo de la hora del viaje a 46° N. Se funde con la caída del sol.
 */
export class Stars {
  readonly object: THREE.Sprite;
  private m = new THREE.Matrix4();

  constructor() {
    // estrellas débiles de relleno, deterministas (misma semilla siempre)
    let seed = 987654321;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const faint = 2600, n = STARS.length + faint;
    const pos = new Float32Array(n * 3), lum = new Float32Array(n);
    STARS.forEach((s, i) => {
      const v = equatorialVector(s.ra, s.dec);
      pos.set([v[0] * RADIUS, v[1] * RADIUS, v[2] * RADIUS], i * 3);
      lum[i] = Math.pow(10, -0.4 * (s.mag - 1.5));
    });
    for (let i = STARS.length; i < n; i++) {
      const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      pos.set([r * Math.cos(a) * RADIUS, r * Math.sin(a) * RADIUS, z * RADIUS], i * 3);
      const mag = 3.2 + 2.6 * Math.pow(rnd(), 0.6); // muchas más débiles que brillantes
      lum[i] = Math.pow(10, -0.4 * (mag - 1.5));
    }
    const aPos = new THREE.InstancedBufferAttribute(pos, 3), aLum = new THREE.InstancedBufferAttribute(lum, 1);
    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    mat.sizeAttenuation = false;
    const l = instancedBufferAttribute(aLum);
    mat.positionNode = instancedBufferAttribute(aPos);
    // tamaño aparente: las brillantes algo mayores; nunca por debajo de ~1,5 px
    mat.scaleNode = float(0.0026).add(l.sqrt().mul(0.002));
    const d = length(uv().sub(0.5)).mul(2.0);
    const disc = sstep(1.0, 0.0, d).pow(2.2);
    const dir = normalize(positionWorld.sub(cameraPosition));
    // extinción cerca del horizonte y centelleo leve
    const horizon = sstep(0.02, 0.28, dir.y);
    const twinkle = sin(env.time.mul(3.1).add(l.mul(517.0))).mul(0.18).add(0.88);
    mat.colorNode = vec3(0.96, 0.98, 1.0).mul(l).mul(disc).mul(horizon).mul(twinkle).mul(env.stars).mul(2.4);
    mat.opacityNode = float(1.0);
    this.object = new THREE.Sprite(mat);
    this.object.count = n;
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.object.renderOrder = -10;
  }

  /** Gira la esfera celeste a la hora de p y la centra en la cámara. */
  update(p: number, camera: THREE.Camera) {
    this.object.visible = env.stars.value > 0.01;
    if (!this.object.visible) return;
    const r = celestialMatrix(localSiderealTime(localHour(p), MOUNTAIN_LON), MOUNTAIN_LAT);
    const c = camera.position;
    // filas x y z giradas a la orientación de la escena (el norte no es −z)
    this.m.set(
      r[0] * NC - r[6] * NS, r[1] * NC - r[7] * NS, r[2] * NC - r[8] * NS, c.x,
      r[3], r[4], r[5], c.y,
      r[0] * NS + r[6] * NC, r[1] * NS + r[7] * NC, r[2] * NS + r[8] * NC, c.z,
      0, 0, 0, 1,
    );
    this.object.matrix.copy(this.m);
    this.object.matrixWorld.copy(this.m);
  }
}
