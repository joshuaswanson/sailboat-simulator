"""Deck, cockpit and underwater fittings."""
from hull_deck import *

rng = np.random.default_rng(7)

def bolt_base(at, r=1.5, mat="verdigris"):
    lathe("Deck flange", [(0, 0.32), (r * 0.6, 0.32), (r * 0.9, 0.22), (r, 0.0)], mat, at, seg=24)

def rail(name, pts, r, mat, bend=4.0, seg=14):
    return tube(name, fillet(pts, bend, 8), r, mat, seg)

def cowl_vent(x, y, z, heading, size=1.0, height=5.0, mat="cowl_patina"):
    """heading in degrees, 0 faces forward."""
    h = np.array([np.cos(radians(heading)), np.sin(radians(heading)), 0])
    up = np.array([0, 0, 1.0])
    base = np.array([x, y, z])
    R = 2.3 * size
    a = np.linspace(0, pi / 2, 14)
    path = [base + up * t for t in np.linspace(0, height * size, 6)]
    c = path[-1] + h * R
    path += [c + (-h * np.cos(t) + up * np.sin(t)) * R for t in a[1:]]
    path.append(path[-1] + h * 1.0 * size)
    path = np.array(path)
    t = np.linspace(0, 1, len(path))
    r = np.interp(t, [0, 0.25, 0.6, 0.9, 1], [2.05, 2.15, 2.75, 3.15, 3.35]) * size
    tube("Cowl vent", path, r, mat, 28, caps=False)
    tube("Cowl vent inside", path, r - 0.14 * size, "cowl_inside", 28, caps=False)
    tt, N, B = frames(path)
    lip = [path[-1] + (np.cos(q) * N[-1] + np.sin(q) * B[-1]) * (r[-1] - 0.05) for q in np.linspace(0, 2 * pi, 40)]
    tube("Cowl vent lip", lip, 0.14 * size, mat, 8, caps=False)
    lathe("Cowl vent flange", [(1.9 * size, 0.9), (2.3 * size, 0.75), (2.4 * size, 0.3), (3.1 * size, 0.22), (3.2 * size, 0)], "verdigris", base, seg=32)

def dorade(tree, x, y, heading):
    z = drop(tree, x, y)
    slope = (drop(tree, x + 3, y) - drop(tree, x - 3, y)) / 6
    box("Dorade box", (15.5, 9.8, 8.6), "cream_paint", (x, y, z + 2.9), (0, -np.degrees(np.arctan(slope)), 0), 0.7, taper=(0.76, 0.82), segments=5)
    cowl_vent(x + 2.2, y, z + 7.1, heading, 1.05, 4.4)
    lathe("Dorade drain", [(0, 0.1), (0.55, 0.1), (0.6, 0)], "shadow", (x - 6.6, y, z + 1.6), (-1, 0, 0.1), 16)

def winch(x, y, z, k=1.0, arm=30.0, wraps=0, mat="bronze"):
    """k=1 is the self-tailing primary (6.5 in base)."""
    prof = [(0, 0), (3.3, 0), (3.3, 1.35), (3.2, 1.45), (3.2, 1.55), (3.3, 1.65), (3.28, 2.2), (3.0, 2.7), (2.3, 3.2), (1.9, 3.7), (1.8, 4.0),
            (1.82, 5.6), (1.9, 5.8), (2.7, 6.05), (2.75, 6.25), (2.2, 6.4), (2.1, 6.5), (2.1, 6.65), (2.8, 6.75), (2.82, 6.95), (2.3, 7.3), (1.9, 7.45),
            (1.85, 7.7), (1.2, 8.05), (0.85, 8.12), (0.85, 7.6), (0, 7.6)]
    lathe("Winch", [(r * k, h * k) for r, h in prof], mat, (x, y, z), seg=48, sharp=28)
    lathe("Winch socket", [(0.85 * k, 7.9 * k), (0.8 * k, 8.18 * k), (0.55 * k, 8.18 * k), (0.5 * k, 7.7 * k)], "stainless", (x, y, z), seg=8, sharp=20)
    a = radians(arm)
    d = np.array([np.cos(a), np.sin(a), 0])
    p = np.array([x, y, z])
    pts = [p + d * 1.2 * k + [0, 0, 7.35 * k], p + d * 2.6 * k + [0, 0, 7.3 * k], p + d * 3.05 * k + [0, 0, 6.7 * k], p + d * 2.9 * k + [0, 0, 5.2 * k]]
    tube("Winch self-tailing arm", catmull(pts, 6), 0.42 * k, mat, 10, squash=1.6)
    if wraps:
        t = np.linspace(0, wraps, wraps * 26)
        rad = 1.95 * k + 0.22 + 0.25 * np.floor(t / 3.2) * 0.9
        h = 4.05 * k + 0.45 * (np.abs((t / 3.2) % 2 - 1) * 3.2)
        tube("Rope wraps", np.c_[x + rad * np.cos(2 * pi * t), y + rad * np.sin(2 * pi * t), z + h], 0.24, "rope", 8)

def rope_coil(at, width, height, turns, normal=(0, 1, 0), radius=0.24, mat="rope", spread=2.0):
    """Gasket-coil hanging from `at`."""
    n = np.array(normal, float) / np.linalg.norm(normal)
    side = np.cross([0, 0, 1], n)
    side /= np.linalg.norm(side)
    pts = []
    for k in range(turns):
        w, h = width * rng.uniform(0.75, 1.1), height * rng.uniform(0.9, 1.08)
        off = n * rng.normal(0, spread * 0.35) + side * rng.normal(0, width * 0.12)
        for a in np.linspace(0, 2 * pi, 22, endpoint=False):
            pinch = 0.45 + 0.55 * (0.5 - 0.5 * np.cos(a)) ** 0.7
            pts.append(np.array(at) + off + side * (np.sin(a) * w / 2 * pinch) - np.array([0, 0, 1]) * (h / 2 * (1 - np.cos(a))))
    tube("Rope coil", catmull(pts, 3), radius, mat, 7)
    c = np.array(at) - [0, 0, height * 0.17]
    t = np.linspace(0, 4, 90)
    tube("Rope coil hitch", c + np.outer(np.cos(2 * pi * t), side) * width * 0.36 + np.outer(np.sin(2 * pi * t), n) * spread * 0.62 + np.outer(t * 0.45 - 0.9, [0, 0, -1]), radius, mat, 7)

def cleat(at, length, heading, mat="verdigris"):
    a = radians(heading)
    d, up = np.array([np.cos(a), np.sin(a), 0]), np.array([0, 0, 1.0])
    p = np.array(at, float)
    bar = [p + d * length * t + up * (1.75 + 0.22 * (2 * t) ** 2) for t in np.linspace(-0.5, 0.5, 13)]
    tube("Cleat bar", bar, np.interp(np.abs(np.linspace(-0.5, 0.5, 13)), [0, 0.3, 0.5], [0.5, 0.42, 0.22]), mat, 12)
    for s in (-1, 1):
        q = p + d * s * length * 0.14
        tube("Cleat leg", [q, q + up * 0.4, q + up * 1.6], [0.62, 0.36, 0.42], mat, 10)
        box("Cleat foot", (2.0, 1.6, 0.25), mat, q + up * 0.12, (0, 0, heading), 0.1)

def block(at, r=1.25, facing=(0, 1, 0), mat="stainless"):
    f = np.array(facing, float)
    for s in (-1, 1):
        lathe("Block cheek", [(0, 0.12), (r * 0.8, 0.1), (r, 0)], mat, np.array(at) + f * 0.42 * s, f * s, 20)
    lathe("Block sheave", [(0, -0.35), (r * 0.92, -0.35), (r * 0.78, 0), (r * 0.92, 0.35), (0, 0.35)], "black_plastic", at, f, 20)

def turnbuckle(a, b, start=0.0, length=11.0):
    a, b = np.array(a, float), np.array(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    p = lambda t: a + d * (start + t)
    tube("Toggle", [p(0), p(1.6)], 0.36, "stainless", 10)
    tube("Turnbuckle", [p(1.4), p(1.8), p(3.4), p(3.8)], [0.2, 0.34, 0.34, 0.26], "stainless", 12)
    tube("Turnbuckle body", [p(3.6), p(3.9), p(length - 3.2), p(length - 2.9)], [0.26, 0.4, 0.4, 0.26], "stainless", 12)
    tube("Swage", [p(length - 3.2), p(length - 1.4), p(length - 1.1), p(length + 2.2)], [0.2, 0.2, 0.26, 0.24], "stainless", 12)

def pulpit():
    for s in (-1, 1):
        a = np.array([446, s * (deck_half(446) - 2.0), deck_z(446, 20)])
        bend = np.array([463.5, s * 21.5, 82.0])
        nose = [np.array([478, s * 16.5, 85.0]), np.array([489, s * 10.5, 87.0]), np.array([494.5, s * 4.5, 87.8])]
        bolt_base(a)
        rail("Pulpit leg", [a, a + [0, 0, 6], bend, nose[0], nose[1], nose[2], [495.2, 0, 87.9]], 0.62, "bronze", 6)
        b = np.array([467, s * (deck_half(467) - 1.6), deck_z(467, 8)])
        bolt_base(b)
        rail("Pulpit leg", [b, b + [0, 0, 6], [482, s * 14.4, 85.8]], 0.6, "bronze", 5)
        lo = a + (bend - a - [0, 0, 6]) * 0.52 + [0, 0, 6]
        rail("Pulpit lower rail", [lo, [471.5, s * 16.4, 73.4], [486, s * 8.8, 76.6], [492, s * 3.6, 77.6], [492.6, 0, 77.7]], 0.55, "bronze", 6)
    for s, m in ((1, "lens_red"), (-1, "verdigris")):
        box("Navigation light", (1.6, 2.2, 3.6), "black_plastic", (493.5, s * 3.4, 84.6), bevel=0.3)
        box("Navigation lens", (0.6, 1.8, 2.6), m, (494.5, s * 3.5, 84.6), bevel=0.2)

def pushpit():
    for s in (-1, 1):
        a = np.array([46.5, s * (deck_half(46.5) - 1.6), deck_z(46.5, 34)])
        b = np.array([14, s * (deck_half(14) - 1.6), deck_z(14, 14)])
        bend = np.array([31, s * 33.5, 72.6])
        bolt_base(a, 1.7, "bronze")
        bolt_base(b, 1.7, "bronze")
        rail("Pushpit rail", [a, bend, [17, s * 27.8, 74.4], [4, s * 18.5, 75.8], [-4.2, s * 8, 76.8], [-5.4, 0, 77]], 0.6, "bronze", 6)
        lo = a + (bend - a) * 0.52
        rail("Pushpit lower rail", [lo, [22, s * 27.8, 62.6], [9.5, s * 18.6, 63.8], [0.8, s * 7.4, 64.7], [-0.6, 0, 64.8]], 0.55, "bronze", 6)
        rail("Pushpit leg", [b, b + [-2, 0, 6], [4.5, s * 19.0, 75.6]], 0.55, "bronze", 5)
    w, h = 12.0, 24.0
    c = np.array([-2.6, -7.8, 66.5])
    nrm = np.array([0.80, -0.60, 0.03]); nrm /= np.linalg.norm(nrm)
    across = np.cross([0, 0, 1], nrm); across /= np.linalg.norm(across)
    up = np.cross(nrm, across)
    t = np.array(TILE["lifesling"]) / INCH
    for sgn, mat in ((1, "lifesling"), (-1, "bag_white")):
        P, U = [], []
        for v in np.linspace(0, 1, 16):
            row, ur = [], []
            for q in np.linspace(0, 1, 14):
                puff = 2.3 * (1 - abs(2 * q - 1) ** 3.5) * (1 - abs(2 * v - 1) ** 5) + 0.06
                row.append(c + across * (q - 0.5) * w + up * (v - 0.5) * h + nrm * sgn * puff)
                ur.append((q * t[0], v * t[1]))
            P.append(row); U.append(ur)
        grid("Lifesling bag", P, mat, uv=np.array(U), flip=sgn > 0, sharp=70)

STANCHIONS = ((106.5, False), (172.5, True), (194.5, True), (269, False), (338, False), (405.5, False))

def lifelines():
    tops = {}
    for s in (-1, 1):
        nodes_top, nodes_mid = [np.array([31, s * 33.5, 72.6])], [np.array([39, s * 36.6, 59.5])]
        for x, brace in STANCHIONS:
            y = s * (deck_half(x) - 1.7)
            z = deck_z(x, y)
            p = np.array([x, y, z])
            H = 26.6
            bolt_base(p, 1.7)
            tube("Stanchion", [p, p + [0, 0, 2.6], p + [0, 0, 2.8], p + [0, 0, H]], [0.75, 0.68, 0.52, 0.42], "verdigris", 14)
            for hz in (H, H * 0.5):
                lathe("Stanchion eye", [(0, -0.55), (0.45, -0.45), (0.7, 0), (0.45, 0.45), (0, 0.55)], "verdigris", p + [0, 0, hz], (1, 0, 0), 14)
            if brace:
                d = -1 if x < 185 else 1
                foot = np.array([x + d * 7.5, s * (deck_half(x + d * 7.5) - 1.7), deck_z(x + d * 7.5, y)])
                rail("Gate brace", [foot, foot + [-d * 1.6, 0, 12], p + [d * 1.2, 0, 19.5], p + [0, 0, 19.8]], 0.38, "verdigris", 4)
                bolt_base(foot, 1.3)
            nodes_top.append(p + [0, 0, H]); nodes_mid.append(p + [0, 0, H * 0.5])
        nodes_top.append(np.array([461, s * 22.3, 80.0])); nodes_mid.append(np.array([454.5, s * 24.0, 68.8]))
        for nodes in (nodes_top, nodes_mid):
            for k, (a, b) in enumerate(zip(nodes, nodes[1:])):
                q = np.linspace(0, 1, 9)
                sag = 0.012 * np.linalg.norm(b - a) * 4 * q * (1 - q) * (0.35 if k != 2 else 0.8)
                tube("Lifeline", a + np.outer(q, b - a) - np.outer(sag, [0, 0, 1]), 0.13, "wire", 7)
            for a, b in ((nodes[0], nodes[1]), (nodes[-1], nodes[-2])):
                d = (b - a) / np.linalg.norm(b - a)
                tube("Lifeline adjuster", [a + d * 0.6, a + d * 5.5], 0.24, "stainless", 8)
        tops[s] = nodes_top
    return tops

def anchor_gear():
    tip = np.array([494.5, 0, 66.6])
    tail = np.array([466.0, 0, deck_z(466, 0) + 3.6])
    d = (tip - tail) / np.linalg.norm(tip - tail)
    n = np.array([-d[2], 0, d[0]])
    L = np.linalg.norm(tip - tail)
    box("Bow roller plinth", (17, 5.5, 8), "white_paint", (467, 0, deck_z(466, 0) - 0.9), (0, -14, 0), 0.8, taper=(0.9, 0.75))
    prof = [(0, 0.4), (3, 2.2), (9, 5.0), (15, 6.2), (24, 5.6), (30, 4.4), (L, 3.6), (L + 0.6, 1.8), (L - 1.5, 0), (24, -2.6), (18, -2.8), (10, -1.0)]
    for y in (-3.1, -0.1, 2.9):
        cheek = [np.array([tail + d * a + n * b + [0, y + t, 0] for a, b in prof]) for t in (0.0, 0.22)]
        c = [q.mean(0, keepdims=True).repeat(len(prof), 0) for q in cheek]
        grid("Bow roller cheek", np.array([c[0], cheek[0], cheek[1], c[1]]), "stainless", closed=True, sharp=25)
    base = np.array([[tail + d * a + [0, y, 0] + n * (0.3) for y in (-3, 3)] for a in (0, L - 4)])
    grid("Bow roller floor", base, "stainless")
    for a in (L - 1.5, L - 11):
        lathe("Roller", [(0, -1.2), (1.5, -1.2), (0.9, 0), (1.5, 1.2), (0, 1.2)], "black_plastic", tail + d * a + n * 1.2 + [0, 1.45, 0], (0, 1, 0), 24)
        tube("Roller pin", [tail + d * a + n * 1.2 + [0, -3.5, 0], tail + d * a + n * 1.2 + [0, 3.5, 0]], 0.3, "stainless", 10)
    box("Registration sticker", (3.4, 0.02, 3.2), "sticker_blue", tail + d * (L - 8) + n * 2.2 + [0, -3.13, 0], (0, -np.degrees(np.arcsin(d[2])), 0), 0)

    y0 = 1.45
    shank = catmull([tail + d * 8 + n * 2.4, tail + d * 20 + n * 3.0, tail + d * 31 + n * 3.6, tip + d * 4 + n * 2.0, tip + d * 7.5 - n * 2.0], 8)
    ax, up = path_axes(shank)
    prof = [(-0.3, -1.1), (0.3, -1.1), (0.3, 1.1), (-0.3, 1.1)]
    k = np.interp(np.linspace(0, 1, len(shank)), [0, 0.6, 1], [0.75, 1.0, 1.5])
    P = np.array([[p + [0, w * 1.0 + y0, 0] + u * h * kk for w, h in prof] for p, u, kk in zip(shank, up, k)])
    P = np.concatenate([P[:1].mean(1, keepdims=True).repeat(4, 1), P, P[-1:].mean(1, keepdims=True).repeat(4, 1)])
    grid("Anchor shank", P, "galvanised", closed=True, sharp=30)
    heel, point = tip + d * 8.6 + n * 1.0, tip + np.array([-2.6, 0, -11.6])
    axis = (point - heel) / np.linalg.norm(point - heel)
    nn = np.array([-axis[2], 0, axis[0]])
    F = 17.0
    for off in (0.0, 0.35):
        P = []
        for t in np.linspace(0, 1, 14):
            half = 6.4 * (1 - t) ** 0.75 + 0.05 if t > 0.12 else 6.4 * (1 - 0.12) ** 0.75 * (0.86 + t * 1.2)
            P.append([heel + axis * F * t + np.array([0, q * half + y0, 0]) + nn * (1.6 * (1 - abs(q)) * (1 - 0.7 * t) + off) for q in np.linspace(-1, 1, 13)])
        grid("Anchor fluke", P, "galvanised", sharp=30, flip=off > 0)
    hoop = [heel + axis * 1.0 + np.array([0, y0 + 6.0 * np.cos(a), 0]) + nn * 0.2 + (-axis * 0.25 + np.array([-0.25, 0, 0.97])) * 9.5 * np.sin(a) for a in np.linspace(0, pi, 24)]
    tube("Anchor roll bar", hoop, 0.55, "galvanised", 12)

    start, end = tail + d * 8.5 + n * 2.3 + [0, y0, 0], np.array([419.5, 5.4, deck_z(420, 5) + 9.2])
    pts = np.array([start + (end - start) * t - np.array([0, 0, 1.6 * 4 * t * (1 - t)]) for t in np.linspace(0, 1, 60)])
    wheel = [end + [-3.4 * np.sin(a), 0, -3.4 + 3.4 * np.cos(a)] for a in np.linspace(0, 1.5 * pi / 2 + 0.6, 14)]
    chain(np.vstack([pts, wheel, wheel[-1] + np.array([[0.4, 0, -2.0], [0.6, 0, -4.0]])]))

def chain(path, wire=0.18, pitch=1.18):
    s = arc_length(path)
    link = [(0.36 * np.sign(np.cos(a)) * abs(np.cos(a)) ** 0.9, np.sin(a) * 0.42 + np.sign(np.sin(a)) * 0.36) for a in np.linspace(0, 2 * pi, 20, endpoint=False)]
    for k in range(int(s[-1] / pitch)):
        q = (k + 0.5) * pitch
        p = np.array([np.interp(q, s, path[:, j]) for j in range(3)])
        t = np.array([np.interp(q + 0.3, s, path[:, j]) - np.interp(q - 0.3, s, path[:, j]) for j in range(3)])
        t /= np.linalg.norm(t)
        a = np.array([0, 1.0, 0])
        b = np.cross(t, a); b /= np.linalg.norm(b)
        w = (a + b) / 2**0.5 if k % 2 else (a - b) / 2**0.5
        ring_pts = np.array([p + w * u + t * v for u, v in link + link[:1]])
        tube("Chain link", ring_pts, wire, "galvanised", 7, caps=False)

def windlass():
    x, y = 414.5, 1.0
    z = deck_z(x, y)
    prof = [(-7.8, 0), (-7.8, 1.0), (-6.6, 1.3), (-6.2, 6.2), (2.2, 12.6), (5.0, 12.4), (7.0, 10.0), (7.4, 1.3), (8.2, 1.0), (8.2, 0)]
    prof = [tuple(p) for p in fillet(np.array(prof), 0.9, 4)]
    P = []
    for w, inset in ((-1, 1.0), (-1, 0.35), (-0.86, 0), (0.86, 0), (1, 0.35), (1, 1.0)):
        half = 3.0
        P.append([(x + a * (1 - inset * 0.05), y + w * half * (1.3 if b < 1.2 else 1.0), z + b * (1 - inset * 0.03)) for a, b in prof])
    mid = lambda row: np.repeat(np.mean(row, 0, keepdims=True), len(row), 0)
    grid("Windlass housing", np.array([mid(P[0]), *P, mid(P[-1])]), "cream_paint", closed=True, sharp=40)
    hub = np.array([x + 3.0, y, z + 8.2])
    lathe("Windlass gypsy", [(0, 0), (3.1, 0), (3.6, 0.3), (3.4, 0.9), (2.5, 1.2), (2.5, 1.7), (3.4, 2.0), (3.6, 2.6), (3.1, 2.9), (2.0, 3.0), (2.0, 3.7), (1.3, 3.9), (0, 3.9)], "stainless", hub + [0, 3.0, 0], (0, 1, 0), 40)
    lathe("Windlass warping drum", [(0, 0), (2.6, 0), (2.7, 0.4), (1.9, 1.1), (1.7, 2.3), (1.9, 3.5), (2.7, 4.0), (2.6, 4.3), (0, 4.4)], "stainless", hub - [0, 3.0, 0], (0, -1, 0), 40)
    for a in (0, 90, 180, 270):
        r = radians(a + 20)
        tube("Windlass star handle", [hub + [0, 7.2, 0], hub + [np.cos(r) * 2.4, 7.2, np.sin(r) * 2.4]], [0.5, 0.34], "stainless", 10)
    horn = catmull([(x + 7.5, y, z + 14.6), (x + 3, y, z + 13.4), (x - 2.5, y, z + 11.6), (x - 5.5, y, z + 11.2)], 6)
    tube("Windlass cleat", horn, np.interp(np.linspace(0, 1, len(horn)), [0, 0.5, 1], [0.35, 0.75, 0.35]), "cream_paint", 12)
    lathe("Chain pipe", [(1.6, 0), (1.6, 0.25), (1.2, 0.35), (1.15, 3.4), (1.0, 3.4), (1.0, 0)], "verdigris", (x + 0.2, y + 4.4, z), seg=24)
    for s, m in ((1, "rubber_red"), (-1, "aluminium")):
        q = on_deck(403.5, y + s * 5.4)
        lathe("Foot switch", [(0, 0.85), (1.4, 0.85), (1.8, 0.5), (1.95, 0)], "black_plastic", q, seg=28)
        lathe("Foot switch button", [(0, 0.98), (0.6, 0.95), (0.7, 0.8)], m, q, seg=20)

def foredeck():
    for s in (1, -1):
        cowl_vent(448.5, s * 14.5, deck_z(448.5, 14.5), 180, 1.0, 5.4)
        cleat(on_deck(446, s * 6.8), 10.5, 0)
    lathe("Deck vent dome", [(0, 1.8), (1.3, 1.6), (2.2, 1.0), (2.6, 0.4), (3.2, 0.3), (3.3, 0)], "verdigris", on_deck(428, 17.5), seg=32)
    q = np.array(on_deck(437, 0))
    box("Staysail stay plate", (4.6, 3.2, 0.3), "stainless", q + [0, 0, 0.15], bevel=0.1)
    tube("Staysail stay eye", [q + [0.9 * np.cos(a), 0, 0.4 + 1.6 * np.sin(a)] for a in np.linspace(0, pi, 12)], 0.28, "stainless", 10)

def rudder_and_prop():
    x0, x1 = 51.6, 71.0
    prof_z = np.linspace(-55.0, -6.5, 24)
    a = np.linspace(0, 2 * pi, 40, endpoint=False)
    P = []
    for z in prof_z:
        row = []
        for t in a:
            c = 0.5 + 0.5 * np.cos(t)
            th = 1.55 * (4 * c * (1 - c)) ** 0.5 * (0.45 + 0.55 * c) * 1.3
            xx = x0 + (x1 - x0) * c
            zz = min(z, float(np.interp(xx, UP[:, 0, 0], UP[:, 0, 2])) - 0.7)
            row.append((xx, np.sign(np.sin(t)) * th, zz))
        P.append(row)
    mid = lambda r: [tuple(np.mean(r, 0))] * len(r)
    grid("Rudder", [mid(P[0]), *P], "bottom_black", closed=True, sharp=50)
    tube("Rudder stock", [(71.8, 0, -54), (71.8, 0, -5)], 0.9, "bronze", 16)
    box("Rudder heel bearing", (7, 2.6, 2.2), "bronze", (74.5, 0, -54.2), bevel=0.4)
    hub = np.array([82.0, 0, -23.5])
    ax = np.array([-1, 0, -0.05]); ax /= np.linalg.norm(ax)
    lathe("Propeller hub", [(0, 0), (1.5, 0), (1.7, 2.0), (1.5, 4.0), (0.9, 5.2), (0, 5.8)], "bronze", hub, ax, 24)
    lathe("Shaft bearing", [(1.9, -4), (1.9, -0.6), (0, -0.5)], "bronze", hub, ax, 24)
    for k in range(3):
        th = 2 * pi * k / 3
        rad = np.array([0, np.cos(th), np.sin(th)])
        tan = np.cross(ax, rad)
        P = []
        for r in np.linspace(1.3, 8.5, 12):
            q = (r - 1.3) / 7.2
            chord = 2.4 + 3.6 * np.sin(pi * min(q * 0.72 + 0.12, 1)) if q < 0.97 else 1.6
            pitch = np.arctan2(11.0 / (2 * pi), r)
            P.append([hub + ax * 2.2 + rad * r + (tan * np.cos(pitch) + ax * np.sin(pitch)) * chord * c for c in np.linspace(-0.5, 0.5, 8)])
        grid("Propeller blade", P, "bronze", sharp=60)

def cabin_top(tree):
    z = lambda x, y: drop(tree, x, y)
    for s in (1, -1):
        dorade(tree, 224.5, s * 33, 0 if s > 0 else 180)
        dorade(tree, 303, s * 19.5, 0)
        path = catmull([(238, s * 35.0, 0), (262, s * 32.4, 0), (288, s * 29.0, 0), (312, s * 25.2, 0), (337, s * 21.0, 0)], 26)
        path[:, 2] = [z(p[0], p[1]) for p in path]
        L = arc_length(path)
        feet = np.linspace(2.2, L[-1] - 2.2, 7)
        side, up = path_axes(path)
        P = []
        for p, l, sd, u in zip(path, L, side, up):
            dist = np.abs(feet - l).min()
            gap = np.clip((dist - 2.0) / 2.2, 0, 1)
            lo = 1.55 * (1 - (1 - gap) ** 2) ** 0.5 if gap > 0 else -0.25
            taper = np.clip(min(l, L[-1] - l) / 5.0, 0, 1)
            hi = 0.9 + 2.0 * taper**0.6
            lo = min(lo, hi - 0.5)
            prof = [(-0.55, lo), (0.55, lo), (0.62, (lo + hi) / 2), (0.55, hi - 0.25), (0.25, hi), (-0.25, hi), (-0.55, hi - 0.25), (-0.62, (lo + hi) / 2)]
            P.append([p + sd * a + u * b for a, b in prof])
        P = [np.repeat(np.mean(P[0], 0, keepdims=True), 8, 0), *P, np.repeat(np.mean(P[-1], 0, keepdims=True), 8, 0)]
        grid("Handrail", P, "honey", closed=True, sharp=50)
        out, inn, aft = np.array([304, s * 31.2, 0.0]), np.array([317.5, s * 21.5, 0.0]), np.array([298.5, s * 21.5, 0.0])
        for q in (out, inn, aft):
            q[2] = z(q[0], q[1])
            bolt_base(q, 1.7)
        rail("Mast pulpit", [out, out + [0.5, 0, 8], [303, s * 25.5, 91.5], [309, s * 24.3, 92.2], [316, s * 23.0, 91.8], inn], 0.6, "bronze", 4.5)
        rail("Mast pulpit leg", [aft, [303.2, s * 25.5, 90.4]], 0.55, "bronze", 3)
        for x, y in ((352, 5.2), (352, 14)):
            zz = z(x, s * y)
            box("Dinghy chock", (3.0, 5.2 if y < 9 else 4.4, 1.6 if y < 9 else 3.2), "grey_teak", (x, s * y, zz + (0.6 if y < 9 else 1.3)), (0, 12, 0), 0.25, grain="y")
        winch(173.5, s * 24, z(173.5, s * 24) - 0.1, 0.92, 200 if s > 0 else 160, wraps=4)
        tr = np.array([[q, s * (28.6 - 0.11 * (q - 262)), 0] for q in np.linspace(262, 284, 9)])
        tr[:, 2] = [z(a, b) + 0.2 for a, b in tr[:, :2]]
        sd, u = path_axes(tr)
        sweep("Staysail track", tr, sd, u, [(-0.6, -0.2), (0.6, -0.2), (0.6, 0.25), (0.3, 0.3), (0.3, 0.5), (-0.3, 0.5), (-0.3, 0.3), (-0.6, 0.25)], "aluminium", sharp=20)
        block(tr[5] + [0, 0, 2.2], 1.4)
    for cx, w, d in ((334.5, 19.5, 19.5), (270.5, 25.5, 25.5)):
        zz = max(z(cx + a, b) for a in (-d / 2, 0, d / 2) for b in (-w / 2, 0, w / 2))
        slope = (z(cx + 5, 0) - z(cx - 5, 0)) / 10
        surf = lambda a, b, h, cx=cx, zz=zz, slope=slope: (a - slope * h, b, zz + (a - cx) * slope * 0.8 + h)
        o = rounded_rect(d, w, 2.6, 8) + [cx, 0]
        ring("Hatch coaming", surf, o, [(1.6, -3.4), (1.5, 0.15), (1.0, 0.35), (0.3, 0.35)], "cream_paint")
        ring("Hatch frame", surf, o, [(0.5, 0.3), (0.5, 1.7), (0.2, 2.0), (-1.1, 2.1), (-1.3, 1.95)], "aluminium", sharp=30)
        patch("Hatch lens", surf, rounded_rect(d - 2.6, w - 2.6, 1.6, 8) + [cx, 0], "smoke_acrylic", 1.95, rings=4)
        for s in (1, -1):
            box("Hatch dog", (2.4, 1.3, 0.8), "black_plastic", surf(cx - d / 2 + 2.6, s * w * 0.27, 2.4), bevel=0.25)
    x, y = 206.5, -36.5
    zz = z(x, y)
    lathe("Smokehead base", [(5.6, -0.8), (5.6, 0.9), (4.6, 1.3)], "cream_paint", (x, y, zz), seg=40)
    lathe("Smokehead ring", [(4.7, 1.2), (4.6, 1.8), (3.6, 1.8), (3.3, 0.8), (1.9, 0.6), (0, 0.6)], "verdigris", (x, y, zz), seg=40)
    lathe("Smokehead cap", [(0, 3.0), (2.05, 3.0), (2.15, 2.8), (2.15, 2.4), (1.95, 2.35), (1.95, 0.6)], "black_plastic", (x, y, zz), seg=32)

    half = [(197.5, 51.3, 39.5), (197.5, 51.2, 50), (197.5, 49.8, 62), (197.5, 45.5, 73.5), (197.5, 37.5, 82), (197.5, 26, 87), (197.5, 14, 89.0), (197.5, 6.5, 89.2), (197.5, 3.6, 87.9), (197.5, 0, 87.4)]
    arch = catmull([(a, -b, c) for a, b, c in half] + [(a, b, c) for a, b, c in half[-2::-1]], 7)
    tube("Boom gallows", arch, 1.15, "cream_paint", 20)
    for s in (1, -1):
        for zz in (42, 48.2):
            q = np.array([197.5, s * 50.6, zz])
            box("Gallows bracket", (3.4, 0.5, 1.7), "cream_paint", q - [0, s * 0.8, 0], bevel=0.2)
            lathe("Gallows bolt", [(0, 0.35), (0.35, 0.3), (0.4, 0)], "stainless", q + [1.2, s * -0.4, 0], (0, s, 0), 6, sharp=20)
        cleat(on_deck(248, s * (deck_half(248) - 3)), 10, 0)
    tube("Folding step post", [(209.5, 53, deck_z(209.5, 53)), (209.5, 53, 56), (209.5, 53, 56.2), (209.5, 53, 57.6)], [0.75, 0.75, 1.0, 1.0], "stainless", 18)

def genoa_track():
    for s in (1, -1):
        xs = np.linspace(78, 172, 60)
        p = np.array([(x, s * (float(sheer_y(x)) - 0.9), float(sheer_z(x)) + 1.45) for x in xs])
        sd, u = path_axes(p)
        sweep("Genoa track", p, sd, u, [(-0.63, -0.1), (0.63, -0.1), (0.63, 0.1), (0.25, 0.14), (0.25, 0.34), (0.63, 0.38), (0.63, 0.52), (-0.63, 0.52), (-0.63, 0.38), (-0.25, 0.34), (-0.25, 0.14), (-0.63, 0.1)], "aluminium", sharp=20)
        for x in (112, 150):
            q = np.array([x, s * (float(sheer_y(x)) - 0.9), float(sheer_z(x)) + 2.0])
            box("Track car", (5.0, 1.7, 0.7), "stainless", q + [0, 0, 0.35], bevel=0.2)
            block(q + [0, 0, 2.5], 1.5)
        winch(64.5, s * (float(sheer_y(64.5)) - 1.6), float(sheer_z(64.5)) + 1.4, 0.56, 90 * s)
        box("Rail winch pad", (5.4, 5.0, 1.3), "honey", (64.5, s * (float(sheer_y(64.5)) - 1.9), float(sheer_z(64.5)) + 0.75), bevel=0.5)

def cockpit_fittings():
    for s in (1, -1):
        for x, k, wraps in ((119, 1.0, 9), (145.5, 0.86, 0)):
            y = s * (43.2 if x < 130 else 44.2)
            z = float(coaming_z(x)) + 0.5
            winch(x, y, z, k, 60 * s, wraps)
        o = np.array([81, s * 37.0])
        z = float(coaming_z(81))
        lathe("Winch pod", [(3.6, -8.6), (3.6, -0.7)], "white_paint", (o[0], o[1], z), seg=40)
        lathe("Winch pod cap", [(3.7, -0.8), (4.3, -0.45), (4.25, 0.1), (3.8, 0.45), (0, 0.55)], "honey", (o[0], o[1], z), seg=40)
        winch(o[0], o[1], z + 0.5, 0.84, 120 * s)
        rope_coil((116, s * 38.6, coaming_z(116) - 0.5), 7, 13, 6, (0, 1, 0))
        P = [(119 + 2.2, s * 43.2, coaming_z(119) + 5.0), (117, s * 39.6, coaming_z(119) + 2.0), (116, s * 38.4, coaming_z(119) - 0.5)]
        tube("Sheet tail", catmull(P, 8), 0.24, "rope", 8)
        a = np.array([150, s * (float(sheer_y(150)) - 0.9), float(sheer_z(150)) + 4.6])
        b = np.array([119, s * 45.3, coaming_z(119) + 4.8])
        tube("Genoa sheet", catmull([b, (a + b) / 2 - [0, 0, 0.8], a, a + [30, s * 1.0, 6]], 10), 0.24, "rope", 8)

        cushion([(119.5, s * 14.2), (158, s * 14.2), (158, s * 37.0), (119.5, s * 36.8)], SEAT_Z, 4.0, "cushion_taupe")
        helm_seat(s)
    pedestal()
    instruments()

def cushion(corners, z, h, mat, piping=None):
    """Soft box from four plan corners in order."""
    c = np.array(corners, float)
    e0, e1 = c[1] - c[0], c[3] - c[0]
    ctr = c.mean(0)
    a, b = np.linalg.norm(e0), np.linalg.norm(e1)
    o = rounded_rect(a, b, 1.5, 6)
    R = np.stack([e0 / a, e1 / b])
    skew = lambda q: ctr + q @ R
    prof = [(1.0, 0.02), (0.995, 0.4), (1.0, h * 0.45), (0.995, h * 0.8), (0.975, h * 0.96), (0.93, h * 1.06), (0.7, h * 1.13), (0.35, h * 1.16), (0.0, h * 1.17)]
    rows = [[(*skew(q * k), z + zz) for q in o] for k, zz in prof]
    flip = np.cross(e0, e1) < 0
    grid("Cushion", rows, mat, closed=True, flip=flip, sharp=70)

def helm_seat(s):
    c, yaw = np.array([91.0, s * 21.5, SEAT_Z]), s * -38
    R = np.array(Matrix.Rotation(radians(yaw), 3, "Z"))
    f, w, u = R @ [1, 0, 0], R @ [0, 1, 0], np.array([0, 0, 1.0])
    recl = radians(14)
    back_u = u * np.cos(recl) - f * np.sin(recl)
    back_n = f * np.cos(recl) + u * np.sin(recl)
    for org, e0, e1, n, a in ((c - f * 7.6, f, w, u, 15.5), (c - f * 7.0 + u * 2.7, back_u, w, back_n, 19.0)):
        b, h = 15.5, 2.4
        o = rounded_rect(a, b, 0.8, 5)
        rows = [[org + e0 * (q[0] * k + a / 2) + e1 * q[1] * k + n * z for q in o] for k, z in ((0, 0), (0.97, 0), (1, 0.15), (1, h - 0.15), (0.97, h), (0.6, h + 0.25), (0, h + 0.3))]
        grid("Helm seat", rows, "cushion_teal", closed=True, flip=np.dot(np.cross(e0, e1), n) < 0, sharp=50)
        for z in (0.1, h - 0.1):
            pts = np.array([org + e0 * (q[0] * 1.004 + a / 2) + e1 * q[1] * 1.004 + n * z for q in np.vstack([o, o[:1]])])
            tube("Helm seat piping", pts, 0.16, "piping", 6, caps=False)

WHEEL_X, WHEEL_Z = 103.4, 43.5

def wheel():
    c = np.array([WHEEL_X, 0, WHEEL_Z])
    tilt = radians(8)
    ax = np.array([-np.cos(tilt), 0, np.sin(tilt)])
    v = np.array([np.sin(tilt), 0, np.cos(tilt)])
    w = np.array([0, 1.0, 0])
    pol = lambda r, a, h=0.0: c + (w * np.cos(a) + v * np.sin(a)) * r + ax * h
    A = np.linspace(0, 2 * pi, 97)[:-1]
    prof = lambda r0, hw, hh, n=12: [(r0 + hw * np.sign(np.cos(t)) * abs(np.cos(t)) ** 0.75, hh * np.sign(np.sin(t)) * abs(np.sin(t)) ** 0.75) for t in np.linspace(0, 2 * pi, n, endpoint=False)]
    for name, r0, hw, hh in (("Wheel rim", 17.2, 0.78, 0.62), ("Wheel felloe", 10.4, 1.75, 0.55)):
        n = 16 if name == "Wheel rim" else 20
        P = [[pol(r, a, h) for r, h in prof(r0, hw, hh, n)] for a in np.r_[A, A[:1]]]
        grid(name, P, "honey", closed=True, sharp=50)
    for k in range(6):
        a = pi / 2 + k * pi / 3
        r = np.array([2.2, 3.2, 3.8, 5.5, 7.6, 8.4, 9.0])
        tube("Wheel spoke", [pol(q, a, 0.1) for q in r], [0.42, 0.42, 0.55, 0.62, 0.5, 0.62, 0.62], "honey", 14)
        r = np.array([11.8, 12.4, 13.0, 14.2, 15.6, 16.6])
        tube("Wheel spoke", [pol(q, a, 0.1) for q in r], [0.62, 0.66, 0.5, 0.68, 0.52, 0.45], "honey", 14)
        for b in (-0.13, 0.13):
            lathe("Felloe dowel", [(0, 0.57), (0.22, 0.565)], "teak_sole", pol(10.4, a + 0.52 + b), ax, 12)
    lathe("Wheel hub", [(0, 1.7), (0.8, 1.7), (0.95, 1.4), (0.95, 0.95), (1.8, 0.9), (2.75, 0.6), (2.8, 0), (2.75, -0.7), (1.2, -0.9), (1.1, -5)], "bronze", c, ax, 40)
    lathe("Wheel brake knob", [(0, 2.6), (0.9, 2.5), (1.05, 2.1), (1.0, 1.6)], "stainless", c, ax, 12, sharp=25)
    t = np.linspace(0, 5, 70)
    kp = pol(13.6, pi / 2)
    tube("King spoke wrap", np.c_[kp[0] + 0.78 * np.cos(2 * pi * t), 0.78 * np.sin(2 * pi * t), kp[2] - 0.7 + t * 0.3], 0.15, "rope_plain", 6)

def pedestal():
    wheel()
    box("Pedestal post", (6.5, 6.4, 26), "honey", (112.5, 0, SOLE_Z + 13), bevel=0.35, grain="z")
    prof = [(107.2, 36), (117.4, 34.2), (117.4, 58.2), (112.2, 58.6), (107.2, 54.4)]
    hw = 4.7
    P = []
    for y, k in ((-hw, 0.0), (-hw, 0.97), (-hw + 0.25, 1.0), (hw - 0.25, 1.0), (hw, 0.97), (hw, 0.0)):
        c = np.mean(prof, 0)
        P.append([(*(c + (np.array(q) - c) * k), 0) for q in prof])
        P[-1] = [(a, y, b) for a, b, _ in P[-1]]
    grid("Pedestal case", P, "honey", closed=True, sharp=20, uv=np.array([[(q * 4.4, i * 1.0) for q in range(6)] for i in range(6)]) * [4, 3])
    lathe("Compass base", [(3.5, 0), (3.6, 0.8), (3.3, 1.5), (3.0, 1.7)], "black_plastic", (114.4, 0, 58.3), (-0.12, 0, 1), 40)
    a = np.linspace(0, pi / 2, 12)
    lathe("Compass dome", [(2.95 * np.sin(t), 1.5 + 2.4 * np.cos(t)) for t in a], "dark_glass", (114.4, 0, 58.3), (-0.12, 0, 1), 40)
    lathe("Compass card", [(0, 3.95), (0.12, 3.95), (0.12, 3.9)], "rubber_red", (114.4, 0, 58.3), (-0.12, 0, 1), 8)
    box("Autopilot head", (4.4, 4.4, 0.7), "grey_plastic", (109.3, 0, 56.2), (0, -40, 0), 0.2)
    box("Autopilot screen", (2.2, 3.4, 0.1), "dark_glass", (109.4, 0, 56.95), (0, -40, 0), 0.02)
    rail("Throttle lever", [(111.5, -4.9, 52.5), (111.5, -6.2, 52.6), (112.5, -6.5, 60.5)], 0.3, "stainless", 1.0)
    lathe("Throttle knob", [(0, 0.9), (0.8, 0.7), (0.9, 0), (0.5, -0.5), (0, -0.6)], "stainless", (112.6, -6.5, 61), (0, 0, 1), 20)
    lathe("Engine control boss", [(0, 0.8), (0.9, 0.7), (1.2, 0)], "black_plastic", (111.5, -4.7, 52.5), (0, -1, 0), 24)
    half = [(119.6, 4.6, SOLE_Z), (119.6, 5.4, 30), (119.6, 6.2, 46), (119.6, 6.3, 66), (119.4, 6.3, 78), (119.2, 4.6, 83.4)]
    pts = [(a, -b, c) for a, b, c in half] + [(119.2, 0, 85.4)] + half[::-1]
    tube("Pedestal guard", catmull(pts, 9), 0.6, "cream_paint", 16)
    for s in (1, -1):
        for z in (40, 55.5):
            box("Guard bracket", (2.4, 1.6, 1.2), "cream_paint", (118.4, s * 5.4, z), bevel=0.3)
    tube("Instrument cable", catmull([(118.8, 5.4, 69), (118.7, 5.2, 60), (118.7, 5.0, 46), (118.6, 4.6, 38), (117.6, 3.6, 35.5)], 8), 0.28, "black_plastic", 8)

    ry = -10
    R = np.array(Matrix.Rotation(radians(ry), 3, "Y"))
    c = np.array([114.6, 0, 74.6])
    box("Chartplotter case", (8.2, 17.6, 11.8), "honey", c, (0, ry, 0), 0.5, grain="y")
    t = np.array(TILE["furuno"]) / INCH
    w, h, d = 16.2, 10.4, 4.35
    F = [[c + R @ [-d, y * w / 2, z * h / 2] for y in (1, -1)] for z in (-1, 1)]
    grid("Chartplotter face", F, "furuno", uv=np.array([[(0, 0), (t[0], 0)], [(0, t[1]), (t[0], t[1])]]))
    box("Chartplotter bezel", (0.5, w, h), "grey_plastic", c + R @ [-d + 0.28, 0, 0], (0, ry, 0), 0.2)

def instruments():
    x = 161.7
    for y, z, m in ((17.2, 59.6, "speed"), (17.2, 54.2, "depth"), (-16.8, 59.4, "depth")):
        box("Instrument", (1.0, 4.6, 4.7), "grey_plastic", (x, y, z), bevel=0.3)
        t = np.array(TILE[m]) / INCH
        F = [[(x - 0.52, y + a * 2.25, z + b * 2.3) for a in (1, -1)] for b in (-1, 1)]
        grid("Instrument face", F, m, uv=np.array([[(0, 0), (t[0], 0)], [(0, t[1]), (t[0], t[1])]]))

def aft_deck():
    for s in (1, -1):
        cowl_vent(52, s * 25.5, deck_z(52, 25.5), 180, 0.95, 4.6)
        cleat(on_deck(36, s * 20.5), 12, 0, "bronze")
    p = np.array(on_deck(46.8, -1.5))
    tube("Propane tube", [p, p + [0, 0, 26], p + [0, 0, 26.2], p + [0, 0, 29.4]], [2.55, 2.55, 2.8, 2.8], "spar_cream", 32)
    tube("Tube lashing", [p + [2.72 * np.cos(a), 2.72 * np.sin(a), 17] for a in np.linspace(0, 2 * pi, 30)], 0.18, "black_plastic", 6, caps=False)

def build(tree):
    pulpit(); pushpit(); lifelines(); anchor_gear(); windlass(); foredeck(); cabin_top(tree); genoa_track(); cockpit_fittings(); aft_deck(); rudder_and_prop()
