// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos.
import * as THREE from 'three/webgpu';
import {
  Fn, uv, abs, cameraPosition, fwidth, clamp, cross, dFdx, dFdy, dot, float, floor, fract, length, max, min, mix, normalize, positionWorld,
  mx_noise_float, pow, reflect, sign, sqrt, texture, texture3D, transformNormalToView, vec2, vec3, vec4,
} from 'three/tsl';
import { sstep } from '../core/tsl';
import { env, skyColor } from './Atmosphere';
import type { NoiseSet } from './Noise';
import type { Terrain } from './Terrain';

/** Salidas del sombreado de superficie que reutilizan otros sistemas (fichas de datos, bosque). */
export interface MountainNodes {
  snow: any;
  rock: any;
  ice: any;
  normalWorld: any;
}

/**
 * Material de la montaña, en dos tiempos.
 *
 * 1. Horneado (una vez al cargar, en la GPU): todo lo que solo depende del lugar —reparto de nieve y hielo,
 *    estratos, canales de aludes, ondas de viento, tono de la roca, oclusión— se calcula con ruido procedural y
 *    se guarda en texturas en planta. Es caro (siete ruidos de Perlin y ocho lecturas de ruido 3D por punto),
 *    pero se paga una sola vez y no por píxel y fotograma.
 * 2. Tiempo real: el material lee esas texturas y solo añade lo que depende de la vista o necesita la resolución
 *    de pantalla: la roca en proyección triplanar, la luz que atraviesa la nieve y los destellos.
 *
 * Además de abaratar el fotograma, la imagen deja de centellear: el detalle ya no se recalcula con derivadas de
 * pantalla en cada fotograma, sale de texturas con mipmaps.
 *
 * Texturas horneadas (zona central y terreno completo):
 *   A  r = cobertura de nieve (sin umbral) · g = tono de la nieve · b = hielo · a = oclusión
 *   B  rg = normal de mundo con relieve · b = rugosidad de nieve/hielo · a = sombra del bosque
 *   C  rgb = tinte de la roca · a = cuánto color conserva la textura de roca
 */
export function createMountainMaterial(terrain: Terrain, noise: NoiseSet, heroMaps: THREE.Texture, fullMaps: THREE.Texture, heroMasks: THREE.Texture, fullMasks: THREE.Texture, forest?: { texture: THREE.Texture; span: number }, detail = true, bakeSize = 4096) {
  const half = terrain.half, extent = terrain.meta.extent;
  const heroSpan = (terrain.meta as any).heroSpan ?? 10000, heroHalf = heroSpan / 2;

  // Ruido 3D con interpolación suave. El filtrado lineal de la GPU da pendientes constantes dentro de cada
  // celda, y al derivarlo para iluminar la superficie salen facetas rectangulares. Curvando la fracción con
  // un smoothstep la pendiente es continua entre celdas.
  const smooth3D = (tex: THREE.Data3DTexture, size: number, p: any) => {
    const q = vec3(p).mul(size).add(0.5);
    const i = floor(q), fr = fract(q);
    const sm = fr.mul(fr).mul(fr.mul(-2.0).add(3.0));
    return texture3D(tex, i.add(sm).sub(0.5).div(size));
  };

  // ── 1. horneado ────────────────────────────────────────────────────────────
  // nodos de textura con valor intercambiable: los mapas de más resolución llegan después y se vuelve a hornear
  const src = { hero: [] as any[], full: [] as any[], heroMask: [] as any[], fullMask: [] as any[] };
  const srcTex = { hero: heroMaps, full: fullMaps, heroMask: heroMasks, fullMask: fullMasks };
  const srcNode = (key: keyof typeof src, uvN: any) => { const n = texture(srcTex[key], uvN); src[key].push(n); return n; };

  /** Todo lo procedural, en función de la posición de mundo `wp`. Devuelve los tres vectores que se guardan. */
  const surface = (wp: any) => {
    const edge = min(float(heroHalf).sub(abs(wp.x)), float(heroHalf).sub(abs(wp.z)));
    const inHero = sstep(0.0, 350.0, edge);
    const maps = mix(srcNode('full', wp.xz.add(half).div(extent)), srcNode('hero', wp.xz.add(heroHalf).div(heroSpan)), inHero).toVar();
    const nxz = maps.rg.mul(2.0).sub(1.0);
    const n0 = normalize(vec3(nxz.x, sqrt(max(float(1.0).sub(dot(nxz, nxz)), 0.02)), nxz.y)).toVar();
    const ao = maps.b;
    const curv = maps.a; // > 0,5 convexo (aristas), < 0,5 cóncavo (grietas)
    // máscaras: R = espesor del manto de nieve simulado (0–3 m), G = caudal acumulado
    const masks = mix(srcNode('fullMask', wp.xz.add(half).div(extent)), srcNode('heroMask', wp.xz.add(heroHalf).div(heroSpan)), inHero).toVar();
    const snowDepth = masks.r, flow = masks.g;

    // ruido de mundo (las mismas texturas 3D que las nubes)
    const nBig = smooth3D(noise.shape, 128, wp.div(900.0)).r;
    const nMid = smooth3D(noise.shape, 128, wp.div(140.0).add(0.37)).r;
    const nFineRaw = smooth3D(noise.detail, 32, wp.div(23.0)).r;
    const nMicroRaw = smooth3D(noise.detail, 32, wp.div(3.1).add(0.19)).r;
    const near = float(0.6);
    // tamaño del texel sobre la superficie (m): cada término de detalle se funde antes de hacerse más fino que un texel
    const footprint = length(fwidth(wp));
    const lod = (feature: number) => sstep(feature * 0.45, feature * 0.14, footprint);
    const nFine = mix(float(0.5), nFineRaw, lod(4.0));
    const nMicro = mix(float(0.5), nMicroRaw, lod(0.6));

    // reparto de nieve, hielo y roca. La nieve está donde la simulación la dejó; el ruido solo deshilacha el borde.
    const slope = n0.y; // 1 = llano, 0 = pared
    const ledgeT = wp.y.add(nMid.mul(60.0)).div(31.0);
    // repisas con nieve pegada dentro de la roca; las más finas que un texel se funden
    const ledge = sstep(0.62, 0.9, fract(ledgeT)).mul(sstep(0.02, 0.1, snowDepth)).mul(0.75).mul(sstep(0.14, 0.03, fwidth(ledgeT)));
    // cobertura sin umbral: el corte se hace en tiempo real, contra el relieve de la textura de roca
    const cover = max(snowDepth.add(nMid.sub(0.5).mul(0.1)).add(nFine.sub(0.5).mul(0.06)).add(sstep(0.3, 0.7, curv).mul(-0.03)), ledge.mul(0.17).add(0.07).mul(sstep(0.0, 0.05, ledge)));
    const snow = sstep(0.07, 0.24, cover);
    // hielo: lenguas de glaciar y caras altas barridas por el viento
    const iceZone = sstep(1500.0, 2300.0, wp.y).mul(sstep(0.9, 0.5, slope)).mul(sstep(0.46, 0.76, nBig.mul(0.6).add(nMid.mul(0.4)))).mul(0.85);
    const ice = iceZone.mul(snow);

    // microrrelieve. Estratos: bandas de espesor irregular que siguen el buzamiento, sin líneas regulares
    const dipY = wp.y.add(wp.x.mul(0.16)).sub(wp.z.mul(0.09)).add(nBig.mul(190.0)).add(nMid.mul(42.0));
    const strataT = dipY.div(13.0);
    const sf = fract(strataT);
    const bedHard = fract(floor(strataT).mul(0.6180339)); // cada estrato resiste distinto
    const strata = sstep(0.0, 0.55, sf).mul(sstep(1.0, 0.82, sf)).mul(bedHard.mul(0.8).add(0.2)).mul(lod(7.0));
    // Ruido de Perlin analítico: continuo en valor y en pendiente, sin rejilla que se delate al iluminarlo.
    const pn = (q: any) => mx_noise_float(q).mul(0.5).add(0.5);
    const fractures = sstep(0.35, 0.6, pn(vec3(wp.x.div(2.2), wp.y.div(15.0), wp.z.div(2.2)))).mul(lod(3.0));
    const sastrugi = mix(float(0.5), pn(vec3(wp.x.div(14.0), wp.y.div(30.0), wp.z.div(7.0))), lod(6.0)); // estrías de viento
    const rockMid = pn(wp.div(19.0).add(3.1));
    const rockFine = mix(float(0.5), pn(wp.div(3.4).add(11.7)), lod(3.0));
    const hRock = rockMid.mul(1.0).add(strata.mul(1.7)).add(fractures.mul(1.2));
    // La nieve no es una lámina lisa: canales de aludes en abanico desde la cima (parametrizados por el ángulo
    // alrededor del eje y la altura, no por la normal: eso daba moiré), lomas de acumulación y ondas de viento.
    const radial = normalize(wp.xz.add(vec2(0.001, 0.0)));
    const steepSnow = sstep(0.93, 0.7, slope);
    const wander = smooth3D(noise.shape, 128, wp.div(vec3(1400.0, 1900.0, 1400.0)).add(0.27)).r.sub(0.5);
    const rc = radial.add(vec2(wander, wander.negate()).mul(0.14));
    const runnels = pn(vec3(rc.x.mul(30.0), rc.y.mul(30.0), wp.y.div(300.0)));
    const runnelsFine = mix(float(0.5), pn(vec3(rc.x.mul(84.0), rc.y.mul(84.0), wp.y.div(140.0)).add(4.2)), lod(10.0));
    const fluted = steepSnow.mul(sstep(0.4, 0.6, smooth3D(noise.shape, 128, wp.div(vec3(3300.0, 4700.0, 3300.0)).add(0.88)).r));
    const drifts = pn(wp.div(vec3(52.0, 120.0, 52.0)).add(5.9));
    const hSnow = sastrugi.mul(0.9)
      .add(runnels.mul(6.0).mul(fluted)).add(runnelsFine.mul(0.7).mul(fluted))
      .add(drifts.mul(11.0)).add(rockMid.mul(2.2))
      .add(nFine.mul(0.22).mul(near)).add(nMicro.mul(0.06).mul(near));
    const hIce = rockMid.mul(0.5).add(rockFine.mul(0.2).mul(near));
    // el relieve de roca solo cuenta donde la roca domina: en la transición no deja líneas de estrato sobre la nieve
    // el manto tiene espesor: su borde es un labio que coge luz y sombra, no una mancha pintada sobre la roca
    const h = mix(hRock, mix(hSnow, hIce, ice), sstep(0.0, 0.45, snow)).add(snow.mul(4.5));
    const sx = dFdx(wp), sy = dFdy(wp);
    const r1 = cross(sy, n0), r2 = cross(n0, sx);
    const det = dot(sx, r1);
    const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
    const nBump = normalize(abs(det).mul(n0).sub(grad));

    // tinte de la roca: gneis pardo con bandas claras y oscuras que alterna, a gran escala, con una roca más gris;
    // las grietas y los regueros de agua de fusión, más oscuros
    const band = fract(floor(strataT.div(2.0)).mul(0.754877));
    const greyMix = sstep(0.42, 0.62, nBig);
    const dark = mix(float(1.0), float(0.6), sstep(0.5, 0.2, curv).mul(0.7)).mul(mix(float(1.0), float(0.72), sstep(0.3, 0.55, flow)));
    const tint = mix(vec3(0.74, 0.66, 0.6).mul(mix(float(0.55), float(1.15), band.mul(0.6).add(nMid.mul(0.4)))), vec3(0.6, 0.62, 0.66), greyMix).mul(dark);
    // nieve: los canales y hondonadas algo más grises que las lomas barridas
    const snowTone = mix(float(0.8), float(0.93), sastrugi.mul(0.25).add(nBig.mul(0.15)).add(mix(float(0.6), runnels.mul(0.5).add(runnelsFine.mul(0.5)), steepSnow).mul(0.35)).add(sstep(0.3, 0.62, curv).mul(0.25)));
    const rough = mix(mix(float(0.82), float(0.97), nMicro), mix(float(0.12), float(0.34), nFine), ice);
    // bajo el bosque la nieve queda en sombra y salpicada de ramas
    const canopy = forest ? texture(forest.texture, wp.xz.div(forest.span).add(0.5)).r.mul(sstep(0.25, 0.6, nFine.mul(0.5).add(nMid.mul(0.5)).add(0.15))) : float(0.0);
    return {
      A: vec4(clamp(cover.mul(0.8).add(0.1), 0.0, 1.0), snowTone, iceZone, mix(float(1.0), ao, 0.9)),
      B: vec4(nBump.xz.mul(0.5).add(0.5), rough, canopy),
      C: vec4(tint, greyMix.oneMinus().mul(0.7)),
    };
  };

  const mkTarget = (n: number) => {
    const rt = new THREE.RenderTarget(n, n, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false });
    rt.texture.colorSpace = THREE.NoColorSpace;
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.anisotropy = 4;
    return rt;
  };
  const heightAt = (xz: any, fine: boolean) => {
    const hFull = texture(terrain.texture, xz.add(half).div(extent)).level(0).r;
    return fine ? mix(hFull, texture(terrain.heroTexture, xz.add(heroHalf).div(heroSpan)).level(0).r, terrain.heroReady) : hFull;
  };
  const zones = [{ span: heroSpan, fine: true, size: bakeSize }, { span: extent, fine: false, size: bakeSize / 2 }].map((z) => {
    // la normal va a resolución completa; cobertura y tinte, a la mitad (el borde de la nieve lo afila la roca en tiempo real)
    const targets = { A: mkTarget(z.size / 2), B: mkTarget(z.size), C: mkTarget(z.size / 2) };
    const quads = (['A', 'B', 'C'] as const).map((key) => {
      const m = new THREE.NodeMaterial();
      m.fragmentNode = Fn(() => { const xz = uv().sub(0.5).mul(z.span); return surface(vec3(xz.x, heightAt(xz, z.fine), xz.y))[key]; })();
      m.depthTest = false; m.depthWrite = false;
      return { key, quad: new THREE.QuadMesh(m) };
    });
    return { ...z, targets, quads };
  });
  /** Hornea (o vuelve a hornear) las texturas del material. Llamar cuando cambian los mapas de origen o la altura fina. */
  const bake = (renderer: THREE.WebGPURenderer) => {
    const prev = renderer.getRenderTarget();
    for (const z of zones) for (const { key, quad } of z.quads) { renderer.setRenderTarget(z.targets[key]); quad.render(renderer); }
    renderer.setRenderTarget(prev);
  };

  // ── 2. tiempo real ─────────────────────────────────────────────────────────
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const wp = positionWorld;
  const edge = min(float(heroHalf).sub(abs(wp.x)), float(heroHalf).sub(abs(wp.z)));
  const inHero = sstep(0.0, 350.0, edge).toVar();
  const uvH = wp.xz.add(heroHalf).div(heroSpan), uvF = wp.xz.add(half).div(extent);
  const baked = (key: 'A' | 'B' | 'C') => mix(texture(zones[1].targets[key].texture, uvF), texture(zones[0].targets[key].texture, uvH), inHero).toVar();
  const A = baked('A'), B = baked('B'), C = baked('C');
  const nxz = B.rg.mul(2.0).sub(1.0);
  const n0 = normalize(vec3(nxz.x, sqrt(max(float(1.0).sub(dot(nxz, nxz)), 0.02)), nxz.y)).toVar();
  const ao = A.a;

  // Roca: texturas reales en proyección triplanar. Los mapas en planta se estiran en una pared; estas se proyectan
  // por los tres ejes de mundo y se mezclan según la normal. Dos escalas multiplicadas (46 m y 310 m) rompen la
  // repetición. Llegan en la etapa B de la carga: hasta entonces hay un gris neutro de 1×1.
  const flat = (r: number, g: number, b: number, a: number) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
  const tiles: Record<string, { tex: THREE.Texture; nodes: any[] }> = {
    col: { tex: flat(150, 140, 125, 128), nodes: [] }, nrm: { tex: flat(128, 128, 200, 255), nodes: [] }, nrmB: { tex: flat(128, 128, 128, 255), nodes: [] },
    snow: { tex: flat(128, 128, 128, 128), nodes: [] },
  };
  const sample = (key: string, uvN: any) => { const n = texture(tiles[key].tex, uvN); tiles[key].nodes.push(n); return n; };
  const tw0 = pow(abs(n0), vec3(4.0));
  const tw = tw0.div(tw0.x.add(tw0.y).add(tw0.z)).toVar();
  const tri = (key: string, scale: number, off: number) => {
    const q = wp.div(scale).add(off);
    const x = sample(key, q.zy), y = sample(key, q.xz), z = sample(key, q.xy);
    return { x, y, z, mix: x.mul(tw.x).add(y.mul(tw.y)).add(z.mul(tw.z)) };
  };
  // normal de tangente de cada proyección llevada a mundo (mezcla tipo UDN)
  const triNormal = (t: { x: any; y: any; z: any }, k: number, ch: 'rg' | 'ba' = 'rg') => {
    const dx = t.x[ch].mul(2.0).sub(1.0), dy = t.y[ch].mul(2.0).sub(1.0), dz = t.z[ch].mul(2.0).sub(1.0);
    return vec3(0.0, dx.y, dx.x).mul(tw.x).add(vec3(dy.x, 0.0, dy.y).mul(tw.y)).add(vec3(dz.x, dz.y, 0.0).mul(tw.z)).mul(k);
  };
  const cA1 = tri('col', 46, 0), nA1 = tri('nrm', 46, 0);
  const cA2 = detail ? tri('col', 310, 0.37) : null, nA2 = detail ? tri('nrm', 310, 0.37) : null, nB = detail ? tri('nrmB', 140, 0.11) : null;
  const rockTex = (cA2 ? cA1.mix.rgb.mul(cA2.mix.rgb).mul(2.4) : cA1.mix.rgb).toVar();
  const rockH = (cA2 ? cA1.mix.a.mul(0.5).add(cA2.mix.a.mul(0.5)) : cA1.mix.a).toVar();
  let rockGrad: any = triNormal(nA1, 0.55);
  if (nA2 && nB) rockGrad = rockGrad.add(triNormal(nA2, 1.4)).add(triNormal(nB, 0.9));

  // mezcla por altura: donde el manto es fino, los salientes de la roca asoman y la nieve queda en sus huecos
  // y no se sostiene en las facetas empinadas del relieve fino: se queda en repisas y grietas
  const cover = A.r.sub(0.1).div(0.8).sub(rockH.sub(0.5).mul(0.3)).sub(sstep(0.8, 0.5, n0.y).mul(0.14)).toVar();
  const snow = sstep(0.07, 0.2, cover).toVar();
  const rock = snow.oneMinus();
  const ice = A.b.mul(snow).toVar();
  // Nieve: superficie escaneada (ambientCG). Ventisqueros a 260 m y costra de viento con escalones a 64 m; son
  // escalas mayores que las reales a propósito: la cámara está a cientos de metros y lo que se lee es el modelado.
  const sA = tri('snow', 260, 0.21), sB = detail ? tri('snow', 64, 0.63) : null;
  let snowGrad: any = triNormal(sA, 1.5);
  if (sB) snowGrad = snowGrad.add(triNormal(sB, 1.1, 'ba'));
  const nW = normalize(n0.add(rockGrad.mul(rock).mul(0.85)).add(snowGrad.mul(snow).mul(ice.mul(0.4).oneMinus()))).toVar();

  // albedo: colores reales, contenidos
  const rockLum = dot(rockTex, vec3(0.3, 0.5, 0.2));
  // la roca al pie del manto queda húmeda y a su sombra: una franja oscura marca el espesor de la nieve
  const rim = sstep(-0.16, 0.07, cover).mul(rock);
  const rockCol = mix(vec3(rockLum), rockTex, C.a).mul(C.rgb).mul(mix(float(1.0), float(0.6), rim));
  // blanco levemente frío. El tono horneado (hondonadas y canales más grises) se abre para que el manto no se
  // vaya entero al blanco con luz de frente: ahí la forma solo se lee por el tono.
  const snowCol = vec3(0.93, 0.955, 0.99).mul(mix(float(0.74), float(0.93), clamp(A.g.sub(0.8).div(0.13), 0.0, 1.0)));
  // hielo vivo: nieve vieja y dura, algo más oscura y azulada que el manto, con su mismo tono y relieve. No es un
  // parche de otro material: en una imagen casi monocroma un gris plano se lee como un defecto.
  const iceCol = vec3(0.7, 0.8, 0.86).mul(snowCol.g);
  const ground = mix(snowCol, vec3(0.3, 0.32, 0.34), B.a.mul(0.62));
  mat.colorNode = mix(rockCol, mix(ground, iceCol, ice.mul(0.7)), snow);
  mat.roughnessNode = mix(mix(float(0.6), float(0.97), nA1.mix.b), B.b, snow);
  mat.normalNode = transformNormalToView(nW);
  // la roca en sombra no debe quedar plana: las cavidades de la textura reciben menos luz ambiente
  mat.aoNode = ao.mul(mix(float(1.0), sstep(0.15, 0.62, rockH).mul(0.6).add(0.4), rock));

  // términos propios: reflejo del cielo, dispersión de la nieve y destellos
  const V = normalize(cameraPosition.sub(wp));
  const R = reflect(V.negate(), nW);
  const fres = pow(float(1.0).sub(max(dot(nW, V), 0.0)), 5.0);
  const skyRefl = skyColor(normalize(vec3(R.x, abs(R.y).add(0.02), R.z)));
  const iceSpec = skyRefl.mul(mix(float(0.03), float(0.5), fres)).mul(ice).mul(ao);
  // la nieve deja pasar luz: el terminador no cae a negro y los bordes a contraluz se encienden
  const L = env.keyDir;
  const wrap = sstep(-0.45, 0.25, dot(nW, L)).mul(sstep(0.35, -0.2, dot(nW, L)));
  const back = pow(max(dot(V.negate(), L), 0.0), 3.0);
  const sss = env.keyColor.mul(env.keyIntensity).mul(wrap.mul(0.055).add(wrap.mul(back).mul(0.12))).mul(snow).mul(ice.oneMinus());
  // destellos de cristales: celdas diminutas que solo brillan en la dirección especular, y solo de cerca
  const near = float(1.0).div(length(cameraPosition.sub(wp)).div(900.0).add(1.0));
  const cell = floor(wp.mul(1.6));
  const rnd = fract(dot(cell, vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453));
  const H = normalize(V.add(L));
  const glint = sstep(0.985, 1.0, rnd).mul(pow(max(dot(nW, H), 0.0), 60.0)).mul(near.mul(near)).mul(6.0).mul(sstep(1.1, 0.35, length(fwidth(wp))));
  const sparkle = env.keyColor.mul(env.keyIntensity).mul(glint).mul(snow).mul(max(dot(nW, L), 0.0));
  // Nieve en sombra: no es un gris plano. Recibe la luz del cielo y la que rebota de las laderas soleadas de
  // enfrente, que llega desde el lado contrario al sol y modela el relieve del manto.
  const fillDir = normalize(vec3(L.x.negate(), 0.4, L.z.negate()));
  const shade = sstep(0.25, -0.05, dot(n0, L));
  const snowFill = env.skyIrr.mul(snowCol).mul(snow).mul(shade).mul(ao).mul(max(dot(nW, fillDir), 0.0).mul(0.34).add(0.06));
  const dbg = Number(new URLSearchParams(location.search).get('m') ?? 0);
  if (dbg !== 1) mat.emissiveNode = iceSpec.add(sss).add(sparkle).add(snowFill);
  if (dbg === 2) mat.normalNode = transformNormalToView(n0);
  if (dbg === 3) { mat.normalNode = null; mat.colorNode = vec3(0.8); mat.roughnessNode = float(0.9); mat.aoNode = null; mat.emissiveNode = null; }

  const nodes: MountainNodes = { snow, rock, ice, normalWorld: nW };
  /** Texturas de roca definitivas (etapa B de la carga). */
  const setTiles = (col: THREE.Texture, nrm: THREE.Texture, nrmB: THREE.Texture, snowTex: THREE.Texture) => {
    for (const [key, tex] of [['col', col], ['nrm', nrm], ['nrmB', nrmB], ['snow', snowTex]] as const) {
      tiles[key].tex.dispose();
      tiles[key].tex = tex;
      for (const n of tiles[key].nodes) n.value = tex;
    }
  };
  /** Sustituye los mapas de origen del horneado. Hay que llamar a `bake` después. */
  const setMaps = (hero?: THREE.Texture, full?: THREE.Texture, heroMask?: THREE.Texture, fullMask?: THREE.Texture) => {
    for (const [key, tex] of [['hero', hero], ['full', full], ['heroMask', heroMask], ['fullMask', fullMask]] as const) {
      if (!tex) continue;
      srcTex[key].dispose();
      srcTex[key] = tex;
      for (const n of src[key]) n.value = tex;
    }
  };
  /** Tras el horneado definitivo los mapas de origen ya no hacen falta en la GPU (≈ 90 MB). */
  const release = () => { for (const t of Object.values(srcTex)) t.dispose(); };
  return { material: mat, nodes, setMaps, setTiles, bake, release };
}
