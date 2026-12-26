"""Check the built site in docs/ for broken links and a consistent header, without a browser or a server.

    python3 tools/check_site.py

It checks that:
  - every link, script, stylesheet and image on every page points at a file that exists (links to other sites are
    not fetched; links built by scripts at run time are not seen);
  - a #fragment link to another part of the same page or another page names an id that exists there;
  - every page in site-src/build_site.py's SECTIONS, and the home page, has exactly one site header, whose tabs are
    Globe, How it works, Chip, About in that order with the right one marked current, and the sub-tabs of its section;
  - the sitemap lists exactly the home page and the pages in SECTIONS, and each page's canonical link is its own address.
Exits with status 1 and a list of problems if anything is wrong.
"""
import re, sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
sys.path.insert(0, str(ROOT / "site-src"))
import build_site as B  # noqa: E402  (only its SECTIONS list and helpers; importing doesn't build anything)

SITE = "https://hzn1.com/"


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs, self.ids, self.stack = [], set(), []
        self.headers, self.tabs, self.subnav, self.canonical = 0, [], [], None
        self._in = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            self.ids.add(a["id"])
        if tag == "a" and "name" in a:
            self.ids.add(a["name"])
        for k in ("href", "src", "poster"):
            if a.get(k):
                self.refs.append((tag, a[k]))
        if a.get("srcset"):
            self.refs += [(tag, part.strip().split(" ")[0]) for part in a["srcset"].split(",") if part.strip()]
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href")
        cls = (a.get("class") or "").split()
        if tag == "header" and "sh" in cls:
            self.headers += 1
        if tag == "ul" and "sh-tabs" in cls:
            self._in = "tabs"
        if tag == "nav" and "subnav" in cls:
            self._in = "subnav"
        if tag == "a" and self._in == "tabs":
            self.tabs.append([a.get("href"), a.get("aria-current"), ""])
        if tag == "a" and self._in == "subnav":
            self.subnav.append([a.get("href"), a.get("aria-current"), ""])

    def handle_endtag(self, tag):
        if (tag == "ul" and self._in == "tabs") or (tag == "nav" and self._in == "subnav"):
            self._in = None

    def handle_data(self, data):
        lst = self.tabs if self._in == "tabs" else self.subnav if self._in == "subnav" else None
        if lst:
            lst[-1][2] += data.strip()


def url_of(path):
    """The address a file in docs/ is served at."""
    rel = path.relative_to(DOCS).as_posix()
    return "/" + (rel[:-len("index.html")] if rel.endswith("index.html") else rel)


def target(base_url, ref):
    """The file in docs/ a reference resolves to, or None for references the check doesn't follow."""
    if re.match(r"^(https?:|mailto:|tel:|data:|blob:|javascript:|//)", ref) or "${" in ref or "' +" in ref:
        return None
    parts = urlsplit(ref)
    p = unquote(parts.path)
    if not p:
        return None  # a #fragment on this page
    if not p.startswith("/"):
        p = base_url.rsplit("/", 1)[0] + "/" + p
    out = []
    for seg in p.split("/"):
        if seg == "..":
            if out:
                out.pop()
        elif seg not in ("", "."):
            out.append(seg)
    f = DOCS.joinpath(*out)
    return f / "index.html" if (p.endswith("/") or f.is_dir()) else f


def main():
    problems = []
    html_files = sorted(p for p in DOCS.rglob("*.html") if not p.name.startswith("google"))
    parsed = {}
    for f in html_files:
        pg = Page(); pg.feed(f.read_text(encoding="utf-8")); parsed[f] = pg

    for f, pg in parsed.items():
        here = url_of(f) if f.name != "404.html" else "/"
        for tag, ref in pg.refs:
            t = target(here, ref)
            if t is None:
                continue
            if not t.exists():
                problems.append(f"{f.relative_to(ROOT)}: <{tag}> points at {ref}, which doesn't exist")
                continue
            frag = urlsplit(ref).fragment
            if frag and t.suffix == ".html" and t in parsed and not frag.startswith(("at/", "q/")) and frag != "electric" and frag not in parsed[t].ids:
                problems.append(f"{f.relative_to(ROOT)}: {ref} names #{frag}, which isn't on that page")

    tabs_expected = [(f"{pages[0][0]}/", tab) for _, tab, pages in B.SECTIONS]
    pages = {"home": DOCS / "index.html", **{pid: DOCS / pid / "index.html" for pid in B.PAGES}}
    for pid, f in pages.items():
        if not f.exists():
            problems.append(f"{pid}: {f.relative_to(ROOT)} is missing"); continue
        pg, name = parsed[f], f.relative_to(ROOT)
        if pg.headers != 1:
            problems.append(f"{name}: expected one site header, found {pg.headers}")
        got = [(re.sub(r"^(\.\.?/)+|^/", "", h or ""), t) for h, _, t in pg.tabs]
        if got != tabs_expected:
            problems.append(f"{name}: header tabs are {got}, expected {tabs_expected}")
        sec = B.section_of(pid)
        cur = [t for _, c, t in pg.tabs if c]
        want = [B.SECTION[sec][0]] if sec else []
        if cur != want:
            problems.append(f"{name}: current tab is {cur}, expected {want}")
        if sec and len(B.SECTION[sec][1]) > 1:
            sub = [(re.sub(r"^(\.\.?/)+", "", h or ""), c, t) for h, c, t in pg.subnav]
            exp = [(f"{p}/", "page" if p == pid else None, label) for p, label, *_ in B.SECTION[sec][1]]
            if sub != exp:
                problems.append(f"{name}: sub-tabs are {sub}, expected {exp}")
        elif pg.subnav:
            problems.append(f"{name}: has sub-tabs, but its section has one page")
        if pid != "home" and pg.canonical != f"{SITE}{pid}/":
            problems.append(f"{name}: canonical link is {pg.canonical}, expected {SITE}{pid}/")

    locs = re.findall(r"<loc>(.*?)</loc>", (DOCS / "sitemap.xml").read_text())
    want = [SITE] + [f"{SITE}{pid}/" for _, _, ps in B.SECTIONS for pid, *_ in ps]
    if locs != want:
        problems.append(f"docs/sitemap.xml lists {locs}, expected {want}")

    if problems:
        print(f"{len(problems)} problem(s):"); print("\n".join("  " + p for p in problems)); sys.exit(1)
    n = sum(len(pg.refs) for pg in parsed.values())
    print(f"OK: {len(parsed)} pages, {n} references checked, header and sub-tabs consistent, sitemap matches")


if __name__ == "__main__":
    main()
