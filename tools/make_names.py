"""Build docs/globe/names/: the smaller places the Globe page names as you zoom in, and its seas, states and mountains.

Towns come from GeoNames (CC BY 4.0), through two packages that carry its lists: geonamescache on PyPI (places of 500 people
and more) and all-the-cities on npm (which says what kind of place each is, so neighbourhoods can be told from towns).
States, seas, lakes, islands, ranges and peaks come from Natural Earth (public domain).

Each name carries one number, the height in km below which it may show. For a town that is worked out from its people and from
how far it is to the nearest bigger place, so a small town alone in Nebraska shows as early as a large suburb of Houston. For
an area it follows from how much room its name has inside it.

Files, all JSON; coordinates are thousandths of a degree, and rows run from the highest number down:
  world.json   {"p": towns, "g": areas, "a": [cells], "b": [cells], "c": see earlier()}: what shows from 900 km or more
  a_<row>_<col>.json   {"p", "g"}: a 20 degree square, what shows from 250 to 900 km
  b_<row>_<col>.json   {"p", "g"}: a 5 degree square, what shows below 250 km
  towns: [name, lat, lon, height, 1 for a neighbourhood]     areas: [name, lat, lon, height, kind], kind as in KINDS
row and col count squares from the south pole and from 180 W.

The search box finds the same places through docs/globe/names/find/, split by the first letters of the name (as search_key()
makes them; the page's placeKey() must agree), so that a search fetches a file or two:
  keys.json   the letters that have a file
  <letters>.json   {"w": [[where, short forms]], "k": [kinds], "r": rows}, rows from the most important down:
                   [name, lat, lon, number in w, km up to look from, number in k (0 a town), the name it was filed under if another]

Usage:  python3 tools/make_names.py [folder to keep the downloads in]
Needs numpy, and node with npm for the all-the-cities package. Takes about two minutes. Run site-src/build_site.py afterwards.
"""
import difflib
import io
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
GLOBE = ROOT / "docs" / "globe"
OUT = GLOBE / "names"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
GEONAMES = "https://files.pythonhosted.org/packages/48/c2/52f1b29de8839b4b55cd2641dfd722a6a94953d74fa82514e26084a92318/geonamescache-3.0.2-py3-none-any.whl"
KINDS = {"state": 0, "water": 1, "land": 2, "peak": 3}
WORLD_KM, A_KM = 900, 250        # what shows from this high up goes in world.json, and in the 20 degree squares
A_DEG, B_DEG = 20, 5
PX_PER_KM = 900 / (2 * math.tan(math.radians(19)))  # on a 900 px tall screen, times 1 / height (the camera's view is 38 degrees tall)
KM = 111.195                      # in a degree

fold = lambda s: "".join(c for c in unicodedata.normalize("NFD", s.lower()) if c.isalnum())


def fetch(name, url, folder):
    f = folder / name
    if not f.exists():
        with urllib.request.urlopen(url) as r:
            f.write_bytes(r.read())
    return f


def natural_earth(name, folder):
    return json.loads(fetch(name + ".geojson", NE + name + ".geojson", folder).read_text())["features"]


# ---------- towns ----------
STATES = {"AU": {"01": "Australian Capital Territory", "02": "New South Wales", "03": "Northern Territory", "04": "Queensland", "05": "South Australia", "06": "Tasmania", "07": "Victoria", "08": "Western Australia"},
          "FR": {"11": "Île-de-France", "24": "Centre-Val de Loire", "27": "Bourgogne-Franche-Comté", "28": "Normandy", "32": "Hauts-de-France", "44": "Grand Est", "52": "Pays de la Loire",
                 "53": "Brittany", "75": "Nouvelle-Aquitaine", "76": "Occitanie", "84": "Auvergne-Rhône-Alpes", "93": "Provence-Alpes-Côte d'Azur", "94": "Corsica"},
          "GB": {"ENG": "England", "SCT": "Scotland", "WLS": "Wales", "NIR": "Northern Ireland"}}


def whereabouts(z, towns, folder):
    """Country code and state code -> what to say after a town's name, and the short forms people type for it."""
    names = {k: v["name"] for k, v in json.loads(z.read("geonamescache/data/countries.json")).items()}
    at, units = {}, {}
    for t in towns:
        at.setdefault(f"{t['countrycode']}.{t['admin1code']}", []).append((t["longitude"], t["latitude"]))
    for f in natural_earth("ne_10m_admin_1_states_provinces", folder):
        p = f["properties"]
        if p["gn_a1_code"] in at and p["name"]:
            # the two lists sometimes number the units differently: the code counts only if its towns are where the unit is
            x0, y0, x1, y1 = f["bbox"]
            inside = sum(x0 - .1 < x < x1 + .1 and y0 - .1 < y < y1 + .1 for x, y in at[p["gn_a1_code"]])
            if inside < .9 * len(at[p["gn_a1_code"]]):
                continue
            units.setdefault(p["gn_a1_code"], set()).add(plain(p["name"], p["name_en"]))

    def say(cc, a1):
        unit = STATES.get(cc, {}).get(a1) or (lambda u: next(iter(u)) if len(u) == 1 else "")(units.get(f"{cc}.{a1}", ()))
        country = names.get(cc, cc)
        return ", ".join(x for x in (unit, country) if x), " ".join([a1, "USA", "US"] if cc == "US" else ["UK"] if cc == "GB" else [])
    return say


def geonames(folder):
    z = zipfile.ZipFile(io.BytesIO(fetch("geonamescache.whl", GEONAMES, folder).read_bytes()))
    places = json.loads(z.read("geonamescache/data/cities500.json"))
    kinds = folder / "kinds.json"
    if not kinds.exists():
        npm = folder / "npm"
        npm.mkdir(exist_ok=True)
        (npm / "package.json").write_text("{}")
        subprocess.run(["npm", "i", "--no-audit", "--no-fund", "--ignore-scripts", "all-the-cities@3.1.0"], cwd=npm, check=True, stdout=subprocess.DEVNULL)
        kinds.write_bytes(subprocess.run(["node", "-e", "process.stdout.write(JSON.stringify(Object.fromEntries(require('all-the-cities').map(c=>[c.cityId,c.featureCode]))))"],
                                         cwd=npm, check=True, capture_output=True).stdout)
    codes, say = json.loads(kinds.read_text()), whereabouts(z, places.values(), folder)
    out = []
    for p in places.values():
        code = codes.get(str(p["geonameid"]), "")
        if code in ("PPLW", "PPLQ", "PPLH", "PPLCH") or not p["name"] or len(p["name"]) > 34:
            continue  # gone, or a whole district written out
        others = [a for a in p["alternatenames"] if re.fullmatch(r"[A-Za-zÀ-ɏ' .-]{3,24}", a) and not a.isupper()] if p["population"] >= 300000 else []
        out.append((p["name"], p["latitude"], p["longitude"], p["population"], code == "PPLX", say(p["countrycode"], p["admin1code"]), others))
    return out


class Near:
    """Places already looked at, by square, to find the nearest one."""
    def __init__(self, deg):
        self.deg, self.cells = deg, {}

    def add(self, lat, lon, tag=None):
        self.cells.setdefault((int((lat + 90) // self.deg), int((lon + 180) // self.deg)), []).append((lat, lon, tag))

    def around(self, lat, lon, reach):
        n, c = int(360 / self.deg), math.cos(math.radians(min(abs(lat) + reach / KM, 89)))
        i, j, di = int((lat + 90) // self.deg), int((lon + 180) // self.deg), int(reach / KM / self.deg) + 1
        dj = min(int(reach / KM / self.deg / max(c, .02)) + 1, n // 2)
        for a in range(i - di, i + di + 1):
            for b in range(j - dj, j + dj + 1):
                yield from self.cells.get((a, b % n), ())


def km(a, b, c, d):
    x = (((d - b + 540) % 360) - 180) * math.cos(math.radians((a + c) / 2))
    return math.hypot(c - a, x) * KM


def height(near, pop):
    """Names at least about 80 px apart, and never from higher than the place's people warrant."""
    return min(17 * near, 20 * max(pop, 200) ** .42, 6000)


def earlier(known):
    """The Globe's own cities show by a rank of five steps, which hides some for too long (Kansas City, Stuttgart). The height
    each should show from, by name and latitude, where that is higher."""
    steps, out = [26000, 19000, 9000, 5000, 3000], {}
    for i, (name, lat, lon, rank, pop, *_) in enumerate(known):
        near = min((km(lat, lon, c[1], c[2]) for c in known if (c[4], c[0]) > (pop, name)), default=9999)
        h = height(near, pop)
        if h > (steps[rank] if rank < 5 else 1800):
            out[f"{name} {lat:g}"] = round(h)
    return out


def towns(known, folder):
    """known: the Globe's own 1,251 cities, which it already names, so they are left out here but still count as neighbours."""
    rows = sorted(geonames(folder), key=lambda p: (-p[3], p[0]))
    own, fine, coarse, out, find = Near(1), Near(.25), Near(4), [], []
    for c in known:
        own.add(c[1], c[2], fold(c[0]))
    for name, lat, lon, pop, part, where, others in rows:
        f = fold(name)
        # the same city under the same or nearly the same name, or the big place at the very spot
        if any(km(lat, lon, a, b) < (40 if t == f else 25 if pop > 50000 and difflib.SequenceMatcher(None, t, f).ratio() > .6 else 5 if pop > 100000 and not part else 0)
               for a, b, t in own.around(lat, lon, 40)):
            fine.add(lat, lon), coarse.add(lat, lon)
            continue
        near = min((km(lat, lon, a, b) for near, reach in ((fine, 20), (own, 20)) for a, b, _ in near.around(lat, lon, reach)), default=99)
        if near > 20:
            near = min((km(lat, lon, a, b) for near, reach in ((coarse, 400), (own, 400)) for a, b, _ in near.around(lat, lon, reach)), default=400)
        if near < .6:
            continue  # the same place twice
        fine.add(lat, lon), coarse.add(lat, lon)
        h = height(near, pop)
        out.append([re.sub(r" \(.*\)$", "", name), lat, lon, min(h, 45) if part else h, 1 if part else 0])
        find.append([out[-1][0], lat, lon, where, min(max(8 * max(pop, 200) ** .25, 25), 160), "", pop, others])
    return out, find


# ---------- areas ----------
SMALL = {"i": "Island", "is": "Islands", "mts": "Mountains", "mt": "Mount", "pen": "Peninsula", "ra": "Range", "arch": "Archipelago", "plat": "Plateau", "pt": "Point", "res": "Reservoir", "l": "Lake", "g": "Gulf", "str": "Strait"}
FIX = {"Bayern": "Bavaria", "Inner Seas": "Sea of the Hebrides", "Inner Sea": "Seto Inland Sea", "SOUTHERN ALPS": "Southern Alps", "KNUD RASMUSSEN LAND": "Knud Rasmussen Land",
       "Toscana": "Tuscany", "Sachsen": "Saxony", "Hessen": "Hesse", "Piemonte": "Piedmont", "Sicily": "Sicily", "Bretagne": "Brittany", "Corse": "Corsica", "Xizang": "Tibet", "Ataturk Barajt": "Atatürk Reservoir"}


def title(s):
    return re.sub(r"[^\W\d_]+(?:['’‘][^\W\d_]+)*", lambda m: m[0].capitalize() if len(m[0]) > 3 or m.start() == 0 or m[0] in ("SEA", "BAY", "RED") else m[0].lower() if m[0].lower() in ("of", "the", "de", "la", "al", "du", "da") else m[0].capitalize(), s)


def plain(name, english=None):
    """The English name when it is clearly the same one (Natural Earth's translations are sometimes of another place), without abbreviations."""
    if not name:
        return None
    if name in FIX:
        return FIX[name]
    name = " ".join(name.replace("- ", "-").split())
    if english and (difflib.SequenceMatcher(None, fold(name), fold(english)).ratio() >= .5 or set(map(fold, re.split(r"\W+", name))) & set(w for w in map(fold, re.split(r"\W+", english)) if len(w) > 3)):
        name = english.split("/")[0]
    if name.isupper():
        name = title(name)
    return re.sub(r"\b([A-Za-z]+)\.", lambda m: SMALL.get(m[1].lower(), m[0]), name).strip()


def middle(geom):
    """The roomiest spot of an area's largest piece (lat, lon), how far that is from its edge, and its size, in km."""
    best = None
    for poly in geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]:
        ring = np.array([p[:2] for p in poly[0]], float)
        c = math.cos(math.radians(np.clip(ring[:, 1].mean(), -85, 85)))
        x, y = ring[:, 0] * c, ring[:, 1]
        area = abs(np.dot(x[:-1], y[1:]) - np.dot(x[1:], y[:-1])) / 2
        if best is None or area > best[0]:
            best = (area, poly, c)
    area, poly, c = best
    ax, ay, bx, by = [], [], [], []
    for r in poly:
        r = np.array([p[:2] for p in r], float)
        ax.append(r[:-1, 0] * c), ay.append(r[:-1, 1]), bx.append(r[1:, 0] * c), by.append(r[1:, 1])
    ax, ay, bx, by = map(np.concatenate, (ax, ay, bx, by))
    x0, x1, y0, y1 = ax.min(), ax.max(), ay.min(), ay.max()
    spot, room = ((x0 + x1) / 2, (y0 + y1) / 2), -1
    for step in range(4):  # a coarse grid, then finer ones round the best spot
        n = 24 if step == 0 else 8
        gx, gy = np.meshgrid(np.linspace(x0, x1, n + 2)[1:-1], np.linspace(y0, y1, n + 2)[1:-1])
        for px, py in zip(gx.ravel(), gy.ravel()):
            cross = (ay > py) != (by > py)
            if not (np.count_nonzero(cross & (px < (bx - ax) * (py - ay) / np.where(by == ay, 1, by - ay) + ax)) & 1):
                continue
            dx, dy = bx - ax, by - ay
            t = np.clip(((px - ax) * dx + (py - ay) * dy) / np.maximum(dx * dx + dy * dy, 1e-18), 0, 1)
            d = math.sqrt(((ax + t * dx - px) ** 2 + (ay + t * dy - py) ** 2).min())
            if d > room:
                spot, room = (px, py), d
        w, h = (x1 - x0) / (n / 2), (y1 - y0) / (n / 2)
        x0, x1, y0, y1 = spot[0] - w, spot[0] + w, spot[1] - h, spot[1] + h
    return spot[1], spot[0] / c, max(room, 0) * KM, math.sqrt(area) * KM


def fits(name, size, px):
    """The height at which a name, at px per letter, is as wide as an area of this size."""
    return PX_PER_KM * size / (px * len(name) + 10)


def areas(known, countries, folder):
    out, taken = [], {fold(c) for c in countries}
    add = lambda name, lat, lon, h, kind, word, where="": out.append([name, lat, lon, h, KINDS[kind], word, where])
    cities = Near(1)
    for c in known:
        cities.add(c[1], c[2], fold(c[0]))
    for f in natural_earth("ne_10m_admin_1_states_provinces", folder):
        p = f["properties"]
        name = plain(p["name"], p["name_en"])
        if not name or not f["geometry"] or p["min_label"] > 9 or fold(name) in taken:
            continue
        if name != p["name"]:  # Edo State is Edo, but the Free State stays
            name = re.sub(r" (Province|Prefecture|Governorate|Department|Oblast|Voivodeship|District|County|Parish|Municipality|State)$", "", name)
        lat, lon, room, size = middle(f["geometry"])
        if p["adm0_a3"] != "USA" and any(t == fold(name) and km(lat, lon, a, b) < 200 for a, b, t in cities.around(lat, lon, 200)):
            continue  # named after its city, which is on the map already
        add(name, lat, lon, min(fits(name, size, 10) * .5, 6500), "state", p["type_en"] if p["type_en"] in ("Province", "Region", "Department", "County", "Prefecture", "Territory", "District", "Governorate") else "State", p["admin"])
    for f in natural_earth("ne_10m_geography_marine_polys", folder):
        p = f["properties"]
        name = plain(p["name"], p["name_en"])
        if not name or p["featurecla"] == "ocean":
            continue  # the oceans are in the page itself, as they show from far out
        lat, lon, room, size = middle(f["geometry"])
        add(name, lat, lon, min(fits(name, (size + 2 * room) / 2, 8) * .7, 9000), "water", {"generic": "Water", "reef": "Reef"}.get(p["featurecla"], p["featurecla"].capitalize()))
    for f in natural_earth("ne_10m_lakes", folder):
        name = plain(f["properties"]["name"])
        if name:
            lat, lon, room, size = middle(f["geometry"])
            add(re.sub(r"^Ozero ", "Lake ", name), lat, lon, min(fits(name, (size + 2 * room) / 2, 8), 6000), "water", "Reservoir" if f["properties"]["featurecla"] == "Reservoir" else "Lake")
    for f in natural_earth("ne_10m_geography_regions_polys", folder):
        p = f["properties"]
        name = plain(p["NAME"], p["NAME_EN"])
        if not name or p["FEATURECLA"] in ("Continent", "Dragons-be-here", "Lake", "Coast", "Geoarea") or fold(name) in taken:
            continue
        lat, lon, room, size = middle(f["geometry"])
        add(name, lat, lon, min(fits(name, size, 8) * (.9 if "Island" in p["FEATURECLA"] else .2 if p["FEATURECLA"] in ("Plain", "Lowland", "Plateau", "Basin") else .35), 4500), "land", {"Island group": "Islands", "Range/mtn": "Mountains", "Pen/cape": "Peninsula"}.get(p["FEATURECLA"], p["FEATURECLA"]))
    for f in natural_earth("ne_10m_geography_regions_elevation_points", folder):
        p = f["properties"]
        if p["featurecla"] == "mountain" and p["name"]:
            lon, lat = f["geometry"]["coordinates"][:2]
            add(plain(p["name"]), lat, lon, {1: 3000, 2: 2400, 3: 1800, 4: 1300, 5: 900, 6: 600, 7: 400}.get(p["scalerank"], 220), "peak", "Mountain")
    # the same name twice in one spot (a lake cut in two by a border, Florida the state and the peninsula)
    seen, one = Near(2), []
    for g in sorted(out, key=lambda g: -g[3]):
        f = fold(g[0])
        if g[3] < 4 or any(t == f and km(g[1], g[2], a, b) < 400 for a, b, t in seen.around(g[1], g[2], 400)):
            continue
        seen.add(g[1], g[2], f)
        one.append(g)
    return one


# ---------- search ----------
LETTERS = str.maketrans({"ß": "ss", "ø": "o", "œ": "oe", "æ": "ae", "ł": "l", "đ": "d", "ı": "i", "ə": "e", "ð": "d", "þ": "th", "'": "", "’": "", "‘": "", "ʻ": "", "`": ""})


def search_key(s):
    """The name as it is searched for: small plain letters, words apart by one space, and St, Ft and Mt written out."""
    s = "".join(c for c in unicodedata.normalize("NFD", s.lower().translate(LETTERS)) if not "\u0300" <= c <= "\u036f")
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return re.sub(r"^(st|ft|mt)(?= )", lambda m: {"st": "saint", "ft": "fort", "mt": "mount"}[m[0]], s)


def write_search(find, places, folder):
    """find: towns with their people; places: areas(). The order in a file is by people, with areas among them by size."""
    rows = [(pop, [name, lat, lon, where, look, "", other]) for name, lat, lon, where, look, _, pop, others in find
            for other in [""] + list({search_key(o): o for o in others if search_key(o) != search_key(name)}.values())]
    rows += [(h * 200, [name, lat, lon, (where, ""), min(max(h * .6, 20), 5500), word, other]) for name, lat, lon, h, _, word, where in places
             for other in {"", re.sub(r"^(Mount|Lake|Mont|Cerro|Gora|Gulf of|Bay of|Sea of) ", "", name).replace(name, "")}]  # Everest finds Mount Everest
    filed = {}
    for pop, r in sorted(rows, key=lambda r: -r[0]):
        letters = search_key(r[6] or r[0]).replace(" ", "")
        if len(letters) > 1:
            filed.setdefault(letters[:2], []).append((letters, r))
    done = {}
    while filed:  # a file with too many is split by one more letter
        k, rs = filed.popitem()
        longer = [x for x in rs if len(x[0]) > len(k)]
        if len(rs) > 2500 and len(k) < 5 and longer:
            for x in longer:
                filed.setdefault(x[0][:len(k) + 1], []).append(x)
            rs = [x for x in rs if len(x[0]) == len(k)]
        if rs:
            done[k] = [r for _, r in rs]
    (folder / "find").mkdir()
    for k, rs in done.items():
        w, kinds, out = {}, {"Town": 0}, []
        for name, lat, lon, where, look, word, other in rs:
            row = [name, round(lat * 1000), round(((lon + 180) % 360 - 180) * 1000), w.setdefault(where, len(w)), round(look), kinds.setdefault(word or "Town", len(kinds))]
            out.append(row + [other] if other else row if row[5] else row[:5])
        (folder / "find" / f"{k}.json").write_text(json.dumps({"w": list(w), "k": list(kinds), "r": out}, separators=(",", ":"), ensure_ascii=False))
    (folder / "find" / "keys.json").write_text(json.dumps(sorted(done), separators=(",", ":")))
    sizes = [f.stat().st_size for f in (folder / "find").iterdir()]
    print(f"search: {len(rows)} names in {len(sizes)} files, {sum(sizes) / 1e6:.1f} MB, the largest {max(sizes) / 1e3:.0f} KB")


def main():
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
    folder.mkdir(parents=True, exist_ok=True)
    s = (GLOBE / "static.js").read_text()
    static = json.loads(s[s.index("{"):s.rindex("}") + 1])
    countries = [r[2] for r in static["areas"]["index"] if r[1] == "Country"]
    people, find = towns(static["places"], folder)
    places = areas(static["places"], countries, folder)
    lists = {"p": people, "g": [g[:5] for g in places]}
    files = {}
    for k, rows in lists.items():
        for name, lat, lon, h, kind in sorted(rows, key=lambda r: -r[3]):
            deg, level = (0, "world") if h >= WORLD_KM else (A_DEG, "a") if h >= A_KM else (B_DEG, "b")
            key = level if not deg else f"{level}_{int((lat + 90) // deg)}_{int(((lon + 180) % 360) // deg)}"
            row = [name, round(lat * 1000), round(((lon + 180) % 360 - 180) * 1000), round(h)]
            files.setdefault(key, {"p": [], "g": []})[k].append(row + ([kind] if k == "g" or kind else []))
    files["world"]["c"] = earlier(static["places"])
    for level in "ab":
        files["world"][level] = sorted(k[2:] for k in files if k.startswith(level + "_"))
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    for key, d in files.items():
        (OUT / f"{key}.json").write_text(json.dumps(d, separators=(",", ":"), ensure_ascii=False))
    write_search(find, places, OUT)
    print(f"{len(lists['p'])} towns and neighbourhoods, {len(lists['g'])} areas, {len(files)} files, "
          f"{sum(f.stat().st_size for f in OUT.glob('*.json')) / 1e6:.1f} MB; world.json {(OUT / 'world.json').stat().st_size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
