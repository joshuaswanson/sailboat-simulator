"""Writes viewer/deck.json: the surfaces that water on board runs over. Run: blender -b la-vie-en-rose.blend --python bake_deck.py"""
import json
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).parent
HULL = json.loads((HERE / "viewer" / "hull.json").read_text())
CELL, START, COLUMNS, ROWS = 0.08, -0.24, 162, 49
SAMPLES = (-0.027, 0, 0.027)
HOOD_CLEARANCE = 0.25

graph = bpy.context.evaluated_depsgraph_get()
def surfaces(names):
    vertices, faces = [], []
    for collection in ("Hull", "Canvas", "Hardware"):
        for ob in bpy.data.collections[collection].all_objects:
            if ob.type != "MESH" or not (collection == "Hull" or ob.name.startswith(names)):
                continue
            mesh, start = ob.evaluated_get(graph).data, len(vertices)
            vertices += [ob.matrix_world @ v.co for v in mesh.vertices]
            faces += [[start + i for i in p.vertices] for p in mesh.polygons]
    return BVHTree.FromPolygons(vertices, faces)

xs = START + CELL * np.arange(COLUMNS)
zs = CELL * (np.arange(ROWS) - ROWS // 2)

def heights(tree):
    def drop(x, z):
        hit = tree.ray_cast(Vector((x, -z, 4)), Vector((0, 0, -1)))[0]
        return hit.z if hit else 0
    return np.array([[[drop(x + a, z + b) for a in SAMPLES for b in SAMPLES] for x in xs] for z in zs])

half = np.array(HULL["half"]).reshape(HULL["rows"], HULL["columns"])
levels = np.linspace(HULL["bottom"], HULL["top"], HULL["rows"])
stations = np.linspace(0, HULL["length"], HULL["columns"])
sheer = np.array(HULL["sheer"])
beam = np.array([half[levels <= sheer[i] + 0.02, i].max() for i in range(len(stations))])
inside = np.abs(zs)[:, None] < np.where((xs > 0) & (xs < HULL["length"]), np.interp(xs, stations, beam), 0)[None, :] - 0.01
padded = np.pad(inside, 1)
edge = inside & ~(padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:])

def bed(samples):
    level = np.where(edge, samples.max(axis=2), np.median(samples, axis=2))
    return np.where(edge, np.maximum(level, np.interp(xs, stations, sheer)[None, :] - 0.02), level)

below = bed(heights(surfaces(("Dorade box", "Hatch"))))
top = bed(heights(surfaces(("Dorade box", "Hatch", "Dodger"))))
hooded = inside & (top - below > HOOD_CLEARANCE)
millimetres = lambda grid: np.round(grid * 1000).astype(int).ravel().tolist()
(HERE / "viewer" / "deck.json").write_text(json.dumps({
    "cell": CELL, "start": START, "columns": COLUMNS, "rows": ROWS,
    "inside": inside.astype(int).ravel().tolist(), "hooded": hooded.astype(int).ravel().tolist(),
    "top": millimetres(np.where(inside, top, 0)), "below": millimetres(np.where(inside, below, 0)),
}))
for name, grid in (("TOP", top), ("BELOW", below)):
    for row in range(ROWS // 2, ROWS, 3):
        print(name, f"{zs[row]:.2f}", " ".join(f"{h * 100:3.0f}" if inside[row, i] else "  ." for i, h in enumerate(grid[row]) if i % 5 == 3))
print("HOOD x", xs[hooded.any(axis=0)].min(), xs[hooded.any(axis=0)].max(), "z", zs[hooded.any(axis=1)].min(), zs[hooded.any(axis=1)].max(), hooded.sum(), inside.sum())
for row in range(0, ROWS, 3): print("MAP", "".join("H" if hooded[row, i] else "e" if edge[row, i] else "." if inside[row, i] else " " for i in range(0, COLUMNS, 2)))
