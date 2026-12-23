# Exporta el logo para la web desde blender/cloak_logo_limado.blend: la copia del logo de la guía
# de marca (cloak_logo_robusto.blend) con los cantos de la C limados por blender/file_logo.py.
# La C y los textos «cLoak» y «STUDIOS» salen con su geometría y sus normales tal cual están ahí. Solo se normaliza la escala: la C queda centrada en el
# origen con 2 unidades de alto, y los textos conservan su posición respecto a ella.
# Salida: blender/out/web/c-symbol.glb (la C) y blender/out/web/wordmark.glb (los textos).
# Uso: blender -b blender/cloak_logo_limado.blend --python blender/export_logo.py
import bpy, os, sys
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
PREVIEW = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None


def bbox(o):
    dg = bpy.context.evaluated_depsgraph_get()
    e = o.evaluated_get(dg)
    pts = [e.matrix_world @ v.co for v in e.to_mesh().vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


src_lo, src_hi = bbox(bpy.data.objects['Cloak_C'])  # la C original del logo
# Caja de destino de la C: centrada en el origen, 2 unidades de alto.
dst_lo, dst_hi = Vector((0, 0, -1.0)), Vector((0, 0, 1.0))
k = (dst_hi.z - dst_lo.z) / (src_hi.z - src_lo.z)
src_c, dst_c = (src_lo + src_hi) / 2, (dst_lo + dst_hi) / 2
M = Matrix.Translation(dst_c) @ Matrix.Scale(k, 4) @ Matrix.Translation(-src_c)
print('SCALE', k, 'C', [round(v, 3) for v in (*dst_lo, *dst_hi)])

out = []
for name, new in (('Cloak_C', 'Logo_C'), ('Texto_cLoak', 'Word_cLoak'), ('Texto_STUDIOS', 'Word_Studios')):
    o = bpy.data.objects[name]
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    me.transform(M @ o.matrix_world)
    n = bpy.data.objects.new(new, me)
    bpy.context.scene.collection.objects.link(n)
    out.append(n)
    lo, hi = bbox(n)
    print('PART', new, 'verts', len(me.vertices), [round(v, 4) for v in (*lo, *hi)])


def export(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(HERE, 'out', 'web', name), export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True, export_materials='EXPORT', export_animations=False,
    )


export(out[:1], 'c-symbol.glb')
export(out[1:], 'wordmark.glb')

if PREVIEW:
    sc = bpy.context.scene
    keep = set(out)
    for o in bpy.data.objects:
        o.hide_render = o not in keep
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'
    sc.render.resolution_x, sc.render.resolution_y = 1400, 600
    cam = bpy.data.objects.new('pv', bpy.data.cameras.new('pv'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 85
    d = Vector((0.25, -1, 0.12)).normalized()
    cam.location = Vector((1.4, 0, 0)) + d * 22
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(PREVIEW, 'wordmark.png')
    bpy.ops.render.render(write_still=True)
