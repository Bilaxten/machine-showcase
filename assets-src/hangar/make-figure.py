# Builds the hangar's scale figure: a smooth, plain human mannequin, 1.8 m tall, feet on the floor, facing -Y (glTF +Z).
# A stick skeleton with a Skin modifier (per-joint radii) and a Subdivision Surface, exported as one compact GLB (positions + smooth normals only).
#   C:\Users\ugury\Tools\blender-5.3.1\blender.exe -b --factory-startup --python assets-src/hangar/make-figure.py -- public/env/hangar-figure.glb
import bpy, sys, bmesh
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'hangar-figure.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)

# joint: (x, y, z, radius_x, radius_y). Metres, Z up, the figure faces -Y. Symmetric joints are listed for +X and mirrored.
J = {
  'pelvis': (0, 0, 0.95, 0.15, 0.10), 'spine': (0, 0, 1.13, 0.145, 0.10), 'chest': (0, 0.005, 1.31, 0.17, 0.115), 'neck0': (0, 0, 1.49, 0.052, 0.052),
  'head': (0, 0.012, 1.685, 0.082, 0.098),
  'shoulder': (0.19, 0, 1.46, 0.06, 0.06), 'elbow': (0.255, 0.0, 1.2, 0.042, 0.042), 'wrist': (0.28, 0.02, 0.96, 0.03, 0.03), 'hand': (0.285, 0.03, 0.85, 0.04, 0.022),
  'hip': (0.095, 0, 0.91, 0.08, 0.08), 'knee': (0.1, 0.012, 0.5, 0.06, 0.06), 'ankle': (0.108, 0, 0.1, 0.045, 0.045), 'toe': (0.112, -0.11, 0.035, 0.045, 0.036),
}
EDGES = [('pelvis', 'spine'), ('spine', 'chest'), ('chest', 'neck0'), ('neck0', 'head'), ('neck0', 'shoulder'), ('shoulder', 'elbow'), ('elbow', 'wrist'), ('wrist', 'hand'),
         ('pelvis', 'hip'), ('hip', 'knee'), ('knee', 'ankle'), ('ankle', 'toe')]
verts, radii, names, edges = [], [], [], []
def add(name, sign=1):
    key = f'{name}{"+" if sign > 0 else "-"}' if name not in ('pelvis', 'spine', 'chest', 'neck0', 'head') else name
    if key in names: return names.index(key)
    x, y, z, rx, ry = J[name]
    names.append(key); verts.append((x * sign, y, z)); radii.append((rx, ry)); return len(names) - 1
for a, b in EDGES:
    sided = a not in ('pelvis', 'spine', 'chest', 'neck0', 'head') or b not in ('pelvis', 'spine', 'chest', 'neck0', 'head')
    for sg in ((1, -1) if sided else (1,)):
        edges.append((add(a, sg), add(b, sg)))
me = bpy.data.meshes.new('figure')
me.from_pydata(verts, edges, [])
ob = bpy.data.objects.new('figure', me)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
sk = ob.modifiers.new('Skin', 'SKIN')
sk.branch_smoothing = 0.6
sk.use_smooth_shade = True
print('skin layers', len(me.skin_vertices))
if not len(me.skin_vertices):
    me.vertex_layers_int  # noqa
for i, (rx, ry) in enumerate(radii):
    me.skin_vertices[0].data[i].radius = (rx, ry)
me.skin_vertices[0].data[names.index('pelvis')].use_root = True
sub = ob.modifiers.new('Sub', 'SUBSURF'); sub.levels = 2; sub.render_levels = 2
dg = bpy.context.evaluated_depsgraph_get()
ev = ob.evaluated_get(dg)
m2 = bpy.data.meshes.new_from_object(ev)
for p in m2.polygons: p.use_smooth = True
o2 = bpy.data.objects.new('hangar-figure', m2)
bpy.context.scene.collection.objects.link(o2)
bpy.data.objects.remove(ob)
# triangulate, stand on the floor, exactly 1.8 m
bm = bmesh.new(); bm.from_mesh(m2); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(m2); bm.free()
zs = [v.co.z for v in m2.vertices]; lo, hi = min(zs), max(zs)
k = 1.8 / (hi - lo)
for v in m2.vertices: v.co = Vector((v.co.x * k, v.co.y * k, (v.co.z - lo) * k))
m2.update()
print('FIGURE tris', len(m2.polygons), 'verts', len(m2.vertices), 'height', max(v.co.z for v in m2.vertices))
bpy.ops.object.select_all(action='DESELECT'); o2.select_set(True); bpy.context.view_layer.objects.active = o2
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=False, export_materials='NONE', export_texcoords=False, export_normals=True, export_yup=True)
