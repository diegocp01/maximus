"""Build the repeating limestone relief sample. Run with Python 3 and Pillow."""

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

rng = random.Random(101)
size = 512


def field(nx, ny):
    """Bicubic interpolation, with matching periodic neighbours at both ends."""
    cells = rng.randbytes(nx * ny)
    padding = 2
    values = bytes(
        cells[(x % nx) + nx * (y % ny)]
        for y in range(-padding, ny + padding)
        for x in range(-padding, nx + padding)
    )
    tile = Image.frombytes("L", (nx + 4, ny + 4), values)
    return tile.resize((size, size), Image.Resampling.BICUBIC, (2, 2, nx + 2, ny + 2)).tobytes()


broad = field(6, 7)
warp = field(12, 13)
bed = field(7, 66)
fine = field(41, 180)
crack = field(5, 7)
chip = field(155, 150)
grain = field(442, 470)
voids = Image.new("L", (size, size))
pits = ImageDraw.Draw(voids)
for _ in range(5000):
    x, y = rng.randrange(size), rng.randrange(size)
    if bed[x + y * size] > 105 and rng.random() < 0.75:
        continue
    radius = min(5, rng.expovariate(1.1))
    depth = rng.randrange(45, 230)
    for dx in [0, size] if x < 8 else [0, -size] if x >= size - 8 else [0]:
        for dy in [0, size] if y < 8 else [0, -size] if y >= size - 8 else [0]:
            a, b = x + dx, y + dy
            pits.ellipse((a-radius, b-radius*.54, a+radius, b+radius*.54), fill=depth)

height = []
albedo = []


def wrap(x, y):
    return (x % size) + (y % size) * size


for i, hole in enumerate(voids.tobytes()):
    x, y = i % size, i // size
    j = wrap(x, y + round(.071 * broad[i] + .016 * warp[i] + .009 * chip[i]))
    k = wrap(x + round(.071 * warp[i] + .01 * chip[i]), y + round(.05 * bed[j]))
    fissure = max(0, 1-abs(crack[k] - 140) * .18) * max(0, broad[i]-91)
    fault = max(0, 92 - bed[j]) * max(0, 180 - fine[j]) / 170
    pores = max(0, hole + (chip[i]-120) * .28)
    relief = .16 * chip[i] + .22 * grain[i] + .11 * fine[j] - .42 * fault - .62 * pores - .44 * fissure
    height.append(relief)
    albedo.append(125 + .16 * (broad[i]-128) + .083 * (warp[i]-128) + relief * .63 - 30)


def byte(v):
    return max(0, min(255, round(v)))


# Slope U, diffuse weight and slope V in linear RGB. V is flipped by Three.
pixels = bytearray()
for i, color in enumerate(albedo):
    x, y = i % size, i // size
    pixels.extend((
        byte(128 + .8 * (height[wrap(x-1, y)] - height[wrap(x+1, y)])),
        byte(color),
        byte(128 + .8 * (height[wrap(x, y+1)] - height[wrap(x, y-1)])),
    ))
path = Path(__file__).resolve().parents[1] / "static/assets/arena/travertine.webp"
Image.frombytes("RGB", (size, size), bytes(pixels)).save(path, quality=93, method=6)
