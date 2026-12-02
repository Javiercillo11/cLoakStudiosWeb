// @ts-nocheck — TSL: los tipos de @types/three no cubren las cadenas de nodos.
import * as THREE from 'three/webgpu';
import {
  Fn, abs, cameraPosition, fwidth, clamp, cross, dFdx, dFdy, dot, float, floor, fract, length, max, min, mix, normalize, positionWorld,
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
 * Material de la montaña. Mundo blanco: cada superficie se distingue por su respuesta a la luz, no por el color.
 * - Nieve: rugosidad alta, microrrelieve de viento, destellos de cristales y dispersión hacia delante.
 * - Hielo: especular marcado, reflejo del cielo por Fresnel, cuerpo translúcido más oscuro.
 * - Roca: gris hielo con estratos, fracturas y rugosidad irregular.
 * Mapas horneados (RG normal de mundo, B oclusión, A curvatura) en dos escalas: zona central y entorno.
 */
export function createMountainMaterial(terrain: Terrain, noise: NoiseSet, heroMaps: THREE.Texture, fullMaps: THREE.Texture, heroMasks: THREE.Texture, fullMasks: THREE.Texture, forest?: { texture: THREE.Texture; span: number }, detail = true) {
  const half = terrain.half, extent = terrain.meta.extent;
  const heroSpan = (terrain.meta as any).heroSpan ?? 10000, heroHalf = heroSpan / 2;

  // Ruido 3D con interpolación suave. El filtrado lineal de la GPU da pendientes constantes dentro de cada
  // celda, y al derivarlo para iluminar la superficie salen facetas rectangulares. Curvando la fracción con
  // un smoothstep la pendiente es continua entre celdas.
  const STUB = typeof location !== 'undefined' && new URLSearchParams(location.search).get('stub') === 'noise';
  const smooth3D = (tex: THREE.Data3DTexture, size: number, p: any) => {
    if (STUB) return vec4(0.5);
    const q = vec3(p).mul(size).add(0.5);
    const i = floor(q), fr = fract(q);
    const sm = fr.mul(fr).mul(fr.mul(-2.0).add(3.0));
    return texture3D(tex, i.add(sm).sub(0.5).div(size));
  };

  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const wp = positionWorld;

  // ── mapas horneados ────────────────────────────────────────────────────────
  // nodos de textura con valor intercambiable: los mapas de más resolución llegan después y se sustituyen en caliente
  const heroNode = texture(heroMaps, wp.xz.add(heroHalf).div(heroSpan));
  const fullNode = texture(fullMaps, wp.xz.add(half).div(extent));
  const mh = heroNode, mf = fullNode;
  const edge = min(float(heroHalf).sub(abs(wp.x)), float(heroHalf).sub(abs(wp.z)));
  const maps = mix(mf, mh, sstep(0.0, 350.0, edge)).toVar();
  const nxz = maps.rg.mul(2.0).sub(1.0);
  const n0 = normalize(vec3(nxz.x, sqrt(max(float(1.0).sub(dot(nxz, nxz)), 0.02)), nxz.y)).toVar();
  const ao = maps.b;
  // máscaras horneadas: R = espesor del manto de nieve simulado (0–3 m), G = caudal acumulado
  const heroMaskNode = texture(heroMasks, wp.xz.add(heroHalf).div(heroSpan));
  const fullMaskNode = texture(fullMasks, wp.xz.add(half).div(extent));
  const masks = mix(fullMaskNode, heroMaskNode, sstep(0.0, 350.0, edge)).toVar();
  const snowDepth = masks.r;
  const flow = masks.g;

  // ── roca: texturas reales en proyección triplanar ──────────────────────────
  // Los mapas horneados se proyectan en planta y en una pared se estiran; las texturas de roca se proyectan
  // por los tres ejes de mundo y se mezclan según la normal, así que en una pared vertical no se deforman.
  // Dos escalas multiplicadas (46 m y 310 m) rompen la repetición. Las texturas llegan en la etapa B de la
  // carga: hasta entonces hay un gris neutro de 1×1.
  const flat = (r: number, g: number, b: number, a: number) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
  const tiles: Record<string, { tex: THREE.Texture; nodes: any[] }> = {
    col: { tex: flat(150, 140, 125, 128), nodes: [] }, nrm: { tex: flat(128, 128, 200, 255), nodes: [] }, nrmB: { tex: flat(128, 128, 128, 255), nodes: [] },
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
  const triNormal = (t: { x: any; y: any; z: any }, k: number) => {
    const dx = t.x.rg.mul(2.0).sub(1.0), dy = t.y.rg.mul(2.0).sub(1.0), dz = t.z.rg.mul(2.0).sub(1.0);
    return vec3(0.0, dx.y, dx.x).mul(tw.x).add(vec3(dy.x, 0.0, dy.y).mul(tw.y)).add(vec3(dz.x, dz.y, 0.0).mul(tw.z)).mul(k);
  };
  const cA1 = tri('col', 46, 0), nA1 = tri('nrm', 46, 0);
  const cA2 = detail ? tri('col', 310, 0.37) : null, nA2 = detail ? tri('nrm', 310, 0.37) : null, nB = detail ? tri('nrmB', 140, 0.11) : null;
  const rockTex = (cA2 ? cA1.mix.rgb.mul(cA2.mix.rgb).mul(2.4) : cA1.mix.rgb).toVar();
  const rockH = (cA2 ? cA1.mix.a.mul(0.5).add(cA2.mix.a.mul(0.5)) : cA1.mix.a).toVar();
  let rockGrad: any = triNormal(nA1, 0.55);
  if (nA2 && nB) rockGrad = rockGrad.add(triNormal(nA2, 1.4)).add(triNormal(nB, 0.9));
  const curv = maps.a; // > 0,5 convexo (aristas), < 0,5 cóncavo (grietas)

  // ── ruido de mundo (las mismas texturas 3D que las nubes) ───────────────────
  const nBig = smooth3D(noise.shape, 128, wp.div(900.0)).r;
  const nMid = smooth3D(noise.shape, 128, wp.div(140.0).add(0.37)).r;
  const nFineRaw = smooth3D(noise.detail, 32, wp.div(23.0)).r;
  const nMicroRaw = smooth3D(noise.detail, 32, wp.div(3.1).add(0.19)).r;
  const dist = length(cameraPosition.sub(wp));
  const near = float(1.0).div(dist.div(900.0).add(1.0)); // el detalle fino pierde peso con la distancia
  // tamaño del píxel sobre la superficie (m): cada término de detalle se funde antes de hacerse más fino que un píxel
  const footprint = length(fwidth(wp));
  // conservador: un detalle solo cuenta si ocupa varios píxeles; si no, se funde en su media (nada de moteado)
  const lod = (feature: number) => sstep(feature * 0.45, feature * 0.14, footprint);
  const nFine = mix(float(0.5), nFineRaw, lod(4.0));
  const nMicro = mix(float(0.5), nMicroRaw, lod(0.6));

  // ── reparto de nieve, hielo y roca ─────────────────────────────────────────
  const slope = n0.y; // 1 = llano, 0 = pared
  const north = n0.z.negate().mul(0.5).add(0.5); // las caras norte guardan más nieve
  // La nieve está donde la simulación la dejó (nevada por altitud, viento en lo convexo, aludes hasta el ángulo de
  // reposo). El ruido solo deshilacha el borde del manto: el reparto ya no es ruido.
  const ledgeT = wp.y.add(nMid.mul(60.0)).div(31.0);
  // repisas con nieve pegada dentro de la roca; las más finas que un píxel se funden en lugar de centellear
  const ledge = sstep(0.62, 0.9, fract(ledgeT)).mul(sstep(0.02, 0.1, snowDepth)).mul(0.75).mul(sstep(0.14, 0.03, fwidth(ledgeT)));
  // mezcla por altura: donde el manto es fino, los salientes de la roca asoman y la nieve queda en sus huecos
  const snow = max(sstep(0.07, 0.24, snowDepth.add(nMid.sub(0.5).mul(0.1)).add(nFine.sub(0.5).mul(0.06)).add(sstep(0.3, 0.7, curv).mul(-0.03)).sub(rockH.sub(0.5).mul(0.16))), ledge).toVar();
  const rock = snow.oneMinus();
  // hielo: lenguas de glaciar y caras altas barridas por el viento
  const iceZone = sstep(1500.0, 2300.0, wp.y).mul(sstep(0.86, 0.62, slope)).mul(sstep(0.52, 0.66, nBig.mul(0.6).add(nMid.mul(0.4))));
  const ice = iceZone.mul(snow).mul(0.85).toVar();

  // ── microrrelieve por derivadas de pantalla ────────────────────────────────
  // estratos: bandas de espesor irregular que siguen el buzamiento, sin líneas regulares
  const dipY = wp.y.add(wp.x.mul(0.16)).sub(wp.z.mul(0.09)).add(nBig.mul(190.0)).add(nMid.mul(42.0));
  const strataT = dipY.div(13.0);
  const sf = fract(strataT);
  const bedHard = fract(floor(strataT).mul(0.6180339)); // cada estrato resiste distinto
  const strata = sstep(0.0, 0.55, sf).mul(sstep(1.0, 0.82, sf)).mul(bedHard.mul(0.8).add(0.2)).mul(lod(7.0));
  const sf2 = fract(dipY.div(2.7));
  const strataFine = sstep(0.0, 0.6, sf2).mul(sstep(1.0, 0.8, sf2)).mul(lod(1.6));
  // fracturas verticales: ruido estirado en altura
  // Relieve por ruido Perlin calculado en el shader: continuo en valor y en pendiente, sin rejilla que se
  // delate al iluminarlo. (Las texturas 3D de ruido se quedan para máscaras y tonos, donde no se derivan.)
  const pn = (p: any) => (STUB ? float(0.5) : mx_noise_float(p).mul(0.5).add(0.5));
  const frac1 = pn(vec3(wp.x.div(2.2), wp.y.div(15.0), wp.z.div(2.2)));
  const fractures = sstep(0.35, 0.6, frac1).mul(lod(3.0));
  const sastrugi = mix(float(0.5), pn(vec3(wp.x.div(14.0), wp.y.div(30.0), wp.z.div(7.0))), lod(6.0)); // estrías de viento
  const rockMid = pn(wp.div(19.0).add(3.1));
  const rockFine = mix(float(0.5), pn(wp.div(3.4).add(11.7)), lod(3.0));
  // el grano de la roca lo ponen las texturas; por derivadas solo quedan los estratos y las fracturas grandes
  const hRock = rockMid.mul(1.0).add(strata.mul(1.7)).add(fractures.mul(1.2));
  // la nieve no es una lámina lisa: canales de aludes que bajan por la línea de máxima pendiente, lomas de
  // acumulación y ondas de viento. Sin este relieve una pala uniforme se lee como un recorte de la montaña.
  // Los canales bajan en abanico desde la cima: se parametrizan por el ángulo alrededor del eje de la montaña
  // y por la altura. (Usar la normal de cada píxel para orientar el ruido daba un moiré con forma de curvas de
  // nivel: la fase dependía de posiciones de miles de metros multiplicadas por giros minúsculos.)
  const radial = normalize(wp.xz.add(vec2(0.001, 0.0)));
  const steepSnow = sstep(0.93, 0.7, slope);
  // un ruido lento desvía y parte los canales: ninguno baja recto ni a intervalos iguales
  const wander = smooth3D(noise.shape, 128, wp.div(vec3(1400.0, 1900.0, 1400.0)).add(0.27)).r.sub(0.5);
  const rc = radial.add(vec2(wander, wander.negate()).mul(0.14));
  const runnels = pn(vec3(rc.x.mul(30.0), rc.y.mul(30.0), wp.y.div(300.0)));
  const runnelsFine = mix(float(0.5), pn(vec3(rc.x.mul(84.0), rc.y.mul(84.0), wp.y.div(140.0)).add(4.2)), lod(10.0));
  // los canales se forman en palas anchas, no en todas partes por igual
  const fluted = steepSnow.mul(sstep(0.4, 0.6, smooth3D(noise.shape, 128, wp.div(vec3(3300.0, 4700.0, 3300.0)).add(0.88)).r));
  const drifts = pn(wp.div(vec3(52.0, 120.0, 52.0)).add(5.9));
  const hSnow = sastrugi.mul(0.9)
    .add(runnels.mul(6.0).mul(fluted)).add(runnelsFine.mul(0.7).mul(fluted))
    .add(drifts.mul(11.0)).add(rockMid.mul(2.2))
    .add(nFine.mul(0.22).mul(near)).add(nMicro.mul(0.06).mul(near));
  const hIce = rockMid.mul(0.5).add(rockFine.mul(0.2).mul(near));
  // el relieve de roca solo cuenta donde la roca domina: en la transición no deja líneas de estrato sobre la nieve
  const h = mix(hRock, mix(hSnow, hIce, ice), sstep(0.0, 0.45, snow));
  const sx = dFdx(wp), sy = dFdy(wp);
  const r1 = cross(sy, n0), r2 = cross(n0, sx);
  const det = dot(sx, r1);
  const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
  const nBump = normalize(abs(det).mul(n0).sub(grad));
  const nW = normalize(nBump.add(rockGrad.mul(rock).mul(0.85))).toVar();

  // ── albedo: colores reales, contenidos ─────────────────────────────────────
  const band = fract(floor(strataT.div(2.0)).mul(0.754877));
  const crack = sstep(0.5, 0.2, curv); // grietas más oscuras
  // gneis pardo con bandas más claras y más oscuras; a gran escala alterna con una roca más gris
  const rockLum = dot(rockTex, vec3(0.3, 0.5, 0.2));
  const brown = mix(vec3(rockLum), rockTex, 0.7).mul(vec3(0.74, 0.66, 0.6)).mul(mix(float(0.55), float(1.15), band.mul(0.6).add(nMid.mul(0.4))));
  const grey = vec3(0.6, 0.62, 0.66).mul(rockLum);
  const rockCol = mix(brown, grey, sstep(0.42, 0.62, nBig))
    .mul(mix(float(1.0), float(0.6), crack.mul(0.7)))
    // regueros: el agua de fusión oscurece los canales por donde baja
    .mul(mix(float(1.0), float(0.72), sstep(0.3, 0.55, flow)));
  // nieve: blanco levemente frío; los canales y hondonadas algo más grises que las lomas barridas
  const snowTone = mix(float(0.8), float(0.93), sastrugi.mul(0.25).add(nBig.mul(0.15)).add(mix(float(0.6), runnels.mul(0.5).add(runnelsFine.mul(0.5)), steepSnow).mul(0.35)).add(sstep(0.3, 0.62, curv).mul(0.25)));
  const snowCol = vec3(0.93, 0.955, 0.99).mul(snowTone);
  // hielo de glaciar: azul verdoso apagado, más oscuro que la nieve
  const iceCol = vec3(0.5, 0.67, 0.76).mul(mix(float(0.5), float(0.78), nMid));
  // bajo el bosque la nieve queda en sombra y salpicada de ramas: de lejos la masa de árboles se lee en gris
  const canopy = forest ? texture(forest.texture, wp.xz.div(forest.span).add(0.5)).r.mul(sstep(0.25, 0.6, nFine.mul(0.5).add(nMid.mul(0.5)).add(0.15))) : float(0.0);
  const ground = mix(snowCol, vec3(0.3, 0.32, 0.34), canopy.mul(0.62));
  mat.colorNode = mix(rockCol, mix(ground, iceCol, ice), snow);

  // ── rugosidad: lo que diferencia los materiales ────────────────────────────
  const rockRough = mix(float(0.6), float(0.97), nA1.mix.b);
  const snowRough = mix(float(0.82), float(0.97), nMicro);
  const iceRough = mix(float(0.12), float(0.34), nFine);
  mat.roughnessNode = mix(rockRough, mix(snowRough, iceRough, ice), snow);
  mat.normalNode = transformNormalToView(nW);
  // la roca en sombra no debe quedar plana: las cavidades de la textura reciben menos luz ambiente
  mat.aoNode = mix(float(1.0), ao, 0.9).mul(mix(float(1.0), sstep(0.15, 0.62, rockH).mul(0.6).add(0.4), rock));

  // ── términos propios: reflejo del cielo, dispersión de la nieve y destellos ──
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
  // destellos de cristales: celdas diminutas que solo brillan en la dirección especular
  const cell = floor(wp.mul(1.6));
  const rnd = fract(dot(cell, vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453));
  const H = normalize(V.add(L));
  const glint = sstep(0.985, 1.0, rnd).mul(pow(max(dot(nW, H), 0.0), 60.0)).mul(near.mul(near)).mul(6.0).mul(lod(2.5));
  const sparkle = env.keyColor.mul(env.keyIntensity).mul(glint).mul(snow).mul(max(dot(nW, L), 0.0));
  const dbg = Number(new URLSearchParams(location.search).get('m') ?? 0);
  if (dbg !== 1) mat.emissiveNode = iceSpec.add(sss).add(sparkle);
  if (dbg === 2) mat.normalNode = transformNormalToView(n0);
  if (dbg === 3) { mat.normalNode = null; mat.colorNode = vec3(0.8); mat.roughnessNode = float(0.9); mat.aoNode = null; mat.emissiveNode = null; }

  const nodes: MountainNodes = { snow, rock, ice, normalWorld: nW };
  /** Texturas de roca definitivas (etapa B de la carga). */
  const setTiles = (col: THREE.Texture, nrm: THREE.Texture, nrmB: THREE.Texture) => {
    for (const [key, tex] of [['col', col], ['nrm', nrm], ['nrmB', nrmB]] as const) {
      tiles[key].tex.dispose();
      tiles[key].tex = tex;
      for (const n of tiles[key].nodes) n.value = tex;
    }
  };
  const setMaps = (hero?: THREE.Texture, full?: THREE.Texture, heroMask?: THREE.Texture, fullMask?: THREE.Texture) => {
    if (hero) { heroNode.value.dispose(); heroNode.value = hero; }
    if (full) { fullNode.value.dispose(); fullNode.value = full; }
    if (heroMask) { heroMaskNode.value.dispose(); heroMaskNode.value = heroMask; }
    if (fullMask) { fullMaskNode.value.dispose(); fullMaskNode.value = fullMask; }
  };
  return { material: mat, nodes, setMaps, setTiles };
}
