# Modela el portátil y el smartphone del carrusel de servicios y los exporta a GLB.
# Uso (desde la raíz del proyecto, tras `node tools/keys.mjs`):
#   blender -b --factory-startup --python blender/build_devices.py [-- --preview carpeta]
# Salida: blender/out/web/laptop.glb, blender/out/web/phone.glb y blender/devices.blend.
# Unidades: portátil 1 u = 10 cm; móvil 1 u = 7 cm. Sin marcas ni logotipos de terceros.
import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out', 'web')
PREVIEW = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection

# ---------------------------------------------------------------- materiales
MATS = {}


def mat(name, color, metal, rough, **extra):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    for k, v in extra.items():
        b.inputs[k].default_value = v
    m.diffuse_color = (*color, 1)
    m.metallic = metal
    m.roughness = rough
    MATS[name] = m
    return m


def srgb(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


mat('Dev_Alu', srgb(0xC9CBD0), 1.0, 0.36)  # aluminio anodizado
mat('Dev_Titan', srgb(0x8F8B85), 1.0, 0.30)  # marco de titanio cepillado
mat('Dev_Ring', srgb(0xB8B5AF), 1.0, 0.16)  # aros pulidos de las cámaras
mat('Dev_Black', srgb(0x0A0A0C), 0.0, 0.55)  # plástico negro: bisagra, pozo del teclado
mat('Dev_Key', srgb(0x121214), 0.0, 0.62)  # laterales de tecla
mat('Dev_Bezel', srgb(0x020203), 0.0, 0.10)  # marco negro bajo el cristal
mat('Dev_Pad', srgb(0xBFC1C6), 0.6, 0.22)  # panel táctil de vidrio
mat('Dev_Rubber', srgb(0x18181A), 0.0, 0.85)
mat('Dev_Port', srgb(0x050506), 0.2, 0.45)
mat('Dev_Back', srgb(0x2B2C30), 0.0, 0.42)  # vidrio mate trasero
mat('Dev_Island', srgb(0x2B2C30), 0.0, 0.14)  # isla de cámaras, vidrio brillante
mat('Dev_Lens', srgb(0x04050A), 0.0, 0.04, **{'Coat Weight': 1.0})
mat('Dev_LensCore', srgb(0x1A2A55), 0.9, 0.12)
mat('Dev_Flash', srgb(0xF2E6C4), 0.0, 0.5)
mat('Dev_Logo', srgb(0xF2F3F5), 1.0, 0.34)  # la C de cLoak, en metal satinado claro
mat('Dev_Screen', (0, 0, 0), 0.0, 0.2)  # se sustituye en la web por el material de pantalla
mat('Dev_Glass', (0, 0, 0), 0.0, 0.05)  # reflejo del cristal, aditivo en la web

# Tapas de tecla: leyendas en la textura, que también hace de retroiluminación.
kt = mat('Dev_KeyTop', srgb(0x121214), 0.0, 0.58)
img = bpy.data.images.load(os.path.join(HERE, 'keys.png'))
nt = kt.node_tree
tex = nt.nodes.new('ShaderNodeTexImage')
tex.image = img
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(tex.outputs['Color'], bsdf.inputs['Emission Color'])
bsdf.inputs['Emission Strength'].default_value = 1.0


# ---------------------------------------------------------------- geometría
def rrect(w, d, r, seg=10, cx=0.0, cy=0.0):
    """Contorno de rectángulo redondeado, antihorario."""
    r = min(r, w / 2 - 1e-5, d / 2 - 1e-5)
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ox, oy = sx * (w / 2 - r), sy * (d / 2 - r)
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + ox + r * math.cos(a), cy + oy + r * math.sin(a)))
    return pts


def circle(r, seg=32, cx=0.0, cy=0.0):
    return [(cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]


def logo_c(height, seg=28):
    """Contorno de la C del logo cLoak (antihorario), centrado, con el alto dado."""
    k = height / 2
    pts = []
    for i in range(seg + 1):  # arco exterior: de arriba a abajo por la izquierda
        a = math.radians(90 + 180 * i / seg)
        pts.append((-0.2 + 0.99 * math.cos(a), 0.02 + 0.93 * math.sin(a)))
    pts += [(0.91, -0.90), (0.66, -0.40)]  # brazo inferior, con su corte en diagonal
    for i in range(seg + 1):  # arco interior: de abajo a arriba por la izquierda
        a = math.radians(270 - 180 * i / seg)
        pts.append((-0.15 + 0.425 * math.cos(a), 0.025 + 0.425 * math.sin(a)))
    pts += [(0.78, 0.45), (0.98, 0.90)]  # brazo superior
    return [((x - 0.0) * k, y * k) for x, y in pts]


class Part:
    """Malla en construcción. Las piezas se modelan en planta (XY) y se extruyen en Z;
    `m` las lleva a su sitio."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.slots = []

    def slot(self, mname):
        if mname not in self.slots:
            self.slots.append(mname)
        return self.slots.index(mname)

    def prism(self, pts, z0, z1, mname, m=None, top=None, bottom=True, bevel_top=0.0, bevel_bottom=0.0, seg=3, uv_box=None, cap_top=True):
        """Prisma de contorno `pts`. `top`: material de la tapa. `uv_box`=(x0,y0,x1,y1) mapea la tapa en planta."""
        bm = bmesh.new()
        lo = [bm.verts.new((x, y, z0)) for x, y in pts]
        hi = [bm.verts.new((x, y, z1)) for x, y in pts]
        n = len(pts)
        for i in range(n):
            bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
        ftop = bm.faces.new(hi) if cap_top else None
        fbot = bm.faces.new(lo[::-1]) if bottom else None
        bm.normal_update()
        for which, width in ((ftop, bevel_top), (fbot, bevel_bottom)):
            if which and width > 0:
                bmesh.ops.bevel(bm, geom=list(which.edges), offset=width, segments=seg, profile=0.5, affect='EDGES')
        bm.normal_update()
        side = self.slot(mname)
        cap = self.slot(top) if top else side
        uvl = bm.loops.layers.uv.new('UVMap')
        for f in bm.faces:
            is_cap = f.normal.z > 0.999 and abs(f.calc_center_median().z - z1) < 1e-6
            f.material_index = cap if is_cap else side
            f.smooth = True
            if is_cap and uv_box:
                x0, y0, x1, y1 = uv_box
                for l in f.loops:
                    l[uvl].uv = ((l.vert.co.x - x0) / (x1 - x0), (l.vert.co.y - y0) / (y1 - y0))
        if m is not None:
            bm.transform(m)
        self._merge(bm)

    def plate(self, pts, z, mname, m=None, uv_box=None, flip=False):
        """Cara plana en z. `flip` la orienta hacia -Z."""
        bm = bmesh.new()
        vs = [bm.verts.new((x, y, z)) for x, y in pts]
        f = bm.faces.new(vs[::-1] if flip else vs)
        f.material_index = self.slot(mname)
        uvl = bm.loops.layers.uv.new('UVMap')
        if uv_box:
            x0, y0, x1, y1 = uv_box
            for l in f.loops:
                l[uvl].uv = ((l.vert.co.x - x0) / (x1 - x0), (l.vert.co.y - y0) / (y1 - y0))
        if m is not None:
            bm.transform(m)
        self._merge(bm)

    def _merge(self, other):
        tmp = bpy.data.meshes.new('tmp')
        other.to_mesh(tmp)
        other.free()
        self.bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)

    def build(self, parent=None, boolean=None):
        me = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for s in self.slots:
            me.materials.append(MATS[s])
        ob = bpy.data.objects.new(self.name, me)
        col.objects.link(ob)
        if boolean:
            for cutter in boolean:
                mod = ob.modifiers.new('cut', 'BOOLEAN')
                mod.operation = 'DIFFERENCE'
                mod.solver = 'EXACT'
                mod.object = cutter
            dg = bpy.context.evaluated_depsgraph_get()
            new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            ob.modifiers.clear()
            ob.data = new
            bpy.data.meshes.remove(me)
            me = new
            for cutter in boolean:
                bpy.data.objects.remove(cutter)
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
        if parent:
            ob.parent = parent
        return ob


def empty(name, parent=None, loc=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    ob = bpy.data.objects.new(name, me)
    ob.location = loc
    col.objects.link(ob)
    if parent:
        ob.parent = parent
    return ob


def cutter(name, pts, z0, z1):
    p = Part(name)
    p.prism(pts, z0, z1, 'Dev_Black')
    ob = p.build()
    ob.hide_render = True
    return ob


# ================================================================== PORTÁTIL
W, D = 3.126, 2.15  # 14": 312,6 × 215 mm
FOOT = 0.012
BZ0, BZ1 = FOOT, FOOT + 0.105  # base
LZ0, LZ1 = BZ1 + 0.004, BZ1 + 0.046  # tapa cerrada
HY, HZ = D / 2 - 0.05, BZ1 - 0.012  # eje de la bisagra
WELL = 0.012  # hundido del teclado

keys = json.load(open(os.path.join(HERE, 'keys.json')))
PITCH = 0.19
KW, KD = keys['u'] * PITCH, keys['v'] * PITCH
KY1 = D / 2 - 0.215  # borde trasero del teclado
KX0, KY0 = -KW / 2, KY1 - KD
PAD_W, PAD_D = 1.32, 0.80
PAD_Y = KY0 - 0.075 - PAD_D / 2

laptop = empty('Laptop')

# --- base con el pozo del teclado, el hueco del panel táctil, la muesca y el corte de la bisagra
base = Part('Laptop_Base')
base.prism(rrect(W, D, 0.12, 12), BZ0, BZ1, 'Dev_Alu', bevel_top=0.006, bevel_bottom=0.036, seg=5)
cuts = [
    cutter('c_well', rrect(KW + 0.05, KD + 0.05, 0.035, 6, 0, KY0 + KD / 2), BZ1 - WELL, BZ1 + 0.1),
    cutter('c_pad', rrect(PAD_W + 0.008, PAD_D + 0.008, 0.034, 6, 0, PAD_Y), BZ1 - 0.006, BZ1 + 0.1),
    cutter('c_notch', rrect(0.52, 0.09, 0.044, 8, 0, -D / 2), BZ1 - 0.016, BZ1 + 0.1),
    cutter('c_hinge', rrect(2.72, 0.24, 0.02, 4, 0, HY - 0.062 + 0.12), -1, 1),
]
base_ob = base.build(laptop, boolean=cuts)

# --- cubierta: fondo del pozo, teclas, panel táctil, patas, puertos
deck = Part('Laptop_Deck')
deck.plate(rrect(KW + 0.05, KD + 0.05, 0.035, 6, 0, KY0 + KD / 2), BZ1 - WELL + 0.0006, 'Dev_Black')
GAP = 0.022
for k in keys['keys']:
    w, d = k['w'] * PITCH - GAP, k['h'] * PITCH - GAP
    cx = KX0 + (k['x'] + k['w'] / 2) * PITCH
    cy = KY1 - (k['y'] + k['h'] / 2) * PITCH
    deck.prism(
        rrect(w, d, 0.02, 4, cx, cy), BZ1 - WELL, BZ1 - 0.0015, 'Dev_Key', top='Dev_KeyTop',
        bottom=False, bevel_top=0.0045, seg=2, uv_box=(KX0, KY0, KX0 + KW, KY1),
    )
deck.prism(rrect(PAD_W, PAD_D, 0.03, 6, 0, PAD_Y), BZ1 - 0.006, BZ1 - 0.0006, 'Dev_Pad', bottom=False, bevel_top=0.0012, seg=1)
for sx in (-1, 1):
    for sy in (-1, 1):
        deck.prism(circle(0.075, 28, sx * (W / 2 - 0.3), sy * (D / 2 - 0.26)), 0, BZ0 + 0.004, 'Dev_Rubber', bevel_bottom=0.006, seg=2)


def side_port(part, sx, y, w, h, r, z=BZ0 + 0.062, mname='Dev_Port'):
    """Puerto en un lateral: placa negra apenas saliente del canto."""
    m = Matrix.Translation((sx * (W / 2 - 0.004), y, z)) @ Matrix.Rotation(sx * math.pi / 2, 4, 'Y') @ Matrix.Rotation(math.pi / 2, 4, 'Z')
    part.prism(rrect(w, h, r, 6), 0, 0.0046, mname, m=m, bottom=False)


side_port(deck, -1, 0.72, 0.17, 0.034, 0.017)  # carga
side_port(deck, -1, 0.47, 0.09, 0.028, 0.014)  # USB-C
side_port(deck, -1, 0.32, 0.09, 0.028, 0.014)  # USB-C
side_port(deck, -1, 0.14, 0.036, 0.036, 0.018)  # auriculares
side_port(deck, 1, 0.70, 0.24, 0.022, 0.004)  # tarjeta
side_port(deck, 1, 0.42, 0.09, 0.028, 0.014)  # USB-C
side_port(deck, 1, 0.20, 0.15, 0.048, 0.008)  # HDMI
deck.build(laptop)

# --- tapa: pivota en la bisagra. Se modela cerrada, en coordenadas de mundo, y se reancla.
lid = empty('Laptop_Lid', laptop, (0, HY, HZ))
TO_LID = Matrix.Translation((0, -HY, -HZ))

shell = Part('Laptop_LidShell')
shell.prism(rrect(W, D, 0.12, 12), LZ0, LZ1, 'Dev_Alu', bevel_top=0.02, bevel_bottom=0.004, seg=4)
# Barril de la bisagra, solidario con la tapa.
shell.prism(circle(0.05, 28), -1.3, 1.3, 'Dev_Black', m=Matrix.Translation((0, HY, HZ)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'), bevel_top=0.008, bevel_bottom=0.008, seg=2)
# La C de cLoak en la tapa: se lee derecha con el portátil abierto, visto por detrás.
shell.prism(logo_c(0.62), LZ1 - 0.001, LZ1 + 0.0016, 'Dev_Logo', m=Matrix.Rotation(math.pi, 4, 'Z'), bottom=False)
shell.bm.transform(TO_LID)
shell.build(lid)

SW, SH = 2.98, 2.98 * 10 / 16  # pantalla 16:10
S_TOP = -D / 2 + 0.085  # el borde delantero de la tapa cerrada es la parte alta de la pantalla
SCY = S_TOP + SH / 2
inner = Part('Laptop_Bezel')
inner.plate(rrect(W - 0.03, D - 0.03, 0.105, 12), LZ0 - 0.0006, 'Dev_Bezel', flip=True)
inner.plate(circle(0.014, 24, 0, -D / 2 + 0.043), LZ0 - 0.0010, 'Dev_Ring', flip=True)
inner.plate(circle(0.009, 24, 0, -D / 2 + 0.043), LZ0 - 0.0013, 'Dev_Lens', flip=True)
inner.bm.transform(TO_LID)
inner.build(lid)

scr = Part('Laptop_Screen')
# v = 1 en la parte alta de la imagen (borde delantero de la tapa cerrada).
scr.plate(rrect(SW, SH, 0.03, 6, 0, SCY), LZ0 - 0.0012, 'Dev_Screen', flip=True, uv_box=(-SW / 2, SCY + SH / 2, SW / 2, SCY - SH / 2))
scr.bm.transform(TO_LID)
scr.build(lid)

glass = Part('Laptop_Glass')
glass.plate(rrect(W - 0.03, D - 0.03, 0.105, 12), LZ0 - 0.0020, 'Dev_Glass', flip=True)
glass.bm.transform(TO_LID)
glass.build(lid)

# ================================================================== MÓVIL
PW, PH, PT = 0.985, 2.085, 0.112
phone = empty('Phone')
phone.location = (6, 0, 0)  # apartado del portátil en el .blend; se exporta centrado
# En planta: X ancho, Y alto. FRONT lleva +Z a -Y (pantalla hacia la cámara); BACK lo lleva a +Y.
FRONT = Matrix.Rotation(math.pi / 2, 4, 'X')
BACK = Matrix.Rotation(-math.pi / 2, 4, 'X') @ Matrix.Rotation(math.pi, 4, 'Z')

body = Part('Phone_Body')
body.prism(rrect(PW, PH, 0.165, 14), -PT / 2, PT / 2, 'Dev_Titan', m=FRONT, bevel_top=0.014, bevel_bottom=0.014, seg=4)
for sx, y, ln in ((1, 0.36, 0.26), (-1, 0.66, 0.085), (-1, 0.42, 0.16), (-1, 0.20, 0.16)):
    m = Matrix.Translation((sx * (PW / 2 - 0.004), 0, y)) @ Matrix.Rotation(sx * math.pi / 2, 4, 'Y') @ Matrix.Rotation(math.pi / 2, 4, 'Z')
    body.prism(rrect(0.036, ln, 0.017, 6), 0, 0.016, 'Dev_Titan', m=m, bottom=False, bevel_top=0.005, seg=2)
# Líneas de antena.
for sx in (-1, 1):
    for z in (0.80, -0.80):
        m = Matrix.Translation((sx * (PW / 2 - 0.004), 0, z)) @ Matrix.Rotation(sx * math.pi / 2, 4, 'Y') @ Matrix.Rotation(math.pi / 2, 4, 'Z')
        body.prism(rrect(PT - 0.03, 0.014, 0.002, 2), 0, 0.0043, 'Dev_Port', m=m, bottom=False)
# Canto inferior: USB-C y altavoces.
DOWN = Matrix.Translation((0, 0, -PH / 2 + 0.004)) @ Matrix.Rotation(math.pi, 4, 'X')
body.prism(rrect(0.115, 0.036, 0.018, 6), 0, 0.0046, 'Dev_Port', m=DOWN, bottom=False)
for sx in (-1, 1):
    for i in range(5):
        body.prism(circle(0.0105, 12, sx * (0.14 + i * 0.038), 0), 0, 0.0046, 'Dev_Port', m=DOWN, bottom=False)
body.build(phone)

FZ = PT / 2
PSW = 0.93
PSH = PSW * 1177 / 540  # las capturas de móvil son 540 × 1177
front = Part('Phone_Front')
front.plate(rrect(PW - 0.03, PH - 0.03, 0.15, 14), FZ + 0.0006, 'Dev_Bezel', m=FRONT)
front.plate(circle(0.024, 24, 0, PSH / 2 - 0.062), FZ + 0.0016, 'Dev_Lens', m=FRONT)
front.build(phone)

pscr = Part('Phone_Screen')
pscr.plate(rrect(PSW, PSH, 0.128, 12), FZ + 0.0011, 'Dev_Screen', m=FRONT, uv_box=(-PSW / 2, -PSH / 2, PSW / 2, PSH / 2))
pscr.build(phone)

pglass = Part('Phone_Glass')
pglass.plate(rrect(PW - 0.03, PH - 0.03, 0.15, 14), FZ + 0.0022, 'Dev_Glass', m=FRONT)
pglass.build(phone)

back = Part('Phone_Back')
back.plate(rrect(PW - 0.03, PH - 0.03, 0.15, 14), FZ + 0.0006, 'Dev_Back', m=BACK)
IS, IX, IY = 0.47, -(PW / 2 - 0.075 - 0.235), PH / 2 - 0.075 - 0.235  # isla, arriba a la izquierda vista por detrás
back.prism(rrect(IS, IS, 0.13, 10, IX, IY), FZ, FZ + 0.016, 'Dev_Island', m=BACK, bottom=False, bevel_top=0.007, seg=3)
LENS = ((IX - 0.105, IY + 0.105), (IX - 0.105, IY - 0.105), (IX + 0.105, IY))
for lx, ly in LENS:
    back.prism(circle(0.094, 40, lx, ly), FZ + 0.016, FZ + 0.036, 'Dev_Ring', m=BACK, bottom=False, bevel_top=0.006, seg=3)
    back.plate(circle(0.074, 40, lx, ly), FZ + 0.0364, 'Dev_Lens', m=BACK)
    back.plate(circle(0.034, 32, lx, ly), FZ + 0.0368, 'Dev_LensCore', m=BACK)
    back.plate(circle(0.016, 24, lx, ly), FZ + 0.0372, 'Dev_Lens', m=BACK)
back.plate(circle(0.034, 24, IX + 0.115, IY + 0.125), FZ + 0.0164, 'Dev_Flash', m=BACK)
back.plate(circle(0.010, 16, IX + 0.115, IY - 0.135), FZ + 0.0164, 'Dev_Port', m=BACK)
# La C de cLoak, centrada en la trasera.
back.prism(logo_c(0.4), FZ, FZ + 0.0022, 'Dev_Logo', m=BACK @ Matrix.Translation((0, -0.08, 0)), bottom=False)
back.build(phone)


# ---------------------------------------------------------------- exportación
def export(root, path):
    saved = root.location.copy()
    root.location = (0, 0, 0)
    bpy.ops.object.select_all(action='DESELECT')
    stack = [root]
    while stack:
        o = stack.pop()
        o.select_set(True)
        stack.extend(o.children)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_image_format='WEBP', export_image_quality=82, export_animations=False, export_cameras=False, export_lights=False,
    )
    root.location = saved
    faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.select_get() and o.type == 'MESH')
    print(f'EXPORT {os.path.basename(path)} caras={faces}')


os.makedirs(OUT, exist_ok=True)
export(laptop, os.path.join(OUT, 'laptop.glb'))
export(phone, os.path.join(OUT, 'phone.glb'))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'devices.blend'))

# ---------------------------------------------------------------- vistas de control
if PREVIEW:
    lid.rotation_euler.x = math.radians(-108)  # abierto
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sh.show_specular_highlight = True
    scene.render.resolution_x, scene.render.resolution_y = 1000, 760
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    col.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 70

    def shot(name, target, direction, dist, show):
        for o in bpy.data.objects:
            if o.type == 'MESH':
                top = o
                while top.parent:
                    top = top.parent
                o.hide_render = top is not show
        d = Vector(direction).normalized()
        cam.location = Vector(target) + d * dist
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEW, name + '.png')
        bpy.ops.render.render(write_still=True)

    shot('laptop_front', (0, 0.2, 0.8), (0.45, -1, 0.5), 9, laptop)
    shot('laptop_keys', (0, -0.2, 0.1), (0.1, -0.6, 1), 5.2, laptop)
    shot('laptop_back', (0, 0.4, 0.8), (-0.6, 1, 0.4), 9, laptop)
    shot('laptop_side', (-1.4, 0.4, 0.1), (-1, -0.25, 0.25), 3.2, laptop)
    shot('phone_front', (6, 0, 0), (0.4, -1, 0.1), 6.5, phone)
    shot('phone_back', (6, 0, 0), (-0.5, 1, 0.15), 6.5, phone)
    shot('phone_cam', (6.25, 0, 0.75), (-0.5, 1, 0.3), 2.4, phone)
