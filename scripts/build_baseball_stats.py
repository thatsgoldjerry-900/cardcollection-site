#!/usr/bin/env python3
"""Copy data/baseball-stats.json into data/players.json as "baseballStats" (minor league, independent, college and MLB tables).

  python3 scripts/build_baseball_stats.py --merge
      Entries marked "hold": true (custom-card transcriptions) stay out until Ian has checked them.
      build_players.py rewrites players.json from scratch, so run this after it.
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "data", "players.json")
SRC = os.path.join(ROOT, "data", "baseball-stats.json")


def merge():
    src = json.load(open(SRC, encoding="utf-8"))["players"]
    data = json.load(open(PLAYERS, encoding="utf-8"))
    n = 0
    for p in data["players"]:
        e = src.get(p["slug"])
        if p.get("sport") != "baseball" or not e or e.get("hold"):
            p.pop("baseballStats", None); continue
        p["baseballStats"] = {"source": e["source"], "tables": e["tables"]}
        n += 1
    json.dump(data, open(PLAYERS, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("merged baseball stats into", n, "player records")


if __name__ == "__main__":
    merge()
