"""Draws the logo from her own sail plan and sheer, with the name bent into the hull. Writes it into viewer/index.html, and viewer/icon.svg. Run: uv run --no-project --with fonttools --with numpy python logo.py FiraSans-Heavy.otf"""
import re
import sys
from pathlib import Path

import numpy as np
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).parent
SQUASH = 0.64
LOFT = 1.62
SEA, CLOTH, FOAM = "#0b3a49", "#f8f1dc", "#7cc4b6"

hull = np.load(HERE / "hull.npz")
sheer_at = lambda x: LOFT * np.interp(x, hull["x"] / 0.0254, hull["sheer_z"] / 0.0254)
FOOT = 96

def bezier(p0, p1, p2, p3, n):
    t = np.linspace(0, 1, n + 1)[1:, None]
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3

def outlines(font, text, tracking):
    glyphs, cmap, x, contours = font.getGlyphSet(), font.getBestCmap(), 0, []
    for letter in text:
        pen = DecomposingRecordingPen(glyphs)
        glyphs[cmap[ord(letter)]].draw(pen)
        for verb, points in pen.value:
            points = [np.array(p, float) + [x, 0] for p in points]
            if verb == "moveTo":
                contours.append([points[0]])
            elif verb == "lineTo":
                contours[-1] += list(contours[-1][-1] + (points[0] - contours[-1][-1]) * np.linspace(0, 1, 13)[1:, None])
            elif verb == "curveTo":
                contours[-1] += list(bezier(contours[-1][-1], *points, 10))
            elif verb == "closePath":
                a, b = contours[-1][-1], contours[-1][0]
                contours[-1] += list(a + (b - a) * np.linspace(0, 1, 13)[1:-1, None])
        x += glyphs[cmap[ord(letter)]].width + tracking
    every = np.concatenate(contours)
    low, high = every.min(0), every.max(0)
    return [(np.array(c) - low) / (high - low) for c in contours]

def path(points):
    x, y = points[:, 0], -points[:, 1]
    return "M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in zip(x, y)) + "Z"

def upper(uv):
    u, v = uv.T
    v = np.clip(v, 0, 1)
    x = (26 - 24 * v ** 0.7) * (1 - u) + (446 + 42 * v ** 0.8) * u
    return np.column_stack([x, 4 + (sheer_at(x) - 4) * v])

def keel(x):
    return -np.interp(x, np.linspace(40, 452, 60), 34 + 62 * np.sin(np.pi * np.linspace(0, 1, 60) ** 0.86) ** 0.8)

def lower(uv):
    u, v = uv.T
    v = np.clip(v, 0, 1)
    x = (62 - 22 * v) * (1 - u) + (408 + 34 * v) * u
    return np.column_stack([x, -4 + (keel(x) + 4) * (1 - v)])

def sail(tack, head, clew, roach, hollow=0.0):
    tack, head, clew = (np.array(p, float) for p in (tack, head, clew))
    t = np.linspace(0, 1, 40)[:, None]
    leech = clew + (head - clew) * t - np.array([1, 0]) * roach * 4 * t * (1 - t) * (0.8 + 0.4 * t)
    foot = tack + (clew - tack) * t - np.array([0, 1]) * hollow * 4 * t * (1 - t)
    points = np.concatenate([[head], foot, leech])
    points[:, 1] = LOFT * 62 + (points[:, 1] - 62) * SQUASH
    return points

SAILS = {
    "jigger": sail((55, FOOT), (49, 388), (-36, FOOT + 5), 10, 5),
    "main": sail((294, FOOT), (289, 648), (72, FOOT + 5), 22, 8),
    "jib": sail((474, 78), (306, 610), (314, FOOT + 6), -14, 10),
}

def solid_hull():
    x = np.linspace(2, 488, 60)
    under = np.linspace(446, 26, 60)
    return np.concatenate([np.column_stack([x, sheer_at(x)]), np.column_stack([under, keel(under) * np.sin(np.pi * np.linspace(0.02, 0.98, 60)) ** 0.35])])

def swell(x, height=3.2, length=98):
    return height * np.sin(2 * np.pi * x / length)

def main():
    font = TTFont(sys.argv[1])
    letters = lambda text, bend, tracking: "".join(path(bend(c)) for c in outlines(font, text, tracking))
    sails = "".join(f'<path class="{name}" d="{path(p)}"/>' for name, p in SAILS.items())
    wide = np.linspace(-490, 980, 300)
    crest = lambda drop: "L".join(f"{a:.1f} {-b:.1f}" for a, b in zip(wide, swell(wide) + drop))
    tall, deep = -600, 140
    svg = f'''<svg id="logo" viewBox="-60 -492 570 600" role="img" aria-label="Sailboat Simulator"><defs><clipPath id="above"><path d="M-490 {tall}L980 {tall}L{"L".join(reversed(crest(6).split("L")))}Z"/></clipPath><clipPath id="below"><path d="M-490 {deep}L980 {deep}L{"L".join(reversed(crest(-6).split("L")))}Z"/></clipPath></defs><g clip-path="url(#above)"><g class="boat" fill="{CLOTH}"><g class="sails">{sails}</g><path d="{letters("SAILBOAT", upper, 4)}"/></g></g><g clip-path="url(#below)"><path class="boat" fill="{FOAM}" d="{letters("SIMULATOR", lower, 10)}"/></g></svg>'''
    page = HERE / "viewer" / "index.html"
    page.write_text(re.sub(r'<svg id="logo".*?</svg>', lambda _: svg, page.read_text(), flags=re.S))
    hull_path = path(solid_hull())
    icon = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><clipPath id="a"><path d="M-490 -700L980 -700L{"L".join(reversed(crest(8).split("L")))}Z"/></clipPath><clipPath id="b"><path d="M-490 300L980 300L{"L".join(reversed(crest(-8).split("L")))}Z"/></clipPath></defs><rect width="64" height="64" rx="14" fill="{SEA}"/><g transform="translate(7.6 48.5) scale(.1)"><g clip-path="url(#a)" fill="{CLOTH}">{sails}<path d="{hull_path}"/></g><path clip-path="url(#b)" fill="{FOAM}" d="{hull_path}"/></g></svg>'''
    (HERE / "viewer" / "icon.svg").write_text(icon)
    print(len(svg), len(icon))

main()
