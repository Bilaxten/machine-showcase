# Headless Blender step of scripts/build-ar.mjs: engine-ar.glb -> engine.usdz (AR Quick Look).
#   blender -b --factory-startup --python scripts/model/ar-usdz.py -- <in.glb> <out.usdz> "<copyright line>" [<out.usda>]
# (the optional .usda is the same export as text, for reading the header: upAxis, metersPerUnit, user properties)
# glTF is Y up, 1 unit = 1 m; the USD export writes upAxis = Y and metersPerUnit = 1 (checked by scripts/model/ar-check.py).
import sys
import bpy

argv = sys.argv[sys.argv.index('--') + 1:]
src, dst, copyright_line = argv[0], argv[1], argv[2] if len(argv) > 2 else ''

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0

# the credit travels with the file: custom properties of the root objects are written as USD user properties
for obj in bpy.data.objects:
    if obj.parent is None:
        obj['copyright'] = copyright_line
        obj['license'] = 'CC BY 4.0'

bpy.ops.object.select_all(action='SELECT')
opts = dict(
    selected_objects_only=False, export_materials=True, generate_preview_surface=True, generate_materialx_network=False,
    export_animation=False, export_uvmaps=False, export_normals=True, export_custom_properties=True, triangulate_meshes=True,
    convert_orientation=True, export_global_up_selection='Y', export_global_forward_selection='NEGATIVE_Z',
    convert_scene_units='METERS', meters_per_unit=1.0, use_instancing=False,
)
bpy.ops.wm.usd_export(filepath=dst, **opts)
if len(argv) > 3:
    bpy.ops.wm.usd_export(filepath=argv[3], **opts)
