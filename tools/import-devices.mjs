// Adapta los modelos de Sketchfab a la escena: tapa con bisagra, pantallas con UV propias
// y materiales ajustados al fondo negro. Conservan las marcas que traen los modelos (decisión del cliente).
// Uso: node tools/import-devices.mjs <laptop_free.glb> <apple_iphone_18_pro_max_black_2026.glb>
// Autoría: «Laptop (FREE)», Brandon Westlake · «Apple iPhone 18 Pro Max Black 2026», extraakash.
// Licencia de ambos: Sketchfab Standard (https://sketchfab.com/licenses).
import { stat } from 'node:fs/promises';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join, meshopt, prune, quantize, reorder, simplify, textureCompress, transformPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [laptopSrc, phoneSrc] = process.argv.slice(2);
if (!phoneSrc) throw new Error('Faltan las rutas de los dos modelos');
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

/** Documento nuevo con utilidades para copiar piezas ya colocadas en su sitio. */
function builder(name) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const root = doc.createNode(name);
  doc.createScene().addChild(root);
  const mats = new Map();
  const texs = new Map();
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const tex = (t, images) => {
    if (!t) return null;
    if (!texs.has(t)) texs.set(t, doc.createTexture(t.getName()).setImage(images?.get(t) ?? t.getImage()).setMimeType(images?.has(t) ? 'image/png' : t.getMimeType()));
    return texs.get(t);
  };
  return {
    doc, root,
    material(src, images) {
      if (!mats.has(src)) {
        const m = doc.createMaterial(src.getName()).setBaseColorFactor(src.getBaseColorFactor()).setMetallicFactor(src.getMetallicFactor())
          .setRoughnessFactor(src.getRoughnessFactor()).setAlphaMode(src.getAlphaMode()).setDoubleSided(src.getDoubleSided()).setNormalScale(src.getNormalScale());
        m.setBaseColorTexture(tex(src.getBaseColorTexture(), images)).setMetallicRoughnessTexture(tex(src.getMetallicRoughnessTexture(), images))
          .setNormalTexture(tex(src.getNormalTexture(), images)).setOcclusionTexture(tex(src.getOcclusionTexture(), images));
        mats.set(src, m);
      }
      return mats.get(src);
    },
    plain: (n, color, rough = 0.2) => doc.createMaterial(n).setBaseColorFactor(color).setMetallicFactor(0).setRoughnessFactor(rough),
    /** Copia una primitiva pasando cada punto por `f` (y las normales por `g`). `keep` filtra triángulos. */
    copy(node, prim, material, f, g, keep = () => true) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0');
      const src = prim.getIndices().getArray();
      const map = new Map(), idx = [], p = [], n = [], u = [];
      for (let i = 0; i < src.length; i += 3) {
        if (!keep(src[i])) continue;
        for (let k = 0; k < 3; k++) {
          const v = src[i + k];
          if (!map.has(v)) {
            map.set(v, map.size);
            p.push(...f(P.getElement(v, [])));
            n.push(...g(N.getElement(v, [])));
            u.push(...(U ? U.getElement(v, []) : [0, 0]));
          }
          idx.push(map.get(v));
        }
      }
      this.add(node, material, p, n, u, idx);
    },
    add(node, material, p, n, u, idx, meshName = node.getName()) {
      const mesh = node.getMesh() ?? doc.createMesh(meshName);
      node.setMesh(mesh.addPrimitive(doc.createPrimitive().setMaterial(material).setIndices(acc('SCALAR', new Uint32Array(idx)))
        .setAttribute('POSITION', acc('VEC3', new Float32Array(p))).setAttribute('NORMAL', acc('VEC3', new Float32Array(n)))
        .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(u)))));
    },
    node: (n, parent = root) => { const x = doc.createNode(n); parent.addChild(x); return x; },
  };
}

/** Componente conexa de cada vértice, soldando por posición. */
function components(prim) {
  const P = prim.getAttribute('POSITION'), I = prim.getIndices().getArray();
  const ids = new Map(), id = [];
  for (let i = 0; i < P.getCount(); i++) {
    const k = P.getElement(i, []).map((x) => x.toFixed(2)).join();
    if (!ids.has(k)) ids.set(k, ids.size);
    id.push(ids.get(k));
  }
  const up = [...ids.values()];
  const find = (x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (let i = 0; i < I.length; i += 3) for (const k of [1, 2]) up[find(id[I[i]])] = find(id[I[i + k]]);
  return (v) => find(id[v]);
}

/** El metal original es un espejo y reflejaría el plató oscuro: se satina subiendo la rugosidad (canal G). */
async function satin(texture, min) {
  const { data, info } = await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 1; i < data.length; i += 4) data[i] = min + (data[i] * (255 - min)) / 255;
  return sharp(data, { raw: info }).png().toBuffer();
}

const save = async (doc, file, size) => {
  await doc.transform(
    dedup(), prune({ keepAttributes: true }), weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.4, error: 0.0004 }),
    join({ keepNamed: true }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 82 }),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  await io.write(file, doc);
  console.log(file, `${((await stat(file)).size / 1024).toFixed(0)} KB`);
};

// ---------- Portátil ----------
{
  const src = await io.read(laptopSrc);
  // El archivo trae un segundo portátil cerrado (malla 0) que no se usa.
  const [, body, keys] = src.getRoot().listMeshes().map((m) => m.listPrimitives()[0]);
  const part = components(body);
  const P = body.getAttribute('POSITION');
  let top = 0;
  for (let i = 0; i < P.getCount(); i++) if (P.getElement(i, [])[2] > P.getElement(top, [])[2]) top = i;
  const lidId = part(top);

  const K = 3.126 / 220.17; // mismo ancho que el portátil anterior
  const place = ([x, y, z]) => [x * K, (z + 2.94) * K, -y * K];
  const turn = ([x, y, z]) => [x, z, -y];
  // La tapa viene abierta 102,2°: se guarda cerrada, girada sobre la bisagra.
  const OPEN = Math.PI / 2 + Math.atan2(0.2109, 0.9775);
  const hinge = place([0, 68, 0.5]);
  const [c, s] = [Math.cos(OPEN), Math.sin(OPEN)];
  const rot = ([x, y, z]) => [x, y * c - z * s, y * s + z * c];
  const close = (p) => rot(place(p).map((v, i) => v - hinge[i]));

  const mr = body.getMaterial().getMetallicRoughnessTexture();
  const images = new Map([[mr, await satin(mr, 105)]]);

  const b = builder('Laptop');
  const metal = b.material(body.getMaterial(), images);
  b.copy(b.node('Laptop_Base'), body, metal, place, turn, (v) => part(v) !== lidId);
  const keyMat = b.material(keys.getMaterial(), images).setName('Dev_KeyTop');
  keyMat.setEmissiveTexture(keyMat.getBaseColorTexture()).setEmissiveFactor([1, 1, 1]);
  b.copy(b.node('Laptop_Keys'), keys, keyMat, place, turn);
  // Piezas cerradas: sin doble cara. En las teclas, los mapas de relieve y brillo no se aprecian y cuestan.
  metal.setDoubleSided(false).setOcclusionTexture(null);
  keyMat.setDoubleSided(false).setOcclusionTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setRoughnessFactor(0.6);
  const lid = b.node('Laptop_Lid').setTranslation(hinge);
  b.copy(b.node('Laptop_LidShell', lid), body, metal, close, (n) => rot(turn(n)), (v) => part(v) === lidId);

  // Zona iluminada, medida sobre la textura del original (25-291 × 27-472 px); dentro, un 16:9 centrado.
  const W = 204.9, H = (W * 9) / 16;
  const along = [0.2109, 0.9775]; // dirección de la pantalla hacia arriba (y, z)
  const out = [-0.9775, 0.2109];
  const up0 = (0.276 - 0.1543) * 457.6;
  const plate = (lift) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([sx, sy]) => {
    const t = up0 + (sy * H) / 2;
    return close([0.6 + (sx * W) / 2, 72.5 + along[0] * t + out[0] * lift, 14.5 + along[1] * t + out[1] * lift]);
  });
  const down = [0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0];
  const uv = [0, 1, 1, 1, 1, 0, 0, 0];
  b.add(b.node('Laptop_Screen', lid), b.plain('Dev_Screen', [0, 0, 0, 1]), plate(0.15), down, uv, [0, 1, 2, 0, 2, 3]);
  b.add(b.node('Laptop_Glass', lid), b.plain('Dev_Glass', [0, 0, 0, 1], 0.05), plate(0.25), down, uv, [0, 1, 2, 0, 2, 3]);

  console.log('LID_OPEN', -OPEN);
  await save(b.doc, 'public/assets/3d/laptop.glb', 1024);
}

// ---------- Móvil ----------
{
  const src = await io.read(phoneSrc);
  const K = 2.09 / 0.16336;
  const place = ([x, y, z]) => [x * K, (y - 0.08166) * K, z * K];
  const same = (n) => n;
  const b = builder('Phone');
  // Fuera lo que queda tapado por la isla de la pantalla. La manzana trasera se conserva (decisión del cliente).
  // El marco, un punto más claro que el original: sobre el fondo negro de la web se perdía.
  for (const m of src.getRoot().listMaterials()) if (/Side_Panel$/.test(m.getName())) m.setBaseColorFactor([0.13, 0.13, 0.14, 1]);
    else if (/_Apple$/.test(m.getName())) m.setBaseColorFactor([0.55, 0.55, 0.58, 1]).setMetallicFactor(1).setRoughnessFactor(0.3);
  const skip = /^(Front_Cam|Front_Sensor|Gradient)/;
  let panelZ = 0;
  const shell = b.node('Phone_Body');
  for (const node of src.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    const name = node.getParentNode().getName();
    for (const prim of node.getMesh().listPrimitives()) {
      const P = prim.getAttribute('POSITION');
      transformPrimitive(prim, node.getWorldMatrix());
      const [lo, hi] = [P.getMin([]), P.getMax([])];
      if (skip.test(name)) continue;
      if (name.startsWith('Front_Screen')) {
        panelZ = hi[2] + 0.00002;
        const flat = ([x, y]) => place([x, y, panelZ]);
        for (const [n, lift, mat] of [['Phone_Screen', 0, b.plain('Dev_Screen', [0, 0, 0, 1])], ['Phone_Glass', 0.0004, b.plain('Dev_Glass', [0, 0, 0, 1], 0.05)]]) {
          const U = prim.getAttribute('TEXCOORD_0');
          for (let i = 0; i < P.getCount(); i++) {
            const [x, y] = P.getElement(i, []);
            U.setElement(i, [(x - lo[0]) / (hi[0] - lo[0]), (hi[1] - y) / (hi[1] - lo[1])]);
          }
          b.copy(b.node(n), prim, mat, (p) => { const q = flat(p); q[2] += lift; return q; }, same);
        }
        continue;
      }
      b.copy(shell, prim, b.material(prim.getMaterial()), place, same);
    }
  }
  // Isla de la cámara frontal.
  const [cx, cy, hw, r] = [0, 0.1555, 0.0092, 0.0036];
  const ring = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ring.push([cx + Math.sign(Math.cos(a) || 1) * (hw - r) + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  const pts = [[cx, cy], ...ring].flatMap(([x, y]) => { const q = place([x, y, panelZ]); q[2] += 0.0002; return q; });
  const n = ring.length + 1;
  b.add(b.node('Phone_Island'), b.plain('Dev_Bezel', [0, 0, 0, 1], 0.9), pts, Array(n).fill([0, 0, 1]).flat(), Array(n * 2).fill(0), Array.from({ length: 48 }, (_, i) => [0, i + 1, i + 2]).flat());

  await save(b.doc, 'public/assets/3d/phone.glb', 512);
}
