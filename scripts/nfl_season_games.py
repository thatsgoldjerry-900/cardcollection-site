#!/usr/bin/env python3
"""How many NFL games each active Husker has played this season, from Wikipedia (credited, CC BY-SA).

Wikipedia's infobox gives career totals ("Career NFL statistics as of Week 9, 2026": Games played 65, ...). This
script reads each player's infobox twice: the current article, and the article as it stood just before the season's
first game (the revision API, rvstart). This season's games = games played now minus games played then. When an
infobox has no "Games played" line, any stat that grew counts as "played" with no game count. A rookie whose
pre-season article had no NFL stats counts his current games. Players the script cannot judge are left out.

Writes data/nfl-season.json (derived data, safe to rebuild; nothing hand-checked lives in it):
  {"season": 2026, "players": {"cam-jurgens": {"games": 9, "week": "Week 9"}, "x": {"played": true}, ...}}
The private "Huskers in the NFL" page splits its "in 2026" list with it (assets/app.js prosPage).

Usage: python3 scripts/nfl_season_games.py [SEASON] [--slugs=a,b,c]
  Default: the current year, for football players whose proLast is that year or the one before.
Fetches politely (one request every 1.5 s). Prints only counts and names.
"""
import json, os, re, sys, time, datetime
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "nfl-season.json")
UA = "IanBadeerCardSite/1.0 (https://ianbadeer.com/; card collection fan site) python-requests"
WIKI = "https://en.wikipedia.org/w/api.php"
S = requests.Session()
S.headers["User-Agent"] = UA

args = [a for a in sys.argv[1:] if not a.startswith("--")]
season = int(args[0]) if args else datetime.date.today().year
only = next((a.split("=", 1)[1].split(",") for a in sys.argv[1:] if a.startswith("--slugs=")), None)
# The regular season opens in the second week of September; take the article as of the 1st, after the off-season edits.
start = f"{season}-09-01T00:00:00Z"


def get(params):
    for i in range(5):
        r = S.get(WIKI, params={**params, "format": "json", "formatversion": 2}, timeout=30)
        if r.status_code == 429:
            time.sleep(20 * (i + 1)); continue
        r.raise_for_status(); time.sleep(1.5)
        return r.json()
    raise SystemExit("Wikipedia keeps answering 429 (too many requests); try again later")


def wikitext(title, before=None):
    p = {"action": "query", "prop": "revisions", "titles": title, "redirects": 1, "rvprop": "content", "rvslots": "main", "rvlimit": 1}
    if before: p.update({"rvstart": before, "rvdir": "older"})
    pg = get(p)["query"]["pages"][0]
    rev = (pg.get("revisions") or [None])[0]
    return rev["slots"]["main"]["content"] if rev else ""


def num(v):
    v = re.sub(r"<ref.*?(</ref>|/>)|\{\{.*?\}\}|\[\[(?:[^|\]]*\|)?|\]\]|,", "", v or "", flags=re.S).strip()
    m = re.match(r"-?\d+(\.\d+)?", v)
    return float(m.group()) if m else None


def infobox(wt):
    """The infobox's stat lines {label: number}, and the season/week they are as of."""
    f = {m.group(1).lower(): m.group(2).strip() for m in re.finditer(r"\|\s*(stat\w+)\s*=([^|\n]*)", wt)}
    stats = {}
    for k, v in f.items():
        m = re.match(r"statlabel(\d+)$", k)
        if m and v:
            n = num(f.get("statvalue" + m.group(1)))
            if n is not None: stats[re.sub(r"\[\[(?:[^|\]]*\|)?|\]\]", "", v).strip().lower()] = n
    return stats, num(f.get("statseason")), f.get("statweek", "").strip()


players = json.load(open(os.path.join(ROOT, "data", "players.json")))["players"]
todo = [p for p in players if (p.get("wiki") or {}).get("title") and p.get("sport", "football") == "football"
        and (p["slug"] in only if only else str(p.get("proLast") or "").isdigit() and int(p["proLast"]) >= season - 1)]
print(f"{len(todo)} players to check for the {season} season")
out, unknown = {}, []
for p in todo:
    title = p["wiki"]["title"]
    now, now_season, week = infobox(wikitext(title))
    if now_season != season:
        unknown.append(p["name"] + " (infobox not updated for %d)" % season); continue
    old, old_season, _ = infobox(wikitext(title, start))
    if old_season is not None and old_season >= season:  # edited for this season before it began: no baseline
        unknown.append(p["name"] + " (no pre-season revision)"); continue
    gp = next((k for k in now if k.startswith("games played")), None)
    rec = {"week": f"Week {week}" if week.isdigit() else week} if week else {}
    if gp is not None:
        rec["games"] = int(now[gp] - (old.get(gp, 0) if old else 0))
    else:
        rec["played"] = (not old and any(v > 0 for v in now.values())) or any(v > old.get(k, 0) for k, v in now.items())
    out[p["slug"]] = rec
    print(" ", p["name"], rec)

json.dump({"season": season, "source": "Wikipedia infobox career totals, compared with the article as of " + start[:10],
           "players": dict(sorted(out.items()))}, open(OUT, "w"), indent=1, ensure_ascii=False)
print(f"wrote {OUT}: {len(out)} players; not judged: {len(unknown)}")
for u in unknown: print("  -", u)
