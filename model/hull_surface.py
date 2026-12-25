"""Hull half-breadths lofted from the traced Gartside #160 lines plan. Units: metres.

x runs forward from the after perpendicular, y to port, z up from waterline 6 (the design waterline).
"""
import json
from pathlib import Path

import numpy as np
from scipy.interpolate import Akima1DInterpolator, PchipInterpolator, UnivariateSpline

INCH = 0.0254
AP_PX, FP_PX, PX_PER_IN = 199.0, 3262.0, 6.2577
WL6_PX, WL_PX_PER_IN = 787.0, 6.30
CENTRE_PX = 1787.5
STATION_PX = dict(zip(
    ["AP", 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, "FP"],
    [199, 351, 502, 652, 801, 952, 1102, 1251, 1401, 1552, 1702, 1852, 2003, 2154, 2302, 2453, 2604, 2752, 2903, 3054, 3262]))

SOLE_PX = 1220.5
HEEL_PX = 663.0
STEM_SIDING, POST_SIDING = 0.75, 1.3

def px_to_x(px):
    return (np.asarray(px, float) - AP_PX) / PX_PER_IN * INCH

def px_to_z(py):
    return (WL6_PX - np.asarray(py, float)) / WL_PX_PER_IN * INCH

def px_to_y(py):
    return (CENTRE_PX - np.asarray(py, float)) / PX_PER_IN * INCH

trace = {k: np.array(v, float) for k, v in json.loads((Path(__file__).parent / "lines_trace.json").read_text()).items()}

def as_function(points, lo, hi, smooth):
    p = points[(points[:, 0] >= lo) & (points[:, 0] <= hi)]
    xs = np.unique(p[:, 0])
    ys = np.array([p[p[:, 0] == x, 1].mean() for x in xs])
    s = UnivariateSpline(xs, ys, k=4, s=len(xs) * smooth**2)
    return s

sheer_y_px = as_function(np.vstack([
    trace["sheer"][(trace["sheer"][:, 0] < 1700)], [[1852, 1351], [2003, 1358], [2154, 1373], [2303, 1395]],
    trace["sheer"][trace["sheer"][:, 0] > 2420]]), 199, 3262, 0.7)
sheer_z_px = as_function(trace["sheer_z"], 199, 3262, 0.8)

WATERLINES = {
    3: [("w3", 886, 2250)],
    4: [("w4", 835, 2450)],
    5: [("w5", 728, 2745)],
    6: [("w6", 505, 2950)],
    7: [("w7", 335, 1090), ("w7", 1712, 3085)],
    8: [("w8", 275, 795), ("w8f", 2160, 3160)],
    9: [("w9a", 237, 385), ("w9f", 2460, 3207)],
}
EXTRA = {7: [[1251, 1370.5], [1401, 1360.5], [1552, 1359], [1650, 1360]],
         8: [[952, 1396], [1102, 1374], [1251, 1361], [1401, 1354], [1552, 1351], [1702, 1352], [1852, 1358], [2003, 1368]],
         9: [[450, 1535], [502, 1512], [652, 1456], [801, 1417], [952, 1391], [1102, 1372], [1251, 1360], [1401, 1353], [1552, 1350],
             [1702, 1350], [1852, 1352], [2003, 1360], [2154, 1375], [2302, 1400]]}
wl_curve = {}
for n, parts in WATERLINES.items():
    pts = [trace[k][(trace[k][:, 0] >= a) & (trace[k][:, 0] <= b)] for k, a, b in parts]
    pts = np.vstack(pts + ([np.array(EXTRA[n], float)] if n in EXTRA else []))
    pts = pts[np.argsort(pts[:, 0], kind="stable")]
    wl_curve[n] = (pts[:, 0].min(), pts[:, 0].max(), as_function(pts, pts[:, 0].min(), pts[:, 0].max(), 0.9))

def monotone_xz(points):
    p = points[np.argsort(points[:, 0], kind="stable")]
    xs = np.unique(p[:, 0])
    return xs, np.array([p[p[:, 0] == x, 1].mean() for x in xs])

stern_xs, stern_zs = monotone_xz(trace["stern"])
stem_xs, stem_zs = monotone_xz(trace["stem"][trace["stem"][:, 0] < 3262])
sole_xs, sole_zs = monotone_xz(trace["sole"][trace["sole"][:, 0] > 600])

def smooth_profile(xs, zs, sigma):
    from scipy.ndimage import gaussian_filter1d
    t = np.r_[0, np.cumsum(np.hypot(np.diff(xs), np.diff(zs)))]
    u = np.arange(0, t[-1], 1.0)
    a, b = np.interp(u, t, xs), np.interp(u, t, zs)
    a, b = gaussian_filter1d(a, sigma, mode="nearest"), gaussian_filter1d(b, sigma, mode="nearest")
    a[0], b[0], a[-1], b[-1] = xs[0], zs[0], xs[-1], zs[-1]
    return a, b

stern_curve = smooth_profile(np.r_[199, stern_xs[stern_xs > 199]], np.r_[463, stern_zs[stern_xs > 199]], 10)
stem_curve = smooth_profile(np.r_[stem_xs, 3262], np.r_[stem_zs, float(sheer_z_px(3262))], 10)
sole_curve = smooth_profile(sole_xs, sole_zs, 10)

def bottom_px(x):
    if x < HEEL_PX:
        return np.interp(x, *stern_curve)
    if x < sole_curve[0][-1]:
        return np.interp(x, *sole_curve)
    if x < stem_curve[0][0]:
        return SOLE_PX
    return min(SOLE_PX, np.interp(x, *stem_curve))

RABBET = PchipInterpolator([663, 735, 800, 850, 915], [838, 862, 922, 982, 1070])
siding_in = PchipInterpolator([199, 652, 900, 1200, 1552, 1702, 2003, 2154, 2303, 2453, 3262],
                              [STEM_SIDING, POST_SIDING, 2.6, 5.0, 6.0, 5.9, 4.2, 2.8, 1.6, 0.9, STEM_SIDING])

def section(xp):
    """Half-section at plan pixel xp: rows of (z_px, half_breadth_px), from keel to sheer."""
    zb, side = bottom_px(xp), float(siding_in(xp)) * PX_PER_IN
    rows = [(zb, side)]
    if HEEL_PX <= xp < 915:
        side = POST_SIDING * PX_PER_IN
        rows = [(zb, side), (float(RABBET(xp)) + 0.6 * (zb - float(RABBET(xp))), side), (float(RABBET(xp)), side)]
    for n in sorted(wl_curve):
        lo, hi, f = wl_curve[n]
        z = WL6_PX - (n - 6) * 12 * WL_PX_PER_IN
        if lo + 2 < xp < hi - 2 and z < rows[-1][0] - 14:
            rows.append((z, max(CENTRE_PX - float(f(xp)), side)))
    zs, ys = float(sheer_z_px(xp)), max(CENTRE_PX - float(sheer_y_px(xp)), STEM_SIDING * PX_PER_IN)
    while len(rows) > 1 and rows[-1][0] < zs + 14:
        rows.pop()
    rows.append((zs, ys))
    r = np.array(rows)
    if 915 <= xp and r[0, 0] - r[1, 0] > 30:
        n = max(1, int((r[0, 0] - r[1, 0]) // 38))
        t = np.linspace(0, 1, n + 2)[1:-1]
        mid = np.c_[r[0, 0] + t * (r[1, 0] - r[0, 0]), r[0, 1] + t**1.8 * (r[1, 1] - r[0, 1])]
        r = np.vstack([r[:1], mid, r[1:]])
    return r

def half_breadth(rows, z_px):
    z, y = -rows[:, 0], rows[:, 1]
    if len(z) == 2:
        return np.interp(-z_px, z, y)
    if len(z) < 5:
        return PchipInterpolator(z, y)(np.clip(-z_px, z[0], z[-1]))
    return Akima1DInterpolator(z, y, method="makima")(np.clip(-z_px, z[0], z[-1]))

def tuck_px(xp):
    """Row separating canoe body from fin; coincides with the profile outside the fin."""
    level = 985.0
    if xp < HEEL_PX:
        return bottom_px(xp)
    if xp < 1000:
        span = 1000 - HEEL_PX
        t = (xp - HEEL_PX) / span
        z0 = bottom_px(HEEL_PX - 1e-6)
        slope = (z0 - bottom_px(HEEL_PX - 40)) / 40
        return z0 * (2*t**3 - 3*t**2 + 1) + slope * span * (t**3 - 2*t**2 + t) + level * (3*t**2 - 2*t**3)
    soft = 45.0
    gap = (bottom_px(xp) - level) / soft
    return level - soft * np.logaddexp(0, -gap)

def fair_surface(y, z, wave_x=10.0, wave_v=3.0, refinements=3):
    """Least-squares surface with a third-difference penalty in both directions."""
    from scipy import sparse
    from scipy.sparse.linalg import splu
    n, m = y.shape
    d3 = lambda k: sparse.diags([-1.0, 3.0, -3.0, 1.0], [0, 1, 2, 3], shape=(k - 3, k))
    dx, dv = sparse.kron(d3(n), sparse.eye(m)), sparse.kron(sparse.eye(n), d3(m))
    below = np.clip((0.4 - px_to_z(z)) / 0.25, 0, 1)
    w = 1 + 40 * below**2
    w[:, -1] = 60
    w[:, 0] = np.maximum(w[:, 0], 60)
    w[[0, -1]] = 60
    W = sparse.diags(w.ravel())
    smoother = splu((W + wave_x**6 * dx.T @ dx + wave_v**6 * dv.T @ dv).tocsc())
    faired = np.zeros(n * m)
    for _ in range(refinements):
        faired += smoother.solve(w.ravel() * (y.ravel() - faired))
    return faired.reshape(n, m)

def build(n_x=420, n_up=70, n_fin=26):
    theta = np.linspace(0, np.pi, n_x)
    xp = AP_PX + (FP_PX - AP_PX) * 0.5 * (1 - np.cos(theta))
    heel = np.searchsorted(xp, HEEL_PX)
    xp[heel] = HEEL_PX
    g_up = np.linspace(0, 1, n_up)
    g_up = 0.75 * g_up + 0.25 * g_up**2
    up = np.zeros((n_x, n_up, 3))
    fin = np.zeros((n_x - heel, n_fin, 3))
    for i, x in enumerate(xp):
        rows = section(x)
        zt, zs, zb = tuck_px(x), rows[-1, 0], rows[0, 0]
        z = zt + (zs - zt) * g_up
        up[i] = np.c_[np.full(n_up, x), half_breadth(rows, z), z]
        if i >= heel:
            zf = zb + (zt - zb) * np.linspace(0, 1, n_fin)
            fin[i - heel] = np.c_[np.full(n_fin, x), half_breadth(rows, zf), zf]

    def fair(y, tol, end_weight=30):
        w = np.ones(len(y)); w[[0, -1]] = end_weight; w[1:3] = w[-3:-1] = 4
        t = np.linspace(0, 1, len(y))
        return UnivariateSpline(t, y, w=w, k=5, s=len(y) * tol**2)(t)
    up[:, :, 1] = fair_surface(up[:, :, 1], up[:, :, 2])
    for j in range(n_fin - 1):
        fin[:, j, 1] = fair(fin[:, j, 1], 1.2)
    fin[:, -1, 1] = up[heel:, 0, 1]
    up[:, :, 1] = np.maximum(up[:, :, 1], STEM_SIDING * PX_PER_IN * 0.98)

    def metres(a):
        return np.dstack([px_to_x(a[..., 0]), a[..., 1] / PX_PER_IN * INCH, px_to_z(a[..., 2])])
    return metres(up), metres(fin), heel

if __name__ == "__main__":
    up, fin, heel = build()
    deck_drop_in = PchipInterpolator([199, 351, 652, 1102, 1552, 1852, 2303, 2752, 3262], [6.7, 5.0, 3.6, 3.6, 3.65, 3.6, 3.7, 5.2, 8.0])
    xs = np.linspace(199, 3262, 400)
    np.savez(Path(__file__).parent / "hull.npz", up=up, fin=fin, heel=heel, x=px_to_x(xs),
             sheer_y=(CENTRE_PX - sheer_y_px(xs)) / PX_PER_IN * INCH, sheer_z=px_to_z(sheer_z_px(xs)),
             deck_z=px_to_z(sheer_z_px(xs)) - deck_drop_in(xs) * INCH,
             boot_z=px_to_z(np.interp(xs, [365, 1552, 1740, 3084], [734, 746, 744, 711])))
    print("LOA ft", (up[-1, -1, 0] - up[0, -1, 0]) / 0.3048, "beam ft", 2 * up[..., 1].max() / 0.3048, "draft ft", -fin[..., 2].min() / 0.3048)
