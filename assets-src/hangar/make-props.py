# Builds public/env/hangar-props.glb: the hangar's background props (Poly Haven, CC0), each decimated and reduced to one vertex-coloured mesh
# (the base-colour texture is sampled into corner colours, so the whole set shares one material and one draw call in the app).
#   blender.exe -b --factory-startup --python assets-src/hangar/make-props.py -- <dir with the downloaded Poly Haven gltf folders> <out.glb>
# Sources (all CC0, see public/env/README.txt): caged_hanging_light, mounted_fluorescent_lights, tool_cart, industrial_storage_cart,
# ladder_sectioned_01, Barrel_01, Barrel_02, barrel_03, korean_fire_extinguisher_01. Metres, Z up in Blender (exported Y up), feet on z=0, centred in x/y.
import bpy, sys, os
import numpy as np
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
# name -> (folder, gltf, triangle target)
ASSETS = {
  'lamp': ('caged_hanging_light', 'caged_hanging_light_1k.gltf', 1400),
  'tube': ('mounted_fluorescent_lights', 'mounted_fluorescent_lights_1k.gltf', 900),
  'toolcart': ('tool_cart', 'tool_cart_1k.gltf', 2600),
  'storagecart': ('industrial_storage_cart', 'industrial_storage_cart_1k.gltf', 2200),
  'ladder': ('ladder_sectioned_01', 'ladder_sectioned_01_1k.gltf', 2200),
  'barrel1': ('Barrel_01', 'Barrel_01_1k.gltf', 700),
  'barrel2': ('Barrel_02', 'Barrel_02_1k.gltf', 700),
  'barrel3': ('barrel_03', 'barrel_03_1k.gltf', 700),
  'extinguisher': ('korean_fire_extinguisher_01', 'korean_fire_extinguisher_01_1k.gltf', 1000),
}
result = []
for name, (folder, gltf, target) in ASSETS.items():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(src, folder, gltf))
    new = [o for o in bpy.data.objects if o not in before]
    newnames = [o.name for o in new]
    meshes = [o for o in new if o.type == 'MESH']
    for o in new:
        if o.type != 'MESH': o.parent = None
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    # bake world transforms of the node tree into the meshes, then join
    for o in meshes:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    # triangulate and decimate to the target
    m = ob.modifiers.new('tri', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier=m.name)
    n = len(ob.data.polygons)
    if n > target:
        d = ob.modifiers.new('dec', 'DECIMATE'); d.ratio = target / n
        bpy.ops.object.modifier_apply(modifier=d.name)
    # sample the base colour of each loop from the material's texture (average colour when there is none)
    me = ob.data
    uv = me.uv_layers.active
    mats = [s.material for s in ob.material_slots]
    def basecol(mat):
        if mat is None or not mat.use_nodes: return None, (0.4, 0.4, 0.4, 1)
        bsdf = next((nd for nd in mat.node_tree.nodes if nd.type == 'BSDF_PRINCIPLED'), None)
        img = None; flat = tuple(bsdf.inputs['Base Color'].default_value) if bsdf else (0.4, 0.4, 0.4, 1)
        if bsdf and bsdf.inputs['Base Color'].is_linked:
            nd = bsdf.inputs['Base Color'].links[0].from_node
            while nd and nd.type != 'TEX_IMAGE':
                ins = [i for i in nd.inputs if i.is_linked]
                nd = ins[0].links[0].from_node if ins else None
            if nd: img = nd.image
        return img, flat
    cache = {}
    def pix(img):
        if img not in cache:
            w, h = img.size; a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4); cache[img] = a
        return cache[img]
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    data = np.zeros((len(me.loops), 4), dtype=np.float32)
    uvs = np.zeros((len(me.loops), 2), dtype=np.float32); uv.data.foreach_get('uv', uvs.ravel())
    mi = np.zeros(len(me.polygons), dtype=np.int32); me.polygons.foreach_get('material_index', mi)
    lp = np.zeros(len(me.polygons) * 3, dtype=np.int32)
    for pi, p in enumerate(me.polygons):
        for k, li in enumerate(p.loop_indices): data[li] = (0, 0, 0, 1); lp[pi * 3 + k] = li
    for slot, mat in enumerate(mats):
        img, flat = basecol(mat)
        sel = np.where(mi == slot)[0]
        if not len(sel): continue
        idx = lp.reshape(-1, 3)[sel].ravel()
        if img is None: data[idx] = flat
        else:
            a = pix(img); h, w = a.shape[:2]
            u = (uvs[idx, 0] % 1.0); v = (uvs[idx, 1] % 1.0)
            data[idx] = a[np.clip((v * h).astype(int), 0, h - 1), np.clip((u * w).astype(int), 0, w - 1)]
            data[idx, 3] = 1
    col.data.foreach_set('color', data.ravel())
    me.color_attributes.active_color = col
    me.attributes.remove(me.attributes['Col']) if False else None
    # drop the materials and extra uv layers: the app uses one material
    me.materials.clear()
    while len(me.uv_layers) > 0: me.uv_layers.remove(me.uv_layers[0])
    # feet on z=0, centred on x/y
    bb = np.array([ob.matrix_world @ v.co for v in me.vertices])
    mn, mx = bb.min(0), bb.max(0)
    ob.location = (-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2]) if name not in ('lamp', 'tube') else (-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mx[2])  # lights hang: origin at the top
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    for nm in [n for n in newnames if n != ob.name]:
        if nm in bpy.data.objects: bpy.data.objects.remove(bpy.data.objects[nm])
    print('PROP', name, len(ob.data.polygons), 'tris', 'size', [round(float(x), 2) for x in (mx - mn)])
    result.append(ob)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, use_selection=True, export_materials='NONE',
                          export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True, export_yup=True, export_image_format='NONE')
print('WROTE', out)
