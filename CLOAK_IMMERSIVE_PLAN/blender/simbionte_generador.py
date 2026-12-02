# GÉNESIS · Simbionte procedural — generador parametrizado (Fases 2–3)
#
# Una sola entrada: TOTAL (número de fibras). De ella salen, con leyes de escala,
# el número de haces, el reparto por tipo, los radios y los zarcillos, de forma que
# 1.000 → 3.000 → 5.000 → 10.000 fibras conserven la legibilidad en vez de saturar.
#
# Correcciones respecto a fase2_prototipo.py:
#  1. Unión haz → zarcillo: el zarcillo se calcula ANTES que las fibras y el camino de
#     su rama se prolonga por el arranque del zarcillo. Las primarias (y la mitad de las
#     secundarias) siguen por él, convergen hacia su eje enroscándose y se afilan allí:
#     el zarcillo nace del trenzado de las fibras, no como un tubo enchufado.
#  2. Fibras del núcleo: ya no convergen en el centro de cada entrada (estrella).
#     · 'flujo' (60 %): líneas de corriente de un campo tangente común a todo el núcleo,
#       desviadas alrededor de las entradas → bandas musculares coherentes.
#     · 'entrada' (40 %): van hacia la entrada más cercana pero se hunden en el collar
#       (a 0,24–0,34 rad del centro), repartidas alrededor del anillo.
#
# Arquitectura y atributos: ver fase2_prototipo/FASE2_INFORME.md.
# Modo seguro del MCP: sin lambdas, getattr, time ni datetime. Los tiempos se miden
# fuera, por las fechas de los archivos (blend guardado → render escrito).

import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Quaternion, noise

SEED = 23
R_NUCLEO = 0.22
ESCALA_NUCLEO = (1.0, 0.82, 0.74)
LARGO_HAZ = (0.55, 0.85)
TIPO = {'primarias': 0, 'secundarias': 1, 'finas': 2, 'micro': 3, 'zarcillo': 4}
BASE = r"\\wsl.localhost\Ubuntu\home\javiersanchez\projects\cLoakStudiosWeb-simbionte\CLOAK_IMMERSIVE_PLAN"

CFG = {}
RAICES = []
LOBULOS = []
CONTADOR = [0]


def configurar(total):
    """Leyes de escala. A 1.000 reproduce la Fase 2; a 10.000 queda dentro de los
    rangos del plan (primarias 100–300, secundarias 700–1.500, finas 3.000–5.000)."""
    e = total / 1000.0
    CFG.clear()
    CFG['total'] = total
    CFG['n_haces'] = max(7, int(round(7 * e ** 0.12)))   # 1k:7 · 3k:8 · 5k:9 · 10k:9
    prim = int(round(0.024 * total))
    sec = int(round(0.12 * total))
    fin = int(round(0.456 * total))
    CFG['objetivo'] = {'primarias': prim, 'secundarias': sec, 'finas': fin,
                       'micro': total - prim - sec - fin}
    CFG['finas_nucleo'] = int(round(fin * 0.52))
    CFG['puentes'] = int(round(CFG['objetivo']['micro'] * 0.375))
    CFG['n_zarcillos'] = int(round(CFG['n_haces'] * 1.3))
    kh = e ** 0.18
    CFG['r_haz'] = (0.035 * kh, 0.055 * kh)
    kp = e ** -0.25
    ks = e ** -0.40
    kf = e ** -0.35
    km = e ** -0.20
    CFG['radio'] = {'primarias': (0.009 * kp, 0.013 * kp), 'secundarias': (0.0035 * ks, 0.0055 * ks),
                    'finas': (0.0015 * kf, 0.0028 * kf), 'micro': (0.00035 * km, 0.0007 * km)}
    CFG['prob_desh_finas'] = 0.6 * e ** -0.3
    CFG['puntos'] = {'primarias': 56, 'secundarias': 44, 'finas': 36, 'micro': 12, 'zarcillo': 80}


# ── Utilidades ────────────────────────────────────────────────
def sstep(a, b, x):
    if b <= a:
        return 1.0 if x >= b else 0.0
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
    return out, L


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
    P, L = remuestrear(pts_brutos, n)
    T, Nn, B = marcos(P)
    return {'P': P, 'T': T, 'N': Nn, 'B': B, 'L': L}


def evaluar(c, u):
    n = len(c['P'])
    f = min(max(u, 0.0), 1.0) * (n - 1)
    i = min(int(f), n - 2)
    t = f - i
    return (c['P'][i].lerp(c['P'][i + 1], t), c['T'][i].lerp(c['T'][i + 1], t).normalized(),
            c['N'][i].lerp(c['N'][i + 1], t).normalized(), c['B'][i].lerp(c['B'][i + 1], t).normalized())


def guia(p0, d0, largo, semilla, pasos=60, gravedad=0.03, rizo=0.28):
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
        'velocidad_respuesta': min(1.0, 0.15 + 0.00096 / max(grosor, 0.0003) * r.uniform(0.8, 1.2)),
        'fase': r.uniform(0.0, 2.0 * math.pi),
        'indice_ramificacion': ramif,
        'comportamiento': comport,
    }


# ── Nivel 1: núcleo ───────────────────────────────────────────
def preparar_raices():
    RAICES.clear()
    LOBULOS.clear()
    rng = random.Random(SEED)
    n = CFG['n_haces']
    for k in range(n):
        z = 1 - 2 * (k + 0.5) / n
        a = k * math.pi * (3 - math.sqrt(5)) + 0.4
        s = math.sqrt(1 - z * z)
        d = Vector((s * math.cos(a), s * math.sin(a), z)) + dir_aleatoria(rng) * 0.38 * (7.0 / n) ** 0.5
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


# ── Nivel 2: haces con ramificación ───────────────────────────
def crear_haces():
    haces = []
    for k, rd in enumerate(RAICES):
        r = random.Random(SEED * 31 + k)
        p0 = rd * radio_nucleo(rd) * 0.72
        largo = r.uniform(*LARGO_HAZ)
        bruto = guia(p0, rd, largo, k * 3.7 + 1.0, pasos=60, gravedad=r.uniform(0.0, 0.06))
        padre = camino(bruto)
        ub = r.uniform(0.48, 0.68)
        ib = int(ub * 60)
        _, Tb, Nb, Bb = evaluar(padre, ib / 60.0)
        nr = r.choice([2, 2, 3])
        rb = r.uniform(*CFG['r_haz'])
        ramas = []
        a0 = r.uniform(0, 2 * math.pi)
        lp = 0.0
        for i in range(1, ib + 1):
            lp += (bruto[i] - bruto[i - 1]).length
        for c in range(nr):
            ac = a0 + 2 * math.pi * (c + 0.5) / nr
            dobla = Nb * math.cos(ac) + Bb * math.sin(ac)
            alfa = r.uniform(0.32, 0.6)
            dc = (Tb * math.cos(alfa) + dobla * math.sin(alfa)).normalized()
            resto = largo * (1 - ub) * r.uniform(0.9, 1.35)
            hijo = guia(bruto[ib], dc, resto, k * 3.7 + c * 11.3 + 5.0, pasos=40,
                        gravedad=r.uniform(0.0, 0.08), rizo=0.34)
            cam = camino(bruto[:ib + 1] + hijo[1:])
            ramas.append({'camino': cam, 'ub': lp / cam['L'], 'ue': 1.0, 'zarcillo': False})
        haces.append({'id': k, 'rb': rb, 'ramas': ramas, 'a0': a0, 'nr': nr})
    return haces


# ── Zarcillos: primero, para que las fibras puedan continuar por ellos ──
def zarcillo(p0, d0, largo, r0, semilla, r, haz, rama, nivel):
    n = CFG['puntos']['zarcillo'] if nivel == 0 else 40
    eje = d0.orthogonal().normalized()
    eje.rotate(Quaternion(d0, r.uniform(0, 2 * math.pi)))
    k0 = r.uniform(0.5, 1.5)
    k1 = r.uniform(9.0, 18.0)
    d = d0.normalized()
    p = p0.copy()
    h = largo / (n - 1)
    pts = [p.copy()]
    radios = [r0 * 0.3 if nivel == 0 else r0 * 0.5]
    for i in range(1, n):
        t = i / (n - 1)
        eje = (eje + noise.noise_vector(p * 2.0 + Vector((semilla, 0, 0))) * 0.15).normalized()
        d.rotate(Quaternion(eje, (k0 + k1 * t * t) * h))
        d = (d + Vector((0, 0, -0.04))).normalized()
        p = p + d * h
        pts.append(p.copy())
        if nivel == 0:
            # nace fino dentro del trenzado y engorda donde las fibras lo sueltan
            perfil = 0.3 + 0.7 * sstep(0.0, 0.22, t)
        else:
            perfil = 0.5 + 0.5 * sstep(0.0, 0.1, t)
        radios.append(r0 * perfil * (1 - t) ** 1.3 + 0.0003)
    return atributos_fibra(pts, radios, TIPO['zarcillo'], haz, rama, nivel, 2, r)


def crear_zarcillos(haces):
    out = []
    r = random.Random(SEED * 13)
    ramas = []
    for h in haces:
        for c, R in enumerate(h['ramas']):
            ramas.append((h, c, R))
    r.shuffle(ramas)
    for h, c, R in ramas[:CFG['n_zarcillos']]:
        p, T, Nn, B = evaluar(R['camino'], 1.0)
        r0 = h['rb'] * 0.45
        z = zarcillo(p, T, r.uniform(0.35, 0.6), r0, r.uniform(0, 100), r, h['id'], c, 0)
        out.append(z)
        # prolongar el camino de la rama por el primer 40 % del zarcillo
        k = int(0.4 * len(z['pts']))
        Lr = R['camino']['L']
        nuevo = camino(R['camino']['P'] + z['pts'][1:k + 1], 200)
        R['ue'] = Lr / nuevo['L']
        R['ub'] = R['ub'] * Lr / nuevo['L']
        R['camino'] = nuevo
        R['zarcillo'] = True
        # rama lateral del zarcillo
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


# ── Nivel 3: fibras de los haces ──────────────────────────────
def fibra_en_haz(haz, tipo_nombre, r, phi0, rho0, rf, prob_deshilache, ufin_rango, prob_trenza):
    tipo = TIPO[tipo_nombre]
    # giro común del haz (cuerda) con poca variación: las fibras no se cruzan entre sí
    twist = haz['giro'] * r.uniform(0.94, 1.06)
    ub0 = haz['ramas'][0]['ub'] / max(haz['ramas'][0]['ue'], 1e-6)
    phi_b = (phi0 + twist * 2 * math.pi * ub0 - haz['a0']) % (2 * math.pi)
    rama = int(phi_b / (2 * math.pi) * haz['nr']) % haz['nr']
    R = haz['ramas'][rama]
    cam = R['camino']
    ub = R['ub']
    ue = R['ue']
    sec0 = haz['a0'] + 2 * math.pi * rama / haz['nr']
    trenza = R['zarcillo'] and r.random() < prob_trenza
    if trenza:
        # sigue por el zarcillo, converge hacia su eje y se afila allí
        ufin = ue + r.uniform(0.3, 0.95) * (1 - ue)
        desh = False
        fray = 0.0
        ancho_punta = (ufin - ue) * 0.8 + 0.02
    else:
        ufin = r.uniform(*ufin_rango) * ue
        desh = r.random() < prob_deshilache
        fray = r.uniform(0.03, 0.13) if desh else r.uniform(0.0, 0.015)
        ancho_punta = (0.22 if desh else 0.08) * ue
    n = CFG['puntos'][tipo_nombre]
    semilla = r.uniform(0, 100)
    pts = []
    radios = []
    u = 0.0
    for i in range(n):
        u = ufin * i / (n - 1)
        c, T, Nn, B = evaluar(cam, u)
        ur = min(u / ue, 1.0)
        conv = sstep(ue - 0.03, ue + 0.6 * (1 - ue), u) if R['zarcillo'] else 0.0
        rbu = haz['rb'] * (1.0 - 0.4 * ur) * (1.0 - 0.28 * sstep(ub - 0.04, ub + 0.10, u)) * (1.0 - 0.9 * conv)
        phi = phi0 + twist * 2 * math.pi * u + 3.0 * math.pi * conv * (1 if twist > 0 else -1)
        rel = ((phi - sec0) % (2 * math.pi)) * haz['nr']
        mezcla = sstep(ub, ub + 0.14, u)
        w = noise.noise_vector(Vector((u * 5.0, semilla, semilla * 0.3)))
        rho = rho0 * (1.0 + 0.10 * w.x)
        ang = (1 - mezcla) * phi + mezcla * (sec0 + rel) + 0.12 * w.y
        fu = sstep(ufin - 0.2 * ue, ufin, u) if desh else 0.0
        rabs = rho * rbu + fray * fu * fu
        extra = Vector((0, 0, -1)) * fray * 0.25 * fu * fu
        extra += noise.noise_vector(c * 6.0 + Vector((semilla, 0, 0))) * fray * fu
        pts.append(c + Nn * (math.cos(ang) * rabs) + B * (math.sin(ang) * rabs) + extra)
        punta = 1.0 - sstep(ufin - ancho_punta, ufin, u)
        radios.append(rf * (1.0 - 0.3 * ur) * (0.04 + 0.96 * punta))
    comport = 2 if desh else (1 if tipo == 0 else 3)
    return atributos_fibra(pts, radios, tipo, haz['id'], rama, 1 if u > ub else 0, comport, r)


def repartir(total, partes):
    base = total // partes
    resto = total - base * partes
    return [base + (1 if i < resto else 0) for i in range(partes)]


def fibras_de_haces(haces):
    """Empaquetado de la sección del haz: espiral de Vogel ponderada por área (r²).
    Primarias en el centro, secundarias en medio, finas fuera. El radio del haz se
    agranda si hace falta para que la ocupación no pase del 55 %."""
    ob = CFG['objetivo']
    grupos = {'primarias': [], 'secundarias': [], 'finas': []}
    rp = repartir(ob['primarias'], len(haces))
    rs = repartir(ob['secundarias'], len(haces))
    rf = repartir(ob['finas'] - CFG['finas_nucleo'], len(haces))
    oro = math.pi * (3 - math.sqrt(5))
    for k, h in enumerate(haces):
        r = random.Random(SEED * 97 + k)
        h['giro'] = r.uniform(0.4, 0.65) * (1 if k % 2 == 0 else -1)
        lista = []
        for nombre, cuenta in [('primarias', rp[k]), ('secundarias', rs[k]), ('finas', rf[k])]:
            for i in range(cuenta):
                lista.append((nombre, r.uniform(*CFG['radio'][nombre])))
        area = 0.0
        for nombre, rr in lista:
            area += (2.2 * rr) ** 2
        r_min = math.sqrt(area / (math.pi * 0.55))
        if r_min > h['rb']:
            h['rb'] = r_min
        acum = 0.0
        a_rand = r.uniform(0, 2 * math.pi)
        for i, (nombre, rr) in enumerate(lista):
            a_i = (2.2 * rr) ** 2
            rho0 = math.sqrt((acum + 0.5 * a_i) / area)
            acum += a_i
            phi0 = a_rand + i * oro
            if nombre == 'primarias':
                grupos[nombre].append(fibra_en_haz(h, nombre, r, phi0, rho0, rr, 0.0, (0.97, 1.0), 1.0))
            elif nombre == 'secundarias':
                grupos[nombre].append(fibra_en_haz(h, nombre, r, phi0, rho0, rr, 0.25, (0.7, 1.0), 0.5))
            else:
                grupos[nombre].append(fibra_en_haz(h, nombre, r, phi0, rho0 * 1.04, rr,
                                                   CFG['prob_desh_finas'], (0.4, 1.0), 0.0))
    return grupos


CAMPO = Vector((11.3, 4.7, 8.9))     # desfase del campo tangente común


def pegar(d, rf, hundir):
    return d * (radio_nucleo(d) - rf * hundir)


def fibras_nucleo(n):
    out = []
    r = random.Random(SEED * 7)
    n_p = CFG['puntos']['finas']
    for i in range(n):
        rf = r.uniform(*CFG['radio']['finas']) * 1.3
        semilla = r.uniform(0, 100)
        pts = []
        radios = []
        if r.random() < 0.4:
            # 'entrada': hacia la entrada más cercana, hundiéndose en el collar
            s = dir_aleatoria(r)
            k = 0
            for kk in range(len(RAICES)):
                if s.dot(RAICES[kk]) > s.dot(RAICES[k]):
                    k = kk
            rd = RAICES[k]
            ang = s.angle(rd)
            if ang < 0.55:
                ang = 0.55
                eje = rd.cross(s)
                if eje.length < 1e-6:
                    eje = rd.orthogonal()
                s = Quaternion(eje.normalized(), 0.55) @ rd
            a_fin = r.uniform(0.24, 0.34)
            q = s.rotation_difference(rd)
            frac = 1.0 - a_fin / ang
            espiral = r.uniform(0.4, 0.9) * (1 if k % 2 == 0 else -1)
            for j in range(n_p):
                t = j / (n_p - 1)
                d = Quaternion().slerp(q, frac * t) @ s
                d = Quaternion(rd, espiral * t * (1 - t)) @ d
                d = (d + noise.noise_vector(d * 3.0 + Vector((semilla, 0, 0))) * 0.05).normalized()
                hund = 0.25 + 2.5 * sstep(0.8, 1.0, t) + 1.5 * (1 - sstep(0.0, 0.12, t))
                pts.append(pegar(d, rf, hund))
                radios.append(rf * (0.25 + 0.75 * sstep(0.0, 0.12, t)))
            comport = 0
        else:
            # 'flujo': línea de corriente del campo tangente, desviada por las entradas
            d = dir_aleatoria(r)
            paso = r.uniform(0.05, 0.075)      # radianes por punto
            prev = None
            for j in range(n_p):
                t = j / (n_p - 1)
                v = noise.noise_vector(d * 1.15 + CAMPO)
                v = v - d * v.dot(d)
                for rd in RAICES:
                    a = d.angle(rd)
                    if a < 0.5:
                        lejos = -(rd - d * rd.dot(d))
                        if lejos.length > 1e-6:
                            v += lejos.normalized() * (0.5 - a) * 4.0
                if v.length < 1e-6:
                    v = d.orthogonal()
                v.normalize()
                if prev is not None:
                    v = (prev * 0.65 + v * 0.35)
                    v = (v - d * v.dot(d)).normalized()
                prev = v
                hund = 0.25 + 1.5 * (1 - sstep(0.0, 0.1, t)) + 1.5 * sstep(0.9, 1.0, t)
                pts.append(pegar(d, rf, hund))
                radios.append(rf * (0.25 + 0.75 * sstep(0.0, 0.1, t) * (1 - sstep(0.9, 1.0, t))))
                eje = d.cross(v).normalized()
                d = (Quaternion(eje, paso) @ d).normalized()
            k = 0
            for kk in range(len(RAICES)):
                if d.dot(RAICES[kk]) > d.dot(RAICES[k]):
                    k = kk
            comport = 0
        out.append(atributos_fibra(pts, radios, TIPO['finas'], k, -1, 0, comport, r))
    return out


# ── Nivel 4 (avance): microfilamentos y puentes ───────────────
def microfibras(fuentes, n_puentes, n_pelusa):
    out = []
    r = random.Random(SEED * 17)
    n_p = CFG['puntos']['micro']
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
        pts = []
        radios = []
        rf = r.uniform(*CFG['radio']['micro'])
        p = base.copy()
        for k in range(n_p):
            t = k / (n_p - 1)
            pts.append(p.copy())
            radios.append(rf * (1 - 0.8 * t))
            d = (d + noise.noise_vector(p * 25 + Vector((semilla, 0, 0))) * 0.5).normalized()
            p = p + d * largo / (n_p - 1)
        out.append(atributos_fibra(pts, radios, TIPO['micro'], f['haz'], f['rama'], 0, 2, r))
    hechos = 0
    intentos = 0
    rm = CFG['radio']['micro'][1]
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
        caida = 0.25 * md
        semilla = r.uniform(0, 100)
        pts = []
        radios = []
        for k in range(n_p):
            t = k / (n_p - 1)
            p = pa.lerp(mejor, t) + Vector((0, 0, -caida * 4 * t * (1 - t)))
            p += noise.noise_vector(p * 30 + Vector((semilla, 0, 0))) * 0.003 * math.sin(math.pi * t)
            pts.append(p)
            radios.append(rm * 0.85 + rm * 1.6 * (1 - math.sin(math.pi * t)) ** 3)
        out.append(atributos_fibra(pts, radios, TIPO['micro'], a['haz'], a['rama'], 0, 3, r))
        hechos += 1
    return out, hechos


# ── Objetos Curves con atributos y control GN ─────────────────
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


# ── Métricas ──────────────────────────────────────────────────
def interseccion_haces(fibras):
    """% de puntos de primarias/secundarias que se interpenetran con otra fibra
    (distancia entre ejes < 0,7·(r1+r2)). Hash espacial; ignora la zona de raíz
    (u < 0,08), que va hundida en el núcleo a propósito."""
    celda = 0.02
    tabla = {}
    for fi, f in enumerate(fibras):
        m = len(f['pts'])
        for j in range(0, m, 2):
            if j / (m - 1) < 0.08:
                continue
            p = f['pts'][j]
            key = (int(math.floor(p.x / celda)), int(math.floor(p.y / celda)), int(math.floor(p.z / celda)))
            lst = tabla.get(key)
            if lst is None:
                lst = []
                tabla[key] = lst
            lst.append((fi, p, f['radios'][j]))
    tot = 0
    malos = 0
    for key, lst in tabla.items():
        vec = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    o = tabla.get((key[0] + dx, key[1] + dy, key[2] + dz))
                    if o is not None:
                        vec.extend(o)
        for fi, p, rr in lst:
            tot += 1
            for fj, q, rq in vec:
                if fj != fi and (p - q).length < 0.7 * (rr + rq):
                    malos += 1
                    break
    return 100.0 * malos / max(tot, 1)


def dentro_nucleo(fibras):
    """% de puntos de fibras de haz (u > 0,15) que quedan dentro del núcleo."""
    tot = 0
    malos = 0
    for f in fibras:
        m = len(f['pts'])
        for j in range(0, m, 2):
            if j / (m - 1) < 0.15:
                continue
            p = f['pts'][j]
            tot += 1
            if p.length > 1e-6 and p.length < radio_nucleo(p.normalized()) - f['radios'][j]:
                malos += 1
    return 100.0 * malos / max(tot, 1)


# ── Escena ────────────────────────────────────────────────────
def apuntar(o, objetivo, eje='-Z'):
    o.rotation_euler = (objetivo - o.location).normalized().to_track_quat(eje, 'Y').to_euler()


def camara(nombre, loc, objetivo, lente, fstop, col, foco=None):
    o = bpy.data.objects.get(nombre)
    if o is None:
        cd = bpy.data.cameras.new(nombre)
        o = bpy.data.objects.new(nombre, cd)
        col.objects.link(o)
    cd = o.data
    cd.lens = lente
    cd.sensor_width = 36
    cd.dof.use_dof = fstop > 0
    cd.dof.aperture_fstop = max(fstop, 1.0)
    o.location = loc
    apuntar(o, objetivo)
    cd.dof.focus_distance = foco if foco is not None else (loc - objetivo).length
    return o


GRUPOS = ['Core', 'PrimaryBundles', 'SecondaryBundles', 'FineFibers', 'MicroFibers', 'Tendrils']


def limpiar():
    for c in list(bpy.data.collections):
        if c.name.startswith('Muestra_') or c.name in GRUPOS:
            for o in list(c.objects):
                bpy.data.objects.remove(o)
            bpy.data.collections.remove(c)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    for h in list(bpy.data.hair_curves):
        if h.users == 0:
            bpy.data.hair_curves.remove(h)


def construir(total):
    configurar(total)
    CONTADOR[0] = 0
    limpiar()
    preparar_raices()
    m_obs = bpy.data.materials['Obsidiana_humeda']
    m_tra = bpy.data.materials['Morado_negro_translucido']
    crear_nucleo(m_obs, coleccion('Core'))
    haces = crear_haces()
    zar = crear_zarcillos(haces)            # antes que las fibras: prolonga las ramas
    g = fibras_de_haces(haces)
    finas = g['finas'] + fibras_nucleo(CFG['finas_nucleo'])
    fuentes = g['secundarias'] + g['finas']
    micro, hechos = microfibras(fuentes, CFG['puentes'], CFG['objetivo']['micro'] - CFG['puentes'])
    datos = [('PrimaryBundles', g['primarias'], m_obs), ('SecondaryBundles', g['secundarias'], m_obs),
             ('FineFibers', finas, m_tra), ('MicroFibers', micro, m_tra), ('Tendrils', zar, m_obs)]
    objs = []
    for nombre, fib, mat in datos:
        o = crear_curvas(nombre, fib, mat, coleccion(nombre))
        mm = o.modifiers.new('Control', 'NODES')
        mm.node_group = grupo_control()
        objs.append(o)
    # métricas
    lin = ['TOTAL %d · haces %d · zarcillos %d (+ramas) · puentes %d' %
           (total, CFG['n_haces'], CFG['n_zarcillos'], hechos)]
    fibras = 0
    puntos = 0
    tris = 0
    for o in objs:
        nc = len(o.data.curves)
        npt = len(o.data.points)
        if o.name != 'Tendrils':
            fibras += nc
        puntos += npt
        tris += (npt - nc) * 8 * 2        # tubo de 8 lados si se mallara
        lin.append('  %-17s curvas %6d · puntos %8d' % (o.name, nc, npt))
    nv = len(bpy.data.objects['Core'].data.vertices)
    lin.append('  fibras %d · puntos %d · núcleo %d vért.' % (fibras, puntos, nv))
    lin.append('  malla equivalente (tubo 8 lados) ≈ %.2f M triángulos' % (tris / 1e6))
    mem_curvas = puntos * 20 + (fibras + len(zar)) * 64
    lin.append('  memoria Three.js estimada: curvas en GPU %.1f MB · tubos mallados %.1f MB' %
               (mem_curvas / 1e6, puntos * 8 * 32 / 1e6))
    lin.append('  interpenetración primarias+secundarias: %.2f %% de puntos' %
               interseccion_haces(g['primarias'] + g['secundarias']))
    lin.append('  puntos de haz dentro del núcleo (u>0,15): %.2f %%' %
               dentro_nucleo(g['primarias'] + g['secundarias'] + g['finas']))
    r = CFG['radio']
    lin.append('  radios (mm): prim %.1f–%.1f · sec %.1f–%.1f · fina %.2f–%.2f · micro %.2f–%.2f' %
               (r['primarias'][0] * 1e3, r['primarias'][1] * 1e3, r['secundarias'][0] * 1e3,
                r['secundarias'][1] * 1e3, r['finas'][0] * 1e3, r['finas'][1] * 1e3,
                r['micro'][0] * 1e3, r['micro'][1] * 1e3))
    # encuadre común a todas las variantes (mismo esqueleto)
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for f in g['primarias'] + g['secundarias'] + zar:
        for p in f['pts']:
            mn = Vector((min(mn.x, p.x), min(mn.y, p.y), min(mn.z, p.z)))
            mx = Vector((max(mx.x, p.x), max(mx.y, p.y), max(mx.z, p.z)))
    centro = (mn + mx) * 0.5
    ext = mx - mn
    ce = coleccion('Estudio')
    dist = max(ext.x, ext.z) * 1.3 + 0.3
    camara('Camara_Frontal', centro + Vector((0.0, -dist, 0.12 * dist)), centro, 50, 0.0, ce)
    dist_l = max(ext.y, ext.z) * 1.3 + 0.3
    camara('Camara_Lateral', centro + Vector((dist_l, 0.0, 0.12 * dist_l)), centro, 50, 0.0, ce)
    pr = None
    for v in bpy.data.objects['Core'].data.vertices:
        if abs(v.co.z) < 0.08 and (pr is None or v.co.y < pr.y):
            pr = v.co.copy()
    cm = pr + Vector((0.28, -0.42, 0.14))
    camara('Camara_Macro', cm, pr, 70, 5.6, ce, foco=(cm - pr).length)
    # macro de unión haz → zarcillo: la primera rama con zarcillo
    for h in haces:
        hecho = False
        for R in h['ramas']:
            if R['zarcillo']:
                pz, Tz, Nz, Bz = evaluar(R['camino'], R['ue'])
                lado = Tz.cross(Vector((0, 0, 1)))
                if lado.length < 1e-3:
                    lado = Vector((1, 0, 0))
                lado.normalize()
                if lado.y > 0:
                    lado = -lado
                cz = pz + lado * 0.38 + Vector((0, 0, 0.06))
                camara('Camara_Zarcillo', cz, pz + Tz * 0.04, 70, 5.6, ce, foco=(cz - pz).length)
                hecho = True
                break
        if hecho:
            break
    s = bpy.context.scene
    s.camera = bpy.data.objects['Camara_Frontal']
    s.view_settings.exposure = 1.3
    for nl, pw in [('Key_suave', 1300), ('Rim_magenta', 1100), ('Rim_violeta', 800), ('Fill_frio', 60)]:
        lo = bpy.data.objects.get(nl)
        if lo is not None:
            lo.data.energy = pw
    try:
        s.cycles_curves.shape = 'THICK'
    except Exception as e:
        print('curves shape', e)
    return lin


def registrar(lineas, total):
    # propiedad de la escena (los bloques de texto están vetados en modo seguro)
    bpy.context.scene['metricas_%05d' % total] = '\n'.join(lineas)
    print('\n'.join(lineas))


def render(camara_nombre, ruta, res=(1600, 1200), muestras=128):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.camera = bpy.data.objects[camara_nombre]
    s.render.resolution_x = res[0]
    s.render.resolution_y = res[1]
    s.render.resolution_percentage = 100
    s.cycles.samples = muestras
    s.render.filepath = ruta
    bpy.ops.render.render(write_still=True)


# ── Fase 3: escalado 1.000 → 3.000 → 5.000 → 10.000 ──────────
# Por variante: construir → guardar .blend (marca el fin de la generación) → render
# frontal (marca el fin del render). Los tiempos se leen de las fechas de los archivos.
def fase3(previa=True):
    """previa=True: solo frontal 800×600 a 32 muestras por variante + macro y zarcillo
    del 10.000. previa=False: entregables completos."""
    D = BASE + r"\fase3_escalado"
    pre = '_prev_' if previa else ''
    res = (800, 600) if previa else (1200, 900)
    mu = 32 if previa else 96
    for total in [1000, 3000, 5000, 10000]:
        lin = construir(total)
        registrar(lin, total)
        if not previa:
            bpy.ops.wm.save_as_mainfile(filepath=D + '\\cloak_simbionte_fase3_%05d.blend' % total)
        render('Camara_Frontal', D + '\\%sfase3_%05d_frontal.png' % (pre, total), res, mu)
    for cam, nombre in [('Camara_Macro', 'macro'), ('Camara_Zarcillo', 'zarcillo')] + \
            ([] if previa else [('Camara_Lateral', 'lateral')]):
        render(cam, D + '\\%sfase3_10000_%s.png' % (pre, nombre), res if previa else (1600, 1200), mu if previa else 128)
    if not previa:
        bpy.ops.wm.save_mainfile()
