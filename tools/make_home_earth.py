"""Imagery for the home page's globe, made from the same NASA pictures the Globe page uses.

    python3 tools/make_home_earth.py        (needs Pillow)

Writes docs/assets/earth-4k.webp (larger screens), earth-2k.webp (phones) and earth-lights.webp (city lights),
each one whole-Earth picture in the plain latitude/longitude projection. Run site-src/build_site.py afterwards
to restamp the versions in docs/index.html.
"""
from pathlib import Path
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "site-src", ROOT / "docs" / "assets"


def main():
    west, east = (Image.open(SRC / f"earth-{h}.jpg").convert("RGB") for h in ("west", "east"))
    for name, w, q in (("earth-4k", 4096, 74), ("earth-2k", 2048, 72)):
        h = w // 2
        im = Image.new("RGB", (w, h))
        im.paste(west.resize((w // 2, h), Image.LANCZOS), (0, 0))
        im.paste(east.resize((w // 2, h), Image.LANCZOS), (w // 2, 0))
        im.save(OUT / f"{name}.webp", "WEBP", quality=q, method=6)
    lights = Image.open(SRC / "black-marble-2016.jpg").convert("L").resize((2048, 1024), Image.LANCZOS)
    lights = lights.point(lambda v: max(0, min(255, round((v - 18) * 1.35))))  # drop the dim sea and land glow, keep the cities
    lights.save(OUT / "earth-lights.webp", "WEBP", quality=60, method=6)
    for f in ("earth-4k", "earth-2k", "earth-lights"):
        print(f, (OUT / f"{f}.webp").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
