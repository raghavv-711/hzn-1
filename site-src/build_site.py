"""Build the public website's sub-pages in ../docs from the page sources in this folder.

    python3 site-src/build_site.py [path/to/fh-data.json]

The site's structure lives in one place, SECTIONS below. The header on every page (with its phone menu), the
sub-tabs under a page's title, the footers, the sitemap and the 404 page are all written from it, so a page is added,
moved or renamed by changing SECTIONS and running this script. Then run tools/check_site.py to catch broken links.

Pages: docs/globe (Fuel Horizon snapshot), docs/chip (the HZN-1 concept explorer), docs/model (fuel model check),
docs/stats (fuel & CO2 dashboard), docs/silicon (the real CRC-24 checker layout; its images live in docs/silicon and
come from the hzn-1-silicon repo's GDS action), docs/about (the project) and docs/drivers (another idea).
Each page source marks where the shared parts go: <header data-site-header></header> (anything inside it is kept, in
the header beside the wordmark), <nav data-subnav></nav>, __FOOT__ and __ARROW__. __SK_name__ inlines a hand-drawn
sketch from sketches.json (drawn by tools/make_sketches.mjs); the landing page takes them between
<!-- sketch name --> and <!-- /sketch --> markers.
The Dashboard, Accuracy and For drivers pages draw their charts in the same hand with assets/pencil.js (PENCIL).
Every page but the globe and the chip explorer also loads assets/pages.css and assets/glossary.js (tap-to-explain
words). The glossary's words live in glossary.json: this script stamps them into assets/glossary.js and lists them on
the About page wherever its source says __GLOSSARY__.
The landing page (docs/index.html) and docs/assets are edited directly, except the landing page's header and
footer, which this script rewrites between their <!-- site header --> and <!-- site footer --> markers.
Passing a fresh fh-data.json (from the snapshot bundler) also refreshes the globe's recorded flights.
"""
import hashlib, json, math, re, sys
from pathlib import Path

SRC = Path(__file__).resolve().parent
DOCS = SRC.parent / "docs"

HEAD = ('<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        '<link rel="icon" href="../assets/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="../assets/touch-icon.png">\n'
        + '<link rel="stylesheet" href="../assets/site.css?v=__V_site.css__">\n'
        + ''.join(f'<script src="../assets/{n}.js?v=__V_{n}__" defer></script>\n' for n in ("analytics", "sitenav", "motion"))
        + '<style>@view-transition{navigation:auto}::view-transition-old(root),::view-transition-new(root){animation-duration:.32s}</style>\n'
        + ''.join(f'<meta {k}="{n}" content="{v}">\n' for k, n, v in [
            ("property", "og:image:width", "1200"), ("property", "og:image:height", "630"),
            ("property", "og:site_name", "Fuel Horizon"), ("property", "og:type", "website"), ("name", "theme-color", "#0b0d10"), ("name", "twitter:card", "summary_large_image")]))
LINKS = {  # the published artifact links become relative links inside the site
    "https://claude.ai/artifact/BPyUVxays1xfAfQw4hxFaD": "../globe/",
    "https://claude.ai/artifact/QikibNNyAbzssymtuLyMsT": "../model/",
    "https://claude.ai/artifact/FZrd6xYcEQB9wsWajUwTsp": "../chip/",
}


def localize(s):
    for a, b in LINKS.items():
        # internal links open in the same tab and lose the external-link arrow
        s = re.sub(r'href="' + re.escape(a) + r'"( target="_blank")?( rel="noopener")?', f'href="{b}"', s)
        s = s.replace(a, b)
    s = re.sub(r'(href="\.\./(?:globe|model|chip)/"[^>]*>[^<]*?) ↗', r"\1", s)
    assert "claude.ai/artifact" not in s
    return s


def rep(s, a, b):
    assert s.count(a) == 1, f"expected one match for {a[:60]!r}, found {s.count(a)}"
    return s.replace(a, b)


SITE = "https://hzn1.com/"
DESCRIPTIONS = {  # what search engines and link previews show for each page (search results cut them at about 155 characters)
    "globe": "See every flight in the air on a 3D globe, with an estimate of the fuel each plane has left. Search a flight, "
             "city or airport, or replay the last day.",
    "chip": "Explore HZN-1 in 3D: a design concept for a chip that decodes aircraft broadcasts. Pull its layers apart and "
            "follow one real message through it.",
    "model": "How close Fuel Horizon's estimates are: a fuel model for each aircraft type, checked against 126 published "
             "figures and about 5% off on ones it never saw.",
    "silicon": "One block of the HZN-1 chip, built as a real SkyWater SKY130 layout: it checks aircraft messages for "
               "damage, and you can run it in your browser.",
    "drivers": "An idea for ride-hail drivers: estimate fuel from the miles driven, predict the next fill-up and suggest "
               "a partner station. Watch a simulated shift.",
    "stats": "How much jet fuel airliners were burning at the latest snapshot, which airlines and aircraft burn it, and "
             "what cleaner fuels or batteries could save.",
    "about": "What Fuel Horizon is and who made it: a globe of every airliner with the fuel it has left, and HZN-1, a "
             "chip concept with one block built as a real layout.",
}
# each page's link-preview picture (tools/make_og.mjs draws them) and what it shows, for people who can't see it
PREVIEWS = {
    "globe": ("og-globe.jpg", "Planes over Europe on the Fuel Horizon globe, coloured by the fuel they have left."),
    "stats": ("og-stats.jpg", "The globe with glowing arcs along the routes burning the most jet fuel."),
    "model": ("og-model.jpg", "A chart of predicted against published fuel burn, with the dots close to the line."),
    "chip": ("og-chip.jpg", "The HZN-1 chip concept in 3D, with its layers pulled apart."),
    "silicon": ("og-silicon.jpg", "Part of a real chip layout: rows of logic cells in coloured metal layers."),
    "drivers": ("og-drivers.jpg", "Drawings of a car, a phone, a fuel pump and a coin, joined by arrows."),
    "about": ("og-about.jpg", "Drawings of a plane, radio receivers, a laptop and a globe, joined by arrows."),
}


# ---------- the site's structure: the header, sub-tabs, footers, sitemap and 404 page are all written from this ----------
# (section id, tab label, pages). A section's first page is where its tab goes. Each page: (folder under docs/, the
# label used in sub-tabs and menus, one line for the phone menu, how often it changes for the sitemap).
# Page folders are the site's public addresses: they never change, so links people have shared keep working.
SECTIONS = [
    ("globe", "Globe", [
        ("globe", "Every flight", "Every flight at the last snapshot, with fuel left", "hourly")]),
    ("how", "How it works", [
        ("model", "Accuracy", "How close the fuel estimates are to published figures", "monthly"),
        ("stats", "Dashboard", "Fuel burned and CO\u2082 at the latest snapshot", "hourly"),
        ("drivers", "For drivers", "An idea: the same estimate for ride-hail drivers", "monthly")]),
    ("chip", "Chip", [
        ("chip", "Concept", "HZN-1, a chip design that would do this on board", "monthly"),
        ("silicon", "Built in silicon", "One block of it, laid out as a real chip", "monthly")]),
    ("about", "About", [
        ("about", "The project", "What runs, what is built and what is a concept", "monthly")]),
]
PAGES = {pid: (sid, label, desc, freq) for sid, _, pages in SECTIONS for pid, label, desc, freq in pages}
SECTION = {sid: (tab, pages) for sid, tab, pages in SECTIONS}
GITHUB = "https://github.com/raghavv-711/hzn-1"
PAGES_CSS = ("silicon", "stats", "model", "drivers", "about")
PENCIL = ("stats", "model", "drivers")  # pages whose own scripts draw charts with assets/pencil.js
FIXED = ("globe", "chip")  # full-screen pages: the header stays put over the 3D view instead of scrolling away
LOGO = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/>'
        '<path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>')
ARROW = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
         'stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>')


def here(yes):
    return ' aria-current="page"' if yes else ""


def section_of(page):
    return PAGES[page][0] if page in PAGES else None


def header(page, root="../", slot=""):
    """The one site header: the wordmark (home), the four tabs, and on narrow screens a Menu button that opens every
    page. `page` is a page id from SECTIONS, "home" or "" (the 404 page); `root` is the way back to the site's root."""
    cur = section_of(page)
    tabs = []
    for sid, tab, pages in SECTIONS:
        first = pages[0][0]
        state = (' aria-current="page"' if first == page else ' aria-current="true"') if sid == cur else ""
        tabs.append(f'<li><a href="{root}{first}/"{state}><span>{tab}</span></a></li>')
    items = [f'<a class="sh-item" href="{root}"{here(page == "home")}><b>Home</b><small>The horizon, and what this project is</small></a>']
    for sid, tab, pages in SECTIONS:
        items.append('<hr class="sh-rule">')
        if len(pages) == 1:
            pid, _, desc, _ = pages[0]
            items.append(f'<a class="sh-item" href="{root}{pid}/"{here(pid == page)}><b>{tab}</b><small>{desc}</small></a>')
        else:
            items.append(f'<h2 class="sh-group">{tab}</h2>' + "".join(
                f'<a class="sh-item" href="{root}{pid}/"{here(pid == page)}><b>{label}</b><small>{desc}</small></a>'
                for pid, label, desc, _ in pages))
    return (f'<!-- site header: written by site-src/build_site.py from SECTIONS -->\n'
            f'<header class="sh{" sh-fixed" if page in FIXED else ""}" data-sh>\n'
            f'  <a class="sh-home" href="{root}"{here(page == "home")} aria-label="Fuel Horizon, home">{LOGO}<span>Fuel Horizon</span></a>\n'
            + (f"  {slot.strip()}\n" if slot.strip() else "") +
            f'  <nav class="sh-nav" aria-label="Site">\n'
            f'    <ul class="sh-tabs">{"".join(tabs)}</ul>\n'
            f'    <button class="sh-menu" type="button" aria-expanded="false" aria-controls="sh-panel">'
            f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
            f'<span>Menu</span></button>\n'
            f'    <div class="sh-panel" id="sh-panel" hidden>{"".join(items)}</div>\n'
            f'  </nav>\n'
            f'  <noscript><style>.sh .sh-menu{{display:none!important}}.sh .sh-tabs{{display:flex!important}}</style></noscript>\n'
            f'</header>\n<!-- /site header -->')


def subnav(page, root="../"):
    """The sub-tabs under a page's title, for sections with more than one page (How it works, Chip)."""
    sid = section_of(page)
    tab, pages = SECTION[sid]
    if len(pages) < 2:
        return ""
    links = "".join(f'<a href="{root}{pid}/"{here(pid == page)}>{label}</a>' for pid, label, _, _ in pages)
    return f'<nav class="subnav" aria-label="{tab}">{links}</nav>'


FOOT_NAMES = {"globe": "Globe", "chip": "Chip", "silicon": "Silicon", "about": "About"}  # shorter names where the footer's one row needs them
# The home page's globe shows EOxCloudless tiles close in. Their licence asks for this wording, legible and near the
# imagery, so it can't move to the About page with the other credits.
IMAGERY = ('<p class="sf-img">Close-up imagery: <a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> by '
           '<a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (contains modified Copernicus Sentinel data 2025)</p>')


def footer(page, root="../"):
    """The one site footer: the wordmark, every page in the header's order, and a quiet line with the maker, the
    credits (a section of the About page) and the source."""
    links = "".join(f'<li><a href="{root}{pid}/"{here(pid == page)}>{FOOT_NAMES.get(pid, label)}</a></li>'
                    for _, _, pages in SECTIONS for pid, label, _, _ in pages)
    return ('<footer class="sf">\n'
            f'      <div class="sf-top"><a class="sf-home" href="{root}"{here(page == "home")}>{LOGO}<span>Fuel Horizon</span></a>\n'
            f'        <nav aria-label="All pages"><ul>{links}</ul></nav></div>\n'
            f'      <div class="sf-end"><p>Made by Raghav Vijayapal</p><p><a href="{root}about/#credits">Credits</a><a href="{GITHUB}">GitHub</a></p></div>\n'
            + (f'      {IMAGERY}\n' if page == "home" else "") +
            '    </footer>')


SHARED = ("analytics", "sitenav", "motion")  # scripts every page loads (and assets/site.css, the shared palette and type)


def versioned(text):
    """Stamp the shared scripts' links with a hash of their contents, so browsers fetch them again only when they change."""
    for n in SHARED:
        text = text.replace(f"__V_{n}__", version(DOCS / "assets" / f"{n}.js"))
    return text.replace("__V_site.css__", version(DOCS / "assets" / "site.css"))


SKETCHES = json.loads((SRC / "sketches.json").read_text())  # hand-drawn sketches, from tools/make_sketches.mjs


def sketches(html):
    """Inline the hand-drawn sketches a page asks for with __SK_name__ (they must be inline to draw themselves in)."""
    return re.sub(r"__SK_([a-z-]+)__", lambda m: SKETCHES[m.group(1)], html)


# ---------- the plain-language glossary (site-src/glossary.json) ----------
GLOSSARY = json.loads((SRC / "glossary.json").read_text())


def write_glossary():
    """Stamp the words, and the few drawings their cards use, into assets/glossary.js between its markers."""
    terms = [{k: t[k] for k in ("id", "term", "full", "def", "match", "sketch") if k in t} for t in GLOSSARY["terms"]]
    sk = {n: SKETCHES[n] for n in dict.fromkeys(t["sketch"] for t in terms if "sketch" in t)}
    data = json.dumps({"terms": terms, "sk": sk}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    p = DOCS / "assets" / "glossary.js"; s = p.read_text()
    s, n = re.subn(r"/\* glossary \*/.*?/\* /glossary \*/", lambda _: "/* glossary */" + data + "/* /glossary */", s, flags=re.S)
    assert n == 1, "assets/glossary.js: expected one /* glossary */ ... /* /glossary */ block"
    p.write_text(s)


def write_tour():
    """Stamp the drawings the home page's walkthrough uses (every ['name', ... in its scenes) into assets/tour.js."""
    p = DOCS / "assets" / "tour.js"; s = p.read_text()
    names = dict.fromkeys(re.findall(r"\['([a-z-]+)', \d", s))
    data = json.dumps({n: SKETCHES[n] for n in names}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    s, n = re.subn(r"/\* sketches \*/.*?/\* /sketches \*/", lambda _: "/* sketches */" + data + "/* /sketches */", s, flags=re.S)
    assert n == 1, "assets/tour.js: expected one /* sketches */ ... /* /sketches */ block"
    p.write_text(s)


def glossary_list():
    """Every word, grouped, for the About page. Each has an id (#w-<id>) that the glossary's cards link to."""
    out = []
    for gid, title in GLOSSARY["groups"]:
        items = "".join(
            f'<div id="w-{t["id"]}"><dt>{t["term"]}' + (f' <small>{t["full"]}</small>' if t.get("full") else "") +
            f'</dt><dd>{t["def"]}</dd></div>' for t in GLOSSARY["terms"] if t["group"] == gid)
        out.append(f'<section aria-label="{title}"><h3>{title}</h3><dl>{items}</dl></section>')
    return '<div class="words" data-no-gloss>' + "".join(out) + "</div>"


def built_timeline(html):
    """The About page's "how this was built" steps: __TL__ is a step's pencil line and knot, and __BA_name|what|when|when__
    is a pair of pictures (docs/assets/built/<name>-before.webp and -after.webp) with a slider that wipes between them."""
    html = html.replace("__TL__", '<svg class="stem" viewBox="0 0 20 100" preserveAspectRatio="none" aria-hidden="true"><path class="down" d="M10 0C12 22 8 41 10 60C11 75 9 88 10 100"/></svg>'
                        '<svg class="knot" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2C15 2 18 6 18 10C18 15 14 18 10 18C5 18 2 14 2 10C2 5 6 2 11 2.5"/></svg>')

    def pair(m):
        name, what, t0, t1 = m.group(1).split("|")
        src = [f"../assets/built/{name}-{k}.webp?v={version(DOCS / 'assets' / 'built' / f'{name}-{k}.webp')}" for k in ("before", "after")]
        return (f'<figure class="ba"><div class="pics"><img src="{src[1]}" alt="{what} now" width="1200" height="750" loading="lazy" decoding="async">'
                f'<img class="old" src="{src[0]}" alt="{what} on {t0}, 2026" width="1200" height="750" loading="lazy" decoding="async"><span class="edge"></span>'
                f'<input type="range" min="0" max="100" value="50" aria-label="{what}: how much of the older version to show"></div>'
                f'<figcaption><span><span class="hand">Before</span> {t0}</span><span><span class="hand">After</span> {t1}</span></figcaption></figure>')
    return re.sub(r"__BA_(.+?)__", pair, html)


def chrome(name, html, root="../"):
    """Fill in the shared header (keeping whatever the page put inside its header), sub-tabs, footer and arrow icon."""
    m = re.search(r"<header data-site-header>(.*?)</header>", html, re.S)
    assert m, f"{name}: no <header data-site-header></header> in the page source"
    html = html[:m.start()] + header(name, root, m.group(1)) + html[m.end():]
    html = re.sub(r"<nav data-subnav[^>]*></nav>", lambda _: subnav(name, root), html)
    html = html.replace("__GLOSSARY__", glossary_list())
    return sketches(html.replace("__FOOT__", footer(name, root)).replace("__ARROW__", ARROW))


def stamp_landing():
    p = DOCS / "index.html"; s = p.read_text()
    s, n = re.subn(r"<!-- site header:.*?<!-- /site header -->", lambda _: header("home", "./"), s, flags=re.S)
    assert n == 1, "docs/index.html: expected one <!-- site header --> ... <!-- /site header --> block"
    s, n = re.subn(r"(<!-- site footer -->).*?(<!-- /site footer -->)", lambda m: m.group(1) + footer("home", "./") + m.group(2), s, flags=re.S)
    assert n == 1, "docs/index.html: expected one <!-- site footer --> ... <!-- /site footer --> block"
    s, n = re.subn(r"(<!-- sketch ([a-z-]+) -->).*?(<!-- /sketch -->)", lambda m: m.group(1) + SKETCHES[m.group(2)] + m.group(3), s, flags=re.S)
    # the home globe's scripts import each other; stamp those imports first, innermost first, since each changes its script's own version
    for script, uses in (("earth", ("sky",)), ("horizon", ("sky", "earth"))):
        f = DOCS / "assets" / f"{script}.js"; t = f.read_text()
        for u in uses:
            t = re.sub(rf"'\./{u}\.js(\?v=[0-9a-f]+)?'", f"'./{u}.js?v=" + version(DOCS / "assets" / f"{u}.js") + "'", t)
        f.write_text(t)
    s = re.sub(r'assets/horizon\.json(\?v=[0-9a-f]+)?', 'assets/horizon.json?v=' + version(DOCS / "assets" / "horizon.json"), s)
    s = re.sub(r'assets/horizon\.js(\?v=[0-9a-f]+)?\'', 'assets/horizon.js?v=' + version(DOCS / "assets" / "horizon.js") + "'", s)
    for n in SHARED + ("glossary", "tour"):
        s = re.sub(rf'src="assets/{n}\.js(\?v=[0-9a-f]+)?"', f'src="assets/{n}.js?v={version(DOCS / "assets" / f"{n}.js")}"', s)
    s = re.sub(r'href="assets/site\.css(\?v=[0-9a-f]+)?"', 'href="assets/site.css?v=' + version(DOCS / "assets" / "site.css") + '"', s)
    s = re.sub(r'assets/(milkyway|milkyway-small|moon)\.webp(\?v=[0-9a-f]+)?', lambda m: f'assets/{m.group(1)}.webp?v=' + version(DOCS / "assets" / f"{m.group(1)}.webp"), s)
    s = re.sub(r'globe/lines\.bin(\?v=[0-9a-f]+)?', 'globe/lines.bin?v=' + version(DOCS / "globe" / "lines.bin"), s)
    s = re.sub(r'assets/stars\.bin(\?v=[0-9a-f]+)?', 'assets/stars.bin?v=' + version(DOCS / "assets" / "stars.bin"), s)
    s = re.sub(r'(<meta property="og:image" content="[^"]*/assets/og\.jpg)(\?v=[0-9a-f]+)?"', lambda m: m.group(1) + "?v=" + version(DOCS / "assets" / "og.jpg") + '"', s)
    p.write_text(s)


def write_sitemap():
    """Every page in SECTIONS, plus the home page, in the header's order."""
    urls = [("", "monthly")] + [(f"{pid}/", PAGES[pid][3]) for _, _, pages in SECTIONS for pid, *_ in pages]
    (DOCS / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"  <url><loc>{SITE}{u}</loc><changefreq>{f}</changefreq></url>\n" for u, f in urls) + "</urlset>\n")


def write_404():
    """GitHub Pages serves docs/404.html for any address that doesn't exist. It can be shown at any depth, so its links
    start from the site's root."""
    body = f"""<title>Page not found · Fuel Horizon</title>
<meta name="robots" content="noindex">
<header data-site-header></header>
<main>
  <div class="hero night"><div class="wrap">
    <p class="state idea">Page not found</p>
    <h1 class="display">Nothing here, <em>but the sky is still full.</em></h1>
    <p class="lede">This address doesn't match a page. Every page on the site is listed below.</p>
  </div></div>
  <section class="sheet night end" aria-label="Where to go"><div class="wrap">
    <div class="acts"><a class="btn" href="/globe/">Open the globe __ARROW__</a><a class="more" href="/">Go to the home page</a></div>
    __FOOT__
  </div></section>
</main>
"""
    head = versioned(HEAD).replace("../assets/", "/assets/")
    css = '<link rel="stylesheet" href="/assets/pages.css?v=' + version(DOCS / "assets" / "pages.css") + '">\n'
    head = head.replace('<script src="/assets/analytics.js', css + '<script src="/assets/analytics.js', 1)
    (DOCS / "404.html").write_text(head + chrome("", body, "/"))
    print("docs/404.html")


def write(name, html):
    out = DOCS / name / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    d = DESCRIPTIONS[name].replace('"', "&quot;")
    img, alt = PREVIEWS[name]  # share image for this page
    img += "?v=" + version(DOCS / "assets" / img)  # so link previews pick up a changed image
    page = (f'<meta property="og:image" content="{SITE}assets/{img}">\n<meta property="og:image:alt" content="{alt}">\n'
            f'<meta name="description" content="{d}">\n<meta property="og:description" content="{d}">\n'
            f'<link rel="canonical" href="{SITE}{name}/">\n<meta property="og:url" content="{SITE}{name}/">\n')
    t = re.search(r"<title>(.*?)</title>", html)
    if t:
        page += f'<meta property="og:title" content="{t.group(1)}">\n'
    head = versioned(HEAD)
    if name in PAGES_CSS:
        css = '<link rel="stylesheet" href="../assets/pages.css?v=' + version(DOCS / "assets" / "pages.css") + '">\n'
        head = head.replace('<script src="../assets/analytics.js', css + '<script src="../assets/analytics.js', 1)
        head += '<script src="../assets/glossary.js?v=' + version(DOCS / "assets" / "glossary.js") + '" defer></script>\n'
    if name in PENCIL:  # not deferred: the page's own script uses it straight away
        head += '<script src="../assets/pencil.js?v=' + version(DOCS / "assets" / "pencil.js") + '"></script>\n'
    out.write_text(head + page + localize(chrome(name, html)))
    print(f"{out.relative_to(DOCS.parent)}  {out.stat().st_size / 1e3:.0f} kB")


# ---------- assets/horizon.json: every flight for the home page's globe ----------
WIDEBODY = ("A33", "A34", "A35", "A38", "B74", "B76", "B77", "B78")


def write_horizon():
    """Each flight's position, heading and fuel left, plus what the hover label and the flight card need (airports and where
    they are, for the route), and one featured long-haul flight."""
    src = (DOCS / "globe" / "data.js").read_text()
    d = json.loads(src[src.index("=") + 1:src.rstrip().rindex("}") + 1])
    ap, al = d["ap"], d.get("airlines") or {}
    pts, meta, cities, at, airlines, feat, cls = [], [], {}, {}, {}, [], []
    for r in d["p"]:
        if r[3] is None or r[4] is None:
            continue
        f = trip_frac(r, ap)
        o, de = (ap[r[11]][0] if r[11] in ap else ""), (ap[r[12]][0] if r[12] in ap else "")
        cs = (r[1] or "").strip()
        i = len(meta)
        pts += [round(r[3], 2), round(r[4], 2), f, round(r[7] or 0)]
        meta.append([cs, o, de, r[2] or ""])
        cls.append(("abcdefgh" if len(r) > 17 and r[17] else "01234567")[r[9]])  # its class, as a letter when its position is an estimate
        for code, key in ((o, r[11]), (de, r[12])):
            if code:
                cities[code] = ap[key][1]
                at[code] = [round(ap[key][2], 2), round(ap[key][3], 2)]  # where the airport is, for drawing a route
        if cs[:3] in al:
            airlines[cs[:3]] = al[cs[:3]][0]
        # a flight worth pointing at: a long-haul airliner partway through a known route, in the part of the globe shown first
        if o and de and cs[:3] in al and (r[2] or "").startswith(WIDEBODY) and .35 <= f <= .65 and 25 <= r[3] <= 58 and -40 <= r[4] <= 60:
            feat.append((-hav(ap[r[11]][2], ap[r[11]][3], ap[r[12]][2], ap[r[12]][3]), i))
    feat.sort()
    heard = sum(1 for r in d["p"] if not (len(r) > 17 and r[17]))  # the count every page shows: planes heard at the snapshot
    out = {"t": d["t"], "n": len(meta), "heard": heard, "pts": pts, "cls": "".join(cls), "meta": meta, "cities": cities, "at": at, "airlines": airlines, "feat": [i for _, i in feat[:12]]}
    (DOCS / "assets" / "horizon.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))


def hav(a, b, c, d):
    p1, p2 = math.radians(a), math.radians(c); dl = math.radians(d - b)
    return 2 * 6371 * math.asin(math.sqrt(math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2))


def fuel_frac(r, ap):
    """Fraction of takeoff fuel still on board for one snapshot row, or -1 when there's no route or model."""
    lat, lon, o, de, f = r[3], r[4], r[11], r[12], (r[16] if len(r) > 16 else 0)
    if not (f and f[0] and o in ap and de in ap):
        return -1
    D = hav(ap[o][2], ap[o][3], ap[de][2], ap[de][3]); flown = max(0, D - hav(lat, lon, ap[de][2], ap[de][3]))
    taxi = max(0, f[0] - f[1] - f[2]); x = f[4] * flown / max(f[3], 1e-6) if flown < f[3] else f[4] + (flown - f[3]) * f[5]
    return round(max(0, f[0] - taxi - min(x, f[1])) / f[0], 2)


def trip_frac(r, ap):
    """Share of this trip's fuel still to burn (the safety reserve aside), 1 at takeoff and 0 on landing, or -1 when there's
    no route or model. It's what a plane's colour shows on both globes."""
    frac = fuel_frac(r, ap)
    if frac < 0:
        return -1
    f = r[16]
    return round(min(1, max(0, (frac * f[0] - f[2]) / max(f[0] - f[2], 1))), 2)


def globe_points(d):
    """Dots for the landing page globe: land from the mask, flights with their fuel-left fraction (-1 = no route)."""
    from PIL import Image
    m = Image.open(SRC / "land-mask.png").convert("L"); W, H = m.size; px = m.load()
    n, ga, land = 42000, math.pi * (3 - 5 ** .5), []
    for i in range(n):
        y = 1 - 2 * (i + .5) / n; lat = math.degrees(math.asin(y)); lon = math.degrees((i * ga) % (2 * math.pi)) - 180
        if px[min(W - 1, int((lon + 180) / 360 * W)), min(H - 1, int((90 - lat) / 180 * H))] > 127:
            land += [round(lat, 2), round(lon, 2)]
    ap, flights = d["ap"], []
    for r in d["p"]:
        flights += [round(r[3], 2), round(r[4], 2), trip_frac(r, ap)]
    out = {"land": land, "flights": flights, "t": d["t"], "n": len(d["p"]), "modelled": sum(1 for r in d["p"] if len(r) > 16 and r[16])}
    (DOCS / "assets" / "globe-points.json").write_text(json.dumps(out, separators=(",", ":")))


def write_globe_data(d):
    """Split a snapshot into static.js (outlines and place names, which never change) and data.js (the flights),
    so the hourly refresh only changes the smaller files."""
    static = {k: d.pop(k) for k in ("areas", "places") if k in d}
    if static:
        (DOCS / "globe" / "static.js").write_text("window.FH_STATIC=" + json.dumps(static, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/") + ";\n")
    write_flights(d)


def write_flights(d):
    """The flights in two files: data.js has what the globe needs to draw them, and more.json the aircraft details and
    flown paths, which the page fetches after the globe is up. Both carry the snapshot's time, so they can be matched."""
    more = {"t": d["t"], **{k: d.pop(k) for k in ("trails", "info") if k in d}}
    if len(more) > 1:
        (DOCS / "globe" / "more.json").write_text(json.dumps(more, separators=(",", ":"), ensure_ascii=False))
    (DOCS / "globe" / "data.js").write_text("window.FH_DATA=" + json.dumps(d, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/") + ";\n")


def version(path):
    """Short content hash, added to file links so browsers fetch a file again only when it changes."""
    return hashlib.sha1(path.read_bytes()).hexdigest()[:10] if path.exists() else "0"


# loading indicator: covers the page while the flight data downloads, then shrinks to a pill until the imagery arrives
LOADING = """<style>
#loading{position:fixed;inset:0;z-index:50;display:grid;place-items:center;background:radial-gradient(120% 90% at 50% 45%,#0c1420 0%,#060a10 62%);transition:opacity .45s,background .45s}
#loading .ld{display:flex;flex-direction:column;align-items:center;gap:16px}
#loading .mark{width:68px;height:68px;color:#7cc4ff;filter:drop-shadow(0 0 14px rgba(124,196,255,.45))}
#loading .mark .a1,#loading .mark .a2{animation:sig 1.6s ease-in-out infinite}
#loading .mark .a2{animation-delay:.22s}
#loading .mark .dot{animation:sig 1.6s ease-in-out infinite;animation-delay:-.2s}
@keyframes sig{0%,100%{opacity:.18}45%{opacity:1}}
#loading .pill{display:flex;align-items:center;gap:10px;font:500 12px/1.2 "Geist Mono",ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:#8c9bad}
#loading i{width:13px;height:13px;border-radius:50%;border:2px solid rgba(124,196,255,.25);border-top-color:#7cc4ff;animation:spin .8s linear infinite;display:none}
#loading.imagery{inset:auto 0 auto 0;top:calc(112px + env(safe-area-inset-top,0px));background:none;pointer-events:none}
#loading.imagery .mark{display:none}
#loading.imagery i{display:block}
#loading.imagery .pill{padding:10px 16px;border-radius:999px;background:rgba(13,19,27,.82);border:1px solid rgba(255,255,255,.08);font:500 13.5px/1.2 Geist,system-ui,sans-serif;letter-spacing:0;text-transform:none;color:#e6edf5;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
#loading.imagery .pill{max-width:calc(100vw - 32px);line-height:1.35;white-space:normal;height:auto}
#loading.nogl i{display:none}
@media (max-width:760px){#loading.imagery{top:calc(152px + env(safe-area-inset-top,0px))}#loading.imagery .pill{border-radius:14px}}
#loading.done{opacity:0}
#still{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:0;pointer-events:none;transition:opacity .7s ease;max-width:none}
#still.out{opacity:0}
#arrive{position:fixed;inset:0;z-index:24;background:#0b0d10 center/100% 100% no-repeat;pointer-events:none;transition:opacity .7s ease}
#arrive.out{opacity:0}
.arriving #loading{display:none}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#loading i{animation-duration:3s}#loading .mark *{animation:none!important}#still{transition-duration:.2s}}
</style>
<div id="loading" role="status" aria-live="polite"><div class="ld">
<svg class="mark" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="7" y="7" width="18" height="18" rx="4"/><path d="M12 7V4M16 7V4M20 7V4M12 28v-3M16 28v-3M20 28v-3M7 12H4M7 16H4M7 20H4M28 12h-3M28 16h-3M28 20h-3"/><path d="M9.5 20.5h13" stroke-linecap="round"/><path class="a1" d="M13 20.5a3 3 0 0 1 6 0" stroke-linecap="round"/><path class="a2" d="M10.5 20.5a5.5 5.5 0 0 1 11 0" stroke-linecap="round"/><circle class="dot" cx="16" cy="20.5" r="1.7" fill="currentColor" stroke="none"/></svg>
<div class="pill"><i aria-hidden="true"></i><span>Listening for flights…</span></div></div></div>
<script>
// lighter mode (fewer pixels, no sky, 30 frames a second, lighter imagery): on when the visitor turned it on, or by
// default for Save-Data, phones reporting 2 GB of memory or less, and ?lite
const FH_LITE=(function(){try{const v=localStorage.getItem('fh-lite');if(v!==null)return v==='1';}catch(e){}
  const c=navigator.connection||{};return !!(c.saveData||(navigator.deviceMemory&&navigator.deviceMemory<=2)||/[?&]lite\\b/.test(location.search));})();
// the opening view: the visitor's side of the world, guessed from their clock's time zone and rounded to one of eight
// sides 45 degrees apart, looked at from the distance that fits the screen
const FH_OPEN=(function(){const tz=-new Date().getTimezoneOffset()/4;let lon=0,best=1e9;
  for(let s=-135;s<=180;s+=45){const d=Math.abs(((tz-s)%360+540)%360-180);if(d<best){best=d;lon=s;}}
  const a=innerWidth/innerHeight,fit=a<1.1?Math.min(2.3,1.05/a):1;return {lat:28,lon,d:1+2.2*Math.min(fit,1.6),tall:a<1.1};})();
// a still picture of that view, drawn with the latest snapshot (tools/make_stills.mjs), shows straight away and sits
// under the 3D globe's place until the globe is ready. Sized so its Earth lines up with the globe's: the picture is
// square, drawn from distance D, so its Earth fills tan(asin(1/D))/1.2 of its height, against this screen's tan(asin(1/d))
(function(){if(/[?&]still=/.test(location.search)||/^#at\\//.test(location.hash))return;
  const o=FH_OPEN,D=o.tall?4.52:3.2,size=1.2*innerHeight*Math.tan(Math.asin(1/o.d))/Math.tan(Math.asin(1/D));  // drawn 1.2x wider than its view
  const img=new Image();img.id='still';img.alt='';img.decoding='async';img.fetchPriority='high';
  img.width=img.height=Math.round(size);img.onerror=()=>img.remove();
  // then the globe's first imagery, while the flights and three.js are still downloading
  img.addEventListener('load',()=>['earth-west-1k.webp','earth-east-1k.webp'].forEach(f=>{new Image().src=f;}));
  img.src='still/'+(o.tall?'tall':'wide')+(o.lon<0?'w':'e')+Math.abs(o.lon)+'.webp?v=__STILL_V__';
  document.getElementById('globe').after(img);document.getElementById('loading').classList.add('imagery');
  let gl=null;try{gl=document.createElement('canvas').getContext('webgl');}catch(e){}
  if(gl)setLoading('Loading the 3D globe…');else{setLoading('This device can’t show the 3D globe, so this is a picture of the latest snapshot.');window.FH_NO3D=true;document.getElementById('loading').classList.add('nogl');}})();
function setLoading(t){const e=document.getElementById('loading');if(e){e.classList.add('imagery');e.querySelector('span').textContent=t;}}
function hideLoading(){const e=document.getElementById('loading');if(window.FH_NO3D)return;if(e&&!e.classList.contains('done')){e.classList.add('done');setTimeout(()=>e.remove(),500);}}
setTimeout(hideLoading,20000);
// arriving from the home page's globe: open on the picture it handed over (the same Earth, same place, same size), and
// fade to this page's globe once its imagery is drawn, so nothing flashes in between
(function(){try{const s=sessionStorage.getItem('fh-arrive');if(!s)return;sessionStorage.removeItem('fh-arrive');const o=JSON.parse(s);
  if(Date.now()-o.t>20000||o.w!==innerWidth||o.h!==innerHeight||!o.img.startsWith('data:image/jpeg'))return;
  const d=document.createElement('div');d.id='arrive';d.style.backgroundImage='url('+o.img+')';document.body.appendChild(d);document.documentElement.classList.add('arriving');}catch(e){}})();
function arrived(){const d=document.getElementById('arrive');if(!d||d.classList.contains('out'))return;d.classList.add('out');
  setTimeout(()=>{d.remove();document.documentElement.classList.remove('arriving');},800);}
setTimeout(arrived,8000);
</script>
"""


def type_names():
    """Plain names for the aircraft types the fuel model knows, e.g. B77W -> Boeing 777-300ER, for the Globe's flight card."""
    sys.path.insert(0, str(SRC.parent))
    import fuel_model as M
    names = {k: v[1][0] for k, v in M.JETS.items() if v[1]}
    names.update({k: v[0][0] for k, v in M.RATED.items() if v[0] and k not in names})
    return names


def build(data_json=None):
    write_glossary()  # first, so every page links the glossary's new version
    write_tour()
    if data_json:
        d = json.loads(Path(data_json).read_text())
        globe_points(d)
        write_globe_data(d)
        print("refreshed docs/globe/data.js, more.json and docs/assets/globe-points.json")
    s = (DOCS / "globe" / "data.js").read_text()
    if '"trails":' in s:  # a snapshot from before more.json: split it now
        write_flights(json.loads(s[s.index("=") + 1:s.rindex("}") + 1]))
    # globe: data and imagery are separate files the browser can cache; phones get half-size imagery,
    # larger screens load it first and then swap in the full-resolution version
    g = (SRC / "globe.html").read_text()
    g = rep(g, '<script type="application/json" id="fh">__DATA__</script>',
            LOADING.replace("__STILL_V__", version(DOCS / "globe" / "data.js"))
            + f'<script src="data.js?v={version(DOCS / "globe" / "data.js")}"></script>')
    g = rep(g, '<script>const EARTH_WEST="data:image/jpeg;base64,__EARTH0__";</script>',
            f'<script>const STATIC_JS="static.js?v={version(DOCS / "globe" / "static.js")}",LINES_BIN="lines.bin?v={version(DOCS / "globe" / "lines.bin")}",MORE_JSON="more.json?v={version(DOCS / "globe" / "more.json")}";'
            'const EARTH_FIRST=["earth-west-1k.webp","earth-east-1k.webp"],EARTH_WEST="earth-west-small.webp",EARTH_EAST="earth-east-small.webp";'
            'const EARTH_HI=Math.min(screen.width,screen.height)<820||(navigator.connection&&navigator.connection.saveData)?null:["earth-west.webp","earth-east.webp"];</script>')
    g = rep(g, '<script>const EARTH_EAST="data:image/jpeg;base64,__EARTH1__";</script>\n', '')
    g = rep(g, "const DATA=JSON.parse(document.getElementById('fh').textContent);", "const DATA=Object.assign({},window.FH_DATA);")
    g = rep(g, "function buildEarth(){\n  [EARTH_WEST,EARTH_EAST].forEach((src,i)=>{const img=new Image();img.onload=()=>{",
            # a light first image (1,536 px a side) makes the globe usable sooner; the cover picture stays up until the
            # sharper one and the city lights are drawn (or the visitor turns the globe), then borders and names, and after them the sky
            # and, on larger screens, the full-resolution imagery
            "function buildEarth(){\n  setLoading(STILL?'Loading the 3D globe…':'Loading satellite imagery…');\n"
            "  loadEarth(EARTH_FIRST,()=>{hideLoading();earthShown=true;if(coverWanted)uncover();\n"
            "    loadLights(()=>loadEarth(FH_LITE?[]:[EARTH_WEST,EARTH_EAST],()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{uncover();loadMore();loadStatic(()=>{loadSky();\n"
            "      if(EARTH_HI)loadEarth(EARTH_HI,()=>{window.__stillReady=true;});else window.__stillReady=true;});}))));});\n}\n"
            "function loadEarth(srcs,done){let left=srcs.length;const finish=()=>{if(--left===0&&done)done();};if(!left)return done&&done();\n"
            "  srcs.forEach((src,i)=>{const img=new Image();img.onerror=finish;img.onload=()=>{")
    g = rep(g, "earthMats[i].uniforms.map.value=tex;earthMats[i].uniforms.hasMap.value=1;};img.src=src;});",
            "const old=earthMats[i].uniforms.map.value;earthMats[i].uniforms.map.value=tex;earthMats[i].uniforms.hasMap.value=1;if(old&&old.dispose)old.dispose();finish();};img.src=src;});")
    for name, file in (("sky", "sky.js"), ("stars", "stars.bin"), ("milkyway", "milkyway.webp"), ("milkyway-small", "milkyway-small.webp"), ("moon", "moon.webp")):
        g = rep(g, f"__V_{name}__", version(DOCS / "assets" / file))
    g = rep(g, "replay.json?v=__RV__", f"replay.json?v={version(DOCS / 'globe' / 'replay.json')}")
    g = rep(g, "const TYPES=__TYPES__;", "const TYPES=" + json.dumps(type_names(), separators=(",", ":"), sort_keys=True) + ";")
    write("globe", g)

    c = (SRC / "chip.html").read_text()
    write("chip", c)

    st = (SRC / "stats.html").read_text()
    write("stats", rep(st, "stats.json?v=__SV__", f"stats.json?v={version(DOCS / 'stats' / 'stats.json')}"))

    m = (SRC / "model.html").read_text()
    m = rep(m, "__DATA__", (SRC / "model-data.json").read_text().replace("</", "<\\/"))
    write("model", m)

    si = (SRC / "silicon.html").read_text()
    for name, file in (("BV", "block.json"), ("CV", "cells.webp")):  # the layout and netlist it draws and runs (tools/make_block.py)
        si = rep(si, f"?v=__{name}__", f"?v={version(DOCS / 'silicon' / file)}")
    write("silicon", si)
    write("drivers", (SRC / "drivers.html").read_text())
    write("about", built_timeline((SRC / "about.html").read_text()))
    write_404()
    write_sitemap()
    write_horizon()
    stamp_landing()


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else None)
