# Opens an AR asset (GLB or USDZ) in headless Blender, prints its size, up axis and materials, and renders a still with a 1.8 m
# cube beside it (proof of scale: the cube stands for a person's height, the engine is 4.483 m long).
#   blender -b --factory-startup --python scripts/model/ar-check.py -- <asset.glb|asset.usdz> <out.png> [cube edge in m, default 1.8]
import sys, math
import bpy
from mathutils import Vector

_a = sys.argv[sys.argv.index('--') + 1:]
src, out = _a[0], _a[1]
CUBE = float(_a[2]) if len(_a) > 2 else 1.8  # reference cube edge in metres (0.18 for the tabletop model)
bpy.ops.wm.read_factory_settings(use_empty=True)
if src.lower().endswith('.glb'):
    bpy.ops.import_scene.gltf(filepath=src)
else:
    bpy.ops.wm.usd_import(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
tris = 0
for o in meshes:
    tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    for v in o.bound_box:
        w = o.matrix_world @ Vector(v)
        lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
size = hi - lo
# Blender is Z up: x = engine length, y = width, z = height
print('CHECK file', src)
print('CHECK size_m  length(x)=%.3f width(y)=%.3f height(z)=%.3f' % (size.x, size.y, size.z))
print('CHECK floor_z %.4f (0 = on the floor)  min x %.3f max x %.3f' % (lo.z, lo.x, hi.x))
print('CHECK meshes %d  triangles %d' % (len(meshes), tris))
for m in bpy.data.materials:
    b = None
    if m.use_nodes:
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if b:
        c = b.inputs['Base Color'].default_value
        print('CHECK material %-18s metallic %.2f roughness %.2f base (%.2f %.2f %.2f)' % (m.name, b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value, c[0], c[1], c[2]))
    else:
        print('CHECK material', m.name, '(no principled node)')
for o in bpy.context.scene.objects:
    if o.parent is None and ('copyright' in o.keys()):
        print('CHECK copyright on', o.name, ':', o['copyright'][:90])

# scale reference: a cube (1.8 m for the real-size model) beside the exhaust end, on the floor
cx = (lo.x + hi.x) / 2
U = size.x / 4.483  # view scale: the camera and the floor follow the model's length
bpy.ops.mesh.primitive_cube_add(size=CUBE, location=(hi.x + 2.2 * U, 0, lo.z + CUBE / 2))
cube = bpy.context.object
def solid(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*rgb, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
    return m
cube.data.materials.append(solid('ref', (0.9, 0.3, 0.08)))
bpy.ops.mesh.primitive_plane_add(size=30 * U, location=(cx, 0, lo.z))
bpy.context.object.data.materials.append(solid('floor', (0.25, 0.26, 0.28)))

sc = bpy.context.scene
w = bpy.data.worlds.new('w'); w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.6, 0.66, 0.75, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
sc.world = w
bpy.ops.object.light_add(type='SUN', location=(0, 0, 10 * U)); sun = bpy.context.object; sun.data.energy = 2.5
sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(-35))
cam = bpy.data.cameras.new('c'); cam.lens = 35; cam.clip_start = 0.01 * U
co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
target = Vector((cx + 1.2 * U, 0, lo.z + 1.1 * U))
co.location = Vector((cx - 2.0 * U, -13.5 * U, 4.0 * U))
co.rotation_euler = (target - co.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
sc.render.resolution_x = 1280; sc.render.resolution_y = 600; sc.render.filepath = out
sc.view_settings.view_transform = 'Standard'
bpy.ops.render.render(write_still=True)
print('CHECK still', out)
