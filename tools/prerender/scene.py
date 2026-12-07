# Espiral · prueba de prerrenderizado: la escena de la cima en Cycles (trazado de rayos).
#
# Monta la escena desde cero en cada ejecución (no depende de ningún .blend) y renderiza los fotogramas pedidos:
#   - montaña: recorte de assets-src/terrain/hero.f32 (el mismo relieve que usa la web, celdas de 2,44 m)
#   - roca: texturas de Poly Haven (CC0) en 4K, proyección triplanar a varias escalas
#   - nieve: espesor calculado del relieve (pendiente, concavidades), con volumen propio sobre la roca
#   - mar de nubes: malla cerrada con relieve y un volumen dentro
#   - luz: cielo físico de Blender con el sol donde lo pone la web en cada fotograma
#
# Uso (desde WSL, Blender de Windows sin interfaz):
#   node --experimental-transform-types tools/prerender/camera.mjs 0.012 0.092 161
#   blender.exe -b --factory-startup --python tools/prerender/scene.py -- --frames 0,80,160 --width 960 --height 540
#
# Ejes: la web usa x este, y arriba, z sur; Blender X este, Y norte, Z arriba → (x, −z, y).
import argparse
import json
import math
import os
import shutil
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = lambda *a: os.path.join(ROOT, *a)

ap = argparse.ArgumentParser()
ap.add_argument('--camera', default=P('media', 'prerender', 'camera.json'))
ap.add_argument('--out', default=P('media', 'prerender', 'frames'))
ap.add_argument('--frames', default='0', help='índices: "0,40,80", "0-160", "0-160:4" o "all"')
ap.add_argument('--width', type=int, default=960)
ap.add_argument('--height', type=int, default=540)
ap.add_argument('--samples', type=int, default=64)
ap.add_argument('--device', default='GPU', choices=['GPU', 'CPU'])
ap.add_argument('--clouds', default='volume', choices=['volume', 'none'])
ap.add_argument('--exposure', type=float, default=-3.3)
ap.add_argument('--dice', type=float, default=1.5, help='tamaño en píxeles de los micropolígonos de la roca')
ap.add_argument('--volume-bounces', type=int, default=8)
ap.add_argument('--noise', type=float, default=0.03, help='umbral de ruido del muestreo adaptativo')
ap.add_argument('--snow', type=float, default=1.0, help='multiplicador del espesor de nieve')
ap.add_argument('--debug', default='', help='pinta un valor intermedio: pos, thick, mask, weights, hmid')
ap.add_argument('--portrait', action='store_true', help='usa el campo de visión del móvil en vertical')
ap.add_argument('--skip-existing', action='store_true')
ap.add_argument('--save-blend', default='')
ap.add_argument('--prefix', default='f')
ap.add_argument('--crop', type=float, default=1300.0, help='semilado del recorte de la montaña con detalle (m)')
ap.add_argument('--crop-auto', action='store_true',
                help='centra el recorte en la cara de la montaña que ven los fotogramas pedidos (no en el eje)')
ap.add_argument('--open-keys', default='', help='apertura del mar de nubes según p: "0.395:1,0.43:0.52,0.47:0.26"')
ap.add_argument('--sun-keys', default='', help='sol (1) o cielo cubierto (0) según p: "0.395:0,0.47:1"')
ap.add_argument('--base-step', type=int, default=4, help='resolución del relieve fuera del recorte (celdas de 11,7 m × n)')
ap.add_argument('--cloud-radius', type=float, default=70000.0, help='radio de las capas de nubes (m)')
ap.add_argument('--volume-step-rate', type=float, default=1.0, help='paso de integración de los volúmenes (más = más rápido)')
ap.add_argument('--no-sea-shadow', action='store_true', help='el mar de nubes no proyecta sombra (cámara por debajo)')
ap.add_argument('--step', type=int, default=1, help='toma una de cada n celdas del relieve (recortes grandes)')
ap.add_argument('--dice-frame', type=int, default=-1, help='muestra de la cámara de troceado (−1: la del centro)')
ap.add_argument('--low-band', action='store_true', help='añade la capa baja de nubes (1.380–1.600 m)')
ap.add_argument('--below', action='store_true', help='cámara bajo el mar de nubes: luz de cielo cubierto')
ap.add_argument('--valley-fog', action='store_true', help='niebla del valle (techo ≈ 680 m): el cambio a tiempo real')
ap.add_argument('--forest', action='store_true', help='bosque de abetos en las laderas bajas (mismo reparto que la web)')
ap.add_argument('--forest-near', type=float, default=0.0,
                help='también abetos a menos de estos metros de la cámara, fuera del recorte (el fondo del valle del final)')
ap.add_argument('--open', type=float, default=1.0, help='cobertura del mar de nubes (1 = cerrado)')
ap.add_argument('--low-cover', type=float, default=1.0, help='cobertura de la capa baja (1 = cerrada)')
ap.add_argument('--banks', default='', help='bancos seguros donde se cambia de tramo: "mar:inicio", "valle:fin" o "mar:x;y;z" (web)')
ap.add_argument('--valley-cover', type=float, default=1.0, help='cobertura de la niebla del valle')
ap.add_argument('--overcast', type=float, default=5.0, help='luminancia del cielo cubierto bajo las nubes (con --below)')
ap.add_argument('--transparent', action='store_true', help='cielo transparente (RGBA): la web pone cielo y nubes en tiempo real')
ap.add_argument('--mask', action='store_true', help='máscara de nube: blanco la montaña, negro nube y cielo')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])

T0 = time.time()
log = lambda *a: print('[%6.1fs]' % (time.time() - T0), *a, flush=True)

CAM = json.load(open(args.camera))
HN, HSPAN = 4096, 10000.0
HCELL = HSPAN / HN
CROP = args.crop       # semilado del recorte de la montaña (m)
STEP = max(1, args.step)
CELL = HCELL * STEP    # celda del recorte
# Niveles de nubes: los mismos que la web (src/world/Clouds.ts) y que el recorrido (src/world/journey.ts), que las
# atraviesa: los cambios de tramo ocurren con la cámara dentro de ellas.
SEA_FLOOR = 2060.0     # base del mar de nubes (la misma que la web, src/world/Clouds.ts)
SEA_TOP = 2250.0       # nivel medio de su techo, antes del relieve
LOW_FLOOR = 1380.0     # capa baja
LOW_TOP = 1600.0
VALLEY_TOP = 680.0     # niebla del valle (su base queda bajo el terreno)
SUN_ROTATION_OFFSET = None
KEYED = {}             # nodos que cambian con p en cada fotograma (apertura del mar, luz)  # se rellena abajo (convención del nodo de cielo)

# ── limpieza ─────────────────────────────────────────────────────────────────
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
scene = bpy.context.scene


def grid_mesh(name, h, x0, z0, cell, rest=False):
    """Malla de un mapa de alturas h[j, i]; el centro de la celda (0,0) está en (x0, z0) de la web."""
    nj, ni = h.shape
    xs = x0 + np.arange(ni, dtype=np.float64) * cell
    zs = z0 + np.arange(nj, dtype=np.float64) * cell
    co = np.empty((nj, ni, 3), dtype=np.float32)
    co[..., 0] = xs[None, :]
    co[..., 1] = -zs[:, None]
    co[..., 2] = h
    idx = np.arange(nj * ni, dtype=np.int32).reshape(nj, ni)
    quads = np.stack([idx[:-1, :-1], idx[1:, :-1], idx[1:, 1:], idx[:-1, 1:]], axis=-1).reshape(-1)
    me = bpy.data.meshes.new(name)
    me.vertices.add(nj * ni)
    me.vertices.foreach_set('co', co.reshape(-1))
    nq = (nj - 1) * (ni - 1)
    me.loops.add(nq * 4)
    me.loops.foreach_set('vertex_index', quads)
    me.polygons.add(nq)
    me.polygons.foreach_set('loop_start', np.arange(nq, dtype=np.int32) * 4)
    me.polygons.foreach_set('use_smooth', np.ones(nq, dtype=bool))
    if rest:
        # Posición sin desplazar guardada en dos mapas UV (xy y z, en metros). Es lo único que Cycles entrega igual
        # al calcular el desplazamiento y al sombrear: la posición cambia al desplazar y la coordenada «generada»
        # no existe durante el desplazamiento.
        flat = co.reshape(-1, 3)[quads]
        me.uv_layers.new(name='rest_xy').data.foreach_set('uv', flat[:, :2].reshape(-1))
        zz = np.zeros((len(quads), 2), dtype=np.float32)
        zz[:, 0] = flat[:, 2]
        me.uv_layers.new(name='rest_z').data.foreach_set('uv', zz.reshape(-1))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


# ── fotogramas pedidos ───────────────────────────────────────────────────────
def parse_frames(spec, n):
    if spec == 'all':
        return list(range(n))
    out = []
    for part in spec.split(','):
        step = 1
        if ':' in part:
            part, st = part.split(':')
            step = int(st)
        if '-' in part:
            a, b = part.split('-')
            out += list(range(int(a), int(b) + 1, step))
        else:
            out.append(int(part))
    return [f for f in out if 0 <= f < n]


frames = parse_frames(args.frames, len(CAM['samples']))


def keyed(spec, p, default):
    """Interpolación lineal de claves «p:valor,p:valor» (constante fuera de los extremos)."""
    keys = sorted((float(a), float(b)) for a, b in (k.split(':') for k in filter(None, spec.split(','))))
    if not keys:
        return default
    if p <= keys[0][0]:
        return keys[0][1]
    for (p0, v0), (p1, v1) in zip(keys, keys[1:]):
        if p <= p1:
            return v0 + (v1 - v0) * (p - p0) / (p1 - p0)
    return keys[-1][1]


# ── montaña ──────────────────────────────────────────────────────────────────
# Recorte con detalle: centrado en el eje, o (--crop-auto) en la cara de la montaña que ven los fotogramas pedidos:
# a medio camino entre el eje y la cámara, en la dirección media de la cámara. Así solo se carga lo que se ve, a
# resolución completa, y el resto queda como relieve simple.
hero = np.fromfile(P('assets-src', 'terrain', 'hero.f32'), dtype=np.float32).reshape(HN, HN)
CX = CZ = 0.0
if args.crop_auto and frames:
    _xs = np.array([CAM['samples'][f]['pos'][0] for f in frames])
    _zs = np.array([CAM['samples'][f]['pos'][2] for f in frames])
    _ang = math.atan2(np.sin(np.arctan2(_zs, _xs)).mean(), np.cos(np.arctan2(_zs, _xs)).mean())
    _r = 0.5 * float(np.hypot(_xs, _zs).mean())
    CX, CZ = _r * math.cos(_ang), _r * math.sin(_ang)
_lim = HSPAN / 2 - CROP
CX, CZ = max(-_lim, min(_lim, CX)), max(-_lim, min(_lim, CZ))
NSPAN = int(round(2 * CROP / HCELL))
ix0 = int(round((CX - CROP + HSPAN / 2) / HCELL))
iz0 = int(round((CZ - CROP + HSPAN / 2) / HCELL))
c0, c1 = iz0, iz0 + NSPAN          # filas (z)
r0, r1 = ix0, ix0 + NSPAN          # columnas (x)
crop = hero[c0:c1:STEP, r0:r1:STEP]
x_first = (ix0 + 0.5) * HCELL - HSPAN / 2
z_first = (iz0 + 0.5) * HCELL - HSPAN / 2
mountain = grid_mesh('Cima', crop, x_first, z_first, CELL, rest=True)
# centro real del recorte (para situar las imágenes en planta)
CXr = x_first + (crop.shape[1] - 1) * CELL / 2
CZr = z_first + (crop.shape[0] - 1) * CELL / 2
log('montaña', crop.shape, 'centro (%.0f, %.0f)' % (CXr, CZr), 'máx', float(crop.max()))

# resto del relieve, a baja resolución, bajo las nubes
full = np.fromfile(P('assets-src', 'terrain', 'full.f32'), dtype=np.float32)
FN = int(round(math.sqrt(full.size)))
BSTEP = args.base_step
full = full.reshape(FN, FN)[::BSTEP, ::BSTEP]
fcell = 24000.0 / FN * BSTEP
f0 = (0.5 * 24000.0 / FN) - 12000.0
# dentro del recorte manda la malla fina: la gruesa se hunde para que no asome por las concavidades
fx = f0 + np.arange(full.shape[1]) * fcell
inside = (np.abs(fx - CXr)[None, :] < CROP - 2 * fcell) & (np.abs(fx - CZr)[:, None] < CROP - 2 * fcell)
base = grid_mesh('Relieve', np.where(inside, full - 600.0, full - 4.0).astype(np.float32), f0, f0, fcell)

# ── mapas derivados del relieve: pesos de proyección y espesor de nieve ────────
# Se calculan una vez a partir del mapa de alturas y se leen como texturas en planta. Así el desplazamiento y el
# sombreado ven exactamente los mismos valores (la normal y la posición ya desplazadas cambian entre uno y otro).
def blur(a, times):
    for _ in range(times):
        p = np.pad(a, 1, mode='edge')
        a = (p[:-2, 1:-1] + 2 * p[1:-1, 1:-1] + p[2:, 1:-1]) * 0.25
        p = np.pad(a, 1, mode='edge')
        a = (p[1:-1, :-2] + 2 * p[1:-1, 1:-1] + p[1:-1, 2:]) * 0.25
    return a


def sstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def plan_image(name, arr):
    """Imagen de datos en planta a partir de un array [j, i, canales] (fila 0 = norte → se voltea)."""
    arr = np.flipud(arr).astype(np.float32)
    if arr.ndim == 2:
        arr = np.repeat(arr[..., None], 3, axis=2)
    rgba = np.concatenate([arr, np.ones(arr.shape[:2] + (1,), dtype=np.float32)], axis=2)
    img = bpy.data.images.new(name, arr.shape[1], arr.shape[0], alpha=False, float_buffer=True, is_data=True)
    img.pixels.foreach_set(rgba.reshape(-1))
    img.pack()
    return img


NC = crop.shape[0]
PLAN = NC * CELL                       # lado que cubren las imágenes en planta (m)
# Los suavizados se dan en pasadas [1 2 1] sobre celdas de 2,44 m (σ² = n/2 celdas²): con celdas mayores se
# reducen para que el resultado en metros sea el mismo.
nb = lambda n: max(1 if n >= 2 else 0, int(round(n / (STEP * STEP))))
hs = blur(crop.astype(np.float64), nb(6))  # relieve suavizado ≈ 4 m: la pendiente «de ladera», sin el grano de la celda
gz, gx = np.gradient(hs, CELL)
inv = 1.0 / np.sqrt(1.0 + gx * gx + gz * gz)
up = inv                               # componente vertical de la normal: 1 llano, 0 pared
w = np.stack([np.abs(gx) * inv, np.abs(gz) * inv, up], axis=2) ** 4
w /= w.sum(axis=2, keepdims=True)
img_weights = plan_image('pesos', w)

# Espesor de nieve (m): se sostiene hasta unos 55°, se acumula en las concavidades (canales, pie de pared, repisas)
# y el viento la barre de las aristas. El mapa de espesor simulado de la web suma donde ya había nieve.
# La nieve simulada original: tools/terrain/snow.mjs la guarda como hero_snow.sim.u8 antes de escribir encima
# hero_snow.u8 con este mismo reparto (para la web).
_sim = P('assets-src', 'terrain', 'hero_snow.sim.u8')
sim = np.fromfile(_sim if os.path.exists(_sim) else P('assets-src', 'terrain', 'hero_snow.u8'), dtype=np.uint8).reshape(HN, HN)[c0:c1:STEP, r0:r1:STEP] / 255.0
hold = sstep(0.42, 0.68, up)
conc = np.clip((blur(hs, nb(90)) - hs) / 5.0, -1.0, 1.0)
hollow, ridge = np.clip(conc, 0, 1), np.clip(-conc, 0, 1)
thick = hold * (1.6 + 1.4 * hollow) + hollow * sstep(0.26, 0.44, up) * 1.5 - ridge * hold * 0.9 + sim * hold * 0.8
thick = blur(np.clip(thick * args.snow, 0.0, 4.0), nb(2))
img_thick = plan_image('espesor', thick / 4.0)
log('nieve: cubre %.0f %% del recorte, espesor medio %.2f m' % (100 * (thick > 0.3).mean(), thick[thick > 0.3].mean()))
del hero, sim, hs, gx, gz, inv, w, conc, hollow, ridge


# ── utilidades de nodos ──────────────────────────────────────────────────────
class N:
    def __init__(self, tree):
        self.t = tree
        self.n = tree.nodes
        self.l = tree.links

    def new(self, kind, **props):
        node = self.n.new(kind)
        for k, v in props.items():
            setattr(node, k, v)
        return node

    def link(self, a, b):
        self.l.new(a, b)

    def val(self, v):
        node = self.new('ShaderNodeValue')
        node.outputs[0].default_value = v
        return node.outputs[0]

    def math(self, op, a, b=None, c=None, clamp=False):
        node = self.new('ShaderNodeMath', operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                node.inputs[i].default_value = v
            else:
                self.link(v, node.inputs[i])
        return node.outputs[0]

    def vmath(self, op, a, b=None, scale=None):
        node = self.new('ShaderNodeVectorMath', operation=op)
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (tuple, list)):
                node.inputs[i].default_value = v
            else:
                self.link(v, node.inputs[i])
        if scale is not None:
            node.inputs['Scale'].default_value = scale
        # operaciones que dan un escalar (distancia, longitud, producto escalar): su salida es «Value»
        return node.outputs['Value'] if op in ('DISTANCE', 'LENGTH', 'DOT_PRODUCT') else node.outputs[0]

    def smooth(self, x, lo, hi):
        node = self.new('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        self.link(x, node.inputs[0])
        node.inputs[1].default_value = lo
        node.inputs[2].default_value = hi
        return node.outputs[0]

    def noise(self, vec, scale, detail=5.0, rough=0.55, dim='3D'):
        node = self.new('ShaderNodeTexNoise', noise_dimensions=dim)
        self.link(vec, node.inputs['Vector'])
        node.inputs['Scale'].default_value = scale
        node.inputs['Detail'].default_value = detail
        node.inputs['Roughness'].default_value = rough
        return node.outputs[0]

    def image(self, path, vec, colorspace='sRGB', box=True, interp='Linear'):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = colorspace
        node = self.new('ShaderNodeTexImage', image=img, interpolation=interp)
        if box:
            node.projection = 'BOX'
            node.projection_blend = 0.3
        self.link(vec, node.inputs['Vector'])
        return node.outputs[0]

    def mix(self, fac, a, b, kind='RGBA', blend='MIX'):
        node = self.new('ShaderNodeMix', data_type=kind, blend_type=blend)
        ins = {'RGBA': (6, 7), 'FLOAT': (2, 3), 'VECTOR': (4, 5)}[kind]
        if isinstance(fac, (int, float)):
            node.inputs[0].default_value = fac
        else:
            self.link(fac, node.inputs[0])
        for sock, v in zip(ins, (a, b)):
            if isinstance(v, (int, float, tuple, list)):
                node.inputs[sock].default_value = v
            else:
                self.link(v, node.inputs[sock])
        return node.outputs[{'RGBA': 2, 'FLOAT': 0, 'VECTOR': 1}[kind]]

    def bump(self, height, distance, strength=1.0, normal=None):
        node = self.new('ShaderNodeBump')
        node.inputs['Strength'].default_value = strength
        node.inputs['Distance'].default_value = distance
        self.link(height, node.inputs['Height'])
        if normal is not None:
            self.link(normal, node.inputs['Normal'])
        return node.outputs[0]


TEX = lambda name: P('assets-src', 'textures', '4k', name)


def mountain_material():
    mat = bpy.data.materials.new('Montaña')
    mat.use_nodes = True
    nt = N(mat.node_tree)
    nt.n.clear()
    out = nt.new('ShaderNodeOutputMaterial')
    # posición SIN desplazar, en metros: es la misma al calcular el desplazamiento y al sombrear
    rxy = nt.new('ShaderNodeSeparateXYZ')
    nt.link(nt.new('ShaderNodeUVMap', uv_map='rest_xy').outputs[0], rxy.inputs[0])
    rz = nt.new('ShaderNodeSeparateXYZ')
    nt.link(nt.new('ShaderNodeUVMap', uv_map='rest_z').outputs[0], rz.inputs[0])
    gen = nt.new('ShaderNodeCombineXYZ')
    nt.link(rxy.outputs['X'], gen.inputs[0])
    nt.link(rxy.outputs['Y'], gen.inputs[1])
    nt.link(rz.outputs['X'], gen.inputs[2])
    pos = gen.outputs[0]
    uv = nt.new('ShaderNodeMapping')
    uv.inputs['Location'].default_value = (0.5 - CXr / PLAN, 0.5 + CZr / PLAN, 0.0)
    uv.inputs['Scale'].default_value = (1 / PLAN, 1 / PLAN, 1.0)
    nt.link(pos, uv.inputs['Vector'])

    def plan(img):
        node = nt.new('ShaderNodeTexImage', image=img, interpolation='Cubic', extension='EXTEND')
        nt.link(uv.outputs[0], node.inputs['Vector'])
        return node.outputs[0]

    wsep = nt.new('ShaderNodeSeparateXYZ')
    nt.link(plan(img_weights), wsep.inputs[0])

    def tri(name, scale, offset, colorspace='sRGB'):
        """Proyección triplanar con los pesos horneados del relieve base."""
        img = bpy.data.images.load(TEX(name), check_existing=True)
        img.colorspace_settings.name = colorspace
        m = nt.new('ShaderNodeMapping')
        m.inputs['Scale'].default_value = (scale, scale, scale)
        m.inputs['Location'].default_value = offset
        nt.link(pos, m.inputs['Vector'])
        sep = nt.new('ShaderNodeSeparateXYZ')
        nt.link(m.outputs[0], sep.inputs[0])
        acc = None
        for (a, b), wk in zip((('Y', 'Z'), ('X', 'Z'), ('X', 'Y')), ('X', 'Y', 'Z')):
            cv = nt.new('ShaderNodeCombineXYZ')
            nt.link(sep.outputs[a], cv.inputs[0])
            nt.link(sep.outputs[b], cv.inputs[1])
            tex = nt.new('ShaderNodeTexImage', image=img)
            nt.link(cv.outputs[0], tex.inputs['Vector'])
            sc = nt.new('ShaderNodeVectorMath', operation='SCALE')
            nt.link(tex.outputs[0], sc.inputs[0])
            nt.link(wsep.outputs[wk], sc.inputs['Scale'])
            acc = sc.outputs[0] if acc is None else nt.vmath('ADD', acc, sc.outputs[0])
        return acc

    def _gray(vec):
        sep = nt.new('ShaderNodeSeparateXYZ')
        nt.link(vec, sep.inputs[0])
        return sep.outputs['X']

    # ── roca: una pared de cerca (≈ 22 m por mosaico), la misma a ≈ 90 m, y una vista aérea a ≈ 300 m
    col_near = tri('marble_cliff_05_diff_4k.jpg', 1 / 22.0, (0.0, 0.0, 0.0))
    col_mid = tri('marble_cliff_05_diff_4k.jpg', 1 / 90.0, (0.37, 0.61, 0.13))
    col_far = tri('aerial_rocks_02_diff_4k.jpg', 1 / 300.0, (0.21, 0.47, 0.73))
    # Las alturas se normalizan con el rango medido de cada textura (la de la pared vive entre 0,77 y 0,87):
    # quedan centradas en 0 y con ±1 como relieve típico; las grietas bajan más que lo que suben los salientes.
    def height(name, scale, offset, mean, spread):
        raw = _gray(tri(name, scale, offset, 'Non-Color'))
        return nt.math('MAXIMUM', nt.math('MINIMUM', nt.math('DIVIDE', nt.math('SUBTRACT', raw, mean), spread), 2.2), -3.2)

    h_near = height('marble_cliff_05_disp_4k.jpg', 1 / 22.0, (0.0, 0.0, 0.0), 0.825, 0.05)
    h_mid = height('marble_cliff_05_disp_4k.jpg', 1 / 90.0, (0.37, 0.61, 0.13), 0.825, 0.05)
    h_far = height('aerial_rocks_02_disp_4k.jpg', 1 / 300.0, (0.21, 0.47, 0.73), 0.56, 0.2)
    r_near = _gray(tri('marble_cliff_05_rough_4k.jpg', 1 / 22.0, (0.0, 0.0, 0.0), 'Non-Color'))
    h_micro = height('marble_cliff_05_disp_4k.jpg', 1 / 5.0, (0.53, 0.19, 0.77), 0.825, 0.05)

    blend = nt.smooth(nt.noise(pos, 1 / 140.0, 4.0), 0.35, 0.65)
    rock = nt.mix(0.45, col_near, col_mid)
    rock = nt.mix(nt.math('MULTIPLY', blend, 0.55), rock, col_far)
    # el gneis de la cima es gris pardo: se desatura un poco y se oscurece; un ruido ancho cambia el tono por zonas
    hsv = nt.new('ShaderNodeHueSaturation')
    hsv.inputs['Saturation'].default_value = 0.55
    hsv.inputs['Value'].default_value = 0.5
    nt.link(rock, hsv.inputs['Color'])
    tone = nt.math('ADD', nt.math('MULTIPLY', nt.noise(pos, 1 / 420.0, 3.0), 0.5), 0.75)
    # grietas más oscuras, salientes más claros
    shade = nt.math('ADD', nt.math('MULTIPLY', nt.math('ADD', nt.math('MULTIPLY', h_mid, 0.6), nt.math('MULTIPLY', h_near, 0.4)), 0.11), 0.95)
    comb = nt.new('ShaderNodeCombineColor')
    for i in range(3):
        nt.link(nt.math('MULTIPLY', tone, shade), comb.inputs[i])
    rock = nt.mix(1.0, hsv.outputs[0], comb.outputs[0], blend='MULTIPLY')

    # ── nieve con espesor ────────────────────────────────────────────────────
    # La roca tiene un relieve grande (formas de decenas de metros) y uno fino (bloques, grietas). La nieve se apoya
    # en el grande y rellena el fino hasta un nivel que depende del espesor: los huecos se tapan primero y los
    # salientes asoman. La superficie final es el máximo de los dos, así la nieve tiene volumen y borde propios.
    thick_m = nt.math('MULTIPLY', _gray(plan(img_thick)), 4.0)
    drift = nt.math('MULTIPLY', nt.math('SUBTRACT', nt.noise(pos, 1 / 45.0, 4.0, 0.5), 0.5), 1.2)
    drift = nt.math('ADD', drift, nt.math('MULTIPLY', nt.math('SUBTRACT', nt.noise(pos, 1 / 6.0, 4.0, 0.5), 0.5), 0.4))
    level = nt.math('ADD', nt.math('SUBTRACT', nt.math('MULTIPLY', thick_m, 1.5), 0.9), drift)
    level = nt.mix(nt.smooth(thick_m, 0.03, 0.3), -30.0, level, kind='FLOAT')
    fine = nt.math('ADD', nt.math('MULTIPLY', h_mid, 1.6), nt.math('MULTIPLY', h_near, 0.45))
    snow_mask = nt.smooth(nt.math('SUBTRACT', level, fine), -0.02, 0.1)
    # ondas de viento sobre la nieve
    ripple = nt.math('MULTIPLY', nt.math('SUBTRACT', nt.noise(pos, 1 / 3.0, 3.0, 0.5), 0.5), 0.14)
    top = nt.math('SMOOTH_MAX', fine, nt.math('ADD', level, ripple), 0.12)
    relief = nt.math('ADD', nt.math('MULTIPLY', h_far, 1.9), top)
    disp = nt.new('ShaderNodeDisplacement')
    disp.inputs['Midlevel'].default_value = 0.0
    disp.inputs['Scale'].default_value = 1.0
    nt.link(relief, disp.inputs['Height'])
    nt.link(disp.outputs[0], out.inputs['Displacement'])
    mat.displacement_method = 'BOTH'

    # roca: detalle por debajo del micropolígono (la misma pared a ≈ 5 m por mosaico)
    bsdf_rock = nt.new('ShaderNodeBsdfPrincipled')
    nt.link(rock, bsdf_rock.inputs['Base Color'])
    nt.link(nt.math('ADD', nt.math('MULTIPLY', r_near, 0.4), 0.55, clamp=True), bsdf_rock.inputs['Roughness'])
    nt.link(nt.bump(h_micro, 0.035, 0.8), bsdf_rock.inputs['Normal'])

    # nieve: blanca, con la luz entrando unos decímetros (sombras azuladas) y un grano fino que brilla al sol
    grain = nt.noise(pos, 1 / 0.35, 2.0, 0.5)
    bsdf_snow = nt.new('ShaderNodeBsdfPrincipled')
    bsdf_snow.inputs['Base Color'].default_value = (0.95, 0.955, 0.96, 1.0)
    bsdf_snow.inputs['IOR'].default_value = 1.31
    bsdf_snow.inputs['Subsurface Weight'].default_value = 1.0
    bsdf_snow.inputs['Subsurface Radius'].default_value = (0.5, 0.75, 1.0)
    bsdf_snow.inputs['Subsurface Scale'].default_value = 0.45
    nt.link(nt.math('ADD', nt.math('MULTIPLY', grain, 0.3), 0.3), bsdf_snow.inputs['Roughness'])
    nt.link(nt.bump(grain, 0.02, 0.35), bsdf_snow.inputs['Normal'])

    mixs = nt.new('ShaderNodeMixShader')
    nt.link(snow_mask, mixs.inputs[0])
    nt.link(bsdf_rock.outputs[0], mixs.inputs[1])
    nt.link(bsdf_snow.outputs[0], mixs.inputs[2])
    nt.link(mixs.outputs[0], out.inputs['Surface'])
    if args.debug in ('d_pos', 'd_img', 'd_tex'):
        # diagnóstico del desplazamiento: ondas por posición, por imagen en planta o por textura triplanar
        sx = nt.new('ShaderNodeSeparateXYZ')
        nt.link(pos, sx.inputs[0])
        test = {'d_pos': nt.math('MULTIPLY', nt.math('SINE', nt.math('MULTIPLY', sx.outputs['X'], 0.2)), 6.0),
                'd_img': nt.math('MULTIPLY', thick_m, 10.0), 'd_tex': nt.math('MULTIPLY', h_mid, 2.0)}[args.debug]
        nt.link(test, disp.inputs['Height'])
        return mat
    if args.debug:
        # diagnóstico: pinta un valor intermedio como emisión
        dbg = {'pos': nt.vmath('ADD', nt.vmath('SCALE', pos, scale=1 / 2600.0), (0.5, 0.5, -0.4)),                'thick': nt.math('MULTIPLY', thick_m, 0.25), 'mask': snow_mask, 'weights': plan(img_weights), 'hmid': nt.math('ADD', nt.math('MULTIPLY', h_mid, 0.25), 0.5)}[args.debug]
        em = nt.new('ShaderNodeEmission')
        nt.link(dbg, em.inputs['Color'])
        nt.link(em.outputs[0], out.inputs['Surface'])
    return mat


def base_material():
    mat = bpy.data.materials.new('Relieve')
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.9
    # Fuera del recorte (lejos o en los bordes del cuadro): roca oscura y nieve donde la pendiente la sostiene, con
    # el mismo umbral que el espesor de nieve del recorte; manchas de ruido para que no sea un corte limpio.
    nt = N(mat.node_tree)
    geo = nt.new('ShaderNodeNewGeometry')
    nz = nt.new('ShaderNodeSeparateXYZ')
    nt.link(geo.outputs['Normal'], nz.inputs[0])
    patch = nt.noise(geo.outputs['Position'], 1 / 90.0, 4.0, 0.6)
    up = nt.math('ADD', nz.outputs['Z'], nt.math('MULTIPLY', nt.math('SUBTRACT', patch, 0.5), 0.35))
    snow = nt.math('MULTIPLY_ADD', nt.math('SUBTRACT', up, 0.5), 1 / 0.2, 0.0)
    snow = nt.math('MINIMUM', nt.math('MAXIMUM', snow, 0.0), 1.0)
    mix = nt.new('ShaderNodeMix', data_type='RGBA')
    nt.link(snow, mix.inputs['Factor'])
    mix.inputs['A'].default_value = (0.05, 0.05, 0.048, 1.0)
    mix.inputs['B'].default_value = (0.85, 0.86, 0.88, 1.0)
    nt.link(mix.outputs['Result'], bsdf.inputs['Base Color'])
    return mat


mountain.data.materials.append(mountain_material())
sub = mountain.modifiers.new('Micropoligonos', 'SUBSURF')
sub.subdivision_type = 'SIMPLE'
sub.uv_smooth = 'NONE'
sub.use_adaptive_subdivision = True
sub.adaptive_space = 'PIXEL'
sub.adaptive_pixel_size = args.dice
base.data.materials.append(base_material())
log('materiales')


# ── mar de nubes ─────────────────────────────────────────────────────────────
def cloud_sea(name='MarDeNubes', floor=SEA_FLOOR, top_level=SEA_TOP, relief=1.0, seed=0.0, cover=1.0, banks=()):
    """Malla cerrada en rejilla polar (fina cerca de la montaña, gruesa hacia el horizonte) con un volumen dentro.
    El techo lleva torres y ondas; la base, ondulaciones y bolsas que cuelgan (vista desde abajo no es un plano)."""
    SEA_TOP, SEA_FLOOR = top_level, floor
    seg = 1536
    radii = [0.0]
    r = 10.0
    while r < args.cloud_radius:
        radii.append(r)
        r += max(10.0, r * 0.006)
    radii = np.array(radii, dtype=np.float64)
    nr = len(radii)
    ang = np.arange(seg) * (2 * math.pi / seg)
    ring_co = np.empty((nr - 1, seg, 3), dtype=np.float32)
    ring_co[..., 0] = radii[1:, None] * np.cos(ang)[None, :]
    ring_co[..., 1] = radii[1:, None] * np.sin(ang)[None, :]
    ring_co[..., 2] = SEA_TOP
    top = ring_co.reshape(-1, 3)
    centre = np.array([[0.0, 0.0, SEA_TOP]], dtype=np.float32)
    bottom = top.copy()
    bottom[:, 2] = SEA_FLOOR
    bcentre = np.array([[0.0, 0.0, SEA_FLOOR]], dtype=np.float32)
    verts = np.concatenate([centre, top, bcentre, bottom])
    n_top = 1 + top.shape[0]
    rid = (1 + np.arange((nr - 1) * seg, dtype=np.int32)).reshape(nr - 1, seg)
    nxt = np.roll(rid, -1, axis=1)
    bid = rid + n_top
    bnx = np.roll(bid, -1, axis=1)
    # techo (cara hacia arriba: antihorario visto desde +Z) y base (hacia abajo: al revés)
    quads = np.stack([rid[:-1], rid[1:], nxt[1:], nxt[:-1]], axis=-1).reshape(-1, 4)
    bquads = np.stack([bid[:-1], bnx[:-1], bnx[1:], bid[1:]], axis=-1).reshape(-1, 4)
    # pared exterior
    wall = np.stack([rid[-1], bid[-1], bnx[-1], nxt[-1]], axis=-1)
    quads = np.concatenate([quads, bquads, wall])
    tris = np.concatenate([np.stack([np.zeros(seg, dtype=np.int32), rid[0], nxt[0]], axis=-1),
                           np.stack([np.full(seg, n_top, dtype=np.int32), bnx[0], bid[0]], axis=-1)])
    loops = np.concatenate([tris.reshape(-1), quads.reshape(-1)])
    starts = np.concatenate([np.arange(len(tris)) * 3, len(tris) * 3 + np.arange(len(quads)) * 4]).astype(np.int32)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set('co', verts.reshape(-1))
    me.loops.add(len(loops))
    me.loops.foreach_set('vertex_index', loops.astype(np.int32))
    me.polygons.add(len(starts))
    me.polygons.foreach_set('loop_start', starts)
    me.polygons.foreach_set('use_smooth', np.ones(len(starts), dtype=bool))
    me.update(calc_edges=True)
    # peso del relieve: «techo» 1 arriba, «fondo» 1 en la base salvo el borde exterior (la pared queda vertical)
    w = np.zeros(len(verts), dtype=np.float32)
    w[:n_top] = 1.0
    me.attributes.new('techo', 'FLOAT', 'POINT').data.foreach_set('value', w)
    w = np.zeros(len(verts), dtype=np.float32)
    w[n_top:] = 1.0
    w[bid[-1]] = 0.0
    me.attributes.new('fondo', 'FLOAT', 'POINT').data.foreach_set('value', w)
    # Capa abierta en bancos (cover < 1 o --open-keys): los huecos están en la forma de la nube, no en su densidad,
    # así el volumen sigue siendo homogéneo (barato). «ruido» decide dónde hay nube; donde no, techo y base se
    # juntan. «banco»: zonas donde la nube es segura (cambios de tramo), con el techo por encima de la cámara.
    xy = verts[:, :2].astype(np.float64)
    rng = np.random.default_rng(abs(hash(name)) % (2 ** 31))
    ruido = np.zeros(len(verts))
    for cell, amp in ((1800.0, 0.55), (700.0, 0.3), (250.0, 0.15)):
        ext = args.cloud_radius + 2 * cell
        ngrid = int(2 * ext / cell) + 3
        g = rng.uniform(0, 1, (ngrid, ngrid))
        fx = (xy[:, 0] + ext) / cell
        fy = (xy[:, 1] + ext) / cell
        ix, iy = np.floor(fx).astype(np.int64), np.floor(fy).astype(np.int64)
        tx, ty = fx - ix, fy - iy
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        a = g[iy, ix] * (1 - tx) + g[iy, ix + 1] * tx
        b = g[iy + 1, ix] * (1 - tx) + g[iy + 1, ix + 1] * tx
        ruido += amp * (a * (1 - ty) + b * ty)
    ruido = (ruido - ruido.min()) / (ruido.max() - ruido.min())
    me.attributes.new('ruido', 'FLOAT', 'POINT').data.foreach_set('value', ruido.astype(np.float32))
    # «cerca»: 0 junto a la montaña, 1 lejos. Al abrirse, el mar se retira de alrededor de la montaña y no la tapa.
    rr = np.hypot(xy[:, 0], xy[:, 1])
    cerca = np.clip((rr - 1600.0) / 1800.0, 0.0, 1.0)
    me.attributes.new('cerca', 'FLOAT', 'POINT').data.foreach_set('value', (cerca * cerca * (3 - 2 * cerca)).astype(np.float32))
    banco = np.zeros(len(verts))
    bancoalt = np.full(len(verts), -10000.0)
    for (bc, br) in banks:
        d = np.hypot(xy[:, 0] - bc[0], xy[:, 1] - bc[1])
        k = np.clip((br - d) / (br * 0.5), 0.0, 1.0)
        banco = np.maximum(banco, k)
        bancoalt = np.where(k > 0, np.maximum(bancoalt, bc[2] + 150.0 - SEA_TOP), bancoalt)
    me.attributes.new('banco', 'FLOAT', 'POINT').data.foreach_set('value', banco.astype(np.float32))
    me.attributes.new('bancoalt', 'FLOAT', 'POINT').data.foreach_set('value', bancoalt.astype(np.float32))
    # umbral de «ruido» para cada cobertura (cuantiles), para que cover sea la fracción cubierta de verdad
    quant = np.quantile(ruido[1:n_top], np.linspace(0, 1, 101))
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)

    mat = bpy.data.materials.new('Nube' + name)
    mat.use_nodes = True
    nt = N(mat.node_tree)
    nt.n.clear()
    out = nt.new('ShaderNodeOutputMaterial')
    pos = nt.new('ShaderNodeTexCoord').outputs['Object']
    flat = nt.vmath('ADD', nt.vmath('MULTIPLY', pos, (1.0, 1.0, 0.0)), (seed, seed * 0.37, 0.0))
    # deformación del dominio: las celdas no quedan redondas ni alineadas
    warp = nt.new('ShaderNodeTexNoise')
    nt.link(flat, warp.inputs['Vector'])
    warp.inputs['Scale'].default_value = 1 / 2600.0
    warp.inputs['Detail'].default_value = 3.0
    wv = nt.vmath('SCALE', nt.vmath('SUBTRACT', warp.outputs['Color'], (0.5, 0.5, 0.5)), scale=1500.0)
    p2 = nt.vmath('ADD', flat, nt.vmath('MULTIPLY', wv, (1.0, 1.0, 0.0)))
    vor = nt.new('ShaderNodeTexVoronoi', feature='SMOOTH_F1')
    nt.link(p2, vor.inputs['Vector'])
    vor.inputs['Scale'].default_value = 1 / 1100.0
    vor.inputs['Smoothness'].default_value = 0.6
    vor.inputs['Randomness'].default_value = 1.0
    puff = nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', vor.outputs['Distance'], 1.25), clamp=True)   # 1 en el centro de cada torre
    vor2 = nt.new('ShaderNodeTexVoronoi', feature='SMOOTH_F1')
    nt.link(p2, vor2.inputs['Vector'])
    vor2.inputs['Scale'].default_value = 1 / 330.0
    vor2.inputs['Smoothness'].default_value = 0.5
    puff2 = nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', vor2.outputs['Distance'], 1.3), clamp=True)
    big = nt.noise(flat, 1 / 7000.0, 3.0, 0.5)
    mid = nt.noise(p2, 1 / 420.0, 6.0, 0.6)
    fine = nt.noise(p2, 1 / 70.0, 5.0, 0.6)
    h = nt.math('MULTIPLY', nt.math('SUBTRACT', big, 0.5), 420.0)
    h = nt.math('ADD', h, nt.math('MULTIPLY', nt.math('POWER', puff, 1.6), 230.0))
    h = nt.math('ADD', h, nt.math('MULTIPLY', puff2, 70.0))
    h = nt.math('ADD', h, nt.math('MULTIPLY', nt.math('SUBTRACT', mid, 0.5), 110.0))
    h = nt.math('ADD', h, nt.math('MULTIPLY', nt.math('SUBTRACT', fine, 0.5), 22.0))
    a = nt.new('ShaderNodeAttribute', attribute_name='techo')
    # el techo nunca baja a menos de 40 m de la base (en las vaguadas más hondas queda una capa fina y plana)
    h = nt.math('MAXIMUM', nt.math('MULTIPLY', h, relief), SEA_FLOOR + 40.0 - SEA_TOP)
    # dónde hay nube (g): umbral sobre «ruido» según la cobertura (fija o por fotograma), más los bancos seguros
    cv = nt.new('ShaderNodeValue')
    cv.outputs[0].default_value = -1.0 if cover >= 1.0 else float(np.interp(1.0 - cover, np.linspace(0, 1, 101), quant))
    if name == 'MarDeNubes' and args.open_keys:
        KEYED['sea_cover'] = (cv, quant)
    rz = nt.new('ShaderNodeAttribute', attribute_name='ruido').outputs['Fac']
    g = nt.math('MULTIPLY', nt.math('SUBTRACT', rz, cv.outputs[0]), 1 / 0.06)
    g = nt.math('MINIMUM', nt.math('MAXIMUM', g, 0.0), 1.0)
    if name == 'MarDeNubes' and args.open_keys:
        ab = nt.new('ShaderNodeValue')   # 0 cerrado, 1 abierto: cuánto se retira de la montaña
        ab.outputs[0].default_value = 0.0
        KEYED['sea_open'] = ab
        ce = nt.new('ShaderNodeAttribute', attribute_name='cerca').outputs['Fac']
        g = nt.math('MULTIPLY', g, nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', ab.outputs[0], nt.math('SUBTRACT', 1.0, ce))))
        # Pasillo de vista: con el mar abierto, nada de nube en la cuña entre la cámara y la montaña (unos ±26° en
        # planta, hasta el eje de la montaña). Los bancos quedan a los lados y al fondo. Una capa fina vista de
        # canto desde abajo hace de velo y su base plana corta la montaña con una línea: aquí se aplana del todo.
        cx, cy = nt.new('ShaderNodeValue'), nt.new('ShaderNodeValue')
        KEYED['sea_cam'] = (cx, cy)
        ca = nt.new('ShaderNodeCombineXYZ')
        nt.link(cx.outputs[0], ca.inputs['X'])
        nt.link(cy.outputs[0], ca.inputs['Y'])
        A = ca.outputs[0]
        pa = nt.vmath('SUBTRACT', nt.vmath('MULTIPLY', pos, (1.0, 1.0, 0.0)), A)   # cámara → punto
        ba = nt.vmath('SCALE', A, scale=-1.0)                                         # cámara → eje de la montaña
        cosang = nt.vmath('DOT_PRODUCT', nt.vmath('NORMALIZE', pa), nt.vmath('NORMALIZE', ba))
        t = nt.math('DIVIDE', nt.vmath('DOT_PRODUCT', pa, ba), nt.math('MAXIMUM', nt.vmath('DOT_PRODUCT', ba, ba), 1.0))
        wedge = nt.math('MULTIPLY', nt.smooth(cosang, math.cos(math.radians(34)), math.cos(math.radians(24))),
                        nt.smooth(t, 1.08, 0.92))
        # el pasillo entra muy poco a poco, del 44 % al 70 %: antes alguna nube puede tapar un trozo de montaña; desde
        # el 70 %, despejado
        corr = nt.new('ShaderNodeValue')
        corr.outputs[0].default_value = 0.0
        KEYED['sea_corr'] = corr
        wedge = nt.math('MULTIPLY', wedge, corr.outputs[0])
        g = nt.math('MULTIPLY', g, nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', ab.outputs[0], wedge)))
        # Aplanada, la capa no desaparece del todo: queda una lámina que de canto sigue velando la cima. En el
        # pasillo y junto a la montaña se quita también su densidad (solo con la posición: dentro del volumen no
        # hay atributos de malla).
        rr = nt.vmath('LENGTH', nt.vmath('MULTIPLY', pos, (1.0, 1.0, 0.0)))
        clear = nt.math('MAXIMUM', wedge, nt.smooth(rr, 3400.0, 1600.0))
        KEYED['sea_density'] = nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', ab.outputs[0], clear))
    if cover >= 1.0 and not (name == 'MarDeNubes' and args.open_keys):
        g = nt.val(1.0)
    bk = nt.new('ShaderNodeAttribute', attribute_name='banco').outputs['Fac']
    if name == 'MarDeNubes' and args.open_keys:
        # el banco seguro del mar solo hace falta en el cambio de tramo (0,25, mar aún cerrado): con el mar abierto
        # quedaría en la ladera sur, justo en la línea de vista a la cima desde abajo, como un velo de base plana
        bon = nt.new('ShaderNodeValue')
        bon.outputs[0].default_value = 1.0
        KEYED['sea_bank'] = bon
        bk = nt.math('MULTIPLY', bk, bon.outputs[0])
    g = nt.math('MAXIMUM', g, bk)
    bkalt = nt.new('ShaderNodeAttribute', attribute_name='bancoalt').outputs['Fac']
    h = nt.math('MAXIMUM', h, bkalt)
    # sin nube, el techo baja hasta 1 m sobre la base
    h = nt.math('ADD', nt.math('MULTIPLY', h, g), nt.math('MULTIPLY', nt.math('SUBTRACT', 1.0, g), SEA_FLOOR + 1.0 - SEA_TOP))
    h = nt.math('MULTIPLY', h, a.outputs['Fac'])
    # base: ondulación amplia de ±20 m y bolsas que cuelgan hasta 40 m, con otro dibujo que el techo (la cámara pasa
    # por debajo, a unos 1.880–1.960 m)
    pb = nt.vmath('ADD', p2, (3100.0, 1700.0, 0.0))
    vb = nt.new('ShaderNodeTexVoronoi', feature='SMOOTH_F1')
    nt.link(pb, vb.inputs['Vector'])
    vb.inputs['Scale'].default_value = 1 / 650.0
    vb.inputs['Smoothness'].default_value = 0.7
    sag = nt.math('SUBTRACT', 1.0, nt.math('MULTIPLY', vb.outputs['Distance'], 1.3), clamp=True)
    hb = nt.math('MULTIPLY', nt.math('SUBTRACT', nt.noise(pb, 1 / 3000.0, 3.0, 0.5), 0.5), 40.0)
    hb = nt.math('SUBTRACT', hb, nt.math('MULTIPLY', nt.math('POWER', sag, 1.5), 40.0))
    hb = nt.math('ADD', hb, nt.math('MULTIPLY', nt.math('SUBTRACT', nt.noise(pb, 1 / 120.0, 5.0, 0.6), 0.5), 24.0))
    b = nt.new('ShaderNodeAttribute', attribute_name='fondo')
    h = nt.math('ADD', h, nt.math('MULTIPLY', nt.math('MULTIPLY', hb, g), nt.math('MULTIPLY', b.outputs['Fac'], relief)))
    disp = nt.new('ShaderNodeDisplacement')
    disp.inputs['Midlevel'].default_value = 0.0
    disp.inputs['Scale'].default_value = 1.0
    nt.link(h, disp.inputs['Height'])
    disp.inputs['Normal'].default_value = (0.0, 0.0, 1.0)
    nt.link(disp.outputs[0], out.inputs['Displacement'])
    vol = nt.new('ShaderNodeVolumeScatter')
    vol.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)
    vol.inputs['Density'].default_value = 0.03
    if name == 'MarDeNubes' and 'sea_density' in KEYED:
        nt.link(nt.math('MULTIPLY', KEYED.pop('sea_density'), 0.03), vol.inputs['Density'])
    vol.inputs['Anisotropy'].default_value = 0.72
    if args.below or args.sun_keys:
        # Vista desde abajo, la base de una nube gruesa se ve gris claro: la luz que la atraviesa de arriba se imita
        # con una emisión suave (≈ 60 % del cielo cubierto), sin tener que seguir decenas de rebotes.
        glow = nt.new('ShaderNodeEmission')
        glow.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)
        glow.inputs['Strength'].default_value = 0.03 * 0.6 * args.overcast
        KEYED.setdefault('glow', []).append(glow)
        add = nt.new('ShaderNodeAddShader')
        nt.link(vol.outputs[0], add.inputs[0])
        nt.link(glow.outputs[0], add.inputs[1])
        nt.link(add.outputs[0], out.inputs['Volume'])
    else:
        nt.link(vol.outputs[0], out.inputs['Volume'])
    mat.displacement_method = 'DISPLACEMENT'
    try:
        mat.volume_intersection = 'ACCURATE'
    except Exception:
        pass
    try:
        # (con la densidad del pasillo la del mar abierto ya no es uniforme)
        mat.cycles.homogeneous_volume = not (name == 'MarDeNubes' and args.open_keys)
        if name == 'MarDeNubes' and args.open_keys:
            KEYED['sea_mat'] = mat   # con el mar cerrado la densidad sí es uniforme: se marca por fotograma
    except Exception:
        pass
    me.materials.append(mat)
    log('mar de nubes', len(verts), 'vértices')
    return ob


if args.clouds == 'volume':
    # Bancos seguros: con las capas abiertas, la cámara tiene que estar dentro de nube donde empieza o acaba el
    # tramo (ahí se cambia al anterior o al siguiente). Esfera de 700 m alrededor de esa posición de cámara.
    def banks_for(layer):
        out = []
        for item in filter(None, args.banks.split(',')):
            lay, where = item.split(':')
            if lay != layer:
                continue
            if where in ('inicio', 'fin'):
                q = CAM['samples'][0 if where == 'inicio' else -1]['pos']
            else:
                q = [float(v) for v in where.split(';')]   # posición de la web «x;y;z»
            out.append(((q[0], -q[2], q[1]), 700.0))
        return out
    sea = cloud_sea(cover=args.open, banks=banks_for('mar'))
    if args.low_band:
        # capa baja: más fina y de relieve más suave, con otro dibujo
        cloud_sea('CapaBaja', LOW_FLOOR, LOW_TOP, 0.25, 5000.0, cover=args.low_cover, banks=banks_for('baja'))
    if args.valley_fog:
        cloud_sea('NieblaValle', -200.0, VALLEY_TOP, 0.2, 9100.0, cover=args.valley_cover, banks=banks_for('valle'))
    if args.no_sea_shadow:
        sea.visible_shadow = False
        sea.visible_diffuse = False
        sea.visible_glossy = False
    if args.below:
        # Bajo el mar de nubes no llega el sol directo: las nubes no proyectan sombra (serían un techo de 10 de espesor
        # óptico, casi negro y lleno de ruido) y la luz pasa a ser la de un cielo cubierto, suave y sin disco solar.
        for ob in bpy.data.objects:
            if ob.name in ('MarDeNubes', 'CapaBaja', 'NieblaValle'):
                ob.visible_shadow = False
                ob.visible_diffuse = False
                ob.visible_glossy = False


# ── bosque ───────────────────────────────────────────────────────────────────
def u32(a):
    return np.asarray(a, dtype=np.int64) & 0xFFFFFFFF


def imul(a, b):
    return (u32(a) * np.int64(b)) & 0xFFFFFFFF


def vnoise(x, y):
    """El mismo ruido de valor que src/world/zones.ts (hash entero de 32 bits)."""
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = x - ix, y - iy

    def h(a, b):
        n = (imul(a, 374761393) + imul(b, 668265263)) & 0xFFFFFFFF
        n = imul(n ^ (n >> 13), 1274126177)
        return (n ^ (n >> 16)).astype(np.float64) / 4294967296.0
    u, v = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    return (h(ix, iy) * (1 - u) + h(ix + 1, iy) * u) * (1 - v) + (h(ix, iy + 1) * (1 - u) + h(ix + 1, iy + 1) * u) * v


def forest():
    """Abetos donde la web pone bosque (forestAt de src/world/zones.ts): laderas bajas y fondo del valle."""
    H = np.fromfile(P('assets-src', 'terrain', 'hero.f32'), dtype=np.float32).reshape(HN, HN)
    rng = np.random.default_rng(7)
    S = 7.0
    g = np.arange(-HSPAN / 2 + S, HSPAN / 2 - S, S)
    X, Z = np.meshgrid(g, g)
    X = (X + rng.uniform(-0.45, 0.45, X.shape) * S).ravel()
    Z = (Z + rng.uniform(-0.45, 0.45, Z.shape) * S).ravel()

    def hat(x, z):
        fx = np.clip((x + HSPAN / 2) / HCELL - 0.5, 0, HN - 1.001)
        fz = np.clip((z + HSPAN / 2) / HCELL - 0.5, 0, HN - 1.001)
        ix, iz = fx.astype(np.int64), fz.astype(np.int64)
        tx, tz = fx - ix, fz - iz
        return (H[iz, ix] * (1 - tx) + H[iz, ix + 1] * tx) * (1 - tz) + (H[iz + 1, ix] * (1 - tx) + H[iz + 1, ix + 1] * tx) * tz
    h = hat(X, Z)
    keep = (h < 950) & (np.hypot(X, Z) < 8200) & (np.abs(X - CXr) < CROP + 300) & (np.abs(Z - CZr) < CROP + 300)
    if args.forest_near > 0 and frames:
        # Al final del recorrido la cámara baja al fondo del valle, fuera del recorte (y de la zona de hero.f32): ahí
        # el bosque se apoya en el relieve grueso, que va hundido 4 m.
        g2 = np.arange(-12000 + S, 12000 - S, S)
        X2, Z2 = np.meshgrid(g2, g2)
        X2 = (X2 + rng.uniform(-0.45, 0.45, X2.shape) * S).ravel()
        Z2 = (Z2 + rng.uniform(-0.45, 0.45, Z2.shape) * S).ravel()
        cams = np.array([[CAM['samples'][f]['pos'][0], CAM['samples'][f]['pos'][2]] for f in frames])
        lo, hi = cams.min(axis=0) - args.forest_near, cams.max(axis=0) + args.forest_near
        box = (X2 > lo[0]) & (X2 < hi[0]) & (Z2 > lo[1]) & (Z2 < hi[1])
        X2, Z2 = X2[box], Z2[box]
        near = np.zeros(len(X2), dtype=bool)
        for cx_, cz_ in cams[:: max(1, len(cams) // 12)].tolist() + [cams[-1].tolist()]:
            near |= np.hypot(X2 - cx_, Z2 - cz_) < args.forest_near
        out = ~((np.abs(X2 - CXr) < CROP + 300) & (np.abs(Z2 - CZr) < CROP + 300))
        X2, Z2 = X2[near & out], Z2[near & out]

        def fat(x, z):
            fx_ = np.clip((x - f0) / fcell, 0, full.shape[1] - 1.001)
            fz_ = np.clip((z - f0) / fcell, 0, full.shape[0] - 1.001)
            ix, iz = fx_.astype(np.int64), fz_.astype(np.int64)
            tx, tz = fx_ - ix, fz_ - iz
            F = full
            return (F[iz, ix] * (1 - tx) + F[iz, ix + 1] * tx) * (1 - tz) + (F[iz + 1, ix] * (1 - tx) + F[iz + 1, ix + 1] * tx) * tz
        h2 = fat(X2, Z2) - 4.0
        X, Z, h = np.concatenate([X[keep], X2]), np.concatenate([Z[keep], Z2]), np.concatenate([h[keep], h2])
        _fh = np.concatenate([np.zeros(keep.sum(), dtype=bool), np.ones(len(X2), dtype=bool)])
        log('bosque cerca de la cámara: %d candidatos' % len(X2))
    else:
        X, Z, h = X[keep], Z[keep], h[keep]
        _fh = np.zeros(len(X), dtype=bool)
    heightfn = lambda x, z: np.where(_fh, fat(x, z), hat(x, z)) if _fh.any() else hat(x, z)
    e = 40.0
    slope = np.hypot(heightfn(X + e, Z) - heightfn(X - e, Z), heightfn(X, Z + e) - heightfn(X, Z - e)) / (2 * e)
    band = sstep(30, 90, h) * (1 - sstep(650, 950, h))
    flat = 1 - sstep(0.45, 0.8, slope)
    patch = sstep(0.38, 0.62, vnoise(X / 520, Z / 520) * 0.65 + vnoise(X / 140 + 7.3, Z / 140 - 2.1) * 0.35)
    dens = band * flat * patch
    keep = rng.uniform(0, 1, dens.shape) < dens * 0.9
    X, Z, h = X[keep], Z[keep], h[keep]
    log('bosque: %d abetos' % len(X))

    mat = bpy.data.materials.new('Abeto')
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (0.022, 0.03, 0.026, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.9
    # tres tamaños de abeto, cada uno con sus puntos (instancias sobre vértices)
    pick = rng.integers(0, 3, len(X))
    for k, (height, radius) in enumerate([(16.0, 3.4), (22.0, 4.2), (28.0, 5.0)]):
        bm_verts, bm_faces = [], []
        for t, (z0, z1, r) in enumerate([(0.15, 0.55, 1.0), (0.4, 0.8, 0.75), (0.65, 1.0, 0.5)]):
            base = len(bm_verts)
            seg = 7
            for i in range(seg):
                a = 2 * math.pi * i / seg
                bm_verts.append((math.cos(a) * radius * r, math.sin(a) * radius * r, z0 * height))
            bm_verts.append((0.0, 0.0, z1 * height))
            for i in range(seg):
                bm_faces.append((base + i, base + (i + 1) % seg, base + seg))
        tm = bpy.data.meshes.new('Abeto%d' % k)
        tm.from_pydata(bm_verts, [], bm_faces)
        tm.materials.append(mat)
        tree = bpy.data.objects.new('Abeto%d' % k, tm)
        scene.collection.objects.link(tree)
        sel = pick == k
        pts = np.stack([X[sel], -Z[sel], h[sel] - 1.0], axis=1).astype(np.float32)
        pm = bpy.data.meshes.new('PuntosAbeto%d' % k)
        pm.vertices.add(len(pts))
        pm.vertices.foreach_set('co', pts.ravel())
        holder = bpy.data.objects.new('Bosque%d' % k, pm)
        scene.collection.objects.link(holder)
        holder.instance_type = 'VERTS'
        tree.parent = holder
        tree.hide_render = False


if args.forest:
    forest()

# ── cielo y sol ──────────────────────────────────────────────────────────────
world = bpy.data.worlds.new('Cielo')
world.use_nodes = True
scene.world = world
wn = N(world.node_tree)
sky = wn.new('ShaderNodeTexSky')
try:
    sky.sky_type = 'MULTIPLE_SCATTERING'
except TypeError:
    pass
sky.sun_disc = True
sky.sun_size = math.radians(0.545)
sky.sun_intensity = 1.0
sky.altitude = 3000.0
sky.air_density = 1.0
sky.aerosol_density = 0.6
sky.ozone_density = 1.0
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
wn.link(sky.outputs[0], bg.inputs['Color'])
# Cielo cubierto a la vista: los rayos de cámara ven la luminancia del cielo físico sin su color (como la web,
# src/world/Atmosphere.ts), algo aplanada hacia el blanco; la luz que reciben montaña y nubes sigue siendo la física.
_bw = wn.new('ShaderNodeRGBToBW')
wn.link(sky.outputs[0], _bw.inputs[0])
_flat = wn.new('ShaderNodeMath', operation='POWER')
wn.link(_bw.outputs[0], _flat.inputs[0])
_flat.inputs[1].default_value = 0.85
_grey = wn.new('ShaderNodeBackground')
wn.link(_flat.outputs[0], _grey.inputs['Color'])
_lp = wn.new('ShaderNodeLightPath')
_mix = wn.new('ShaderNodeMixShader')
wn.link(_lp.outputs['Is Camera Ray'], _mix.inputs['Fac'])
wn.link(bg.outputs[0], _mix.inputs[1])
wn.link(_grey.outputs[0], _mix.inputs[2])
_wout = next(n for n in world.node_tree.nodes if n.type == 'OUTPUT_WORLD')
wn.link(_mix.outputs[0], _wout.inputs['Surface'])
if args.sun_keys:
    # Bajo el mar de nubes cerrado: cielo cubierto blanco y uniforme, sin sol; al abrirse, el cielo físico con su
    # sol. La mezcla cambia con p en cada fotograma (--sun-keys).
    _white = wn.new('ShaderNodeBackground')
    _white.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)
    _white.inputs['Strength'].default_value = args.overcast
    _sunmix = wn.new('ShaderNodeMixShader')
    wn.link(_mix.outputs[0], _sunmix.inputs[1])
    wn.link(_white.outputs[0], _sunmix.inputs[2])
    wn.link(_sunmix.outputs[0], _wout.inputs['Surface'])
    KEYED['sunmix'] = _sunmix
bg.inputs['Strength'].default_value = 1.0
if args.below:
    # Bajo el techo de nubes: luz de cielo cubierto, blanca, uniforme y sin sol (la paleta de dos tonos: nieve
    # blanca, roca oscura). La misma luz se ve en los claros del horizonte.
    for node in (bg, _grey):
        for l in list(node.inputs['Color'].links):
            world.node_tree.links.remove(l)
        node.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)
        node.inputs['Strength'].default_value = args.overcast

# ── cámara ───────────────────────────────────────────────────────────────────
cam_data = bpy.data.cameras.new('Camara')
cam_data.sensor_fit = 'VERTICAL'
cam_data.angle_y = math.radians(CAM['fovPortrait'] if args.portrait else CAM['fov'])
cam_data.clip_start = 2.0
cam_data.clip_end = 200000.0
cam = bpy.data.objects.new('Camara', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_mode = 'QUATERNION'

to_b = lambda v: Vector((v[0], -v[2], v[1]))

# Cámara de troceado fija (la del centro del tramo): los micropolígonos son los mismos en todos los fotogramas,
# así el relieve no «hierve» al avanzar.
dice_data = bpy.data.cameras.new('Troceado')
dice_data.sensor_fit = 'VERTICAL'
dice_data.angle_y = math.radians(CAM['fov'])
dice_data.clip_start = 2.0
dice_data.clip_end = 200000.0
dice_cam = bpy.data.objects.new('Troceado', dice_data)
scene.collection.objects.link(dice_cam)
_m = CAM['samples'][args.dice_frame if args.dice_frame >= 0 else len(CAM['samples']) // 2]
dice_cam.location = to_b(_m['pos'])
dice_cam.rotation_mode = 'QUATERNION'
dice_cam.rotation_quaternion = (to_b(_m['target']) - to_b(_m['pos'])).to_track_quat('-Z', 'Y')
scene.cycles.dicing_camera = dice_cam
scene.cycles.offscreen_dicing_scale = 4.0


def setv(sock, v):
    if abs(sock.default_value - v) > 1e-6:
        sock.default_value = v


def set_frame(i):
    s = CAM['samples'][i]
    pos, target, sun = to_b(s['pos']), to_b(s['target']), to_b(s['sun'])
    cam.location = pos
    cam.rotation_quaternion = (target - pos).to_track_quat('-Z', 'Y')
    sky.sun_elevation = math.asin(max(-1.0, min(1.0, sun.z)))
    # El nodo de cielo coloca el sol en +Y con rotación 0 y gira en sentido horario visto desde arriba.
    sky.sun_rotation = math.atan2(sun.x, sun.y)
    p = s['p']
    if 'sea_cover' in KEYED:
        # Solo se escribe lo que cambia: cualquier asignación (aunque sea el mismo valor) marca el material como
        # modificado y Cycles vuelve a desplazar y a montar el mar de nubes entero en ese fotograma.
        node, quant = KEYED['sea_cover']
        c = keyed(args.open_keys, p, 1.0)
        ab = max(0.0, min(1.0, (1.0 - c) / 0.48))
        setv(node.outputs[0], -1.0 if c >= 0.999 else float(np.interp(1.0 - c, np.linspace(0, 1, 101), quant)))
        setv(KEYED['sea_open'].outputs[0], ab)
        if 'sea_mat' in KEYED:
            # cerrado, la densidad es uniforme (más rápido); abierto, varía con el pasillo y la cercanía a la montaña
            try:
                if KEYED['sea_mat'].cycles.homogeneous_volume != (c >= 0.999):
                    KEYED['sea_mat'].cycles.homogeneous_volume = c >= 0.999
            except Exception:
                pass
        setv(KEYED['sea_bank'].outputs[0], 1.0 if c >= 0.999 else 0.0)
        _k = max(0.0, min(1.0, (p - 0.44) / 0.26))
        setv(KEYED['sea_corr'].outputs[0], _k * _k * (3 - 2 * _k))
        if ab > 0.0:
            # el pasillo solo cuenta con el mar abierto (va multiplicado por ab)
            cx, cy = KEYED['sea_cam']
            setv(cx.outputs[0], pos.x)
            setv(cy.outputs[0], pos.y)
    if 'sunmix' in KEYED:
        w = keyed(args.sun_keys, p, 1.0)
        setv(KEYED['sunmix'].inputs['Fac'], 1.0 - w)
        for g in KEYED.get('glow', []):
            setv(g.inputs['Strength'], 0.03 * 0.6 * args.overcast * (1.0 - w))


# ── render ───────────────────────────────────────────────────────────────────
scene.render.engine = 'CYCLES'
cy = scene.cycles
prefs = bpy.context.preferences.addons['cycles'].preferences
if args.device == 'GPU':
    prefs.compute_device_type = 'ONEAPI'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type != 'CPU'
    cy.device = 'GPU'
else:
    cy.device = 'CPU'
cy.samples = args.samples
cy.use_adaptive_sampling = True
cy.adaptive_threshold = args.noise
# sin búfer de teselas en disco: el disco C: va justo y un fotograma 4K cabe en memoria
cy.use_auto_tile = False
cy.use_denoising = not args.debug
cy.denoiser = 'OPENIMAGEDENOISE'
try:
    cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    cy.denoising_prefilter = 'ACCURATE'
except Exception:
    pass
cy.max_bounces = 16
cy.diffuse_bounces = 4
cy.glossy_bounces = 3
cy.transmission_bounces = 4
cy.volume_bounces = args.volume_bounces
# Nubes en bancos (volumen no homogéneo): el paso de integración manda en el coste. Más largo es mucho más rápido;
# las nubes salen algo más suaves, sin cambiar de forma.
cy.volume_step_rate = args.volume_step_rate
cy.volume_max_steps = 256
cy.transparent_max_bounces = 8
cy.caustics_reflective = False
cy.caustics_refractive = False
cy.sample_clamp_indirect = 8.0
scene.render.resolution_x = args.width
scene.render.resolution_y = args.height
scene.render.resolution_percentage = 100
scene.render.use_persistent_data = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.color_depth = '8'
scene.render.image_settings.compression = 30
if args.transparent:
    # el cielo sigue iluminando la escena, pero en la imagen queda transparente: la web pone el suyo con sus nubes
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
try:
    scene.view_settings.look = 'AgX - Medium High Contrast'
except TypeError:
    pass
scene.view_settings.exposure = args.exposure


if args.save_blend:
    set_frame(frames[0] if frames else 0)
    bpy.ops.wm.save_as_mainfile(filepath=args.save_blend)
    log('guardado', args.save_blend)

if args.mask:
    # Máscara para el movimiento de las nubes en la web: la montaña en rojo, el cielo en verde y la nube en negro
    # (el rojo es la «roca» de siempre; el verde permite pintar nubes altas en el cielo en tiempo real).
    # Se conservan los desplazamientos (silueta de la roca y relieve del techo de nubes); la nube es una superficie
    # negra opaca, así tapa la roca que queda por debajo de su techo.
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        out = next((n for n in nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if out is None:
            continue
        cloud = mat.name.startswith('Nube')
        for l in list(out.inputs['Volume'].links):
            links.remove(l)
        em = nodes.new('ShaderNodeEmission')
        em.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1.0) if cloud else (1.0, 0.0, 0.0, 1.0)
        em.inputs['Strength'].default_value = 1.0
        links.new(em.outputs[0], out.inputs['Surface'])
    for l in list(bg.inputs['Color'].links):
        world.node_tree.links.remove(l)
    bg.inputs['Color'].default_value = (0.0, 1.0, 0.0, 1.0)
    for l in list(_grey.inputs['Color'].links):
        world.node_tree.links.remove(l)
    _grey.inputs['Color'].default_value = (0.0, 1.0, 0.0, 1.0)
    for node in [bg, _grey] + ([_white] if args.sun_keys else []):
        node.inputs['Color'].default_value = (0.0, 1.0, 0.0, 1.0)
        node.inputs['Strength'].default_value = 1.0
    cy.samples = 4
    cy.use_adaptive_sampling = False
    cy.use_denoising = False
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
    scene.render.image_settings.color_mode = 'RGB'

os.makedirs(args.out, exist_ok=True)
log('escena lista;', len(frames), 'fotogramas a', args.width, 'x', args.height, '·', args.samples, 'muestras ·', args.device)
for f in frames:
    path = os.path.join(args.out, '%s%04d.png' % (args.prefix, f))
    if args.skip_existing and os.path.exists(path):
        continue
    set_frame(f)
    # Blender toma una ruta que empieza por «\\» como relativa al .blend: se renderiza a la carpeta temporal
    # local y se copia después a la ruta de red de WSL.
    tmp = os.path.join(bpy.app.tempdir, 'frame.png')
    scene.render.filepath = tmp
    t = time.time()
    bpy.ops.render.render(write_still=True)
    shutil.copyfile(tmp, path)
    log('fotograma', f, 'p = %.4f' % CAM['samples'][f]['p'], '→ %.1f s' % (time.time() - t))
log('fin')
