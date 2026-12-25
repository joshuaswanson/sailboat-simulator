"""Writes the name into viewer/index.html, and the ring and icons beside it from life_ring.py's render. Run: uv run --no-project --with fonttools --with pillow python logo.py /System/Library/Fonts/Supplemental/Baskerville.ttc RING.png"""
import re
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw

VIEWER = Path(__file__).parent / "viewer"
SEA, CLOTH = "#0b3a49", "#f8f1dc"
NAME, SIZE, TRACKING = "Sailboat Simulator", 80, 2
RING_IN_FRAME = 2.6 / 3.1

def life_ring(x, y, across):
    return f'<image href="ring.webp" x="{x - across / 2:.1f}" y="{y - across / 2:.1f}" width="{across:.1f}" height="{across:.1f}"/>'

def icon(ring, side, corner):
    big = Image.new("RGBA", (4 * side, 4 * side))
    ImageDraw.Draw(big).rounded_rectangle((0, 0, 4 * side - 1, 4 * side - 1), 4 * corner, fill=SEA)
    ring = ring.resize((round(3.6 * side),) * 2, Image.LANCZOS)
    big.alpha_composite(ring, ((4 * side - ring.width) // 2,) * 2)
    return big.resize((side, side), Image.LANCZOS)

def wordmark(font):
    glyphs, cmap, scale = font.getGlyphSet(), font.getBestCmap(), SIZE / font["head"].unitsPerEm
    bounds = BoundsPen(glyphs)
    glyphs[cmap[ord("x")]].draw(bounds)
    x_height, ring_at = bounds.bounds[3] * scale, NAME.index("o")
    letters, ring, x = SVGPathPen(glyphs, lambda v: f"{v:.1f}"), "", 0
    for i, letter in enumerate(NAME):
        glyph = glyphs[cmap[ord(letter)]]
        if i == ring_at:
            ring = life_ring(x + 0.7 * x_height, -x_height / 2, 1.24 * x_height / RING_IN_FRAME)
            x += 1.4 * x_height + TRACKING
        else:
            glyph.draw(TransformPen(letters, (scale, 0, 0, -scale, x, 0)))
            x += glyph.width * scale + TRACKING
    return f'<path d="{letters.getCommands()}"/>{ring}', x - TRACKING

def main():
    drawing, width = wordmark(TTFont(sys.argv[1], fontNumber=0))
    title = f'<svg id="name" viewBox="0 -62 {width:.0f} 70" role="img" aria-label="{NAME}" fill="{CLOTH}"><g class="faint">{drawing}</g><g class="filled">{drawing}</g></svg>'
    page = VIEWER / "index.html"
    page.write_text(re.sub(r'<svg id="name".*?</svg>', lambda _: title, page.read_text(), flags=re.S))
    ring = Image.open(sys.argv[2]).convert("RGBA")
    ring.resize((320, 320), Image.LANCZOS).save(VIEWER / "ring.webp", quality=90, method=6)
    icon(ring, 180, 0).convert("RGB").save(VIEWER / "icon.png", optimize=True)
    icon(ring, 64, 14).save(VIEWER / "favicon.png", optimize=True)

main()
