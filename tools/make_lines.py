"""Build docs/globe/lines.bin: the Globe page's country borders and state lines, from Natural Earth (1:10m).

Only lines between neighbours are kept (no coastlines): the coast comes from the imagery itself, so the map doesn't
get a white outline round every shore. State and province lines are kept for the countries whose states the site
lists (the same nine as before).

Usage:  python3 tools/make_lines.py [folder with the Natural Earth .geojson files]
Without a folder, the two files are downloaded from github.com/nvkelso/natural-earth-vector.

File layout (little-endian), all coordinates in 1/10,000 of a degree:
  Int32  magic 0x4C4E4831 ('1HNL'), number of border lines, number of state lines, total number of deltas
  Int32  per line: point count n, first lon, first lat
  Int16  per line: (n - 1) pairs of (d lon, d lat)
A line whose step doesn't fit in 16 bits is split in two.
"""
import json
import struct
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "globe" / "lines.bin"
SRC = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
BORDERS = "ne_10m_admin_0_boundary_lines_land"
STATES = "ne_10m_admin_1_states_provinces_lines"
STATE_COUNTRIES = {"USA", "CAN", "BRA", "IND", "CHN", "RUS", "AUS", "IDN", "ZAF"}
TOL = 0.002  # degrees (about 200 m, finer than the source data is accurate): drops points on straight runs
Q = 10000


def load(name, folder):
    if folder:
        return json.loads((Path(folder) / f"{name}.geojson").read_text())
    with urllib.request.urlopen(SRC + name + ".geojson") as r:
        return json.loads(r.read())


def lines_of(fc, keep=lambda p: True):
    for ft in fc["features"]:
        g = ft["geometry"]
        if not g or not keep(ft["properties"]):
            continue
        for line in (g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]):
            if len(line) > 1:
                yield line


def chain(lines):
    """Join lines that meet end to start (Natural Earth cuts borders into thousands of short pieces)."""
    key = lambda p: (round(p[0] * Q), round(p[1] * Q))
    lines = [list(map(tuple, l)) for l in lines]
    starts = {}
    for i, l in enumerate(lines):
        starts.setdefault(key(l[0]), []).append(i)
    used, out = [False] * len(lines), []
    for i, l in enumerate(lines):
        if used[i]:
            continue
        used[i] = True
        cur = l[:]
        while True:
            nxt = [j for j in starts.get(key(cur[-1]), []) if not used[j]]
            if not nxt:
                break
            used[nxt[0]] = True
            cur += lines[nxt[0]][1:]
        out.append(cur)
    return out


def simplify(pts, tol):
    """Douglas-Peucker, iterative."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x0, y0), (x1, y1) = pts[a][:2], pts[b][:2]
        dx, dy = x1 - x0, y1 - y0
        L = (dx * dx + dy * dy) ** 0.5
        best, at = -1.0, -1
        for i in range(a + 1, b):
            x, y = pts[i][:2]
            d = abs(dy * (x - x0) - dx * (y - y0)) / L if L else ((x - x0) ** 2 + (y - y0) ** 2) ** 0.5
            if d > best:
                best, at = d, i
        if best > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(pts, keep) if k]


def encode(lines, tol):
    heads, deltas = [], []
    for line in chain(lines):
        q = [(round(p[0] * Q), round(p[1] * Q)) for p in simplify(line, tol)]
        q = [p for i, p in enumerate(q) if i == 0 or p != q[i - 1]]
        start = 0
        for i in range(1, len(q) + 1):
            if i == len(q) or abs(q[i][0] - q[i - 1][0]) > 32767 or abs(q[i][1] - q[i - 1][1]) > 32767:
                part = q[start:i]
                if len(part) > 1:
                    heads.append((len(part), *part[0]))
                    deltas += [(part[k][0] - part[k - 1][0], part[k][1] - part[k - 1][1]) for k in range(1, len(part))]
                start = i
    return heads, deltas


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else None
    bh, bd = encode(lines_of(load(BORDERS, folder)), TOL)
    sh, sd = encode(lines_of(load(STATES, folder), lambda p: p.get("ADM0_A3") in STATE_COUNTRIES), TOL * 2)  # fainter, so coarser
    heads, deltas = bh + sh, bd + sd
    out = struct.pack("<4i", 0x4C4E4831, len(bh), len(sh), len(deltas))
    out += struct.pack(f"<{3 * len(heads)}i", *[v for h in heads for v in h])
    out += struct.pack(f"<{2 * len(deltas)}h", *[v for d in deltas for v in d])
    OUT.write_bytes(out)
    print(f"{OUT.relative_to(ROOT)}: {len(bh)} border lines, {len(sh)} state lines, "
          f"{len(heads) + len(deltas)} points, {len(out) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
