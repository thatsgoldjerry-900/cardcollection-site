#!/usr/bin/env python3
"""Drift check: each copy merged into data/players.json must still match its source file.

  python3 scripts/data_drift_check.py          # exit 1 on any mismatch; prints counts and slugs only

Checks letters (data/letter-years.json), rosterYears (data/roster-years.json), collegeNote (data/college-notes.json),
baseballStats (data/baseball-stats.json, held entries stay out), college fills (data/college-fills.json) and
collegeStats (data/college-stats.json, the University's baseball and basketball tables).
Read-only: it never changes a file. Run after any merge, and in the QA workflow.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load = lambda *p: json.load(open(os.path.join(ROOT, *p), encoding="utf-8"))
players = load("data", "players.json")["players"]
by_name = {}
for p in players: by_name.setdefault(p["name"], []).append(p)
problems, notes = [], []


def bad(kind, slug_or_name): problems.append((kind, slug_or_name))


# letters: the merge rule of build_letter_years.py (own sport, multiSport, football years after the final season dropped)
L = load("data", "letter-years.json")["players"]
MULTI = load("data", "letter-aliases.json").get("multiSport", {})
for n in L:
    if n not in by_name: bad("letters: source name has no player record", n)
for p in players:
    sports = {p.get("sport") or "football", *MULTI.get(p["name"], [])}
    exp = {s: v for s, v in L.get(p["name"], {}).items() if s in sports}
    mine, fy = p.get("sport") or "football", p.get("finalYear")
    if fy and mine == "football" and mine in exp:
        exp[mine] = [y for y in exp[mine] if int(y) <= int(fy)]
        if not exp[mine]: exp.pop(mine)
    if exp != (p.get("letters") or {}): bad("letters differ", p["slug"])

# rosterYears
R = load("data", "roster-years.json")["players"]
for n, yrs in R.items():
    recs = [p for p in by_name.get(n, []) if p.get("rosterYears")]
    if not recs: notes.append(f"rosterYears: {n} in source, not merged (has another range, or no football record)")
    elif any(p["rosterYears"] != yrs for p in recs): bad("rosterYears differ", recs[0]["slug"])
for p in players:
    if p.get("rosterYears") and p["rosterYears"] != R.get(p["name"]): bad("rosterYears not in source", p["slug"])

# collegeNote
N = load("data", "college-notes.json")["players"]
for p in players:
    if (p.get("collegeNote") or None) != N.get(p["name"]): bad("collegeNote differs", p["slug"])

# baseballStats
B = load("data", "baseball-stats.json")["players"]
slugs = {p["slug"]: p for p in players}
for s, e in B.items():
    p = slugs.get(s)
    if not p: notes.append(f"baseballStats: {s} has a source entry but no player record, so it is never merged"); continue
    if e.get("hold"):
        if p.get("baseballStats"): bad("baseballStats: held entry is on the site", s)
    elif p.get("baseballStats") != {"source": e["source"], "tables": e["tables"]}: bad("baseballStats differ", s)
for p in players:
    if p.get("baseballStats") and p["slug"] not in B: bad("baseballStats not in source", p["slug"])

# college fills: every saved season/category is still in players.json, and collegeSource is kept
F = load("data", "college-fills.json").get("players", {}) if os.path.exists(os.path.join(ROOT, "data", "college-fills.json")) else {}
for s, f in F.items():
    p = slugs.get(s)
    if not p: bad("college fills: no player record", s); continue
    col = p.get("college") or {}
    if any(c not in col.get(y, {}) for y, cats in f["college"].items() for c in cats) or p.get("collegeSource") not in (f["collegeSource"], "husker-research"):
        bad("college fills missing from players.json", s)
for p in players:
    if p.get("collegeSource") in ("games", "recordbook") and p["slug"] not in F: bad("college fills: not saved", p["slug"])

# compiled Husker football stats (data/husker-research-stats.json): every value in the file is what players.json holds
from build_research_stats import load_research, match
R = load_research()
for p in load("data", "players.json")["players"]:
    r = match(p, R)
    if r and (p.get("collegeSource") != "husker-research" or any(p["college"].get(y, {}).get(c, {}).get(k) != v
              for y, cats in r["college"].items() for c, st in cats.items() for k, v in st.items())):
        bad("compiled stats differ", p["slug"])

# collegeStats (baseball and basketball tables from the University's stat files)
CS = load("data", "college-stats.json")["players"]
for s, e in CS.items():
    p = slugs.get(s)
    if not p: notes.append(f"collegeStats: {s} has a source entry but no player record, so it is never merged"); continue
    if e.get("sport") != p.get("sport"): bad("collegeStats: sport differs", s)
    elif p.get("collegeStats") != {"source": e["source"], "tables": e["tables"]}: bad("collegeStats differ", s)
for p in players:
    if p.get("collegeStats") and p["slug"] not in CS: bad("collegeStats not in source", p["slug"])

# team-years.json "leagues": hand-checked other-league stops, each {label, a, b} for a known player
TL = load("data", "team-years.json").get("leagues", {})
slugs = {p["slug"] for p in players}
for s, stops in TL.items():
    if s not in slugs: bad("leagues: slug has no player record", s)
    for e in stops:
        if not (isinstance(e.get("label"), str) and isinstance(e.get("a"), int) and isinstance(e.get("b"), int) and e["a"] <= e["b"]): bad("leagues: bad stop", s)

# data/huskers-bio.json (scripts/huskers_bio.py): every slug is a known player with a huskers.com url.
if os.path.exists(os.path.join(ROOT, "data", "huskers-bio.json")):
    _known = {p["slug"] for p in load("data", "players.json")["players"]}
    for _s, _v in load("data", "huskers-bio.json").get("players", {}).items():
        if _s not in _known: bad("huskers-bio: unknown player", _s)
        elif "huskers.com/" not in str(_v.get("url", "")): bad("huskers-bio: no huskers.com url", _s)
# data/pfa-bio.json (scripts/pfa_bio.py): every slug is a known player with a Pro Football Archives url.
if os.path.exists(os.path.join(ROOT, "data", "pfa-bio.json")):
    _known = {p["slug"] for p in players}
    for _s, _v in load("data", "pfa-bio.json").get("players", {}).items():
        if _s not in _known: bad("pfa-bio: unknown player", _s)
        elif not str(_v.get("url", "")).startswith(("https://www.profootballarchives.com/", "https://profootballarchives.com/")): bad("pfa-bio: no PFA url", _s)

# data/theater-built.json (scripts/build_theater.py): the Highlight Theater's card and bio index matches its sources.
if os.path.exists(os.path.join(ROOT, "data", "theater-built.json")):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import build_theater
    _exp, _w, _e = build_theater.build()
    _have = load("data", "theater-built.json")
    for _k in ("cards", "bios"):
        if _have.get(_k) != _exp[_k]: bad(f"theater-built {_k} differ (run scripts/build_theater.py)", "data/theater-built.json")
    for _x in _e: bad("theater.json", _x)

# data/huskermax-bio.json (scripts/huskermax_bio.py): season keys are years and every roster row has the 8 saved columns.
if os.path.exists(os.path.join(ROOT, "data", "huskermax-bio.json")):
    for _y, _rows in load("data", "huskermax-bio.json").get("seasons", {}).items():
        if not _y.isdigit() or any(len(_r) != 8 for _r in _rows): bad("huskermax-bio: bad season", _y)

# data/positions.json (scripts/build_positions.py): same players as players.json, only known groups, and every hand override applied.
if os.path.exists(os.path.join(ROOT, "data", "positions.json")):
    _P = load("data", "positions.json"); _known = {p["slug"]: p for p in players + load("data", "players.json").get("cardPlayers", [])}
    for _s, _v in _P.get("players", {}).items():
        if _s.split("@")[0] not in _known: bad("positions: unknown player", _s); continue
        for _g in _v.get("g", []):
            if _g not in _P.get("order", {}).get(_v.get("s"), []): bad("positions: unknown group " + str(_g), _s)
    _ov = load("data", "position-overrides.json") if os.path.exists(os.path.join(ROOT, "data", "position-overrides.json")) else {}
    for _s, _g in _ov.items():
        if not _s.startswith("_") and _P.get("players", {}).get(_s, {}).get("g") != [x for x in _P.get("order", {}).get(_P.get("players", {}).get(_s, {}).get("s"), []) if x in _g]: bad("positions: override not applied (run scripts/build_positions.py)", _s)

print(f"checked {len(players)} players: letters {sum(1 for p in players if p.get('letters'))}, rosterYears {len(R)}, "
      f"collegeNote {len(N)}, baseballStats {len(B)}, college fills {len(F)}, collegeStats {len(CS)}")
for n in notes: print("note:", n)
for k, v in problems: print("DRIFT", k, v)
print("ok" if not problems else f"FAIL {len(problems)} mismatches")
sys.exit(1 if problems else 0)
