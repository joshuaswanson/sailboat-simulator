"""Hull, bulwarks, deck, cabin trunk and cockpit. x forward from the sternpost, y to port, z up from the design waterline (inches)."""
import json
from pathlib import Path

import bmesh

from lib import *

HERE = Path(__file__).parent
D = np.load(HERE / "hull.npz")
UP, FIN, HEEL = D["up"] / INCH, D["fin"] / INCH, int(D["heel"])
UX = UP[:, 0, 0]
LOA = UX[-1]
sheer_y, sheer_z = pchip(D["x"] / INCH, D["sheer_y"] / INCH), pchip(D["x"] / INCH, D["sheer_z"] / INCH)
deck_side_z, boot_top_z = pchip(D["x"] / INCH, D["deck_z"] / INCH), pchip(D["x"] / INCH, D["boot_z"] / INCH)
BOOT_BOTTOM = 3.5

def hull_y(x, z):
    x = float(np.clip(x, UX[0], UX[-1]))
    i = int(np.clip(np.searchsorted(UX, x), 1, len(UX) - 1))
    t = (x - UX[i - 1]) / (UX[i] - UX[i - 1])
    a, b = (np.interp(z, UP[k, :, 2], UP[k, :, 1]) for k in (i - 1, i))
    return a * (1 - t) + b * t

def on_hull(side):
    def f(x, z, h=0.0):
        e = 1.5
        y = hull_y(x, z)
        dx = (hull_y(min(x + e, LOA), z) - hull_y(max(x - e, 0), z)) / (min(x + e, LOA) - max(x - e, 0))
        dz = (hull_y(x, z + e) - hull_y(x, z - e)) / (2 * e)
        n = np.array([-dx, 1, -dz])
        n /= np.linalg.norm(n)
        return (x + n[0] * h, side * (y + n[1] * h), z + n[2] * h)
    return f

def deck_half(x):
    return max(hull_y(x, float(deck_side_z(x))) - 1.5, 0.0)

def deck_z(x, y):
    half = max(deck_half(x), 1.0)
    return float(deck_side_z(x)) + 0.055 * half * (1 - min(abs(y) / half, 1) ** 2)

def on_deck(x, y, h=0.0):
    return (x, y, deck_z(x, y) + h)

def build_hull():
    rows = []
    for s in UP:
        prof, sheer = s[0, 2], s[-1, 2]
        a = np.clip(BOOT_BOTTOM, prof, sheer)
        b = np.clip(float(boot_top_z(s[0, 0])), a, sheer)
        z = np.r_[np.linspace(prof, a, 24), np.linspace(a, b, 5)[1:], b + (sheer - b) * np.linspace(0, 1, 44)[1:]]
        y = pchip(s[:, 2], s[:, 1])(z) if sheer - prof > 0.5 else np.interp(z, s[:, 2], s[:, 1])
        rows.append(np.c_[np.full(len(z), s[0, 0]), y, z])
    P = np.array(rows)
    mats = ["bottom_black", "boot_cream", "hull_green"]
    for side in (1, -1):
        Q = P * [1, side, 1]
        grid(f"Hull topsides {'port' if side > 0 else 'starboard'}", Q, mats, flip=side > 0, sharp=60,
             face_mat=lambda i, j: 0 if j < 23 else 1 if j < 27 else 2)
    build_keel()
    centre = P[:, 0]
    for name, sel in (("Stem band", centre[:, 0] > 330), ("Stern band", centre[:, 0] < 73)):
        c = resample(centre[sel], 160)
        w = np.maximum(c[:, 1:2], 0.7)
        c = c * [1, 0, 1]
        t = np.gradient(c[:, [0, 2]], axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        out = np.c_[t[:, 1], 0 * t[:, 0], -t[:, 0]]
        out = np.where(out[:, 2:3] > 0, -out, out)
        prof = [(-1, 0), (-0.75, 0.32), (0, 0.42), (0.75, 0.32), (1, 0)]
        pts = np.array([[p + np.array([0, a * ww[0], 0]) + o * h for a, h in prof] for p, ww, o in zip(c, w, out)])
        grid(name, pts, ["hull_green", "bottom_black"], sharp=60, face_mat=lambda i, j, c=c: 0 if c[i, 2] > BOOT_BOTTOM else 1)

APERTURE = [(75.3, -8.0), (85.7, -11.9), (89.2, -17.9), (86.8, -20.3), (86.8, -24.6), (89.2, -25.1), (89.2, -32.2), (83.3, -36.2), (74.0, -41.5), (60, -41.5), (60, -4), (75.3, -4)]

def build_keel():
    """Closed solid, so the propeller aperture can be cut from it."""
    section = np.concatenate([FIN, FIN[:, ::-1] * [1, -1, 1]], 1)
    faces, n, m = [], *section.shape[:2]
    for i in range(n - 1):
        faces += [(i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m) for j in range(m)]
    half = m // 2
    for i, turn in ((0, 1), (n - 1, -1)):
        faces += [(i * m + j, i * m + j + 1, i * m + m - 2 - j, i * m + m - 1 - j)[::turn] for j in range(half - 1)]
    keel = add_mesh("Keel", section.reshape(-1, 3), faces, "bottom_black", sharp=50)
    outline = fillet(np.array([(x, 0, z) for x, z in APERTURE]), 1.2, 4)
    k = len(outline)
    verts = [(x, y, z) for y in (-8, 8) for x, _, z in outline]
    cutter = add_mesh("Aperture cutter", verts, [tuple(range(k)), tuple(range(2 * k - 1, k - 1, -1))] + [(j, (j + 1) % k, k + (j + 1) % k, k + j) for j in range(k)], "bottom_black")
    for ob in (keel, cutter):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(ob.data)
        bm.free()
    mod = keel.modifiers.new("Aperture", "BOOLEAN")
    mod.object, mod.operation, mod.solver = cutter, "DIFFERENCE", "EXACT"
    bpy.context.view_layer.update()
    cut = bpy.data.meshes.new_from_object(keel.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    keel.modifiers.clear()
    keel.data = cut
    cut.set_sharp_from_angle(angle=radians(35))
    bpy.data.objects.remove(cutter)

def build_bulwark():
    xs = np.r_[np.linspace(3.2, 20, 24), np.linspace(24, 460, 150), np.linspace(463, LOA - 3.5, 30)]
    for side in (1, -1):
        pts = []
        for x in xs:
            zs, zd = float(sheer_z(x)), float(deck_side_z(x))
            half = deck_half(x)
            col = [(x, side * max(hull_y(x, z) - 1.5, 0), z) for z in np.linspace(zs, zd + 1.0, 5)]
            col += [(x, side * max(half - 0.35, 0), zd + 0.35), (x, side * max(half - 1.1, 0), zd + 0.04)]
            pts.append(col)
        grid("Bulwark inside", pts, "white_paint", flip=side < 0, sharp=60)
    path_x = np.r_[np.linspace(0, 12, 30), np.linspace(13, 470, 220), np.linspace(472, LOA - 4.0, 16)]
    prof = [(-1.15, 0), (-1.35, 0.35), (-1.3, 0.9), (-0.9, 1.3), (0, 1.45), (0.9, 1.3), (1.3, 0.9), (1.35, 0.35), (1.15, 0)]
    for side in (1, -1):
        y = np.array([max(float(sheer_y(x)) - 0.55, 0) for x in path_x])
        path = np.c_[path_x, side * y, sheer_z(path_x)]
        s, u = path_axes(path)
        P = []
        for p, a, b, half in zip(path, s, u, y):
            extra = float(np.interp(p[0], [66, 74, 150, 156], [0, 0.9, 0.9, 0]))
            row = [p + a * (w - (extra if w < 0 else 0) if side < 0 else w + (extra if w > 0 else 0)) + b * h for w, h in prof]
            P.append([[q[0], side * max(side * q[1], 0), q[2]] for q in row])
        P = np.array(P)
        P = np.concatenate([P, P[-1:].mean(1, keepdims=True).repeat(P.shape[1], 1)])
        grid("Cap rail", P, "mahogany", closed=True, flip=False, sharp=60)
    box("Stern cap block", (2.6, 5.5, 1.35), "mahogany", (0.6, 0, float(sheer_z(0)) + 0.72), bevel=0.5, grain="y")

def build_rubrail():
    zr = pchip([69.7, 123.6, 185, 250.8, 335, 421.6], [33.6, 30.6, 29.3, 29.9, 34.7, 43.6])
    xs = np.linspace(69.7, 421, 180)
    for side in (1, -1):
        f = on_hull(side)
        base = np.array([f(x, float(zr(x))) for x in xs])
        out = np.array([f(x, float(zr(x)), 1.0) for x in xs]) - base
        up = np.cross(path_axes(base)[0] * 0 + np.gradient(base, axis=0), out)
        up /= np.linalg.norm(up, axis=1, keepdims=True)
        up *= np.sign(up[:, 2:3])
        k = np.minimum(1, np.sqrt(np.clip(np.minimum(xs - 69.7, 421 - xs) / 2.2, 0.02, 1)))
        body = [(-0.2, 1.25), (0.75, 1.0), (1.05, 0.6), (1.05, -0.6), (0.75, -1.0), (-0.2, -1.25)]
        strip = [(0.95, 0.55), (1.32, 0.38), (1.45, 0), (1.32, -0.38), (0.95, -0.55)]
        sweep("Rubrail", base, out, up, body, "hull_green", taper=k)
        sweep("Rubrail strip", base[3:-3], out[3:-3], up[3:-3], strip, "stainless", taper=k[3:-3])

def oval(w, h, seg=40):
    return rounded_rect(w, h, min(w, h) / 2 - 0.001, seg // 4)

def slanted(outline, cx, cz, slope):
    a = np.arctan(slope)
    R = np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]])
    return outline @ R + [cx, cz]

def sheer_slope(x):
    return float(sheer_z(x + 2) - sheer_z(x - 2)) / 4

def build_hull_openings():
    for side in (1, -1):
        f = on_hull(side)
        for cx, cz, w, h in ((264.0, 24.0, 14.5, 7.6), (391.8, 34.7, 14.0, 7.6)):
            o = slanted(rounded_rect(w, h, 1.7, 8), cx, cz, 0.35 * sheer_slope(cx))
            patch("Hull port", f, o, "dark_glass", 0.05, rings=7)
            ring("Hull port edge", f, o, [(-0.05, 0.02), (0.02, 0.14), (0.22, 0.12), (0.34, 0.01)], "hull_green")
        frame = [(-0.15, -0.1), (0.0, 0.35), (0.45, 0.5), (0.95, 0.38), (1.15, 0.0)]
        for x, w, h, dz in ((129, 5.0, 1.0, 3.6), (177.5, 5.0, 1.0, 3.6), (225.8, 5.0, 1.0, 3.6)):
            o = slanted(oval(w, h), x, float(sheer_z(x)) - dz, sheer_slope(x))
            patch("Scupper", f, o, "white_paint", 0.03, rings=3)
            ring("Scupper lip", f, o, [(-0.05, 0.02), (0.05, 0.18), (0.4, 0.18), (0.55, 0.0)], "hull_green")
        for x, w, h, dz in ((18.6, 5.2, 1.7, 4.5), (466, 6.0, 2.0, 4.1), (264.8, 2.2, 2.0, 4.2)):
            o = slanted(oval(w, h) if w > 3 else rounded_rect(w, h, 0.8, 8), x, float(sheer_z(x)) - dz, sheer_slope(x))
            patch("Hawse opening", f, o, "white_paint", 0.03, rings=3)
            patch("Hawse shade", f, o * [1, 0.45] + [0, o.mean(0)[1] * 0.55 + h * 0.27], "shadow", 0.05, rings=3)
            ring("Hawse casting", f, o, frame, "weathered_bronze")
            inner = lambda a, b, h, side=side: (a, side * (hull_y(a, b) - 1.52 - h), b)
            patch("Hawse opening inside", inner, o, "shadow", 0.03, rings=3)
            ring("Hawse casting inside", inner, o, frame, "verdigris")
        for x, z in ((6.5, 47.6), (9.5, 45.0), (14, 24.5), (68, 11.5), (86, 12)):
            patch("Through-hull", f, oval(0.7, 0.7) + [x, z], "shadow", 0.12, rings=2)
            ring("Through-hull flange", f, oval(0.7, 0.7) + [x, z], [(0, 0.12), (0.4, 0.15), (0.6, 0)], "bronze")

def flat_letters(contours):
    """Triangulate contour loops (inches) with holes, cut finely enough to wrap a curved hull."""
    cu = bpy.data.curves.new("letters", "CURVE")
    cu.dimensions, cu.fill_mode = "2D", "BOTH"
    for c in contours:
        sp = cu.splines.new("POLY")
        sp.points.add(len(c) - 1)
        sp.points.foreach_set("co", np.c_[np.array(c), np.zeros(len(c)), np.ones(len(c))].ravel())
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new("letters", cu)
    bpy.context.scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(ob)
    bm = bmesh.new()
    bm.from_mesh(me)
    lo = [min(v.co[k] for v in bm.verts) for k in (0, 1)]
    hi = [max(v.co[k] for v in bm.verts) for k in (0, 1)]
    for k in (0, 1):
        for c in np.arange(lo[k] + 1.2, hi[k], 1.2):
            n = [0, 0, 0]
            n[k] = 1
            co = [0, 0, 0]
            co[k] = c
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=n)
    seen, verts, faces = {}, [], []
    for f in bm.faces:
        ids = []
        for v in f.verts:
            key = (round(v.co.x, 4), round(v.co.y, 4))
            if key not in seen:
                seen[key] = len(verts)
                verts.append(key)
            ids.append(seen[key])
        if len(set(ids)) > 2:
            faces.append(list(dict.fromkeys(ids)))
    bm.free()
    return np.array(verts), faces

def build_lettering():
    data = json.loads((HERE / "lettering.json").read_text())
    stern = lambda x: np.interp(x, [14, 70], [33.0, 27.2])
    bow = lambda x: np.interp(x, [419, 472], [38.8, 47.6])

    def path(line, x0, x1):
        xs = np.linspace(x0, x1, 600)
        p = np.array([(x, hull_y(x, float(line(x))), float(line(x))) for x in xs])
        return xs, arc_length(p)
    for key, mat in (("name", "letter_white"), ("town", "letter_tan")):
        uv, faces = flat_letters(data[key])
        s, h = uv[:, 0], 11 - uv[:, 1]
        places = [("stern", stern, 13.0, 71.0, 1.0)]
        if key == "name":
            places.append(("bow", bow, 414.2, 476.7, 0.915))
        for where, line, x0, x1, k in places:
            xs, arc = path(line, x0, x1)
            for side in (1, -1):
                q = s * k if side < 0 else arc[-1] - s * k
                if where == "bow" and side < 0:
                    q = q + 0.4
                f = on_hull(side)
                x = np.interp(q, arc, xs)
                pts = [f(a, float(line(a)) + b * k, 0.03) for a, b in zip(x, h)]
                add_mesh(f"Lettering {key} {where}", pts, faces if side < 0 else [t[::-1] for t in faces], mat)

# ---------- deck

COAMING_OUT = [(162.3, 50), (139, 49.4), (113.5, 46.8), (95, 42.6), (84, 38), (76, 32.2), (71, 24), (67.6, 13), (66.3, 0)]
COAMING_IN = [(162.3, 39), (139, 38.8), (113.5, 38.4), (98, 37.0), (88, 33.6), (80.6, 28.6), (75.8, 21), (72.6, 11.5), (71.5, 0)]
WELL = [(162.3, 13), (139, 13), (114, 13), (104.5, 19), (98, 22), (92.5, 20), (88.3, 13.5), (86.5, 7), (86, 0)]
SEAT_Z, SOLE_Z = 31.0, 15.0
coaming_z = pchip([62, 72, 94, 119, 145, 165], [47.6, 46.6, 44.4, 43.3, 43.7, 44.6])

def loop(half, per=8):
    """Full plan curve from starboard forward, round the stern, to port forward."""
    pts = [(x, -y) for x, y in half] + [(x, y) for x, y in half[-2::-1]]
    return catmull(pts, per)

def build_deck():
    xs = np.unique(np.r_[np.linspace(2, 30, 30), np.linspace(30, 164, 140), np.linspace(164, 470, 120), np.linspace(470, LOA - 3, 20)])
    mid = loop([((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for a, b in zip(COAMING_OUT, COAMING_IN)])
    half = mid[: len(mid) // 2 + 1][::-1]
    for side in (1, -1):
        pts = []
        for x in xs:
            outer = deck_half(x)
            inner = float(np.interp(x, half[:, 0], -half[:, 1])) if half[0, 0] < x < 163 else 0.0
            margin = max(outer - 1.0, inner)
            ys = np.r_[np.linspace(inner, margin, 13), outer]
            pts.append([on_deck(x, side * y) for y in ys])
        grid("Deck", pts, ["deck_nonskid", "white_paint"], flip=side < 0, sharp=60, face_mat=lambda i, j: 1 if j == 12 else 0)
    seams = {"Lazarette hatch": [(18.5, -14), (41, -14), (41, 14), (18.5, 14)]}
    for s in (1, -1):
        seams[f"Foredeck locker {s}"] = [(401, s * 9.5), (401, s * 31), (424, s * 26.5), (434, s * 21), (434, s * 9.5)]
    for name, c in seams.items():
        p = np.array(c + [c[0]], float)
        q = np.vstack([np.linspace(a, b, 14)[:-1] for a, b in zip(p, p[1:])])
        ring(name + " seam", on_deck, q, [(-0.07, 0.015), (0.07, 0.015)], "shadow")
    for x, y, a in ((18.5, 8, 0), (18.5, -8, 0), (406, 30.2, 78), (426, 25.6, 72), (406, -30.2, -78), (426, -25.6, -72)):
        box("Hatch hinge", (3.4, 1.1, 0.16), "stainless", on_deck(x, y, 0.08), (0, 0, a), 0.05)
    for x, y in ((37.5, 0), (415, 12), (415, -12)):
        box("Flush latch", (2.8, 3.4, 0.14), "stainless", on_deck(x, y, 0.07), bevel=0.05)
        ring("Flush latch ring", on_deck, oval(1.5, 1.8) + [x, y], [(-0.1, 0.15), (0, 0.22), (0.1, 0.15)], "aluminium")
    for s in (1, -1):
        o = slanted(rounded_rect(9.5, 4.2, 0.5), 383, s * 15, 0)
        patch("Deck prism", on_deck, o, "dark_glass", 0.12, rings=3)
        ring("Deck prism frame", on_deck, o, [(-0.1, 0.1), (0, 0.32), (0.7, 0.3), (0.85, 0)], "verdigris")

# ---------- cabin trunk

CABIN_BASE = [(162.3, 50), (190, 50), (215, 49.3), (240, 47.7), (263, 45.6), (290, 42.6), (311.4, 39.9), (335, 35.7), (350, 32.4), (359, 29.6), (362.8, 25), (364.6, 14), (365.2, 0)]
CABIN_TOP = [(162.3, 48.9), (190, 48.9), (215, 48.2), (240, 46.6), (263, 44.5), (290, 41.5), (311.4, 38.7), (333, 34.7), (346, 31.7), (353.4, 29.0), (356.4, 25), (358.3, 14), (359, 0)]
trim_side_z = pchip([162, 200, 226, 290, 353], [49.2, 49.9, 50.4, 51.9, 53.0])
crown_z = pchip([160, 220, 290, 315, 334], [65.0, 65.2, 64.8, 64.0, 62.6])
_base, _top = (np.array(catmull(c, 10)) for c in (CABIN_BASE, CABIN_TOP))

def trim_z(x, y):
    front = np.clip((x - 346) / 9, 0, 1)
    return float(trim_side_z(min(x, 353))) + front * 3.6 * (1 - min(abs(y) / 29, 1) ** 2.2)

def cabin_loop():
    top = np.vstack([_top * [1, -1], _top[-2::-1]])
    base = np.vstack([_base * [1, -1], _base[-2::-1]])
    return base, top

def on_cabin(side):
    def f(x, z, h=0.0):
        zd, zt = deck_z(x, np.interp(x, _base[:110, 0], _base[:110, 1])), trim_z(min(x, 345), 40)
        k = (z - zd) / (zt - zd)
        y = lambda q: np.interp(q, _base[:85, 0], _base[:85, 1]) * (1 - k) + np.interp(q, _top[:85, 0], _top[:85, 1]) * k
        dy = (y(x + 1) - y(x - 1)) / 2
        n = np.array([-dy, 1, 0.1])
        n /= np.linalg.norm(n)
        return (x + n[0] * h, side * (y(x) + n[1] * h), z + n[2] * h)
    return f

def roof_profile(v):
    return (1 - (1 - np.clip(v, 0, 1)) ** 2.5) ** 0.78

def build_cabin():
    base, top = cabin_loop()
    wall = []
    for b, t in zip(base, top):
        zb, zt = deck_z(*b), trim_z(*t)
        out = np.array(b) - [min(b[0], 300), 0]
        out = out / np.linalg.norm(out)
        col = [(b[0] + out[0] * 1.2, b[1] + out[1] * 1.2, zb + 0.03), (b[0] + out[0] * 0.35, b[1] + out[1] * 0.35, zb + 0.3)]
        for k in np.linspace(0.12, 1, 7):
            col.append((b[0] + (t[0] - b[0]) * k, b[1] + (t[1] - b[1]) * k, zb + (zt - zb) * k))
        wall.append(col)
    grid("Cabin sides", wall, "white_paint", sharp=60, flip=False)

    vs = np.r_[np.linspace(0, 0.3, 16) ** 1.0, np.linspace(0.33, 1, 16)]
    roof = []
    for t in top:
        xr = min(t[0], 334.0)
        zt, zr = trim_z(*t), float(crown_z(xr))
        roof.append([(t[0] + (xr - t[0]) * v, t[1] * (1 - v), zt + (zr - zt) * roof_profile(v)) for v in vs])
    roof_ob = grid("Cabin roof", roof, "cabin_cream", sharp=60)
    tree = tree_of(roof_ob)

    path = np.array([(t[0], t[1], trim_z(*t) + 0.1) for t in top])
    side, up = path_axes(path)
    prof = [(0.3, 0.85), (-0.45, 0.8), (-0.95, 0.4), (-1.05, 0), (-0.95, -0.4), (-0.45, -0.8), (0.3, -0.85)]
    sweep("Cabin trim", path, side, up, prof, "honey", sharp=60)

    ys = np.linspace(-48.9, 48.9, 90)
    section = np.array([(161.9, y, section_z(abs(y))) for y in ys])
    for s in (1, -1):
        p = section[(ys * s) > 12.4]
        sd, u = path_axes(p, up=(1, 0, 0))
        prof = [(-1.0, 0.4), (0.75, 0.4), (0.75, -0.7), (0.4, -1.0), (-0.7, -1.0), (-1.0, -0.7)]
        P = [[q + np.array([w[1], 0, 0]) + a * (w[0] if a[2] > 0 else -w[0]) for w in prof] for q, a in zip(p, sd)]
        grid("Bulkhead arch trim", P, "honey", closed=True, sharp=50)
        end = p[-1] if s > 0 else p[0]
        lathe("Arch trim scroll", [(0, -1.1), (1.0, -1.1), (1.2, -0.8), (1.2, 0.3), (0, 0.4)], "honey", end + [0, 0, -0.3], (1, 0, 0))

    ports = ((187, 14.3, 6.9), (226.2, 14.3, 6.9), (281, 14.2, 6.9), (328.3, 13.8, 6.6))
    for side_ in (1, -1):
        f = on_cabin(side_)
        for cx, w, h in ports:
            cz = trim_z(cx, 40) - 6.1
            slope = float(trim_side_z(cx + 5) - trim_side_z(cx - 5)) / 10
            o = slanted(rounded_rect(w - 2.6, h - 1.0, 1.1, 7), cx, cz, slope)
            patch("Portlight glass", f, o, "dark_glass", 0.1, rings=4)
            ring("Portlight frame", f, o, [(-0.15, 0.08), (0, 0.25), (0.35, 0.95), (0.85, 1.05), (1.25, 0.75), (1.3, 0)], "verdigris")
    return tree

def section_z(y):
    v = 1 - min(y / 48.9, 1)
    zt = float(trim_side_z(162.3))
    return zt + (float(crown_z(162.3)) - zt) * roof_profile(v)

# ---------- cockpit

def build_cockpit():
    outer, inner, well = loop(COAMING_OUT), loop(COAMING_IN), loop(WELL)
    P = []
    for o, n in zip(outer, inner):
        z0, z1 = deck_z(*o), float(coaming_z(o[0])) - 0.8
        d = (o - n) / np.linalg.norm(o - n)
        P.append([(*(o + d * 1.2), z0 + 0.03), (*(o + d * 0.4), z0 + 0.35), (*o, z0 + 1.1), (*o, z1)])
    grid("Coaming outside", P, "white_paint", sharp=60, flip=True)
    P = []
    for n, w in zip(inner, well):
        z1 = float(coaming_z(n[0])) - 0.8
        d = (n - w) / np.linalg.norm(n - w)
        P.append([(*n, z1), (*(n - d * 0.3), SEAT_Z + 1.2), (*(n - d * 0.7), SEAT_Z + 0.35), (*(n - d * 1.6), SEAT_Z),
                  (*(w + d * 1.0), SEAT_Z), (*(w + d * 0.3), SEAT_Z - 0.3), (*w, SEAT_Z - 1.0), (*w, SOLE_Z - 0.5)])
    grid("Cockpit moulding", P, "white_paint", sharp=50, flip=True)
    P = []
    for o, n in zip(outer, inner):
        d = (o - n) / np.linalg.norm(o - n)
        z = float(coaming_z(o[0]))
        a, b = o + d * 0.7, n - d * 0.6
        P.append([(*(a - d * 0.4), z - 0.8), (*a, z - 0.45), (*(a - d * 0.1), z + 0.1), (*(a - d * 0.6), z + 0.4), (*((a + b) / 2), z + 0.55),
                  (*(b + d * 0.6), z + 0.4), (*(b + d * 0.1), z + 0.1), (*b, z - 0.45), (*(b + d * 0.4), z - 0.8)])
    grid("Coaming cap", P, "honey", closed=True, sharp=60)
    xs = np.linspace(86.2, 162.3, 60)
    hw = well[: len(well) // 2 + 1]
    wy = lambda x: float(np.interp(x, hw[::-1, 0], -hw[::-1, 1]))
    grid("Cockpit sole", [[(x, t * wy(x), SOLE_Z) for t in np.linspace(-1, 1, 9)] for x in xs], "teak_sole", flip=True,
         uv=np.array([[(x, t * wy(x)) for t in np.linspace(-1, 1, 9)] for x in xs]))

    for s in (1, -1):
        rows = []
        for k in np.linspace(0, 1, 40):
            col = []
            ytop = 11.4 + (48.9 - 11.4) * k
            ztop = section_z(ytop) - 0.2
            for r in np.linspace(0, 1, 24):
                z = SOLE_Z - 0.5 + (ztop - SOLE_Z + 0.5) * r
                edge = 8.6 + (z - 24) / 42 * 2.9 if z > 24 else 0.0
                col.append((162.1, s * (edge + (48.9 - edge) * k), z))
            rows.append(col)
        grid("Companionway bulkhead", rows, "white_paint", flip=s < 0, sharp=60)
        jamb = np.array([(161.3, s * (8.6 + (z - 24) / 42 * 2.9), z) for z in np.linspace(24, 68.5, 12)])
        prof = [(-0.9, 0.9), (0.7, 0.9), (1.1, 0.6), (1.1, -0.3), (0.7, -0.6), (-0.9, -0.6)]
        P = [[p + [-h, s * w, 0] for w, h in prof] for p in jamb]
        P = [np.array(P[0]).mean(0, keepdims=True).repeat(6, 0), *P, np.array(P[-1]).mean(0, keepdims=True).repeat(6, 0)]
        grid("Companionway jamb", P, "honey", closed=True, sharp=50)
        cx = 138
        o = oval(15, 5.4) + [cx, 37.4]
        inside = lambda a, b, h, s=s: (a, s * (float(np.interp(a, inner[:60][::-1, 0], -inner[:60][::-1, 1])) - 0.15 - h), b)
        patch("Coaming cubby", inside, o, "shadow", 0.05, rings=3)
        ring("Coaming cubby lip", inside, o, [(-0.2, 0.0), (0, 0.25), (0.5, 0.2), (0.7, 0)], "white_paint")
    box("Companionway sill", (2.4, 20, 1.0), "mahogany", (160.8, 0, 24.2), grain="y")
    for k, (z0, z1) in enumerate(((24.8, 38.4), (38.6, 52.3), (52.5, 66.5))):
        half = 8.6 + ((z0 + z1) / 2 - 24) / 42 * 2.9
        box("Washboard", (0.9, 2 * half, z1 - z0), "red_panel", (161.6, 0, (z0 + z1) / 2), bevel=0.12, grain="y")
        box("Washboard panel", (0.5, 2 * half - 5, z1 - z0 - 4.5), "red_panel", (161.15, 0, (z0 + z1) / 2), bevel=0.2, grain="y")
    lathe("Washboard pull", [(0, 0.5), (0.45, 0.5), (0.6, 0.2), (0.6, 0)], "bronze", (160.9, 0, 48), (-1, 0, 0), 16)

    box("Sliding hatch", (40, 27, 1.3), "cream_paint", (182, 0, 68.9), (0, 0, 0), 0.5)
    box("Sliding hatch lip", (1.6, 27.4, 2.3), "mahogany", (161.2, 0, 68.4), bevel=0.4, grain="y")
    box("Sliding hatch coaming", (45, 31, 4.2), "cream_paint", (185, 0, 66.2), bevel=0.5)
    box("Sea hood", (68, 38, 6.4), "cream_paint", (217, 0, 67.0), bevel=1.0, taper=(0.985, 0.97), segments=5)
    for k in (-1, 0, 1):
        y = k * 11.7
        P = [[(224.5 + sx * 23.2, y + sy * 5.6, 70.42 - 0.012 * abs(k)) for sy in (-1, 1)] for sx in (-1, 1)]
        t = np.array(TILE["solar"]) / INCH
        grid("Solar panel", P, "solar", uv=np.array([[(0, 0), (0, t[1])], [(t[0], 0), (t[0], t[1])]]), flip=True)
        box("Solar panel backing", (46.8, 11.4, 0.14), "bag_white", (224.5, y, 70.32), bevel=0.05)
