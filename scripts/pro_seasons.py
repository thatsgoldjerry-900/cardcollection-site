#!/usr/bin/env python3
"""Set each player's last pro season (proLast) from the Wikipedia team history we already store.

Baseball and basketball: years from the "Teams" and "Career history" sections saved in data/players.json.
Football (NFL lists): the same Wikipedia years, plus years in Ian's notes that name an NFL team (data/nfl-teams.json),
plus Pro Football Archives years (data/team-years.json). The site's timelines use these same sources.
"present" counts as the current year.
Changes only the proLast field, so it cannot lose researched data. Writes data/players.json in place.
Run it after build_players.py, and before the gate, so the field is there for the weekly pool.
"""
import json
import re
import sys
import time

PATH = "data/players.json"
LISTS = ("baseball-mlb", "basketball-nba", "nfl-tier-1-huskers", "nfl-tier-2-huskers", "pro-football-huskers")
FOOTBALL = ("nfl-tier-1-huskers", "nfl-tier-2-huskers", "pro-football-huskers")
THIS_YEAR = int(time.strftime("%Y"))


def team_nicks():
    teams = json.load(open("data/nfl-teams.json"))
    rows = next(v for v in teams.values() if isinstance(v, list))
    return [n for t in rows for n in t.get("nick", [])]


def pro_years_football(player, nicks, pfa):
    years = []
    note = player.get("notes") or ""
    if note and any(re.search(r"\b" + re.escape(n) + r"\b", note) for n in nicks):
        years += [int(y) for y in re.findall(r"\b((?:19|20)\d{2})\b", note)]
    for v in (pfa.get(player["slug"]) or {}).values():
        years += [int(y) for y in re.findall(r"\b((?:19|20)\d{2})\b", str(v))]
    return years


def last_pro_season(player, extra=()):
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
    years += list(extra)
    return max(years) if years else None


def main():
    data = json.load(open(PATH))
    changed = 0
    nicks = team_nicks()
    pfa = json.load(open("data/team-years.json")).get("players", {})
    for p in data.get("players", []):
        if p.get("list") not in LISTS:
            continue
        extra = pro_years_football(p, nicks, pfa) if p.get("list") in FOOTBALL else ()
        last = last_pro_season(p, extra)
        if last is not None and p.get("proLast") != last:
            p["proLast"] = last
            changed += 1
    json.dump(data, open(PATH, "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"proLast set or updated for {changed} players")


if __name__ == "__main__":
    sys.exit(main())
