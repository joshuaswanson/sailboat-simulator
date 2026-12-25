"""Turns the humpback OBJ into a GLB one unit long, nose along +x. Run: blender -b --factory-startup --python whale.py -- FOLDER OUT.glb, then node animal.mjs OUT.glb ../viewer/whale.glb"""
import sys
from pathlib import Path

import bpy
import numpy as np

folder, out = Path(sys.argv[-2]), sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=str(folder / "humpback-whale.obj"), forward_axis="Y", up_axis="Z")
for body in list(bpy.data.objects):
    if not body.name.startswith("Whale"):
        bpy.data.objects.remove(body)
whale = bpy.data.objects[0]
mesh = whale.data
points = np.empty(3 * len(mesh.vertices))
mesh.vertices.foreach_get("co", points)
x, y, z = points.reshape(-1, 3).T
length = z.max() - z.min()
turned = np.column_stack([z - (z.max() + z.min()) / 2, -(x - (x.max() + x.min()) / 2), y - (y.max() + y.min()) / 2]) / length
mesh.vertices.foreach_set("co", turned.ravel())
whale.matrix_world.identity()
bpy.context.view_layer.objects.active = whale
whale.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.shade_smooth()
finer = whale.modifiers.new("finer", "SUBSURF")
finer.levels, finer.boundary_smooth = 1, "PRESERVE_CORNERS"
bpy.ops.object.modifier_apply(modifier="finer")

normals = np.empty(3 * len(mesh.vertices))
mesh.vertices.foreach_get("normal", normals)
normals = normals.reshape(-1, 3)
edges = np.empty(2 * len(mesh.edges), int)
mesh.edges.foreach_get("vertices", edges)
a, b = edges.reshape(-1, 2).T
for _ in range(14):
    total = normals.copy()
    np.add.at(total, a, normals[b])
    np.add.at(total, b, normals[a])
    normals = total / np.linalg.norm(total, axis=1, keepdims=True).clip(1e-9)
mesh.normals_split_custom_set_from_vertices(normals.tolist())
for image in bpy.data.images:
    if image.size[0] > 2048:
        image.scale(2048, 2048)
bpy.ops.export_scene.gltf(filepath=out, export_image_format="JPEG", export_image_quality=86, export_yup=True)
