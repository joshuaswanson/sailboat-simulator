"""Drapes the main cover as cloth: `open` along the boom with the sail to port, or `zipped` over the stowed sail. Run: blender -b --factory-startup --python drape_bag.py -- open|zipped"""
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import gear
import rig

SCALE = 0.1
COARSE = 2
LEE = -1
POSE = sys.argv[-1]
FRAMES, SLACK = {"open": (150, 0), "zipped": (60, 0.05)}[POSE]
LETTING_GO = 55
LASHINGS = np.array([82, 101, 125, 143, 168, 186, 211, 230, 249, 265, 278, 290.0])
BOOM = gear.MAIN

def collider(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(np.asarray(v) * SCALE) for v in verts], [], faces)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.modifiers.new("Collision", "COLLISION")
    ob.collision.thickness_outer = 0.02
    ob.collision.cloth_friction = 12
    ob.collision.use_culling = False

def tube_between(rows):
    n = len(rows[0])
    return [v for row in rows for v in row], [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rows) - 1) for j in range(n)]

if POSE == "zipped":
    rig.folds = lambda seed, amplitude: lambda u, v: 0
shape, m = rig.cover_shape(*rig.MAIN_COVER)
shape = np.array(shape)
zipped = np.concatenate([shape[:, :m][:, ::-1], shape[:, m:][:, ::-1]], 1)
stations = np.unique(np.r_[np.arange(0, len(zipped), COARSE), len(zipped) - 1])
across = np.r_[np.arange(0, m, COARSE), 2 * m - 1 - np.arange(0, m, COARSE)[::-1]]
start = zipped[np.ix_(stations, across)]
n, w = start.shape[:2]
home = np.interp(start[:, 0, 0], [77, 240, 285, 309], [80, 241.5, 279, 291.5])
target, pinned = start.copy(), np.zeros((n, w), bool)
lashed = np.array([np.abs(home - x).argmin() for x in LASHINGS])
if POSE == "open":
    for s, columns in ((1, range(w // 2 - 1, -1, -1)), (-1, range(w // 2, w))):
        columns = list(columns)
        girth = np.concatenate([np.zeros((n, 1)), np.linalg.norm(np.diff(start[:, columns], axis=1), axis=2).cumsum(1)], 1)
        for i in range(n):
            x = home[i]
            top = BOOM.top(x)[2]
            keel = columns[0]
            target[i, keel] = [x, s * 0.5, BOOM.under(x)[2] - 0.7]
            pinned[i, keel] = True
            if i not in lashed:
                continue
            out, up = (4.6 + 0.5 * np.sin(1.9 * i), 4.0 + 0.6 * np.sin(2.7 * i)) if s != LEE else (6.6 + 0.6 * np.sin(2.3 * i), -1.5)
            loops = max(int(round(girth[i, -1] / 19)), 1)
            for k in range(1, loops + 1):
                j = np.abs(girth[i] - girth[i, -1] * k / loops).argmin()
                stack = (loops - k) * 1.1
                target[i, columns[j]] = [x, s * (out + stack), top + up - stack * 0.5]
                pinned[i, columns[j]] = True
else:
    pinned[:, [0, -1]] = True
    pinned[-1] = True

me = bpy.data.meshes.new("Bag")
me.from_pydata([tuple(v) for v in start.reshape(-1, 3) * SCALE], [], [(i * w + j, (i + 1) * w + j, (i + 1) * w + j + 1, i * w + j + 1) for i in range(n - 1) for j in range(w - 1)])
bag = bpy.data.objects.new("Bag", me)
bpy.context.scene.collection.objects.link(bag)
bag.shape_key_add(name="Basis")
key = bag.shape_key_add(name="lashed")
key.data.foreach_set("co", (target * SCALE).ravel())
key.value = 0
key.keyframe_insert("value", frame=1)
key.value = 1
key.keyframe_insert("value", frame=LETTING_GO)
group = bag.vertex_groups.new(name="held")
group.add([int(k) for k in np.flatnonzero(pinned)], 1.0, "REPLACE")

if POSE == "open":
    turn = np.linspace(0, 2 * np.pi, 20, endpoint=False)
    collider("Boom", *tube_between([[BOOM.axis(x) + [0, y, z] for y, z in gear.rounded_rect(2 * BOOM.half(x)[0], 2 * BOOM.half(x)[1], 1.2, 5)] for x in np.linspace(76, 296, 45)]))
    collider("Mast", *tube_between([[(rig.main_x(z) + 3.6 * np.cos(a), 3.2 * np.sin(a), z) for a in turn] for z in np.linspace(60, 160, 12)]))
else:
    sail = start[:-3:4].copy()
    middle = sail[..., 2].mean(1, keepdims=True)
    sail[..., 2] = middle + 0.92 * (sail[..., 2] - middle)
    sail[..., 1] *= 0.76
    collider("Stowed sail", *tube_between([[(row[0] + row[-1]) / 2, *row[1:-1]] for row in sail]))

cloth = bag.modifiers.new("Cloth", "CLOTH")
c = cloth.settings
c.quality, c.mass, c.air_damping = 8, 0.25, 2.5
c.tension_stiffness = c.compression_stiffness = 25
c.shear_stiffness, c.bending_stiffness = 8, {"open": 0.6, "zipped": 4}[POSE]
c.tension_damping = c.compression_damping = c.shear_damping = 8
c.shrink_min = -SLACK
c.vertex_group_mass = "held"
hit = cloth.collision_settings
hit.collision_quality, hit.distance_min = 3, 0.02
hit.use_self_collision, hit.self_distance_min, hit.self_friction = POSE == "open", 0.025, 8
cloth.point_cache.frame_end = FRAMES
scene = bpy.context.scene
scene.frame_end = FRAMES
for f in range(1, FRAMES + 1):
    scene.frame_set(f)
final = bag.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
co = np.empty(3 * n * w)
final.vertices.foreach_get("co", co)
co = co.reshape(n, w, 3) / SCALE
out = Path(__file__).parent / f"bag_{POSE}.npz"
np.savez_compressed(out, points=co.astype(np.float32), stations=stations, across=across, lashed=stations[lashed])
print("DRAPED", POSE, n, w, co.min((0, 1)), co.max((0, 1)))
