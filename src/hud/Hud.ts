import * as THREE from 'three/webgpu';
import { STATIONS, altitude, stationState } from '../world/journey';
import { loadFont, MsdfText } from './MsdfText';

/** Altitud con separador de miles español: 2.431 m */
export function formatAltitude(m: number) {
  const v = Math.round(m);
  return (v >= 1000 ? `${Math.floor(v / 1000)}.${String(v % 1000).padStart(3, '0')}` : String(v)) + ' m';
}

/**
 * HUD en WebGL: altímetro continuo (indicador de progreso) y frase de la estación, letra a letra ligada a p.
 * Se dibuja en un objetivo propio (solo cobertura) que el compositor mezcla antes del grano y la viñeta,
 * para que el texto pertenezca a la imagen. El mismo texto existe en HTML real para lectores de pantalla.
 */
export class Hud {
  readonly target: THREE.RenderTarget;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private altimeter: MsdfText;
  private phrases: MsdfText[] = [];
  private margin = 32;
  visible = true;
  /** Opacidad de la frase visible (para el velo de bruma del compositor). */
  phraseOpacity = 0;

  static async create() {
    const [sans, mono] = await Promise.all([loadFont('Inter-Light'), loadFont('JetBrainsMono-Regular')]);
    return new Hud(sans, mono);
  }

  private constructor(sans: Awaited<ReturnType<typeof loadFont>>, mono: Awaited<ReturnType<typeof loadFont>>) {
    this.target = new THREE.RenderTarget(4, 4, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.LinearFilter;
    this.target.texture.generateMipmaps = false;
    this.altimeter = new MsdfText(mono, 12.5, 12, 1.5);
    this.altimeter.opacity.value = 0.62;
    this.scene.add(this.altimeter.mesh);
    // una malla por frase, ya construida: cambiar de estación no crea nada
    for (const s of STATIONS) {
      const t = new MsdfText(sans, 18, s.phrase.length + 2, 0.4);
      t.setText(s.phrase);
      t.opacity.value = 0;
      t.mesh.visible = false;
      this.phrases.push(t);
      this.scene.add(t.mesh);
    }
  }

  setSize(cssW: number, cssH: number, pixelRatio: number) {
    this.target.setSize(Math.round(cssW * pixelRatio), Math.round(cssH * pixelRatio));
    this.camera.right = cssW; this.camera.top = cssH;
    this.camera.updateProjectionMatrix();
    this.margin = cssW < 640 ? 20 : 32;
    // de abajo arriba: contacto (HTML), frase y altímetro
    const base = cssW < 640 ? 150 : 112;
    this.altimeter.mesh.position.set(this.margin, base, 0);
    for (const t of this.phrases) {
      // en pantallas estrechas la frase se reduce para caber en una línea
      const scale = Math.min(1, (cssW - this.margin * 2) / Math.max(1, t.width));
      t.mesh.scale.setScalar(scale);
      t.mesh.position.set(this.margin, base - 30, 0);
    }
  }

  update(p: number) {
    this.altimeter.setText(formatAltitude(altitude(p)));
    const st = stationState(p);
    this.phraseOpacity = st.index >= 0 ? st.opacity * Math.min(1, st.reveal * 3) : 0;
    for (let i = 0; i < this.phrases.length; i++) {
      const t = this.phrases[i], on = i === st.index;
      t.mesh.visible = on;
      if (on) { t.reveal.value = st.reveal; t.opacity.value = st.opacity * 0.94; }
    }
  }

  render(renderer: THREE.WebGPURenderer) {
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    if (this.visible) renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }
}
