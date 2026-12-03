# Espiral · Blender · paso 2: curva de la espiral, cámara animada, validación y exportación a glTF.
# PENDIENTE DE EJECUTAR: se escribió con el MCP de Blender desconectado; revisar la primera vez que se lance.
#
# Entrada: assets-src/camera/spiral-path.json, exportado desde la web con el panel #debug
#          («Exportar trayectoria»): 2.161 muestras [x, y, z, tx, ty, tz] en metros, ejes x este, y arriba, z sur.
# Salida:  una curva «Espiral» editable a mano, una cámara animada a 24 fps durante 90 s (un fotograma por muestra),
#          un informe de distancia mínima a la roca y assets-src/camera/spiral.glb con la animación.
#
# Modo seguro del MCP: solo bpy, bmesh, mathutils y json; nada de os, getattr dinámico ni read_factory_settings.
import json

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BASE = "\\\\wsl.localhost\\Ubuntu\\home\\javiersanchez\\projects\\cLoakStudiosWeb-espiral\\assets-src\\"


def to_blender(x, y, z):
    """Web (x este, y arriba, z sur) → Blender (X este, Y norte, Z arriba)."""
    return Vector((x, -z, y))


def load_path():
    text = bpy.data.texts.load(BASE + "camera\\spiral-path.json")
    data = json.loads(text.as_string())
    bpy.data.texts.remove(text)
    return data


def build(data):
    samples = data["samples"]
    # curva editable: un punto cada 12 muestras (los miradores se ajustan a mano sobre ella)
    curve = bpy.data.curves.new("Espiral", 'CURVE')
    curve.dimensions = '3D'
    spline = curve.splines.new('NURBS')
    pts = samples[::12]
    spline.points.add(len(pts) - 1)
    for p, s in zip(spline.points, pts):
        v = to_blender(s[0], s[1], s[2])
        p.co = (v.x, v.y, v.z, 1.0)
    spline.use_endpoint_u = True
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("Espiral", curve))

    cam_data = bpy.data.cameras.new("Camara")
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.angle_y = data["fov"] * 3.14159265 / 180.0
    cam_data.clip_start = 2.0
    cam_data.clip_end = 90000.0
    cam = bpy.data.objects.new("Camara", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.rotation_mode = 'QUATERNION'
    scene = bpy.context.scene
    scene.render.fps = data["fps"]
    scene.frame_start = 0
    scene.frame_end = len(samples) - 1
    scene.camera = cam
    for f, s in enumerate(samples):
        pos = to_blender(s[0], s[1], s[2])
        target = to_blender(s[3], s[4], s[5])
        cam.location = pos
        cam.rotation_quaternion = (target - pos).to_track_quat('-Z', 'Y')
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_quaternion", frame=f)
    return cam


def validate(data, mesh_name="Hero_LOD0"):
    """Distancia mínima cámara-roca en todo el recorrido (árbol BVH sobre la malla)."""
    ob = bpy.data.objects[mesh_name]
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(ob, deps)
    worst = (1e9, 0)
    for f, s in enumerate(data["samples"]):
        hit = bvh.find_nearest(ob.matrix_world.inverted() @ to_blender(s[0], s[1], s[2]))
        if hit[3] is not None and hit[3] < worst[0]:
            worst = (hit[3], f)
    print("distancia mínima a la roca: %.1f m en el fotograma %d (p = %.3f)" % (worst[0], worst[1], worst[1] / (len(data["samples"]) - 1)))
    return worst


def export(cam):
    bpy.ops.object.select_all(action='DESELECT')
    cam.select_set(True)
    bpy.ops.export_scene.gltf(filepath=BASE + "camera\\spiral.glb", use_selection=True, export_cameras=True, export_animations=True, export_yup=True)


def run():
    data = load_path()
    cam = build(data)
    validate(data)
    export(cam)
    bpy.ops.wm.save_mainfile()


# run()
