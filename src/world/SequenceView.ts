// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos; la lógica tipada vive fuera de los shaders.
/**
 * Dibuja el fotograma prerrenderizado con la GPU, a pantalla completa, y retoca la masa de nubes:
 * los píxeles de nube (máscara renderizada en Blender: rojo la roca, verde el cielo, negro la nube) se aclaran y sus
 * huecos oscuros pasan a gris perla; el cielo gana nubes procedurales. La nube del mar es estática; la roca no se toca.
 */
import * as THREE from 'three/webgpu';
import { Fn, float, floor, max, mix, mx_noise_float, smoothstep, texture, textureSize, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

/** Aclarado de la nube (0 = como sale de Blender, 1 = blanco): solo nube y cielo, la roca no cambia. */
export const WHITEN = 0.45;
/** Realce del relieve de la nube al aclararla (1 = el contraste local del render, más = más relieve). */
export const RELIEF = 1.5;
/** Filas del perfil de color del cielo (por fotograma). */
const SKY_ROWS = 90;

export class SequenceView {
  private image = new THREE.Texture();
  private mask = new THREE.Texture();
  private quad: THREE.QuadMesh;
  private lastImage: ImageBitmap | null = null;
  private imageW = 0;
  private imageH = 0;
  private lastMask: ImageBitmap | null = null;
  readonly u = {
    time: uniform(0),
    /** escala y desplazamiento del encuadre (cubrir la pantalla, mirada del cursor) */
    scale: uniform(new THREE.Vector2(1, 1)),
    offset: uniform(new THREE.Vector2(0, 0)),
    aspect: uniform(16 / 9),
    fog: uniform(0),
    fogColor: uniform(new THREE.Color(0.949, 0.957, 0.965)),
    hasMask: uniform(0),
    whiten: uniform(WHITEN),
    /** fila del horizonte en la imagen (0 arriba, 1 abajo): donde acaba el cielo de la máscara */
    horizon: uniform(0.3),
    relief: uniform(RELIEF),
    /** cuánto se aclaran los huecos oscuros del mar de nubes (0 = como el render) */
    holes: uniform(1),
    /** oscurecido del fotograma (1 = como el render): el formulario baja la exposición como en tiempo real */
    dim: uniform(1),
  };
  private probe = document.createElement('canvas');
  /** color del cielo del render en cada fila de la imagen: separa a resolución completa el cielo de la roca */
  private skyRow = new THREE.DataTexture(new Uint8Array(SKY_ROWS * 4), 1, SKY_ROWS);
  private rowCanvas = document.createElement('canvas');

  constructor() {
    for (const [t, srgb] of [[this.image, true], [this.mask, false]] as const) {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      // la imagen con mipmaps: sus niveles bajos son la media local que da el relieve de la nube
      t.generateMipmaps = srgb;
      t.minFilter = srgb ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.flipY = false;
    }
    // hasta la primera máscara: un píxel blanco (todo roca: nada se mueve)
    const blank = document.createElement('canvas');
    blank.width = blank.height = 1;
    blank.getContext('2d')!.fillRect(0, 0, 1, 1);
    this.mask.image = blank;
    this.mask.needsUpdate = true;
    const sr = this.skyRow;
    sr.colorSpace = THREE.SRGBColorSpace;
    sr.minFilter = sr.magFilter = THREE.LinearFilter;
    sr.wrapS = sr.wrapT = THREE.ClampToEdgeWrapping;
    sr.needsUpdate = true;
    const u = this.u;
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.depthTest = mat.depthWrite = false;
    // el alfa del fotograma tiene que llegar a seqTarget (un material opaco lo fuerza a 1); sin mezcla
    mat.transparent = true;
    mat.blending = THREE.NoBlending;
    mat.colorNode = Fn(() => {
      // pantalla → imagen (la imagen llega sin voltear: la fila 0 es la de arriba)
      const st = uv().sub(0.5).mul(u.scale).add(0.5).add(u.offset);
      // ¿cuánto de nube hay aquí? 1 en nube abierta, 0 en la roca y su borde
      const m = texture(this.mask, st).level(0);
      const raw = texture(this.image, st).level(0).rgb;
      // la máscara llega a 320×180: en la silueta se decide con el color real del píxel. Cielo es lo que se parece
      // al color del cielo de esa fila; roca, lo oscuro.
      const ref = texture(this.skyRow, vec2(0.5, st.y)).level(0).rgb;
      const isSky = smoothstep(0.16, 0.08, raw.sub(ref).length());
      const rawLum = raw.dot(vec3(0.2126, 0.7152, 0.0722));
      const edge = float(1.0).sub(m.r.mul(2.0).sub(1.0).abs());
      const rock = mix(m.r, smoothstep(0.42, 0.3, rawLum), edge);
      const skyM = smoothstep(0.04, 0.5, m.g).mul(isSky).mul(u.hasMask);
      // cercanía a la roca (máscara dilatada, 8 muestras en dos anillos): junto a la montaña el relieve se apaga
      // poco a poco, así la nube se funde con la roca sin contorno
      const near = m.r.toVar(), blur = m.r.toVar();
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
        for (const rr of [0.012, 0.028]) {
          const t = texture(this.mask, st.add(vec2(ox * rr, oy * rr).mul(vec2(float(1).div(u.aspect), 1)))).level(0).r;
          near.addAssign(t);
          if (rr < 0.02) blur.addAssign(t);
        }
      }
      // roca difuminada (media del centro y el anillo cercano): el aclarado pasa de la nube a la roca en una franja
      // corta y suave, como la nube translúcida del render, en vez de cortar en la silueta de la máscara
      const rockSoft = blur.div(9);
      near.assign(near.div(17).mul(2.0).min(1.0));
      const cloud = smoothstep(0.35, 0.0, rock.add(m.g)).mul(u.hasMask);
      // la nube queda estática: se dibuja el fotograma tal cual (el movimiento lo da el propio render al hacer scroll)
      // Filtrado bilineal ponderado por alfa (4 texels): en los fotogramas de cielo transparente el color bajo los
      // píxeles transparentes es cualquiera (el webp lo rellena a bloques) y no debe teñir la silueta. Con alfa 1 es
      // el bilineal de siempre.
      const size = vec2(textureSize(texture(this.image), 0));
      const tp = st.mul(size).sub(0.5), tb = floor(tp), tf = tp.sub(tb);
      const acc = vec4(0.0).toVar();
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const t = texture(this.image, tb.add(vec2(ox + 0.5, oy + 0.5)).div(size)).level(0);
        const w = (ox ? tf.x : tf.x.oneMinus()).mul(oy ? tf.y : tf.y.oneMinus()).mul(t.a);
        acc.addAssign(vec4(t.rgb.mul(w), w));
      }
      const alpha = acc.a;
      const col = acc.rgb.div(max(alpha, 1e-5)).toVar();
      // relieve: imagen − media local (nivel 4 del mipmap, unos 16 px)
      const m4 = texture(this.image, st).level(4).rgb;
      const fine = col.sub(m4);
      // nubes más claras: se acercan al blanco (como un filtro de pantalla) y pierden algo de color, con el peso
      // continuo de la máscara (sin el margen del movimiento) para que la transición en la silueta sea suave
      // (la roca misma no se aclara: solo la nube, con menos fuerza cuanto más cerca de la roca)
      const soft = float(1.0).sub(smoothstep(0.15, 0.7, rockSoft)).mul(u.hasMask);
      const lum = col.dot(vec3(0.2126, 0.7152, 0.0722));
      // ganancia (como subir la exposición) con hombro suave hacia el blanco: las sombras de la nube bajan en la
      // misma proporción que sube la luz, así el relieve del render se conserva (un filtro de pantalla lo aplanaría)
      const g = mix(col, vec3(lum), 0.4).mul(float(1.0).add(u.whiten.mul(1.3)));
      const over = g.sub(0.72).max(0.0);
      const light = g.sub(over).add(over.div(over.div(0.27).add(1.0)));
      // el aclarado comprime el contraste: se devuelve el relieve con creces (más en la nube abierta)
      // junto a la roca la media del mipmap (16 px) se oscurece con ella: ahí el relieve extra se apaga, en la misma
      // franja que alcanza esa media, para que no aparezca un halo claro
      const detail = fine.mul(float(1.0).sub(smoothstep(0.0, 0.35, near)).mul(cloud));
      const lifted = light.add(detail.mul(u.relief.sub(1.0))).toVar();
      // huecos del mar de nubes: el render los deja casi negros y azul marino; se levantan a un gris perla
      // (curva suave por debajo de ≈ 0,34 lineal) y pierden el azul. El fondo del hueco la máscara lo marca como
      // cielo (se ve el fondo del render a través), así que se decide por «lejos de la roca», no por la nube.
      const lumL = lifted.dot(vec3(0.2126, 0.7152, 0.0722));
      const target = float(0.24).add(lumL.mul(0.45));
      const amt = smoothstep(0.34, 0.06, lumL).mul(float(1.0).sub(smoothstep(0.1, 0.45, rockSoft))).mul(u.holes);
      lifted.assign(mix(lifted, vec3(0.97, 0.985, 1.0).mul(target), amt));
      col.assign(mix(col, lifted, soft));

      // Cielo: el render lo deja plano y gris. Encima, una capa de nubes altas en tiempo real (un techo visto en
      // perspectiva: cuanto más cerca del horizonte, más lejos y más pequeñas), que se funde con una franja de bruma
      // clara en el horizonte para que no haya escalón entre el mar de nubes y el cielo.
      const d = u.horizon.sub(st.y).max(0.0);
      const depth = float(1.0).div(d.add(0.035));
      const sp = vec3(st.x.sub(0.5).mul(u.aspect).mul(depth).mul(0.22).add(u.time.mul(0.012)), depth.mul(0.16).add(u.time.mul(0.004)), u.time.mul(0.015));
      const n1 = mx_noise_float(sp.mul(vec3(0.55, 0.55, 1)));
      const n2 = mx_noise_float(sp.mul(vec3(1.4, 1.4, 1)).add(vec3(3.1, 7.7, 0)));
      const n3 = mx_noise_float(sp.mul(vec3(3.6, 3.6, 1)).add(vec3(-5.3, 2.9, 0)));
      const n = n1.mul(0.6).add(n2.mul(0.3)).add(n3.mul(0.12));
      const masa = smoothstep(-0.3, 0.35, n);
      // vientres grises de nube y bordes iluminados; se apagan hacia el horizonte (bruma) y lejos de él no saturan
      const haze = smoothstep(0.09, 0.0, d);
      const tone = mix(float(1.1), float(0.66), masa).add(smoothstep(0.25, 0.5, n2).mul(0.04));
      // (valores lineales: 0,6 ≈ gris 80 % en pantalla)
      const skyBase = mix(vec3(0.6, 0.598, 0.59), vec3(0.76, 0.76, 0.765), haze);
      const skyCol = mix(skyBase.mul(tone), vec3(0.8, 0.802, 0.806), haze.mul(0.6));
      col.assign(mix(col, skyCol, skyM));
      // color sin premultiplicar y su cobertura: con cielo transparente, el cielo lo pone la escena en tiempo real
      return vec4(mix(col.mul(u.dim), vec3(u.fogColor), u.fog), alpha);
    })();
    this.quad = new THREE.QuadMesh(mat);
  }

  /** Encuadre: la imagen cubre la pantalla con un pequeño margen para la mirada del cursor (dx, dy en fracción). */
  frame(imageAspect: number, screenAspect: number, overscan: number, dx: number, dy: number) {
    // fracción de la imagen visible en cada eje
    const sx = Math.min(1, screenAspect / imageAspect) / overscan, sy = Math.min(1, imageAspect / screenAspect) / overscan;
    this.u.scale.value.set(sx, sy);
    this.u.offset.value.set(dx, dy);
    this.u.aspect.value = imageAspect;
  }

  /** Fila media donde acaba el cielo (canal verde de la máscara); una vez por máscara nueva, sobre 320×180 px. */
  private findHorizon(mask: ImageBitmap) {
    const c = this.probe, w = (c.width = mask.width), h = (c.height = mask.height);
    const cx = c.getContext('2d', { willReadFrequently: true })!;
    cx.drawImage(mask, 0, 0);
    const px = cx.getImageData(0, 0, w, h).data;
    let sum = 0, cols = 0;
    for (let x = 0; x < w; x += 4) {
      let last = -1;
      for (let y = 0; y < h; y++) if (px[(y * w + x) * 4 + 1] > 128) last = y;
      if (last >= 0) { sum += (last + 1) / h; cols++; }
    }
    // sin cielo a la vista: el horizonte queda por encima de la imagen (las nubes del cielo no se ven)
    return cols ? sum / cols : -0.2;
  }

  /** Color medio del cielo por fila (donde la máscara es cielo); las filas sin cielo copian la más cercana. */
  private skyProfile(image: ImageBitmap, mask: ImageBitmap) {
    const W = 64, H = SKY_ROWS, c = this.rowCanvas;
    c.width = W; c.height = H * 2;
    const cx = c.getContext('2d', { willReadFrequently: true })!;
    cx.imageSmoothingQuality = 'medium';
    cx.drawImage(image, 0, 0, W, H);
    cx.drawImage(mask, 0, H, W, H);
    const px = cx.getImageData(0, 0, W, H * 2).data, out = this.skyRow.image.data as Uint8Array;
    const have: boolean[] = [];
    for (let y = 0; y < H; y++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, k = ((y + H) * W + x) * 4;
        if (px[k + 1] > 230 && px[k] < 20) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
      }
      have[y] = n > 0;
      if (n) out.set([r / n, g / n, b / n, 255], y * 4);
    }
    for (let y = 0; y < H; y++) if (!have[y]) {
      let best = -1;
      for (let d = 1; d < H && best < 0; d++) best = have[y - d] ? y - d : have[y + d] ? y + d : -1;
      // sin cielo en todo el fotograma: un color que nada iguala (el cielo no se toca)
      if (best < 0) out.set([255, 0, 255, 255], y * 4); else out.copyWithin(y * 4, best * 4, best * 4 + 4);
    }
    this.skyRow.needsUpdate = true;
  }

  render(renderer: THREE.WebGPURenderer, image: ImageBitmap, mask: ImageBitmap | null, fog: number, time: number, maskFade = 1, target: THREE.RenderTarget | null = null, dim = 1) {
    this.u.dim.value = dim;
    if (image !== this.lastImage) {
      // la textura de la GPU conserva el tamaño con que se creó: con otro tamaño (el formulario es más ancho) se rehace
      // (se guarda el tamaño aparte: un ImageBitmap ya cerrado mide 0)
      if (this.imageW && (this.imageW !== image.width || this.imageH !== image.height)) this.image.dispose();
      this.imageW = image.width; this.imageH = image.height;
      this.image.image = image; this.image.needsUpdate = true; this.lastImage = image;
    }
    if (mask && mask !== this.lastMask) {
      this.mask.image = mask; this.mask.needsUpdate = true; this.lastMask = mask;
      this.u.horizon.value = this.findHorizon(mask);
      this.skyProfile(image, mask);
    }
    this.u.hasMask.value = mask ? maskFade : 0;
    this.u.fog.value = fog;
    this.u.time.value = time;
    // la imagen ya está etalonada: sin tone mapping (solo la conversión a sRGB, que deshace la de la textura)
    const tm = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    renderer.toneMapping = tm;
  }
}
