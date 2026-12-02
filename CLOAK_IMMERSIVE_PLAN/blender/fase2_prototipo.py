# GÉNESIS · Simbionte procedural — FASE 2: prototipo de geometría (1.000 fibras)
#
# Arquitectura jerárquica:
#   Core              núcleo orgánico (malla) con entradas en collar para cada haz
#   PrimaryBundles    fibras principales: el esqueleto de cada haz muscular
#   SecondaryBundles  fibras secundarias que rellenan los haces
#   FineFibers        filamentos finos: capa exterior de los haces + fibras adheridas al núcleo
#   MicroFibers       microfilamentos: pelusa exploratoria y puentes viscosos entre haces
#   Tendrils          zarcillos que continúan los extremos de los haces, con ramas
#
# Cada grupo es un objeto Curves (una curva por fibra, no un objeto por fibra) con
# atributos por fibra (dominio CURVE): id_fibra, tipo, haz, rama, longitud, grosor,
# direccion, curvatura, elasticidad, rigidez, velocidad_respuesta, fase,
# indice_ramificacion, comportamiento (0 adherida, 1 desplazable, 2 exploradora,
# 3 reactiva) y, por punto, u (0 raíz → 1 punta) y radius.
#
# Un modificador de Geometry Nodes (Simbionte_Control) por grupo permite:
#   · Densidad 0–1: elimina fibras por hash de id_fibra sin regenerar nada.
#   · Modo_alambre: radio fijo fino para la vista de alambre.
#
# Reutiliza los materiales de la Fase 1: ejecutar con cloak_simbionte_fase1_materiales.blend
# abierto (o con esos materiales presentes). Modo seguro del MCP: sin lambdas ni getattr.

import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Quaternion, noise

# ── Parámetros ────────────────────────────────────────────────
SEED = 23
N_HACES = 7
OBJETIVO = {'primarias': 24, 'secundarias': 120, 'finas': 456, 'micro': 400}
FINAS_EN_NUCLEO = 236          # del total de finas, las adheridas al núcleo
PUENTES = 150                  # del total de micro, puentes entre haces
N_ZARCILLOS = 9
R_NUCLEO = 0.22
ESCALA_NUCLEO = (1.0, 0.82, 0.74)
R_HAZ = (0.035, 0.055)
LARGO_HAZ = (0.55, 0.85)
PUNTOS = {'primarias': 56, 'secundarias': 44, 'finas': 36, 'micro': 14, 'zarcillo': 80}
RADIO = {'primarias': (0.009, 0.013), 'secundarias': (0.0035, 0.0055),
         'finas': (0.0015, 0.0028), 'micro': (0.00035, 0.0007)}

RAIZ = r"\\wsl.localhost\Ubuntu\home\javiersanchez\projects\cLoakStudiosWeb-simbionte\CLOAK_IMMERSIVE_PLAN\fase2_prototipo"
RUTA_BLEND = RAIZ + r"\cloak_simbionte_fase2_prototipo.blend"

TIPO = {'primarias': 0, 'secundarias': 1, 'finas': 2, 'micro': 3, 'zarcillo': 4}

rng = random.Random(SEED)
RAICES = []      # direcciones de entrada de los haces
LOBULOS = []     # (dirección, peso) de los lóbulos del núcleo
CONTADOR = [0]


# ── Utilidades ────────────────────────────────────────────────
def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def dir_aleatoria(r):
    z = r.uniform(-1, 1)
    a = r.uniform(0, 2 * math.pi)
    s = math.sqrt(1 - z * z)
    return Vector((s * math.cos(a), s * math.sin(a), z))


def coleccion(nombre):
    c = bpy.data.collections.get(nombre)
    if c is None:
        c = bpy.data.collections.new(nombre)
        bpy.context.scene.collection.children.link(c)
    return c


def radio_nucleo(d):
    """Radio del núcleo en la dirección d (normalizada). Fórmula cerrada: sirve para
    construir la malla y para pegar fibras a la superficie (y se porta a Three.js)."""
    a, b, c = ESCALA_NUCLEO
    e = 1.0 / math.sqrt((d.x / a) ** 2 + (d.y / b) ** 2 + (d.z / c) ** 2)
    n = 0.0
    amp = 0.13
    f = 1.4
    for o in range(4):
        n += amp * noise.noise(d * f + Vector((3.1, 7.2, 1.3)) * (o + 1))
        amp *= 0.5
        f *= 2.1
    lob = 0.0
    for l, w in LOBULOS:
        lob += w * max(0.0, d.dot(l)) ** 6
    col = 0.0
    for rd in RAICES:
        ang = math.acos(max(-1.0, min(1.0, d.dot(rd))))
        col += 0.11 * math.exp(-((ang - 0.22) / 0.09) ** 2) - 0.07 * math.exp(-(ang / 0.11) ** 2)
    return R_NUCLEO * e * (1.0 + n + lob + col)


def remuestrear(pts, n):
    acc = [0.0]
    for i in range(1, len(pts)):
        acc.append(acc[-1] + (pts[i] - pts[i - 1]).length)
    L = acc[-1]
    out = []
    j = 0
    for k in range(n):
        s = L * k / (n - 1)
        while j < len(pts) - 2 and acc[j + 1] < s:
            j += 1
        seg = acc[j + 1] - acc[j]
        t = 0.0 if seg < 1e-9 else (s - acc[j]) / seg
        out.append(pts[j].lerp(pts[j + 1], min(max(t, 0.0), 1.0)))
    return out, L, acc


def marcos(P):
    T = []
    for i in range(len(P)):
        a = P[max(i - 1, 0)]
        b = P[min(i + 1, len(P) - 1)]
        T.append((b - a).normalized())
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    Nn = [(up - T[0] * up.dot(T[0])).normalized()]
    for i in range(1, len(P)):
        n = Nn[-1] - T[i] * Nn[-1].dot(T[i])
        if n.length < 1e-6:
            n = Nn[-1].copy()
        Nn.append(n.normalized())
    B = [T[i].cross(Nn[i]) for i in range(len(P))]
    return T, Nn, B


def camino(pts_brutos, n=160):
    P, L, acc = remuestrear(pts_brutos, n)
    T, Nn, B = marcos(P)
    return {'P': P, 'T': T, 'N': Nn, 'B': B, 'L': L}


def evaluar(c, u):
    n = len(c['P'])
    f = min(max(u, 0.0), 1.0) * (n - 1)
    i = min(int(f), n - 2)
    t = f - i
    return (c['P'][i].lerp(c['P'][i + 1], t), c['T'][i].lerp(c['T'][i + 1], t).normalized(),
            c['N'][i].lerp(c['N'][i + 1], t).normalized(), c['B'][i].lerp(c['B'][i + 1], t).normalized())


def guia(p0, d0, largo, semilla, pasos=60, gravedad=0.10, rizo=0.28):
    pts = [p0.copy()]
    d = d0.normalized()
    p = p0.copy()
    h = largo / pasos
    for i in range(pasos):
        t = i / pasos
        curl = noise.noise_vector(p * 1.8 + Vector((semilla * 0.731, semilla * 0.177, 0.0)))
        d = (d + curl * rizo + Vector((0.0, 0.0, -gravedad)) * t).normalized()
        r = p.length
        if r > 1e-6:
            rn = radio_nucleo(p.normalized())
            if r < rn + 0.05 and i > 3:
                d = (d + p.normalized() * 0.7).normalized()
        p = p + d * h
        pts.append(p.copy())
    return pts


def atributos_fibra(pts, radios, tipo, haz, rama, ramif, comport, r):
    L = 0.0
    giro = 0.0
    for i in range(1, len(pts)):
        L += (pts[i] - pts[i - 1]).length
        if 1 < i:
            a = pts[i - 1] - pts[i - 2]
            b = pts[i] - pts[i - 1]
            if a.length > 1e-9 and b.length > 1e-9:
                giro += a.angle(b)
    grosor = max(radios)
    rig = {0: 0.85, 1: 0.6, 2: 0.35, 3: 0.12, 4: 0.25}[tipo] * r.uniform(0.8, 1.2)
    CONTADOR[0] += 1
    return {
        'pts': pts, 'radios': radios,
        'id_fibra': CONTADOR[0], 'tipo': tipo, 'haz': haz, 'rama': rama,
        'longitud': L, 'grosor': grosor,
        'direccion': (pts[-1] - pts[0]).normalized() if L > 0 else Vector((0, 0, 1)),
        'curvatura': giro / max(L, 1e-6),
        'rigidez': min(rig, 1.0),
        'elasticidad': min(1.0, (1.0 - rig) * r.uniform(0.85, 1.15) + 0.1),
        'velocidad_respuesta': min(1.0, 0.15 + 0.012 / max(grosor, 0.0006) * 0.08 * r.uniform(0.8, 1.2)),
        'fase': r.uniform(0.0, 2.0 * math.pi),
        'indice_ramificacion': ramif,
        'comportamiento': comport,
    }


# ── Nivel 1: núcleo ───────────────────────────────────────────
def preparar_raices():
    RAICES.clear()
    LOBULOS.clear()
    # Fibonacci con desorden: cubre la esfera sin simetría perfecta
    for k in range(N_HACES):
        z = 1 - 2 * (k + 0.5) / N_HACES
        a = k * math.pi * (3 - math.sqrt(5)) + 0.4
        s = math.sqrt(1 - z * z)
        d = Vector((s * math.cos(a), s * math.sin(a), z)) + dir_aleatoria(rng) * 0.38
        RAICES.append(d.normalized())
    for k in range(4):
        LOBULOS.append((dir_aleatoria(rng), rng.uniform(0.10, 0.22)))


def crear_nucleo(mat, col):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=7, radius=1.0)
    for v in bm.verts:
        d = v.co.normalized()
        v.co = d * radio_nucleo(d)
    me = bpy.data.meshes.new('Core')
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    o = bpy.data.objects.new('Core', me)
    col.objects.link(o)
    return o


# ── Nivel 2: haces musculares con ramificación ────────────────
def crear_haces():
    """Devuelve una lista de haces; cada haz tiene sus ramas (caminos completos desde la
    raíz) y el punto de ramificación en u."""
    haces = []
    for k, rd in enumerate(RAICES):
        r = random.Random(SEED * 31 + k)
        p0 = rd * radio_nucleo(rd) * 0.72          # nace hundido dentro del núcleo
        largo = r.uniform(*LARGO_HAZ)
        bruto = guia(p0, rd, largo, k * 3.7 + 1.0, pasos=60, gravedad=r.uniform(0.0, 0.06))
        padre = camino(bruto)
        ub = r.uniform(0.48, 0.68)
        ib = int(ub * 60)
        _, Tb, Nb, Bb = evaluar(padre, ib / 60.0)
        nr = r.choice([2, 2, 3])
        rb = r.uniform(*R_HAZ)
        ramas = []
        a0 = r.uniform(0, 2 * math.pi)
        for c in range(nr):
            ac = a0 + 2 * math.pi * (c + 0.5) / nr
            dobla = Nb * math.cos(ac) + Bb * math.sin(ac)
            alfa = r.uniform(0.32, 0.6)
            dc = (Tb * math.cos(alfa) + dobla * math.sin(alfa)).normalized()
            resto = largo * (1 - ub) * r.uniform(0.9, 1.35)
            hijo = guia(bruto[ib], dc, resto, k * 3.7 + c * 11.3 + 5.0, pasos=40,
                        gravedad=r.uniform(0.0, 0.08), rizo=0.34)
            cam = camino(bruto[:ib + 1] + hijo[1:])
            # u de la ramificación dentro del camino compuesto
            lp = 0.0
            for i in range(1, ib + 1):
                lp += (bruto[i] - bruto[i - 1]).length
            ramas.append({'camino': cam, 'ub': lp / cam['L'], 'angulo': ac})
        haces.append({'id': k, 'rb': rb, 'ramas': ramas, 'a0': a0, 'nr': nr, 'padre': padre,
                      'ub': ub})
    return haces


def fibra_en_haz(haz, tipo_nombre, r, rho_rango, prob_deshilache, ufin_rango):
    tipo = TIPO[tipo_nombre]
    phi0 = r.uniform(0, 2 * math.pi)
    rho0 = math.sqrt(r.uniform(rho_rango[0] ** 2, rho_rango[1] ** 2))
    twist = r.uniform(0.35, 0.75) * (1 if haz['id'] % 2 == 0 else -1)
    # rama: sector angular en el punto de ramificación
    ub = haz['ramas'][0]['ub']
    phi_b = (phi0 + twist * 2 * math.pi * ub - haz['a0']) % (2 * math.pi)
    rama = int(phi_b / (2 * math.pi) * haz['nr']) % haz['nr']
    R = haz['ramas'][rama]
    cam = R['camino']
    ub = R['ub']
    sec0 = haz['a0'] + 2 * math.pi * rama / haz['nr']
    ufin = r.uniform(*ufin_rango)
    desh = r.random() < prob_deshilache
    fray = r.uniform(0.03, 0.13) if desh else r.uniform(0.0, 0.015)
    rf = r.uniform(*RADIO[tipo_nombre])
    n = PUNTOS[tipo_nombre]
    semilla = r.uniform(0, 100)
    pts = []
    radios = []
    for i in range(n):
        u = ufin * i / (n - 1)
        c, T, Nn, B = evaluar(cam, u)
        rbu = haz['rb'] * (1.0 - 0.4 * u) * (1.0 - 0.28 * sstep(ub - 0.04, ub + 0.10, u))
        phi = phi0 + twist * 2 * math.pi * u
        # tras ramificar, el sector se reabre a círculo completo alrededor de la rama
        rel = ((phi - sec0) % (2 * math.pi)) * haz['nr']
        mezcla = sstep(ub, ub + 0.14, u)
        w = noise.noise_vector(Vector((u * 5.0, semilla, semilla * 0.3)))
        rho = rho0 * (1.0 + 0.3 * w.x)
        ang = (1 - mezcla) * phi + mezcla * (sec0 + rel) + 0.35 * w.y
        fu = sstep(ufin - 0.2, ufin, u) if desh else 0.0
        rabs = rho * rbu + fray * fu * fu
        extra = Vector((0, 0, -1)) * fray * 0.25 * fu * fu
        extra += noise.noise_vector(c * 6.0 + Vector((semilla, 0, 0))) * fray * fu
        p = c + Nn * (math.cos(ang) * rabs) + B * (math.sin(ang) * rabs) + extra
        pts.append(p)
        punta = 1.0 - sstep(ufin - (0.22 if desh else 0.08), ufin, u)
        radios.append(rf * (1.0 - 0.3 * u) * (0.04 + 0.96 * punta))
    comport = 2 if desh else (1 if tipo == 0 else 3)
    return atributos_fibra(pts, radios, tipo, haz['id'], rama, 1 if u > ub else 0, comport, r)


def repartir(total, partes):
    base = total // partes
    resto = total - base * partes
    return [base + (1 if i < resto else 0) for i in range(partes)]


def fibras_de_haces(haces):
    grupos = {'primarias': [], 'secundarias': [], 'finas': []}
    rp = repartir(OBJETIVO['primarias'], len(haces))
    rs = repartir(OBJETIVO['secundarias'], len(haces))
    rf = repartir(OBJETIVO['finas'] - FINAS_EN_NUCLEO, len(haces))
    for k, h in enumerate(haces):
        r = random.Random(SEED * 97 + k)
        for i in range(rp[k]):
            grupos['primarias'].append(fibra_en_haz(h, 'primarias', r, (0.0, 0.55), 0.0, (0.97, 1.0)))
        for i in range(rs[k]):
            grupos['secundarias'].append(fibra_en_haz(h, 'secundarias', r, (0.2, 0.95), 0.25, (0.7, 1.0)))
        for i in range(rf[k]):
            grupos['finas'].append(fibra_en_haz(h, 'finas', r, (0.45, 1.08), 0.6, (0.4, 1.0)))
    return grupos


# ── Nivel 3: fibras adheridas al núcleo ───────────────────────
def fibras_nucleo(n):
    out = []
    r = random.Random(SEED * 7)
    for i in range(n):
        s = dir_aleatoria(r)
        # fluye hacia la entrada más cercana, en espiral (no al azar: eso da un ovillo)
        k = 0
        for kk in range(len(RAICES)):
            if s.dot(RAICES[kk]) > s.dot(RAICES[k]):
                k = kk
        rd = RAICES[k]
        q = s.rotation_difference(rd)
        espiral = r.uniform(0.5, 1.1) * (1 if k % 2 == 0 else -1)
        frac = r.uniform(0.55, 1.0)       # algunas no llegan a la entrada
        rf = r.uniform(*RADIO['finas']) * 1.15
        semilla = r.uniform(0, 100)
        n_p = PUNTOS['finas']
        pts = []
        radios = []
        for j in range(n_p):
            t = frac * j / (n_p - 1)
            d = Quaternion().slerp(q, t) @ s
            d = Quaternion(rd, espiral * t * (1 - t)) @ d
            d = (d + noise.noise_vector(d * 3.0 + Vector((semilla, 0, 0))) * 0.07).normalized()
            hund = -rf * 0.25 - rf * 2.5 * sstep(0.86, 1.0, t)   # relieve ≈ 0.75   # se hunde en la entrada
            pts.append(d * (radio_nucleo(d) + hund))
            radios.append(rf * (0.3 + 0.7 * min(1.0, j / 4.0)))
        out.append(atributos_fibra(pts, radios, TIPO['finas'], k, -1, 0, 0, r))
    return out


# ── Zarcillos (continúan las ramas) ───────────────────────────
def zarcillo(p0, d0, largo, r0, semilla, r, haz, rama, nivel):
    n = PUNTOS['zarcillo'] if nivel == 0 else 40
    eje = d0.orthogonal().normalized()
    eje.rotate(Quaternion(d0, r.uniform(0, 2 * math.pi)))
    k0 = r.uniform(0.5, 1.5)
    k1 = r.uniform(9.0, 18.0)
    d = d0.normalized()
    p = p0.copy()
    h = largo / (n - 1)
    pts = [p.copy()]
    radios = [r0 * 0.55]
    for i in range(1, n):
        t = i / (n - 1)
        eje = (eje + noise.noise_vector(p * 2.0 + Vector((semilla, 0, 0))) * 0.15).normalized()
        d.rotate(Quaternion(eje, (k0 + k1 * t * t) * h))
        d = (d + Vector((0, 0, -0.04))).normalized()
        p = p + d * h
        pts.append(p.copy())
        # arranca afinado para fundirse con el extremo del haz (sin corte en seco)
        radios.append(r0 * (1 - t) ** 1.3 * (0.55 + 0.45 * sstep(0.0, 0.12, t)) + 0.0004)
    return atributos_fibra(pts, radios, TIPO['zarcillo'], haz, rama, nivel, 2, r)


def crear_zarcillos(haces):
    out = []
    r = random.Random(SEED * 13)
    ramas = []
    for h in haces:
        for c, R in enumerate(h['ramas']):
            ramas.append((h, c, R))
    r.shuffle(ramas)
    for h, c, R in ramas[:N_ZARCILLOS]:
        p, T, Nn, B = evaluar(R['camino'], 1.0)
        rb = h['rb'] * 0.6 * 0.72
        z = zarcillo(p, T, r.uniform(0.35, 0.6), rb, r.uniform(0, 100), r, h['id'], c, 0)
        out.append(z)
        # rama lateral
        tb = r.uniform(0.3, 0.6)
        ib = int(tb * (len(z['pts']) - 1))
        pb = z['pts'][ib]
        tg = (z['pts'][ib + 1] - z['pts'][ib - 1]).normalized()
        lado = tg.orthogonal().normalized()
        lado.rotate(Quaternion(tg, r.uniform(0, 2 * math.pi)))
        db = (tg * math.cos(0.75) + lado * math.sin(0.75)).normalized()
        out.append(zarcillo(pb, db, r.uniform(0.12, 0.25), z['radios'][ib] * 0.55,
                            r.uniform(0, 100), r, h['id'], c, 1))
    return out


# ── Nivel 4 (avance): microfilamentos y puentes ───────────────
def microfibras(fuentes, n_puentes, n_pelusa):
    out = []
    r = random.Random(SEED * 17)
    # pelusa exploratoria que brota de las fibras
    for i in range(n_pelusa):
        f = r.choice(fuentes)
        m = len(f['pts'])
        j = r.randrange(max(2, m // 5), m - 2)
        base = f['pts'][j]
        tg = (f['pts'][j + 1] - f['pts'][j - 1]).normalized()
        lado = tg.orthogonal().normalized()
        lado.rotate(Quaternion(tg, r.uniform(0, 2 * math.pi)))
        d = (tg * r.uniform(0.2, 0.8) + lado).normalized()
        largo = r.uniform(0.02, 0.08)
        semilla = r.uniform(0, 100)
        n_p = PUNTOS['micro']
        pts = []
        radios = []
        rf = r.uniform(*RADIO['micro'])
        p = base.copy()
        for k in range(n_p):
            t = k / (n_p - 1)
            pts.append(p.copy())
            radios.append(rf * (1 - 0.8 * t))
            d = (d + noise.noise_vector(p * 25 + Vector((semilla, 0, 0))) * 0.5).normalized()
            p = p + d * largo / (n_p - 1)
        out.append(atributos_fibra(pts, radios, TIPO['micro'], f['haz'], f['rama'], 0, 2, r))
    # puentes viscosos entre fibras de haces o ramas distintas
    hechos = 0
    intentos = 0
    while hechos < n_puentes and intentos < n_puentes * 6:
        intentos += 1
        a = r.choice(fuentes)
        ja = r.randrange(len(a['pts']) // 4, len(a['pts']) - 2)
        pa = a['pts'][ja]
        mejor = None
        md = 1e9
        for k in range(70):
            b = r.choice(fuentes)
            if b['haz'] == a['haz'] and b['rama'] == a['rama']:
                continue
            for jb in range(0, len(b['pts']), 3):
                dd = (b['pts'][jb] - pa).length
                if 0.015 < dd < 0.14 and dd < md:
                    md = dd
                    mejor = b['pts'][jb]
        if mejor is None:
            continue
        n_p = PUNTOS['micro']
        caida = 0.25 * md
        semilla = r.uniform(0, 100)
        pts = []
        radios = []
        for k in range(n_p):
            t = k / (n_p - 1)
            p = pa.lerp(mejor, t) + Vector((0, 0, -caida * 4 * t * (1 - t)))
            p += noise.noise_vector(p * 30 + Vector((semilla, 0, 0))) * 0.003 * math.sin(math.pi * t)
            pts.append(p)
            radios.append(0.0006 + 0.0011 * (1 - math.sin(math.pi * t)) ** 3)
        out.append(atributos_fibra(pts, radios, TIPO['micro'], a['haz'], a['rama'], 0, 3, r))
        hechos += 1
    print('puentes', hechos, 'de', n_puentes, '· intentos', intentos)
    return out


# ── Objetos Curves con atributos ──────────────────────────────
ATR_CURVA_F = ['longitud', 'grosor', 'curvatura', 'rigidez', 'elasticidad',
               'velocidad_respuesta', 'fase']
ATR_CURVA_I = ['id_fibra', 'tipo', 'haz', 'rama', 'indice_ramificacion', 'comportamiento']


def crear_curvas(nombre, fibras, mat, col):
    hc = bpy.data.hair_curves.new(nombre)
    hc.add_curves([len(f['pts']) for f in fibras])
    flat = []
    rad = []
    us = []
    for f in fibras:
        m = len(f['pts'])
        for i, p in enumerate(f['pts']):
            flat.extend((p.x, p.y, p.z))
            rad.append(f['radios'][i])
            us.append(i / (m - 1))
    hc.position_data.foreach_set('vector', flat)
    ar = hc.attributes.get('radius')
    if ar is None:
        ar = hc.attributes.new('radius', 'FLOAT', 'POINT')
    ar.data.foreach_set('value', rad)
    au = hc.attributes.new('u', 'FLOAT', 'POINT')
    au.data.foreach_set('value', us)
    for k in ATR_CURVA_F:
        a = hc.attributes.new(k, 'FLOAT', 'CURVE')
        a.data.foreach_set('value', [float(f[k]) for f in fibras])
    for k in ATR_CURVA_I:
        a = hc.attributes.new(k, 'INT', 'CURVE')
        a.data.foreach_set('value', [int(f[k]) for f in fibras])
    a = hc.attributes.new('direccion', 'FLOAT_VECTOR', 'CURVE')
    dv = []
    for f in fibras:
        dv.extend((f['direccion'].x, f['direccion'].y, f['direccion'].z))
    a.data.foreach_set('vector', dv)
    hc.materials.append(mat)
    o = bpy.data.objects.new(nombre, hc)
    col.objects.link(o)
    return o


def grupo_control():
    g = bpy.data.node_groups.get('Simbionte_Control')
    if g is not None:
        return g
    g = bpy.data.node_groups.new('Simbionte_Control', 'GeometryNodeTree')
    g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
    sd = g.interface.new_socket('Densidad', in_out='INPUT', socket_type='NodeSocketFloat')
    sd.default_value = 1.0
    sd.min_value = 0.0
    sd.max_value = 1.0
    g.interface.new_socket('Modo_alambre', in_out='INPUT', socket_type='NodeSocketBool')
    sr = g.interface.new_socket('Radio_alambre', in_out='INPUT', socket_type='NodeSocketFloat')
    sr.default_value = 0.0008
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    N = g.nodes
    L = g.links
    gi = N.new('NodeGroupInput')
    go = N.new('NodeGroupOutput')
    na = N.new('GeometryNodeInputNamedAttribute')
    na.data_type = 'INT'
    na.inputs['Name'].default_value = 'id_fibra'
    rv = N.new('FunctionNodeRandomValue')
    rv.data_type = 'FLOAT'
    L.new(na.outputs['Attribute'], rv.inputs['ID'])
    rv.inputs['Seed'].default_value = 7
    rv_out = next(o for o in rv.outputs if o.type == 'VALUE' and o.enabled)
    cmp = N.new('FunctionNodeCompare')
    cmp.data_type = 'FLOAT'
    cmp.operation = 'GREATER_THAN'
    L.new(rv_out, cmp.inputs[0])
    L.new(gi.outputs['Densidad'], cmp.inputs[1])
    dg = N.new('GeometryNodeDeleteGeometry')
    dg.domain = 'CURVE'
    L.new(gi.outputs['Geometry'], dg.inputs['Geometry'])
    L.new(cmp.outputs['Result'], dg.inputs['Selection'])
    scr = N.new('GeometryNodeSetCurveRadius')
    L.new(dg.outputs['Geometry'], scr.inputs['Curve'])
    L.new(gi.outputs['Modo_alambre'], scr.inputs['Selection'])
    L.new(gi.outputs['Radio_alambre'], scr.inputs['Radius'])
    L.new(scr.outputs['Curve'], go.inputs['Geometry'])
    return g


def aplicar_control(o):
    m = o.modifiers.new('Control', 'NODES')
    m.node_group = grupo_control()
    return m


def set_alambre(activo):
    """Modo alambre: fibras con radio fijo fino y núcleo en malla de alambre."""
    g = grupo_control()
    ident = None
    for it in g.interface.items_tree:
        if it.item_type == 'SOCKET' and it.name == 'Modo_alambre':
            ident = it.identifier
    for o in bpy.data.objects:
        for m in o.modifiers:
            if m.type == 'NODES' and m.node_group == g:
                m[ident] = activo
                o.update_tag()
    core = bpy.data.objects.get('Core')
    if core is not None:
        w = core.modifiers.get('Alambre')
        if activo and w is None:
            w = core.modifiers.new('Alambre', 'WIREFRAME')
            w.thickness = 0.0012
        elif not activo and w is not None:
            core.modifiers.remove(w)


# ── Cámaras y render ──────────────────────────────────────────
def apuntar(o, objetivo, eje='-Z'):
    o.rotation_euler = (objetivo - o.location).normalized().to_track_quat(eje, 'Y').to_euler()


def camara(nombre, loc, objetivo, lente, fstop, col, foco=None):
    cd = bpy.data.cameras.get(nombre)
    if cd is None:
        cd = bpy.data.cameras.new(nombre)
    cd.lens = lente
    cd.sensor_width = 36
    cd.dof.use_dof = fstop > 0
    cd.dof.aperture_fstop = max(fstop, 1.0)
    o = bpy.data.objects.new(nombre, cd)
    o.location = loc
    col.objects.link(o)
    apuntar(o, objetivo)
    cd.dof.focus_distance = foco if foco is not None else (loc - objetivo).length
    return o


def limpiar_fase1():
    for c in list(bpy.data.collections):
        if c.name.startswith('Muestra_'):
            for o in list(c.objects):
                bpy.data.objects.remove(o)
            bpy.data.collections.remove(c)
    for o in list(bpy.data.objects):
        if o.type == 'CAMERA':
            bpy.data.objects.remove(o)
    for nombre in ['Core', 'PrimaryBundles', 'SecondaryBundles', 'FineFibers', 'MicroFibers', 'Tendrils']:
        c = bpy.data.collections.get(nombre)
        if c is not None:
            for o in list(c.objects):
                bpy.data.objects.remove(o)
            bpy.data.collections.remove(c)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    for h in list(bpy.data.hair_curves):
        if h.users == 0:
            bpy.data.hair_curves.remove(h)
    for c in list(bpy.data.cameras):
        if c.users == 0:
            bpy.data.cameras.remove(c)


def construir():
    CONTADOR[0] = 0
    limpiar_fase1()
    preparar_raices()
    m_obs = bpy.data.materials['Obsidiana_humeda']
    m_tra = bpy.data.materials['Morado_negro_translucido']
    crear_nucleo(m_obs, coleccion('Core'))
    haces = crear_haces()
    g = fibras_de_haces(haces)
    finas = g['finas'] + fibras_nucleo(FINAS_EN_NUCLEO)
    zar = crear_zarcillos(haces)
    fuentes = g['secundarias'] + g['finas']
    micro = microfibras(fuentes, PUENTES, OBJETIVO['micro'] - PUENTES)
    objs = [
        crear_curvas('PrimaryBundles', g['primarias'], m_obs, coleccion('PrimaryBundles')),
        crear_curvas('SecondaryBundles', g['secundarias'], m_obs, coleccion('SecondaryBundles')),
        crear_curvas('FineFibers', finas, m_tra, coleccion('FineFibers')),
        crear_curvas('MicroFibers', micro, m_tra, coleccion('MicroFibers')),
        crear_curvas('Tendrils', zar, m_obs, coleccion('Tendrils')),
    ]
    for o in objs:
        aplicar_control(o)
    # métricas
    tot = 0
    pts = 0
    for o in objs:
        nc = len(o.data.curves)
        npt = len(o.data.points)
        print('%-17s curvas %5d · puntos %6d' % (o.name, nc, npt))
        if o.name != 'Tendrils':
            tot += nc
        pts += npt
    print('FIBRAS (sin zarcillos):', tot, '· zarcillos:', len(zar), '· puntos totales:', pts)
    print('núcleo vértices:', len(bpy.data.objects['Core'].data.vertices))
    # encuadre
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for f in g['primarias'] + g['secundarias'] + finas + zar:
        for p in f['pts']:
            mn = Vector((min(mn.x, p.x), min(mn.y, p.y), min(mn.z, p.z)))
            mx = Vector((max(mx.x, p.x), max(mx.y, p.y), max(mx.z, p.z)))
    centro = (mn + mx) * 0.5
    ext = (mx - mn)
    print('bbox', tuple(round(v, 3) for v in mn), tuple(round(v, 3) for v in mx))
    ce = coleccion('Estudio')
    dist = max(ext.x, ext.z) * 1.45 + 0.3
    camara('Camara_Frontal', centro + Vector((0.0, -dist, 0.12 * dist)), centro, 50, 0.0, ce)
    dist_l = max(ext.y, ext.z) * 1.45 + 0.3
    camara('Camara_Lateral', centro + Vector((dist_l, 0.0, 0.12 * dist_l)), centro, 50, 0.0, ce)
    # macro: unión núcleo-haz de la raíz más frontal
    # macro: punto más frontal del núcleo a media altura (unión núcleo-haz)
    pr = None
    for v in bpy.data.objects['Core'].data.vertices:
        if abs(v.co.z) < 0.08 and (pr is None or v.co.y < pr.y):
            pr = v.co.copy()
    cm = pr + Vector((0.28, -0.42, 0.14))
    camara('Camara_Macro', cm, pr, 70, 5.6, ce, foco=(cm - pr).length)
    # luz a la escala del organismo (el estudio viene de la Fase 1)
    s0 = bpy.context.scene
    s0.view_settings.exposure = 1.3
    for nl, pw in [('Key_suave', 1300), ('Rim_magenta', 1100), ('Rim_violeta', 800), ('Fill_frio', 60)]:
        lo = bpy.data.objects.get(nl)
        if lo is not None:
            lo.data.energy = pw
    bpy.context.scene.camera = bpy.data.objects['Camara_Frontal']
    s = bpy.context.scene
    try:
        s.cycles_curves.shape = 'THICK'
    except Exception as e:
        print('curves shape', e)
    bpy.ops.wm.save_as_mainfile(filepath=RUTA_BLEND)
    print('guardado', RUTA_BLEND)


construir()
