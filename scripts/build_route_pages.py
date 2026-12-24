#!/usr/bin/env python3
"""Real page addresses: a copy of index.html at each main address of the site, with that page's own title,
description and link-preview picture (search engines and link previews read these; the site then draws the page).
  c/<slug>/  customs/  duplicates/  rarest/  stats/  cards/  picks/  media/  letters/  about/  nfl-teams/  player-pages/
  checklist/ (+ tier-2/ tier-3/ mlb/ nba/)  player/<slug>/ for every player page
Any other address (a search, a card…) reaches 404.html, which hands it to the site. Built by the GitHub Action;
these folders are not kept in the repo. Adds the addresses to sitemap.xml."""
import datetime, html, json, os, re, sys
from urllib.parse import urlparse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cat = json.load(open(os.path.join(ROOT, "data", "catalog.json")))
site = cat["site"]; base = (site.get("siteUrl") or "").rstrip("/") + "/"
TEMPLATE = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
e = lambda s: html.escape(str(s), quote=True)
def img(cid, rk="", w=800): return f"https://lh3.googleusercontent.com/d/{cid}=w{w}" + (f"?resourcekey={rk}" if rk else "")
def meta(t, name, val, attr="property"):
    pat = re.compile(rf'<meta {attr}="{re.escape(name)}" content="[^"]*">')
    return pat.sub(f'<meta {attr}="{name}" content="{e(val)}">', t, count=1) if pat.search(t) else t
# index.html sets <base> with a script (it works at any address); each copy here gets the plain tag for siteUrl's folder
# (so assets/... resolves from /about/, /player/x/ ...). It changes with siteUrl at the domain switch.
BASE_PATH = urlparse(base).path or "/"
STATIC_BASE = re.compile(r"<script>(?:(?!</script>).)*?document\.write\('<base href=(?:(?!</script>).)*?</script>", re.S)
made = []
def ldjson(ld):   # structured data ("labels" for search engines, Ian 2026-12-18): public facts only, never notes or list columns
    return '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + "</script>\n"
def write(rel, title, desc, image=None, large=True, ld=None, body=None, canon=None):
    canon = rel if canon is None else canon
    body = body or f"<h1>{e(title)}</h1><p>{e(desc)}</p>"   # every page says what it is without scripts
    t = STATIC_BASE.sub(f'<base href="{BASE_PATH}">', TEMPLATE)   # crawlers that don't run scripts need the base written out
    t = re.sub(r'<link rel="canonical" href="[^"]*">\n?', "", t)   # the home page's own canonical (index.html) must not repeat on the copies
    t = re.sub(r'<script type="application/ld\+json" id="ld-site">.*?</script>\n?', "", t, count=1, flags=re.S)   # the WebSite label belongs on the home page only
    full = f"{title} · IanBadeer.com" if title else "IanBadeer.com"
    t = re.sub(r"<title>[^<]*</title>", f"<title>{e(full)}</title>", t, count=1)
    t = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{e(desc)}">', t, count=1)
    for k, v in (("og:title", full), ("og:description", desc), ("og:url", base + rel)): t = meta(t, k, v)
    if image:
        t = meta(t, "og:image", image)
        if not large:
            t = re.sub(r'\s*<meta property="og:image:(width|height)" content="[^"]*">', "", t)
            t = meta(t, "twitter:card", "summary", "name")
    t = t.replace("</head>", f'<link rel="canonical" href="{e(base + canon)}">\n' + (ldjson(ld) if ld else "") + "</head>", 1)
    if True:   # plain text for crawlers (Search Console soft 404s, 2026-12-20): sits beside the loading outline and is replaced when the page draws; visually hidden
        t = t.replace('<main id="app" tabindex="-1">', '<main id="app" tabindex="-1">\n<div class="seo-text" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">' + body + "</div>", 1)
    d = os.path.join(ROOT, rel); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "index.html"), "w", encoding="utf-8").write(t); made.append(rel)
prev = lambda slug: base + f"assets/previews/{slug}.jpg" if os.path.exists(os.path.join(ROOT, "assets", "previews", slug + ".jpg")) else None
first = lambda t: re.split(r"(?<=[.!?])\s", (t or "").strip())[0] if t else ""
cards = cat["cards"]
# Collections
# A section with a teamTag (Detroit Lions) shows its own folder plus every card tagged with that team (card field 8) elsewhere.
_want = {k for k, x in enumerate(cat["sections"]) if x.get("kind") == "want"}
def _also(x, s):   # config "alsoShow" (Royals): Alex Gordon's Royals-tagged cards and Ken Harvey's cards also show here
    for r in s.get("alsoShow") or []:
        if r.get("section") and (cat["sections"][x[3]]["slug"] != r["section"] or x[8] != r.get("team", x[8])): continue
        if r.get("player") and not re.search(r"\b" + re.escape(r["player"]) + r"\b", x[2]): continue
        return True
    return False
in_section = lambda x, i, s: x[3] == i or (s.get("teamTag") and x[8] == s["teamTag"] and x[3] not in _want) or (x[3] not in _want and _also(x, s))
colls = []
for i, s in enumerate(cat["sections"]):
    n = sum(1 for x in cards if in_section(x, i, s))
    if not n: continue
    write(f"c/{s['slug']}/", s["title"], f"{first(s.get('blurb'))} {n:,} high-resolution scans.".strip(), prev(s["slug"]))
    colls.append((s["slug"], s["title"]))
_cust = {k for k, x in enumerate(cat["sections"]) if x.get("customs")}   # customs-only Drive folders: every scan is a custom
nc = sum(1 for x in cards if x[3] in _cust or re.search(r"\bcustom\b", x[2], re.I))
write("customs/", "Custom Cards", f"Custom cards are a labor of love, made by hand. {nc:,} scans.", prev("customs"))
write("duplicates/", "Duplicates", "Cards/Items that I have more than one copy of. A duplicate doesn't guarantee that it's available for trade, but it doesn't hurt to ask.")
write("rarest/", "Rarest Cards", "Every numbered card I've scanned, rarest first: one-of-ones, then /2, /3 and up.")
write("stats/", "Scanned Collection Stats", "The collection by the numbers: years, kinds of cards, print runs and players.")
write("cards/", "Cards", "Browse every card collection on the site.")
write("picks/", "My picks", "Cards starred on this device, ready to share as a link.")
write("media/", "Media", "Interviews, podcasts and videos about the collection.")
write("letters/", "All letterman sets", "Every letterman set in the collection, by the word it spells, with the letters still needed.")
PRIVATE_CHASES = {"cracked-ice", "logo-patches", "precious-metal-gems"}   # unlock-only pages (app.js PRIV_PAGES): no crawlable copy, not in the site map
for ch in site.get("chases", []):   # chase pages (config "chases"), e.g. Nebraska Cracked Ice
    if ch["slug"] in PRIVATE_CHASES: continue
    write(f"chase/{ch['slug']}/", ch["title"], ch.get("blurb", ""))
write("about/", "About & sharing", "About IanBadeer.com, sharing the research, and using the images.")
_th = json.load(open(os.path.join(ROOT, "data", "theater.json")))   # Highlight Theater: the lobby and one page per exhibit
write("theater/", "Highlight Theater", _th.get("intro", ""))
for _p in _th["players"]:
    if _p.get("private"): continue   # private exhibits stay out of the addresses and the sitemap (they read "not found" to Google: soft 404)
    write(f"theater/{_p['slug']}/", f"{_p['name']} · Highlight Theater", f"{_p['name']}: career highlights played beside the cards from Ian Badeer's collection.")
write("nfl-teams/", "Huskers by NFL Team", "Every Nebraska Cornhusker on each NFL team, with their years.")
_players_all = json.load(open(os.path.join(ROOT, "data", "players.json")))["players"]
def plist(rows): return "<ul>" + "".join(f'<li><a href="{BASE_PATH}player/{p["slug"]}/">{e(p["name"])}</a></li>' for p in rows) + "</ul>"
_byname = sorted(_players_all, key=lambda p: (p["name"].split()[-1].lower(), p["name"].lower()))
for rel in ("husker-bios/", "player-pages/"):   # player-pages/ was the first address; kept so early links work
    d = "A page for every Nebraska Cornhusker who made the pros: career, cards and autographs."
    write(rel, "Husker Bios", d, canon="husker-bios/", body=f"<h1>Husker Bios</h1><p>{e(d)}</p>" + plist(_byname))
_LIST_OF = {"": "nfl-tier-1-huskers", "tier-2/": "nfl-tier-2-huskers", "tier-3/": "pro-football-huskers", "mlb/": "baseball-mlb", "nba/": "basketball-nba"}
for path, label in (("", "NFL Tier 1 Huskers Autograph List"), ("tier-2/", "NFL Tier 2 Huskers Autograph List"), ("tier-3/", "NFL Tier 3 Huskers Autograph List"),
                    ("mlb/", "MLB Huskers Autograph List"), ("nba/", "NBA Huskers Autograph List")):
    _items = [p for p in _players_all if p.get("list") == _LIST_OF[path]]
    write("checklist/" + path, label, "Ian Badeer's autograph list: one autograph of every Husker who made the pros.",
          body=f"<h1>{e(label)}</h1><p>One autograph of every Husker who made the pros.</p>" + plist(_items),
          ld={"@context": "https://schema.org", "@type": "ItemList", "name": label, "url": base + "checklist/" + path, "numberOfItems": len(_items),
              "itemListElement": [{"@type": "ListItem", "position": k + 1, "name": p["name"], "url": f"{base}player/{p['slug']}/"} for k, p in enumerate(_items)]})
# Player pages: the slugs the site uses (data/players.json, plus config cardPlayers)
norm = lambda t: re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()
AU = re.compile(r"\bAU\b|autograph|signature|signed", re.I)
hay = [(" " + norm(x[2]) + " ", x) for x in cards if not re.search(r"\(back\)|\bback\s*$", x[2], re.I)]
def best(name):
    n = " " + norm(name) + " "
    mine = [x for h, x in hay if n in h]
    au = [x for x in mine if AU.search(x[2])]
    return (au or mine or [None])[0]
players = json.load(open(os.path.join(ROOT, "data", "players.json")))["players"]
extra = [{"slug": norm(p["name"]).replace(" ", "-"), "name": p["name"], "position": p.get("position", "")}
         for k, v in (site.get("cardPlayers") or {}).items() if not k.startswith("_") for p in v]
_order = sorted(players + extra, key=lambda p: (p["name"].split()[-1].lower(), p["name"].lower()))
_near = {p["slug"]: [_order[(k + j) % len(_order)] for j in (-3, -2, -1, 1, 2, 3)] for k, p in enumerate(_order)}
def bio(p):   # the Wikipedia intro the page itself shows (already sports-only), credited
    w = p.get("wiki") or {}
    if not w.get("intro") or not w.get("url"): return ""
    return "".join(f"<p>{e(t)}</p>" for t in w["intro"].split("\n\n")) + f'<p>Biography from <a href="{e(w["url"])}">Wikipedia</a>, CC BY-SA 4.0.</p>'
for p in players + extra:
    x = best(p["name"])
    pos = p.get("position") or ""
    league = {"baseball": "MLB", "basketball": "NBA"}.get(p.get("sport"), "")
    desc = f"{p['name']}{', ' + pos if pos else ''}: Nebraska Cornhusker{' in the ' + league if league else ''}. Career, cards and autographs from Ian Badeer's collection."
    url = f"{base}player/{p['slug']}/"
    person = {"@type": "Person", "name": p["name"], "url": url, "description": desc, "alumniOf": {"@type": "CollegeOrUniversity", "name": "University of Nebraska–Lincoln"}}
    if pos: person["jobTitle"] = pos
    if (p.get("wiki") or {}).get("url"): person["sameAs"] = [p["wiki"]["url"]]
    if x: person["image"] = img(x[0], x[1])
    crumbs = {"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": 1, "name": "IanBadeer.com", "item": base},
              {"@type": "ListItem", "position": 2, "name": "Husker Bios", "item": base + "husker-bios/"}, {"@type": "ListItem", "position": 3, "name": p["name"], "item": url}]}
    yrs = p.get("finalYear"); g = p.get("nflGames")
    body = f"<h1>{e(p['name'])}</h1><p>{e(desc)}</p>" + (f"<p>Position: {e(pos)}.</p>" if pos else "") + (f"<p>Final season at Nebraska: {e(yrs)}.</p>" if yrs else "") + (f"<p>NFL games played: {e(g)}.</p>" if g else "") + bio(p) + "<h2>More Huskers</h2>" + plist(_near[p["slug"]]) + f'<p><a href="{BASE_PATH}husker-bios/">All Husker bios</a> · <a href="{BASE_PATH}">IanBadeer.com</a></p>'
    write(f"player/{p['slug']}/", p["name"], desc, img(x[0], x[1]) if x else None, large=False, body=body, ld={"@context": "https://schema.org", "@graph": [person, crumbs]})
# HTML site map (site-map/): a plain page of links to every main part of the site, for people and for crawlers that skip scripts.
# Public pages only (no lists, notes or card details); links are relative, so it works at any siteUrl.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_static_pages import page as plain_page
def _ul(rows): return "<ul>" + "".join(f'<li><a href="../{e(h)}">{e(t)}</a></li>' for h, t in rows) + "</ul>"
_map = [("Collections", [(f"c/{sl}/", t) for sl, t in colls] + [("customs/", "Custom Cards"), ("duplicates/", "Duplicates"), ("rarest/", "Rarest Cards"), ("letters/", "All letterman sets")]),
        ("Chases", [(f"chase/{ch['slug']}/", ch["title"]) for ch in site.get("chases", []) if ch["slug"] not in PRIVATE_CHASES]),
        ("Huskers in the pros", [("husker-bios/", "Husker Bios: a page for every Husker who made the pros"), ("nfl-teams/", "Huskers by NFL Team")]
            + [("checklist/" + pth, lb) for pth, lb in (("", "NFL Tier 1 Huskers Autograph List"), ("tier-2/", "NFL Tier 2 Huskers Autograph List"), ("tier-3/", "NFL Tier 3 Huskers Autograph List"), ("mlb/", "MLB Huskers Autograph List"), ("nba/", "NBA Huskers Autograph List"))]
            + [("nfl-huskers/?plain", "Plain versions of the NFL lists")]),
        ("About the site", [("cards/", "The Cards"), ("theater/", "Highlight Theater"), ("stats/", "Scanned Collection Stats"), ("media/", "Media"), ("about/", "About & sharing"), ("picks/", "My picks")])]
_body = '<div class="kick"><a href="../">IanBadeer.com</a></div>\n<h1>Site map</h1>\n<p class="lead">Every main part of IanBadeer.com in one list.</p>\n' + "".join(f"<h2>{e(h)}</h2>\n{_ul(r)}\n" for h, r in _map if r)
_when = datetime.date.today().isoformat()
os.makedirs(os.path.join(ROOT, "site-map"), exist_ok=True)
open(os.path.join(ROOT, "site-map", "index.html"), "w", encoding="utf-8").write(
    plain_page("Site map", "Every main part of IanBadeer.com in one list: collections, Husker bios, autograph lists and more.", _body, _when,
               {"@context": "https://schema.org", "@type": "WebPage", "name": "Site map", "dateModified": _when}))
made.append("site-map/")
# Sitemap: add these addresses
sm = os.path.join(ROOT, "sitemap.xml")
if os.path.exists(sm):
    t = open(sm, encoding="utf-8").read()
    have = set(re.findall(r"<loc>([^<]+)</loc>", t))
    add = "".join(f"<url><loc>{e(base + r)}</loc></url>\n" for r in dict.fromkeys(made) if base + r not in have and r != "player-pages/")   # old address: canonical is husker-bios/
    open(sm, "w", encoding="utf-8").write(t.replace("</urlset>", add + "</urlset>"))
print(f"{len(made)} page addresses written")
