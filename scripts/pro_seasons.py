#!/usr/bin/env python3
"""Set each player's last pro season (proLast) from the Wikipedia team history we already store.

Baseball and basketball only, for now (football's pro years are not in a source yet).
Reads the "Teams" and "Career history" sections saved in data/players.json; "present" counts as the current year.
Changes only the proLast field, so it cannot lose researched data. Writes data/players.json in place.
Run it after build_players.py, and before the gate, so the field is there for the weekly pool.
"""
import json
import re
import sys
import time

PATH = "data/players.json"
LISTS = ("baseball-mlb", "basketball-nba")
THIS_YEAR = int(time.strftime("%Y"))


def last_pro_season(player):
    secs = (player.get("wiki") or {}).get("sections") or {}
    text = []
    for key, rows in secs.items():
        if re.match(r"^(Teams|Career history)", key):
            for r in rows:
                text.append(" ".join(r) if isinstance(r, list) else str(r))
    joined = " ".join(text)
    years = [int(y) for y in re.findall(r"(19\d\d|20\d\d)", joined)]
    if "present" in joined:
        years.append(THIS_YEAR)
    return max(years) if years else None


def main():
    data = json.load(open(PATH))
    changed = 0
    for p in data.get("players", []):
        if p.get("list") not in LISTS:
            continue
        last = last_pro_season(p)
        if last is not None and p.get("proLast") != last:
            p["proLast"] = last
            changed += 1
    json.dump(data, open(PATH, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"proLast set or updated for {changed} players")


if __name__ == "__main__":
    sys.exit(main())
