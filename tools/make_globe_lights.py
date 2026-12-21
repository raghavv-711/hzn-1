"""Build the Globe page's city-lights images, docs/globe/lights-{west,east}.webp, from NASA Black Marble 2016 (3 km).

Each half of the globe gets a square image covering 180 degrees of longitude, like earth-{west,east}.webp. Dim sea and
land glow is dropped so only the cities are left.

Usage:  python3 tools/make_globe_lights.py [path to BlackMarble_2016_3km.jpg]
Without a path the image is downloaded from NASA (assets.science.nasa.gov).
"""
import io
import sys
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
URL = ("https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/"
       "BlackMarble_2016_3km.jpg")
SIZE = 4096  # per half: about 4.9 km per pixel at the equator, close to the source's 3 km


def main():
    Image.MAX_IMAGE_PIXELS = None
    if len(sys.argv) > 1:
        src = Image.open(sys.argv[1])
    else:
        with urllib.request.urlopen(URL) as r:
            src = Image.open(io.BytesIO(r.read()))
    g = src.convert("L")
    w, h = g.size
    g = g.point(lambda v: max(0, min(255, round((v - 50) * 1.25))))  # same curve as before: keep the cities
    for name, box in (("west", (0, 0, w // 2, h)), ("east", (w // 2, 0, w, h))):
        half = g.crop(box).resize((SIZE, SIZE), Image.LANCZOS)
        out = ROOT / "docs" / "globe" / f"lights-{name}.webp"
        half.convert("RGB").save(out, "WEBP", quality=80, method=6)
        print(f"{out.relative_to(ROOT)}: {out.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
