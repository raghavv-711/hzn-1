"""Imagery for the home page's globe, made from the same NASA pictures the Globe page uses.

    python3 tools/make_home_earth.py        (needs Pillow)

Writes, each one whole-Earth picture in the plain latitude/longitude projection:
  docs/assets/earth-2k.webp    shown first everywhere, while the sharper one loads
  docs/assets/earth-4k.webp    phones and screens whose graphics can't take 8k
  docs/assets/earth-8k.webp    larger screens
  docs/assets/earth-lights.webp  red: city lights at night (NASA Black Marble), green: where there is water (for the sun's glint)
Run site-src/build_site.py afterwards to restamp the versions in docs/index.html.
"""
from pathlib import Path
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "site-src", ROOT / "docs" / "assets"
NAMES = ("earth-8k", "earth-4k", "earth-2k", "earth-lights")


def main():
    west, east = (Image.open(SRC / f"earth-{h}.jpg").convert("RGB") for h in ("west", "east"))
    for name, w, q in (("earth-8k", 8192, 70), ("earth-4k", 4096, 74), ("earth-2k", 2048, 72)):
        h = w // 2
        im = Image.new("RGB", (w, h))
        im.paste(west.resize((w // 2, h), Image.LANCZOS), (0, 0))
        im.paste(east.resize((w // 2, h), Image.LANCZOS), (w // 2, 0))
        im.save(OUT / f"{name}.webp", "WEBP", quality=q, method=6)
    lights = Image.open(SRC / "black-marble-2016.jpg").convert("L").resize((2048, 1024), Image.LANCZOS)
    lights = lights.point(lambda v: max(0, min(255, round((v - 18) * 1.35))))  # drop the dim sea and land glow, keep the cities
    water = Image.open(SRC / "land-mask.png").convert("L").resize((2048, 1024), Image.LANCZOS)
    water = water.point(lambda v: 255 - v).filter(ImageFilter.GaussianBlur(1.2))
    Image.merge("RGB", (lights, water, Image.new("L", lights.size, 0))).save(OUT / "earth-lights.webp", "WEBP", quality=70, method=6)
    for f in NAMES:
        print(f, (OUT / f"{f}.webp").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
