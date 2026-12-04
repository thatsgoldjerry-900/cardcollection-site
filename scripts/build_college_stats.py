#!/usr/bin/env python3
"""Copy data/college-stats.json into data/players.json as "collegeStats" (the University's season-by-season college stat tables,
with a Total row, for baseball and basketball players).

  python3 scripts/build_college_stats.py --merge
      build_players.py rewrites players.json from scratch, so run this after it.
  python3 scripts/college_stats_from_files.py --baseball <pdf> --basketball <htm>
      reads the University's stat files into data/college-stats.json (the source this merge copies).
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "data", "players.json")
SRC = os.path.join(ROOT, "data", "college-stats.json")


def merge():
    src = json.load(open(SRC, encoding="utf-8"))["players"]
    data = json.load(open(PLAYERS, encoding="utf-8"))
    n = 0
    for p in data["players"]:
        e = src.get(p["slug"])
        if not e or e.get("sport") != p.get("sport"):
            p.pop("collegeStats", None); continue
        p["collegeStats"] = {"source": e["source"], "tables": e["tables"]}
        n += 1
    json.dump(data, open(PLAYERS, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("merged college stats into", n, "player records")


if __name__ == "__main__":
    if "--merge" in sys.argv: merge()
    else: sys.exit(__doc__)
