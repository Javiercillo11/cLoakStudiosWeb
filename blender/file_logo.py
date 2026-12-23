# «Lima» la C del logo: crea una copia de cloak_logo_robusto.blend en la que los cantos de la C
# (la pared interior del hueco, el canto exterior y las puntas) quedan lisos. Las caras del
# frente y del dorso, con sus pliegues, se conservan tal cual.
#
# En el original las paredes están hechas de triángulos que no casan entre el contorno del
# frente y el del dorso, y ambos contornos son dentados: de ahí las rayas. Aquí:
#   1. se separan las caras del frente y del dorso; las paredes originales se descartan;
#   2. se obtiene la silueta de la C (rasterizada) y se suaviza, conservando las puntas;
#   3. el borde de las dos tapas se lleva a esa silueta suave;
#   4. las paredes se reconstruyen como una banda limpia entre frente y dorso, con normales lisas.
#
# Uso: blender -b blender/cloak_logo_robusto.blend --python blender/file_logo.py [-- --preview carpeta]
# Salida: blender/cloak_logo_limado.blend (el original no se modifica).
import bpy, math, os, sys
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
PREVIEW = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
RES = 1400  # píxeles a lo ancho de la C al rasterizar
N = 1600  # muestras de cada contorno
SNAP = 0.006  # distancia al contorno (unidades del .blend) hasta la que el borde de una tapa se lima

ob = bpy.data.objects['Cloak_C']
dg = bpy.context.evaluated_depsgraph_get()
me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))  # con el sombreado de sus modificadores
me.transform(ob.matrix_world)
n = len(me.vertices)
co = np.zeros(n * 3)
me.vertices.foreach_get('co', co)
co = co.reshape(n, 3)
loop_n = np.zeros(len(me.loops) * 3)
me.corner_normals.foreach_get('vector', loop_n)
loop_n = loop_n.reshape(-1, 3)
x_min, z_min = co[:, 0].min(), co[:, 2].min()
px = (co[:, 0].max() - x_min) / RES
PAD = 14
W = RES + PAD * 2
H = int(math.ceil((co[:, 2].max() - z_min) / px)) + PAD * 2
y_mid = (co[:, 1].min() + co[:, 1].max()) / 2

# ---------------------------------------------------------------- 1. tapas
caps = {'front': [], 'back': []}
for p in me.polygons:
    if p.area < 1e-10 or abs(p.normal.y) < 0.35:
        continue  # pared original o cara degenerada: se descarta
    caps['front' if p.center.y < y_mid else 'back'].append(p)


def grow(m, r, erode=False):
    """Dilatación (o erosión) con un disco de radio r."""
    src = ~m if erode else m
    out = src.copy()
    for dy in range(-r, r + 1):
        w = int(math.sqrt(r * r - dy * dy))
        row = np.zeros_like(src)
        if dy > 0:
            row[dy:] = src[:H - dy]
        elif dy < 0:
            row[:dy] = src[-dy:]
        else:
            row[:] = src
        acc = row.copy()
        for dx in range(1, w + 1):
            acc[:, dx:] |= row[:, :-dx]
            acc[:, :-dx] |= row[:, dx:]
        out |= acc
    return ~out if erode else out


def gauss(sigma):
    g = np.exp(-0.5 * (np.arange(-3 * sigma, 3 * sigma + 1) / sigma) ** 2)
    return g / g.sum()


def smooth_closed(a, sigma):
    g = gauss(sigma)
    k = len(g) // 2
    ext = np.concatenate([a[-k:], a, a[:k]])
    return np.convolve(ext, g, 'valid')


def outline(polys):
    """Silueta suave de un conjunto de caras: contorno cerrado antihorario de N puntos (X, Z) y sus puntas."""
    mask = np.zeros((H, W), bool)
    U = (co[:, 0] - x_min) / px + PAD
    V = (co[:, 2] - z_min) / px + PAD
    for p in polys:
        vs = list(p.vertices)
        for i in range(1, len(vs) - 1):
            a, b, c = vs[0], vs[i], vs[i + 1]
            x0, x1 = int(min(U[a], U[b], U[c])), int(max(U[a], U[b], U[c])) + 1
            y0, y1 = int(min(V[a], V[b], V[c])), int(max(V[a], V[b], V[c])) + 1
            d = (V[b] - V[c]) * (U[a] - U[c]) + (U[c] - U[b]) * (V[a] - V[c])
            if abs(d) < 1e-9:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            l1 = ((V[b] - V[c]) * (gx - U[c]) + (U[c] - U[b]) * (gy - V[c])) / d
            l2 = ((V[c] - V[a]) * (gx - U[c]) + (U[a] - U[c]) * (gy - V[c])) / d
            mask[y0:y1 + 1, x0:x1 + 1] |= (l1 >= -1e-6) & (l2 >= -1e-6) & (l1 + l2 <= 1 + 1e-6)
    # Cierre y apertura: rellenan las muescas y quitan los dientes del contorno.
    R = 9
    mask = grow(grow(mask, R), R, erode=True)
    mask = grow(grow(mask, R, erode=True), R)

    # Contorno ordenado (seguimiento de borde de Moore).
    ys, xs = np.nonzero(mask)
    start = (int(ys[0]), int(xs[ys == ys[0]].min()))
    NB = [(0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)]
    path, cur, back = [start], start, 0
    while True:
        for i in range(8):
            k = (back + 1 + i) % 8
            ny, nx = cur[0] + NB[k][0], cur[1] + NB[k][1]
            if 0 <= ny < H and 0 <= nx < W and mask[ny, nx]:
                back = (k + 4) % 8
                cur = (ny, nx)
                break
        if cur == start:
            break
        path.append(cur)
    Q = np.array([(x + 0.5, y + 0.5) for y, x in path] + [(start[1] + 0.5, start[0] + 0.5)], float)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(Q, axis=0).T))])
    t = np.linspace(0, s[-1], N, endpoint=False)
    P = np.column_stack([np.interp(t, s, Q[:, 0]), np.interp(t, s, Q[:, 1])])
    if np.sum(P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1]) < 0:
        P = P[::-1].copy()  # antihorario
    # Puntas: giros bruscos medidos con una ventana ancha (los dientes pequeños no cuentan).
    B = np.column_stack([smooth_closed(P[:, 0], 5), smooth_closed(P[:, 1], 5)])
    K = 30
    d1 = B - np.roll(B, K, axis=0)
    d2 = np.roll(B, -K, axis=0) - B
    turn = np.abs(np.arctan2(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0], (d1 * d2).sum(1)))
    corners = [i for i in range(N) if turn[i] > math.radians(34) and turn[i] == turn[np.arange(i - K, i + K + 1) % N].max()]
    # Suavizado por tramos, con las puntas fijas.
    S = P.copy()
    SIG = 22
    g = gauss(SIG)
    for a, b in zip(corners, corners[1:] + [corners[0] + N]):
        idx = np.arange(a, b + 1) % N
        seg = P[idx]
        m = min(3 * SIG, len(seg) - 1)
        head = 2 * seg[0] - seg[m:0:-1]
        tail = 2 * seg[-1] - seg[-2:-m - 2:-1]
        if m < 3 * SIG:  # tramo corto: se completa repitiendo el extremo
            head = np.vstack([np.repeat(head[:1], 3 * SIG - m, 0), head])
            tail = np.vstack([tail, np.repeat(tail[-1:], 3 * SIG - m, 0)])
        ext = np.vstack([head, seg, tail])
        S[idx] = np.column_stack([np.convolve(ext[:, 0], g, 'valid'), np.convolve(ext[:, 1], g, 'valid')])
    S = np.column_stack([(S[:, 0] - PAD) * px + x_min, (S[:, 1] - PAD) * px + z_min])
    return S, corners


def nearest(points, S):
    idx = np.zeros(len(points), int)
    dist = np.zeros(len(points))
    for i in range(0, len(points), 1500):
        d = np.hypot(points[i:i + 1500, None, 0] - S[None, :, 0], points[i:i + 1500, None, 1] - S[None, :, 1])
        idx[i:i + 1500] = d.argmin(1)
        dist[i:i + 1500] = d.min(1)
    return idx, dist


# La C es una extrusión: frente y dorso comparten silueta, así que se usa una sola para ambos
# y las paredes quedan rectas entre ellos.
S, corners = outline(caps['front'] + caps['back'])
print('CORNERS', [(round(float(S[c, 0]), 4), round(float(S[c, 1]), 4)) for c in corners])
# Las caras empinadas que no están en el borde no son pared: son los pliegues del frente y del
# dorso, y se conservan.
kept = {p.index for ps in caps.values() for p in ps}
steep = [p for p in me.polygons if p.index not in kept and p.area >= 1e-10]
if steep:
    cen = np.array([(p.center.x, p.center.z) for p in steep])
    _, far = nearest(cen, S)
    folds = 0
    for p, d in zip(steep, far):
        if d > SNAP:
            caps['front' if p.center.y < y_mid else 'back'].append(p)
            folds += 1
    print('FOLDS kept', folds, 'of', len(steep))
depth = {}
for side, polys in caps.items():
    vids = np.array(sorted({v for p in polys for v in p.vertices}))
    idx, dist = nearest(co[vids][:, [0, 2]], S)
    snap = dist < SNAP
    # Profundidad (Y) del borde a lo largo del contorno: la de los vértices que se liman.
    y = np.full(N, np.nan)
    for k, v in zip(idx[snap], vids[snap]):
        cur = y[k]
        yv = co[v, 1]
        # En el frente manda lo más saliente; en el dorso, lo más hundido.
        y[k] = yv if np.isnan(cur) else (min(cur, yv) if side == 'front' else max(cur, yv))
    known = np.nonzero(~np.isnan(y))[0]
    y = np.interp(np.arange(N), np.concatenate([known - N, known, known + N]), np.tile(y[known], 3))
    y = smooth_closed(y, 6)
    co[vids[snap], 0] = S[idx[snap], 0]
    co[vids[snap], 2] = S[idx[snap], 1]
    co[vids[snap], 1] = y[idx[snap]]
    depth[side] = y
    print('CAP', side, 'faces', len(polys), 'limados', int(snap.sum()), 'de', len(vids))

# ---------------------------------------------------------------- 2. malla nueva: tapas + paredes
verts = [tuple(v) for v in co]
faces, normals = [], []
for side in ('front', 'back'):
    for p in caps[side]:
        faces.append(list(p.vertices))
        normals.extend(tuple(loop_n[li]) for li in p.loop_indices)

Sf, yf, cf = S, depth['front'], corners
yb = depth['back']
base = len(verts)
for k in range(N):
    verts.append((S[k, 0], yf[k], S[k, 1]))
for k in range(N):
    verts.append((S[k, 0], yb[k], S[k, 1]))
tan = np.roll(Sf, -1, axis=0) - np.roll(Sf, 1, axis=0)
tan /= np.hypot(tan[:, 0], tan[:, 1])[:, None]
out = np.column_stack([tan[:, 1], -tan[:, 0]])  # hacia fuera de la C (contorno antihorario)
corner_set = set()
for c in cf:
    corner_set.update(((c + d) % N) for d in range(-2, 3))
for k in range(N):
    k1 = (k + 1) % N
    quad = [base + k, base + N + k, base + N + k1, base + k1]
    order = (k, k, k1, k1)
    # La cara debe mirar hacia fuera de la C: si su giro dice lo contrario, se invierte.
    p0, p1, p3 = (np.array(verts[i]) for i in (quad[0], quad[1], quad[3]))
    gn = np.cross(p1 - p0, p3 - p0)
    if gn[0] * out[k, 0] + gn[2] * out[k, 1] < 0:
        quad = quad[::-1]
        order = order[::-1]
    faces.append(quad)
    for kk in order:
        # En una punta, cada cara toma la normal de su tramo, no la media: la arista queda viva.
        m = kk
        if kk in corner_set:
            m = (k - 3) % N if k1 in corner_set and kk == k1 and k not in corner_set else kk
            if k in corner_set and k1 in corner_set:
                mid = min(cf, key=lambda c: min((kk - c) % N, (c - kk) % N))
                m = (mid - 4) % N if ((k - mid + N // 2) % N - N // 2) < 0 else (mid + 4) % N
            elif kk == k and k in corner_set:
                m = (k1 + 3) % N
        normals.append((out[m, 0], 0.0, out[m, 1]))

new = bpy.data.meshes.new('Cloak_C_limada')
new.from_pydata(verts, [], faces)
for p in new.polygons:
    p.use_smooth = True
new.normals_split_custom_set(normals)
for m in ob.data.materials:
    new.materials.append(m)
new.transform(ob.matrix_world.inverted())
ob.modifiers.clear()  # su efecto ya está en la malla
ob.data = new
print('MESH verts', len(new.vertices), 'faces', len(new.polygons), 'walls', N)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'cloak_logo_limado.blend'))

if PREVIEW:
    sc = bpy.context.scene
    for o in bpy.data.objects:
        o.hide_render = o is not ob
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'SINGLE'
    sc.display.shading.single_color = (0.75, 0.3, 0.8)
    sc.display.shading.show_specular_highlight = True
    sc.display.shading.show_backface_culling = False
    sc.render.resolution_x, sc.render.resolution_y = 900, 760
    cam = bpy.data.objects.new('pv', bpy.data.cameras.new('pv'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 85
    cam.data.clip_start = 0.01
    ctr = sum((ob.matrix_world @ Vector(c) for c in ob.bound_box), Vector()) / 8
    for name, d in (('front', (0, -1, 0)), ('inner', (0.75, -1, 0.1)), ('outer', (-0.9, -1, 0.15)), ('top', (-0.3, -1, 0.8))):
        d = Vector(d).normalized()
        cam.location = ctr + d * 0.55
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(PREVIEW, 'limado_' + name + '.png')
        bpy.ops.render.render(write_still=True)
