"""Writes la-vie-en-rose.glb and .usdz. Run: blender -b la-vie-en-rose.blend --python export.py"""
from pathlib import Path

import bpy

HERE = Path(bpy.data.filepath).parent
for name in ("Water", "Sails set", "Cameras"):
    for ob in list(bpy.data.collections[name].objects):
        bpy.data.objects.remove(ob)
for m in bpy.data.materials:
    if m.node_tree and "Principled BSDF" in m.node_tree.nodes:
        m.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0
groups = {}
for ob in bpy.context.scene.objects:
    groups.setdefault((ob.users_collection[0].name, ob.data.materials[0].name), []).append(ob)
for (part, material), obs in groups.items():
    for ob in obs:
        for layer in list(ob.data.uv_layers)[1:]:
            ob.data.uv_layers.remove(layer)
    with bpy.context.temp_override(active_object=obs[0], object=obs[0], selected_objects=obs, selected_editable_objects=obs):
        bpy.ops.object.join()
    obs[0].name = obs[0].data.name = f"{part} {material}"
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.export_scene.gltf(filepath=str(HERE / "la-vie-en-rose.glb"), export_format="GLB", export_yup=True, export_cameras=False)
bpy.ops.wm.usd_export(filepath=str(HERE / "la-vie-en-rose.usdz"), convert_orientation=True, export_global_forward_selection="NEGATIVE_Z",
                      export_global_up_selection="Y", export_materials=True, generate_preview_surface=True, export_cameras=False, export_lights=False)
