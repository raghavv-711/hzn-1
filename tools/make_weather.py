"""Make the Globe page's weather layer: docs/globe/weather.webp and weather.json.

    pip install h5py numpy pillow
    python3 tools/make_weather.py

Clouds come from NOAA's Global Mosaic of Geostationary Satellite Imagery (GMGSI): once an hour, the infrared pictures of
five weather satellites (GOES-18, GOES-19, Meteosat-9, Meteosat-10, Himawari-9) joined into one world map, on the open
bucket noaa-gmgsi-pds. NASA's GIBS serves the American and Japanese satellites live, but none over Europe, Africa and the
Indian Ocean, so it can't cover the whole globe. Infrared works day and night: cloud tops are colder than the ground.

Cold ground (Siberia in winter) looks like cloud in infrared, so each spot is compared with its own clear-sky
temperature: nearly the warmest it was at this hour over the past week.

weather.webp is a grey picture covering 180W-180E and LAT to -LAT, 4096 pixels wide. Its values are read by the shader in
site-src/globe.html: 0 to 200 is how thick the cloud is, and 200 to 255 marks cloud tops so cold (below about -55 C) that
they belong to tall storms. weather-small.webp is the same picture at half the width, for phones. weather.json says when
the picture was taken. If anything fails, nothing is written.
"""
import datetime as dt, io, json, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import h5py
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "docs" / "globe"
BUCKET = "https://noaa-gmgsi-pds.s3.amazonaws.com"
W, LAT, DAYS = 4096, 72.0, 7
H = round(W * LAT / 180)


def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


def key_at(t):
    """The picture taken in the hour starting at t, or None."""
    keys = re.findall(r"<Key>([^<]+\.nc)</Key>", get(f"{BUCKET}/?list-type=2&prefix=GMGSI_LW/{t:%Y/%m/%d/%H}/").decode())
    return keys[-1] if keys else None


def read(key):
    """One picture as degrees Kelvin on our grid (north at the top, starting at 180W); NaN where there is no data."""
    f = h5py.File(io.BytesIO(get(f"{BUCKET}/{key}")), "r")
    a, lat, lon = f["data"][0].astype("f4"), f["lat"][:, 0], f["lon"][0]
    bad = (a < 1) | (a >= 254) | ((a >= 230) & (lat[:, None] < -50))  # south of Meteosat's view the mosaic is plain white
    k = np.where(a >= 176, 418 - a, 330 - a / 2)  # NOAA's standard 0-255 infrared scale
    k[bad] = np.nan
    lon = np.where(lon > 179.99, lon - 360, lon)
    o = np.argsort(lon)
    # nearest source row, and linear between rows and columns is not worth it: the grids are within 20% of each other
    yy = np.linspace(LAT, -LAT, H, endpoint=False) - LAT / H
    xx = np.linspace(-180, 180, W, endpoint=False) + 180 / W
    rows = np.clip(np.round(np.interp(-yy, -lat, np.arange(len(lat)))).astype(int), 0, len(lat) - 1)
    cols = o[np.clip(np.round(np.interp(xx, lon[o], np.arange(len(lon)))).astype(int), 0, len(lon) - 1)]
    return k[rows][:, cols], yy


def smooth(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, r):
    """Box blur, wrapping round the globe, applied twice for a soft edge."""
    for _ in range(2):
        for ax in (0, 1):
            p = np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in (0, 1)], mode="wrap" if ax else "edge")
            c = np.cumsum(p, axis=ax, dtype="f8")
            n = a.shape[ax]
            a = ((np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=ax) - np.take(c, range(n), axis=ax)) / (2 * r + 1)).astype("f4")
    return a


def main():
    now = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0)
    t, key = next(((t, k) for t in (now - dt.timedelta(hours=h) for h in range(6)) if (k := key_at(t))), (None, None))
    if not key:
        sys.exit("no cloud picture in the last 6 hours")
    with ThreadPoolExecutor(8) as ex:
        past = [k for k in ex.map(lambda d: key_at(t - dt.timedelta(days=d)), range(1, DAYS + 1)) if k]
    if len(past) < 4:
        sys.exit("too few past pictures to tell cloud from cold ground")
    temp, yy = read(key)
    # the second warmest at this hour over the week (the warmest alone would keep any glitch)
    first = second = np.where(np.isnan(temp), -1, temp)
    second = np.full_like(first, -1)
    for k in past:
        a, _ = read(k)
        a = np.where(np.isnan(a), -1, a)
        second = np.maximum(second, np.minimum(first, a))
        first = np.maximum(first, a)
    clear = np.where(second > 0, second, first)

    lat = np.abs(yy)[:, None]
    # a spot counts as cloud when it is colder than its clear sky; cold regions vary more from day to day, so they need more
    swing = 5 + 9 * smooth(lat, 30, 60)
    cloud = np.clip((clear - temp - swing) / 62, 0, 1) ** .8
    storm = smooth(218 - temp, 0, 22) * (1 - smooth(lat, 45, 58))  # near the poles any high cloud is this cold
    seen = np.isfinite(temp).astype("f4")
    edge = smooth(blur(seen, 40), .55, 1) * (1 - smooth(lat, 62, 71))  # fade out where the satellites can't see
    v = np.where(np.isfinite(temp), np.maximum(cloud * 200, (storm > 0) * (200 * cloud + (255 - 200 * cloud) * storm)), 0) * edge
    v = np.nan_to_num(v)
    if (v > 40).mean() < .1 or (v > 40).mean() > .85:
        sys.exit(f"the cloud picture looks wrong ({(v > 40).mean():.0%} cloudy)")
    OUT.mkdir(parents=True, exist_ok=True)
    pic = Image.fromarray(v.astype("u1")).convert("RGB")
    pic.save(OUT / "weather.webp", quality=62, method=6)
    pic.resize((W // 2, H // 2), Image.LANCZOS).save(OUT / "weather-small.webp", quality=62, method=6)  # phones
    (OUT / "weather.json").write_text(json.dumps({"t": int(t.timestamp()), "lat": LAT}))
    print(f"clouds at {t:%Y-%m-%d %H:%M} UTC, {(v > 40).mean():.0%} cloudy, {(OUT / 'weather.webp').stat().st_size / 1e3:.0f} kB")


if __name__ == "__main__":
    main()
