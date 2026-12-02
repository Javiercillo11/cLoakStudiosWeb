# Organismo simbionte — escena procedural de Blender (cLoak Studios · Génesis)
#
# Escultura orgánica en arco que evoca la C: un haz de fibras musculares retorcidas,
# zarcillos con cuatro comportamientos, venas, microfilamentos, membranas y gotas.
# Material morado de la C (no negro). Sin cabeza ni rasgos de personaje.
#
# Se ejecuta en el Blender del usuario a través del MCP en modo seguro:
# solo bpy/bmesh/mathutils/math/random, sin lambda, getattr dinámico, os ni globals().
# Cada capa va en su colección (Musculo, Tendones, Venas, Membranas, Microfilamentos,
# Gotas) y cada elemento es una curva editable, para poder animarlo o exportarlo a la web.
#
# Uso: abrir un archivo vacío y ejecutar todo el script. El render final se lanza aparte
# con render_final() (tarda más de lo que el MCP espera por llamada).

import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise

# ── Parámetros ────────────────────────────────────────────────
SEED = 7
N_FIBRAS = 56            # fibras del haz muscular
N_ZARCILLOS = 9          # zarcillos (incluye las dos colas enroscadas)
N_VENAS = 8
N_MICRO = 24             # microfilamentos en la zona de salpicadura
N_MEMBRANAS = 3
DENSIDAD_GOTAS = 1.0     # 1.0 ≈ 24 gotas
GROSOR = 1.0             # escala del grosor del cuerpo y de las fibras
LONGITUD = 1.0           # escala de los zarcillos y de la salpicadura
CURVATURA = 1.0          # intensidad de curvas, rizos y torsión
DEFORMACION = 1.0        # ruido de las trayectorias
TORSION_VUELTAS = 1.1    # vueltas del haz a lo largo del arco
ARCO_GRADOS = 290.0      # apertura del arco (C abierta a la derecha)

COLOR_SOMBRA = (0.055, 0.004, 0.075, 1.0)   # lineal
COLOR_BASE = (0.30, 0.022, 0.42, 1.0)       # morado de la C, compensado para AgX
COLOR_CRESTA = (0.66, 0.05, 0.78, 1.0)
COLOR_MEMBRANA = (0.90, 0.12, 0.90, 1.0)
ROUGHNESS_CRESTA = 0.05
ROUGHNESS_VALLE = 0.16

INTENSIDAD_LUZ = 1.0
RESOLUCION = 2048        # cuadrada
SAMPLES = 192
VOXEL = 0.0014           # fusión del músculo (m)
U_LIBRE = 0.76           # a partir de aquí las fibras salen sueltas (salpicadura)
U_FUSION = 0.88          # hasta aquí se funden con el núcleo
RELIEVE_FIBRAS = 0.78    # cuánto asoman las fibras fundidas (1 = superficie)

RUTA_BLEND = r"\\wsl.localhost\Ubuntu\home\javiersanchez\projects\cLoakStudiosWeb-simbionte\CLOAK_IMMERSIVE_PLAN\cloak_simbionte_organismo.blend"
RUTA_RENDER = r"\\wsl.localhost\Ubuntu\home\javiersanchez\projects\cLoakStudiosWeb-simbionte\CLOAK_IMMERSIVE_PLAN\cloak_simbionte_organismo.png"

rng = random.Random(SEED)


# ── Utilidades ────────────────────────────────────────────────
def sm(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def coleccion(nombre):
    c = bpy.data.collections.get(nombre)
    if c is None:
        c = bpy.data.collections.new(nombre)
        bpy.context.scene.collection.children.link(c)
    return c


def limpiar_escena():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for cu in list(bpy.data.curves):
        bpy.data.curves.remove(cu)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    for l in list(bpy.data.lights):
        bpy.data.lights.remove(l)


def curva(nombre, puntos, radios, col, mat, res_u=8, bevel_res=5):
    """Tubo NURBS con radio por punto. Queda como curva editable."""
    cu = bpy.data.curves.new(nombre, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1.0
    cu.bevel_resolution = bevel_res
    cu.use_fill_caps = True
    cu.resolution_u = res_u
    sp = cu.splines.new('NURBS')
    sp.points.add(len(puntos) - 1)
    sp.order_u = 4 if len(puntos) >= 4 else len(puntos)
    sp.use_endpoint_u = True
    for i in range(len(puntos)):
        p = puntos[i]
        sp.points[i].co = (p.x, p.y, p.z, 1.0)
        sp.points[i].radius = max(0.00005, radios[i])
    cu.materials.append(mat)
    o = bpy.data.objects.new(nombre, cu)
    col.objects.link(o)
    return o


# ── Espina: arco de la C ──────────────────────────────────────
PHI0 = math.radians(-55.0)
SPAN = math.radians(ARCO_GRADOS)


def espina(u):
    phi = PHI0 - SPAN * u
    r = 0.105 + 0.025 * u
    y = 0.025 * math.sin(math.pi * 1.2 * u) * CURVATURA
    return Vector((r * math.cos(phi), y, r * math.sin(phi)))


def marco(u):
    """Tangente, normal en el plano (hacia fuera) y binormal."""
    e = 0.002
    t = (espina(min(1.0, u + e)) - espina(max(0.0, u - e))).normalized()
    phi = PHI0 - SPAN * u
    d = Vector((math.cos(phi), 0.0, math.sin(phi)))
    d = (d - t * d.dot(t)).normalized()
    b = t.cross(d).normalized()
    return t, d, b


def radio_cuerpo(u):
    return GROSOR * (0.034 * sm(0.0, 0.14, u) * (1.0 - 0.5 * sm(0.42, 0.86, u)) + 0.003)


def crear_espina(col):
    pts = [espina(i / 40.0) for i in range(41)]
    o = curva('Espina_guia', pts, [0.001] * 41, col, bpy.data.materials['Simbionte_Material'])
    o.data.bevel_depth = 0.0
    o.hide_render = True
    return o


# ── Fibras del músculo ───────────────────────────────────────
def fibra_puntos(f, n=44, u_desde=None, u_hasta=None):
    ua = f['u0'] if u_desde is None else max(f['u0'], u_desde)
    ub = f['u1'] if u_hasta is None else min(f['u1'], u_hasta)
    pts = []
    rad = []
    for i in range(n):
        u = ua + (ub - ua) * i / (n - 1)
        t, d, b = marco(u)
        R = radio_cuerpo(u)
        tau = 2 * math.pi * TORSION_VUELTAS * CURVATURA * u + f['th']
        off = (d * math.cos(tau) + b * math.sin(tau)) * (f['rho'] * R)
        s = sm(f['us'], 1.0, u)
        # salpicadura: el haz se abre hacia fuera y hacia el hueco de la C
        off = off * (1.0 + 2.5 * f['spread'] * s)
        off += d * (s ** 1.5) * f['L'] * LONGITUD
        w = noise.noise_vector(Vector((u * 6.0 + f['seed'], f['seed'] * 0.3, 1.7)))
        off += w * (0.004 + 0.012 * s) * DEFORMACION
        # rizo en la punta
        if s > 0.0:
            ang = f['curl'] * CURVATURA * s * s * 2.2
            off = Matrix.Rotation(ang, 3, t) @ off
        p = espina(u) + off
        pts.append(p)
        taper = sm(f['u0'], f['u0'] + 0.06, u) * (1.0 - sm(f['u1'] - 0.12, f['u1'], u)) ** 0.7
        r = R * f['k'] * (0.35 + 0.65 * taper) * (1.0 - 0.35 * s)
        if u > f['u1'] - 0.02:
            r *= 0.35
        rad.append(max(0.0003, r))
    return pts, rad


def generar_fibras():
    fibras = []
    for i in range(N_FIBRAS):
        fibras.append({
            'rho': math.sqrt(rng.random()) * 0.88,
            'th': rng.random() * 2 * math.pi,
            'k': rng.uniform(0.14, 0.30),
            'u0': rng.uniform(0.0, 0.10),
            'u1': rng.uniform(0.80, 1.0),
            'us': rng.uniform(0.70, 0.86),
            'spread': rng.uniform(0.2, 1.0),
            'L': rng.uniform(0.01, 0.075),
            'curl': rng.uniform(-1.0, 1.0),
            'seed': rng.uniform(0, 100),
        })
    return fibras


def crear_musculo(fibras, col_musculo, col_tendones, mat):
    # Parte densa: núcleo + tramo fundido de cada fibra → remallado por vóxeles
    partes = []
    core_pts = []
    core_r = []
    for i in range(48):
        u = 0.01 + 0.91 * i / 47
        core_pts.append(espina(u))
        core_r.append(radio_cuerpo(u) * 0.86 * (1.0 - sm(0.70, 0.92, u)) + 0.0006)
    partes.append(curva('tmp_nucleo', core_pts, core_r, col_musculo, mat, res_u=6, bevel_res=6))
    for i in range(len(fibras)):
        # dentro de la masa las fibras van hundidas: solo marcan surcos poco profundos
        fi = dict(fibras[i])
        fi['rho'] = fi['rho'] * RELIEVE_FIBRAS
        pts, rad = fibra_puntos(fi, 40, None, U_FUSION)
        # se afinan hasta cero al final del tramo fundido: sin «cuello» en la transición
        n = len(rad)
        ub = min(fi['u1'], U_FUSION)
        rad = [rad[k] * (1.0 - sm(ub - 0.10, ub, fi['u0'] + (ub - fi['u0']) * k / (n - 1))) for k in range(n)]
        partes.append(curva('tmp_fibra_%02d' % i, pts, rad, col_musculo, mat, res_u=6, bevel_res=4))
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    for p in partes:
        m = bpy.data.meshes.new_from_object(p.evaluated_get(dg))
        m.transform(p.matrix_world)
        bm.from_mesh(m)
        bpy.data.meshes.remove(m)
    me = bpy.data.meshes.new('Musculo_masa')
    bm.to_mesh(me)
    bm.free()
    for p in partes:
        cu = p.data
        bpy.data.objects.remove(p)
        bpy.data.curves.remove(cu)
    masa = bpy.data.objects.new('Musculo_masa', me)
    col_musculo.objects.link(masa)
    r = masa.modifiers.new('Fusion', 'REMESH')
    r.mode = 'VOXEL'
    r.voxel_size = VOXEL
    r.use_smooth_shade = True
    s = masa.modifiers.new('Suavizado', 'LAPLACIANSMOOTH')
    s.iterations = 14
    s.lambda_factor = 1.0
    s.use_volume_preserve = True
    s.use_normalized = True
    me.materials.append(mat)
    # Tramo libre de cada fibra (salpicadura) como curva editable; arranca dentro de la
    # masa para que la unión no se vea. Sueltas desde antes parecían cables.
    for i in range(len(fibras)):
        f = fibras[i]
        if f['u1'] <= U_LIBRE + 0.04:
            continue
        pts, rad = fibra_puntos(f, 36, U_LIBRE, None)
        # nace con radio cero dentro de la masa: sin tapas visibles en la unión
        rad = [rad[k] * sm(0.0, 6.0, k) for k in range(len(rad))]
        curva('Fibra_%02d' % i, pts, rad, col_tendones, mat)
    return masa


# ── Zarcillos ────────────────────────────────────────────────
def zarcillo(nombre, tipo, ub, lado, largo, r0, col, mat):
    t, d, b = marco(ub)
    base = espina(ub) + d * radio_cuerpo(ub) * 0.6
    pts = []
    rad = []
    n = 34
    for i in range(n):
        s = i / (n - 1)
        L = largo * LONGITUD
        if tipo == 'arco':
            p = base + d * (math.sin(math.pi * 0.85 * s) * L * 0.55) + t * lado * (s * L * 0.8)
            p += b * math.sin(s * math.pi * 2) * 0.006 * CURVATURA
            q = Matrix.Rotation(lado * s * s * 2.4 * CURVATURA, 3, b) @ (p - base)
            p = base + q
        elif tipo == 'gravedad':
            p = base + d * (s * L * 0.25) + Vector((0, 0, -1)) * (s ** 1.4 * L) + t * lado * s * L * 0.2
            # rizo final
            ang = s * s * 3.0 * CURVATURA
            p += Vector((math.cos(ang) - 1.0, 0, math.sin(ang))) * 0.008 * s * lado
        elif tipo == 'horizontal':
            p = base + Vector((1, 0, 0)) * (s * L) + Vector((0, 0, 1)) * math.sin(s * math.pi * 1.3) * 0.012 * lado
            p += b * math.sin(s * 9.0) * 0.003 * DEFORMACION
        elif tipo == 'enroscado':
            uu = ub + lado * 0.22 * s
            tt, dd, bb = marco(uu)
            ang = s * 2 * math.pi * 0.9 * CURVATURA
            rr = radio_cuerpo(uu) * 1.05 + 0.002
            p = espina(uu) + (dd * math.cos(ang) + bb * math.sin(ang)) * rr
        else:  # cola enroscada (espiral logarítmica)
            ang = s * 2 * math.pi * 0.85 * CURVATURA
            rr = L * 0.35 * math.exp(-1.6 * s)
            p = base + t * (-lado) * (s * L * 0.45) + (d * math.cos(ang) + Vector((0, 0, -1)) * math.sin(ang)) * rr - d * rr
        w = noise.noise_vector(Vector((s * 4 + len(nombre), ub * 10, 3.3)))
        p += w * 0.002 * DEFORMACION
        pts.append(p)
        r = r0 * (1.0 - s) ** 0.85 + 0.00035
        r *= 1.0 + 0.12 * math.sin(s * 11.0 + ub * 20.0)
        rad.append(r)
    return curva(nombre, pts, rad, col, mat)


def crear_zarcillos(col, mat):
    tipos = [
        ('Zarcillo_arco_1', 'arco', 0.58, 1, 0.09, 0.0045),
        ('Zarcillo_arco_2', 'arco', 0.70, -1, 0.07, 0.0035),
        ('Zarcillo_gravedad_1', 'gravedad', 0.30, 1, 0.08, 0.0040),
        ('Zarcillo_gravedad_2', 'gravedad', 0.20, -1, 0.06, 0.0028),
        ('Zarcillo_horizontal_1', 'horizontal', 0.95, 1, 0.07, 0.0030),
        ('Zarcillo_horizontal_2', 'horizontal', 0.06, 1, 0.06, 0.0026),
        ('Zarcillo_enroscado_1', 'enroscado', 0.36, 1, 0.10, 0.0032),
        ('Cola_1', 'cola', 0.015, 1, 0.07, 0.0040),
        ('Cola_2', 'cola', 0.04, 1, 0.05, 0.0026),
    ]
    out = []
    for i in range(min(N_ZARCILLOS, len(tipos))):
        nm, tp, ub, lado, largo, r0 = tipos[i]
        out.append(zarcillo(nm, tp, ub, lado, largo, r0, col, mat))
    return out


# ── Venas y microfilamentos ──────────────────────────────────
def crear_venas(col, mat):
    for i in range(N_VENAS):
        ua = rng.uniform(0.05, 0.6)
        ub = ua + rng.uniform(0.15, 0.35)
        th = rng.random() * 2 * math.pi
        pts = []
        rad = []
        r0 = rng.uniform(0.0005, 0.0009)
        for k in range(30):
            u = ua + (ub - ua) * k / 29
            t, d, b = marco(u)
            tau = 2 * math.pi * TORSION_VUELTAS * CURVATURA * u + th + 0.35 * math.sin(k * 0.4 + i)
            R = radio_cuerpo(u)
            pts.append(espina(u) + (d * math.cos(tau) + b * math.sin(tau)) * (R * 0.80))
            rad.append(r0 * (0.6 + 0.4 * math.sin(math.pi * k / 29)) * (1.0 + 0.3 * math.sin(k * 1.7)))
        curva('Vena_%02d' % i, pts, rad, col, mat, res_u=6, bevel_res=3)


def crear_microfilamentos(fibras, col, mat):
    puntas = []
    for f in fibras:
        if f['us'] < 0.80:
            pts, rad = fibra_puntos(f, 20, 0.8, None)
            puntas.append(pts)
    n = 0
    tries = 0
    while n < N_MICRO and tries < 500 and len(puntas) > 1:
        tries += 1
        a = rng.choice(puntas)
        b = rng.choice(puntas)
        if a is b:
            continue
        pa = a[rng.randint(4, len(a) - 1)]
        pb = b[rng.randint(4, len(b) - 1)]
        dist = (pa - pb).length
        if dist < 0.006 or dist > 0.035:
            continue
        m = (pa + pb) * 0.5 + Vector((0, 0, -0.25 * dist))  # combado por gravedad
        pts = [pa, pa.lerp(m, 0.5), m, m.lerp(pb, 0.5), pb]
        r = rng.uniform(0.0003, 0.0006)
        rad = [r * 1.6, r, r * 0.45, r, r * 1.6]                # cuello fino
        curva('Micro_%02d' % n, pts, rad, col, mat, res_u=8, bevel_res=2)
        n += 1


# ── Membranas ────────────────────────────────────────────────
def crear_membranas(fibras, col, mat):
    # pares de fibras vecinas en la sección (ordenadas por ángulo)
    orden = sorted([(f['th'], k) for k, f in enumerate(fibras) if f['us'] < 0.78 and f['spread'] > 0.45])
    abiertas = [fibras[k] for _, k in orden]
    hechas = 0
    i = 0
    while hechas < N_MEMBRANAS and i + 1 < len(abiertas):
        fa = abiertas[i]
        fb = abiertas[i + 1]
        i += 2
        pa, _ = fibra_puntos(fa, 24, 0.74, 0.94)
        pb, _ = fibra_puntos(fb, 24, 0.74, 0.94)
        bm = bmesh.new()
        NU = len(pa) - 1
        NV = 10
        filas = []
        for iu in range(NU + 1):
            fila = []
            for iv in range(NV + 1):
                v = iv / NV
                alcance = 1.0 - 0.45 * math.sin(math.pi * v) ** 1.5   # borde libre cóncavo
                k = min(NU, int(round(iu * alcance)))
                p = pa[k].lerp(pb[k], v)
                p += Vector((0, 0, -0.004 * math.sin(math.pi * v)))   # se comba
                fila.append(bm.verts.new(p))
            filas.append(fila)
        for iu in range(NU):
            for iv in range(NV):
                try:
                    bm.faces.new((filas[iu][iv], filas[iu][iv + 1], filas[iu + 1][iv + 1], filas[iu + 1][iv]))
                except ValueError:
                    pass
        me = bpy.data.meshes.new('Membrana_%d' % hechas)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new('Membrana_%d' % hechas, me)
        col.objects.link(o)
        so = o.modifiers.new('Grosor', 'SOLIDIFY')
        so.thickness = 0.0004
        so.offset = 0.0
        sd = o.modifiers.new('Suave', 'SUBSURF')
        sd.levels = 2
        sd.render_levels = 2
        for pl in me.polygons:
            pl.use_smooth = True
        me.materials.append(mat)
        hechas += 1


# ── Gotas ────────────────────────────────────────────────────
def crear_gotas(fibras, col, mat):
    bm = bmesh.new()
    n_corona = int(14 * DENSIDAD_GOTAS)
    n_puntas = int(10 * DENSIDAD_GOTAS)
    hilos = []
    for i in range(n_corona):
        u = rng.uniform(0.50, 0.97)
        t, d, b = marco(u)
        r = rng.choice([0.0012, 0.0018, 0.0025, 0.0035, 0.0045])
        c = espina(u) + d * (radio_cuerpo(u) + rng.uniform(0.006, 0.04) * LONGITUD) + b * rng.uniform(-0.01, 0.01)
        M = Matrix.Translation(c) @ Matrix.Diagonal((r, r, r * rng.uniform(1.0, 1.25), 1.0))
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0, matrix=M)
    puntas = [f for f in fibras if f['u1'] > 0.9]
    for i in range(min(n_puntas, len(puntas))):
        f = puntas[i]
        pts, rad = fibra_puntos(f, 20, 0.9, None)
        tip = pts[-1]
        dirv = (pts[-1] - pts[-3]).normalized()
        r = rng.uniform(0.0012, 0.003)
        c = tip + dirv * rng.uniform(0.004, 0.012)
        M = Matrix.Translation(c) @ Matrix.Diagonal((r, r, r * 1.2, 1.0))
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0, matrix=M)
        if i % 2 == 0:
            hilos.append((tip, c, r))
    me = bpy.data.meshes.new('Gotas')
    bm.to_mesh(me)
    bm.free()
    for pl in me.polygons:
        pl.use_smooth = True
    me.materials.append(mat)
    o = bpy.data.objects.new('Gotas', me)
    col.objects.link(o)
    for k in range(len(hilos)):
        a, c, r = hilos[k]
        m = a.lerp(c, 0.5) + Vector((0, 0, -0.0015))
        curva('Hilo_gota_%02d' % k, [a, a.lerp(m, 0.5), m, m.lerp(c, 0.5), c],
              [0.0005, 0.00025, 0.00012, 0.00025, r * 0.45], col, mat, res_u=10, bevel_res=3)


# ── Materiales ───────────────────────────────────────────────
def material_simbionte():
    mat = bpy.data.materials.new('Simbionte_Material')
    mat.use_nodes = True
    nt = mat.node_tree
    N = nt.nodes
    L = nt.links
    for n in list(N):
        if n.type != 'OUTPUT_MATERIAL':
            N.remove(n)
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    tc = N.new('ShaderNodeTexCoord')
    geo = N.new('ShaderNodeNewGeometry')
    cav = N.new('ShaderNodeMapRange')
    cav.inputs['From Min'].default_value = 0.47
    cav.inputs['From Max'].default_value = 0.56
    L.new(geo.outputs['Pointiness'], cav.inputs['Value'])
    cr = N.new('ShaderNodeValToRGB')
    e = cr.color_ramp.elements
    e[0].color = COLOR_SOMBRA
    e[1].color = COLOR_CRESTA
    mid = e.new(0.55)
    mid.color = COLOR_BASE
    L.new(cav.outputs['Result'], cr.inputs['Fac'])
    nz = N.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 25
    nz.inputs['Detail'].default_value = 4
    L.new(tc.outputs['Object'], nz.inputs['Vector'])
    mix = N.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 0.3
    L.new(cr.outputs['Color'], mix.inputs['A'])
    L.new(nz.outputs['Color'], mix.inputs['B'])
    bs = N.new('ShaderNodeBsdfPrincipled')
    L.new(mix.outputs['Result'], bs.inputs['Base Color'])
    bs.inputs['Metallic'].default_value = 0.05
    bs.inputs['IOR'].default_value = 1.42
    bs.inputs['Specular IOR Level'].default_value = 0.7
    bs.inputs['Specular Tint'].default_value = (1.0, 0.85, 1.0, 1.0)
    rr = N.new('ShaderNodeMapRange')
    rr.inputs['To Min'].default_value = ROUGHNESS_VALLE
    rr.inputs['To Max'].default_value = ROUGHNESS_CRESTA
    L.new(cav.outputs['Result'], rr.inputs['Value'])
    L.new(rr.outputs['Result'], bs.inputs['Roughness'])
    bs.inputs['Coat Weight'].default_value = 1.0
    bs.inputs['Coat Roughness'].default_value = 0.015
    bs.inputs['Coat IOR'].default_value = 1.38
    bs.inputs['Subsurface Weight'].default_value = 0.08
    bs.inputs['Subsurface Radius'].default_value = (0.9, 0.2, 1.0)
    bs.inputs['Subsurface Scale'].default_value = 0.002
    bs.inputs['Thin Film IOR'].default_value = 1.4
    tf = N.new('ShaderNodeMapRange')
    tf.inputs['From Min'].default_value = 0.58
    tf.inputs['From Max'].default_value = 0.75
    tf.inputs['To Max'].default_value = 240
    L.new(nz.outputs['Fac'], tf.inputs['Value'])
    L.new(tf.outputs['Result'], bs.inputs['Thin Film Thickness'])
    # microdetalle: surcos longitudinales + poros/venillas, bump muy sutil
    vor = N.new('ShaderNodeTexVoronoi')
    vor.feature = 'DISTANCE_TO_EDGE'
    vor.inputs['Scale'].default_value = 420
    L.new(tc.outputs['Object'], vor.inputs['Vector'])
    nz2 = N.new('ShaderNodeTexNoise')
    nz2.inputs['Scale'].default_value = 1400
    nz2.inputs['Detail'].default_value = 3
    L.new(tc.outputs['Object'], nz2.inputs['Vector'])
    b1 = N.new('ShaderNodeBump')
    b1.inputs['Strength'].default_value = 0.06
    b1.inputs['Distance'].default_value = 0.00005
    L.new(vor.outputs['Distance'], b1.inputs['Height'])
    b2 = N.new('ShaderNodeBump')
    b2.inputs['Strength'].default_value = 0.04
    b2.inputs['Distance'].default_value = 0.00002
    L.new(nz2.outputs['Fac'], b2.inputs['Height'])
    L.new(b1.outputs['Normal'], b2.inputs['Normal'])
    L.new(b2.outputs['Normal'], bs.inputs['Normal'])
    L.new(bs.outputs['BSDF'], out.inputs['Surface'])
    return mat


def material_membrana(base):
    mm = base.copy()
    mm.name = 'Simbionte_Membrana'
    N = mm.node_tree.nodes
    L = mm.node_tree.links
    bs = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    bs.inputs['Transmission Weight'].default_value = 0.55
    bs.inputs['Thin Wall'].default_value = True
    tr = N.new('ShaderNodeBsdfTranslucent')
    tr.inputs['Color'].default_value = COLOR_MEMBRANA
    mx = N.new('ShaderNodeMixShader')
    mx.inputs['Fac'].default_value = 0.35
    L.new(bs.outputs['BSDF'], mx.inputs[1])
    L.new(tr.outputs['BSDF'], mx.inputs[2])
    L.new(mx.outputs['Shader'], out.inputs['Surface'])
    return mm


def material_tarjeta(nombre, pico):
    m = bpy.data.materials.new(nombre)
    m.use_nodes = True
    nt = m.node_tree
    NN = nt.nodes
    for n in list(NN):
        if n.type != 'OUTPUT_MATERIAL':
            NN.remove(n)
    out = next(n for n in NN if n.type == 'OUTPUT_MATERIAL')
    tc = NN.new('ShaderNodeTexCoord')
    sep = NN.new('ShaderNodeSeparateXYZ')
    mu = NN.new('ShaderNodeMath')
    mu.operation = 'PINGPONG'
    mu.inputs[1].default_value = 0.5
    mv = NN.new('ShaderNodeMath')
    mv.operation = 'PINGPONG'
    mv.inputs[1].default_value = 0.5
    su = NN.new('ShaderNodeMapRange')
    su.interpolation_type = 'SMOOTHSTEP'
    su.inputs['From Max'].default_value = 0.5
    sv = NN.new('ShaderNodeMapRange')
    sv.interpolation_type = 'SMOOTHSTEP'
    sv.inputs['From Max'].default_value = 0.25
    mul = NN.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    st = NN.new('ShaderNodeMath')
    st.operation = 'MULTIPLY'
    st.inputs[1].default_value = pico
    em = NN.new('ShaderNodeEmission')
    L = nt.links
    L.new(tc.outputs['UV'], sep.inputs[0])
    L.new(sep.outputs['X'], mu.inputs[0])
    L.new(sep.outputs['Y'], mv.inputs[0])
    L.new(mu.outputs[0], su.inputs['Value'])
    L.new(mv.outputs[0], sv.inputs['Value'])
    L.new(su.outputs['Result'], mul.inputs[0])
    L.new(sv.outputs['Result'], mul.inputs[1])
    L.new(mul.outputs[0], st.inputs[0])
    L.new(st.outputs[0], em.inputs['Strength'])
    L.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


# ── Luces y cámara ───────────────────────────────────────────
CENTRO = Vector((0.0, 0.0, 0.0))


def apuntar(o, objetivo, eje='-Z'):
    o.rotation_euler = (objetivo - o.location).normalized().to_track_quat(eje, 'Y').to_euler()


def luz_area(nombre, loc, sx, sy, potencia, color, col):
    ld = bpy.data.lights.new(nombre, 'AREA')
    ld.shape = 'RECTANGLE'
    ld.size = sx
    ld.size_y = sy
    ld.energy = potencia * INTENSIDAD_LUZ
    ld.color = color
    o = bpy.data.objects.new(nombre, ld)
    o.location = loc
    col.objects.link(o)
    apuntar(o, CENTRO)
    o.visible_camera = False
    return o


def tarjeta(nombre, loc, sx, sy, pico, col):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    me = bpy.data.meshes.new(nombre)
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name='UVMap')
    uvl = me.uv_layers[0]
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (v.x + 0.5, v.y + 0.5)
    me.materials.append(material_tarjeta(nombre + '_mat', pico * INTENSIDAD_LUZ))
    o = bpy.data.objects.new(nombre, me)
    o.location = loc
    o.scale = (sx, sy, 1.0)
    col.objects.link(o)
    apuntar(o, CENTRO, 'Z')
    o.visible_camera = False
    o.visible_shadow = False
    return o


def crear_iluminacion_y_camara():
    col = coleccion('Estudio')
    s = bpy.context.scene
    w = bpy.data.worlds.new('Negro')
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.0, 0.0, 0.0, 1.0)
    s.world = w
    luz_area('Key_violeta', Vector((-0.55, -0.6, 0.55)), 0.6, 0.35, 18, (0.62, 0.42, 1.0), col)
    luz_area('Rim_magenta', Vector((0.35, 0.65, 0.25)), 0.06, 0.7, 55, (1.0, 0.25, 0.85), col)
    luz_area('Rim_magenta_2', Vector((-0.45, 0.55, -0.2)), 0.05, 0.6, 30, (0.85, 0.2, 1.0), col)
    luz_area('Fill_tenue', Vector((0.7, -0.5, -0.3)), 0.6, 0.6, 0.6, (0.8, 0.85, 1.0), col)
    cd = bpy.data.cameras.new('Camara_Organismo')
    cd.lens = 100
    cd.sensor_width = 36
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = 11
    cam = bpy.data.objects.new('Camara_Organismo', cd)
    col.objects.link(cam)
    cam.location = CENTRO + Vector((0.18, -1.32, 0.16))
    apuntar(cam, CENTRO)
    cd.dof.focus_distance = (cam.location - CENTRO).length - 0.02
    s.camera = cam
    # tarjetas especulares alrededor de la cámara (fuera de cuadro): reflejos largos
    c = cam.location
    tarjeta('Tarjeta_cenital', c + Vector((-0.25, 0.25, 0.75)), 1.0, 0.25, 14.0, col)
    tarjeta('Tarjeta_izquierda', c + Vector((-0.8, 0.35, 0.05)), 0.22, 0.9, 11.0, col)
    tarjeta('Tarjeta_derecha_baja', c + Vector((0.75, 0.3, -0.45)), 0.5, 0.2, 7.0, col)
    return cam


# ── Render y compositor ──────────────────────────────────────
def configurar_render():
    s = bpy.context.scene
    try:
        s.render.engine = 'CYCLES'
    except TypeError as e:
        print(e)
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.015
    s.cycles.max_bounces = 16
    s.cycles.glossy_bounces = 8
    s.cycles.transmission_bounces = 12
    s.cycles.blur_glossy = 0.5
    s.render.resolution_x = RESOLUCION
    s.render.resolution_y = RESOLUCION
    s.render.resolution_percentage = 100
    s.render.film_transparent = False
    s.view_settings.view_transform = 'AgX'
    try:
        s.view_settings.look = 'AgX - Punchy'
    except Exception as e:
        print('look', e)
    imf = s.render.image_settings
    try:
        imf.media_type = 'IMAGE'
    except Exception as e:
        print('media_type', e)
    imf.file_format = 'PNG'
    s.render.filepath = RUTA_RENDER


def configurar_compositor():
    """Bloom muy sutil. Si la API del compositor no coincide, se omite sin romper."""
    s = bpy.context.scene
    try:
        g = bpy.data.node_groups.new('Comp_Organismo', 'CompositorNodeTree')
        g.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        rl = g.nodes.new('CompositorNodeRLayers')
        gl = g.nodes.new('CompositorNodeGlare')
        out = g.nodes.new('NodeGroupOutput')
        try:
            gl.glare_type = 'BLOOM'
        except Exception:
            gl.inputs['Type'].default_value = 'Bloom'
        gl.inputs['Threshold'].default_value = 2.5
        gl.inputs['Strength'].default_value = 0.25
        gl.inputs['Size'].default_value = 0.35
        g.links.new(rl.outputs['Image'], gl.inputs['Image'])
        g.links.new(gl.outputs['Image'], out.inputs[0])
        s.compositing_node_group = g
        print('compositor ok')
        return g
    except Exception as e:
        print('compositor omitido:', e)
        return None


# ── Construcción ─────────────────────────────────────────────
def construir():
    limpiar_escena()
    for g in list(bpy.data.node_groups):
        bpy.data.node_groups.remove(g)
    mat = material_simbionte()
    mmem = material_membrana(mat)
    c_m = coleccion('Musculo')
    c_t = coleccion('Tendones')
    c_v = coleccion('Venas')
    c_mem = coleccion('Membranas')
    c_mi = coleccion('Microfilamentos')
    c_g = coleccion('Gotas')
    crear_espina(coleccion('Guias'))
    fibras = generar_fibras()
    crear_musculo(fibras, c_m, c_t, mat)
    crear_zarcillos(c_t, mat)
    crear_venas(c_v, mat)
    crear_microfilamentos(fibras, c_mi, mat)
    crear_membranas(fibras, c_mem, mmem)
    crear_gotas(fibras, c_g, mat)
    crear_iluminacion_y_camara()
    configurar_render()
    configurar_compositor()
    bpy.ops.wm.save_as_mainfile(filepath=RUTA_BLEND)
    print('construido:', len(bpy.data.objects), 'objetos')


def render_final():
    bpy.ops.render.render(write_still=True)
    print('render guardado en', RUTA_RENDER)


construir()
