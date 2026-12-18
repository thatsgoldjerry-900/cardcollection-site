#!/usr/bin/env python3
"""Teams for the MLB and NBA autograph lists: which major-league clubs each Husker played for (from the Wikipedia
career tables in data/players.json), and each club's logo from its Wikipedia article.

Writes the "clubs" part of data/logos.json (scripts/logos_file.py):
  {"teams": {"Houston Astros": {"logo": "<image url>", "page": "<article url>"}},
   "players": {"Brice Matthews": ["Houston Astros"], ...},
   "alias": {"California Angels": "California Angels", "Los Angeles Angels of Anaheim": "Los Angeles Angels", ...}}

Only major-league clubs count (minor-league affiliates, Japanese, Korean, Taiwanese and other leagues' teams are
left out). Cached: a club already looked up is not looked up again. Wikipedia's logo is the infobox image (non-free
logos are only shown there).
"""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import logos_file

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "data", "players.json")
UA = {"User-Agent": "IanBadeerCardSite/1.0 (https://ianbadeer.com/; team logos, cached) python-urllib",
      "Api-User-Agent": "IanBadeerCardSite/1.0 (https://ianbadeer.com/)"}

# Club names as they appear in the career tables -> the club's name as Wikipedia's article is titled.
MLB = {
    "Arizona Diamondbacks": "Arizona Diamondbacks", "Atlanta Braves": "Atlanta Braves", "Baltimore Orioles": "Baltimore Orioles",
    "Boston Red Sox": "Boston Red Sox", "Chicago Cubs": "Chicago Cubs", "Chicago White Sox": "Chicago White Sox",
    "Cincinnati Reds": "Cincinnati Reds", "Cleveland Indians": "Cleveland Indians", "Cleveland Guardians": "Cleveland Guardians",
    "Colorado Rockies": "Colorado Rockies", "Detroit Tigers": "Detroit Tigers", "Houston Astros": "Houston Astros",
    "Kansas City Royals": "Kansas City Royals", "Kansas City Athletics": "Kansas City Athletics",
    "Los Angeles Angels": "Los Angeles Angels", "California Angels": "California Angels",
    "California / Anaheim / Los Angeles Angels of Anaheim": "Los Angeles Angels", "Los Angeles Angels of Anaheim": "Los Angeles Angels",
    "Los Angeles Dodgers": "Los Angeles Dodgers", "Miami Marlins": "Miami Marlins", "Florida Marlins": "Florida Marlins",
    "Milwaukee Brewers": "Milwaukee Brewers", "Minnesota Twins": "Minnesota Twins", "New York Mets": "New York Mets",
    "New York Yankees": "New York Yankees", "Oakland Athletics": "Oakland Athletics", "Philadelphia Phillies": "Philadelphia Phillies",
    "Pittsburgh Pirates": "Pittsburgh Pirates", "San Diego Padres": "San Diego Padres", "San Francisco Giants": "San Francisco Giants",
    "Seattle Mariners": "Seattle Mariners", "St. Louis Cardinals": "St. Louis Cardinals", "Tampa Bay Rays": "Tampa Bay Rays",
    "Texas Rangers": "Texas Rangers", "Toronto Blue Jays": "Toronto Blue Jays", "Washington Nationals": "Washington Nationals",
    "Washington Senators": "Washington Senators", "Montreal Expos": "Montreal Expos", "Houston Colt .45s": "Houston Colt .45s",
    "Tampa Bay Devil Rays": "Tampa Bay Devil Rays",
}
NBA = {
    "San Diego / Houston Rockets": "Houston Rockets", "Atlanta Hawks": "Atlanta Hawks", "Boston Celtics": "Boston Celtics", "Brooklyn Nets": "Brooklyn Nets", "New Jersey Nets": "New Jersey Nets",
    "Charlotte Hornets": "Charlotte Hornets", "Chicago Bulls": "Chicago Bulls", "Cleveland Cavaliers": "Cleveland Cavaliers",
    "Dallas Mavericks": "Dallas Mavericks", "Denver Nuggets": "Denver Nuggets", "Detroit Pistons": "Detroit Pistons",
    "Golden State Warriors": "Golden State Warriors", "Houston Rockets": "Houston Rockets", "San Diego Rockets": "Houston Rockets",
    "Indiana Pacers": "Indiana Pacers", "Los Angeles Clippers": "LA Clippers", "LA Clippers": "LA Clippers",
    "Los Angeles Lakers": "Los Angeles Lakers", "Memphis Grizzlies": "Memphis Grizzlies", "Vancouver Grizzlies": "Vancouver Grizzlies",
    "Miami Heat": "Miami Heat", "Milwaukee Bucks": "Milwaukee Bucks", "Minnesota Timberwolves": "Minnesota Timberwolves",
    "New Orleans Pelicans": "New Orleans Pelicans", "New Orleans Jazz": "New Orleans Jazz", "New York Knicks": "New York Knicks",
    "Oklahoma City Thunder": "Oklahoma City Thunder", "Orlando Magic": "Orlando Magic", "Philadelphia 76ers": "Philadelphia 76ers",
    "Phoenix Suns": "Phoenix Suns", "Portland Trail Blazers": "Portland Trail Blazers", "Sacramento Kings": "Sacramento Kings",
    "San Antonio Spurs": "San Antonio Spurs", "Seattle SuperSonics": "Seattle SuperSonics", "Toronto Raptors": "Toronto Raptors",
    "Utah Jazz": "Utah Jazz", "Washington Wizards": "Washington Wizards", "Washington Bullets": "Washington Wizards",
    "Denver Rockets": "Denver Rockets", "Pittsburgh Pipers": "Pittsburgh Pipers",
    "Anaheim Amigos": "Anaheim Amigos",   # ABA clubs (see MANUAL)
}
ALL = {**MLB, **NBA}

# Logos Ian picked by hand (2026-12-04), kept whether or not a lookup finds one and never pruned: the sheet's "MLB Teams" column
# names clubs (Colt .45s, Indians, Senators) that no Wikipedia career table lists. Washington Senators = the 1901-1960 club.
CM = "https://upload.wikimedia.org/wikipedia/commons/thumb/"
MANUAL = {
    "Toronto Blue Jays": {"logo": "https://upload.wikimedia.org/wikipedia/en/thumb/c/cc/Toronto_Blue_Jay_Primary_Logo.svg/250px-Toronto_Blue_Jay_Primary_Logo.svg.png", "page": "https://en.wikipedia.org/wiki/Toronto_Blue_Jays"},
    "Texas Rangers": {"logo": CM + "c/c7/Texas_Rangers_logo.svg/250px-Texas_Rangers_logo.svg.png", "page": "https://en.wikipedia.org/wiki/Texas_Rangers_(baseball)"},
    "Cleveland Indians": {"logo": CM + "e/ee/Cleveland_Indians_primary_logo.svg/250px-Cleveland_Indians_primary_logo.svg.png", "page": "https://en.wikipedia.org/wiki/2018_Cleveland_Indians_season"},
    "Washington Senators": {"logo": CM + "8/8d/Washington_Senators_Primary_Logo_1957-1960.png/250px-Washington_Senators_Primary_Logo_1957-1960.png", "page": "https://en.wikipedia.org/wiki/Washington_Senators_(1901%E2%80%931960)"},
    "Houston Colt .45s": {"logo": "assets/logos/houston-colt-45s.webp", "page": "https://en.wikipedia.org/wiki/Houston_Astros"},
    # Ian's picks, 2026-12-05 (basketball clubs with no Wikipedia logo of that era).
    "New Orleans Jazz": {"logo": "assets/logos/new-orleans-jazz.webp", "page": "https://en.wikipedia.org/wiki/New_Orleans_Jazz"},
    "New Jersey Nets": {"logo": "assets/logos/new-jersey-nets.webp", "page": "https://en.wikipedia.org/wiki/Brooklyn_Nets"},
    "LA Clippers": {"logo": "assets/logos/la-clippers.webp", "page": "https://en.wikipedia.org/wiki/Los_Angeles_Clippers"},
    # ABA clubs (Ian, 2026-12-18: the two ABA Huskers, Grant Simmons and Herschell Turner). Anaheim Amigos has its own Wikipedia logo.
    # Denver Rockets and Pittsburgh Pipers have none of their own on Wikipedia: their article infoboxes show the Nuggets and the Condors.
    # No logo for these two: Wikipedia has none of their own (the articles show the Nuggets and Condors logos), so the timeline shows the name.
    "Denver Rockets": {"logo": None, "page": "https://en.wikipedia.org/wiki/Denver_Nuggets"},
    "Pittsburgh Pipers": {"logo": None, "page": "https://en.wikipedia.org/wiki/Pittsburgh_Condors"},
    "Anaheim Amigos": {"logo": "https://upload.wikimedia.org/wikipedia/en/thumb/9/9a/AmigosStars.svg/250px-AmigosStars.svg.png", "page": "https://en.wikipedia.org/wiki/Anaheim_Amigos"},
}

def clean(s):
    s = re.sub(r"\(.*?\)", "", s).replace("\n", " ").strip()
    s = re.sub(r"^[→*\s]+", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s

def player_teams(p):
    """Clubs in career order, from the Teams / Career history / Playing tables. Affiliates (→) are skipped."""
    sec = (p.get("wiki") or {}).get("sections") or {}
    rows = []
    for key in ("Teams", "Career history", "Playing"):
        for r in sec.get(key, []):
            text = r[-1] if len(r) >= 1 else ""
            if isinstance(text, str) and text.lstrip().startswith("→"): continue
            rows.append(clean(text))
    out = []
    for name in rows:
        # Strip a trailing year span left over from "(2025–present)" style cells, then map to the article's club name.
        m = ALL.get(name)
        if m and m not in out: out.append(m)
    return out

def api(params):
    u = "https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2})
    for wait in (0, 20, 60, 120):   # Wikipedia answers 429 when a client asks too fast; back off and retry
        time.sleep(wait)
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=25))
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
    raise RuntimeError("Wikipedia kept answering 429")

INFOBOX_LOGO = re.compile(r"\|\s*logo\s*=\s*(?:\[\[)?(?:File:|Image:)?([^\n|\]]+?)\s*(?:\]\])?\s*(?:\||\n)", re.I)

def batch(titles, n=50):
    """Titles in groups of 50, one request each (Wikipedia's limit), so the lookup stays within the rate limit."""
    for i in range(0, len(titles), n):
        yield titles[i:i + n]

def logos_for(articles):
    """Infobox logo of each article (wikitext), resolved to an image URL. Returns {article: (logo url or None, page url)}."""
    found = {}
    for group in batch(sorted(set(articles))):
        d = api({"action": "query", "titles": "|".join(group), "redirects": 1, "prop": "revisions", "rvprop": "content", "rvslots": "main"})
        for pg in d.get("query", {}).get("pages") or []:
            if pg.get("missing") or not pg.get("revisions"): continue
            text = pg["revisions"][0]["slots"]["main"]["content"]
            m = INFOBOX_LOGO.search(re.sub(r"<!--.*?-->", "", text, flags=re.S))   # the Blue Jays infobox has a comment right after the file name
            found[pg["title"]] = (m.group(1).strip() if m else None,
                                  "https://en.wikipedia.org/wiki/" + urllib.parse.quote(pg["title"].replace(" ", "_")))
    files = {f"File:{v[0]}" for v in found.values() if v[0]}
    urls = {}
    for group in batch(sorted(files)):
        d = api({"action": "query", "titles": "|".join(group), "prop": "imageinfo", "iiprop": "url", "iiurlwidth": 160})
        for pg in d.get("query", {}).get("pages") or []:
            ii = (pg.get("imageinfo") or [{}])[0]
            if ii: urls[pg["title"]] = ii.get("thumburl") or ii.get("url")
    return {a: (urls.get(f"File:{found[a][0]}") if found[a][0] else None, found[a][1]) for a in found}

def main():
    players = json.load(open(PLAYERS, encoding="utf-8"))["players"]
    cache = logos_file.load_part("clubs", {"teams": {}, "players": {}})
    cache.setdefault("teams", {}); cache.setdefault("players", {})
    for p in players.values() if isinstance(players, dict) else players:
        if p.get("sport") not in ("baseball", "basketball"): continue
        cache["players"][p["name"]] = player_teams(p)
    names = sorted({t for ts in cache["players"].values() for t in ts})
    todo = [t for t in names if not (cache["teams"].get(t) or {}).get("logo")]
    try:
        got = logos_for([ALL.get(t, t) for t in todo])
    except Exception as e:
        got = {}; print("stopped:", e)
    for t in todo:
        art = ALL.get(t, t)
        if art in got:
            cache["teams"][t] = {"logo": got[art][0], "page": got[art][1]}
            print(t, "->", "logo" if got[art][0] else "no logo")
    cache["teams"].update(MANUAL)
    # Keep only clubs still used by a player (and the hand-picked ones above).
    cache["teams"] = {k: v for k, v in cache["teams"].items() if k in names or k in MANUAL}
    # Club names as the career tables and timelines write them -> the club's key above (a renamed or relocated club).
    cache["alias"] = {raw: art for raw, art in ALL.items() if raw != art}
    logos_file.save_part("clubs", cache)
    print(len(cache["players"]), "players,", len(names), "clubs")

if __name__ == "__main__":
    main()
