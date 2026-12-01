"""Bake 64 lit orientations of an eight-panel pebbled leather basketball."""
from pathlib import Path

import numpy as np
from PIL import Image

CELL = 128
SAMPLE = CELL * 2
ROOT = Path(__file__).resolve().parents[1]
y, x = np.mgrid[:SAMPLE, :SAMPLE]
x = (x + .5 - SAMPLE / 2) / (SAMPLE / 2 - 2)
y = (y + .5 - SAMPLE / 2) / (SAMPLE / 2 - 2)
radius = np.hypot(x, y)
z = np.sqrt(np.maximum(0, 1 - radius ** 2))
alpha = np.clip((1 - radius) * SAMPLE / 2, 0, 1)
key = np.clip(-.47*x - .68*y + .56*z, 0, 1)
sky = np.clip(.78*x - .38*y + .28*z, 0, 1)
bounce = np.clip(.3*x + .82*y + .24*z, 0, 1)
shine = np.maximum(0, -.32*x - .53*y + .785*z) ** 17
edge = (1 - z) ** 2
atlas = Image.new("RGBA", (8*CELL, 8*CELL))


def hash2(i, j, salt):
    wave = np.sin(i*127.1 + j*311.7 + salt) * 43758.5453
    return wave - np.floor(wave)


def pebble(u, v):
    # Jittered, staggered leather pebbles in material space travel with the ball.
    row = np.floor(v)
    best = np.full_like(v, 4.)
    for dy in (-1, 0, 1):
        j = row + dy
        off = .5 * (j % 2)
        col = np.floor(u - off)
        for dx in (-1, 0, 1):
            i = col + dx
            px = i + off + .5 + .42*(hash2(i % 132, j, 7) - .5)
            py = j + .5 + .42*(hash2(i % 132, j, 19) - .5)
            best = np.minimum(best, (u - px)**2 + (v - py)**2)
    return np.exp(-best*4)


for frame in range(64):
    angle = frame * np.pi / 32
    # Tilt the spin axis so the curved channels roll over the silhouette.
    xx = x*.94 + y*.341
    yy = -x*.341 + y*.94
    a = xx*np.cos(angle) + z*np.sin(angle)
    b = yy*.944 - (-xx*np.sin(angle) + z*np.cos(angle))*.33
    c = yy*.33 + (-xx*np.sin(angle) + z*np.cos(angle))*.944
    lon = np.arctan2(c, a)
    lat = np.arcsin(np.clip(b, -1, 1))
    grain = pebble(lon/(2*np.pi)*132, lat*21)
    # Two crossing great circles and two flowing, bowed side channels.
    distance = np.minimum(np.minimum(abs(b), abs(a)), abs(abs(a) - (.37 + .37*c*c))*.88)
    leather = np.clip((distance - .015)/.018, 0, 1)
    bevel = np.exp(-((distance - .044)/.013)**2)
    # Warm floodlight, cool sky reflection, and orange light returning from the court.
    rgb = np.stack((92 + 127*key + 25*bounce, 36 + 75*key + 14*bounce,
                    17 + 35*key + 5*bounce), axis=-1)
    variation = .89 + .21*grain + .029*np.sin(lon*9+lat*7) + .02*np.sign(b)
    rgb *= variation[..., None]
    rgb += (sky*edge)[..., None]*[35, 46, 58]
    rgb += (shine*(.28+grain)*leather)[..., None]*[63, 55, 43]
    rubber = np.array([24, 18, 17]) + key[..., None]*[27, 21, 17]
    rgb = rgb*leather[..., None] + rubber*(1-leather[..., None])
    rgb += (bevel*(.18+.82*key))[..., None]*[32, 22, 13]
    rgba = np.dstack((np.clip(rgb, 0, 255), alpha*255)).astype('uint8')
    image = Image.fromarray(rgba).resize((CELL, CELL), Image.Resampling.LANCZOS)
    atlas.paste(image, (frame % 8 * CELL, frame // 8 * CELL))

atlas.save(ROOT / "assets/hoop/ball.webp", quality=94, method=6, alpha_quality=100)
