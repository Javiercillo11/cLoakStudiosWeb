import * as THREE from 'three/webgpu';
import { positionLocal, reflector, uniform, vec3, float, mix, smoothstep, positionWorld, length } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createStoneMaterial } from '../materials/MonolithMaterial';
import { marble } from '../materials/presets/marble';
import type { Story } from '../core/Timeline';
import type { QualityProfile } from '../core/Quality';

/** Dimensiones del monolito (unidades de escena ≈ metros). */
export const MONOLITH = { w: 1.1, h: 2.6, d: 0.35 };

/**
 * Planos 5–9: monolito, pulido, macro con linterna del cursor, suelo
 * reflectante con giro por arrastre, grieta.
 * PLACEHOLDER de geometría: caja con bisel real; el modelo final (microchaflanes
 * irregulares, LOD) llegará como GLB desde Blender.
 */
export class Monolith {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly stone;
  readonly keyLight: THREE.DirectionalLight;
  readonly flashlight: THREE.PointLight;
  private readonly floor: THREE.Mesh;
  private readonly floorFade = uniform(0);
  private readonly cursorTarget = new THREE.Vector3();
  private dragVelocity = 0;
  private dragAngle = 0;
  private dragging = false;
  private lastX = 0;

  constructor(quality: QualityProfile) {
    const geo = new RoundedBoxGeometry(MONOLITH.w, MONOLITH.h, MONOLITH.d, 4, 0.014);
    this.stone = createStoneMaterial(marble, positionLocal);
    this.mesh = new THREE.Mesh(geo, this.stone.material);
    this.group.add(this.mesh);

    // luz rasante del plano 6 (plan §4.1.4)
    this.keyLight = new THREE.DirectionalLight(0xfff6ee, 0);
    this.keyLight.position.set(-4, 0.4, 1.2);
    this.group.add(this.keyLight);

    // linterna del cursor (plan §4.4)
    this.flashlight = new THREE.PointLight(0xffffff, 0, 3, 2);
    this.flashlight.position.set(0, 0.3, 0.6);
    this.group.add(this.flashlight);

    // suelo reflectante (plan §4.7): reflexión planar a resolución reducida
    const reflection = reflector({ resolutionScale: quality.floorResolution });
    reflection.target.rotateX(-Math.PI / 2);
    reflection.target.position.y = -MONOLITH.h / 2 - 0.55;
    this.group.add(reflection.target);
    const floorMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const dist = length(positionWorld.xz);
    const falloff = float(1).sub(smoothstep(0.5, 3.2, dist));
    floorMat.colorNode = mix(vec3(0.0), reflection.rgb.mul(0.55), falloff);
    floorMat.opacityNode = falloff.mul(this.floorFade);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = reflection.target.position.y;
    this.group.add(this.floor);

    this.bindDrag();
  }

  private bindDrag() {
    addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
    });
    addEventListener('pointerup', () => (this.dragging = false));
    addEventListener('pointercancel', () => (this.dragging = false));
    addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = (e.clientX - this.lastX) / innerWidth;
      this.lastX = e.clientX;
      this.dragVelocity += dx * 9;
    });
  }

  /** Punto del cursor proyectado sobre la cara frontal (para la linterna). */
  setCursorWorld(v: THREE.Vector3) {
    this.cursorTarget.copy(v);
  }

  update(s: Story, dt: number, wheelActive: boolean) {
    const u = this.stone.uniforms;
    u.reveal.value = s.monolithReveal;
    u.polish.value = s.polish;
    u.crack.value = s.crack;
    this.mesh.visible = s.monolithReveal > 0.001;

    // rotación determinista por progreso + giro por arrastre en el plano 8
    const base = 0.32 * Math.sin(s.progress * 9.0) * (1 - s.macro);
    if (s.floor > 0.01 && !wheelActive) {
      this.dragAngle += this.dragVelocity * dt;
    }
    this.dragVelocity *= Math.exp(-dt * 3.5); // inercia
    // muelle de retorno a la orientación de la timeline al volver a hacer scroll
    const spring = wheelActive || s.floor < 0.01 ? 6 : 0.4;
    this.dragAngle += (0 - this.dragAngle) * (1 - Math.exp(-dt * spring));
    this.mesh.rotation.y = base + this.dragAngle;

    // luz: rasante en el pulido, se mantiene suave después
    this.keyLight.intensity = 3.2 * Math.max(0, Math.min(1, s.polish * 4)) * (1 - s.polish * 0.6) + s.macro * 0.4;
    // linterna con inercia
    this.flashlight.intensity = s.macro * 1.6;
    const k = 1 - Math.exp(-dt * 4);
    this.flashlight.position.lerp(this.cursorTarget, k);

    this.floorFade.value = s.floor;
    this.floor.visible = s.floor > 0.001;
  }
}
