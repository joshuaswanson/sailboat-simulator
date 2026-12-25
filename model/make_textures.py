"""Tileable material maps plus instrument faces rectified from the listing photos."""
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
OUT = HERE / "textures"
PHOTOS = HERE.parent / "photos" / "sale-listing-2024"
rng = np.random.default_rng(160)

def periodic_noise(shape, scale_y, scale_x, octaves=5, gain=0.5):
    """Smooth noise in [0, 1] that tiles in both directions."""
    h, w = shape
    fy, fx = np.fft.fftfreq(h)[:, None] * h, np.fft.fftfreq(w)[None] * w
    total = np.zeros(shape)
    for o in range(octaves):
        k = 2.0**o
        r = np.sqrt((fy / (scale_y * k)) ** 2 + (fx / (scale_x * k)) ** 2)
        layer = np.fft.ifft2(np.fft.fft2(rng.standard_normal(shape)) * np.exp(-r**2)).real
        total += gain**o * layer / layer.std()
    lo, hi = np.percentile(total, [0.5, 99.5])
    return np.clip((total - lo) / (hi - lo), 0, 1)

def ramp(t, stops):
    pos = [s[0] for s in stops]
    return np.dstack([np.interp(t, pos, [s[1][c] for s in stops]) for c in range(3)])

def save(name, rgb):
    img = (np.clip(rgb, 0, 255)).astype(np.uint8)
    cv2.imwrite(str(OUT / name), img[..., ::-1] if img.ndim == 3 else img)

def normal_map(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5) * 255

def varnished(name, stops):
    shape = (1024, 2048)
    band = periodic_noise(shape, 9, 1.2, 3)
    grain = periodic_noise(shape, 90, 3, 3)
    pores = periodic_noise(shape, 330, 26, 2)
    t = np.clip(0.55 * band + 0.35 * grain + 0.1 * pores, 0, 1)
    rgb = ramp(t, stops)
    rgb *= (1 - 0.28 * (pores > 0.82))[..., None]
    save(f"{name}.png", rgb)

def teak_sole():
    h, w = 1024, 2048
    rgb = np.zeros((h, w, 3))
    height = np.ones((h, w))
    n = 4
    for i in range(n):
        a, b = i * h // n, (i + 1) * h // n
        t = periodic_noise((h, w), 80, 4, 4)[a:b]
        rgb[a:b] = ramp(t, [(0, (74, 58, 46)), (0.5, (112, 92, 76)), (1, (146, 126, 108))]) * rng.uniform(0.85, 1.1)
        rgb[a:a + 14] = (18, 16, 15)
        height[a:a + 14] = 0
    save("teak.png", rgb)
    save("teak_n.png", normal_map(cv2.GaussianBlur(height, (0, 0), 2), 2.5))

def bronze():
    shape = (1024, 1024)
    a, b = periodic_noise(shape, 5, 5, 6, 0.6), periodic_noise(shape, 26, 26, 4, 0.6)
    brown = ramp(b, [(0, (58, 47, 38)), (0.5, (86, 70, 56)), (1, (120, 99, 80))])
    verdigris = ramp(b, [(0, (44, 92, 80)), (1, (98, 150, 132))])
    for name, lo, hi, amount in (("bronze", 0.55, 0.95, 0.4), ("verdigris", 0.15, 0.7, 0.95)):
        m = np.clip((0.7 * a + 0.3 * b - lo) / (hi - lo), 0, 1)[..., None] * amount
        save(f"{name}.png", brown * (1 - m) + verdigris * m)
        rough = 0.38 + 0.35 * m[..., 0] + 0.1 * b
        metal = 1 - 0.85 * m[..., 0]
        save(f"{name}_orm.png", np.dstack([np.full(shape, 255), rough * 255, metal * 255]))

def weave(name, base, slub, threads=128, streak=0.0):
    size = 1024
    y, x = np.mgrid[:size, :size] * threads * 2 * np.pi / size
    over = np.sign(np.sin(x / 2) * np.sin(y / 2))
    height = 0.5 + 0.25 * np.where(over > 0, np.abs(np.sin(x / 2)), np.abs(np.sin(y / 2)))
    tone = 1 + slub * (periodic_noise((size, size), 6, 6, 5) - 0.5) + 0.16 * (height - 0.62)
    if streak:
        lines = periodic_noise((size, size), 1.0, 160, 2)
        tone += streak * (lines - 0.5)
    save(f"{name}.png", np.array(base, float)[None, None] * tone[..., None])
    save(f"{name}_n.png", normal_map(height, 1.2))

def nonskid():
    size = 1024
    n = periodic_noise((size, size), 95, 95, 2)
    save("nonskid_n.png", normal_map(cv2.GaussianBlur((n > 0.52).astype(float), (0, 0), 1.8), 1.1))

def rope(name, base, fleck, density):
    h, w = 256, 512
    y, x = np.mgrid[:h, :w]
    u, v = x / w * 16, y / h * 8
    a, b = np.abs(np.sin(np.pi * (u + v))), np.abs(np.sin(np.pi * (u - v)))
    height = np.maximum(a, b) ** 0.6
    rgb = np.array(base, float)[None, None] * (0.62 + 0.38 * height)[..., None]
    if fleck is not None:
        cell = (np.floor(u + v) % density == 0) & (np.floor(u - v) % density == 0)
        rgb[cell] = np.array(fleck) * (0.6 + 0.4 * height[cell])[:, None]
    save(f"{name}.png", rgb)
    save(f"{name}_n.png", normal_map(height, 2.0))

def three_strand():
    h, w = 256, 256
    y, x = np.mgrid[:h, :w]
    phase = (x / w * 3 + y / h * 3) % 1
    height = np.sin(np.pi * phase) ** 0.5
    fibres = 0.92 + 0.08 * np.sin(2 * np.pi * (x / w * 24 - y / h * 9))
    save("strand.png", np.array((232, 228, 216.0))[None, None] * ((0.45 + 0.55 * height) * fibres)[..., None])
    save("strand_n.png", normal_map(height, 4))

def solar():
    cols, rows, c = 9, 2, 220
    img = np.full((rows * c + 40, cols * c + 60, 3), 232.0)
    for r in range(rows):
        for k in range(cols):
            y0, x0 = 20 + r * c, 20 + k * c
            yy, xx = np.mgrid[:c, :c]
            edge = np.minimum(np.minimum(xx, c - 1 - xx), np.minimum(yy, c - 1 - yy))
            corner = np.minimum(xx, c - 1 - xx) + np.minimum(yy, c - 1 - yy)
            inside = (edge > 2) & (corner > 26)
            cell = np.empty((c, c, 3))
            cell[:] = (17, 22, 48)
            cell[(yy % 5) == 0] = (27, 34, 64)
            for q in (0.2, 0.5, 0.8):
                cell[:, int(q * c) - 1:int(q * c) + 2] = (150, 156, 170)
            patch = img[y0:y0 + c, x0:x0 + c]
            patch[inside] = cell[inside]
    save("solar.png", img)

def rectify(number, corners, size, name, gain=1.0):
    """corners are in 1700-px-wide coordinates, clockwise from top left."""
    photo = cv2.imread(str(PHOTOS / f"listing_{number:02d}.jpg"))
    src = np.float32(corners) * photo.shape[1] / 1700
    w, h = size
    m = cv2.getPerspectiveTransform(src, np.float32([[0, 0], [w, 0], [w, h], [0, h]]))
    face = cv2.warpPerspective(photo, m, (w, h), flags=cv2.INTER_AREA)
    save(name, np.clip(face[..., ::-1].astype(float) * gain, 0, 255))

if __name__ == "__main__":
    varnished("mahogany", [(0.15, (72, 30, 10)), (0.45, (108, 48, 16)), (0.7, (136, 66, 22)), (0.95, (160, 86, 32))])
    varnished("honey", [(0.15, (112, 54, 14)), (0.45, (150, 80, 22)), (0.7, (176, 102, 32)), (0.95, (198, 126, 48))])
    varnished("red_panel", [(0.15, (84, 22, 8)), (0.45, (116, 34, 11)), (0.7, (134, 44, 15)), (0.95, (152, 58, 22))]); teak_sole(); bronze(); nonskid(); three_strand(); solar()
    weave("sage", (100, 131, 119), 0.10)
    weave("tan", (208, 184, 146), 0.07)
    weave("teal", (18, 84, 86), 0.10)
    weave("taupe", (170, 164, 140), 0.06, 96, 0.30)
    weave("sailcloth", (228, 219, 194), 0.05, 200)
    rope("rope", (214, 210, 198), (40, 46, 70), 4)
    rope("rope_plain", (218, 213, 200), None, 4)
    rectify(23, [(322, 192), (1500, 186), (1524, 940), (350, 1008)], (1200, 780), "furuno.png")
    rectify(26, [(640, 108), (1092, 122), (1082, 590), (645, 600)], (600, 620), "speed.png")
    rectify(26, [(640, 625), (1074, 625), (1052, 1038), (650, 1066)], (600, 600), "depth.png")
    rectify(21, [(756, 392), (890, 388), (886, 626), (750, 620)], (640, 1100), "lifesling.png")
