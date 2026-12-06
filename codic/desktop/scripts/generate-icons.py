"""Render the Codic app icons from the original brand mark.

The geometry here mirrors assets/brand/codic-logo.svg (a 256-unit design grid):
a graphite tile, an open terracotta ring, and a violet node in the ring's mouth.
Everything is drawn supersampled and downscaled so the small sizes stay crisp,
then written as the multi-size .ico, the macOS .icns, and a master .png.
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "assets" / "brand"

SIZE = 1024          # master raster size
SUPERSAMPLE = 4
S = SIZE * SUPERSAMPLE
UNIT = S / 256.0     # one unit of the 256-wide design grid
ICO_SIZES = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]

TERRACOTTA = "#d97757"   # Codic primary accent
VIOLET = "#6c5ce7"       # Codic send accent
TILE_EDGE = "#2c3126"
TILE_BEVEL = "#20241c"
TILE_TOP = (28, 30, 22)
TILE_BOTTOM = (14, 15, 10)


def px(*values):
    """Scale design-grid coordinates to the supersampled canvas."""
    return tuple(round(value * UNIT) for value in values)


def scalar(value):
    return round(value * UNIT)


# Rounded graphite tile with a soft vertical gradient.
column = Image.new("RGBA", (1, S))
for y in range(S):
    t = y / (S - 1)
    column.putpixel((0, y), tuple(round(TILE_TOP[i] + (TILE_BOTTOM[i] - TILE_TOP[i]) * t) for i in range(3)) + (255,))
gradient = column.resize((S, S))

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle(px(16, 16, 240, 240), radius=scalar(56), fill=255)

canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
canvas.paste(gradient, (0, 0), mask)
draw = ImageDraw.Draw(canvas)
draw.rounded_rectangle(px(16, 16, 240, 240), radius=scalar(56), outline=TILE_EDGE, width=scalar(3))
draw.rounded_rectangle(px(24, 24, 232, 232), radius=scalar(48), outline=TILE_BEVEL, width=scalar(2))

# Terracotta ring, open to the right, with rounded caps.
draw.arc(px(58, 58, 198, 198), 48, 312, fill=TERRACOTTA, width=scalar(28))
cap = scalar(14)
for cx, cy in ((174.84, 75.98), (174.84, 180.02)):
    x, y = cx * UNIT, cy * UNIT
    draw.ellipse([x - cap, y - cap, x + cap, y + cap], fill=TERRACOTTA)

# Violet node in the ring's mouth (the send accent).
draw.rounded_rectangle(px(154, 106, 198, 150), radius=scalar(14), fill=VIOLET)

master = canvas.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
OUTPUT.mkdir(parents=True, exist_ok=True)
master.save(OUTPUT / "codic-icon.png", optimize=True)
master.save(OUTPUT / "codic-icon.ico", sizes=ICO_SIZES)
master.save(OUTPUT / "codic-icon.icns")
