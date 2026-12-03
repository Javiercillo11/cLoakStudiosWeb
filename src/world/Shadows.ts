// @ts-nocheck — TSL
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, clamp, dot, float, int, max, min, mix, normalWorld, positionWorld, pow, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { sstep } from '../core/tsl';
import { env } from './Atmosphere';
import { CLOUD_SHADOW_SPAN, HIGH_BASE, HIGH_TOP, SEA_BASE, SEA_TOP } from './Clouds';
import type { Terrain } from './Terrain';

/** Alcance de la sombra del relieve (m): con el sol a 14° una cima de 2.800 m sombrea hasta 11 km. */
const REACH = 12000;
const REF = 1500;
/** ?noshadow apaga la sombra del relieve (depuración). */
const DEBUG_OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('noshadow');

/**
 * Sombra del relieve como mapa de alturas de sombra.
 * Para cada punto en planta se guarda la altura del borde de la sombra (R) y a qué distancia está la cresta que
 * la proyecta (G). Un punto a la altura y está al sol si y > R. Sirve igual para
 * la superficie, para las nubes y para la bruma: el volumen de sombra de la montaña sale de una sola lectura.
 * Solo depende de la dirección del sol, así que se recalcula cuando el sol se mueve, no en cada píxel.
 * Dos mapas: la zona central (celdas de ~10 m) y el terreno completo (47 m).
 */
export class TerrainShadow {
  readonly hero: THREE.RenderTarget;
  readonly full: THREE.RenderTarget;
  private heroQuad: THREE.QuadMesh;
  private fullQuad: THREE.QuadMesh;
  private dir = uniform(new THREE.Vector2(1, 0));
  private tanEl = uniform(0.5);
  readonly last = new THREE.Vector3();
  /** Número de veces que se han rehecho los mapas (diagnóstico). */
  updates = 0;
  private lastReady = -1;
  private frame = 0;
  /** Cada cuántos frames, como mucho, se rehace mientras el sol se mueve. */
  every = 2;
  readonly heroSpan: number;

  constructor(private terrain: Terrain, heroSize: number, private steps: number) {
    const half = terrain.half, extent = terrain.meta.extent;
    const heroSpan = (this.heroSpan = (terrain.meta as any).heroSpan ?? 10000), heroHalf = heroSpan / 2;
    const mk = (n: number) => {
      const rt = new THREE.RenderTarget(n, n, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      rt.texture.generateMipmaps = false;
      return rt;
    };
    this.hero = mk(heroSize);
    this.full = mk(512);
    const heightAt = (xz: any) => {
      const hFull = texture(terrain.texture, xz.add(half).div(extent)).level(0).r;
      const hHero = texture(terrain.heroTexture, xz.add(heroHalf).div(heroSpan)).level(0).r;
      const inHero = sstep(0.0, 200.0, min(float(heroHalf).sub(xz.x.abs()), float(heroHalf).sub(xz.y.abs()))).mul(terrain.heroReady);
      return mix(hFull, hHero, inHero);
    };
    const pass = (span: number, n: number, fine: boolean) => Fn(() => {
      const xz = uv().sub(0.5).mul(span);
      const best = float(-1e5).toVar(), occ = float(0.0).toVar();
      Loop({ start: int(0), end: int(n), type: 'int', condition: '<' }, ({ i }: { i: any }) => {
        // pasos más juntos cerca: el borde de la sombra de una arista próxima es el que se ve nítido
        const s = pow(float(i).add(0.5).div(n), 1.7).mul(REACH).add(6.0);
        const p = xz.add(this.dir.mul(s));
        const h = fine ? heightAt(p) : texture(terrain.texture, p.add(half).div(extent)).level(0).r;
        const c = h.sub(s.mul(this.tanEl));
        If(c.greaterThan(best), () => { best.assign(c); occ.assign(s); });
      });
      // altura absoluta del borde de la sombra, centrada en REF para aprovechar la precisión de los 16 bits
      return vec4(max(best, 0.0).sub(REF), occ.div(REACH), 0.0, 1.0);
    });
    const mat = (fn: any) => { const m = new THREE.NodeMaterial(); m.fragmentNode = fn(); m.depthTest = false; m.depthWrite = false; return m; };
    this.heroQuad = new THREE.QuadMesh(mat(pass(heroSpan, steps, true)));
    this.fullQuad = new THREE.QuadMesh(mat(pass(extent, Math.round(steps * 0.7), false)));
  }

  /** Rehace los mapas si el sol se ha movido (o si acaba de llegar la altura fina). */
  update(renderer: THREE.WebGPURenderer, keyDir: THREE.Vector3, force = false) {
    this.frame++;
    const ready = this.terrain.heroReady.value;
    const moved = this.last.distanceToSquared(keyDir) > 2.5e-7 || ready !== this.lastReady; // ≈ 0,03°
    if (!force && (!moved || this.frame % this.every !== 0) && this.lastReady >= 0) return;
    this.last.copy(keyDir); this.lastReady = ready; this.updates++;
    const hl = Math.hypot(keyDir.x, keyDir.z) || 1e-5;
    this.dir.value.set(keyDir.x / hl, keyDir.z / hl);
    this.tanEl.value = keyDir.y / hl;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.hero); this.heroQuad.render(renderer);
    renderer.setRenderTarget(this.full); this.fullQuad.render(renderer);
    renderer.setRenderTarget(prev);
  }

  /** Visibilidad del sol (0–1) en un punto de mundo cualquiera: superficie, nube o aire. `bias` levanta el punto. */
  visibility(pos: any, bias = 0): any {
    const t = this.terrain, half = t.half, extent = t.meta.extent, heroHalf = this.heroSpan / 2;
    const xz = pos.xz;
    const uvH = xz.add(heroHalf).div(this.heroSpan), uvF = xz.add(half).div(extent);
    const inHero = sstep(0.0, 200.0, min(float(heroHalf).sub(xz.x.abs()), float(heroHalf).sub(xz.y.abs())));
    // dos lecturas: el material de la montaña ya está cerca del límite de 16 texturas por shader
    const sF = texture(this.full.texture, uvF).level(0), sH = texture(this.hero.texture, uvH).level(0);
    const edge = mix(sF.r, sH.r, inHero).add(REF), occ = mix(sF.g, sH.g, inHero).mul(REACH);
    // penumbra: crece con la distancia a la cresta que proyecta la sombra (el sol no es un punto)
    const w = occ.mul(0.011).add(mix(float(14.0), float(3.5), inHero));
    const vis = sstep(w.negate(), w, pos.y.add(bias).sub(edge));
    return DEBUG_OFF ? float(1.0) : vis;
  }
}

/**
 * Visibilidad de la luz principal sobre las superficies:
 * - Sombra del relieve: mapa de alturas de sombra (ver TerrainShadow).
 * - Sombra de las nubes: mismo ruido que las nubes, leído del mapa de 512² y corregido por la inclinación del sol.
 * Se aplica como color de la luz direccional, así que afecta por igual a montaña, bosque y pueblo.
 */
export function sunVisibility(shadow: TerrainShadow, cloudShadow: THREE.Texture) {
  return Fn(() => {
    const L = env.keyDir;
    const wp = positionWorld;
    // Terminador geométrico: una ladera de espaldas al sol está en sombra aunque el mapa (celdas de 10 m) dude y
    // aunque el relieve fino del material tenga facetas hacia la luz; sin esto quedan manchas de sol rectangulares
    // dentro de la sombra. Solo por encima del bosque: los árboles y el pueblo no tienen normales de ladera.
    const back = mix(float(1.0), sstep(-0.02, 0.16, dot(normalWorld, L)), sstep(1000.0, 1200.0, wp.y));
    const vis = shadow.visibility(wp, 2.5).mul(back);

    // nubes: punto donde el rayo hacia la luz cruza cada capa
    const ly = max(L.y, 0.12);
    const layer = (base: number, top: number, channel: 'r' | 'g') => {
      const mid = (base + top) / 2;
      const q = wp.add(L.mul(float(mid).sub(wp.y).div(ly)));
      const T = texture(cloudShadow, q.xz.div(CLOUD_SHADOW_SPAN).add(0.5)).level(0)[channel];
      // camino inclinado: más nube atravesada con el sol bajo
      const slant = pow(T, float(1.0).div(ly).min(3.0));
      return mix(float(1.0), slant, sstep(float(mid), float(base - 60), wp.y));
    };
    const clouds = layer(SEA_BASE, SEA_TOP, 'r').mul(mix(float(1.0), layer(HIGH_BASE, HIGH_TOP, 'g'), 0.6));
    return vis.mul(clouds);
  })();
}
