#!/usr/bin/env python3
"""Keep college stats that were filled from box scores or the Nebraska record book (data/college-fills.json).

build_players.py rebuilds a refreshed player from Wikipedia and College Football Data alone, so the stats that
college_from_games.py and college_from_recordbook.py add to data/players.json ("college" with "collegeSource" games or
recordbook) would be lost. They are saved here and put back after every rebuild, like letter years and baseball stats.

  python3 scripts/build_college_fills.py --snapshot   save what players.json has now (the two fill scripts call this)
  python3 scripts/build_college_fills.py --merge      put the saved stats back into players.json (run after build_players.py)

Merge rule (never loses a value): a season/category the refresh already has is kept as the refresh has it; a
season/category only the saved copy has is added; collegeSource comes back with the saved copy.
Snapshot rule: a saved entry is replaced only by a copy that has every season/category the saved one has, so a
stripped record can't shrink it.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "data", "players.json")
FILLS = os.path.join(ROOT, "data", "college-fills.json")
HELP = ("College stats filled from box scores (collegeSource games) or the Nebraska record book PDF (recordbook), by slug. "
        "Saved by scripts/college_from_games.py and scripts/college_from_recordbook.py; put back into data/players.json by "
        "scripts/build_college_fills.py --merge after every build_players.py run. Edit here, not in players.json.")


def load_fills():
    return json.load(open(FILLS, encoding="utf-8")).get("players", {}) if os.path.exists(FILLS) else {}


def covers(new, old):
    """True when `new` holds every season/category `old` has."""
    return all(y in new and all(c in new[y] for c in cats) for y, cats in old.items())


def snapshot(data=None):
    data = data or json.load(open(PLAYERS, encoding="utf-8"))
    fills = load_fills()
    n = 0
    for p in data["players"]:
        if p.get("collegeSource") not in ("games", "recordbook") or not p.get("college"): continue
        old = fills.get(p["slug"])
        if old and not covers(p["college"], old["college"]): continue
        new = {"college": p["college"], "collegeSource": p["collegeSource"]}
        if old != new: n += 1
        fills[p["slug"]] = new
    json.dump({"_help": HELP, "players": dict(sorted(fills.items()))}, open(FILLS, "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    print(f"college fills saved: {len(fills)} players ({n} new or changed)")


def merge():
    fills = load_fills()
    data = json.load(open(PLAYERS, encoding="utf-8"))
    added = restored = 0
    for p in data["players"]:
        f = fills.get(p["slug"])
        if not f: continue
        col = p.get("college") or {}
        if not col: restored += 1
        for y, cats in f["college"].items():
            for c, stats in cats.items():
                if c not in col.get(y, {}):
                    col.setdefault(y, {})[c] = stats; added += 1
        p["college"] = {y: col[y] for y in sorted(col)}
        p["collegeSource"] = f["collegeSource"]
    json.dump(data, open(PLAYERS, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"college fills put back for {len(fills)} players ({restored} had no college stats, {added} categories added)")


if __name__ == "__main__":
    if "--merge" in sys.argv: merge()
    elif "--snapshot" in sys.argv: snapshot()
    else: sys.exit(__doc__)
