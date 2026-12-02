// Mallas de la montaña a partir del mapa de alturas de alta densidad, con triangulación adaptativa RTIN
// (red irregular de triángulos rectángulos, algoritmo «Martini»): más triángulos donde el relieve los pide.
//
//   mountain_lod0/1/2.glb   zona central (10 km): ≈400.000 / 120.000 / 30.000 triángulos
//   around.glb              entorno (24 km) con el centro recortado: ≈90.000 triángulos
//
// Solo posiciones: las normales salen de los mapas horneados y las UV de la posición de mundo.
// Salida: assets-src/meshes/*.glb (sin comprimir). tools/assets/build.mjs los pasa a meshopt.
// Uso: node tools/terrain/mesh.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const meta = JSON.parse(readFileSync(resolve(ROOT, 'public/assets/terrain/terrain.json'), 'utf8'));
const read = (file) => { const b = readFileSync(resolve(ROOT, 'assets-src/terrain', file)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };

/** Remuestrea un campo n×n (centros de celda) a una rejilla de vértices g×g que cubre todo el lado. */
function toVertexGrid(F, n, g) {
  const out = new Float32Array(g * g);
  for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
    const fx = Math.min(n - 1, Math.max(0, (i / (g - 1)) * n - 0.5)), fy = Math.min(n - 1, Math.max(0, (j / (g - 1)) * n - 0.5));
    const ix = Math.min(n - 2, Math.floor(fx)), iy = Math.min(n - 2, Math.floor(fy)), tx = fx - ix, ty = fy - iy, k = iy * n + ix;
    out[j * g + i] = (F[k] * (1 - tx) + F[k + 1] * tx) * (1 - ty) + (F[k + n] * (1 - tx) + F[k + n + 1] * tx) * ty;
  }
  return out;
}

/** Martini: errores de aproximación por vértice para una rejilla (2^k + 1)². */
class Rtin {
  constructor(grid, size) {
    this.grid = grid; this.size = size;
    const tile = size - 1;
    this.numTriangles = tile * tile * 2 - 2;
    this.numParents = this.numTriangles - tile * tile;
    const coords = (this.coords = new Uint16Array(this.numTriangles * 4));
    for (let i = 0; i < this.numTriangles; i++) {
      let id = i + 2, ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0;
      if (id & 1) { bx = by = cx = tile; } else { ax = ay = cy = tile; }
      while ((id >>= 1) > 1) {
        const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
        if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
        cx = mx; cy = my;
      }
      const k = i * 4;
      coords[k] = ax; coords[k + 1] = ay; coords[k + 2] = bx; coords[k + 3] = by;
    }
    const errors = (this.errors = new Float32Array(size * size));
    for (let i = this.numTriangles - 1; i >= 0; i--) {
      const k = i * 4, ax = coords[k], ay = coords[k + 1], bx = coords[k + 2], by = coords[k + 3];
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1, cx = mx + my - ay, cy = my + ax - mx;
      const mid = my * size + mx;
      const err = Math.abs((grid[ay * size + ax] + grid[by * size + bx]) / 2 - grid[mid]);
      if (err > errors[mid]) errors[mid] = err;
      if (i < this.numParents) {
        const l = ((ay + cy) >> 1) * size + ((ax + cx) >> 1), r = ((by + cy) >> 1) * size + ((bx + cx) >> 1);
        errors[mid] = Math.max(errors[mid], errors[l], errors[r]);
      }
    }
  }

  /** Triángulos (índices de vértice de la rejilla) con error máximo dado. `keep(x, y)` descarta zonas. */
  mesh(maxError, keep) {
    const { size, errors } = this, max = size - 1;
    const tris = [];
    const stack = [0, 0, max, max, max, 0, max, max, 0, 0, 0, max];
    while (stack.length) {
      const cy = stack.pop(), cx = stack.pop(), by = stack.pop(), bx = stack.pop(), ay = stack.pop(), ax = stack.pop();
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && errors[my * size + mx] > maxError) {
        stack.push(cx, cy, ax, ay, mx, my, bx, by, cx, cy, mx, my);
      } else if (!keep || keep(ax, ay) || keep(bx, by) || keep(cx, cy)) {
        tris.push(ay * size + ax, by * size + bx, cy * size + cx);
      }
    }
    return tris;
  }

  /** Busca el error que da aproximadamente `target` triángulos. */
  forBudget(target, keep) {
    let lo = 0.01, hi = 400, best = null;
    for (let it = 0; it < 22; it++) {
      const mid = Math.sqrt(lo * hi), t = this.mesh(mid, keep);
      if (t.length / 3 > target) lo = mid; else { hi = mid; best = { tris: t, error: mid }; }
    }
    return best;
  }
}

/** GLB mínimo: una malla con POSITION (float32) e índices uint32. Ejes: x = este, y = arriba, z = sur. */
function glb(name, positions, indices) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let c = 0; c < 3; c++) { min[c] = Math.min(min[c], positions[i + c]); max[c] = Math.max(max[c], positions[i + c]); }
  const pb = Buffer.from(positions.buffer, positions.byteOffset, positions.byteLength), ib = Buffer.from(indices.buffer, indices.byteOffset, indices.byteLength);
  const json = {
    asset: { version: '2.0', generator: 'espiral tools/terrain/mesh.mjs' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }],
    buffers: [{ byteLength: pb.length + ib.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pb.length, target: 34962 }, { buffer: 0, byteOffset: pb.length, byteLength: ib.length, target: 34963 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
  };
  let jb = Buffer.from(JSON.stringify(json));
  jb = Buffer.concat([jb, Buffer.alloc((4 - (jb.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat([pb, ib]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jb.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jb.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, jb, bh, bin]);
}

/** Compacta los vértices usados y escribe el archivo. */
const hash3 = (x, y, z) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), u), l(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), u), v),
    l(l(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), u), l(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), u), v), w);
}
/**
 * Relieve 3D de las paredes: un mapa de alturas no puede tener extraplomos ni repisas voladas. En las caras de más
 * de ~50° cada vértice se desplaza en horizontal, hacia fuera o hacia dentro, siguiendo los estratos y un ruido
 * de bloques. Devuelve [dx, dz] en metros. La amplitud queda por debajo del paso de la rejilla: no hay pliegues.
 */
function wallOffset(grid, size, span, v) {
  const i = v % size, j = Math.floor(v / size);
  if (i < 2 || j < 2 || i > size - 3 || j > size - 3) return [0, 0];
  const sp = span / (size - 1);
  const gx = (grid[v + 1] - grid[v - 1]) / (2 * sp), gz = (grid[v + size] - grid[v - size]) / (2 * sp), sl = Math.hypot(gx, gz);
  const t = Math.min(1, Math.max(0, (sl - 1.2) / 0.8)), wall = t * t * (3 - 2 * t);
  if (wall <= 0) return [0, 0];
  const x = (i / (size - 1) - 0.5) * span, z = (j / (size - 1) - 0.5) * span, y = grid[v];
  const dip = y + 0.16 * x - 0.09 * z;
  const beds = Math.sin(dip / 9.5) * 0.6 + Math.sin(dip / 23 + 1.3) * 0.4; // bancos duros que sobresalen
  const blocks = vnoise3(x / 26, y / 40, z / 26) - 0.5;
  const amount = wall * (2.6 * beds + 4.2 * blocks) * Math.min(1, sp / 4.9 + 0.2);
  return [(-gx / sl) * amount, (-gz / sl) * amount];
}

function write(name, tris, grid, size, span, yOffset = 0, walls = false) {
  const remap = new Int32Array(size * size).fill(-1);
  const pos = [], flat = [], idx = new Uint32Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    const v = tris[i];
    if (remap[v] < 0) {
      remap[v] = pos.length / 3;
      const [ox, oz] = walls ? wallOffset(grid, size, span, v) : [0, 0];
      flat.push(((v % size) / (size - 1) - 0.5) * span, (Math.floor(v / size) / (size - 1) - 0.5) * span);
      pos.push(((v % size) / (size - 1) - 0.5) * span + ox, grid[v] + yOffset, (Math.floor(v / size) / (size - 1) - 0.5) * span + oz);
    }
    idx[i] = remap[v];
  }
  // Orientación: las caras deben mirar hacia arriba (normal con y > 0) o la web las descarta y se ve el interior.
  // Se comprueba triángulo a triángulo en lugar de suponer el orden que da la triangulación.
  let flipped = 0;
  for (let i = 0; i < idx.length; i += 3) {
    // con las posiciones en planta, sin el relieve de pared: un extraplomo mira hacia abajo y su cara es correcta
    const a = idx[i] * 2, b = idx[i + 1] * 2, c = idx[i + 2] * 2;
    const ny = (flat[b + 1] - flat[a + 1]) * (flat[c] - flat[a]) - (flat[b] - flat[a]) * (flat[c + 1] - flat[a + 1]);
    if (ny < 0) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; flipped++; }
  }
  if (flipped) console.log(`  ${flipped} triángulos reorientados hacia arriba`);
  mkdirSync(resolve(ROOT, 'assets-src/meshes'), { recursive: true });
  writeFileSync(resolve(ROOT, `assets-src/meshes/${name}.glb`), glb(name, new Float32Array(pos), idx));
  console.log(`${name}: ${tris.length / 3} triángulos, ${pos.length / 3} vértices`);
}

console.time('zona central');
{
  const G = 2049, grid = toVertexGrid(read('hero.f32'), meta.heroSize, G);
  const rtin = new Rtin(grid, G);
  for (const [name, budget] of [['mountain_lod0', 1000000], ['mountain_lod1', 120000], ['mountain_lod2', 30000]]) {
    const m = rtin.forBudget(budget);
    console.log(`  error máximo ${m.error.toFixed(2)} m`);
    write(name, m.tris, grid, G, meta.heroSpan, 0, true);
  }
}
console.timeEnd('zona central');

console.time('entorno');
{
  const G = 2049, grid = toVertexGrid(read('full.f32'), meta.fullSize, G);
  const rtin = new Rtin(grid, G);
  // se conserva lo que queda fuera de la zona central, con 200 m de solape bajo ella
  const inner = (meta.heroSpan / 2 - 200) / meta.extent;
  const keep = (x, y) => Math.abs(x / (G - 1) - 0.5) > inner || Math.abs(y / (G - 1) - 0.5) > inner;
  const m = rtin.forBudget(90000, keep);
  console.log(`  error máximo ${m.error.toFixed(2)} m`);
  // medio metro por debajo: en el solape manda la malla central
  write('around', m.tris, grid, G, meta.extent, -0.5);
}
console.timeEnd('entorno');
