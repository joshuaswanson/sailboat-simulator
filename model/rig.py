"""Spars, standing and running rigging, sail covers, dodger and the optional set of sails."""
from hardware import *

MAIN_BASE, MAIN_TOP = 63.0, 664.0
MIZ_BASE, MIZ_TOP = 42.0, 400.0
MAIN_BOOM = ((297.5, 94.6), (75.0, 97.0))
MIZ_BOOM = ((52.0, 101.0), (-42.0, 102.5))
LOWER, UPPER, CAP = 285.0, 484.0, 655.0
MIZ_SPREADER, MIZ_CAP = 222.0, 376.0

main_x = lambda z: 303.5 - 0.012 * (z - MAIN_BASE)
miz_x = lambda z: 57.5 - 0.020 * (z - MIZ_BASE)
STEM_FITTING = np.array([488.5, 0, 69.0])

def spar(name, centre, z0, z1, size0, size1, mat="spar_cream"):
    zs = np.r_[np.linspace(z0, z0 + 0.65 * (z1 - z0), 12), np.linspace(z0 + 0.68 * (z1 - z0), z1, 10)]
    P = []
    for z in zs:
        k = np.clip((z - z0) / (z1 - z0) - 0.45, 0, 1) / 0.55
        a, b = (s0 + (s1 - s0) * k**1.3 for s0, s1 in zip(size0, size1))
        P.append([(centre(z) + q[0], q[1], z) for q in rounded_rect(a, b, 0.42 * b, 7)])
    top = [tuple(np.mean(P[-1], 0))] * len(P[-1])
    P.append([(centre(z1) + (p[0] - centre(z1)) * 0.8, p[1] * 0.8, z1 + 0.4) for p in P[-1]])
    grid(name, [*P, [tuple(np.mean(P[-1], 0))] * len(top)], mat, closed=True, sharp=40)

def wire(a, b, r=0.16, mat="wire"):
    return tube("Rigging wire", [a, b], r, mat, 8)

def chainplate(x, side, target, inset=3.0, mat="stainless"):
    y = side * (deck_half(x) - inset)
    p = np.array([x, y, deck_z(x, y)])
    slope = np.degrees(np.arctan2(deck_z(x + 2, y) - deck_z(x - 2, y), 4))
    box("Chainplate cover", (4.2, 2.6, 0.22), mat, p + [0, 0, 0.12], (0, -slope, 0), 0.08)
    d = np.array(target) - p
    d /= np.linalg.norm(d)
    tube("Chainplate tang", [p, p + d * 3.4], [0.62, 0.5], mat, 8, squash=0.35)
    turnbuckle(p + d * 2.6, target, 0, 12.5)
    return p + d * 2.6

def spreader(centre, z, half_span, chord0, chord1, lights=False):
    for s in (1, -1):
        P = []
        for t in np.linspace(0, 1, 8):
            c = chord0 + (chord1 - chord0) * t
            o = rounded_rect(c, 1.15, 0.5, 4)
            P.append([(centre(z) - 1.0 * t + q[0], s * (2.6 + (half_span - 2.6) * t), z + 2.6 * t + q[1]) for q in o])
        cap = lambda r: [tuple(np.mean(r, 0))] * len(r)
        grid("Spreader", [cap(P[0]), *P, cap(P[-1])], "spar_cream", closed=True, sharp=40)
        if lights:
            box("Deck light", (3.6, 6.5, 1.0), "aluminium", (centre(z), s * half_span * 0.45, z + 0.1), (s * 3, 0, 0), 0.3)
    return [np.array([centre(z) - 1.0, s * (half_span - 0.6), z + 2.6]) for s in (1, -1)]

def standing_rigging():
    head = lambda s: np.array([main_x(CAP), s * 2.0, CAP])
    low, up = spreader(main_x, LOWER, 50, 6.4, 4.4, True), spreader(main_x, UPPER, 39, 5.4, 3.8)
    for i, s in enumerate((1, -1)):
        p = chainplate(301.5, s, low[i])
        wire(p, low[i]); wire(low[i], up[i]); wire(up[i], head(s))
        wire(low[i], [main_x(UPPER - 4), s * 2.4, UPPER - 4])
        for x in (281, 326):
            t = np.array([main_x(LOWER - 5), s * 2.8, LOWER - 5])
            wire(chainplate(x, s, t), t)
        t = np.array([main_x(CAP) - 2.5, s * 0.8, CAP + 4])
        wire(chainplate(43, s, t, 3.4), t)
        m = spreader_miz[i]
        wire(chainplate(36.5, s, m, 3.2), m)
        wire(m, [miz_x(MIZ_CAP), s * 1.6, MIZ_CAP])
        for x in (27.5, 74):
            t = np.array([miz_x(MIZ_SPREADER - 4), s * 2.4, MIZ_SPREADER - 4])
            wire(chainplate(x, s, t, 3.0), t)
    wire([main_x(CAP) - 2.5, 0, CAP + 3], [miz_x(328) + 2.6, 0, 328])
    for name, x, z, r in (("Masthead band", main_x(CAP), CAP, (6.2, 4.8)), ("Mizzen band", miz_x(MIZ_CAP), MIZ_CAP, (4.4, 3.8))):
        o = rounded_rect(*r, 1.6, 6)
        grid(name, [[(x + q[0] * k, q[1] * k, z + h) for q in o] for k, h in ((0.95, -1.3), (1.0, -1.2), (1.0, 1.2), (0.95, 1.3))], "stainless", closed=True)

def masts():
    spar("Main mast", main_x, MAIN_BASE - 1, MAIN_TOP, (8.6, 6.4), (5.2, 4.2))
    spar("Mizzen mast", miz_x, MIZ_BASE - 1, MIZ_TOP, (6.6, 5.6), (4.0, 3.4))
    for centre, z0, z1, half in ((main_x, 92, 650, 4.35), (miz_x, 100, 392, 3.35)):
        zs = np.linspace(z0, z1, 24)
        k = np.clip((zs - z0) / (z1 - z0) - 0.45, 0, 1) / 0.55
        p = np.array([(centre(z) - half + (half * 0.38) * q**1.3, 0, z) for z, q in zip(zs, k)])
        n = len(p)
        sweep("Mast track", p, np.tile([0, 1.0, 0], (n, 1)), np.tile([-1.0, 0, 0], (n, 1)),
              [(-0.8, 0), (0.8, 0), (0.8, 0.25), (0.35, 0.3), (0.35, 0.6), (0.7, 0.65), (0.7, 0.85), (-0.7, 0.85), (-0.7, 0.65), (-0.35, 0.6), (-0.35, 0.3), (-0.8, 0.25)], "aluminium", sharp=20)
    for x, z, a, b in ((main_x(63), 63.4, 11.5, 9.2), (miz_x(42), deck_z(57, 0), 8.6, 7.6)):
        surf = lambda u, v, h, z=z: (u, v, z + h)
        ring("Mast boot", surf, rounded_rect(a - 2.6, b - 2.4, 2.4, 7) + [x, 0], [(1.6, -1.2), (1.5, 0.7), (0.9, 1.6), (0.1, 2.0), (-0.3, 2.0)], "cream_paint")
    for s in (1, -1):
        winch_side(main_x(76) + 0.5, s, 76)
    winch_side(miz_x(63), -1, 63, 0.5)
    pole = [(main_x(z) + 7.0, 0.6, z) for z in (72, 74, 240, 244)]
    tube("Whisker pole", pole, [1.0, 1.6, 1.6, 1.0], "aluminium", 24)
    for z in (80, 236):
        box("Pole chock", (3.2, 2.6, 1.6), "stainless", (main_x(z) + 5.4, 0.6, z), bevel=0.2)
    z = 262
    x = miz_x(z)
    tube("Radar bracket", [(x + 2.5, 0, z - 9), (x + 12, 0, z - 0.6)], 0.6, "spar_cream", 10)
    box("Radar platform", (18, 9, 0.7), "spar_cream", (x + 11, 0, z), bevel=0.25)
    lathe("Radome", [(0, 0), (8.6, 0), (9.2, 0.8), (9.3, 3.2), (9.2, 5.2), (8.4, 7.2), (6.2, 8.3), (3, 8.8), (0, 8.9)], "bag_white", (x + 13.5, 0, z + 0.4), seg=48)
    lathe("Steaming light", [(0, 2.2), (1.2, 2.2), (1.5, 1.6), (1.5, 0.3), (1.0, 0)], "black_plastic", (main_x(430) + 4.6, 0, 430), seg=20)
    top = np.array([main_x(MAIN_TOP), 0, MAIN_TOP])
    tube("VHF whip", [top + [1.4, 0.8, 0], top + [1.4, 0.8, 34]], 0.1, "wire", 6)
    lathe("Masthead light", [(0, 3.4), (1.2, 3.2), (1.4, 0.4), (1.4, 0)], "dark_glass", top + [-1.2, 0, 0.4], seg=20)
    tube("Wind vane spar", [top + [0.5, -0.8, 0], top + [0.5, -0.8, 8], top + [9, -0.8, 9]], 0.16, "black_plastic", 6)
    for a in (0, 120, 240):
        r = radians(a)
        c = top + np.array([9, -0.8, 9.6])
        tube("Anemometer arm", [c, c + [2.2 * np.cos(r), 2.2 * np.sin(r), 0]], 0.08, "black_plastic", 5)
        lathe("Anemometer cup", [(0, 0.5), (0.5, 0.3), (0.6, -0.2)], "black_plastic", c + [2.3 * np.cos(r), 2.3 * np.sin(r), 0], (-np.sin(r), np.cos(r), 0), 10)

def winch_side(x, s, z, k=0.62):
    prof = [(0, 0), (3.2, 0), (3.2, 1.8), (2.4, 2.8), (1.9, 3.5), (1.85, 6.0), (2.6, 6.4), (2.6, 6.8), (1.0, 7.2), (0, 7.2)]
    lathe("Halyard winch", [(r * k, h * k) for r, h in prof], "bronze", (x, s * 3.0, z), (0, s, 0), 32)

def tackle(a, b, falls, gap, r):
    a, b = np.array(a, float), np.array(b, float)
    for k in range(falls):
        off = np.array([0, (k - (falls - 1) / 2) * gap, 0])
        tube("Tackle fall", [a + off, b + off], 0.22, "rope", 7)
    block(a + [0, 0, 0.6], r); block(b - [0, 0, 0.6], r)

MAIN_SHEET = ((80.5, 0, 88.6), (63.4, 0, 50.5))
MIZ_SHEET = ((-15, 0, 96.2), (0.6, 0, float(sheer_z(0)) + 4.6))

def sheets(main, mizzen):
    tackle(main, MAIN_SHEET[1], 4, 0.62, 1.6)
    tackle(mizzen, MIZ_SHEET[1], 4, 0.5, 1.3)
    b = np.array(MAIN_SHEET[1])
    tube("Mainsheet bail", [b + [0, 0, -1.8], [miz_x(46) + 3, 0, 46.5]], 0.4, "stainless", 10)

def booms():
    for name, (a, b), d in (("Main boom", MAIN_BOOM, 2.7), ("Mizzen boom", MIZ_BOOM, 2.2)):
        a, b = (np.array([q[0], 0, q[1]]) for q in (a, b))
        n = 14
        t = np.linspace(0, 1, n)
        r = d * np.interp(t, [0, 0.4, 1], [0.85, 1.0, 0.85])
        tube(name, a + np.outer(t, b - a), r, "spar_cream", 24)
        box("Gooseneck", (3.6, 1.8, 3.2), "stainless", a + [0.8, 0, 0], bevel=0.3)
        e = (b - a) / np.linalg.norm(b - a)
        tube("Boom end band", [b - e * 3.2, b - e * 1.6], r[-1] + 0.12, "stainless", 24)
        tube("Boom end bail", [b - e * 2.4 + [0, 0, -r[-1] - 0.05], b - e * 2.4 + [0, 0, -r[-1] - 1.4]], 0.3, "stainless", 8)

def folds(seed, amplitude):
    """Cloth wrinkle field: a few creased plane waves, mostly hanging diagonally."""
    r = np.random.default_rng(seed)
    waves = [(r.uniform(0.18, 0.8) * r.choice([-1, 1]), r.uniform(-0.3, 0.3), r.uniform(0, 6.3), r.uniform(0.3, 1.0)) for _ in range(12)]
    warp = [(r.uniform(0.02, 0.06), r.uniform(0.02, 0.08), r.uniform(0, 6.3)) for _ in range(3)]

    def f(u, v):
        w = sum(np.sin(a * u + b * v + p) for a, b, p in warp)
        total = sum(k * (1 - 2 * abs(np.sin(0.5 * (a * u + b * v + p + 0.6 * w))) ** 0.8) for a, b, p, k in waves)
        return amplitude * total / 3.2
    return f

def cover_shape(top, bottom, x_mast, w_boom, w_mast, seed, boom, r_boom):
    zt, zb = pchip(*zip(*top)), pchip(*zip(*bottom))
    x0, x1 = top[0][0], top[-1][0]
    xs = np.r_[np.linspace(x0, x1 - 30, 380), np.linspace(x1 - 29.5, x1, 80)]
    pattern = {1: folds(seed, 1.15), -1: folds(seed + 1, 1.15)}
    m = 46
    P = []
    for x in xs:
        z0, z1 = float(zb(x)), float(zt(x))
        near = np.clip((x - (x_mast - 11)) / 9, 0, 1)
        near = near * near * (3 - 2 * near)
        end = np.clip((x1 - x) / 4.0, 0, 1)
        nose = (1 - (1 - end) ** 2.4) ** 0.5
        row = []
        for s in (1, -1):
            for j in (range(m) if s > 0 else range(m - 1, -1, -1)):
                q = j / (m - 1)
                z = z0 + (z1 - z0) * q
                rise = np.clip((z - z0 - 9) / 26, 0, 1)
                wide = (w_boom * (1 - 0.72 * rise) * (1 - near) + w_mast * near)
                body = max(1 - abs(2 * q - 1) ** (3.2 + 5 * near), 0) ** 0.5
                y = wide * body * (0.35 + 0.65 * nose)
                gather = min(1, (x - x0) / 5) * min(1, 4 * q) * min(1, 6 * (1 - q)) * (1 - 0.65 * near)
                strain = 1 + 0.9 * np.exp(-((x - (x_mast - 24)) / 20) ** 2)
                y += pattern[s](x, 1.7 * z) * gather * strain
                sag = 0.45 * np.sin(x * 0.21 + s) * (1 - q) * (1 - near)
                axis_z = np.interp(x, *zip(*boom[::-1]))
                clear = max((r_boom + 0.5) ** 2 - (z + sag - axis_z) ** 2, 0) ** 0.5
                row.append((x, s * max(y, clear, 0.12), z + sag))
        P.append(row)
    return P, m

def sail_cover(name, *shape):
    P, m = cover_shape(*shape)
    aft = [tuple(np.mean(P[0], 0) - [0.6, 0, 0])] * (2 * m)
    grid(name, [aft, *P], "canvas_sage", closed=True, sharp=80)
    for s in (1, -1):
        idx = 1 if s > 0 else 2 * m - 2
        seam = np.array([P[k][idx + (1 if s > 0 else -1)] for k in range(0, len(P), 2)]) + [0, s * 0.12, 0]
        tube(name + " hem", seam, 0.14, "canvas_sage", 6)
        for k in range(6, len(P) - 8, 38):
            lathe("Cover fastener", [(0, 0.3), (0.4, 0.22), (0.5, 0)], "stainless", np.array(P[k][idx + (2 if s > 0 else -2)]) + [0, s * 0.05, 0], (0, s, 0), 12)

MAIN_COVER = ([(77, 101.5), (100, 103.5), (130, 104.2), (160, 104.4), (190, 105.6), (220, 106.4), (246, 108.5), (260, 113), (274, 121), (287, 132.5), (295, 143), (300, 150), (309, 152.5)],
              [(77, 92.2), (120, 90.8), (190, 91), (255, 90.6), (309, 91)], main_x(110), 5.0, 5.6, 11, MAIN_BOOM, 2.7)

def covers():
    sail_cover("Main sail cover", *MAIN_COVER)
    sail_cover("Mizzen sail cover", [(-37, 107.5), (-15, 108.5), (3, 109.8), (20, 112.5), (31, 118), (40, 126), (46, 132.5), (51, 137.5), (62.5, 139)],
               [(-37, 97.4), (0, 97.6), (30, 97.5), (62.5, 97.8)], miz_x(110), 4.2, 4.6, 23, MIZ_BOOM, 2.2)

def furled_jib():
    head, foot = np.array([main_x(CAP) + 2.6, 0, CAP + 1]), STEM_FITTING
    d = (head - foot) / np.linalg.norm(head - foot)
    L = np.linalg.norm(head - foot)
    wire(foot, head, 0.2)
    tube("Forestay tang", [foot - d * 4, foot + d * 5], 0.7, "stainless", 10, squash=0.35)
    tube("Forestay turnbuckle", [foot + d * 4, foot + d * 12], 0.55, "stainless", 14)
    c = foot + d * 13
    lathe("Furler drum", [(0, 0), (4.0, 0), (4.1, 0.25), (3.9, 0.45), (1.7, 0.6), (1.7, 4.4), (4.4, 4.6), (4.8, 4.75), (4.8, 5.05), (4.3, 5.2), (1.6, 5.5), (1.4, 8.6), (1.0, 9.0), (0, 9)], "aluminium", c, d, 48)
    t = np.linspace(0, 6, 160)
    _, N, B = frames(np.array([c, c + d]))
    tube("Furling line", c + np.outer(0.9 + t * 0.55, d) + np.outer(np.cos(2 * pi * t) * 2.1, N[0]) + np.outer(np.sin(2 * pi * t) * 2.1, B[0]), 0.26, "rope_plain", 7)
    p = np.array([434, 9.5, deck_z(434, 9.5) + 1.5])
    tube("Furling line lead", catmull([c + d * 3 + [0, 2, 0], (c + p) / 2 + [0, 2.5, -0.5], p], 8), 0.22, "rope_plain", 7)
    foil = lambda a, b: tube("Furler foil", [foot + d * a, foot + d * b], 0.55, "aluminium", 12)
    foil(21, 34); foil(L - 34, L - 6)
    n, m = 420, 28
    s = np.linspace(30, L - 30, n)
    _, N, B = frames(np.array([foot, head]))
    P = []
    for k, q in enumerate(s):
        u = k / (n - 1)
        r = float(np.interp(u, [0, 0.015, 0.05, 0.25, 0.6, 0.97, 1], [0.8, 2.0, 3.0, 3.35, 2.7, 1.5, 0.6]))
        row = []
        for a in np.linspace(0, 2 * pi, m, endpoint=False):
            ph = ((a + q / 5.2) / (2 * pi)) % 1
            rr = r * (1 + 0.10 * ph) + 0.035 * np.sin(3 * a + q * 0.33)
            row.append(foot + d * q + (N[0] * np.cos(a) + B[0] * np.sin(a)) * rr)
        P.append(row)
    grid("Furled genoa", P, "sailcloth", closed=True, sharp=50)
    clew = foot + d * 74
    for s_ in (1, -1):
        w = np.array([main_x(80) + 4, s_ * 38, 66.0])
        tube("Genoa sheet", catmull([clew + [-1.5, s_ * 1.2, 0], clew * 0.6 + w * 0.4 - [0, 0, 5], [326, s_ * 48, 62], [230, s_ * 60, 45], [152, s_ * (float(sheer_y(152)) - 1), float(sheer_z(152)) + 4.5]], 14), 0.24, "rope", 8)

def running_rigging():
    for centre, z0, z1, ys, dx in ((main_x, 70, 640, (-3.4, -1.6, 2.0, 3.5), 5.0), (miz_x, 60, 386, (-3.0, 2.8), 3.8)):
        for k, y in enumerate(ys):
            pts = [(centre(z) + dx * (0.7 if abs(y) > 3 else -1.05), y * (1 + 0.08 * np.sin(z / 40 + k)), z) for z in np.linspace(z0, z1, 26)]
            tube("Halyard", pts, 0.2, "rope", 6)
    rope_coil((miz_x(90) - 0.5, -4.4, 88), 6.5, 20, 7, (0, 1, 0), spread=1.8)
    rope_coil((miz_x(80) - 0.5, 4.2, 90), 5.5, 17, 6, (0, 1, 0), spread=1.8)
    for k, (dx, y, h) in enumerate(((-3, -5.0, 19), (2.2, -5.0, 22), (-3, 5.0, 21), (2.4, 5.0, 18))):
        rope_coil((main_x(88) + dx, y, 89.5), 5.6, h, 6, (0, 1, 0), spread=1.6)
    for s in (1, -1):
        for k, y in enumerate((14.8, 16.4)):
            pts = np.array([(x, s * (20.0 + (y - 15) * 1.0), 0) for x in np.linspace(294, 180, 24)])
            pts[:, 2] = [(drop(_roof["tree"], p[0], p[1]) or 64) + 0.45 for p in pts]
            tube("Halyard lead aft", pts, 0.21, "rope" if k else "rope_plain", 6)
        z = drop(_roof["tree"], 186, s * 21.0)
        for k in (0, 1):
            box("Rope clutch", (6.5, 1.15, 3.2), "black_plastic", (186, s * (20.0 + 1.5 * k), z + 1.6), bevel=0.45)

_roof = {}

def dodger(tree):
    half = {
        "aft": [(142.5, 0, 88.2), (143, 14, 87.6), (144.4, 27, 84.4), (147, 37, 77.6), (149.6, 43.2, 67), (151.4, 46.2, 55), (152, 47.2, 45.6)],
        "seam": [(184, 0, 89.2), (183.4, 14, 88.6), (179, 27.5, 84.6), (169, 38.5, 77.2), (155, 44.6, 66.4), (152.2, 46.6, 55.2), (152, 47.4, 45.7)],
        "base": [(209, 0, 70.5), (208.4, 14, 70.5), (204, 27, 0), (194, 39.5, 0), (180, 48.4, 50.2), (167, 51.3, 45.5), (153, 51.0, 42.2)],
    }
    half["base"] = [(x, y, z or drop(tree, x, y) + 0.25) for x, y, z in half["base"]]
    curve = {k: catmull([(x, -y, z) for x, y, z in v[::-1]] + v[1:], 12) for k, v in half.items()}
    a, s, b = curve["aft"], curve["seam"], curve["base"]
    n = len(a)
    q = np.linspace(-1, 1, n)
    wrinkle = folds(5, 0.28)
    P = []
    for t in np.linspace(0, 1, 26):
        belly = 4 * t * (1 - t) * np.clip(1 - np.abs(q) ** 3, 0, 1)
        row = a * (1 - t) + s * t
        row[:, 2] += 1.0 * belly - 0.5 * belly * np.cos(q * 9)
        row[:, 2] += np.array([wrinkle(p[0] * 1.2, p[1] * 0.8) for p in row]) * belly
        P.append(row)
    P = np.array(P)
    grid("Dodger top", P, "canvas_tan", sharp=80, flip=True)
    grid("Dodger lining", P - [0, 0, 0.35], "canvas_tan", sharp=80)

    vs = np.linspace(0, 1, 34)
    sill = 0.15 + 0.27 * np.clip((np.abs(q) - 0.26) / 0.46, 0, 1)
    row_v = np.array([np.interp(vs, [0, 0.15, 0.91, 1], [0, k, 0.91, 1]) for k in sill]).T
    W = s[None] * row_v[..., None] + b[None] * (1 - row_v[..., None])
    bulge = np.sin(pi * vs)[:, None] * np.clip(1 - np.abs(q) ** 6, 0, 1)[None]
    W[:, :, 0] += 0.8 * bulge
    W[:, :, 2] += 0.7 * bulge

    def pane(i, j):
        v, t = (vs[i] + vs[i + 1]) / 2, abs(q[j] + q[j + 1]) / 2
        clear = 0.15 < v < 0.91 and (t < 0.20 or 0.262 < t < 0.72)
        return 1 if clear else 0
    grid("Dodger windscreen", W, ["canvas_tan", "vinyl"], sharp=80, face_mat=pane)
    for k in range(3, n - 3, 3):
        p = W[1, k]
        lathe("Dodger snap", [(0, 0.3), (0.4, 0.22), (0.5, 0)], "stainless", p + [0.05, 0, 0.1], np.cross(W[2, k] - W[0, k], W[1, k + 1] - W[1, k - 1]) * -1, 12)
    out = np.array([[0, 0, -0.55]])
    tube("Dodger aft bow", curve["aft"] + out + [0.2, 0, 0], 0.5, "stainless", 14)
    tube("Dodger forward bow", curve["seam"][10:-10] + [0, 0, -1.0], 0.5, "stainless", 14)
    tube("Dodger edge", curve["aft"] + [-0.3, 0, 0.1], 0.32, "canvas_tan", 8)
    tube("Dodger seam", s[8:-8] + [0.1, 0, 0.12], 0.22, "canvas_tan", 8)
    for sd in (1, -1):
        rail("Dodger grab rail", [(146.4, sd * 34.0, 80.2), (147, sd * 39.4, 82.4), (160.5, sd * 40.2, 82.2), (162, sd * 36.5, 79.8)], 0.5, "stainless", 3)

SAIL_SHEET = {"main": 13.0, "mizzen": 9.0, "genoa": 15.0}

def cambered(name, luff, leech, camber, bow, side, n=44, m=30, battens=0, seams=12):
    """Sail between luff and leech curves (functions of height fraction); camber pushes to leeward `side`."""
    lee = np.array(bow, float)
    P = []
    for v in np.linspace(0, 1, n):
        a, b = np.array(luff(v)), np.array(leech(v))
        chord = np.linalg.norm(b - a)
        P.append([a + (b - a) * u + lee * side * chord * camber * (0.75 + 0.5 * v) * (4 * u ** 0.75 * (1 - u ** 0.95)) * 0.62 for u in np.linspace(0, 1, m)])
    P = np.array(P)
    grid(name, P, "sailcloth", sharp=80)
    lay = lambda v, off: np.array([[np.interp(v, np.linspace(0, 1, n), P[:, j, k]) for k in range(3)] for j in range(m)]) + lee * off
    for v in np.linspace(0, 1, seams + 2)[1:-1]:
        for off in (0.1, -0.1):
            line = lay(v, off)
            tube(name + " seam", line, 0.09, "canvas_tan", 4, caps=False)
    for v in np.linspace(0, 1, battens + 2)[1:-1] if battens else []:
        line = lay(v + 0.02, 0)
        tube(name + " batten", line if battens > 4 else line[int(m * 0.45):], 0.5, "sailcloth", 6, squash=0.5)
    tube(name + " leech", P[:, -1], 0.22, "sailcloth", 6)
    tube(name + " foot", P[0], 0.25, "sailcloth", 6)

def triangle(side, tack, head, foot_len, angle, clew_rise, roach):
    a = radians(angle)
    clew = np.array(tack) + np.array([-np.cos(a) * foot_len, side * np.sin(a) * foot_len, clew_rise])
    luff = lambda v: np.array(tack) + (np.array(head) - tack) * v

    def leech(v):
        twist = side * 14 * np.sin(pi * v * 0.8)
        base = clew + (np.array(head) + [-5, 0, 0] - clew) * v
        return base + [-roach * 4 * v * (1 - v) * (0.8 + 0.4 * v), twist, 0]
    return luff, leech, clew

def mainsail_edges(side):
    return triangle(side, (main_x(100) - 6, 0, 99), (main_x(648) - 4.5, 0, 648), 196, SAIL_SHEET["main"], 3, 15)

def mizzen_edges(side):
    return triangle(side, (miz_x(107) - 4.6, 0, 106), (miz_x(388) - 3, 0, 388), 90, SAIL_SHEET["mizzen"], 2, 12)

def sails(side=-1):
    """Port tack by default: booms and sails set to starboard."""
    out = np.array([0, 1.0, 0])
    l, e, clew = mainsail_edges(side)
    cambered("Mainsail", l, e, 0.085, out, side, battens=4, seams=14)
    lm, em, _ = mizzen_edges(side)
    cambered("Mizzen", lm, em, 0.075, out, side, battens=5, seams=9)
    foot, head = STEM_FITTING, np.array([main_x(CAP) + 2.6, 0, CAP + 1])
    d = head - foot
    tack, top = foot + d * 0.055, foot + d * 0.95
    clew = np.array([322, side * 57.0, 96.0])
    luff = lambda v: tack + (top - tack) * v
    leech = lambda v: clew + (top + [-3, 0, 0] - clew) * v + [0, side * 16 * np.sin(pi * min(v * 0.9, 1)), 0]
    cambered("Genoa", luff, leech, 0.11, out, side, seams=14)
    tube("Genoa sheet", [clew, [172, side * (float(sheer_y(172)) - 1), float(sheer_z(172)) + 4.5]], 0.24, "rope", 8)

spreader_miz = []

def swung(point, pivot, angle):
    a = radians(angle)
    d = np.array(point, float) - pivot
    return np.array(pivot) + [d[0] * np.cos(a) - d[1] * np.sin(a), d[0] * np.sin(a) + d[1] * np.cos(a), d[2]]

def build_sails(side=-1):
    collection = use_collection("Sails set")
    booms()
    pivots = {"Main": np.array([MAIN_BOOM[0][0], 0, 0]), "Mizzen": np.array([MIZ_BOOM[0][0], 0, 0])}
    angles = {"Main": -side * SAIL_SHEET["main"], "Mizzen": -side * SAIL_SHEET["mizzen"]}
    for ob in list(collection.objects):
        x = np.mean([v.co.x for v in ob.data.vertices]) / INCH
        which = "Main" if x > 60 else "Mizzen"
        pivot = Vector(pivots[which]) * INCH
        ob.data.transform(Matrix.Translation(pivot) @ Matrix.Rotation(radians(angles[which]), 4, "Z") @ Matrix.Translation(-pivot))
    sheets(swung(MAIN_SHEET[0], pivots["Main"], angles["Main"]), swung(MIZ_SHEET[0], pivots["Mizzen"], angles["Mizzen"]))
    sails(side)

def build(tree):
    _roof["tree"] = tree
    use_collection("Rig")
    spreader_miz[:] = spreader(miz_x, MIZ_SPREADER, 29.5, 4.6, 3.4)
    masts(); standing_rigging(); running_rigging()
    use_collection("Canvas"); dodger(tree)
    use_collection("Booms and covers"); booms(); covers(); sheets(MAIN_SHEET[0], MIZ_SHEET[0]); rope_coil((78, 1.8, 90.0), 8.5, 33, 13, (0.3, 1, 0), spread=2.6)
    use_collection("Furled genoa"); furled_jib()
