"""Turn the finished layout of the HZN-1 checker into the two files the Built in silicon page draws and runs:

    python3 tools/make_block.py <unzipped GDS_logs artifact>      (pip install gdstk pillow)

  docs/silicon/block.json  every logic cell and routed wire, and the gate netlist the page simulates
  docs/silicon/cells.webp  the transistor level of the same layout: red = silicon, green = gates, blue = local wiring

The input is the GDS_logs artifact of the "gds" workflow in raghavv-711/hzn-1-silicon (final/def, final/nl, final/gds).
Nothing here is invented: positions, wires and gates come straight from those files.
"""
import json, re, sys
from pathlib import Path

import gdstk
from PIL import Image, ImageDraw

DOCS = Path(__file__).resolve().parent.parent / "docs" / "silicon"
TOP = "tt_um_raghavv711_hzn1_crc"
W, H = 161000, 111520                       # nm, the DEF's DIEAREA
LAYER = {"met1": 1, "met2": 2, "met3": 3, "met4": 4}
WIDTH = {"met1": 140, "met2": 140, "met3": 300, "met4": 300}
SKIP = ("decap", "tap", "fill")             # not part of the logic; they show in the texture
OUT = ("X", "Y", "Q", "HI", "LO")


def main(src):
    final = next(Path(src).rglob("final/def")).parent
    text = (final / "def" / f"{TOP}.def").read_text()
    lib = gdstk.read_gds(next((final / "gds").glob("*.gds")))
    # a cell's width: its boundary layer (81/4)
    sizes = {}
    for c in lib.cells:
        m = re.search(r"sky130_fd_sc_hd__(\w+)", c.name)
        box = [p for p in c.polygons if (p.layer, p.datatype) == (81, 4)] if m else []
        if box:
            (x0, _), (x1, _) = box[0].bounding_box()
            sizes[m.group(1)] = round((x1 - x0) * 1000)

    # ---- gates
    nl = (final / "nl" / f"{TOP}.nl.v").read_text()
    nets, gates = {}, []
    name = lambda s: s.strip().lstrip("\\").strip()
    nid = lambda s: nets.setdefault(s, len(nets))
    alias = dict((name(a), name(b)) for a, b in re.findall(r"assign\s+(.+?)\s*=\s*(.+?);", nl))
    place = {}
    comps = text[text.index("\nCOMPONENTS"):text.index("END COMPONENTS")]
    for inst, kind, x, y in re.findall(r"-\s+(\S+)\s+sky130_fd_sc_hd__(\w+).*?(?:PLACED|FIXED)\s+\(\s*(\d+)\s+(\d+)\s*\)", comps, re.S):
        place[inst.replace("\\", "")] = (kind, int(x), int(y))
    kinds = []
    for kind, inst, pins in re.findall(r"sky130_fd_sc_hd__(\w+)\s+(\\?\S+)\s*\((.*?)\);", nl, re.S):
        if kind.startswith(SKIP):
            continue
        base = re.sub(r"_\d+$", "", kind)
        if base not in kinds:
            kinds.append(base)
        p = {a: name(b) for a, b in re.findall(r"\.(\w+)\s*\(([^()]*)\)", pins) if name(b)}
        out = next((p[o] for o in OUT if o in p), None)
        _, x, y = place[name(inst)]
        ins = {a: nid(alias.get(b, b)) for a, b in p.items() if a not in OUT and a not in ("VGND", "VNB", "VPB", "VPWR")}
        gates.append([kinds.index(base), x // 10, y // 10, sizes[kind] // 10, nid(out) if out else -1, ins])

    # ---- wires
    wires, vias = [], []
    def route(chunk, net, special):
        for seg in re.split(r"\bNEW\b|\+ ROUTED", chunk)[1:]:
            m = re.match(r"\s*(\w+)\s+(?:(\d+)\s+)?", seg)
            layer = m.group(1)
            body = re.sub(r"\+ SHAPE \w+|TAPER\w*|RECT \([^)]*\)", "", seg[m.end():])
            pts = []
            for a, b in re.findall(r"\(\s*(\S+)\s+(\S+)(?:\s+\S+)?\s*\)", body):
                pts.append((pts[-1][0] if a == "*" else int(a), pts[-1][1] if b == "*" else int(b)))
            via = re.search(r"\b(L1M1|M1M2|M2M3|M3M4|via\w*)", body)
            if layer in LAYER:
                w = int(m.group(2)) if special and m.group(2) else WIDTH[layer]
                for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                    wires.append([LAYER[layer], net, min(x0, x1) // 10, min(y0, y1) // 10, max(x0, x1) // 10, max(y0, y1) // 10, w // 10])
            if via and pts and not special:
                lo = {"L1M1": 0, "M1M2": 1, "M2M3": 2, "M3M4": 3}.get(via.group(1))
                if lo is not None:
                    vias.append([lo, net, pts[-1][0] // 10, pts[-1][1] // 10])
    sp = text[text.index("\nSPECIALNETS"):text.index("END SPECIALNETS")]
    for chunk in re.split(r"\n\s*- ", sp)[1:]:
        route(chunk, -1, True)
    ns = text[text.index("\nNETS"):text.index("END NETS")]
    missing = []
    for chunk in re.split(r"\n\s*- ", ns)[1:]:
        n = chunk.split()[0].replace("\\", "")
        n = alias.get(n, n)
        if n not in nets:
            missing.append(n)
        route(chunk, nid(n), False)
    # pins along the top edge, on met4
    pins = {}
    ps = text[text.index("\nPINS"):text.index("END PINS")]
    for n, x, y in re.findall(r"-\s+(\S+)\s+\+ NET.*?(?:PLACED|FIXED)\s+\(\s*(\d+)\s+(\d+)\s*\)", ps, re.S):
        pins[n] = [int(x) // 10, int(y) // 10]

    print(len(gates), "gates", len(wires), "wires", len(vias), "vias", len(nets), "nets; only in DEF:", missing[:8], "aliases", list(alias.items())[:12])
    names = [None] * len(nets)
    for k, v in nets.items():
        names[v] = k
    keep = {i: n for i, n in enumerate(names) if re.match(r"(rem|head|count|s_\w+|ui_in|uo_out|uio_out|clk|rst_n)\b|long_msg$|done$", n)}
    data = {"size": [W // 10, H // 10], "kinds": kinds, "gates": gates, "wires": wires, "vias": vias, "nets": len(nets), "names": keep,
            "alias": {k: v for k, v in alias.items()}, "pins": {k: v for k, v in pins.items() if re.match(r"ui_in\[[0-5]\]|uo_out\[[0-4]\]|clk|rst_n", k)}}
    out = DOCS / "block.json"
    out.write_text(json.dumps(data, separators=(",", ":")))
    print(out, out.stat().st_size // 1000, "kB")

    # ---- the transistor level as a picture
    S = 20                                   # pixels per micron, drawn at double and halved
    top = next(c for c in lib.cells if c.name == TOP)
    size = (round(W / 1000 * S), round(H / 1000 * S))
    chans = []
    for layer in (65, 66, 67):               # diffusion, polysilicon, local interconnect
        im = Image.new("L", size, 0)
        d = ImageDraw.Draw(im)
        for poly in top.get_polygons(layer=layer, datatype=20):
            d.polygon([(x * S - .5, (H / 1000 - y) * S - .5) for x, y in poly.points], fill=255)
        chans.append(im)
    # only 8 colors and hard edges, so lossless is small; the page's mipmaps smooth it
    Image.merge("RGB", chans).save(DOCS / "cells.webp", lossless=True, quality=100, method=6)
    print(DOCS / "cells.webp", size, (DOCS / "cells.webp").stat().st_size // 1000, "kB")


if __name__ == "__main__":
    main(sys.argv[1])
