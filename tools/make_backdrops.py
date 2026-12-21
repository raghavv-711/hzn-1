"""Blurred photo backdrops behind the opening words of some pages, made from public-domain NASA photos.

    python3 tools/make_backdrops.py         (needs Pillow and numpy; downloads the photos once into tools/.backdrops/)

Each photo is cropped, blurred until it reads as light and shape rather than detail (planes also get a sideways
streak, as if passing), graded toward the site's night palette (cool blue shadows, the warm light kept in the
highlights), darkened so light text stays readable, and given a fine grain so the soft gradients don't band.
Writes docs/assets/bd/<name>.webp, 1600 wide (blurred, so phones and large screens can share it). The CSS that places them is
.bd in assets/site.css; the credits are in CREDITS below and on the About page.
Works produced by NASA are not subject to copyright in the US (https://www.nasa.gov/nasa-brand-center/images-and-media/).
"""
from pathlib import Path
import urllib.request
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "assets" / "bd"
CACHE = Path(__file__).resolve().parent / ".backdrops"
NASA = "https://images-assets.nasa.gov/image/{0}/{0}~large.jpg"

# name: NASA image id, crop box as fractions (left, top, right, bottom), blur (fraction of width), streak
# (fraction of width, 0 for none), exposure, how much of the original colour to keep, and a gamma that moves more of
# the picture into the cool end of the ramp; pad widens the picture on the left by that fraction of its width (the
# blur turns the stretched edge into more sky), so the subject sits right of the page's words; flip mirrors it so the subject sits away from the page's words
PHOTOS = {
    "about": dict(id="ED11-0211-06", crop=(0, .02, 1, .86), pad=.55, blur=.008, streak=.025, exposure=.78, keep=.25, gamma=1.9),
    "how":   dict(id="PIA26150", crop=(0, .12, 1, .90), blur=.0055, streak=0, exposure=.62, keep=.35, gamma=1.15, flip=True),
    "chip":  dict(id="GRC-2015-C-00595", crop=(.06, .10, .94, .90), blur=.024, streak=0, exposure=.48, keep=.30, gamma=1.3),
    "end":   dict(id="ARC-1989-AC89-0114-592", crop=(.25, .08, .845, .74), blur=.009, streak=.035, exposure=.85, keep=.35, gamma=1.1),
}
CREDITS = {
    "about": "SOFIA, NASA's 747 observatory, lifting off at sunset, Palmdale, California (NASA/Carla Thomas, ED11-0211-06)",
    "how":   "The 70-metre Deep Space Network antenna at Goldstone, California, at sunset (NASA/JPL-Caltech, PIA26150)",
    "chip":  "A silicon carbide integrated circuit in its ceramic package (NASA Glenn, GRC-2015-C-00595)",
    "end":   "A DC-8 wing over polar clouds at 39,000 feet, 1989 (NASA/Eric James, ARC-1989-AC89-0114-592)",
}
# the grade: brightness picks a colour on this ramp (night blue, slate, dusk teal, amber, warm white), and the
# photo's own colour is mixed back in by "keep"
RAMP = np.array([(0, (6, 10, 16)), (.22, (14, 28, 42)), (.45, (38, 72, 88)), (.68, (104, 110, 116)),
                 (.84, (238, 168, 86)), (1, (255, 230, 190))], dtype=object)


def fetch(nid):
    CACHE.mkdir(exist_ok=True)
    path = CACHE / f"{nid}.jpg"
    if not path.exists():
        req = urllib.request.Request(NASA.format(nid), headers={"User-Agent": "hzn1-backdrops/1.0"})
        path.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    return Image.open(path).convert("RGB")


def soften(im, blur, streak):
    """Blur at quarter size (the result is smooth anyway), then bring back to full size."""
    w, h = im.size
    q = im.resize((w // 4, h // 4), Image.BILINEAR)
    q = q.filter(ImageFilter.GaussianBlur(blur * w / 4))
    if streak:
        a = np.asarray(q, np.float32)
        n = max(2, round(streak * w / 4))
        acc = np.zeros_like(a)
        for dx in range(-n, n + 1):          # average sideways copies: a motion streak
            acc += np.roll(a, dx, axis=1) if dx else a
        q = Image.fromarray((acc / (2 * n + 1)).clip(0, 255).astype(np.uint8))
    return q.resize((w, h), Image.BICUBIC)


def grade(im, exposure, keep, gamma):
    a = np.asarray(im, np.float32) / 255
    lum = a @ np.array([.2126, .7152, .0722], np.float32)
    lum = np.clip(lum / max(np.percentile(lum, 99.5), .05), 0, 1) ** gamma   # use the whole ramp
    xs = [float(x) for x, _ in RAMP]
    mapped = np.stack([np.interp(lum, xs, [c[i] for _, c in RAMP]) for i in range(3)], -1).astype(np.float32)
    a = (mapped * (1 - keep) + a * 255 * keep) * exposure
    rng = np.random.default_rng(7)
    a += rng.normal(0, 1.6, a.shape[:2])[..., None]   # grain against banding
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, p in PHOTOS.items():
        im = fetch(p["id"])
        w, h = im.size
        l, t, r, b = p["crop"]
        im = im.crop((round(l * w), round(t * h), round(r * w), round(b * h)))
        if p.get("pad"):
            a = np.asarray(im)
            im = Image.fromarray(np.pad(a, ((0, 0), (round(p["pad"] * a.shape[1]), 0), (0, 0)), mode="edge"))
        if p.get("flip"):
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        im = im.resize((1600, round(1600 * im.height / im.width)), Image.LANCZOS)
        im = grade(soften(im, p["blur"], p["streak"]), p["exposure"], p["keep"], p["gamma"])
        im.save(OUT / f"{name}.webp", "WEBP", quality=80, method=6)   # one size: phones crop the same picture taller
        print(f"{name}.webp {im.size} {(OUT / f'{name}.webp').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
