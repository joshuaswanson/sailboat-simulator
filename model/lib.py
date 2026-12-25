"""Mesh and material helpers. All geometry is authored in inches and written to Blender in metres."""
from math import cos, pi, radians, sin
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

INCH = 0.0254
TEX = Path(__file__).parent / "textures"
TILE = {}
_collection = {"current": None}

def use_collection(name):
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    _collection["current"] = col
    return col

# ---------- curves

def pchip(xs, ys):
    x, y = np.asarray(xs, float), np.asarray(ys, float)
    h, d = np.diff(x), np.diff(y) / np.diff(x)
    m = np.zeros_like(y)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])

    def f(q):
        q = np.clip(np.asarray(q, float), x[0], x[-1])
        i = np.clip(np.searchsorted(x, q) - 1, 0, len(x) - 2)
        t = (q - x[i]) / h[i]
        return ((1 + 2 * t) * (1 - t) ** 2 * y[i] + t * (1 - t) ** 2 * h[i] * m[i]
                + t * t * (3 - 2 * t) * y[i + 1] + t * t * (t - 1) * h[i] * m[i + 1])
    return f

def catmull(points, per_segment=10, closed=False):
    p = np.asarray(points, float)
    ext = np.vstack([p[-1], p, p[:2]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1:i + 3]
        k = [0.0]
        for a, b in ((p0, p1), (p1, p2), (p2, p3)):
            k.append(k[-1] + max(np.linalg.norm(b - a), 1e-6) ** 0.5)
        for t in np.linspace(k[1], k[2], per_segment, endpoint=False):
            a1 = (k[1] - t) / (k[1] - k[0]) * p0 + (t - k[0]) / (k[1] - k[0]) * p1
            a2 = (k[2] - t) / (k[2] - k[1]) * p1 + (t - k[1]) / (k[2] - k[1]) * p2
            a3 = (k[3] - t) / (k[3] - k[2]) * p2 + (t - k[2]) / (k[3] - k[2]) * p3
            b1 = (k[2] - t) / (k[2] - k[0]) * a1 + (t - k[0]) / (k[2] - k[0]) * a2
            b2 = (k[3] - t) / (k[3] - k[1]) * a2 + (t - k[1]) / (k[3] - k[1]) * a3
            out.append((k[2] - t) / (k[2] - k[1]) * b1 + (t - k[1]) / (k[2] - k[1]) * b2)
    if not closed:
        out.append(p[-1])
    return np.array(out)

def fillet(points, radius, steps=6):
    """Round the corners of a polyline with quadratic arcs."""
    p = [np.asarray(q, float) for q in points]
    out = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        la, lc = np.linalg.norm(a - b), np.linalg.norm(c - b)
        r = min(radius, 0.45 * la, 0.45 * lc)
        s, e = b + (a - b) * r / la, b + (c - b) * r / lc
        out += [(1 - t) ** 2 * s + 2 * t * (1 - t) * b + t * t * e for t in np.linspace(0, 1, steps)]
    return np.array(out + [p[-1]])

def arc_length(p):
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]

def resample(p, n):
    p = np.asarray(p, float)
    s = arc_length(p)
    q = np.linspace(0, s[-1], n)
    return np.stack([np.interp(q, s, p[:, k]) for k in range(p.shape[1])], 1)

def rounded_rect(w, h, r, steps=6):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for a in np.linspace(a0, a0 + 90, steps):
            pts.append((cx + r * cos(radians(a)), cy + r * sin(radians(a))))
    return np.array(pts)

# ---------- mesh creation

def add_mesh(name, verts, faces, mat, loop_uv=None, sharp=35.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata((np.asarray(verts, float) * INCH).tolist(), [], faces)
    mats = mat if isinstance(mat, (list, tuple)) else [mat]
    for m in mats:
        me.materials.append(bpy.data.materials[m])
    if loop_uv is not None:
        layer = me.uv_layers.new(name="UVMap")
        tile = TILE.get(mats[0], (1, 1))
        layer.data.foreach_set("uv", (np.asarray(loop_uv, float) * INCH / np.array(tile)).ravel())
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.validate()
    me.set_sharp_from_angle(angle=radians(sharp))
    ob = bpy.data.objects.new(name, me)
    _collection["current"].objects.link(ob)
    return ob

def grid(name, P, mat, closed=False, sharp=35.0, flip=False, face_mat=None, uv=None):
    """Quad surface through P[i, j]; `closed` joins the last column to the first."""
    P = np.asarray(P, float)
    n, m = P.shape[:2]
    Q = np.concatenate([P, P[:, :1]], 1) if closed else P
    if uv is None:
        du = np.linalg.norm(np.diff(Q, axis=0), axis=2).mean(1)
        dv = np.linalg.norm(np.diff(Q, axis=1), axis=2).max(0)
        u, v = np.r_[0, np.cumsum(du)], np.r_[0, np.cumsum(dv)]
        uv = np.dstack(np.meshgrid(u, v, indexing="ij"))
    faces, loops, mats = [], [], []
    for i in range(n - 1):
        for j in range(Q.shape[1] - 1):
            k = (j + 1) % m
            idx = [(i, j, j), (i + 1, j, j), (i + 1, k, j + 1), (i, k, j + 1)]
            if flip:
                idx.reverse()
            ids = [a * m + b for a, b, _ in idx]
            keep = [t for t in range(4) if np.abs(P[idx[t][0], idx[t][1]] - P[idx[t - 1][0], idx[t - 1][1]]).max() > 1e-6]
            if len(keep) < 3:
                continue
            faces.append([ids[t] for t in keep])
            loops += [uv[idx[t][0], idx[t][2]] for t in keep]
            mats.append(face_mat(i, j) if face_mat else 0)
    ob = add_mesh(name, P.reshape(-1, 3), faces, mat, loops, sharp)
    if face_mat:
        ob.data.polygons.foreach_set("material_index", mats)
    return ob

def frames(p):
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-12
    ref = np.array([0, 0, 1.0]) if abs(t[0][2]) < 0.9 else np.array([1.0, 0, 0])
    n = np.cross(t[0], ref)
    n /= np.linalg.norm(n)
    N = [n]
    for k in range(1, len(p)):
        n = N[-1] - t[k] * np.dot(N[-1], t[k])
        N.append(n / np.linalg.norm(n))
    N = np.array(N)
    return t, N, np.cross(t, N)

def tube(name, points, radius, mat, seg=12, caps=True, squash=1.0):
    p = np.asarray(points, float)
    r = np.broadcast_to(np.asarray(radius, float), (len(p),)).copy()
    if caps:
        p = np.vstack([p[0], p, p[-1]])
        r = np.r_[0, r, 0]
        q = np.vstack([p[1:-1][0], p[1:-1], p[1:-1][-1]])
        t, N, B = frames(p[1:-1])
        N, B = np.vstack([N[0], N, N[-1]]), np.vstack([B[0], B, B[-1]])
        p = q
    else:
        t, N, B = frames(p)
    a = np.linspace(0, 2 * pi, seg, endpoint=False)
    P = p[:, None] + r[:, None, None] * (np.cos(a)[None, :, None] * N[:, None] + squash * np.sin(a)[None, :, None] * B[:, None])
    return grid(name, P, mat, closed=True, sharp=50)

def rod(name, a, b, r, mat, seg=10):
    return tube(name, np.linspace(a, b, 2), r, mat, seg)

def lathe(name, profile, mat, at=(0, 0, 0), axis=(0, 0, 1), seg=32, sharp=35):
    prof = np.asarray(profile, float)
    a = np.linspace(0, 2 * pi, seg, endpoint=False)
    P = np.stack([prof[:, 0:1] * np.cos(a), prof[:, 0:1] * np.sin(a), np.repeat(prof[:, 1:2], seg, 1)], 2)
    rot = np.array(Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_matrix())
    return grid(name, P @ rot.T + np.asarray(at, float), mat, closed=True, sharp=sharp, flip=True)

def box(name, size, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.15, taper=(1, 1), segments=3, grain="x"):
    """Bevelled box centred on `at`; rot is XYZ Euler in degrees; taper scales the top face."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = v.co.z + 0.5
        v.co = Vector((v.co.x * size[0] * (1 + (taper[0] - 1) * k), v.co.y * size[1] * (1 + (taper[1] - 1) * k), v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, 0.49 * min(size)), segments=segments, profile=0.5, affect="EDGES")
    R = Matrix.Rotation(radians(rot[2]), 3, "Z") @ Matrix.Rotation(radians(rot[1]), 3, "Y") @ Matrix.Rotation(radians(rot[0]), 3, "X")
    bm.normal_update()
    order = {"x": 0, "y": 1, "z": 2}[grain]
    uvs, faces = [], []
    for f in bm.faces:
        n = max(range(3), key=lambda k: abs(f.normal[k]))
        axes = [k for k in range(3) if k != n]
        if order in axes:
            axes = [order] + [k for k in axes if k != order]
        faces.append([v.index for v in f.verts])
        uvs += [(v.co[axes[0]] + 7 * at[0], v.co[axes[1]] + 3 * at[1]) for v in f.verts]
    bm.verts.index_update()
    verts = [np.array(R @ v.co) + np.asarray(at, float) for v in bm.verts]
    bm.free()
    return add_mesh(name, verts, faces, mat, uvs)

def sweep(name, path, side, up, profile, mat, closed_profile=True, caps=True, sharp=35, taper=None):
    """Extrude profile [(across, height)] along path, `side`/`up` give the local axes per point."""
    path, side, up = (np.asarray(a, float) for a in (path, side, up))
    prof = np.asarray(profile, float)
    k = np.ones(len(path)) if taper is None else np.asarray(taper, float)
    P = path[:, None] + k[:, None, None] * (prof[None, :, 0:1] * side[:, None] + prof[None, :, 1:2] * up[:, None])
    if caps:
        P = np.concatenate([np.repeat(P[:1].mean(1, keepdims=True), P.shape[1], 1), P, np.repeat(P[-1:].mean(1, keepdims=True), P.shape[1], 1)])
    return grid(name, P, mat, closed=closed_profile, sharp=sharp)

def path_axes(path, up=(0, 0, 1)):
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    s = np.cross(np.asarray(up, float), t)
    s /= np.linalg.norm(s, axis=1, keepdims=True)
    return s, np.cross(t, s)

def patch(name, surface, outline, mat, height=0.0, rings=6, uv_box=False):
    """Fill a closed 2-D outline on a surface function surface(a, b, h) -> xyz."""
    o = np.asarray(outline, float)
    c = o.mean(0)
    pts = [[surface(*(c + (q - c) * k), height) for q in o] for k in np.linspace(0, 1, rings)]
    uv = None
    if uv_box:
        lo, span = o.min(0), np.ptp(o, axis=0)
        closed = np.vstack([o, o[:1]])
        tile = np.array(TILE.get(mat, (1, 1))) / INCH
        uv = np.array([[((c + (q - c) * k) - lo) / span * tile for q in closed] for k in np.linspace(0, 1, rings)])
    return grid(name, pts, mat, closed=True, uv=uv)

def ring(name, surface, outline, profile, mat, sharp=35):
    """Sweep profile [(outward offset, height)] around a closed 2-D outline on a surface."""
    o = np.asarray(outline, float)
    t = np.roll(o, -1, 0) - np.roll(o, 1, 0)
    n = np.stack([t[:, 1], -t[:, 0]], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    if ((o - o.mean(0)) * n).sum() < 0:
        n = -n
    pts = [[surface(*(q + m * d), h) for q, m in zip(o, n)] for d, h in profile]
    return grid(name, pts, mat, closed=True, sharp=sharp)

def tree_of(ob):
    me = ob.data
    return BVHTree.FromPolygons([v.co / INCH for v in me.vertices], [p.vertices[:] for p in me.polygons])

def drop(tree, x, y, top=200.0):
    hit = tree.ray_cast(Vector((x, y, top)), Vector((0, 0, -1)))[0]
    return hit.z if hit else None

# ---------- materials

def image(name, data=False):
    img = bpy.data.images.load(str(TEX / name), check_existing=True)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img

def srgb(r, g, b):
    return tuple((c / 255 / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4) for c in (r, g, b)) + (1.0,)

def material(name, color=None, tex=None, normal=None, orm=None, tile=(1, 1), rough=0.5, metal=0.0, coat=0.0,
             coat_rough=0.03, normal_strength=1.0, alpha=1.0, spec=0.5, transmission=0.0, sheen=0.0, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = coat_rough
    b.inputs["Specular IOR Level"].default_value = spec
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Transmission Weight"].default_value = transmission
    b.inputs["Sheen Weight"].default_value = sheen
    if color:
        b.inputs["Base Color"].default_value = srgb(*color)
        m.diffuse_color = srgb(*color)
    if emission:
        b.inputs["Emission Color"].default_value = srgb(*emission[0])
        b.inputs["Emission Strength"].default_value = emission[1]

    def tex_node(file, data):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = image(file, data)
        return n
    if tex:
        nt.links.new(tex_node(tex, False).outputs["Color"], b.inputs["Base Color"])
    if orm:
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex_node(orm, True).outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    if normal:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_node(normal, True).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    TILE[name] = tile
    return m

def build_materials():
    material("hull_green", (112, 150, 147), rough=0.22, coat=1.0, coat_rough=0.02)
    material("boot_cream", (226, 220, 196), rough=0.25, coat=0.8)
    material("bottom_black", (22, 23, 26), rough=0.75)
    material("white_paint", (238, 238, 232), rough=0.22, coat=0.6)
    material("cream_paint", (228, 216, 184), rough=0.32, coat=0.3)
    material("spar_cream", (232, 212, 156), rough=0.2, coat=0.9)
    material("deck_nonskid", (231, 224, 202), normal="nonskid_n.png", tile=(0.16, 0.16), rough=0.62, normal_strength=0.55)
    material("mahogany", tex="mahogany.png", tile=(1.3, 0.42), rough=0.28, coat=1.0, coat_rough=0.03)
    for wood in ("honey", "red_panel"):
        material(wood, tex=f"{wood}.png", tile=(1.3, 0.42), rough=0.28, coat=1.0, coat_rough=0.03)
    material("weathered_bronze", (142, 132, 114), rough=0.38, metal=1)
    material("cabin_cream", (226, 212, 176), normal="nonskid_n.png", tile=(0.16, 0.16), rough=0.5, normal_strength=0.35)
    material("teak_sole", tex="teak.png", normal="teak_n.png", tile=(0.8, 0.2), rough=0.72)
    material("grey_teak", (128, 116, 104), rough=0.8)
    material("bronze", tex="bronze.png", orm="bronze_orm.png", tile=(0.3, 0.3), metal=1)
    material("verdigris", tex="verdigris.png", orm="verdigris_orm.png", tile=(0.22, 0.22), metal=1)
    material("stainless", (205, 207, 210), rough=0.14, metal=1)
    material("galvanised", (150, 153, 156), rough=0.48, metal=1)
    material("aluminium", (196, 198, 202), rough=0.32, metal=1)
    material("wire", (190, 192, 195), rough=0.3, metal=1)
    material("black_plastic", (20, 21, 22), rough=0.42)
    material("grey_plastic", (84, 88, 92), rough=0.45)
    material("rubber_red", (190, 34, 26), rough=0.5)
    material("dark_glass", (10, 11, 14), rough=0.04, coat=1.0)
    material("smoke_acrylic", (34, 20, 30), rough=0.05, coat=1.0)
    material("vinyl", (214, 222, 228), rough=0.05, alpha=0.16, spec=0.8)
    material("shadow", (6, 6, 6), rough=0.9)
    material("cowl_patina", (74, 78, 62), rough=0.5, metal=0.6)
    material("cowl_inside", (120, 128, 108), rough=0.4)
    material("canvas_sage", tex="sage.png", normal="sage_n.png", tile=(0.25, 0.25), rough=0.88, normal_strength=0.5, sheen=0.15)
    material("canvas_tan", tex="tan.png", normal="tan_n.png", tile=(0.25, 0.25), rough=0.88, normal_strength=0.5, sheen=0.15)
    material("cushion_teal", tex="teal.png", normal="teal_n.png", tile=(0.25, 0.25), rough=0.92, normal_strength=0.5, sheen=0.2)
    material("cushion_taupe", tex="taupe.png", normal="taupe_n.png", tile=(0.3, 0.3), rough=0.92, normal_strength=0.5, sheen=0.2)
    material("piping", (236, 234, 226), rough=0.7)
    material("sailcloth", tex="sailcloth.png", normal="sailcloth_n.png", tile=(0.3, 0.3), rough=0.7, normal_strength=0.3)
    material("rope", tex="rope.png", normal="rope_n.png", tile=(0.09, 0.04), rough=0.85)
    material("rope_plain", tex="rope_plain.png", normal="rope_plain_n.png", tile=(0.09, 0.04), rough=0.85)
    material("solar", tex="solar.png", rough=0.12, coat=1.0)
    material("furuno", tex="furuno.png", rough=0.3)
    material("speed", tex="speed.png", rough=0.3)
    material("depth", tex="depth.png", rough=0.3)
    material("lifesling", tex="lifesling.png", rough=0.6)
    material("bag_white", (228, 228, 226), rough=0.6)
    material("letter_white", (228, 226, 220), rough=0.35, coat=0.5)
    material("letter_tan", (206, 192, 164), rough=0.35, coat=0.5)
    material("sticker_blue", (24, 70, 160), rough=0.4)
    material("lens_red", (150, 10, 8), rough=0.1, coat=1)
