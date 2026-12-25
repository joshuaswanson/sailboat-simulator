"""Renders cameras from la-vie-en-rose.blend. Run: blender -b la-vie-en-rose.blend --python render.py -- <out dir> <percent> <samples> <camera...>"""
import sys
from pathlib import Path

import bpy
from math import radians
from mathutils import Matrix

out, percent, samples, *names = sys.argv[sys.argv.index("--") + 1:]
scene = bpy.context.scene
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
scene.cycles.device = "GPU"
scene.render.resolution_percentage, scene.cycles.samples = int(percent), int(samples)
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 93
STOWED = ("Booms and covers", "Furled genoa")
BOAT = ("Hull", "Hardware", "Rig", "Canvas", "Booms and covers", "Furled genoa", "Sails set")
boat = [o for c in BOAT for o in bpy.data.collections[c].objects]
rest = {o: o.matrix_world.copy() for o in boat}

mud = bpy.data.materials.new("ground")
mud.use_nodes = True
mud.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.30, 0.30, 0.29, 1)
mud.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
bpy.ops.mesh.primitive_plane_add(size=8000, location=(0, 0, -1.78))
ground = bpy.context.object
ground.data.materials.append(mud)

for name in names:
    ground.hide_render = name != "underbody"
    sailing = name == "sailing"
    for c in STOWED:
        bpy.data.collections[c].hide_render = sailing
    bpy.data.collections["Sails set"].hide_render = not sailing
    bpy.data.collections["Sails set"].hide_viewport = not sailing
    bpy.data.collections["Water"].hide_render = name == "underbody"
    heel = Matrix.Rotation(radians(13 if sailing else 0), 4, "X")
    for o in boat:
        o.matrix_world = heel @ rest[o]
    portrait = name in ("sailing", "profile")
    scene.render.resolution_x, scene.render.resolution_y = (1800, 2250) if portrait else (2400, 1500)
    scene.camera = bpy.data.objects[name]
    scene.render.filepath = str(Path(out).resolve() / f"{name}.jpg")
    bpy.ops.render.render(write_still=True)
