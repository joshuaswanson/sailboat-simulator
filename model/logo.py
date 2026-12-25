"""Writes the name into viewer/index.html, and viewer/icon.svg. Run: uv run --no-project --with fonttools --with numpy python logo.py /System/Library/Fonts/Supplemental/Baskerville.ttc"""
import re
import sys
from pathlib import Path

import numpy as np
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

VIEWER = Path(__file__).parent / "viewer"
SEA, CLOTH, BUOY = "#0b3a49", "#f8f1dc", "#d9573f"
NAME, SIZE, TRACKING = "Sailboat Simulator", 80, 2

def polar(x, y, radius, degrees):
    a = np.radians(degrees)
    return f"{x + radius * np.cos(a):.2f} {y + radius * np.sin(a):.2f}"

def band(x, y, outer, inner, middle, half):
    return f"M{polar(x, y, outer, middle - half)}A{outer:.2f} {outer:.2f} 0 0 1 {polar(x, y, outer, middle + half)}L{polar(x, y, inner, middle + half)}A{inner:.2f} {inner:.2f} 0 0 0 {polar(x, y, inner, middle - half)}Z"

def life_ring(x, y, outer, inner):
    canvas = "".join(band(x, y, outer, inner, turn, 27) for turn in range(0, 360, 90))
    straps = "".join(band(x, y, outer * 1.03, inner * 0.94, turn, 14.5) for turn in range(45, 405, 90))
    return f'<path d="{canvas}"/><path fill="{BUOY}" d="{straps}"/>'

def wordmark(font):
    glyphs, cmap, scale = font.getGlyphSet(), font.getBestCmap(), SIZE / font["head"].unitsPerEm
    bounds = BoundsPen(glyphs)
    glyphs[cmap[ord("x")]].draw(bounds)
    x_height, ring_at = bounds.bounds[3] * scale, NAME.index("o")
    letters, ring, x = SVGPathPen(glyphs, lambda v: f"{v:.1f}"), "", 0
    for i, letter in enumerate(NAME):
        glyph = glyphs[cmap[ord(letter)]]
        if i == ring_at:
            outer = 0.56 * x_height
            ring = life_ring(x + 0.6 * x_height, -x_height / 2, outer, 0.56 * outer)
            x += 1.2 * x_height + TRACKING
        else:
            glyph.draw(TransformPen(letters, (scale, 0, 0, -scale, x, 0)))
            x += glyph.width * scale + TRACKING
    return f'<path d="{letters.getCommands()}"/>{ring}', x - TRACKING

def main():
    drawing, width = wordmark(TTFont(sys.argv[1], fontNumber=0))
    title = f'<svg id="name" viewBox="0 -62 {width:.0f} 66" role="img" aria-label="{NAME}" fill="{CLOTH}"><g class="faint">{drawing}</g><g class="filled">{drawing}</g></svg>'
    page = VIEWER / "index.html"
    page.write_text(re.sub(r'<svg id="name".*?</svg>', lambda _: title, page.read_text(), flags=re.S))
    (VIEWER / "icon.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="{SEA}"/><g fill="{CLOTH}">{life_ring(32, 32, 23, 12.4)}</g></svg>')

main()
