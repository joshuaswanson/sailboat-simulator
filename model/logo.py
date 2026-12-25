"""Writes the logo into viewer/index.html, and the ring and icons beside it from life_ring.py's render. Run: uv run --no-project --with fonttools --with pillow python logo.py /System/Library/Fonts/Supplemental/Futura.ttc RING.png"""
import re
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw

VIEWER = Path(__file__).parent / "viewer"
SEA, WHITE, CORAL = "#0b3a49", "#ffffff", "#ff7f63"
SIZE, SMALL, RING_IN_FRAME = 100, 40, 2.6 / 3.1

def life_ring(x, y, across):
    return f'<image href="ring.webp" x="{x - across / 2:.1f}" y="{y - across / 2:.1f}" width="{across:.1f}" height="{across:.1f}"/>'

def icon(ring, side, corner):
    big = Image.new("RGBA", (4 * side, 4 * side))
    ImageDraw.Draw(big).rounded_rectangle((0, 0, 4 * side - 1, 4 * side - 1), 4 * corner, fill=SEA)
    ring = ring.resize((round(3.6 * side),) * 2, Image.LANCZOS)
    big.alpha_composite(ring, ((4 * side - ring.width) // 2,) * 2)
    return big.resize((side, side), Image.LANCZOS)

def lettering(font, text, size, starts, baseline):
    glyphs, cmap, scale = font.getGlyphSet(), font.getBestCmap(), size / font["head"].unitsPerEm
    pen = SVGPathPen(glyphs, lambda v: f"{v:.1f}")
    for letter, x in zip(text, starts):
        glyphs[cmap[ord(letter)]].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
    return pen.getCommands()

def ink(font, letter, size):
    glyphs, scale = font.getGlyphSet(), size / font["head"].unitsPerEm
    pen = BoundsPen(glyphs)
    glyphs[font.getBestCmap()[ord(letter)]].draw(pen)
    left, _, right, top = (v * scale for v in pen.bounds)
    return left, right, top

def in_a_row(font, text, size, gaps, x=0):
    starts = []
    for letter, gap in zip(text, gaps):
        left, right, _ = ink(font, letter, size)
        starts.append(x - left)
        x += right - left + gap
    return starts, x - gaps[-1]

def logo(font):
    caps = ink(font, "I", SIZE)[2]
    before, end = in_a_row(font, "SAILB", SIZE, (3, 7, 13, 8, 0))
    across = 1.14 * caps
    ring = life_ring(end + 5 + across / 2, -caps / 2, across / RING_IN_FRAME)
    after, width = in_a_row(font, "AT", SIZE, (-3, 0), end + 6 + across)
    below = caps * 0.32 + ink(font, "I", SMALL)[2]
    _, tight = in_a_row(font, "SIMULATOR", SMALL, [0] * 9)
    small, _ = in_a_row(font, "SIMULATOR", SMALL, [(width - tight) / 8] * 9)
    top = -caps / 2 - across / RING_IN_FRAME / 2
    big = lettering(font, "SAILB", SIZE, before, 0) + lettering(font, "AT", SIZE, after, 0)
    return f'<svg id="name" viewBox="-1 {top:.0f} {width + 2:.0f} {below - top + 2:.0f}" role="img" aria-label="Sailboat Simulator"><path fill="{WHITE}" d="{big}"/><path fill="{CORAL}" d="{lettering(font, "SIMULATOR", SMALL, small, below)}"/>{ring}</svg>'

def main():
    page = VIEWER / "index.html"
    page.write_text(re.sub(r'<svg id="name".*?</svg>', lambda _: logo(TTFont(sys.argv[1], fontNumber=0)), page.read_text(), flags=re.S))
    ring = Image.open(sys.argv[2]).convert("RGBA")
    ring.resize((320, 320), Image.LANCZOS).save(VIEWER / "ring.webp", quality=90, method=6)
    icon(ring, 180, 0).convert("RGB").save(VIEWER / "icon.png", optimize=True)
    icon(ring, 64, 14).save(VIEWER / "favicon.png", optimize=True)

main()
