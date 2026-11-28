#!/usr/bin/env python3
"""Nebraska seasons from CollegeFootballData's season rosters, for football players who still have no Nebraska range.

  python3 scripts/build_roster_years.py
      reads data/players.json (run build_letter_years.py first), fetches Nebraska's roster for 2004-2025, and writes
      data/roster-years.json: only the seasons a player was on the roster, only for players with no Wikipedia range,
      no letter years and no hand-written Nebraska line. Names are matched exactly, then by nickname with a unique last name.
  python3 scripts/build_roster_years.py --merge
      copy data/roster-years.json into data/players.json as "rosterYears" (build_players.py rewrites that file, so run
      build_letter_years.py and then this after it).

Rosters before 2009 are partial (about 30 names a year), so an early-2000s player may show fewer years than he played.
The site shows the range's first and last roster season (assets/app.js nebYears).
"""
import json, os, re, sys, time, unicodedata, difflib
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "data", "players.json")
OUT = os.path.join(ROOT, "data", "roster-years.json")
FIRST, LAST = 2004, 2025

def norm(s):
    s = unicodedata.normalize("NFD", s.lower()); s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"[.'’\"]", "", s); s = re.sub(r"\s+(jr|sr|ii|iii|iv|v)$", "", s)
    return re.sub(r"\s+", " ", s).strip()

NICK = {"josh": "joshua", "mike": "michael", "drew": "andrew", "andy": "andrew", "matt": "matthew", "chris": "christopher", "dan": "daniel",
        "tom": "thomas", "will": "william", "bill": "william", "bob": "robert", "rob": "robert", "jim": "james", "nick": "nicholas",
        "alex": "alexander", "tony": "anthony", "ben": "benjamin", "sam": "samuel", "zach": "zachary", "jake": "jacob", "joe": "joseph",
        "steve": "steven", "dave": "david", "greg": "gregory", "ron": "ronald", "rich": "richard", "ted": "theodore", "pat": "patrick",
        "jon": "jonathan", "nate": "nathan", "ed": "edward", "jeff": "jeffrey", "ken": "kenneth", "tim": "timothy", "timmy": "timothy", "cam": "cameron"}

def same_first(a, b):
    if a == b or NICK.get(a, a) == NICK.get(b, b): return True
    return a[:1] == b[:1] and len(a) > 3 and len(b) > 3 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.85

def keys(name):
    out = [norm(name)]
    m = re.match(r'^(\S+) "([^"]+)" (.+)$', name)
    if m: out += [norm(f"{m.group(1)} {m.group(3)}"), norm(f"{m.group(2)} {m.group(3)}")]
    return out

def has_range(p):
    if (p.get("collegeNote") or {}).get("nebraska") or (p.get("letters") or {}).get("football"): return True
    col = ""
    for rows in ((p.get("wiki") or {}).get("sections") or {}).values():
        for r in rows:
            if len(r) == 2 and r[0] == "College": col = r[1]
    yrs = []
    for m in re.finditer(r"([^()\n]+?)\s*\(([^)]*)\)", col):
        if "nebraska" in m.group(1).lower(): yrs = re.findall(r"(?:19|20)\d{2}", m.group(2))
    fy = p.get("finalYear")
    return bool(yrs) and (not fy or int(fy) == int(yrs[-1]))

def roster(year):
    for attempt in range(4):
        r = requests.get("https://api.collegefootballdata.com/roster", params={"team": "Nebraska", "year": year},
                         headers={"Authorization": "Bearer " + os.environ.get("CFBD_API_KEY", "proxy-injected")}, timeout=90)
        if r.status_code == 429 or r.status_code >= 500: time.sleep(5 * (attempt + 1)); continue
        r.raise_for_status(); return r.json()
    raise SystemExit(f"CFBD roster {year} failed")

def merge():
    ry = json.load(open(OUT, encoding="utf-8"))["players"]
    data = json.load(open(PLAYERS, encoding="utf-8"))
    n = 0
    for p in data["players"]:
        if p["name"] in ry and p.get("sport", "football") == "football" and not has_range(p):
            p["rosterYears"] = ry[p["name"]]; n += 1
        else: p.pop("rosterYears", None)
    json.dump(data, open(PLAYERS, "w", encoding="utf-8"), ensure_ascii=False)
    print("merged roster years into", n, "player records")

def main():
    if "--merge" in sys.argv: return merge()
    seasons = {}
    for y in range(FIRST, LAST + 1):
        by = {}
        for r in roster(y):
            by.setdefault(norm(f"{r['firstName']} {r['lastName']}"), r)
        seasons[y] = by
    players = json.load(open(PLAYERS, encoding="utf-8"))["players"]
    out, unmatched = {}, []
    for p in players:
        if p.get("sport", "football") != "football" or has_range(p): continue
        fy = p.get("finalYear")
        if fy and int(fy) < FIRST: continue
        yrs = set()
        for y, by in seasons.items():
            hit = next((by[k] for k in keys(p["name"]) if k in by), None)
            if not hit:
                parts = keys(p["name"])[0].split()
                cands = [r for k, r in by.items() if k.split()[-1] == parts[-1] and same_first(parts[0], k.split()[0])] if len(parts) > 1 else []
                if len(cands) == 1: hit = cands[0]
            if hit: yrs.add(y)
        if fy: yrs = {y for y in yrs if y <= int(fy)}   # a roster year after his final season is another player
        elif sum(1 for q in players if norm(q["name"]) == norm(p["name"])) > 1: yrs = set()   # two players, one name, no final year to tell them apart
        # Keep only the run of consecutive seasons that ends last: an earlier gap is a different player with the same name.
        if yrs:
            run = [max(yrs)]
            while run[0] - 1 in yrs: run.insert(0, run[0] - 1)
            yrs = set(run)
        if yrs: out[p["name"]] = sorted(yrs)
        else: unmatched.append(p["name"])
    json.dump({"source": "CollegeFootballData.com /roster, Nebraska 2004-2025", "players": out}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("roster years for", len(out), "players;", len(unmatched), "not on any roster")
    merge()

if __name__ == "__main__":
    main()
