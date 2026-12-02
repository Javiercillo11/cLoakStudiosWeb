// @ts-nocheck — TSL
import * as THREE from 'three/webgpu';
import { attribute, clamp, float, fwidth, max, min, texture, uniform, uv, vec4 } from 'three/tsl';
import { sstep } from '../core/tsl';
import { asset } from '../core/assets';

interface BmChar { id: number; x: number; y: number; width: number; height: number; xoffset: number; yoffset: number; xadvance: number }
export interface BmFont {
  size: number;
  lineHeight: number;
  base: number;
  scaleW: number;
  scaleH: number;
  chars: Map<number, BmChar>;
  kern: Map<number, number>;
  atlas: THREE.Texture;
}

export async function loadFont(name: string): Promise<BmFont> {
  const [json, atlas] = await Promise.all([
    fetch(asset(`fonts/${name}.json`)).then((r) => r.json()),
    new THREE.TextureLoader().loadAsync(asset(`fonts/${name}.png`)),
  ]);
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = false;
  atlas.flipY = false;
  const chars = new Map<number, BmChar>();
  for (const c of json.chars) chars.set(c.id, c);
  const kern = new Map<number, number>();
  for (const k of json.kernings ?? []) kern.set(k.first * 65536 + k.second, k.amount);
  return { size: json.info.size, lineHeight: json.common.lineHeight, base: json.common.base, scaleW: json.common.scaleW, scaleH: json.common.scaleH, chars, kern, atlas };
}

/**
 * Línea de texto MSDF con capacidad fija: `setText` reescribe los búferes en su sitio, sin crear objetos por frame.
 * Coordenadas en píxeles CSS; el origen es la línea base izquierda del texto.
 * `reveal` (0–1) muestra las letras de una en una; `opacity` funde el conjunto.
 */
export class MsdfText {
  readonly mesh: THREE.Mesh;
  readonly reveal = uniform(1);
  readonly opacity = uniform(1);
  /** Número de letras del texto actual (para la aparición letra a letra). */
  private count = uniform(1);
  private pos: THREE.BufferAttribute;
  private uvs: THREE.BufferAttribute;
  private idx: THREE.BufferAttribute;
  private geo: THREE.BufferGeometry;
  private current = '';
  width = 0;

  constructor(private font: BmFont, private px: number, capacity: number, private tracking = 0) {
    const geo = (this.geo = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 4 * 3), 3);
    this.uvs = new THREE.BufferAttribute(new Float32Array(capacity * 4 * 2), 2);
    this.idx = new THREE.BufferAttribute(new Float32Array(capacity * 4), 1);
    this.pos.setUsage(THREE.DynamicDrawUsage); this.uvs.setUsage(THREE.DynamicDrawUsage); this.idx.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('uv', this.uvs);
    geo.setAttribute('letter', this.idx);
    const index = new Uint16Array(capacity * 6);
    for (let i = 0; i < capacity; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);

    const mat = new THREE.NodeMaterial();
    const s = texture(font.atlas, uv());
    const median = max(min(s.r, s.g), min(max(s.r, s.g), s.b));
    const sd = median.sub(0.5);
    const alpha = clamp(sd.div(max(fwidth(sd), 1e-4)).add(0.5), 0.0, 1.0);
    // letra a letra: la letra i aparece cuando reveal·n la alcanza, con un fundido de una letra de ancho
    const shown = sstep(0.0, 1.0, this.reveal.mul(this.count.add(1.0)).sub(attribute('letter', 'float')));
    mat.fragmentNode = vec4(float(1.0), float(1.0), float(1.0), alpha.mul(shown).mul(this.opacity));
    mat.transparent = true;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.blending = THREE.CustomBlending;
    mat.blendEquation = THREE.MaxEquation; // el HUD solo acumula cobertura
    mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneFactor;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
  }

  setText(text: string) {
    if (text === this.current) return;
    this.current = text;
    const f = this.font, k = this.px / f.size, pos = this.pos.array as Float32Array, uvs = this.uvs.array as Float32Array, idx = this.idx.array as Float32Array;
    const cap = pos.length / 12;
    let x = 0, n = 0, prev = 0, letters = 0;
    for (let i = 0; i < text.length && n < cap; i++) {
      const code = text.charCodeAt(i), c = f.chars.get(code) ?? f.chars.get(63)!;
      x += (f.kern.get(prev * 65536 + code) ?? 0) * k;
      if (c.width > 0 && c.height > 0) {
        const x0 = x + c.xoffset * k, x1 = x0 + c.width * k;
        const y1 = (f.base - c.yoffset) * k, y0 = y1 - c.height * k;
        const u0 = c.x / f.scaleW, u1 = (c.x + c.width) / f.scaleW, v0 = c.y / f.scaleH, v1 = (c.y + c.height) / f.scaleH;
        pos.set([x0, y1, 0, x1, y1, 0, x0, y0, 0, x1, y0, 0], n * 12);
        uvs.set([u0, v0, u1, v0, u0, v1, u1, v1], n * 8);
        idx.fill(letters, n * 4, n * 4 + 4);
        n++;
      }
      letters++;
      x += (c.xadvance + this.tracking) * k;
      prev = code;
    }
    this.width = x;
    this.count.value = Math.max(1, letters);
    this.pos.needsUpdate = this.uvs.needsUpdate = this.idx.needsUpdate = true;
    this.geo.setDrawRange(0, n * 6);
  }
}
