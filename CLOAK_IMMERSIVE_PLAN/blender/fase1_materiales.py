# GÉNESIS · Simbionte procedural — FASE 1: investigación y prueba de material
#
# Tres materiales de prueba, cada uno sobre una muestra geométrica (esfera + fibras
# de distinto grosor adheridas por los extremos y levantadas en el centro):
#   1. Obsidiana_humeda          negro obsidiana húmedo
#   2. Morado_negro_translucido  morado negro con translucidez según grosor (SSS)
#   3. Fibra_muscular            fibra muscular orgánica con estrías y especular anisótropo
#
# Microtextura 100 % procedural en cuatro escalas (arrugas, crestas de tensión
# superficial, microsurcos y grano fino). La capa húmeda (coat) solo recibe las
# escalas grandes: la película de líquido alisa el microdetalle, como en un tejido real.
#
# Cada material tiene una segunda salida (ROUGH) que emite su roughness en gris, para
# la lámina de comparación. set_vista('BEAUTY' | 'ROUGH') alterna entre ambas.
#
# Modo seguro del MCP: solo bpy/bmesh/mathutils/math/random, sin lambdas ni getattr.
# Uso: ejecutar el archivo completo (construye y guarda). Los renders se lanzan aparte:
#   render_material(i)  · render_comparativa()  · render_roughness()

import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise

# ── Parámetros ────────────────────────────────────────────────
SEED = 11
RADIO_ESFERA = 0.40
SEPARACION = 1.15
N_FIBRAS = 9
RADIOS_FIBRA = [0.034, 0.024, 0.016, 0.011, 0.008, 0.006, 0.0045, 0.003, 0.002]
SAMPLES = 160
RES_MATERIAL = 1200            # render individual, cuadrado
RES_COMP = (2400, 1000)        # comparativa
INTENSIDAD_LUZ = 1.0

RAIZ = r"\\wsl.localhost\Ubuntu\home\javiersanchez\projects\cLoakStudiosWeb-simbionte\CLOAK_IMMERSIVE_PLAN\fase1_materiales"
RUTA_BLEND = RAIZ + r"\cloak_simbionte_fase1_materiales.blend"

NOMBRES = ['Obsidiana_humeda', 'Morado_negro_translucido', 'Fibra_muscular']
ARCHIVOS = ['fase1_mat1_obsidiana_humeda.png', 'fase1_mat2_morado_negro_translucido.png',
            'fase1_mat3_fibra_muscular.png']

rng = random.Random(SEED)


# ── Utilidades ────────────────────────────────────────────────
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
    for c in list(bpy.data.cameras):
        bpy.data.cameras.remove(c)
    for g in list(bpy.data.node_groups):
        bpy.data.node_groups.remove(g)


def apuntar(o, objetivo, eje='-Z'):
    o.rotation_euler = (objetivo - o.location).normalized().to_track_quat(eje, 'Y').to_euler()


def rampa(N, fac_socket, L, colores):
    """ColorRamp con [(pos, (r,g,b)), ...]."""
    cr = N.new('ShaderNodeValToRGB')
    e = cr.color_ramp.elements
    e[0].position = colores[0][0]
    e[0].color = colores[0][1] + (1.0,)
    e[1].position = colores[-1][0]
    e[1].color = colores[-1][1] + (1.0,)
    for pos, col in colores[1:-1]:
        el = e.new(pos)
        el.color = col + (1.0,)
    L.new(fac_socket, cr.inputs['Fac'])
    return cr


def rango(N, L, socket, a, b, c, d, suave=False):
    mr = N.new('ShaderNodeMapRange')
    if suave:
        mr.interpolation_type = 'SMOOTHSTEP'
    mr.inputs['From Min'].default_value = a
    mr.inputs['From Max'].default_value = b
    mr.inputs['To Min'].default_value = c
    mr.inputs['To Max'].default_value = d
    L.new(socket, mr.inputs['Value'])
    return mr


def bump(N, L, altura, fuerza, distancia, normal_previa=None):
    b = N.new('ShaderNodeBump')
    b.inputs['Strength'].default_value = fuerza
    b.inputs['Distance'].default_value = distancia
    L.new(altura, b.inputs['Height'])
    if normal_previa is not None:
        L.new(normal_previa, b.inputs['Normal'])
    return b.outputs['Normal']


def nuevo_material(nombre):
    mat = bpy.data.materials.new(nombre)
    mat.use_nodes = True
    N = mat.node_tree.nodes
    for n in list(N):
        N.remove(n)
    out = N.new('ShaderNodeOutputMaterial')
    out.label = 'BEAUTY'
    out.name = 'BEAUTY'
    out.is_active_output = True
    return mat, N, mat.node_tree.links, out


def salida_roughness(N, L, socket_rough):
    """Segunda salida: emite la roughness en gris (lámina de comparación)."""
    em = N.new('ShaderNodeEmission')
    L.new(socket_rough, em.inputs['Color'])
    o = N.new('ShaderNodeOutputMaterial')
    o.label = 'ROUGH'
    o.name = 'ROUGH'
    o.is_active_output = False
    L.new(em.outputs['Emission'], o.inputs['Surface'])


# ── Microdetalle procedural en cuatro escalas ─────────────────
def microdetalle(N, L, vec, k=1.0, escala=1.0):
    """Devuelve (normal_completa, normal_pelicula, altura_crestas, altura_arrugas).
    vec: socket vectorial (coordenadas de objeto)."""
    # distorsión orgánica de las coordenadas: nada de rejillas perfectas
    nd = N.new('ShaderNodeTexNoise')
    nd.inputs['Scale'].default_value = 2.2 * escala
    nd.inputs['Detail'].default_value = 2.0
    L.new(vec, nd.inputs['Vector'])
    vd = N.new('ShaderNodeVectorMath')
    vd.operation = 'MULTIPLY_ADD'
    vd.inputs[1].default_value = (0.09, 0.09, 0.09)
    L.new(nd.outputs['Color'], vd.inputs[0])
    L.new(vec, vd.inputs[2])
    v = vd.outputs['Vector']
    # 1) arrugas: celdas suaves grandes
    arr = N.new('ShaderNodeTexVoronoi')
    arr.feature = 'SMOOTH_F1'
    arr.inputs['Scale'].default_value = 7.0 * escala
    arr.inputs['Smoothness'].default_value = 1.0
    L.new(v, arr.inputs['Vector'])
    # 2) crestas de tensión superficial: bordes finos de celdas medianas
    # crestas sinuosas: isolíneas de un ruido (ridged noise), nunca celdas
    cre = N.new('ShaderNodeTexNoise')
    cre.inputs['Scale'].default_value = 6.0 * escala
    cre.inputs['Detail'].default_value = 3.0
    cre.inputs['Roughness'].default_value = 0.45
    L.new(v, cre.inputs['Vector'])
    cra = N.new('ShaderNodeMath')
    cra.operation = 'SUBTRACT'
    cra.inputs[1].default_value = 0.5
    L.new(cre.outputs['Fac'], cra.inputs[0])
    crb = N.new('ShaderNodeMath')
    crb.operation = 'ABSOLUTE'
    L.new(cra.outputs[0], crb.inputs[0])
    crm = rango(N, L, crb.outputs[0], 0.0, 0.035, 1.0, 0.0, suave=True)
    # 3) microsurcos: bandas distorsionadas
    wav = N.new('ShaderNodeTexWave')
    wav.wave_type = 'BANDS'
    wav.bands_direction = 'Z'
    wav.inputs['Scale'].default_value = 55.0 * escala
    wav.inputs['Distortion'].default_value = 9.0
    wav.inputs['Detail'].default_value = 3.0
    L.new(v, wav.inputs['Vector'])
    # 4) grano fino
    fin = N.new('ShaderNodeTexNoise')
    fin.inputs['Scale'].default_value = 650.0 * escala
    fin.inputs['Detail'].default_value = 4.0
    L.new(v, fin.inputs['Vector'])

    n1 = bump(N, L, arr.outputs['Distance'], 0.22 * k, 0.010)
    n2 = bump(N, L, crm.outputs['Result'], 0.12 * k, 0.0012, n1)
    n3 = bump(N, L, wav.outputs['Fac'], 0.10 * k, 0.0006, n2)
    n4 = bump(N, L, fin.outputs['Fac'], 0.07 * k, 0.0002, n3)
    # película húmeda: solo arrugas y crestas, más suaves
    p1 = bump(N, L, arr.outputs['Distance'], 0.22 * k, 0.010)
    p2 = bump(N, L, crm.outputs['Result'], 0.06 * k, 0.0012, p1)
    return n4, p2, crm.outputs['Result'], arr.outputs['Distance']


# ── Material 1: negro obsidiana húmedo ────────────────────────
def material_obsidiana():
    mat, N, L, out = nuevo_material('Obsidiana_humeda')
    tc = N.new('ShaderNodeTexCoord')
    nrm, pel, crestas, arrugas = microdetalle(N, L, tc.outputs['Object'])
    # manchas de humedad: zonas muy brillantes frente a zonas semisecas
    hum = N.new('ShaderNodeTexNoise')
    hum.inputs['Scale'].default_value = 3.0
    hum.inputs['Detail'].default_value = 5.0
    hum.inputs['Roughness'].default_value = 0.6
    L.new(tc.outputs['Object'], hum.inputs['Vector'])
    humedad = rango(N, L, hum.outputs['Fac'], 0.42, 0.62, 0.0, 1.0, suave=True)
    # color: negro con matiz ciruela muy profundo (rojo extra por AgX)
    col = rampa(N, arrugas, L, [(0.0, (0.004, 0.0018, 0.006)),
                                (0.6, (0.010, 0.0035, 0.014)),
                                (1.0, (0.022, 0.006, 0.030))])
    bs = N.new('ShaderNodeBsdfPrincipled')
    L.new(col.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['IOR'].default_value = 1.50
    bs.inputs['Specular IOR Level'].default_value = 0.55
    bs.inputs['Specular Tint'].default_value = (0.92, 0.86, 1.0, 1.0)
    # roughness base: semiseca 0.38 → húmeda 0.12; las crestas pulen un poco más
    rb = rango(N, L, humedad.outputs['Result'], 0.0, 1.0, 0.38, 0.12)
    rc = N.new('ShaderNodeMath')
    rc.operation = 'MULTIPLY_ADD'
    rc.inputs[1].default_value = -0.06
    L.new(crestas, rc.inputs[0])
    L.new(rb.outputs['Result'], rc.inputs[2])
    L.new(rc.outputs['Value'], bs.inputs['Roughness'])
    # capa húmeda: solo donde hay humedad
    cw = rango(N, L, humedad.outputs['Result'], 0.0, 1.0, 0.25, 1.0)
    L.new(cw.outputs['Result'], bs.inputs['Coat Weight'])
    bs.inputs['Coat Roughness'].default_value = 0.018
    bs.inputs['Coat IOR'].default_value = 1.36
    bs.inputs['Coat Tint'].default_value = (0.97, 0.93, 1.0, 1.0)
    L.new(pel, bs.inputs['Coat Normal'])
    L.new(nrm, bs.inputs['Normal'])
    L.new(bs.outputs['BSDF'], out.inputs['Surface'])
    # roughness efectiva percibida (para la lámina): mezcla base / coat
    ef = N.new('ShaderNodeMix')
    ef.data_type = 'FLOAT'
    L.new(cw.outputs['Result'], ef.inputs[0])
    L.new(rc.outputs['Value'], ef.inputs[2])
    ef.inputs[3].default_value = 0.018
    salida_roughness(N, L, ef.outputs[0])
    return mat


# ── Material 2: morado negro translúcido ──────────────────────
def material_morado_translucido():
    mat, N, L, out = nuevo_material('Morado_negro_translucido')
    tc = N.new('ShaderNodeTexCoord')
    nrm, pel, crestas, arrugas = microdetalle(N, L, tc.outputs['Object'], k=0.8)
    # color según ángulo: núcleo casi negro, ciruela en ángulos rasantes
    lw = N.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.35
    col = rampa(N, lw.outputs['Facing'], L, [(0.0, (0.020, 0.0035, 0.026)),
                                             (0.55, (0.055, 0.008, 0.065)),
                                             (1.0, (0.16, 0.022, 0.15))])
    bs = N.new('ShaderNodeBsdfPrincipled')
    L.new(col.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['IOR'].default_value = 1.42
    bs.inputs['Specular IOR Level'].default_value = 0.6
    # translucidez física por subsurface: radio corto, así que las fibras finas
    # (2–6 mm) dejan pasar luz y las gruesas y la esfera quedan densas y opacas
    bs.inputs['Subsurface Weight'].default_value = 1.0
    bs.inputs['Subsurface Radius'].default_value = (1.0, 0.16, 0.85)
    bs.inputs['Subsurface Scale'].default_value = 0.006
    try:
        bs.subsurface_method = 'RANDOM_WALK_SKIN'
    except Exception as e:
        print('sss', e)
    nz = N.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 4.5
    nz.inputs['Detail'].default_value = 3.0
    L.new(tc.outputs['Object'], nz.inputs['Vector'])
    rr = rango(N, L, nz.outputs['Fac'], 0.35, 0.65, 0.30, 0.14, suave=True)
    L.new(rr.outputs['Result'], bs.inputs['Roughness'])
    bs.inputs['Coat Weight'].default_value = 0.75
    bs.inputs['Coat Roughness'].default_value = 0.03
    bs.inputs['Coat IOR'].default_value = 1.36
    L.new(pel, bs.inputs['Coat Normal'])
    # iridiscencia muy sutil de la película (violeta según el ángulo)
    tf = rango(N, L, nz.outputs['Fac'], 0.5, 0.8, 0.0, 260.0)
    L.new(tf.outputs['Result'], bs.inputs['Thin Film Thickness'])
    bs.inputs['Thin Film IOR'].default_value = 1.38
    L.new(nrm, bs.inputs['Normal'])
    L.new(bs.outputs['BSDF'], out.inputs['Surface'])
    ef = N.new('ShaderNodeMath')
    ef.operation = 'MULTIPLY_ADD'
    ef.inputs[1].default_value = 0.25
    ef.inputs[2].default_value = 0.03 * 0.75
    L.new(rr.outputs['Result'], ef.inputs[0])
    salida_roughness(N, L, ef.outputs['Value'])
    return mat


# ── Material 3: fibra muscular orgánica ───────────────────────
def material_fibra_muscular():
    mat, N, L, out = nuevo_material('Fibra_muscular')
    tc = N.new('ShaderNodeTexCoord')
    nrm_base, pel, crestas, arrugas = microdetalle(N, L, tc.outputs['Object'], k=0.6, escala=1.2)
    sep = N.new('ShaderNodeSeparateXYZ')
    L.new(tc.outputs['Object'], sep.inputs[0])
    # coordenada de fibra: ángulo alrededor de Z (las fibras van de polo a polo)
    ang = N.new('ShaderNodeMath')
    ang.operation = 'ARCTAN2'
    L.new(sep.outputs['Y'], ang.inputs[0])
    L.new(sep.outputs['X'], ang.inputs[1])
    # deriva lenta para que los fascículos no sean meridianos perfectos
    dn = N.new('ShaderNodeTexNoise')
    dn.inputs['Scale'].default_value = 3.0
    dn.inputs['Detail'].default_value = 2.0
    L.new(tc.outputs['Object'], dn.inputs['Vector'])
    der = N.new('ShaderNodeMath')
    der.operation = 'MULTIPLY_ADD'
    der.inputs[1].default_value = 0.9
    L.new(dn.outputs['Fac'], der.inputs[0])
    L.new(ang.outputs[0], der.inputs[2])
    # fascículos (haces) y estrías finas dentro de cada haz
    comb = N.new('ShaderNodeCombineXYZ')
    esc_f = N.new('ShaderNodeMath')
    esc_f.operation = 'MULTIPLY'
    esc_f.inputs[1].default_value = 7.0
    L.new(der.outputs[0], esc_f.inputs[0])
    L.new(esc_f.outputs[0], comb.inputs['X'])
    esc_z = N.new('ShaderNodeMath')
    esc_z.operation = 'MULTIPLY'
    esc_z.inputs[1].default_value = 0.9
    L.new(sep.outputs['Z'], esc_z.inputs[0])
    L.new(esc_z.outputs[0], comb.inputs['Y'])
    fas = N.new('ShaderNodeTexVoronoi')
    fas.feature = 'DISTANCE_TO_EDGE'
    fas.voronoi_dimensions = '2D'
    fas.inputs['Scale'].default_value = 1.6
    L.new(comb.outputs['Vector'], fas.inputs['Vector'])
    surco = rango(N, L, fas.outputs['Distance'], 0.0, 0.09, 0.0, 1.0, suave=True)
    est = N.new('ShaderNodeMath')
    est.operation = 'SINE'
    est_k = N.new('ShaderNodeMath')
    est_k.operation = 'MULTIPLY'
    est_k.inputs[1].default_value = 260.0
    L.new(der.outputs[0], est_k.inputs[0])
    L.new(est_k.outputs[0], est.inputs[0])
    est01 = rango(N, L, est.outputs[0], -1.0, 1.0, 0.0, 1.0)
    # color: surcos vino casi negro, lomos ciruela
    alt = N.new('ShaderNodeMath')
    alt.operation = 'MULTIPLY_ADD'
    alt.inputs[1].default_value = 0.12
    L.new(est01.outputs['Result'], alt.inputs[0])
    L.new(surco.outputs['Result'], alt.inputs[2])
    col = rampa(N, surco.outputs['Result'], L, [(0.0, (0.006, 0.0012, 0.007)),
                                                (0.5, (0.020, 0.0035, 0.020)),
                                                (1.0, (0.048, 0.008, 0.044))])
    bs = N.new('ShaderNodeBsdfPrincipled')
    L.new(col.outputs['Color'], bs.inputs['Base Color'])
    bs.inputs['IOR'].default_value = 1.40
    bs.inputs['Specular IOR Level'].default_value = 0.6
    # especular anisótropo a lo largo de la fibra
    tg = N.new('ShaderNodeTangent')
    tg.direction_type = 'RADIAL'
    tg.axis = 'Z'
    L.new(tg.outputs['Tangent'], bs.inputs['Tangent'])
    bs.inputs['Anisotropic'].default_value = 0.65
    bs.inputs['Anisotropic Rotation'].default_value = 0.25
    rr = rango(N, L, surco.outputs['Result'], 0.0, 1.0, 0.42, 0.14)
    L.new(rr.outputs['Result'], bs.inputs['Roughness'])
    bs.inputs['Subsurface Weight'].default_value = 0.15
    bs.inputs['Subsurface Radius'].default_value = (1.0, 0.18, 0.55)
    bs.inputs['Subsurface Scale'].default_value = 0.004
    bs.inputs['Coat Weight'].default_value = 0.5
    bs.inputs['Coat Roughness'].default_value = 0.045
    L.new(pel, bs.inputs['Coat Normal'])
    n_f = bump(N, L, alt.outputs[0], 0.45, 0.006, nrm_base)
    L.new(n_f, bs.inputs['Normal'])
    L.new(bs.outputs['BSDF'], out.inputs['Surface'])
    ef = N.new('ShaderNodeMath')
    ef.operation = 'MULTIPLY_ADD'
    ef.inputs[1].default_value = 0.5
    ef.inputs[2].default_value = 0.045 * 0.5
    L.new(rr.outputs['Result'], ef.inputs[0])
    salida_roughness(N, L, ef.outputs['Value'])
    return mat


def set_vista(modo):
    for m in bpy.data.materials:
        if m.node_tree is None:
            continue
        for n in m.node_tree.nodes:
            if n.type == 'OUTPUT_MATERIAL' and n.label in ('BEAUTY', 'ROUGH'):
                n.is_active_output = (n.label == modo)


# ── Geometría de muestra ──────────────────────────────────────
def esfera(nombre, centro, mat, col):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=128, v_segments=80, radius=RADIO_ESFERA)
    me = bpy.data.meshes.new(nombre)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    o = bpy.data.objects.new(nombre, me)
    o.location = centro
    col.objects.link(o)
    return o


def fibra(nombre, centro, radio, mat, col, semilla):
    """Fibra que abraza la esfera por delante: extremos adheridos, centro levantado."""
    r = random.Random(semilla)
    th0 = math.radians(r.uniform(-85, -45))
    th1 = math.radians(r.uniform(45, 85))
    elev = r.uniform(-0.55, 0.55)
    giro = Matrix.Rotation(math.radians(r.uniform(-55, 55)), 3, 'Y')
    hueco = r.uniform(0.015, 0.07)
    n = 64
    pts = []
    rad = []
    for i in range(n):
        t = i / (n - 1)
        th = th0 + (th1 - th0) * t
        d = Vector((math.sin(th), -math.cos(th), elev + 0.18 * math.sin(math.pi * t * 1.3)))
        d.normalize()
        d = giro @ d
        lev = hueco * math.sin(math.pi * t) ** 0.8
        w = noise.noise_vector(d * 2.5 + Vector((semilla * 1.7, 0.0, 0.0))) * 0.025
        p = d * (RADIO_ESFERA + radio * 0.6 + lev) + w * math.sin(math.pi * t)
        pts.append(p)
        # extremos afilados y algo hundidos (adhesión), cuerpo con leve variación
        ext = min(1.0, t / 0.12, (1 - t) / 0.12)
        rad.append(radio * (0.25 + 0.75 * ext) * (1.0 + 0.12 * math.sin(t * 11 + semilla)))
    cu = bpy.data.curves.new(nombre, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 6
    cu.resolution_u = 3
    cu.use_fill_caps = True
    sp = cu.splines.new('POLY')
    sp.points.add(n - 1)
    for i in range(n):
        sp.points[i].co = (pts[i].x, pts[i].y, pts[i].z, 1.0)
        sp.points[i].radius = rad[i]
    cu.materials.append(mat)
    o = bpy.data.objects.new(nombre, cu)
    o.location = centro
    col.objects.link(o)
    return o


# ── Estudio ───────────────────────────────────────────────────
def luz_area(nombre, loc, sx, sy, potencia, color, col, objetivo):
    ld = bpy.data.lights.new(nombre, 'AREA')
    ld.shape = 'RECTANGLE'
    ld.size = sx
    ld.size_y = sy
    ld.energy = potencia * INTENSIDAD_LUZ
    ld.color = color
    o = bpy.data.objects.new(nombre, ld)
    o.location = loc
    col.objects.link(o)
    apuntar(o, objetivo)
    o.visible_camera = False
    return o


def material_tarjeta(nombre, fuerza, color):
    m, N, L, out = nuevo_material(nombre)
    tc = N.new('ShaderNodeTexCoord')
    sep = N.new('ShaderNodeSeparateXYZ')
    L.new(tc.outputs['UV'], sep.inputs[0])
    mu = N.new('ShaderNodeMath')
    mu.operation = 'PINGPONG'
    mu.inputs[1].default_value = 0.5
    mv = N.new('ShaderNodeMath')
    mv.operation = 'PINGPONG'
    mv.inputs[1].default_value = 0.5
    L.new(sep.outputs['X'], mu.inputs[0])
    L.new(sep.outputs['Y'], mv.inputs[0])
    su = rango(N, L, mu.outputs[0], 0.0, 0.45, 0.0, 1.0, suave=True)
    sv = rango(N, L, mv.outputs[0], 0.0, 0.30, 0.0, 1.0, suave=True)
    mul = N.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    L.new(su.outputs['Result'], mul.inputs[0])
    L.new(sv.outputs['Result'], mul.inputs[1])
    st = N.new('ShaderNodeMath')
    st.operation = 'MULTIPLY'
    st.inputs[1].default_value = fuerza * INTENSIDAD_LUZ
    L.new(mul.outputs[0], st.inputs[0])
    em = N.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = color + (1.0,)
    L.new(st.outputs[0], em.inputs['Strength'])
    L.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


def tarjeta(nombre, loc, sx, sy, fuerza, color, col, objetivo):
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
    me.materials.append(material_tarjeta(nombre + '_mat', fuerza, color))
    o = bpy.data.objects.new(nombre, me)
    o.location = loc
    o.scale = (sx, sy, 1.0)
    col.objects.link(o)
    apuntar(o, objetivo, 'Z')
    o.visible_camera = False
    o.visible_shadow = False
    return o


def crear_estudio():
    col = coleccion('Estudio')
    s = bpy.context.scene
    w = bpy.data.worlds.new('Negro_Fase1')
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.0008, 0.0005, 0.0012, 1.0)
    s.world = w
    c0 = Vector((0.0, 0.0, 0.0))
    luz_area('Key_suave', Vector((-2.6, -3.0, 2.6)), 2.4, 1.4, 520, (0.95, 0.93, 1.0), col, c0)
    luz_area('Rim_magenta', Vector((-1.4, 2.8, 1.3)), 0.25, 2.6, 700, (1.0, 0.55, 0.90), col, c0)
    luz_area('Rim_violeta', Vector((2.0, 2.4, -0.5)), 0.25, 2.2, 500, (0.80, 0.62, 1.0), col, c0)
    luz_area('Fill_frio', Vector((3.0, -2.6, -0.6)), 1.5, 1.5, 25, (0.75, 0.8, 1.0), col, c0)
    # tarjetas especulares: la materia negra solo existe en sus reflejos
    tarjeta('Tarjeta_baja_izq', Vector((-3.0, -2.6, -0.9)), 3.2, 1.3, 8.0, (1.0, 0.98, 1.0), col, c0)
    tarjeta('Tarjeta_cenital', Vector((0.0, -1.6, 3.3)), 4.6, 0.45, 9.0, (1.0, 0.97, 1.0), col, c0)
    tarjeta('Tarjeta_der', Vector((3.2, -1.8, 0.9)), 0.35, 2.2, 6.0, (0.9, 0.85, 1.0), col, c0)
    return col


def camara(nombre, loc, objetivo, lente, fstop, col):
    cd = bpy.data.cameras.new(nombre)
    cd.lens = lente
    cd.sensor_width = 36
    cd.dof.use_dof = fstop > 0
    cd.dof.aperture_fstop = max(fstop, 1.0)
    o = bpy.data.objects.new(nombre, cd)
    o.location = loc
    col.objects.link(o)
    apuntar(o, objetivo)
    cd.dof.focus_distance = (loc - objetivo).length - RADIO_ESFERA * 0.9
    return o


# ── Render ────────────────────────────────────────────────────
def configurar_render():
    s = bpy.context.scene
    try:
        s.render.engine = 'CYCLES'
    except TypeError as e:
        print(e)
    try:
        s.cycles.device = 'GPU'
    except Exception as e:
        print('device', e)
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.012
    s.cycles.max_bounces = 16
    s.cycles.glossy_bounces = 8
    s.cycles.transmission_bounces = 8
    s.cycles.blur_glossy = 0.5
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


def render_material(i):
    s = bpy.context.scene
    set_vista('BEAUTY')
    s.camera = bpy.data.objects['Camara_' + NOMBRES[i]]
    s.render.resolution_x = RES_MATERIAL
    s.render.resolution_y = RES_MATERIAL
    s.render.filepath = RAIZ + '\\' + ARCHIVOS[i]
    bpy.ops.render.render(write_still=True)
    print('render', s.render.filepath)


def render_comparativa():
    s = bpy.context.scene
    set_vista('BEAUTY')
    s.camera = bpy.data.objects['Camara_Comparativa']
    s.render.resolution_x = RES_COMP[0]
    s.render.resolution_y = RES_COMP[1]
    s.render.filepath = RAIZ + r'\fase1_comparativa_reflejos.png'
    bpy.ops.render.render(write_still=True)
    print('render', s.render.filepath)


def render_roughness():
    s = bpy.context.scene
    set_vista('ROUGH')
    vt = s.view_settings.view_transform
    lk = s.view_settings.look
    sm = s.cycles.samples
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.cycles.samples = 16
    s.camera = bpy.data.objects['Camara_Comparativa']
    s.render.resolution_x = RES_COMP[0]
    s.render.resolution_y = RES_COMP[1]
    s.render.filepath = RAIZ + r'\fase1_comparativa_roughness.png'
    bpy.ops.render.render(write_still=True)
    s.view_settings.view_transform = vt
    s.view_settings.look = lk
    s.cycles.samples = sm
    set_vista('BEAUTY')
    print('render', s.render.filepath)


# ── Construcción ──────────────────────────────────────────────
def construir():
    limpiar_escena()
    mats = [material_obsidiana(), material_morado_translucido(), material_fibra_muscular()]
    ce = crear_estudio()
    for i in range(3):
        cx = (i - 1) * SEPARACION
        centro = Vector((cx, 0.0, 0.0))
        col = coleccion('Muestra_' + NOMBRES[i])
        esfera('Esfera_' + NOMBRES[i], centro, mats[i], col)
        for j in range(N_FIBRAS):
            fibra('Fibra_%s_%02d' % (NOMBRES[i], j), centro, RADIOS_FIBRA[j], mats[i], col,
                  SEED * 100 + j * 7 + 1)
        camara('Camara_' + NOMBRES[i], centro + Vector((0.30, -1.70, 0.32)),
               centro + Vector((0.0, 0.0, -0.02)), 62, 8.0, ce)
    camara('Camara_Comparativa', Vector((0.0, -6.6, 0.55)), Vector((0.0, 0.0, 0.0)), 56, 0.0, ce)
    bpy.context.scene.camera = bpy.data.objects['Camara_Comparativa']
    configurar_render()
    bpy.ops.wm.save_as_mainfile(filepath=RUTA_BLEND)
    print('construido:', len(bpy.data.objects), 'objetos ·', RUTA_BLEND)


construir()
