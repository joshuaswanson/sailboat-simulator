"""Writes viewer/la-vie-en-rose-storm.glb (reefed jib and mizzen set, main both stowed and hoisted) and viewer/hull.json. Run: blender -b la-vie-en-rose.blend --python export_storm.py && npm --prefix pack install && npm --prefix pack run pack"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import gear
import rig
from lib import *

HERE = Path(__file__).parent
SIDE = -1

def x_mean(ob):
    return np.mean([v.co.x for v in ob.data.vertices]) / INCH

def discard(collection, unwanted):
    for ob in list(bpy.data.collections[collection].objects):
        if unwanted(ob):
            bpy.data.objects.remove(ob)

for name in ("Water", "Cameras"):
    discard(name, lambda ob: True)
discard("Booms and covers", lambda ob: x_mean(ob) < 60)
discard("Furled genoa", lambda ob: ob.name.startswith("Genoa sheet"))
discard("Sails set", lambda ob: not ob.name.startswith("Mizzen") or ob.name.startswith("Mizzen boom"))
for ob in list(bpy.data.collections["Booms and covers"].objects):
    if ob.name.startswith("Mainsheet bail"):
        bpy.data.collections["Booms and covers"].objects.unlink(ob)
        bpy.data.collections["Hardware"].objects.link(ob)
discard("Booms and covers", lambda ob: not ob.name.startswith(("Main sail cover", "Cover fastener", "Rope coil")))
build_materials()
gear.build(SIDE)

use_collection("Sails set")
foot, head = rig.STEM_FITTING, np.array([rig.main_x(rig.CAP) + 2.6, 0, rig.CAP + 1])
tack, top = foot + (head - foot) * 0.06, foot + (head - foot) * 0.93
clew = np.array([388, SIDE * 36.0, 118.0])
rig.cambered("Reefed jib", lambda v: tack + (top - tack) * v,
             lambda v: clew + (top + [-3, 0, 0] - clew) * v + [0, SIDE * 14 * np.sin(np.pi * min(v * 0.9, 1)), 0],
             0.10, [0, 1.0, 0], SIDE, seams=13)
for side, sag in ((SIDE, 1), (-SIDE, 16)):
    lead = np.array([172, side * (float(rig.sheer_y(172)) - 1), float(rig.sheer_z(172)) + 4.5])
    middle = (clew + lead) / 2 - [0, 0, sag]
    if side != SIDE:
        middle = np.array([330, side * 34, 98])
    tube("Jib sheet", catmull([clew, middle, lead], 16), 0.24, "rope", 8)

for m in bpy.data.materials:
    if m.node_tree and "Principled BSDF" in m.node_tree.nodes:
        m.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0
groups = {}
for ob in bpy.context.scene.objects:
    groups.setdefault((ob.users_collection[0].name, ob.data.materials[0].name), []).append(ob)
bpy.data.collections["Sails set"].hide_viewport = False
bpy.data.collections["Sails set"].hide_render = False
bpy.context.view_layer.update()
for (part, material), obs in groups.items():
    for ob in obs:
        for layer in list(ob.data.uv_layers)[1:]:
            ob.data.uv_layers.remove(layer)
    if len(obs) > 1:
        with bpy.context.temp_override(active_object=obs[0], object=obs[0], selected_objects=obs, selected_editable_objects=obs):
            bpy.ops.object.join()
    obs[0].name = obs[0].data.name = f"{part} {material}"
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.export_scene.gltf(filepath=str(HERE / "viewer" / "la-vie-en-rose-storm.glb"), export_format="GLB", export_yup=True, export_cameras=False)

up = np.load(HERE / "hull.npz")["up"]
xs, zs = np.linspace(0, up[-1, 0, 0], 96), np.linspace(-0.9, 1.7, 40)
half = np.zeros((len(zs), len(xs)))
for i, x in enumerate(xs):
    s = up[np.abs(up[:, 0, 0] - x).argmin()]
    half[:, i] = np.where(zs < s[0, 2], 0, np.interp(zs, s[:, 2], s[:, 1]))
(HERE / "viewer" / "hull.json").write_text(json.dumps({"length": float(xs[-1]), "bottom": -0.9, "top": 1.7, "columns": 96, "rows": 40, "sheer": np.round([np.interp(x, up[:, -1, 0], up[:, -1, 2]) for x in xs], 3).tolist(), "half": np.round(half, 3).ravel().tolist()}))
print("PARTS", sorted(o.name for o in bpy.context.scene.objects if o.name.startswith(("Main", "Sails", "Booms", "Furled"))))
