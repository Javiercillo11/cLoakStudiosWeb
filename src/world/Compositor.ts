// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos; la lógica tipada vive fuera de los shaders.
import * as THREE from 'three/webgpu';
import {
  Fn, dot, exp, float, fract, getViewPosition, length, max, min, mix, normalize, renderOutput, screenCoordinate, sin,
  texture, textureSize, uniform, uv, vec2, vec3, vec4, floor, abs, pow, clamp, convertToTexture, sRGBTransferOETF,
} from 'three/tsl';
import { sstep } from '../core/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { env, hazeColor, skyColor } from './Atmosphere';
import { OBSERVER, RAYLEIGH } from './SkyModel';
import { params } from '../core/params';
import type { Clouds } from './Clouds';

type N = any;

/**
 * Compositor final a resolución completa:
 * escena + cielo → perspectiva aérea → nubes (reescalado con profundidad) → niebla del bucle → exposición →
 * AgX → viñeta y grano. Todo en un solo pase para que el coste sea fijo.
 */
export class Compositor {
  readonly pipeline: THREE.RenderPipeline;
  readonly sceneTarget: THREE.RenderTarget;
  /** Fotograma prerrenderizado (SequenceView) sobre el que se dibujan las nubes en tiempo real (`renderOverlay`). */
  readonly seqTarget: THREE.RenderTarget;
  private cloudNode: N;
  private grade: Record<'rayleigh' | 'split' | 'saturation' | 'contrast', [number, number]> | null = null;
  bloomNode: N;
  readonly u = {
    projInv: uniform(new THREE.Matrix4()),
    camWorld: uniform(new THREE.Matrix4()),
    camPos: uniform(new THREE.Vector3()),
    exposure: uniform(1),
    grain: uniform(0.02),
    /** Punto blanco del etalonaje: AgX nunca llega a 1, así que el blanco de la nieve se estira hasta aquí. */
    white: uniform(0.915),
    /** Contraste del etalonaje (potencia sobre la imagen ya en pantalla). */
    contrast: uniform(1.06),
    /** Saturación del etalonaje: naturalista pero contenida. */
    saturation: uniform(0.82),
    /** Fuerza del reparto frío/cálido (0 = sin tinte). */
    split: uniform(1),
    /** Peso de la dispersión de Rayleigh en la perspectiva aérea (1 = aire real). */
    rayleigh: uniform(1.6),
    vignette: uniform(0.16),
    seed: uniform(0),
    /** 0 normal · 1 solo nubes · 2 transmitancia · 3 profundidad */
    view: uniform(0),
    /** Color del texto del HUD: tinta de día, nieve de noche. */
    hudColor: uniform(new THREE.Color(0x252a32)),
    /** Velo de bruma tras la frase (0–1) y su centro en uv. */
    hudVeil: uniform(0),
    hudVeilCenter: uniform(new THREE.Vector2(0.14, 0.86)),
    /** Posición del sol en pantalla (uv) y su fuerza como destello de lente (0 si está fuera o es de noche). */
    sunUv: uniform(new THREE.Vector2(0.5, 0.5)),
    flare: uniform(0),
    aspect: uniform(1),
    /**
     * 1: sobre el fotograma prerrenderizado de seqTarget. Donde el fotograma tiene relieve se ve el render con la
     * bruma y las nubes en tiempo real delante; donde es transparente (el cielo), la escena en tiempo real entera.
     */
    overlay: uniform(0),
    /** peso del tiempo real sobre el fotograma (0–1): el final de la ladera funde su cielo con el de la escena */
    rt: uniform(1),
    /** 1: el fotograma es opaco (lleva su cielo): el cielo en tiempo real va donde la escena ve cielo, con peso rt */
    seqOpaque: uniform(0),
    /** espesor de la bruma en tiempo real sobre el relieve del render (0 = ninguna, 1 = la de la escena) */
    seqHaze: uniform(1),
    /** 1: el fotograma se etalona aquí como la escena (saturación y contraste): los tramos sin cielo propio */
    seqGrade: uniform(0),
  };

  constructor(private renderer: THREE.WebGPURenderer, private clouds: Clouds, hudTexture: THREE.Texture) {
    this.sceneTarget = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: true, samples: 0 });
    this.sceneTarget.depthTexture = new THREE.DepthTexture(4, 4);
    this.sceneTarget.depthTexture.type = THREE.FloatType;
    this.sceneTarget.texture.minFilter = this.sceneTarget.texture.magFilter = THREE.LinearFilter;
    this.seqTarget = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false });
    const seqNode = texture(this.seqTarget.texture);

    const u = this.u;
    if (params.arctic) { u.saturation.value = 0; u.rayleigh.value = 0; u.split.value = 0; u.contrast.value = 1.12; }
    // cielo cubierto: sin la bruma azul de Rayleigh ni el tinte frío de las sombras; el color que queda es el del sol
    if (params.overcast) { u.rayleigh.value = 0; u.split.value = 0; u.saturation.value = 0.7; u.contrast.value = 1.1; }
    // etalonaje del cielo cubierto y el de main, Arctic White (valle y fondo, env.clear): se mezclan en cada frame (draw)
    this.grade = params.overcast ? { rayleigh: [0, 0], split: [0, 0], saturation: [0.7, 0], contrast: [1.1, 1.12] } : null;
    const sceneNode = texture(this.sceneTarget.texture);
    const depthNode = texture(this.sceneTarget.depthTexture);
    this.cloudNode = texture(clouds.texture);
    const cloudNode = this.cloudNode;
    const hudNode = texture(hudTexture);

    const hdr = Fn(() => {
      const uvN = uv();
      const depth = depthNode.sample(uvN).r;
      const viewPos = getViewPosition(uvN, depth, u.projInv);
      const isSky = depth.greaterThanEqual(0.999999);
      const dist = isSky.select(float(60000.0), length(viewPos));
      const rd = normalize(u.camWorld.mul(vec4(normalize(viewPos), 0.0)).xyz);

      // escena con perspectiva aérea: lo lejano se funde con el cielo y pierde contraste
      const scene = sceneNode.sample(uvN).rgb;
      const camY = u.camPos.y;
      // bruma más densa abajo: integral analítica de una atmósfera exponencial
      const hScale = float(1800.0);
      const dy = rd.y.mul(dist);
      const k = abs(dy).lessThan(1.0).select(float(1.0), float(1.0).sub(exp(dy.div(hScale).negate())).div(dy.div(hScale)));
      const optical = env.haze.mul(dist).mul(exp(camY.div(hScale).negate())).mul(k).mul(2.4);
      // Rayleigh (azul, por canal) más la bruma de Mie (gris): lo lejano pierde contraste y vira al color del cielo
      const kR = abs(dy).lessThan(1.0).select(float(1.0), float(1.0).sub(exp(dy.div(8000.0).negate())).div(dy.div(8000.0)));
      const tauR = vec3(RAYLEIGH[0], RAYLEIGH[1], RAYLEIGH[2]).mul(dist).mul(exp(camY.add(OBSERVER - 1000).div(-8000.0))).mul(kR).mul(u.rayleigh);
      const fogT = exp(tauR.add(optical).negate());
      const aerial = mix(hazeColor(rd), scene, fogT);
      // en el cielo se suma lo que la escena dibuja sin profundidad (estrellas)
      const col = isSky.select(skyColor(rd).add(scene), aerial).toVar();

      // nubes: 4 muestras vecinas del pase reducido, ponderadas por parecido de profundidad
      const size = vec2(textureSize(cloudNode));
      const px = uvN.mul(size).sub(0.5);
      const base = floor(px.add(0.5)), f = px.sub(base); // texel más cercano y desplazamiento en [-0,5, 0,5]
      const acc = vec4(0.0).toVar(), wsum = float(0.0).toVar();
      const refDist = isSky.select(float(60000.0), length(viewPos));
      // 3×3 con pesos de tienda: además de reescalar, promedia el ruido residual del jitter
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const c = clamp(cloudNode.sample(base.add(vec2(ox + 0.5, oy + 0.5)).div(size)), vec4(0.0), vec4(64.0, 64.0, 60000.0, 1.0));
        const bw = max(float(1.5).sub(abs(f.x.sub(ox))), 0.0).mul(max(float(1.5).sub(abs(f.y.sub(oy))), 0.0));
        const dw = float(1.0).div(abs(c.b.sub(refDist)).div(refDist.mul(0.04).add(1.0)).add(1.0).pow(4.0));
        // suelo de peso: si ninguna muestra coincide en profundidad (árbol fino ante fondo lejano) se usa el promedio
        // una nube opaca tapa lo que hay detrás: ahí los saltos de profundidad de la escena no deben romper el filtrado.
        // Pero solo si la muestra no ve más lejos que este píxel: si ve más lejos, su nube puede estar detrás de la
        // roca (la cima contra el mar de nubes) y mezclarla deja un halo de bloques en el contorno.
        const deeper = sstep(1.05, 1.25, c.b.div(refDist));
        const w = bw.mul(mix(float(1.0), dw, max(sstep(0.05, 0.6, c.a), deeper)).add(0.002));
        acc.addAssign(c.mul(w)); wsum.addAssign(w);
      }
      const cloud = acc.div(max(wsum, 1e-9));
      const sunLight = env.keyColor.mul(env.keyIntensity).mul(0.5);
      // dentro de la nube la luz del cielo y la que sube de la nieve llegan de todas partes
      const ambLight = env.skyIrr.add(env.groundBounce.mul(0.6)).mul(1.15);
      const cloudCol = sunLight.mul(cloud.r).add(ambLight.mul(cloud.g));
      // los rayos solares restan luz en las columnas de sombra: nunca por debajo de cero
      col.assign(max(col.mul(cloud.a).add(cloudCol), vec3(0.0)));
      // Sobre un fotograma prerrenderizado: donde tiene relieve, aquí solo queda lo que va delante de él (bruma y
      // nubes); su cobertura va en alfa y la mezcla con el fotograma se hace ya en pantalla (finish). La distancia de
      // la bruma es la más corta de un entorno de 3 px: en la silueta, donde la escena ve cielo pero el render roca,
      // la roca no se blanquea.
      const seqA = seqNode.sample(uvN).a;
      const nearDist = dist.toVar();
      const px3 = vec2(3.0).div(vec2(textureSize(depthNode)));
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const o = uvN.add(px3.mul(vec2(ox, oy)));
        const dd = depthNode.sample(o).r;
        nearDist.assign(min(nearDist, dd.greaterThanEqual(0.999999).select(float(60000.0), length(getViewPosition(o, dd, u.projInv)))));
      }
      const hazeK = float(1.0).sub(exp(fogT.dot(vec3(1 / 3)).max(1e-6).log().mul(nearDist.div(max(dist, 1.0))))).clamp(0.0, 1.0);
      // transmitancia de la bruma hasta la roca del render (escalada a su distancia) y la de bruma más nube
      const hazeT = pow(float(1.0).sub(hazeK).max(1e-6), u.seqHaze);
      const T = mix(float(1.0), hazeT.mul(cloud.a), u.rt);
      const L = hazeColor(rd).mul(float(1.0).sub(hazeT)).mul(cloud.a).add(cloudCol).mul(u.rt);
      const A = float(1.0).sub(T).clamp(0.0, 1.0);
      // peso del render en este píxel: su alfa y, si es opaco, su cielo se va donde la escena ve cielo
      const eff = seqA.mul(mix(float(1.0), float(1.0).sub(u.rt), isSky.select(1.0, 0.0).mul(u.seqOpaque))).mul(u.overlay);
      col.assign(mix(col, L.div(max(A, 0.02)), eff));

      // niebla del bucle: cubre la imagen por completo en p = 0 y p = 1
      const ov = env.fogOverride;
      const near = float(1.0).sub(exp(dist.mul(ov.mul(ov)).mul(-0.012)));
      const cover = max(near.mul(sstep(0.0, 0.25, ov)), sstep(0.55, 1.0, ov));
      col.assign(mix(col, env.fogColor, cover));

      // velo tras el texto: un jirón de bruma en la esquina garantiza el contraste de la frase
      const vd = uvN.sub(u.hudVeilCenter).mul(vec2(1.9, 4.2));
      const veil = sstep(1.0, 0.0, dot(vd, vd)).mul(u.hudVeil);
      col.assign(mix(col, mix(hazeColor(rd), env.fogColor, 0.5), veil.mul(0.62)));

      const view = u.view;
      col.assign(view.equal(1.0).select(vec3(cloud.r, cloud.g, cloud.a), col));
      col.assign(view.equal(2.0).select(vec3(cloud.a), col));
      col.assign(view.equal(3.0).select(vec3(dist.div(20000.0)), col));
      col.assign(view.equal(4.0).select(vec3(isSky.select(1.0, 0.0)), col));

      // destello de lente muy discreto al alba: un par de reflejos fantasma sobre el eje sol–centro
      const sunVis = cloudNode.sample(u.sunUv).a.mul(depthNode.sample(u.sunUv).r.greaterThanEqual(0.999999).select(1.0, 0.0)).mul(u.flare);
      const axis = vec2(0.5).sub(u.sunUv);
      const ghost = (k: number, size: number, gain: number) => {
        const dv = uvN.sub(u.sunUv.add(axis.mul(k))).mul(vec2(u.aspect, 1.0));
        return sstep(size, size * 0.55, length(dv)).mul(sstep(size * 0.2, size * 0.8, length(dv)).mul(0.6).add(0.4)).mul(gain);
      };
      const flare = ghost(1.45, 0.05, 0.05).add(ghost(1.9, 0.11, 0.028)).add(ghost(0.62, 0.022, 0.06));
      col.addAssign(env.keyColor.mul(flare).mul(sunVis));
      // ?view=depth sobre un fotograma: la profundidad de la escena a medias con él (para comprobar el encaje)
      return vec4(col, mix(float(1.0), view.equal(3.0).select(float(0.5), view.equal(4.0).select(float(1.0), A)), eff));
    });

    // el compuesto HDR se guarda en una textura: de ahí salen el bloom y la imagen final
    const hdrTex = convertToTexture(hdr());
    // bloom solo en lo que supera con mucho a la nieve: disco solar, luces del pueblo y destellos
    this.bloomNode = bloom(hdrTex, 0.42, 0.55, 3.4);

    const main = Fn(() => {
      const uvN = uv();
      const col = hdrTex.sample(uvN).rgb.add(this.bloomNode.rgb);

      // exposición + AgX + sRGB
      const agx = renderOutput(vec4(col.mul(u.exposure), 1.0), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb;
      // etalonaje Arctic White: niveles hasta el blanco con hombro suave (sin recorte duro) y algo de contraste
      const lv = agx.div(u.white);
      const knee = float(0.9);
      const soft = knee.add(float(1.0).sub(knee).mul(lv.sub(knee).div(float(1.0).sub(knee)).tanh()));
      const leveled = mix(lv, soft, sstep(knee.sub(0.001), knee, lv));
      const graded = pow(max(leveled, vec3(0.0)), vec3(u.contrast));
      // saturación contenida y un leve reparto frío/cálido: sombras hacia el azul, altas luces templadas
      const luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      const sat = mix(vec3(luma), graded, u.saturation);
      // …y neutro en el blanco puro: la niebla del bucle tiene que casar con el blanco de la portada
      const tint = mix(mix(vec3(0.97, 1.0, 1.045), vec3(1.02, 1.0, 0.975), sstep(0.15, 0.8, luma)), vec3(1.0), sstep(0.8, 0.94, luma));
      const display = sat.mul(mix(vec3(1.0), tint, u.split)).toVar();

      // Dentro del bucle la niebla acaba siendo exactamente el blanco de la portada (#f2f4f6), sea cual sea la luz
      // y el etalonaje: el salto de p = 1 a p = 0 y la entrada desde la página no pueden notarse.
      display.assign(mix(display, vec3(0.949, 0.957, 0.965), sstep(0.85, 1.0, env.fogOverride)));

      // HUD: el texto entra antes de la viñeta y el grano para integrarse en la imagen
      display.assign(mix(display, u.hudColor, hudNode.sample(uvN).a));

      return vec4(display, 1.0);
    });

    // antialiasing sobre la imagen ya en pantalla; la viñeta y el grano van después para que no los suavice
    const aa = fxaa(convertToTexture(main()));
    const finish = Fn(() => {
      const uvN = uv();
      const display = aa.rgb.toVar();
      // nubes en tiempo real sobre el fotograma prerrenderizado (que ya trae su etalonaje, viñeta y niebla)
      const seqRaw = sRGBTransferOETF(seqNode.sample(uvN).rgb.max(0.0));
      // los tramos transparentes salen de Blender con su color: aquí reciben el mismo etalonaje que la escena
      const seqC = pow(seqRaw, vec3(mix(float(1.0), u.contrast, u.seqGrade)));
      const seq = mix(vec3(dot(seqC, vec3(0.2126, 0.7152, 0.0722))), seqC, mix(float(1.0), u.saturation, u.seqGrade));
      display.assign(mix(display, mix(seq, display, hdrTex.sample(uvN).a), u.overlay));
      const own = float(1.0).sub(u.overlay);
      // viñeta ligera
      const c = uvN.sub(0.5);
      display.mulAssign(float(1.0).sub(dot(c, c).mul(u.vignette).mul(2.0).mul(own)));
      // grano de película sutil, en espacio de pantalla
      const n = fract(sin(dot(screenCoordinate.xy.add(u.seed.mul(vec2(37.0, 17.0))), vec2(12.9898, 78.233))).mul(43758.5453));
      const n2 = fract(sin(dot(screenCoordinate.xy.add(u.seed.mul(vec2(11.0, 53.0))), vec2(39.3468, 11.135))).mul(24634.6345));
      // en las escenas oscuras el mismo grano pesa más: se atenúa de noche
      display.addAssign(n.add(n2).sub(1.0).mul(u.grain).mul(mix(float(0.55), float(1.0), env.day)).mul(own));
      return vec4(display, 1.0);
    });

    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = finish();
  }

  setSize(w: number, h: number) {
    this.sceneTarget.setSize(w, h);
    this.seqTarget.setSize(w, h);
  }

  /**
   * Nubes en tiempo real sobre el fotograma prerrenderizado que hay en seqTarget. La escena se dibuja igual (su
   * profundidad sitúa las nubes delante o detrás de la montaña), pero de ella solo se ven las nubes. `camera` tiene
   * que encuadrar como el fotograma.
   */
  renderOverlay(scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: number, rt = 1, opaque = false) {
    this.u.overlay.value = 1;
    this.u.rt.value = rt;
    this.u.seqOpaque.value = opaque ? 1 : 0;
    this.u.seqGrade.value = opaque ? 0 : 1;
    this.draw(scene, camera, frame);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: number) {
    this.u.overlay.value = 0;
    this.draw(scene, camera, frame);
  }

  private draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera, frame: number) {
    const r = this.renderer, u = this.u;
    if (this.grade) for (const [k, [a, b]] of Object.entries(this.grade)) u[k as keyof typeof this.grade].value = a + (b - a) * env.clear.value;
    u.projInv.value.copy(camera.projectionMatrixInverse);
    u.camWorld.value.copy(camera.matrixWorld);
    u.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    u.seed.value = frame % 251;
    r.setRenderTarget(this.sceneTarget);
    r.render(scene, camera);
    r.setRenderTarget(null);
    this.clouds.render(r, camera, this.sceneTarget.depthTexture!);
    this.cloudNode.value = this.clouds.texture;
    this.pipeline.render();
  }
}
