"""Build the Globe page's daytime imagery from EOxCloudless (Sentinel-2 cloudless 2025, with ocean-floor relief).

The close-up tiles come from the same source, so when they stream in they match the globe underneath (same colours,
same sea), with no visible patches. Writes, per half of the globe (west and east of 0 degrees, each a square image
covering 180 by 180 degrees):
  docs/globe/earth-{west,east}.webp        6,144 px  (larger screens)
  docs/globe/earth-{west,east}-small.webp  3,072 px  (phones, and the step before the full image)
  docs/globe/earth-{west,east}-1k.webp     1,536 px  (first image, so the globe is usable quickly)

Usage:  python3 tools/make_globe_earth.py [cache folder]
Ice sheets are flat white in EOX's mosaic, so where it is near-white the NASA Blue Marble image the site already has
(site-src/earth-{west,east}.jpg) is used instead, which shows their texture.
Fetches 18 pieces of 2,048 px from EOX's WMS (equirectangular, EPSG:4326). Attribution on the page:
"EOxCloudless (cloudless.eox.at) by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2025".
"""
import sys
import urllib.request
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "globe"
LAYER = "s2cloudless-2025"
PIECE = 2048  # pixels per request (EOX allows up to 4,096)
W, H = 12288, 6144  # whole globe
URL = ("https://tiles.maps.eox.at/wms?service=WMS&request=GetMap&version=1.1.1&layers={layer}&styles=&srs=EPSG:4326"
       "&bbox={w},{s},{e},{n}&width={px}&height={px}&format=image/jpeg")
SIZES = (("", 6144, 76), ("-small", 3072, 68), ("-1k", 1536, 62))  # suffix, pixels, WebP quality


def main():
    Image.MAX_IMAGE_PIXELS = None
    cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/eox-wms")
    cache.mkdir(parents=True, exist_ok=True)
    cols, rows = W // PIECE, H // PIECE
    dx, dy = 360 / cols, 180 / rows
    world = Image.new("RGB", (W, H))
    for r in range(rows):
        for c in range(cols):
            w, n = -180 + c * dx, 90 - r * dy
            f = cache / f"{LAYER}-{r}-{c}.jpg"
            if not f.exists():
                url = URL.format(layer=LAYER, w=w, s=n - dy, e=w + dx, n=n, px=PIECE)
                with urllib.request.urlopen(url, timeout=120) as resp:
                    f.write_bytes(resp.read())
            world.paste(Image.open(f).convert("RGB"), (c * PIECE, r * PIECE))
    for name, box in (("west", (0, 0, W // 2, H)), ("east", (W // 2, 0, W, H))):
        half = world.crop(box)
        nasa = Image.open(ROOT / "site-src" / f"earth-{name}.jpg").convert("RGB").resize(half.size, Image.LANCZOS)
        # near-white in every channel = ice; soften the edge so the switch doesn't show
        r, g, b = half.split()
        ice = ImageChops.darker(ImageChops.darker(r, g), b).point(lambda v: 255 if v > 228 else 0)
        ice = ice.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(6))
        half = Image.composite(nasa, half, ice)
        for suffix, px, q in SIZES:
            out = OUT / f"earth-{name}{suffix}.webp"
            (half if px == half.width else half.resize((px, px), Image.LANCZOS)).save(out, "WEBP", quality=q, method=6)
            print(f"{out.relative_to(ROOT)}: {out.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
