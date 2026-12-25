"""Writes the logo into viewer/index.html, and the ring and icons beside it from life_ring.py's render. Run: uv run --no-project --with fonttools --with pillow python logo.py /System/Library/Fonts/Supplemental/Cochin.ttc RING.png"""
import re
import sys
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTCollection
from PIL import Image, ImageDraw

VIEWER = Path(__file__).parent / "viewer"
SEA, WHITE, CORAL = "#0b3a49", "#ffffff", "#ff7f63"
SIZE, SMALL, RING_IN_FRAME = 100, 44, 2.6 / 3.1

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

def in_a_row(font, text, size, x=0, gap=0):
    glyphs, cmap, scale = font.getGlyphSet(), font.getBestCmap(), size / font["head"].unitsPerEm
    kerning = font["kern"].kernTables[0].kernTable if "kern" in font else {}
    names, starts = [cmap[ord(letter)] for letter in text], []
    for name, following in zip(names, [*names[1:], None]):
        starts.append(x)
        x += (glyphs[name].width + kerning.get((name, following), 0)) * scale + gap
    return starts, x - gap

def logo(font):
    caps = ink(font, "I", SIZE)[2]
    before, end = in_a_row(font, "SAILB", SIZE)
    across = 1.14 * caps
    ring = life_ring(end + 0.07 * caps + across / 2, -caps / 2, across / RING_IN_FRAME)
    after, width = in_a_row(font, "AT", SIZE, end + 0.14 * caps + across)
    below = 0.36 * caps + ink(font, "I", SMALL)[2]
    left, right = ink(font, "S", SIZE)[0] - ink(font, "S", SMALL)[0], width - 2
    _, tight = in_a_row(font, "SIMULATOR", SMALL)
    small, _ = in_a_row(font, "SIMULATOR", SMALL, left, (right - left - tight) / 8)
    top = -caps / 2 - across / RING_IN_FRAME / 2
    big = lettering(font, "SAILB", SIZE, before, 0) + lettering(font, "AT", SIZE, after, 0)
    return f'<svg id="name" viewBox="0 {top:.0f} {width:.0f} {below - top + 2:.0f}" role="img" aria-label="Sailboat Simulator"><path fill="{WHITE}" d="{big}"/><path fill="{CORAL}" d="{lettering(font, "SIMULATOR", SMALL, small, below)}"/>{ring}</svg>'

def bold(collection):
    return next(font for font in TTCollection(collection).fonts if font["name"].getDebugName(2) == "Bold")

def main():
    page = VIEWER / "index.html"
    page.write_text(re.sub(r'<svg id="name".*?</svg>', lambda _: logo(bold(sys.argv[1])), page.read_text(), flags=re.S))
    ring = Image.open(sys.argv[2]).convert("RGBA")
    ring.resize((320, 320), Image.LANCZOS).save(VIEWER / "ring.webp", quality=90, method=6)
    icon(ring, 180, 0).convert("RGB").save(VIEWER / "icon.png", optimize=True)
    icon(ring, 64, 14).save(VIEWER / "favicon.png", optimize=True)

main()
