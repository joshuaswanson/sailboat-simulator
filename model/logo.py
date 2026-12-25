"""Draws the logo from her own sail plan and sheer. Writes it into viewer/index.html, and viewer/icon.svg. Run: uv run --no-project --with fonttools --with numpy python logo.py /System/Library/Fonts/Optima.ttc"""
import re
import sys
from pathlib import Path

import numpy as np
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).parent
SEA, CLOTH, FOAM = "#0b3a49", "#f8f1dc", "#8fc9bd"
SQUASH = 0.84
SEAM = 2.6

hull = np.load(HERE / "hull.npz")
sheer_at = lambda x: np.interp(x, hull["x"] / 0.0254, hull["sheer_z"] / 0.0254)
aloft = lambda z: 62 + (z - 62) * SQUASH

def path(points):
    x, y = np.asarray(points, float)[:, 0], -np.asarray(points, float)[:, 1]
    return "M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in zip(x, y)) + "Z"

def sail(tack, head, clew, roach, hollow, seams, seam=SEAM):
    tack, head, clew = (np.array(p, float) for p in (tack, head, clew))
    luff = lambda v: tack + (head - tack) * v
    leech = lambda v: clew + (head - clew) * v - np.array([roach * 4 * v * (1 - v) * (0.8 + 0.4 * v), 0])
    def across(v, lift):
        t = np.linspace(0, 1, 24)[:, None]
        a, b = luff(v), leech(v)
        sag = hollow * (1 - v) * (0.45 if v else 1) * 4 * t * (1 - t)
        return a + (b - a) * t + np.hstack([0 * t, lift - sag])
    cuts = np.linspace(0, 1, seams + 2)
    panels = []
    for i, (low, high) in enumerate(zip(cuts, cuts[1:])):
        bottom = across(low, seam / 2 if i else 0)
        top = across(high, -seam / 2)[::-1] if high < 1 else np.array([head])
        after, fore = np.linspace(low, high, 12)[1:-1], np.linspace(high, low, 3)[1:-1]
        panel = np.concatenate([bottom, [leech(v) for v in after], top, [luff(v) for v in fore]])
        panel[:, 1] = aloft(panel[:, 1])
        panels.append(path(panel))
    return "".join(panels)

def rig(seams, seam=SEAM):
    return {
        "jigger": sail((54, 104), (49, 392), (-34, 108), 9, 6, seams[0], seam),
        "main": sail((292, 98), (288, 652), (80, 103), 20, 10, seams[1], seam),
        "jib": sail((476, 84), (309, 632), (322, 104), -10, 12, seams[2], seam),
    }

def spar(x, foot, top, rake, width):
    foot, top = aloft(foot), aloft(top)
    return path([(x - width, foot), (x + width, foot), (x + width * 0.55 - rake, top), (x - width * 0.55 - rake, top)])

def hull_shape(rail=0.0, stripe=0.0):
    stations, floor = hull["up"][:, 0, 0] / 0.0254, hull["up"][:, :, 2].min(1) / 0.0254
    half = len(stations) // 2
    bow_at = lambda z: np.interp(z, floor[half:], stations[half:])
    stern_at = lambda z: np.interp(z, floor[:half][::-1], stations[:half][::-1])
    def between(top, bottom):
        fore, aft = top(489), top(0)
        down, up = np.linspace(fore, bottom(489), 24), np.linspace(bottom(0), aft, 24)
        x = np.linspace(stern_at(aft), bow_at(fore), 80)
        under = np.linspace(bow_at(bottom(489)), stern_at(bottom(0)), 80)
        return path(np.concatenate([
            np.column_stack([x, [top(v) for v in x]]), np.column_stack([bow_at(down), down]),
            np.column_stack([under, [bottom(v) for v in under]]), np.column_stack([stern_at(up), up])]))
    keel = lambda x: -14.0
    if not rail:
        return between(sheer_at, keel)
    return between(sheer_at, lambda x: sheer_at(x) - rail) + between(lambda x: sheer_at(x) - rail - stripe, keel)

def lens(x0, x1, y, thick):
    t = np.linspace(0, 1, 40)
    x, half = x0 + (x1 - x0) * t, thick / 2 * np.sin(np.pi * t) ** 0.6
    return path(np.concatenate([np.column_stack([x, y + half]), np.column_stack([x, y - half])[::-1]]))

RIPPLES = [(-78, 566, 0, 2.6), (52, 436, -13, 4.2), (104, 392, -25, 3.4), (160, 352, -36, 2.6), (208, 318, -46, 1.8)]

def wordmark(font, text, size, tracking, middle, baseline):
    glyphs, cmap, scale = font.getGlyphSet(), font.getBestCmap(), size / font["head"].unitsPerEm
    names = [cmap[ord(c)] for c in text]
    kerning = font["kern"].kernTables[0].kernTable if "kern" in font else {}
    x, places = 0, []
    for name, following in zip(names, [*names[1:], None]):
        places.append(x)
        x += (glyphs[name].width + kerning.get((name, following), 0)) * scale + tracking
    pen = SVGPathPen(glyphs, lambda v: f"{v:.1f}")
    for name, at in zip(names, places):
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, middle - (x - tracking) / 2 + at, baseline)))
    return pen.getCommands(), x - tracking

def main():
    font = TTFont(sys.argv[1], fontNumber=int(sys.argv[2]) if len(sys.argv) > 2 else 0)
    size, tracking = (float(v) for v in sys.argv[3:5]) if len(sys.argv) > 4 else (76, 3)
    name, width = wordmark(font, "Sailboat Simulator", size, tracking, 244, 142)
    sails = "".join(f'<path class="{part}" d="{d}"/>' for part, d in rig((2, 5, 5)).items())
    spars = spar(296.5, 60, 668, 4, 2.4) + spar(58, 52, 404, 5, 2)
    ripples = "".join(f'<path d="{lens(*r)}"/>' for r in RIPPLES)
    emblem = f'<svg id="emblem" viewBox="-90 -575 668 630" aria-hidden="true"><defs><clipPath id="afloat"><path d="M-300 -900H900V-3H-300Z"/></clipPath></defs><g clip-path="url(#afloat)"><g class="boat" fill="{CLOTH}"><path d="{spars}{hull_shape(5, 2.6)}"/><g class="sails">{sails}</g></g></g><g class="ripples" fill="{FOAM}">{ripples}</g></svg>'
    title = f'<svg id="name" viewBox="{243 - width / 2:.0f} 80 {width + 2:.0f} 66" role="img" aria-label="Sailboat Simulator"><path fill="{CLOTH}" d="{name}"/></svg>'
    page = HERE / "viewer" / "index.html"
    html = page.read_text()
    for part in (emblem, title):
        opening = part[:part.index(" viewBox")]
        html = re.sub(re.escape(opening) + r".*?</svg>", lambda _: part, html, flags=re.S)
    page.write_text(html)
    plain = "".join(rig((0, 0, 0)).values())
    icon = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="{SEA}"/><defs><clipPath id="a"><path d="M-300 -900H900V-6H-300Z"/></clipPath></defs><g transform="translate(11.4 51.5) scale(.085)"><path clip-path="url(#a)" fill="{CLOTH}" d="{plain}{hull_shape()}"/><path fill="{FOAM}" d="{lens(20, 468, -24, 15)}{lens(120, 370, -54, 13)}"/></g></svg>'
    (HERE / "viewer" / "icon.svg").write_text(icon)

main()
