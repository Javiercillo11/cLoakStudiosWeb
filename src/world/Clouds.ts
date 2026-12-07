// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos; la lógica tipada vive fuera de los shaders.
import * as THREE from 'three/webgpu';
import {
  Break, Fn, If, Loop, clamp, dot, exp, float, fract, getViewPosition, int, length, max, min, mix, normalize,
  screenCoordinate, texture, texture3D, uniform, uniformArray, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { sstep } from '../core/tsl';
import type { NoiseSet } from './Noise';
import { HOLE_SPAN, type HoleField } from './HoleField';
import { env } from './Atmosphere';
import { clearSky, keyed, wrap01 } from './journey';
import type { Terrain } from './Terrain';
import type { TerrainShadow } from './Shadows';
import { params } from '../core/params';

type N = any;

/** Capas de nubes: mismas fórmulas, distintos parámetros. Orden de abajo arriba. */
export const LAYER = { FOG: 0, SEA: 1, HIGH: 2 } as const;
// Mar de nubes: los mismos niveles que en el prerrender de Blender (tools/prerender/scene.py, SEA_FLOOR/SEA_TOP).
export const SEA_BASE = 2060;
export const SEA_TOP = 2250;
/** Techo del mar de nubes de main: en el valle y el fondo (clearSky) las nubes son todas en tiempo real y vuelven a él. */
const SEA_TOP_CLEAR = 2540;
export const HIGH_BASE = 2880;
export const HIGH_TOP = 4000;
/** Las torres de cúmulo pueden levantar el techo de una capa hasta este factor de su espesor. */
const TOWER = 1.25;
/** Techo de la masa orográfica pegada al pico (m). */
const CLING_TOP = 2980;
/** Lado del mapa de sombras de nube en metros. */
export const CLOUD_SHADOW_SPAN = 24000;

// Cobertura por capa en función de p (todo es función pura del progreso).
// El mar de nubes se deshace una vez cruzado para dejar la luz dura del mediodía; la niebla del valle aparece al caer la tarde.
// Cerrado hasta cruzarlo; después se abre en bancos (desde el 40 %) para dejar ver el pico y la luz del mediodía.
// La misma apertura tiene el mar de nubes del prerrender (tools/prerender/chunks.sh, --open-keys).
const coverSea = keyed([[0, 0.9], [0.395, 0.9], [0.43, 0.52], [0.47, 0.26], [0.8, 0.26], [0.9, 0.5], [0.96, 0.9], [1, 0.9]]);
const coverHighClear = keyed([[0, 0.62], [0.1, 0.5], [0.25, 0.36], [0.6, 0.3], [0.85, 0.34], [0.95, 0.6], [1, 0.62]]);
// cielo cubierto: las nubes altas cierran el cielo en todo el descenso (desde abajo se ve techo de nube, no azul)
const coverHighOvercast = keyed([[0, 0.62], [0.1, 0.58], [0.2, 0.72], [0.4, 0.8], [0.85, 0.8], [0.95, 0.7], [1, 0.62]]);
// (con el cielo cubierto por defecto, en el valle y el fondo las nubes altas de main: clearSky)
const coverHigh = (q: number) => params.overcast ? coverHighOvercast(q) + (coverHighClear(q) - coverHighOvercast(q)) * clearSky(q) : coverHighClear(q);
// masa orográfica: nube pegada a la cara de sotavento del pico. Solo cuando la cámara ya está por debajo y lejos.
const orographic = keyed([[0, 0], [0.44, 0], [0.52, 0.85], [0.8, 1], [0.9, 0.7], [1, 0]]);
// de día la niebla del valle son bancos sueltos; al caer la tarde se cierra
const coverFog = keyed([[0, 0.6], [0.4, 0.5], [0.5, 0.16], [0.66, 0.18], [0.76, 0.5], [0.86, 0.8], [1, 0.88]]);
const densityFog = keyed([[0, 0.012], [0.5, 0.004], [0.7, 0.005], [0.8, 0.011], [0.88, 0.016], [0.92, 0.022], [1, 0.03]]);

export interface CloudQuality { cloudScale: number; cloudSteps: [number, number, number]; lightSteps: number; cloudDetail: boolean; godRays: number }

/**
 * Nubes volumétricas por raymarching en un pase aparte a resolución reducida.
 * - Forma: Perlin-Worley 128³ + detalle 32³, desplazados por el viento.
 * - Luz: Beer-Lambert con aproximación de dispersión múltiple, powder y Henyey-Greenstein de doble lóbulo.
 * - Coste: jitter de ruido azul y reproyección temporal contra el fotograma anterior.
 * Salida RGBA: r = luz del sol dispersada, g = luz ambiente dispersada, b = distancia a la escena (para el
 * reescalado con profundidad), a = transmitancia. El color se aplica en el compositor: el mundo es monocromo.
 */
export class Clouds {
  readonly targets: [THREE.RenderTarget, THREE.RenderTarget];
  /** Transmitancia vertical de las capas (r = mar de nubes, g = nubes altas), 512² sobre todo el terreno. */
  shadowTarget!: THREE.RenderTarget;
  private shadowQuad!: THREE.QuadMesh;
  /** Cada cuántos frames se rehace el mapa de sombras de nube (0 = solo una vez). */
  shadowEvery = 2;
  private index = 0;
  private quad: THREE.QuadMesh;
  private material: THREE.NodeMaterial;
  private historyNode: N;
  private depthNode: N;
  private frame = 0;
  private prevViewProj = new THREE.Matrix4();
  private viewProj = new THREE.Matrix4();
  private resetHistory = true;
  /** Escala del pase respecto a la resolución de pantalla (se puede bajar en caliente). */
  scale = 0.25;

  readonly u = {
    projInv: uniform(new THREE.Matrix4()),
    camWorld: uniform(new THREE.Matrix4()),
    camPos: uniform(new THREE.Vector3()),
    prevViewProj: uniform(new THREE.Matrix4()),
    frame: uniform(0),
    historyValid: uniform(0),
    blend: uniform(0.14),
    debug: uniform(0),
    wind: uniform(new THREE.Vector3()),
    /** Intensidad de los rayos solares en la bruma. */
    shafts: uniform(0.16),
    /** Fuerza de la masa orográfica, 0–1. */
    orographic: uniform(0),
  };
  // por capa: [base, techo, escala del ruido (1/m), densidad (1/m)]
  readonly layerA = [new THREE.Vector4(0, 420, 1 / 2600, 0.012), new THREE.Vector4(SEA_BASE, SEA_TOP, 1 / 4200, 0.045), new THREE.Vector4(HIGH_BASE, HIGH_TOP, 1 / 5200, 0.016)];
  // por capa: [cobertura, sigue el terreno, fuerza del detalle, pasos]
  readonly layerB = [new THREE.Vector4(0.7, 1, 0.25, 20), new THREE.Vector4(0.9, 0, 0.6, 56), new THREE.Vector4(0.5, 0, 0.8, 24)];
  private uLayerA = uniformArray(this.layerA);
  private uLayerB = uniformArray(this.layerB);

  /** Copia de CPU de la forma (128³) para la sonda de nubes. */
  readonly shapeData: Uint8Array;

  constructor(private terrain: Terrain, readonly quality: CloudQuality, noise: NoiseSet, hole: HoleField, terrainShadow: TerrainShadow) {
    this.shapeData = noise.shapeData;
    const shapeTex = noise.shape, detailTex = noise.detail, blueTex = noise.blue;

    const mk = () => {
      const rt = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      rt.texture.generateMipmaps = false;
      return rt;
    };
    this.targets = [mk(), mk()];
    for (let i = 0; i < 3; i++) this.layerB[i].w = quality.cloudSteps[i];
    this.scale = quality.cloudScale;

    const u = this.u, half = terrain.half, extent = terrain.meta.extent;
    const heightTex = terrain.texture;
    this.historyNode = texture(this.targets[1].texture);
    this.depthNode = texture(new THREE.DepthTexture(4, 4));
    const LA = this.uLayerA, LB = this.uLayerB;

    const terrainH = (pos: N) => texture(heightTex, pos.xz.add(half).div(extent)).level(0).r;

    /** Densidad de extinción (1/m) de la capa k en pos. `fine` añade la erosión de detalle. */
    const density = (pos: N, k: N, fine: boolean, far: N = null, rim: N = null): N => {
      const A = LA.element(k), B = LB.element(k);
      const follow = B.y;
      const ground = terrainH(pos);
      const thick = A.y.sub(A.x);
      // variación a gran escala: claros y bancos, y una base irregular (la nube no acaba en un plano)
      const big = texture3D(shapeTex, pos.mul(A.z).mul(0.17).add(vec3(0.31, 0.12, 0.73)).add(u.wind.mul(A.z).mul(0.3))).level(0).r;
      const mid = texture3D(shapeTex, pos.xzy.mul(A.z).mul(0.61).add(vec3(0.53, 0.27, 0.11)).add(u.wind.mul(A.z).mul(0.6))).level(0).r;
      const lift = big.sub(0.5).mul(0.5).add(mid.sub(0.5).mul(0.3)).mul(thick).mul(follow.oneMinus());
      const base = mix(A.x, ground, follow).add(lift);
      // torres: donde la forma a gran escala es alta, el techo sube y el cúmulo crece por encima del mar de nubes
      const tower = sstep(0.52, 0.78, big).mul(TOWER).mul(follow.oneMinus());
      const hf = pos.y.sub(base).div(thick.mul(tower.add(1.0)));
      // perfil vertical de cúmulo: base casi plana y techo abombado; la niebla es más densa junto al suelo
      const cloudProfile = sstep(0.0, 0.2, hf).mul(sstep(1.0, 0.4, hf));
      const fogProfile = exp(hf.mul(-2.6)).mul(sstep(1.0, 0.7, hf)).mul(sstep(-0.02, 0.02, hf));
      const profile = mix(cloudProfile, fogProfile, follow);

      // el ruido de forma se consulta en coordenadas deformadas por el ruido lento: los bordes se rizan en lugar de repetirse
      const w = pos.mul(A.z).mul(vec3(1.0, 1.9, 1.0)).add(u.wind.mul(A.z)).add(vec3(mid.sub(0.5), 0.0, big.sub(0.5)).mul(0.22));
      const nNear = texture3D(shapeTex, w).level(0).r;
      // lejos, el paso del rayo es mayor que el grano del ruido: se usa solo la forma a gran escala para no centellear
      const n = far ? mix(nNear, big.mul(0.55).add(mid.mul(0.45)), far) : nNear;
      // la cobertura cae con la altura: el techo se rompe en bullones en lugar de acabar en una losa
      let cover: N = clamp(B.x.add(big.sub(0.5).mul(0.42)), 0.0, 1.0).mul(float(1.0).sub(sstep(0.3, 1.0, hf).mul(0.72).mul(follow.oneMinus())));
      // hueco del cursor: solo en el mar de nubes; campo 2D en espacio de viento, con bordes de ruido
      const holeV = texture(hole.texture, pos.xz.add(u.wind.xz).div(HOLE_SPAN).add(0.5)).level(0).r;
      const holeK = sstep(0.12, 0.6, holeV.add(n.sub(0.5).mul(0.35).mul(sstep(0.0, 0.2, holeV)))).mul(float(k).equal(1.0).select(1.0, 0.0));
      cover = cover.mul(holeK.mul(0.97).oneMinus());
      // borde del hueco: las paredes de nube que quedan al descubierto reciben menos luz (gris perla)
      if (rim) rim.assign(sstep(0.04, 0.3, holeV).mul(float(1.0).sub(sstep(0.55, 0.95, holeV))).mul(float(k).equal(1.0).select(1.0, 0.0)));
      const d = clamp(n.mul(profile).sub(cover.oneMinus()).div(max(cover, 0.001)), 0.0, 1.0).toVar();
      // masa orográfica (solo en el mar de nubes): el aire que sube por la montaña condensa pegado a la roca, a sotavento
      const agl = pos.y.sub(ground);
      const lee = dot(normalize(pos.xz.add(vec2(0.001, 0.0))), vec2(0.932, 0.362));
      const clingCover = sstep(520.0, 80.0, agl).mul(sstep(1750.0, 2150.0, pos.y)).mul(sstep(CLING_TOP, CLING_TOP - 260.0, pos.y)).mul(sstep(-0.35, 0.45, lee)).mul(u.orographic).mul(0.8).mul(float(k).equal(1.0).select(1.0, 0.0));
      d.assign(max(d, clamp(n.mul(0.85).add(mid.mul(0.3)).sub(clingCover.oneMinus()).div(max(clingCover, 0.001)), 0.0, 1.0)));
      // contacto suave con el terreno: la nube no acaba en una línea de corte contra la ladera
      d.mulAssign(mix(sstep(-10.0, 70.0, agl), float(1.0), follow));
      if (fine && quality.cloudDetail) {
        const dn = texture3D(detailTex, pos.mul(A.z).mul(9.0).add(u.wind.mul(A.z).mul(2.2))).level(0).r;
        // erosiona sobre todo los bordes, donde d es bajo
        d.assign(clamp(d.sub(dn.mul(B.z).mul(d.oneMinus())).div(float(1.0).sub(dn.mul(B.z).mul(d.oneMinus()))), 0.0, 1.0));
      }
      return d.mul(A.w);
    };

    // sombra de las nubes sobre el terreno: transmitancia vertical de cada capa en un mapa de 512²
    const shadowFn = Fn(() => {
      const xz = uv().sub(0.5).mul(CLOUD_SHADOW_SPAN);
      const column = (k: number, n: number) => {
        const A = LA.element(int(k));
        const margin = A.y.sub(A.x).mul(0.42);
        const tau = float(0.0).toVar();
        for (let i = 0; i < n; i++) {
          const y = mix(A.x.sub(margin), A.y.add(A.y.sub(A.x).mul(TOWER * 0.6)), (i + 0.5) / n);
          tau.addAssign(density(vec3(xz.x, y, xz.y), int(k), false).mul(A.y.sub(A.x).mul(1 + TOWER * 0.6).add(margin)).div(n));
        }
        // la luz dispersada rellena la sombra: nunca llega a negro
        return exp(tau.mul(-0.2));
      };
      return vec4(column(1, 5), column(2, 3), 0.0, 1.0);
    });
    this.shadowTarget = new THREE.RenderTarget(512, 512, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
    this.shadowTarget.texture.minFilter = this.shadowTarget.texture.magFilter = THREE.LinearFilter;
    this.shadowTarget.texture.generateMipmaps = false;
    const shadowMat = new THREE.NodeMaterial();
    shadowMat.fragmentNode = shadowFn();
    shadowMat.depthTest = false; shadowMat.depthWrite = false;
    this.shadowQuad = new THREE.QuadMesh(shadowMat);

    const hg = (mu: N, g: number) => float((1 - g * g) / (4 * Math.PI)).div(float(1 + g * g).sub(mu.mul(2 * g)).pow(1.5));

    const main = Fn(() => {
      const uvN = uv();
      const depth = this.depthNode.sample(uvN).r;
      const viewPos = getViewPosition(uvN, depth, u.projInv);
      const sceneDist = depth.greaterThanEqual(0.999999).select(float(1e7), length(viewPos));
      const rdRaw = normalize(u.camWorld.mul(vec4(normalize(viewPos), 0.0)).xyz);
      // evita la división por cero en rayos horizontales
      const ry = rdRaw.y.abs().lessThan(1e-4).select(float(1e-4), rdRaw.y);
      const rd = normalize(vec3(rdRaw.x, ry, rdRaw.z));
      const ro = u.camPos;

      const blue = texture(blueTex, screenCoordinate.xy.div(64.0)).level(0).r;
      const jitter = fract(blue.add(u.frame.mul(0.61803398875)));

      const T = float(1.0).toVar();
      const sunAcc = float(0.0).toVar();
      const ambAcc = float(0.0).toVar();
      const rim = float(0.0).toVar();
      const tSum = float(0.0).toVar();
      const wSum = float(0.0).toVar();

      const mu = dot(rd, env.keyDir);
      // doble lóbulo: fuerte hacia delante (borde plateado a contraluz) y algo hacia atrás
      const phase = mix(hg(mu, 0.78), hg(mu, -0.28), 0.4).mul(4 * Math.PI);
      const phaseSoft = min(mix(float(1.0), phase, 0.72), 3.2);

      Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        // de la capa más cercana a la más lejana según el sentido vertical del rayo
        const k = rd.y.greaterThan(0.0).select(i, int(2).sub(i)).toVar();
        const A = LA.element(k), B = LB.element(k);
        // el intervalo incluye el margen de la base irregular
        const margin = A.y.sub(A.x).mul(0.42);
        // el techo incluye las torres y, en el mar de nubes, la masa orográfica
        const top = max(A.y.add(A.y.sub(A.x).mul(TOWER)), float(k).equal(1.0).select(float(CLING_TOP), float(0.0)));
        const lo = mix(A.x.sub(margin), float(0.0), B.y), hi = mix(top, A.y.add(260.0), B.y);
        const ta = lo.sub(ro.y).div(rd.y), tb = hi.sub(ro.y).div(rd.y);
        const t0 = max(min(ta, tb), 0.0);
        const range = mix(float(42000.0), float(9000.0), B.y);
        const t1 = min(min(max(ta, tb), sceneDist), range);
        If(t1.greaterThan(t0).and(T.greaterThan(0.012)).and(B.x.greaterThan(0.02)), () => {
          const steps = B.w;
          const span = t1.sub(t0);
          Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, ({ i: j }: { i: N }) => {
            // muestreo más denso cerca de la cámara
            const s0 = float(j).div(steps), s1 = float(j).add(1.0).div(steps);
            const a0 = s0.mul(s0.mul(0.75).add(0.25)), a1 = s1.mul(s1.mul(0.75).add(0.25));
            const dt = a1.sub(a0).mul(span);
            const t = t0.add(a0.mul(span)).add(dt.mul(jitter));
            const pos = ro.add(rd.mul(t));
            const farK = sstep(7000.0, 22000.0, t);
            // con pasos largos la muestra sería 0 o 1: se limita la profundidad óptica que puede aportar un paso
            const d = density(pos, k, true, farK, rim).mul(min(float(220.0).div(dt), 1.0));
            If(d.greaterThan(1e-5), () => {
              // sombra propia hacia la luz principal
              const tau = float(0.0).toVar();
              const lsteps = quality.lightSteps;
              let acc = 0;
              for (let l = 0; l < lsteps; l++) {
                const seg = 46 * Math.pow(2.1, l);
                tau.addAssign(density(pos.add(env.keyDir.mul(acc + seg * 0.5)), k, false).mul(seg));
                acc += seg;
              }
              // Beer-Lambert con cola de dispersión múltiple (la nube nunca llega a negro: gris perla)
              // la montaña proyecta su sombra sobre las nubes: mismo mapa de alturas de sombra que la superficie
              const beer = max(exp(tau.negate()), exp(tau.mul(-0.22)).mul(0.6)).mul(terrainShadow.visibility(pos).mul(0.92).add(0.08));
              const powder = float(1.0).sub(exp(d.mul(-90.0))).mul(0.55).add(0.45);
              const A2 = LA.element(k);
              const hf = clamp(pos.y.sub(A2.x).div(A2.y.sub(A2.x).mul(1.6)), 0.0, 1.0);
              // ambiente: bases oscuras, cimas claras; la densidad local añade relieve
              const ambient = mix(float(0.3), float(1.0), hf.mul(mix(float(1.0), float(0.0), B.y)).add(B.y.mul(0.85))).mul(float(1.0).sub(d.div(A2.w).mul(0.28)))
                // oclusión del cielo: lo que tiene nube encima recibe menos luz ambiente (valles entre bullones en gris perla)
                .mul(float(1.0).sub(sstep(0.0, 0.5, density(pos.add(vec3(0.0, 150.0, 0.0)), k, false).div(A2.w)).mul(0.5).mul(B.y.oneMinus())));
              const stepT = exp(d.mul(dt).negate());
              const w = T.mul(stepT.oneMinus());
              const wall = float(1.0).sub(rim.mul(0.5));
              sunAcc.addAssign(w.mul(beer).mul(powder).mul(phaseSoft).mul(wall));
              ambAcc.addAssign(w.mul(ambient).mul(wall));
              tSum.addAssign(w.mul(t));
              wSum.addAssign(w);
              T.mulAssign(stepT);
            });
            If(T.lessThan(0.012), () => { Break(); });
          });
        });
      });

      // normaliza el resto de transmitancia para que las nubes opacas tapen del todo
      const Tn = sstep(0.012, 1.0, T);

      // rayos solares: la bruma entre la cámara y la escena solo brilla donde le da el sol. Se recorre el rayo con
      // pocos pasos y se mira, en cada uno, si está a la sombra de la montaña o de las nubes. El resultado se suma
      // (con signo) a la luz de sol dispersada: la perspectiva aérea del compositor ya pone la bruma media.
      if (quality.godRays > 0) {
        const N = quality.godRays;
        const far = min(sceneDist, 15000.0);
        const lit = float(0.0).toVar(), mass = float(0.0).toVar();
        const ly = max(env.keyDir.y, 0.12);
        for (let s = 0; s < N; s++) {
          const t = far.mul(float(s).add(jitter).div(N));
          const pos = ro.add(rd.mul(t));
          // la bruma pesa más abajo
          const w = exp(pos.y.div(-1800.0));
          const cloudAbove = (base: number, top: number, ch: 'r' | 'g') => {
            const mid = (base + top) / 2;
            const q = pos.add(env.keyDir.mul(float(mid).sub(pos.y).div(ly)));
            return mix(float(1.0), texture(this.shadowTarget.texture, q.xz.div(CLOUD_SHADOW_SPAN).add(0.5)).level(0)[ch], sstep(float(mid), float(base - 60), pos.y));
          };
          const vis = terrainShadow.visibility(pos).mul(cloudAbove(SEA_BASE, SEA_TOP, 'r')).mul(cloudAbove(HIGH_BASE, HIGH_TOP, 'g'));
          lit.addAssign(vis.mul(w)); mass.addAssign(w);
        }
        const fraction = lit.div(max(mass, 1e-4));
        // cuánta bruma hay en el rayo y cuánto dispersa hacia la cámara (más a contraluz)
        const amount = float(1.0).sub(exp(env.haze.mul(-2.4).mul(far).mul(mass.div(N))));
        const forward = hg(mu, 0.72).mul(4 * Math.PI).min(3.0).mul(0.5).add(0.5);
        // la parte de sombra se aplica con menos peso: restar luz de sol cálida tiñe de azul lo que queda
        const delta = fraction.sub(0.72);
        sunAcc.addAssign(max(delta, delta.mul(0.3)).mul(amount).mul(forward).mul(u.shafts).mul(Tn));
      }
      // Saneado: un valor no finito (lo produce alguna GPU móvil en casos límite) se quedaría para siempre en el
      // historial y el reescalado lo extendería a bloques de 3×3 texels que parpadean con el jitter.
      const cur = vec4(clamp(sunAcc, 0.0, 64.0), clamp(ambAcc, 0.0, 64.0), 0.0, clamp(Tn, 0.0, 1.0));

      // reproyección temporal: se busca en el fotograma anterior el punto medio de la nube
      const tRep = wSum.greaterThan(1e-4).select(tSum.div(max(wSum, 1e-4)), min(sceneDist, 30000.0));
      const wp = ro.add(rd.mul(tRep));
      const clip = u.prevViewProj.mul(vec4(wp, 1.0));
      const ndc = clip.xy.div(max(clip.w, 1e-4));
      const uvPrev = vec2(ndc.x.mul(0.5).add(0.5), ndc.y.mul(-0.5).add(0.5));
      const inside = uvPrev.x.greaterThan(0.0).and(uvPrev.x.lessThan(1.0)).and(uvPrev.y.greaterThan(0.0)).and(uvPrev.y.lessThan(1.0)).and(clip.w.greaterThan(0.0));
      const hist = clamp(this.historyNode.sample(uvPrev), vec4(0.0), vec4(64.0, 64.0, 60000.0, 1.0));
      // si la escena tapa de repente (o deja de tapar) la nube, el historial no vale
      const distJump = hist.b.sub(min(sceneDist, 60000.0)).abs().div(min(sceneDist, 60000.0).add(1.0));
      const valid = inside.select(float(1.0), float(0.0)).mul(u.historyValid).mul(sstep(0.12, 0.04, distJump)); // estricto: en el contorno de la roca el historial interpolado mezcla roca y cielo y deja un fantasma gris
      const a = mix(float(1.0), u.blend, valid);
      const out = mix(hist, cur, a);
      // depuración (?view=reproj): r = historial válido, g = dentro de pantalla, a = salto de distancia
      const dbg = vec4(valid, inside.select(float(1.0), float(0.0)), min(sceneDist, 60000.0), distJump);
      return u.debug.greaterThan(0.5).select(dbg, vec4(out.r, out.g, min(sceneDist, 60000.0), out.a));
    });

    this.material = new THREE.NodeMaterial();
    this.material.fragmentNode = main();
    this.material.depthTest = false;
    this.material.depthWrite = false;
    this.quad = new THREE.QuadMesh(this.material);
  }

  get texture() { return this.targets[this.index].texture; }

  setSize(w: number, h: number) {
    const cw = Math.max(8, Math.round(w * this.scale)), ch = Math.max(8, Math.round(h * this.scale));
    for (const t of this.targets) t.setSize(cw, ch);
    this.resetHistory = true;
  }

  /** Descarta el historial temporal (salto del bucle, cambio de tamaño, salto de depuración). */
  reset() { this.resetHistory = true; }

  /** Mezcla temporal: ventana larga con la cámara lenta (menos ruido), corta al moverse (menos estela). */
  setMotion(speed: number) {
    this.u.blend.value = 0.055 + Math.min(1, Math.abs(speed) / 0.02) * 0.11;
  }

  update(p: number, time: number) {
    const q = wrap01(p);
    this.layerB[LAYER.SEA].x = coverSea(q);
    this.layerB[LAYER.HIGH].x = coverHigh(q);
    this.layerB[LAYER.FOG].x = coverFog(q);
    this.layerA[LAYER.FOG].w = densityFog(q);
    this.layerA[LAYER.SEA].y = params.overcast ? SEA_TOP + (SEA_TOP_CLEAR - SEA_TOP) * clearSky(q) : SEA_TOP_CLEAR;
    // viento del oeste, lento; el techo de nubes se mueve algo más deprisa
    this.u.wind.value.set(time * 9.0, time * 0.6, time * 3.5);
    this.u.orographic.value = orographic(q);
  }

  render(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, depthTexture: THREE.DepthTexture) {
    const u = this.u;
    u.projInv.value.copy(camera.projectionMatrixInverse);
    u.camWorld.value.copy(camera.matrixWorld);
    u.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.prevViewProj.value.copy(this.prevViewProj);
    u.historyValid.value = this.resetHistory ? 0 : 1;
    u.frame.value = this.frame++ % 64;
    this.depthNode.value = depthTexture;
    if (this.frame === 1 || (this.shadowEvery > 0 && this.frame % this.shadowEvery === 0)) {
      renderer.setRenderTarget(this.shadowTarget);
      this.shadowQuad.render(renderer);
    }
    const prev = this.index;
    this.index = 1 - this.index;
    this.historyNode.value = this.targets[prev].texture;
    renderer.setRenderTarget(this.targets[this.index]);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    this.prevViewProj.copy(this.viewProj);
    this.resetHistory = false;
  }
}
