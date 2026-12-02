# GÉNESIS · Simbionte procedural — FASE 4: simulación orgánica (horneada por fotograma)
#
# Modelo de movimiento pensado para portarse a Three.js (estado pequeño en CPU o compute,
# forma repartida por fórmulas cerradas en el vertex shader):
#
#   ESTADO (muelles amortiguados, integración semi-implícita, 4 subpasos por fotograma)
#     E[k][r]  desplazamiento de la punta de cada rama (relativo a su haz)   w=9   z=0.28
#     D[k]     desplazamiento del punto de ramificación de cada haz          w=6   z=0.32
#     C        desplazamiento global del núcleo                              w=4   z=0.50
#     q[f]     estado propio de cada fibra de haz (retardo individual)       w=5+14·vel  z=0.2+0.5·rig
#     zm[z]    enroscado de cada zarcillo                                    w=3.5 z=0.30
#   CADENA DE TENSIÓN
#     estímulo → E (rama)      objetivo E = 4·a·(S−punta)·exp(−(d/0.3)²)
#     E → D (haz)              objetivo D = 0.6·C + 0.45·ΣE
#     D → C (núcleo)           objetivo C = 0.35/√n · ΣD
#     C → D de los demás haces (por el término 0.6·C) y a la superficie del núcleo
#   FORMA (por punto, sin estado)
#     punto de haz = eje + (p−eje)·contracción, girado por torsión
#                    + raíz·(1−w1) + D·w1 + E·w2 + (q−objetivo)·u² + ruido propio
#     núcleo       = p·(1 + pulso regional) + 0.5·C + Σ 0.3·D_k·gauss(ángulo a la raíz k)
#     micro        = sigue a su fibra de anclaje; los puentes se estiran entre sus dos
#                    anclajes y adelgazan con √(L0/L)
#     zarcillo     = se reintegra cada fotograma con la curvatura modulada por zm
#
# Modo seguro del MCP: sin lambdas, getattr, time, open ni handlers. Por eso la animación
# no queda guardada en el .blend: se renderiza fotograma a fotograma desde este script.

import bpy, bmesh, math, random
from mathutils import Vector, Quaternion, noise

SEED = 23
TOTAL = 2000
FPS = 24
R_NUCLEO = 0.22
ESCALA_NUCLEO = (1.0, 0.82, 0.74)
LARGO_HAZ = (0.55, 0.85)
TIPO = {'primarias': 0, 'secundarias': 1, 'finas': 2, 'micro': 3, 'zarcillo': 4}
BASE = r"\\wsl.localhost\Ubuntu\home\javiersanchez\projects\cLoakStudiosWeb-simbionte\CLOAK_IMMERSIVE_PLAN"
DIR = BASE + r"\fase4_simulacion"
PI2 = 2.0 * math.pi

CFG = {}
RAICES = []
LOBULOS = []
CONTADOR = [0]
VIDA = [1.0]          # amplitud del movimiento propio (0 = solo respuesta al estímulo)
ETAPA = ['inicio']    # última etapa alcanzada (para localizar errores)
EST = {}              # estado de la simulación
ESC = {}              # datos de la escena construida


def V0():
    return Vector((0.0, 0.0, 0.0))


def configurar(total):
    e = total / 1000.0
    CFG.clear()
    CFG['n_haces'] = max(7, int(round(7 * e ** 0.12)))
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
    a = r.uniform(0, PI2)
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
        'fase': r.uniform(0.0, PI2),
        'indice_ramificacion': ramif,
        'comportamiento': comport,
    }


# ── Geometría (igual que simbionte_generador.py, guardando lo que la animación necesita) ──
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
    bmesh.ops.create_icosphere(bm, subdivisions=6, radius=1.0)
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
        a0 = r.uniform(0, PI2)
        lp = 0.0
        for i in range(1, ib + 1):
            lp += (bruto[i] - bruto[i - 1]).length
        for c in range(nr):
            ac = a0 + PI2 * (c + 0.5) / nr
            dobla = Nb * math.cos(ac) + Bb * math.sin(ac)
            alfa = r.uniform(0.32, 0.6)
            dc = (Tb * math.cos(alfa) + dobla * math.sin(alfa)).normalized()
            resto = largo * (1 - ub) * r.uniform(0.9, 1.35)
            hijo = guia(bruto[ib], dc, resto, k * 3.7 + c * 11.3 + 5.0, pasos=40,
                        gravedad=r.uniform(0.0, 0.08), rizo=0.34)
            cam = camino(bruto[:ib + 1] + hijo[1:])
            ramas.append({'camino': cam, 'ub': lp / cam['L'], 'ue': 1.0, 'zarcillo': False})
        haces.append({'id': k, 'rb': rb, 'ramas': ramas, 'a0': a0, 'nr': nr,
                      'fk': r.uniform(0.18, 0.4), 'ph': r.uniform(0, PI2)})
    return haces


def zarcillo_pts(zp, p0, d0, m, atr, S):
    """Integra el zarcillo. m modula el enroscado de la mitad distal (m<0 se estira,
    m>0 se repliega); atr lo curva hacia S."""
    n = zp['n']
    eje = d0.orthogonal().normalized()
    eje.rotate(Quaternion(d0, zp['ang']))
    d = d0.normalized()
    p = p0.copy()
    h = zp['largo'] / (n - 1)
    pts = [p.copy()]
    for i in range(1, n):
        t = i / (n - 1)
        w = sstep(0.4, 0.75, t)
        eje = (eje + noise.noise_vector(p * 2.0 + Vector((zp['semilla'], 0, 0))) * 0.15).normalized()
        kk = zp['k0'] + zp['k1'] * t * t * max(0.1, 1.0 + m * w)
        d.rotate(Quaternion(eje, kk * h))
        d = d + Vector((0, 0, -0.04))
        if atr > 0.001:
            a = S - p
            if a.length > 1e-6:
                d = d + a.normalized() * (atr * 0.10 * w)
        d.normalize()
        p = p + d * h
        pts.append(p.copy())
    return pts


def base_rama(pts, ib, ang2):
    tg = (pts[ib + 1] - pts[ib - 1]).normalized()
    lado = tg.orthogonal().normalized()
    lado.rotate(Quaternion(tg, ang2))
    return pts[ib], (tg * math.cos(0.75) + lado * math.sin(0.75)).normalized()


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
        zp = {'n': CFG['puntos']['zarcillo'], 'ang': r.uniform(0, PI2), 'k0': r.uniform(0.5, 1.5),
              'k1': r.uniform(9.0, 18.0), 'largo': r.uniform(0.35, 0.6), 'semilla': r.uniform(0, 100),
              'p0': p.copy(), 'd0': T.copy(), 'padre': None,
              'fm': r.uniform(0.08, 0.16), 'ph': r.uniform(0, PI2)}
        pts = zarcillo_pts(zp, p, T, 0.0, 0.0, None)
        radios = [r0 * 0.3]
        for i in range(1, zp['n']):
            t = i / (zp['n'] - 1)
            radios.append(r0 * (0.3 + 0.7 * sstep(0.0, 0.22, t)) * (1 - t) ** 1.3 + 0.0003)
        z = atributos_fibra(pts, radios, TIPO['zarcillo'], h['id'], c, 0, 2, r)
        z['zp'] = zp
        idx = len(out)
        out.append(z)
        k = int(0.4 * len(pts))
        Lr = R['camino']['L']
        nuevo = camino(R['camino']['P'] + pts[1:k + 1], 200)
        R['ue'] = Lr / nuevo['L']
        R['ub'] = R['ub'] * Lr / nuevo['L']
        R['camino'] = nuevo
        R['zarcillo'] = True
        ib = int(r.uniform(0.3, 0.6) * (len(pts) - 1))
        zp2 = {'n': 40, 'ang': r.uniform(0, PI2), 'ang2': r.uniform(0, PI2), 'k0': r.uniform(0.5, 1.5),
               'k1': r.uniform(9.0, 18.0), 'largo': r.uniform(0.12, 0.25), 'semilla': r.uniform(0, 100),
               'padre': idx, 'ib': ib}
        pb, db = base_rama(pts, ib, zp2['ang2'])
        pts2 = zarcillo_pts(zp2, pb, db, 0.0, 0.0, None)
        rr = radios[ib] * 0.55
        radios2 = [rr * 0.5]
        for i in range(1, 40):
            t = i / 39.0
            radios2.append(rr * (0.5 + 0.5 * sstep(0.0, 0.1, t)) * (1 - t) ** 1.3 + 0.0003)
        z2 = atributos_fibra(pts2, radios2, TIPO['zarcillo'], h['id'], c, 1, 2, r)
        z2['zp'] = zp2
        out.append(z2)
    return out


def fibra_en_haz(haz, tipo_nombre, r, phi0, rho0, rf, prob_deshilache, ufin_rango, prob_trenza):
    tipo = TIPO[tipo_nombre]
    twist = haz['giro'] * r.uniform(0.94, 1.06)
    ub0 = haz['ramas'][0]['ub'] / max(haz['ramas'][0]['ue'], 1e-6)
    phi_b = (phi0 + twist * PI2 * ub0 - haz['a0']) % PI2
    rama = int(phi_b / PI2 * haz['nr']) % haz['nr']
    R = haz['ramas'][rama]
    cam = R['camino']
    ub = R['ub']
    ue = R['ue']
    sec0 = haz['a0'] + PI2 * rama / haz['nr']
    trenza = R['zarcillo'] and r.random() < prob_trenza
    if trenza:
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
    ejes = []
    tans = []
    ucs = []
    u = 0.0
    for i in range(n):
        u = ufin * i / (n - 1)
        c, T, Nn, B = evaluar(cam, u)
        ur = min(u / ue, 1.0)
        conv = sstep(ue - 0.03, ue + 0.6 * (1 - ue), u) if R['zarcillo'] else 0.0
        rbu = haz['rb'] * (1.0 - 0.4 * ur) * (1.0 - 0.28 * sstep(ub - 0.04, ub + 0.10, u)) * (1.0 - 0.9 * conv)
        phi = phi0 + twist * PI2 * u + 3.0 * math.pi * conv * (1 if twist > 0 else -1)
        rel = ((phi - sec0) % PI2) * haz['nr']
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
        ejes.append(c)
        tans.append(T)
        ucs.append(u)
    comport = 2 if desh else (1 if tipo == 0 else 3)
    f = atributos_fibra(pts, radios, tipo, haz['id'], rama, 1 if u > ub else 0, comport, r)
    f['eje'] = ejes
    f['tan'] = tans
    f['ucam'] = ucs
    f['ub'] = ub
    f['ue'] = ue
    f['giro_s'] = 1.0 if twist > 0 else -1.0
    f['amp'] = (0.003 + 0.02 * f['elasticidad'] * (1 - f['rigidez'])) * (1.8 if desh else 0.7)
    f['signo'] = 1.0 if r.random() < 0.7 else -1.0      # 70 % se acercan al estímulo, 30 % se apartan
    f['alc'] = 0.03 + 0.08 * f['elasticidad']
    return f


def repartir(total, partes):
    base = total // partes
    resto = total - base * partes
    return [base + (1 if i < resto else 0) for i in range(partes)]


def fibras_de_haces(haces):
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
        a_rand = r.uniform(0, PI2)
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


CAMPO = Vector((11.3, 4.7, 8.9))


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
        k = 0
        if r.random() < 0.4:
            s = dir_aleatoria(r)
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
        else:
            d = dir_aleatoria(r)
            paso = r.uniform(0.05, 0.075)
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
            for kk in range(len(RAICES)):
                if d.dot(RAICES[kk]) > d.dot(RAICES[k]):
                    k = kk
        out.append(atributos_fibra(pts, radios, TIPO['finas'], k, -1, 0, 0, r))
    return out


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
        lado.rotate(Quaternion(tg, r.uniform(0, PI2)))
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
        mf = atributos_fibra(pts, radios, TIPO['micro'], f['haz'], f['rama'], 0, 2, r)
        mf['anc'] = (f, j)
        out.append(mf)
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
                    mejor = (b, jb)
        if mejor is None:
            continue
        pb = mejor[0]['pts'][mejor[1]]
        caida = 0.25 * md
        semilla = r.uniform(0, 100)
        pts = []
        radios = []
        for k in range(n_p):
            t = k / (n_p - 1)
            p = pa.lerp(pb, t) + Vector((0, 0, -caida * 4 * t * (1 - t)))
            p += noise.noise_vector(p * 30 + Vector((semilla, 0, 0))) * 0.003 * math.sin(math.pi * t)
            pts.append(p)
            radios.append(rm * 0.85 + rm * 1.6 * (1 - math.sin(math.pi * t)) ** 3)
        mf = atributos_fibra(pts, radios, TIPO['micro'], a['haz'], a['rama'], 0, 3, r)
        mf['anc2'] = (a, ja, mejor[0], mejor[1], md)
        out.append(mf)
        hechos += 1
    return out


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
            flat.extend(p)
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
    hc.materials.append(mat)
    o = bpy.data.objects.new(nombre, hc)
    col.objects.link(o)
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


def apuntar(o, objetivo):
    o.rotation_euler = (objetivo - o.location).normalized().to_track_quat('-Z', 'Y').to_euler()


def construir():
    configurar(TOTAL)
    CONTADOR[0] = 0
    limpiar()
    preparar_raices()
    m_obs = bpy.data.materials['Obsidiana_humeda']
    m_tra = bpy.data.materials['Morado_negro_translucido']
    core = crear_nucleo(m_obs, coleccion('Core'))
    haces = crear_haces()
    zar = crear_zarcillos(haces)
    g = fibras_de_haces(haces)
    nuc = fibras_nucleo(CFG['finas_nucleo'])
    micro = microfibras(g['secundarias'] + g['finas'], CFG['puentes'],
                        CFG['objetivo']['micro'] - CFG['puentes'])
    datos = [('PrimaryBundles', g['primarias'], m_obs), ('SecondaryBundles', g['secundarias'], m_obs),
             ('FineFibers', g['finas'] + nuc, m_tra), ('MicroFibers', micro, m_tra), ('Tendrils', zar, m_obs)]
    ESC['objs'] = []
    for nombre, fib, mat in datos:
        ESC['objs'].append((crear_curvas(nombre, fib, mat, coleccion(nombre)), fib))
    ESC['haces'] = haces
    ESC['fib_haz'] = g['primarias'] + g['secundarias'] + g['finas']
    ESC['fib_nuc'] = nuc
    ESC['micro'] = micro
    ESC['zar'] = zar
    ESC['core'] = core
    n = len(haces)
    # pesos gaussianos de cada raíz sobre el núcleo: exp(−(1−cos θ)/0.15)
    ESC['wr'] = [[math.exp(-(1 - RAICES[k].dot(RAICES[j])) / 0.15) for j in range(n)] for k in range(n)]
    ESC['core_p'] = [v.co.copy() for v in core.data.vertices]
    ESC['core_d'] = [p.normalized() for p in ESC['core_p']]
    ESC['core_w'] = [[math.exp(-(1 - d.dot(rd)) / 0.15) for rd in RAICES] for d in ESC['core_d']]
    for f in nuc:
        f['dn'] = [p.normalized() for p in f['pts']]
        f['gw'] = [[math.exp(-(1 - d.dot(rd)) / 0.15) for rd in RAICES] for d in f['dn']]
    ESC['tips'] = [[evaluar(R['camino'], R['ue'])[0] for R in h['ramas']] for h in haces]
    # rama de la que se tira: la más lateral y más cercana a la cámara
    mejor = None
    for k in range(n):
        for r in range(len(haces[k]['ramas'])):
            tp = ESC['tips'][k][r]
            sc = abs(tp.x) - 0.7 * tp.y - 0.3 * abs(tp.z)
            if mejor is None or sc > mejor[0]:
                mejor = (sc, k, r)
    kp = mejor[1]
    rp = mejor[2]
    tp = ESC['tips'][kp][rp]
    out = (tp.normalized() * 0.7 + Vector((0.4 if tp.x > 0 else -0.4, -0.5, 0.0))).normalized()
    ESC['tiron'] = (kp, rp, tp, out)
    # encuadre: 50 mm sobre 36 mm, cuadro cuadrado → semiángulo 19,8°
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    extra = [tp + out * 0.45]
    for f in g['primarias'] + g['secundarias'] + zar:
        extra.extend(f['pts'])
    for p in extra:
        mn = Vector((min(mn.x, p.x), min(mn.y, p.y), min(mn.z, p.z)))
        mx = Vector((max(mx.x, p.x), max(mx.y, p.y), max(mx.z, p.z)))
    centro = (mn + mx) * 0.5
    ext = mx - mn
    dist = max(ext.x, ext.z) * 1.39 * 1.08 + ext.y * 0.5      # cuadro cuadrado
    cam = bpy.data.objects.get('Camara_Frontal')
    if cam is None:
        cam = bpy.data.objects.new('Camara_Frontal', bpy.data.cameras.new('Camara_Frontal'))
        coleccion('Estudio').objects.link(cam)
    cam.data.lens = 50
    cam.data.sensor_width = 36
    cam.data.dof.use_dof = False
    cam.location = centro + Vector((0.0, -dist, 0.10 * dist))
    apuntar(cam, centro)
    # marcador del estímulo
    est = bpy.data.objects.get('Estimulo')
    if est is None:
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=0.012)
        me = bpy.data.meshes.new('Estimulo')
        bm.to_mesh(me)
        bm.free()
        mat = bpy.data.materials.new('Estimulo_mat')
        mat.use_nodes = True
        N = mat.node_tree.nodes
        for nd in list(N):
            N.remove(nd)
        so = N.new('ShaderNodeOutputMaterial')
        em = N.new('ShaderNodeEmission')
        em.inputs['Color'].default_value = (0.85, 0.7, 1.0, 1.0)
        em.inputs['Strength'].default_value = 25.0
        mat.node_tree.links.new(em.outputs['Emission'], so.inputs['Surface'])
        me.materials.append(mat)
        est = bpy.data.objects.new('Estimulo', me)
        coleccion('Estudio').objects.link(est)
    est.hide_render = True
    ESC['est'] = est
    s = bpy.context.scene
    s.camera = cam
    s.render.engine = 'CYCLES'
    s.render.use_persistent_data = True
    s.render.fps = FPS
    s.view_settings.exposure = 1.3
    for nl, pw in [('Key_suave', 1300), ('Rim_magenta', 1100), ('Rim_violeta', 800), ('Fill_frio', 60)]:
        lo = bpy.data.objects.get(nl)
        if lo is not None:
            lo.data.energy = pw
    tot = 0
    for o, fib in ESC['objs']:
        tot += len(o.data.points)
    print('construido: haces', n, '· fibras de haz', len(ESC['fib_haz']), '· puntos', tot,
          '· tirón en haz', kp, 'rama', rp)


# ── Simulación ────────────────────────────────────────────────
def muelle(x, v, obj, w, z, dt):
    v = v + ((obj - x) * (w * w) - v * (2.0 * z * w)) * dt
    return x + v * dt, v


def reiniciar():
    H = ESC['haces']
    EST['C'] = V0()
    EST['vC'] = V0()
    EST['D'] = [V0() for h in H]
    EST['vD'] = [V0() for h in H]
    EST['E'] = [[V0() for R in h['ramas']] for h in H]
    EST['vE'] = [[V0() for R in h['ramas']] for h in H]
    EST['zm'] = [0.0 for z in ESC['zar']]
    EST['vzm'] = [0.0 for z in ESC['zar']]
    EST['za'] = [0.0 for z in ESC['zar']]
    for f in ESC['fib_haz']:
        f['q'] = V0()
        f['vq'] = V0()
        f['tg'] = V0()


def campo_raiz(k):
    g = EST['C'] * 0.5
    D = EST['D']
    w = ESC['wr'][k]
    for j in range(len(D)):
        g = g + D[j] * (0.3 * w[j])
    return g


def disp_haz(k, r, u, ub, ue, g0):
    s1 = min(u / ub, 1.0)
    w1 = s1 ** 1.6
    d = g0 * (1.0 - w1) + EST['D'][k] * w1
    if u > ub:
        s2 = min((u - ub) / max(ue - ub, 1e-4), 1.0)
        d = d + EST['E'][k][r] * (s2 ** 1.6)
    return d


def sim_paso(t, dt, S, a, solo=None):
    # solo=(haz, rama): el estímulo agarra una única punta (prueba de tensión limpia);
    # con solo=None actúa como campo con caída por distancia sobre todas las puntas (hover).
    H = ESC['haces']
    D = EST['D']
    E = EST['E']
    vida = VIDA[0]
    C = EST['C']
    sumD = V0()
    for k in range(len(H)):
        sumE = V0()
        for r in range(len(H[k]['ramas'])):
            obj = noise.noise_vector(Vector((t * 0.22, k * 7.1 + r * 3.3, 1.7))) * (0.035 * vida)
            if a > 0.001 and (solo is None or (k == solo[0] and r == solo[1])):
                dv = S - (ESC['tips'][k][r] + D[k] + E[k][r])
                F = dv * (4.0 * a * math.exp(-(dv.length / 0.3) ** 2))
                if F.length > 0.35:
                    F = F * (0.35 / F.length)
                obj = obj + F
            E[k][r], EST['vE'][k][r] = muelle(E[k][r], EST['vE'][k][r], obj, 9.0, 0.28, dt)
            sumE = sumE + E[k][r]
        obj = C * 0.6 + sumE * 0.45 + noise.noise_vector(Vector((t * 0.15, k * 5.3, 9.1))) * (0.03 * vida)
        D[k], EST['vD'][k] = muelle(D[k], EST['vD'][k], obj, 6.0, 0.32, dt)
        sumD = sumD + D[k]
    EST['C'], EST['vC'] = muelle(C, EST['vC'], sumD * (0.35 / math.sqrt(len(H))), 4.0, 0.5, dt)
    GR = [campo_raiz(k) for k in range(len(H))]
    for f in ESC['fib_haz']:
        tg = disp_haz(f['haz'], f['rama'], f['ucam'][-1], f['ub'], f['ue'], GR[f['haz']])
        f['tg'] = tg
        obj = tg
        if a > 0.001 and f['comportamiento'] == 2:
            dv = S - (f['pts'][-1] + tg)
            gg = a * math.exp(-(dv.length / 0.35) ** 2)
            if gg > 0.01 and dv.length > 1e-6:
                obj = tg + dv.normalized() * (gg * f['alc'] * f['signo'])
        f['q'], f['vq'] = muelle(f['q'], f['vq'], obj, 5.0 + 14.0 * f['velocidad_respuesta'],
                                 0.2 + 0.5 * f['rigidez'], dt)
    Z = ESC['zar']
    for i in range(len(Z)):
        zp = Z[i]['zp']
        if zp['padre'] is not None:
            continue
        obj = 0.6 * vida * math.sin(PI2 * zp['fm'] * t + zp['ph'])
        gg = 0.0
        if a > 0.001:
            k = Z[i]['haz']
            r = Z[i]['rama']
            dv = S - (Z[i]['pts'][-1] + D[k] + E[k][r])
            gg = a * math.exp(-(dv.length / 0.5) ** 2)
            obj = obj - 1.2 * gg
        EST['za'][i] = gg
        EST['zm'][i], EST['vzm'][i] = muelle(EST['zm'][i], EST['vzm'][i], obj, 3.5, 0.3, dt)


def aplicar(t, S):
    H = ESC['haces']
    D = EST['D']
    E = EST['E']
    C = EST['C']
    vida = VIDA[0]
    n = len(H)
    GR = [campo_raiz(k) for k in range(n)]
    TEN = []
    TENK = []
    for k in range(n):
        fila = [min((D[k] + E[k][r]).length / 0.2, 1.2) for r in range(len(H[k]['ramas']))]
        TEN.append(fila)
        TENK.append(0.7 * max(fila))
    # fibras de los haces
    for f in ESC['fib_haz']:
        k = f['haz']
        r = f['rama']
        ub = f['ub']
        ue = f['ue']
        Dk = D[k]
        Er = E[k][r]
        g0 = GR[k]
        tkr = TEN[k][r]
        tk = TENK[k]
        dev = f['q'] - f['tg']
        fk = H[k]['fk']
        ph = H[k]['ph']
        gs = f['giro_s']
        tw = 0.12 * vida * math.sin(PI2 * t * fk * 0.6 + ph) * gs
        amp = f['amp'] * vida
        fr = 0.25 + 0.9 * f['velocidad_respuesta']
        fase = f['fase']
        idn = f['id_fibra'] * 0.37
        pts = f['pts']
        ej = f['eje']
        tn = f['tan']
        uc = f['ucam']
        rad = f['radios']
        m = len(pts)
        cur = []
        rc = []
        for i in range(m):
            u = uc[i]
            uf = i / (m - 1)
            s1 = min(u / ub, 1.0)
            w1 = s1 ** 1.6
            if u > ub:
                w2 = min((u - ub) / max(ue - ub, 1e-4), 1.0) ** 1.6
                ten = tkr
            else:
                w2 = 0.0
                ten = tk
            env = max(0.0, math.sin(math.pi * min(u / ue, 1.0))) ** 0.7
            P = max(0.0, math.sin(PI2 * (1.3 * u - t * fk) + ph))
            P = P * P * P * vida
            off = (pts[i] - ej[i]) * (1.0 - 0.28 * ten * env - 0.16 * P * env)
            ang = (0.45 * ten * gs + tw) * u
            if abs(ang) > 1e-4:
                off.rotate(Quaternion(tn[i], ang))
            p = ej[i] + off + g0 * (1.0 - w1) + Dk * w1 + Er * w2 + dev * (uf * uf)
            if amp > 0.0:
                p = p + noise.noise_vector(Vector((uf * 2.5 + fase, t * fr, idn))) * (amp * uf ** 1.5)
            cur.append(p)
            rc.append(rad[i] * (1.0 - 0.15 * ten * env + 0.08 * P * env))
        f['cur'] = cur
        f['rcur'] = rc
    # núcleo: pulso regional + arrastre de los haces
    lat = t * 0.45 * PI2
    flat = []
    cp = ESC['core_p']
    cd = ESC['core_d']
    cw = ESC['core_w']
    C5 = C * 0.5
    for i in range(len(cp)):
        d = cd[i]
        pul = 0.025 * noise.noise(d * 1.6 + Vector((0.0, 0.0, t * 0.35)))
        b = math.sin(lat - 3.0 * noise.noise(d * 0.9))
        if b > 0.0:
            pul += 0.014 * b * b
        q = cp[i] * (1.0 + pul * vida) + C5
        w = cw[i]
        for k in range(n):
            q = q + D[k] * (0.3 * w[k])
        flat.extend(q)
    me = ESC['core'].data
    me.vertices.foreach_set('co', flat)
    me.update()
    for f in ESC['fib_nuc']:
        pts = f['pts']
        dn = f['dn']
        gw = f['gw']
        idn = f['id_fibra'] * 0.37
        cur = []
        for i in range(len(pts)):
            d = dn[i]
            pul = 0.025 * noise.noise(d * 1.6 + Vector((0.0, 0.0, t * 0.35)))
            b = math.sin(lat - 3.0 * noise.noise(d * 0.9))
            if b > 0.0:
                pul += 0.014 * b * b
            q = pts[i] * (1.0 + pul * vida) + C5
            w = gw[i]
            for k in range(n):
                q = q + D[k] * (0.3 * w[k])
            cur.append(q)
        f['cur'] = cur
        f['rcur'] = f['radios']
    # zarcillos
    Z = ESC['zar']
    for i in range(len(Z)):
        z = Z[i]
        zp = z['zp']
        td = D[z['haz']] + E[z['haz']][z['rama']]
        if zp['padre'] is None:
            atr = EST['za'][i] if S is not None else 0.0
            loc = zarcillo_pts(zp, zp['p0'], zp['d0'], EST['zm'][i], atr, (S - td) if S is not None else None)
        else:
            pb, db = base_rama(Z[zp['padre']]['loc'], zp['ib'], zp['ang2'])
            loc = zarcillo_pts(zp, pb, db, EST['zm'][zp['padre']] * 0.8, 0.0, None)
        z['loc'] = loc
        z['cur'] = [p + td for p in loc]
        z['rcur'] = z['radios']
    # microfilamentos: siguen a sus anclajes; los puentes se estiran y adelgazan
    for f in ESC['micro']:
        pts = f['pts']
        m = len(pts)
        if 'anc' in f:
            src, j = f['anc']
            dd = src['cur'][j] - src['pts'][j]
            f['cur'] = [p + dd for p in pts]
            f['rcur'] = f['radios']
        else:
            a, ja, b, jb, L0 = f['anc2']
            da = a['cur'][ja] - a['pts'][ja]
            db = b['cur'][jb] - b['pts'][jb]
            L = (a['cur'][ja] - b['cur'][jb]).length
            kr = min(1.3, max(0.5, math.sqrt(L0 / max(L, 1e-5))))
            f['cur'] = [pts[i] + da.lerp(db, i / (m - 1)) for i in range(m)]
            f['rcur'] = [rr * kr for rr in f['radios']]
    escribir()


def escribir():
    for o, fib in ESC['objs']:
        flat = []
        rr = []
        for f in fib:
            for p in f['cur']:
                flat.extend(p)
            rr.extend(f['rcur'])
        hc = o.data
        hc.position_data.foreach_set('vector', flat)
        hc.attributes['radius'].data.foreach_set('value', rr)
        hc.update_tag()


def reposo():
    for o, fib in ESC['objs']:
        for f in fib:
            f['cur'] = f['pts']
            f['rcur'] = f['radios']
    escribir()
    flat = []
    for p in ESC['core_p']:
        flat.extend(p)
    ESC['core'].data.vertices.foreach_set('co', flat)
    ESC['core'].data.update()
    ESC['est'].hide_render = True


def estimulo(fr):
    """Prueba de tensión: se acerca (0–20), agarra (8–20), tira (20–56), suelta (58–62)."""
    kp, rp, tp, out = ESC['tiron']
    a = sstep(8, 20, fr) * (1.0 - sstep(58, 62, fr))
    if fr < 20:
        S = (tp + out * 0.30).lerp(tp + out * 0.06, sstep(0, 20, fr))
    else:
        S = (tp + out * 0.06).lerp(tp + out * 0.34, sstep(20, 56, fr))
    return S, a


def secuencia(prefijo, nf, con_estimulo, res, muestras, cuadros, log):
    reiniciar()
    dt = 1.0 / FPS / 4.0
    t = -2.0
    while t < -1e-9:                 # calentamiento: el movimiento propio ya está en marcha
        sim_paso(t, dt, None, 0.0)
        t += dt
    s = bpy.context.scene
    s.render.resolution_x = res[0]
    s.render.resolution_y = res[1]
    s.render.resolution_percentage = 100
    s.cycles.samples = muestras
    kp, rp, tp, out = ESC['tiron']
    for fr in range(nf):
        t = fr / FPS
        S = None
        a = 0.0
        if con_estimulo:
            S, a = estimulo(fr)
        for sub in range(4):
            sim_paso(t + sub * dt, dt, S, a, (kp, rp) if con_estimulo else None)
        if log is not None:
            otros = 0.0
            for j in range(len(EST['D'])):
                if j != kp:
                    otros = max(otros, EST['D'][j].length)
            dev = 0.0
            cnt = 0
            for f in ESC['fib_haz']:
                if f['haz'] == kp and f['rama'] == rp:
                    dev += (f['q'] - f['tg']).length
                    cnt += 1
            log.append('%d,%.3f,%.5f,%.5f,%.5f,%.5f,%.5f,%.5f' % (
                fr, a, (EST['D'][kp] + EST['E'][kp][rp]).length, EST['D'][kp].length,
                campo_raiz(kp).length, EST['C'].length, otros, dev / max(cnt, 1)))
        if prefijo is not None and (cuadros is None or fr in cuadros):
            ETAPA[0] = 'fotograma %d de %s' % (fr, prefijo[-12:])
            aplicar(t, S)
            est = ESC['est']
            est.hide_render = a < 0.02
            if S is not None:
                est.location = S
            s.render.filepath = prefijo + '%04d.png' % fr
            bpy.ops.render.render(write_still=True)


def fase4():
    construir()
    ETAPA[0] = 'construido'
    bpy.ops.wm.save_as_mainfile(filepath=DIR + r'\cloak_simbionte_fase4.blend')
    # 1) medida limpia de la transmisión de tensión (sin movimiento propio, sin render)
    VIDA[0] = 0.0
    log = ['fotograma,a,punta,haz,raiz_nucleo,nucleo,otros_haces,desfase_fibras']
    secuencia(None, 120, True, (640, 640), 20, None, log)
    bpy.context.scene['fase4_log'] = '\n'.join(log)
    ETAPA[0] = 'medida hecha'
    VIDA[0] = 1.0
    # 3) secuencias completas
    secuencia(DIR + r'\frames_tension\t_', 120, True, (640, 640), 20, None, None)
    secuencia(DIR + r'\frames_vida\v_', 72, False, (640, 640), 20, None, None)
    reposo()
    bpy.ops.wm.save_mainfile()


# Los errores se guardan en la escena: el MCP corta a los 120 s y se pierde la salida.
try:
    fase4()
    bpy.context.scene['fase4_error'] = ''
except Exception as e:
    bpy.context.scene['fase4_error'] = ETAPA[0] + ' · ' + repr(e)
    print(bpy.context.scene['fase4_error'])
