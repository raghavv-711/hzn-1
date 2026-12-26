"""Record a fresh snapshot of every airborne flight and rebuild the website's globe data.

    python3 tools/refresh_snapshot.py [--pulls 3] [--gap 240]

Pulls OpenSky's global feed a few times (a few minutes apart, so each plane gets a short trail), adds aircraft
it didn't hear from adsb.lol (see LOL_POINTS), runs the fuel model on every flight, and writes docs/globe/data.js, more.json and docs/assets/globe-points.json through
site-src/build_site.py. Recent paths are kept in .fuel-horizon-cache/history.json.gz between runs, so trails
grow longer when this runs on a schedule. Country, state, city and airport shapes live in docs/globe/static.js,
which this leaves alone since they don't change.

Exits with an error (leaving the site's data untouched) if OpenSky can't be reached or returns too few flights.
"""
import argparse, gzip, json, math, os, re, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "site-src"))
import fuel_horizon as F  # noqa: E402
import build_site  # noqa: E402

REPLAY_DIR = F.CACHE / "replay"   # one compact frame per run, kept between runs like the flight paths
REPLAY_HOURS = 24.5
REPLAY_MIN_GAP = 40 * 60      # pushes add extra frames; keep at most one per 40 minutes
MIN_FLIGHTS = 2000      # a healthy global pull has 5,000-10,000 airborne aircraft
# What adsb.lol is asked for on top of OpenSky, one request each: everything within 250 nm of a point, or a kind of
# aircraft worldwide (balloons, then common helicopters). Picked by how many aircraft each added on 2026-12-26 at 19:50
# UTC; the 52 that were answered added 917. Twenty an hour stays inside its 500 free requests a day; with a free key (ADSB_LOL_KEY)
# the limit is 1,000, so the refresh asks for MORE too.
LOL_TYPES = ["BALL", "B407", "R44", "EC30"]
LOL_POINTS = [(29, -81), (37, -77), (34, -117), (38, -87), (39, -110), (25, 55), (31, -88), (44, -77), (45, -88),
              (46, -110), (32, -97), (39, -98), (46, -99), (33, -107), (51, 21), (-41, 174)]
MORE_TYPES = ["SHIP", "GLID", "Q9", "EC35", "AS50", "B06", "R66", "B429", "EC45", "A139"]
MORE_POINTS = [(40, -121), (-23, -47), (19, -99), (4, -74), (41, -4), (40, 15), (47, -121), (46, 11), (52, 9), (53, -4)]
TRAIL_KEEP = 7200       # seconds of path to ship with the snapshot
TRAIL_STEP = 180        # one trail point every 3 minutes keeps the file small


def compact_trails(encoded, hexes, now):
    """Server trails (delta-encoded t, lat*1e4, lon*1e4, ft) → thinned, coarser delta encoding for the globe."""
    out = {}
    for h, f in encoded.items():
        if h not in hexes:
            continue
        t = la = lo = al = 0; pts = []
        for i in range(0, len(f) - 3, 4):
            t += f[i]; la += f[i + 1]; lo += f[i + 2]; al += f[i + 3]; pts.append((t, la, lo, al))
        pts = [p for p in pts if now - p[0] <= TRAIL_KEEP]
        keep, last = [], -1e9
        for i, p in enumerate(pts):
            if p[0] - last >= TRAIL_STEP or i == len(pts) - 1:
                keep.append(p); last = p[0]
        if len(keep) < 2:
            continue
        flat, prev = [], None
        for p in keep:
            cur = (p[0], round(p[1] / 10), round(p[2] / 10), round(p[3] / 100))  # 0.001° and 100 ft steps
            flat.extend(cur if prev is None else [c - q for c, q in zip(cur, prev)]); prev = cur
        out[h] = flat
    return out


CARRY_MAX_AGE = 14 * 3600   # longest a plane is carried along its route after it was last heard
CARRY_MAX_GAP = 3 * 3600    # only carry from a recent snapshot
EST = 17                    # row index of the "estimated" flag (1 = position worked out from the route, not heard)


def carry_forward(rows, t):
    """Planes in the site's previous snapshot that aren't in this one, usually because they flew out of range of the
    volunteer receivers (most of Africa, the oceans). If they have a known route and can't have landed yet, keep them,
    flagged as estimated: the page moves them along their route from where they were last heard."""
    path = ROOT / "docs" / "globe" / "data.js"
    try:
        txt = path.read_text(encoding="utf-8")
        prev = json.loads(txt[txt.index("=") + 1:].rstrip().rstrip(";"))
    except (OSError, ValueError):
        return [], {}, {}, {}
    if not 0 < t - prev.get("t", 0) <= CARRY_MAX_GAP:
        return [], {}, {}, {}
    seen, out = {r[0] for r in rows}, []
    for r in prev["p"]:
        o, d = r[11], r[12]
        if r[0] in seen or not (o and d) or d not in prev["ap"]:
            continue
        gs, alt, tpos = r[6] or 0, r[5] or 0, (r[14] or 0) / 1000  # position time is in milliseconds
        if gs < 150 or alt < 8000 or t - tpos > CARRY_MAX_AGE:
            continue
        lat2, lon2 = prev["ap"][d][2], prev["ap"][d][3]
        p1, p2, dl = math.radians(r[3]), math.radians(lat2), math.radians(lon2 - r[4])
        left = 6371 * math.acos(max(-1, min(1, math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl))))
        if gs * 1.852 * (t - tpos) / 3600 >= left - 60:  # would be landing by now
            continue
        row = list(r) + [0] * max(0, EST + 1 - len(r))
        row[EST] = 1
        out.append(row)
    keep = {r[0] for r in out}
    ap = {c: prev["ap"][c] for r in out for c in (r[11], r[12]) if c in prev["ap"]}
    info = prev.get("info")
    if info is None:  # the details are in their own file, used only if it is from the same snapshot
        try:
            more = json.loads((ROOT / "docs" / "globe" / "more.json").read_text(encoding="utf-8"))
            info = more["info"] if more.get("t") == prev["t"] else {}
        except (OSError, ValueError, KeyError):
            info = {}
    info = {h: v for h, v in info.items() if h in keep}
    als = {k: v for k, v in prev.get("airlines", {}).items() if any(r[1][:3] == k for r in out)}
    return out, ap, info, als


def save_frame(rows, ap, t):
    """Store this snapshot as a replay frame: per plane hex, position, height, heading and fuel left, plus totals."""
    hexes, vals, burn, modelled = [], [], 0.0, 0
    for r in rows:
        f = r[16] if len(r) > 16 else 0
        if f:
            modelled += 1; burn += f[7]
        hexes.append(r[0])
        frac = build_site.fuel_frac(r, ap)
        vals += [round(r[3] * 100), round(r[4] * 100), round(r[5] / 100), round(r[7] or 0), -1 if frac < 0 else round(frac * 100)]
    REPLAY_DIR.mkdir(parents=True, exist_ok=True)
    frame = {"t": t, "n": len(rows), "modelled": modelled, "burn": round(burn), "h": hexes, "v": vals}
    with gzip.open(REPLAY_DIR / f"{t}.json.gz", "wt") as fh:
        json.dump(frame, fh, separators=(",", ":"))


def write_replay(now):
    """Combine the last day's frames into docs/globe/replay.json (newest wins when two are close together)."""
    files = sorted(REPLAY_DIR.glob("*.json.gz"), key=lambda p: -int(p.name.split(".")[0])) if REPLAY_DIR.exists() else []
    keep, last = [], None
    for p in files:
        t = int(p.name.split(".")[0])
        if now - t > REPLAY_HOURS * 3600:
            p.unlink(); continue
        if last is not None and last - t < REPLAY_MIN_GAP:
            p.unlink(); continue
        keep.append(p); last = t
    frames = []
    for p in reversed(keep):
        with gzip.open(p, "rt") as fh:
            frames.append(json.load(fh))
    out = ROOT / "docs" / "globe" / "replay.json"
    globals()["_frames"] = frames
    out.write_text(json.dumps({"frames": frames}, separators=(",", ":")))
    print(f"replay: {len(frames)} frames over {(frames[-1]['t'] - frames[0]['t']) / 3600:.1f} h, "
          f"{out.stat().st_size / 1e6:.1f} MB" if frames else "replay: no frames yet", flush=True)


def write_airports(rows, ap, t):
    """docs/globe/airports.json for the Globe's airport view: per airport, the flights that landed and took off in the
    last 24 hours and the fuel they burned.

    A ledger of every routed flight is kept between runs (next to the replay frames, so it shares their cache). Each
    snapshot updates a flight's take-off and landing times from its distance and speed; a flight that stops being heard
    counts as landed once it was due. Landed flights count their whole trip, flights still in the air what they have
    burned so far."""
    path = REPLAY_DIR / "airports.ledger"
    try:
        led = json.loads(gzip.decompress(path.read_bytes()))
    except (OSError, ValueError):
        led = {"since": t, "fl": {}}
    fl = led["fl"]   # hex -> [[from, to, took off, lands, trip kg, burned kg when last heard, last heard, km flown], ...]
    for r in rows:
        f, o, d = (r[16] if len(r) > 16 else 0), r[11], r[12]
        if o not in ap or d not in ap or o == d:
            continue
        D = build_site.hav(ap[o][2], ap[o][3], ap[d][2], ap[d][3])
        rem = build_site.hav(r[3], r[4], ap[d][2], ap[d][3])
        flown, seen, kmh = max(0, D - rem), (r[14] or t * 1000) / 1000, max(r[6] or 0, 150) * 1.852
        dep, arr = seen - flown / max(kmh, 460) * 3600, seen + rem / kmh * 3600
        trip = used = 0
        if f and f[0]:
            trip = f[0] - f[2]                                # taxi and trip, without reserves
            used = min(trip, f[0] * (1 - max(0, build_site.fuel_frac(r, ap))))
        legs = fl.setdefault(r[0], [])
        old = legs[-1] if legs else None
        if old and old[:2] == [ap[o][0], ap[d][0]] and flown >= old[7] - 50 and seen < old[3] + 3600:
            old[3:] = [round(arr), round(trip) or old[4], round(used) or old[5], round(seen), round(flown)]
            continue
        if old and old[3] > seen:                             # still due to be flying: its route has been corrected
            legs.pop()
        legs.append([ap[o][0], ap[d][0], round(dep), round(arr), round(trip), round(used), round(seen), round(flown)])
    start, out = max(led["since"], t - 86400), {}
    for h in list(fl):
        fl[h] = [x for x in fl[h] if x[3] > t - 90000]
        if not fl[h]:
            del fl[h]; continue
        for a, b, dep, arr, trip, used, seen, _ in fl[h]:
            if start < arr <= t:
                s = out.setdefault(b, [0, 0, 0, 0]); s[0] += 1; s[2] += trip
            if start < dep <= t:
                so_far = trip if arr <= t else used + (trip - used) * min(1, max(0, t - seen) / max(1, arr - seen))
                s = out.setdefault(a, [0, 0, 0, 0]); s[1] += 1; s[3] += round(so_far)
    REPLAY_DIR.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(json.dumps(led, separators=(",", ":")).encode()))
    (ROOT / "docs" / "globe" / "airports.json").write_text(json.dumps({"t": t, "since": start, "ap": out}, separators=(",", ":")))
    print(f"airports: {len(out)} with flights since {(t - start) / 3600:.1f} h ago, {len(fl):,} aircraft in the ledger", flush=True)


def seats_for(icao):
    """Typical seats for an aircraft type, from the published figures the fuel model is tuned on (None if unknown)."""
    import fuel_model as M
    if icao in M.JETS:
        return M._seats(icao, M.JETS[icao][0])
    if icao in M.RATED:
        s = [r[3] for r in M.REFS if r[0] in M.RATED[icao][0]]
        return sum(s) / len(s) if s else None
    return None


def type_name(icao):
    import fuel_model as M
    names = (M.JETS.get(icao) or (None, []))[1] if icao in M.JETS else (M.RATED.get(icao) or ([],))[0]
    return names[0] if names else icao


def write_stats(rows, ap, airlines, t):
    """docs/stats/stats.json for the dashboard: totals now, the last 24 hours, rankings and per-flight scenario inputs."""
    from collections import Counter, defaultdict
    hav = build_site.hav
    burn = 0.0; modelled = 0; flights = []; al = defaultdict(lambda: {"n": 0, "burn": 0.0, "eff": []})
    routes, types, seat_cache = Counter(), Counter(), {}
    for r in rows:
        f = r[16] if len(r) > 16 else 0
        cs, typ, cls, o, de = r[1], r[2], r[9], r[11], r[12]
        if typ:
            types[typ] += 1
        if o in ap and de in ap:
            routes[(ap[o][0], ap[de][0])] += 1
        code = cs[:3] if re.match(r"^[A-Z]{3}\d", cs) and cs[:3] in airlines and airlines[cs[:3]][0] else None
        if code:
            al[code]["n"] += 1
        if not f:
            continue
        modelled += 1; burn += f[7]
        if code:
            al[code]["burn"] += f[7]
        if f[0] and o in ap and de in ap:
            D = hav(ap[o][2], ap[o][3], ap[de][2], ap[de][3])
            if typ not in seat_cache:
                seat_cache[typ] = seats_for(typ)
            seats = seat_cache[typ]
            trip = f[0] - f[2]                                 # taxi + trip, without reserves
            need = trip * 4190 / (f[6] * 0.9)                  # battery Wh/kg needed if the battery weighed as much as a full tank
            flights += [round(D), round(trip), round(need), cls, round(seats or 0)]
            if seats and D > 300 and code:
                al[code]["eff"].append(f[1] / D / seats * 3.16 * 1000)  # g CO2 per seat-km on this trip
    top_al = sorted(al.items(), key=lambda kv: -kv[1]["burn"])[:15]
    eff = sorted(((k, v) for k, v in al.items() if len(v["eff"]) >= 8), key=lambda kv: sum(kv[1]["eff"]) / len(kv[1]["eff"]))
    out = {
        "t": t, "n": len(rows), "modelled": modelled, "burn": round(burn),
        "history": [[fr["t"], fr["n"], fr["burn"], fr.get("modelled", 0)] for fr in globals().get("_frames", [])],
        "airlines": [[k, airlines[k][0], v["n"], round(v["burn"])] for k, v in top_al],
        "efficiency": [[k, airlines[k][0], len(v["eff"]), round(sum(v["eff"]) / len(v["eff"]), 1)] for k, v in eff],
        "routes": [[a, b, ap_name(ap, a), ap_name(ap, b), n] for (a, b), n in routes.most_common(10)],
        "types": [[k, type_name(k), n] for k, n in types.most_common(12)],
        "flights": flights,
    }
    p = ROOT / "docs" / "stats" / "stats.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(re.sub(r"\s*[–—]\s*", lambda m: " - " if m.group(0).strip() != m.group(0) else "-",
                        json.dumps(out, separators=(",", ":"), ensure_ascii=False)))
    print(f"stats: {len(flights) // 5:,} routed modelled flights, {len(eff)} airlines rated for efficiency", flush=True)


def ap_name(ap, iata):
    for v in ap.values():
        if v[0] == iata:
            return v[1]
    return iata


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--pulls", type=int, default=3, help="global pulls to make (4 OpenSky credits each)")
    ap.add_argument("--gap", type=float, default=240, help="seconds between pulls")
    args = ap.parse_args()

    F.ensure_static()
    routes, airports, types, aircraft, airlines = F.load_static()
    if F.FuelModel is not None:
        F.FUEL = F.FuelModel()
        print("fuel model: OpenAP, calibrated", flush=True)
    else:
        print("fuel model: OpenAP not installed, using the simple model", flush=True)
    live = F.Live(F.Matcher(routes, airports, types))
    print(f"restored recent paths for {live.load_history():,} aircraft", flush=True)

    got = 0
    for i in range(args.pulls):
        if i:
            time.sleep(args.gap)
        before = live.global_t
        live.pull_global()
        if live.global_t != before:
            got += 1
    if not got or len(live.global_rows) < MIN_FLIGHTS:
        live.save_history()
        sys.exit(f"refresh failed: {got} successful pulls, {len(live.global_rows)} flights. {live.global_note}")
    more = bool(os.environ.get("ADSB_LOL_KEY"))
    live.fill_in(LOL_POINTS + (MORE_POINTS if more else []), LOL_TYPES + (MORE_TYPES if more else []))
    rows, t = live.global_rows, live.global_t
    live.save_history()

    payload = live.payload(rows, {})
    hexes = {r[0] for r in rows}
    trails = compact_trails(live.trails(None, None, None, 60), hexes, t)
    info = {r[0]: aircraft[r[0]].split("\t") for r in rows if r[0] in aircraft}
    als = {r[1][:3]: list(airlines[r[1][:3]]) for r in rows
           if re.match(r"^[A-Z]{3}\d", r[1]) and r[1][:3] in airlines and airlines[r[1][:3]][0]}

    # planes that flew out of receiver range keep flying along their route, marked as estimated (globe only: the
    # replay and the stats count only planes that were heard)
    carried, c_ap, c_info, c_als = carry_forward(rows, t)
    ap_all = {**c_ap, **payload["ap"]}
    info.update({h: v for h, v in c_info.items() if h not in info}); als.update({k: v for k, v in c_als.items() if k not in als})
    trails.update(compact_trails(live.trails(None, None, None, 60), {r[0] for r in carried}, t))
    # country/state/city shapes and place names don't change, so they stay in docs/globe/static.js
    data = {"t": t, "ap": ap_all, "p": rows + carried, "trails": trails, "info": info, "airlines": als}
    js = json.dumps(data, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")
    js = re.sub(r"\s*[–—]\s*", lambda m: " - " if m.group(0).strip() != m.group(0) else "-", js)  # no en/em dashes in names on the site
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        f.write(js)
    save_frame(rows, payload["ap"], t)
    write_replay(t)
    write_airports(rows, payload["ap"], t)
    write_stats(rows, payload["ap"], airlines, t)
    build_site.build(f.name)
    modelled = sum(1 for r in rows if len(r) > 16 and r[16])
    kinds = [sum(1 for r in rows if r[9] == k) for k in (7, 8, 9, 10)]
    print("helicopters {}, gliders and ultralights {}, balloons and airships {}, drones {}".format(*kinds), flush=True)
    print(f"snapshot {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime(t))}: {len(rows):,} flights, "
          f"{modelled:,} modelled by type, {len(trails):,} trails, {len(carried):,} carried along their route", flush=True)


if __name__ == "__main__":
    main()
