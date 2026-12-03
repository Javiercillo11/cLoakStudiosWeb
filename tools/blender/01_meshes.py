# Espiral · Blender · paso 1: mallas de la montaña a partir de los mapas de alturas de 16 bits.
# Se envía por el MCP de Blender (modo seguro: solo bpy/bmesh/mathutils). NO usar read_factory_settings:
# desactiva el add-on del MCP. La escena se limpia borrando datablocks.
#
#   Hero_High   rejilla 1536² sobre la zona central (10 km), desplazada con hero_4096.png
#   Hero_LOD0/1/2   ≈400.000 / 120.000 / 30.000 triángulos (Decimate · Collapse)
#   Around      24 km a 1024² con el centro recortado (solapa 200 m bajo la zona central), ≈90.000 triángulos
#
# Ejes: X = este, Y = norte, Z = arriba. El exportador glTF los convierte a x = este, y = arriba, z = sur.
import bpy

BASE = "\\\\wsl.localhost\\Ubuntu\\home\\javiersanchez\\projects\\cLoakStudiosWeb-espiral\\assets-src\\"
MAX_H = 3200.0


def clean_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.textures, bpy.data.images, bpy.data.curves, bpy.data.cameras, bpy.data.lights):
        for item in list(coll):
            if item.users == 0:
                coll.remove(item)


def height_mesh(name, png, span, segs):
    img = bpy.data.images.load(BASE + "terrain\\" + png)
    img.colorspace_settings.name = 'Non-Color'
    tex = bpy.data.textures.new(name + "_h", type='IMAGE')
    tex.image = img
    tex.extension = 'EXTEND'
    tex.use_interpolation = True
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=segs, y_subdivisions=segs, size=span, calc_uvs=True, location=(0, 0, 0))
    ob = bpy.context.active_object
    ob.name = name
    mod = ob.modifiers.new("Displace", 'DISPLACE')
    mod.texture = tex
    mod.texture_coords = 'UV'
    mod.direction = 'Z'
    mod.mid_level = 0.0
    mod.strength = MAX_H
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return ob


def lod(src, name, tris):
    bpy.ops.object.select_all(action='DESELECT')
    src.select_set(True)
    bpy.context.view_layer.objects.active = src
    bpy.ops.object.duplicate()
    ob = bpy.context.active_object
    ob.name = name
    total = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    mod = ob.modifiers.new("Decimate", 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = min(1.0, tris / total)
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    print(name, "triángulos", sum(len(p.vertices) - 2 for p in ob.data.polygons))
    return ob


def run():
    """Construye las mallas y guarda el archivo. Sirve para contrastar los LOD de Blender con los RTIN de tools/terrain/mesh.mjs."""
    clean_scene()
    hero = height_mesh("Hero_High", "hero_4096.png", 10000.0, 1536)
    for name, tris in (("Hero_LOD0", 400000), ("Hero_LOD1", 120000), ("Hero_LOD2", 30000)):
        lod(hero, name, tris)
    around = height_mesh("Around_High", "height_2048.png", 24000.0, 1024)
    lod(around, "Around", 90000)
    bpy.ops.wm.save_as_mainfile(filepath=BASE + "blender\\espiral_montana.blend")
    print("guardado")


# El MCP ejecuta el archivo entero: descomentar para lanzar.
# run()
