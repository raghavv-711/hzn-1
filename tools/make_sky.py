"""The sky behind both globes: real stars, the Moon's face and the Milky Way.

    python3 tools/make_sky.py <folder of downloads>        (needs Pillow and numpy)

Reads from the folder (download them first; none of them is kept in this repository):
  bsc5-short.json      Yale Bright Star Catalogue, 5th edition, as JSON
                       https://raw.githubusercontent.com/brettonw/YaleBrightStarCatalog/master/bsc5-short.json
  moon.jpg             the Moon in the plain latitude/longitude projection, 0 degrees longitude in the middle:
                       lroc_color_poles_2k from NASA SVS's CGI Moon Kit (https://svs.gsfc.nasa.gov/4720)
  starmap_2020_4k.exr, milkyway_2020_4k.exr
                       NASA SVS Deep Star Maps 2020, celestial coordinates (https://svs.gsfc.nasa.gov/4851); needs OpenEXR
Writes:
  docs/assets/stars.bin   every star to magnitude 6.5, brightest first, 6 bytes each (little-endian):
                          right ascension (uint16, full turn), declination (int16, +-90 degrees = +-32767),
                          magnitude (uint8, (V + 2) * 25), temperature (uint8, kelvin / 200)
  docs/assets/moon.webp
  docs/assets/milkyway.webp  the whole sky: right ascension 0 in the middle and growing to the left, north up
Run site-src/build_site.py afterwards to restamp the versions.
"""
import json, re, struct, sys
from pathlib import Path
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
OUT = Path(__file__).resolve().parent.parent / "docs" / "assets"


def angle(s, hours):
    a, b, c = (float(x) for x in re.findall(r"[\d.]+", s)[:3])
    v = a + b / 60 + c / 3600
    return v * 15 if hours else (-v if s.strip().startswith("-") else v)


def stars(src):
    rows = []
    for s in json.loads((src / "bsc5-short.json").read_text(encoding="utf-8")):
        if "V" not in s or "RA" not in s or float(s["V"]) > 6.5:
            continue
        rows.append((float(s["V"]), angle(s["RA"], True), angle(s["Dec"], False), float(s.get("K", 5800))))
    rows.sort()
    out = bytearray()
    for v, ra, dec, k in rows:
        out += struct.pack("<HhBB", round(ra / 360 * 65536) % 65536, round(dec / 90 * 32767),
                           max(0, min(255, round((v + 2) * 25))), max(0, min(255, round(k / 200))))
    (OUT / "stars.bin").write_bytes(out)
    print(len(rows), "stars,", len(out), "bytes")


def main():
    src = Path(sys.argv[1])
    stars(src)
    Image.open(src / "moon.jpg").convert("RGB").resize((1024, 512), Image.LANCZOS).save(OUT / "moon.webp", "WEBP", quality=82, method=6)
    if (src / "starmap_2020_4k.exr").exists():
        milkyway(src / "starmap_2020_4k.exr")


def small():
    """The Milky Way for phones: under a third of the size, and as sharp as their screens show it."""
    Image.open(OUT / "milkyway.webp").convert("RGB").resize((3072, 1536), Image.LANCZOS).save(OUT / "milkyway-small.webp", "WEBP", quality=60, method=6)


def milkyway(path):
    """NASA publishes the Milky Way alone and the same map with every star added. The page draws the stars the eye can
    see itself, as sharp points, so here the bright ones are held down to faint smudges and only the countless dim ones
    stay. The maps hold true brightness, far more range than a picture file: store the square root, less the faint even
    glow of the whole sky, and the page squares it again when drawing."""
    import numpy as np, OpenEXR
    def read(p):
        with OpenEXR.File(str(p)) as f:
            return f.channels()["RGB"].pixels.astype(np.float32)
    glow = read(path.with_name("milkyway_2020_4k.exr"))
    stars_only = np.clip(read(path) - glow, 0, None)
    cap = 0.12
    a = glow + cap * (1 - np.exp(-stars_only / cap))
    a = np.sqrt(np.clip((a - 0.004) / 0.6, 0, 1))
    Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(OUT / "milkyway.webp", "WEBP", quality=78, method=6)
    small()


if __name__ == "__main__":
    main()
