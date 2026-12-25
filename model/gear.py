"""Booms and sail fittings for the sailing model, taken from the photographs of her under sail: loose-footed main on a clew car, slab reefing, Dutchman lines."""
import rig
from hardware import block
from lib import *
from rig import cambered, folds, main_x, miz_x, swung

UP = np.array([0, 0, 1.0])
REEFS = (74.8, 149.6)
DUTCHMAN_AFT = (52, 98, 144)

class Boom:
    def __init__(self, ends, width, depth):
        self.fore, self.aft = (np.array([x, 0, z]) for x, z in ends)
        self.width, self.depth = width, depth
        self.length = self.fore[0] - self.aft[0]

    def axis(self, x):
        t = (self.fore[0] - x) / self.length
        return self.fore + (self.aft - self.fore) * t

    def half(self, x):
        t = (self.fore[0] - x) / self.length
        k = np.interp(t, [0, 0.12, 0.6, 1], [0.86, 1, 1, 0.86])
        return self.width * k / 2, self.depth * k / 2

    def top(self, x):
        return self.axis(x) + UP * self.half(x)[1]

    def under(self, x):
        nose = np.clip((self.aft[0] + 17 - x) / 17, 0, 1)
        return self.axis(x) - UP * self.half(x)[1] * (1 - 1.25 * nose if nose else 1)

    def side(self, x, s, h=0.0, out=0.0):
        return self.axis(x) + [0, s * (self.half(x)[0] + out), h]

def screw(at, facing, r=0.24, mat="stainless"):
    lathe("Screw", [(0, 0.1), (r * 0.7, 0.09), (r, 0)], mat, at, facing, 10)

def eye(at, normal, r, thick=0.14, mat="stainless"):
    n = np.array(normal, float) / np.linalg.norm(normal)
    a = np.linspace(0, 2 * pi, 22)
    u = np.cross(n, UP if abs(n[2]) < 0.9 else [1.0, 0, 0])
    u /= np.linalg.norm(u)
    w = np.cross(n, u)
    tube("Eye", np.array(at) + np.outer(np.cos(a) * r, u) + np.outer(np.sin(a) * r, w), thick, mat, 8, caps=False)

def shackle(a, b, r=0.17):
    a, b = np.array(a, float), np.array(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    s = np.cross(d, [1.0, 0, 0]) if abs(d[0]) < 0.9 else np.array([0, 1.0, 0])
    s = s / np.linalg.norm(s) * 0.55
    tube("Shackle", catmull([a + s, a + s + (b - a) * 0.6, b, a - s + (b - a) * 0.6, a - s], 6), r, "stainless", 8)
    rod("Shackle pin", a + s * 1.45, a - s * 1.45, r, "stainless", 8)

def around(boom, x, slack=0.12, lean=0.0, out=0.0):
    w, d = boom.half(x)
    o = rounded_rect(2 * (w + slack + out), 2 * (d + slack), min(w, d) * 0.55, 6)
    o = np.vstack([o, o[:1]])
    return np.array([boom.axis(x) + [lean * q[1], q[0], q[1]] for q in o])

def band(name, boom, x, width, mat, thick=0.1, out=0.0):
    rows = [around(boom, x + dx, k, out=out)[:-1] for dx, k in ((-width / 2, 0), (-width / 2, thick), (width / 2, thick), (width / 2, 0))]
    grid(name, rows, mat, closed=True, sharp=50)

def fiddle(at, facing_down, r, falls):
    """Double block: black cheeks either side of the sheaves, stainless straps."""
    c, f = np.array(at, float), np.array([0, 1.0, 0])
    long = UP * facing_down
    o = rounded_rect(2.0 * r, 3.1 * r, 0.95 * r, 7)
    gap = 0.62 * r
    for k in range(falls + 1):
        y = (k - falls / 2) * gap
        rows = [[c + [q[0] * m, y + h, q[1] * m] for q in o] for m, h in ((0, -0.1), (0.9, -0.1), (1, 0), (0.9, 0.1), (0, 0.1))]
        grid("Block cheek", rows, "black_plastic", closed=True, sharp=50)
        if k < falls:
            lathe("Sheave", [(0, -gap * 0.32), (r * 0.82, -gap * 0.32), (r * 0.62, 0), (r * 0.82, gap * 0.32), (0, gap * 0.32)], "aluminium", c + f * (y + gap / 2) + long * 0.25 * r, f, 20)
    for s in (1, -1):
        y = s * (falls / 2 * gap + 0.16)
        box("Block strap", (0.55 * r, 0.12, 3.0 * r), "stainless", c + f * y - long * 0.1 * r, bevel=0.05)
        screw(c + f * (y + s * 0.05) + long * 0.25 * r, f * s, 0.3 * r)
    shackle(c - long * 1.35 * r, c - long * 2.35 * r, 0.12 * r)

def purchase(top, bottom, falls, r):
    """Tackle between two multi-sheave blocks, with its becket."""
    a, b = np.array(top, float), np.array(bottom, float)
    d = (b - a) / np.linalg.norm(b - a)
    ca, cb = a + d * 2.3 * r, b - d * 2.3 * r
    fiddle(ca, 1, r, falls); fiddle(cb, -1, r, falls)
    gap = 0.62 * r
    for k in range(falls):
        y = (k - (falls - 1) / 2) * gap
        for s in (1, -1):
            tube("Sheet fall", [ca + [s * 0.72 * r, y, 0], cb + [s * 0.72 * r, y + gap * 0.2 * s, 0]], 0.24, "rope", 8)

def spar(boom, name):
    xs = np.r_[np.linspace(boom.fore[0] - 3.2, boom.aft[0] + 17.01, 26), np.linspace(boom.aft[0] + 16.4, boom.aft[0] + 0.5, 12), boom.aft[0]]
    rows = []
    for x in xs:
        w, d = boom.half(x)
        lo, hi = boom.under(x)[2], boom.top(x)[2]
        if x < boom.aft[0] + 0.4:
            lo, hi, w = lo + 0.35, hi - 0.35, w - 0.35
        o = rounded_rect(2 * w, hi - lo, min(0.62 * w, 0.42 * (hi - lo)), 8)
        rows.append([(x, q[0], (lo + hi) / 2 + q[1]) for q in o])
    cap = lambda row: [tuple(np.mean(row, 0))] * len(row)
    grid(name, [cap(rows[0]), *rows, cap(rows[-1])], "spar_cream", closed=True, sharp=32)

def gooseneck(boom, mast_face):
    x0, z = boom.fore[0], boom.fore[2]
    w, d = boom.half(x0 - 3.2)
    band("Boom end band", boom, x0 - 4.2, 1.9, "stainless")
    box("Mast plate", (0.35, 3.4, 9.0), "stainless", (mast_face - 0.1, 0, z), bevel=0.12)
    for h in (-3.6, -2.2, 2.2, 3.6):
        for s in (1, -1):
            screw((mast_face - 0.28, s * 1.15, z + h), (-1, 0, 0), 0.26)
    for h in (-1.7, 1.7):
        box("Gooseneck lug", (2.6, 2.0, 0.42), "stainless", (mast_face - 1.4, 0, z + h), bevel=0.12)
    rod("Gooseneck pin", (mast_face - 1.7, 0, z - 2.6), (mast_face - 1.7, 0, z + 2.6), 0.42, "stainless", 16)
    box("Toggle", (2.4, 1.5, 2.6), "stainless", (mast_face - 2.3, 0, z), bevel=0.25)
    rod("Toggle pin", (mast_face - 3.0, -1.5, z), (mast_face - 3.0, 1.5, z), 0.33, "stainless", 14)
    box("Tack fitting", (2.8, 0.9, 0.5), "stainless", boom.top(x0 - 5) + [0, 0, 0.2], bevel=0.15)

def exit_plate(boom, x, s):
    """Oval sheave box let into the side of the boom."""
    surf = lambda a, b, h: boom.side(x + a, s, b, h)
    outline = rounded_rect(5.4, 1.9, 0.94, 7) - [0, 0.2]
    ring("Exit box rim", surf, outline, [(0.32, -0.05), (0.32, 0.12), (0.1, 0.2), (0, 0.05)], "stainless")
    patch("Exit box mouth", surf, outline, "shadow", 0.04, 3)
    lathe("Exit sheave", [(0, -0.3), (0.78, -0.3), (0.6, 0), (0.78, 0.3), (0, 0.3)], "black_plastic", boom.side(x - 0.9, s, -0.2, -0.12), (0, s, 0), 18)
    for a in (-3.1, 3.1):
        screw(boom.side(x + a, s, -0.2, 0.02), (0, s, 0), 0.2)

def clew_track(boom, x0, x1, car_x, clew):
    xs = np.linspace(x0, x1, 14)
    path = np.array([boom.top(x) - [0, 0, 0.02] for x in xs])
    n = len(path)
    sweep("Clew track", path, np.tile([0, 1.0, 0], (n, 1)), np.tile(UP, (n, 1)), [(-0.62, 0), (0.62, 0), (0.62, 0.16), (0.3, 0.2), (0.3, 0.4), (0.6, 0.45), (0.6, 0.62), (-0.6, 0.62), (-0.6, 0.45), (-0.3, 0.4), (-0.3, 0.2), (-0.62, 0.16)], "black_plastic", sharp=20)
    for x in (x0 - 0.3, x1 + 0.3):
        box("Track stop", (0.8, 1.5, 0.95), "black_plastic", boom.top(x) + [0, 0, 0.45], bevel=0.15)
    car = boom.top(car_x)
    box("Clew car", (3.4, 1.75, 0.75), "stainless", car + [0, 0, 0.62], bevel=0.18)
    for s in (1, -1):
        box("Car cheek", (1.5, 0.16, 1.5), "stainless", car + [0.4, s * 0.55, 1.4], bevel=0.07)
    rod("Car pin", car + [0.4, -0.85, 1.75], car + [0.4, 0.85, 1.75], 0.2, "stainless", 10)
    shackle(car + [0.4, 0, 1.75], np.array([clew[0] + 0.9, 0, clew[2] + 0.7]), 0.17)
    tip = boom.top(boom.aft[0] + 3.2)
    lathe("Outhaul sheave", [(0, -0.3), (0.95, -0.3), (0.75, 0), (0.95, 0.3), (0, 0.3)], "black_plastic", tip + [0, 0, -0.15], (0, 1, 0), 20)
    for s in (1, -1):
        box("Outhaul cheek", (2.8, 0.18, 1.5), "stainless", tip + [0, s * 0.5, 0.1], bevel=0.07)
    tube("Outhaul", [car + [-1.6, 0, 0.8], tip + [0.3, 0, 0.85], tip + [-0.55, 0, 0.55], tip + [-0.85, 0, -0.4]], 0.2, "rope_plain", 8)
    shackle(car + [-1.2, 0, 0.8], car + [-2.0, 0, 0.8], 0.1)

def morph(name, zipped, rolled, mat, closed=False):
    """Mesh in its zipped-up shape with a "rolled" shape key, for the viewer to blend between."""
    ob = grid(name, zipped, mat, closed=closed, sharp=80)
    ob.shape_key_add(name="Basis")
    key = ob.shape_key_add(name="rolled")
    key.data.foreach_set("co", (np.asarray(rolled, float) * INCH).ravel())

def pipe(points, r, seg=6):
    p = np.asarray(points, float)
    _, N, B = frames(p)
    a = np.linspace(0, 2 * pi, seg, endpoint=False)
    return p[:, None] + r * (np.cos(a)[None, :, None] * N[:, None] + np.sin(a)[None, :, None] * B[:, None])

def sail_bag(boom):
    """One canvas bag: zipped over the stowed sail, or let down and rolled along both sides of the boom. Its keel crosses inside the spar when rolled."""
    shape, m = rig.cover_shape(*rig.MAIN_COVER)
    shape = np.array(shape)
    starboard, port = shape[:, :m], shape[:, m:][:, ::-1]
    zipped = np.concatenate([starboard[:, ::-1], port], 1)
    ties = np.array([114, 142, 171, 205, 232, 259, 283.0])
    fold = {s: folds(41 + s, 0.75) for s in (1, -1)}
    rows = []
    for x in np.interp(shape[:, 0, 0], [77, 110, 285, 309], [104, 116, 284, 292]):
        full = np.clip((x - 158) / 14, 0, 1)
        full = full * full * (3 - 2 * full)
        end = np.clip(min(292.5 - x, x - 103.5) / 5, 0, 1) ** 0.5
        pinch = 1 - 0.3 * np.exp(-((x - ties) / 1.7) ** 2).sum()
        r = (0.25 + (0.7 + 1.45 * full) * end) * pinch
        height = -2.6 + 3.1 * full + 0.12 * np.sin(x * 0.13)
        half = {}
        for s in (1, -1):
            c = boom.side(x, s, height, 0.62 * r + 0.1)
            row = []
            for q in np.linspace(0, 1, m):
                if q < 0.12:
                    row.append(boom.side(x, s, height - 0.5 * r, -0.6 + 0.6 * q / 0.12))
                    continue
                t = (q - 0.12) / 0.88
                a = -0.75 * pi + 2.9 * pi * t
                rad = r * (1.08 - 0.3 * t) + fold[s](x, 2.4 * a) * end * pinch * 0.3 * full * (1 - 0.6 * t)
                row.append(np.array([x, c[1] + s * np.cos(a) * rad * 0.72, c[2] + np.sin(a) * rad * 1.15]))
            half[s] = row
        rows.append(half[1][::-1] + half[-1])
    rolled = np.array(rows)
    morph("Sail bag", zipped, rolled, "canvas_sage")
    for edge in (0, -1):
        morph("Bag zip", pipe(zipped[::3, edge], 0.16), pipe(rolled[::3, edge], 0.1), "black_plastic", closed=True)
    for x in ties:
        out = 1.35 if x < 158 else 2.45
        strap = lambda o: [around(boom, x + dx, k, out=o)[:-1] for dx, k in ((-0.5, 0), (-0.5, 0.12), (0.5, 0.12), (0.5, 0))]
        morph("Bag strap", strap(0.0), strap(out), "canvas_tan", closed=True)
    dome = np.array([[(r * np.cos(a), r * np.sin(a), h) for a in np.linspace(0, 2 * pi, 12, endpoint=False)] for r, h in ((0.02, 0.3), (0.4, 0.22), (0.5, 0))])
    for column, s in ((m - 3, 1), (m + 2, -1)):
        for k in range(12, len(zipped) - 16, 38):
            at = lambda p: p + np.stack([dome[..., 0], s * dome[..., 2], -s * dome[..., 1]], -1)
            morph("Bag snap", at(zipped[k, column] + [0, s * 0.05, 0]), at(boom.axis(np.clip(zipped[k, column][0], 110, 285))), "stainless", closed=True)

def small_lines(boom, x0, x1):
    """Reef tails led forward under the boom through fairleads."""
    leads = np.linspace(x0, x1, 5)
    for x in leads:
        p = boom.under(x)
        box("Fairlead", (1.5, 1.7, 0.3), "stainless", p - [0, 0, 0.1], bevel=0.1)
        eye(p - [0, 0, 0.7], (1, 0, 0), 0.5, 0.13)
    for k, y in enumerate((0.2, -0.2)):
        pts = []
        for a, b in zip(leads, leads[1:]):
            for t in np.linspace(0, 1, 9)[:-1]:
                x = a + (b - a) * t
                pts.append(boom.under(x) + [0, y * (1 + 2 * np.sin(pi * t)), -0.72 - (0.5 + 0.6 * k) * 4 * t * (1 - t)])
        pts.append(boom.under(x1) + [0, y, -0.72])
        tube("Reef tail", pts, 0.2, "rope" if k else "rope_plain", 7)
    for k, s in enumerate((1, -1)):
        x = x0 - 3
        box("Reef clutch", (5.2, 0.9, 1.7), "black_plastic", boom.side(x, s, -1.3, 0.4), bevel=0.3)

def topping_lift(boom, masthead, sag):
    a, b = boom.top(boom.aft[0] + 1.6) + [0, 0, 0.7], np.array(masthead, float)
    eye(a - [0, 0, 0.35], (0, 1, 0), 0.55, 0.17)
    t = np.linspace(0, 1, 60)
    line = a + np.outer(t, b - a) - np.outer(sag * np.sin(pi * t), [1.0, 0, 0])
    tube("Topping lift", line, 0.2, "rope", 8)
    s = np.linspace(0, 1, 40)
    at = lambda q: np.array([np.interp(q, t, line[:, k]) for k in range(3)])
    bight = np.array([at(0.012 + 0.1 * q) for q in s]) + np.outer(np.sin(pi * s) ** 1.0 * 5.0 * (1 - 0.4 * s), [1.0, 0, 0])
    tube("Topping lift tail", bight, 0.2, "rope", 8)
    for q in (0.012, 0.022):
        eye(at(q), b - a, 0.34, 0.2, "rope")
    return line

def lift_height(line, x):
    order = np.argsort(line[:, 0])
    return float(np.interp(x, line[order, 0], line[order, 2]))

MAIN = Boom(rig.MAIN_BOOM, 4.8, 6.6)
MIZZEN = Boom(rig.MIZ_BOOM, 3.8, 5.0)
SHEET_TANG = MAIN.under(80.5) - [0, 0, 1.7]
MAIN_HEAD = (main_x(660) - 5.2, 0, 660)
MIZZEN_HEAD = (miz_x(396) - 4.2, 0, 394)

def main_boom():
    """Everything fixed to the main boom, on the centreline."""
    b = MAIN
    spar(b, "Main boom")
    gooseneck(b, main_x(95) - 4.3)
    clew = rig.mainsail_edges(1)[2]
    car = b.fore[0] - np.hypot(b.fore[0] - clew[0], clew[1]) + 0.6
    clew_track(b, 118, 81.5, car, (car - 0.4, 0, clew[2]))
    band("Chafe leather", b, 196, 5.5, "leather", 0.13)
    for dx in (-2.5, 2.5):
        tube("Leather stitching", around(b, 196 + dx, 0.17), 0.06, "piping", 5)
    for x, s in ((134, 1), (158, -1)):
        exit_plate(b, x, s)
    for x, lean in ((126, 0.12), (149, -0.1)):
        for k in (0, 0.55):
            tube("Reef line hitch", around(b, x + k, 0.24, lean, out=0.15), 0.24, "rope", 8)
    small_lines(b, 270, 162)
    bracket = b.under(251)
    box("Vang bracket", (5.0, 1.6, 0.5), "stainless", bracket - [0, 0, 0.15], bevel=0.12)
    box("Vang tang", (2.4, 0.4, 2.2), "stainless", bracket - [0, 0, 1.2], bevel=0.14)
    end = b.under(80.5)
    band("Sheet band", b, b.aft[0] + 18.5, 1.6, "stainless")
    box("Sheet tang", (2.6, 0.45, 2.4), "stainless", end - [0, 0, 0.8], bevel=0.14)
    return topping_lift(b, MAIN_HEAD, 15)

def main_vang_and_sheet(turn):
    a, c = turn(MAIN.under(251) - [0, 0, 2.2]), np.array([main_x(68) - 5.4, 0, 68.5])
    d = (c - a) / np.linalg.norm(c - a)
    for p, q in ((a, 1), (c, -1)):
        shackle(p, p + d * q * 1.6, 0.13)
    block(a + d * 3.0, 1.35); block(c - d * 3.0, 1.35)
    for y in (-0.42, 0, 0.42):
        tube("Vang fall", [a + d * 3 + [0, y, 0], c - d * 3 + [0, y, 0]], 0.2, "rope_plain", 7)
    box("Vang eye plate", (0.4, 2.4, 3.0), "stainless", c + [0.9, 0, 0], bevel=0.12)
    purchase(turn(SHEET_TANG), rig.MAIN_SHEET[1], 2, 1.75)

def mizzen_boom():
    b = MIZZEN
    spar(b, "Mizzen boom")
    gooseneck(b, miz_x(101) - 3.3)
    band("Sheet band", b, -15, 1.4, "stainless")
    box("Sheet tang", (2.2, 0.4, 2.0), "stainless", b.under(-15) - [0, 0, 0.7], bevel=0.12)
    clew = np.array([-37.6, 0, 107.6])
    for k in np.linspace(-0.6, 0.6, 4):
        loop = around(b, clew[0] + 1.2 + k, 0.2)
        loop[:, 2] = np.where(loop[:, 2] > b.axis(clew[0])[2], loop[:, 2] + 2.6 * (1 - np.abs(loop[:, 1]) / 2.6).clip(0, 1), loop[:, 2])
        tube("Clew lashing", loop, 0.2, "rope_plain", 7)
    tip = b.top(b.aft[0] + 1.6)
    eye(tip + [0, 0, 0.3], (0, 1, 0), 0.5, 0.15)
    tube("Mizzen outhaul", [clew + [-0.4, 0, 0], tip + [0.2, 0, 0.7], b.side(b.aft[0] + 7, 1, 0.5, 0.2), b.side(-22, 1, -0.6, 0.2)], 0.17, "rope_plain", 7)
    p = b.side(-20, 1, -0.6, 0.35)
    tube("Outhaul cleat", [p + [2.4, 0, 0.1], p + [0.8, 0.35, 0], p + [-0.8, 0.35, 0], p + [-2.4, 0, 0.1]], [0.16, 0.3, 0.3, 0.16], "stainless", 10)
    topping_lift(b, MIZZEN_HEAD, 9)

class Cloth:
    """Point on a set sail, `u` luff to leech and `v` foot to head, `off` out of its surface."""
    def __init__(self, edges, camber, side):
        self.luff, self.leech, _ = edges
        self.camber, self.side = camber, side

    def __call__(self, u, v, off=0.0):
        a, b = np.array(self.luff(v)), np.array(self.leech(v))
        belly = self.side * np.linalg.norm(b - a) * self.camber * (0.75 + 0.5 * v) * (4 * u ** 0.75 * (1 - u ** 0.95)) * 0.62
        return a + (b - a) * u + np.array([0, belly + off, 0])

    def rise(self, inches):
        return inches / (self.luff(1)[2] - self.luff(0)[2])

    def across(self, inches, v):
        return inches / np.linalg.norm(np.array(self.leech(v)) - self.luff(v))

def reinforcement(cloth, corner_u, v0, reach, up=1.0, down=0.0, layers=3):
    """Fan of stitched corner patches."""
    for k in range(layers):
        size = reach * (1 - 0.27 * k)
        a = np.linspace(-1 if down else 0, 1, 15) * pi / 2
        for s in (1, -1):
            off = s * (0.12 + 0.05 * k)
            rows = []
            for q in np.linspace(0, 1, 8):
                row = []
                for t in a:
                    high = up if t >= 0 else down
                    v = max(v0 + cloth.rise(size * q * np.sin(t) * high), 0)
                    du = cloth.across(size * q * np.cos(t), v)
                    row.append(cloth(np.clip(corner_u + (du if corner_u < 0.5 else -du), 0.0005, 1), v, off))
                rows.append(row)
            grid("Corner patch", rows, "sailcloth", sharp=80)
            tube("Patch stitching", np.array(rows[-1]) + [0, s * 0.04, 0], 0.075, "canvas_tan", 4, caps=False)

def cringle(cloth, u, v, r=0.75):
    for s in (1, -1):
        eye(cloth(u, v, s * 0.22), (0, 1, 0), r, 0.24)
    lathe("Cringle bore", [(0, 0.24), (r * 0.8, 0.24), (r * 0.8, -0.24), (0, -0.24)], "shadow", cloth(u, v), (0, 1, 0), 18)

def slides(cloth, count):
    for k in range(count):
        v = 0.012 + (0.985 - 0.012) * k / (count - 1)
        p = cloth(0.0005, v)
        for s in (1, -1):
            eye(cloth(cloth.across(1.1, v), v, s * 0.16), (0, 1, 0), 0.36, 0.11, "bronze")
        loop = [p + [-1.1, 0.24, 0], p + [0.55, 0.3, 0], p + [0.8, 0, 0], p + [0.55, -0.3, 0], p + [-1.1, -0.24, 0]]
        for h in (-0.3, -0.1, 0.1, 0.3):
            tube("Slide webbing", np.array(loop) + [0, 0, h], 0.12, "piping", 5)
        box("Slide", (0.5, 1.1, 2.5), "stainless", p + [1.15, 0, 0], bevel=0.14)
        rod("Slide bar", p + [0.8, 0, -0.9], p + [0.8, 0, 0.9], 0.15, "stainless", 8)

def headboard(cloth, height):
    v0 = 1 - cloth.rise(height)
    for s in (1, -1):
        rows = []
        for q in np.linspace(0, 1, 8):
            v = v0 + (0.9985 - v0) * q
            wide = 0.25 + 0.70 * q ** 0.8
            rows.append([cloth(max(u * wide, 0.0005), v, s * 0.24) for u in np.linspace(0.03, 1, 6)])
        grid("Headboard", rows, "headboard_orange", sharp=60)
        for row in rows[::2]:
            for p in (row[0], row[-1]):
                screw(p + np.array([0, s * 0.03, 0]), (0, s, 0), 0.2)
        eye(cloth(0.35, 0.9955, s * 0.27), (0, 1, 0), 0.5, 0.16)

def reef_row(cloth, inches, spacing):
    v = cloth.rise(inches)
    chord = 1 / cloth.across(1, v)
    r = np.random.default_rng(int(inches))
    for s in (1, -1):
        for h in (-1.5, 1.5):
            tube("Reef band", [cloth(max(u, 0.0005), v + cloth.rise(h), s * 0.13) for u in np.linspace(0, 1, 50)], 0.07, "canvas_tan", 4, caps=False)
    for x in np.arange(spacing, chord - spacing * 0.6, spacing):
        u = x / chord
        for s in (1, -1):
            eye(cloth(u, v, s * 0.18), (0, 1, 0), 0.4, 0.12)
            drop_, sway = r.uniform(8, 11), r.uniform(-1.0, 1.0)
            cord = [cloth(u + cloth.across(sway * q * q, v), v - cloth.rise(drop_ * q), s * (0.3 + 0.2 * np.sin(pi * q))) for q in np.linspace(0, 1, 9)]
            tube("Reef point", cord, 0.12, "rope_plain", 6)
    for u in (cloth.across(2.4, v), 1 - cloth.across(2.4, v)):
        cringle(cloth, u, v)

def batten(cloth, v, start):
    for s in (1, -1):
        us = np.linspace(start, 0.995, 34)
        rows = [[cloth(max(u, 0.0005), v + cloth.rise(h), s * o) for u in us] for h, o in ((-1.35, 0.1), (-0.8, 0.34), (0.8, 0.34), (1.35, 0.1))]
        grid("Batten pocket", rows, "sailcloth", sharp=70)
        for row in (rows[0], rows[-1]):
            tube("Pocket stitching", np.array(row) + [0, s * 0.04, 0], 0.06, "canvas_tan", 4, caps=False)

def fairlead_tabs(cloth, aft):
    """Dutchman tabs the control lines are laced through."""
    for inches in np.arange(26, 520, 30.0):
        v = cloth.rise(inches)
        u = cloth.across(aft, v)
        if u > 0.96:
            break
        for s in (1, -1):
            rows = [[cloth(u + cloth.across(dx, v), v + cloth.rise(dz), s * 0.15) for dx in (-1.0, 1.0)] for dz in (-1.9, 1.9)]
            grid("Dutchman tab", rows, "piping", sharp=60)
            eye(cloth(u, v, s * 0.17), (0, 1, 0), 0.26, 0.09)

def reef_line(cloth, inches, tie_x, box_x, box_side):
    v = cloth.rise(inches)
    u = 1 - cloth.across(2.4, v)
    ring_ = cloth(u, v)
    angle = -cloth.side * rig.SAIL_SHEET["main"]
    turn = lambda p: swung(p, np.array([MAIN.fore[0], 0, 0]), angle)
    tie = turn(MAIN.side(tie_x, -box_side, 1.0, 0.4))
    out = turn(MAIN.side(box_x, box_side, -0.1, 0.3))
    clear = turn(MAIN.side(box_x, box_side, 2.6, 0.5))
    over = [ring_ + [0, -box_side * 0.6, -0.8], ring_ + [-0.2, 0, 0.1], ring_ + [0, box_side * 0.6, -0.8]]
    mid = lambda a, b, s: (a + b) / 2 + [0, s * 1.2, 0]
    tube("Reef line", catmull([tie, mid(tie, over[0], -box_side), *over, mid(clear, over[2], box_side), clear, out], 14), 0.24, "rope", 8)

def main_sail(side):
    edges = rig.mainsail_edges(side)
    cloth = Cloth(edges, 0.085, side)
    cambered("Mainsail", edges[0], edges[1], 0.085, [0, 1.0, 0], side, n=130, m=60, seams=14)
    for v, start in ((0.30, 0.55), (0.48, 0.0), (0.66, 0.0), (0.84, 0.0)):
        batten(cloth, v, start)
    tube("Luff rope", [cloth(0.0005, v) for v in np.linspace(0, 1, 60)], 0.3, "piping", 8)
    slides(cloth, 21)
    headboard(cloth, 9)
    reinforcement(cloth, 1, 0, 22); reinforcement(cloth, 0, 0, 20)
    cringle(cloth, 1 - cloth.across(1.6, 0.004), 0.004, 0.85)
    cringle(cloth, cloth.across(1.8, 0.004), 0.004, 0.75)
    for inches in REEFS:
        reinforcement(cloth, 1, cloth.rise(inches), 19, down=1.0)
        reinforcement(cloth, 0, cloth.rise(inches), 15, down=1.0)
        reef_row(cloth, inches, 25)
    reef_line(cloth, REEFS[0], 126, 134, 1)
    reef_line(cloth, REEFS[1], 149, 158, -1)
    for aft in DUTCHMAN_AFT:
        fairlead_tabs(cloth, aft)

def mizzen_fittings(side):
    cloth = Cloth(rig.mizzen_edges(side), 0.075, side)
    tube("Luff rope", [cloth(0.0005, v) for v in np.linspace(0, 1, 44)], 0.24, "piping", 8)
    slides(cloth, 14)
    headboard(cloth, 7)
    reinforcement(cloth, 1, 0, 14); reinforcement(cloth, 0, 0, 12)
    cringle(cloth, 1 - cloth.across(1.4, 0.004), 0.004, 0.65)
    cringle(cloth, cloth.across(1.5, 0.004), 0.004, 0.6)
    reinforcement(cloth, 1, cloth.rise(52), 12, down=1.0); reinforcement(cloth, 0, cloth.rise(52), 10, down=1.0)
    reef_row(cloth, 52, 17)

def dutchman_lines(lift):
    """Control lines on the centreline, weaving a little from tab to tab; the viewer lays them along the sail. The short line at the masthead is the halyard."""
    for aft in DUTCHMAN_AFT:
        x = MAIN.fore[0] - aft
        zs = np.arange(MAIN.top(x)[2], lift_height(lift, x), 5.0)
        tube("Dutchman line", [[x, 0.32 * np.sin((z - 99 - 26) / 30 * pi), z] for z in zs], 0.15, "rope", 6)
    x = main_x(650) - 5.0
    tube("Main halyard", [[x, 0, 647.6], [x, 0, 649], [x + 0.5, 0, 659]], 0.2, "rope", 8)

def swing(collection, pivot_x, degrees):
    pivot = Vector((pivot_x, 0, 0)) * INCH
    turn = Matrix.Translation(pivot) @ Matrix.Rotation(radians(degrees), 4, "Z") @ Matrix.Translation(-pivot)
    for ob in collection.objects:
        ob.data.transform(turn, shape_keys=True)

def build(side):
    material("leather", (120, 78, 52), rough=0.62)
    material("headboard_orange", (205, 92, 34), rough=0.4)
    angles = {k: -side * rig.SAIL_SHEET[k] for k in ("main", "mizzen")}
    hoisted = use_collection("Main set")
    lift = main_boom()
    swing(hoisted, MAIN.fore[0], angles["main"])
    bag = use_collection("Main bag")
    sail_bag(MAIN)
    swing(bag, MAIN.fore[0], angles["main"])
    use_collection("Main set")
    main_vang_and_sheet(lambda p: swung(p, np.array([MAIN.fore[0], 0, 0]), angles["main"]))
    use_collection("Main sail"); main_sail(side)
    use_collection("Main dutchman"); dutchman_lines(lift)

    temporary = use_collection("Mizzen gear")
    mizzen_boom()
    swing(temporary, MIZZEN.fore[0], angles["mizzen"])
    sails = use_collection("Sails set")
    for ob in list(temporary.objects):
        temporary.objects.unlink(ob)
        sails.objects.link(ob)
    purchase(swung(MIZZEN.under(-15) - [0, 0, 1.7], np.array([MIZZEN.fore[0], 0, 0]), angles["mizzen"]), rig.MIZ_SHEET[1], 2, 1.35)
    use_collection("Sails gear"); mizzen_fittings(side)
