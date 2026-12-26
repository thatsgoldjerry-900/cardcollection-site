#!/usr/bin/env python3
"""Put Ian's compiled Husker football stats (data/husker-research-stats.json) into data/players.json.

The file (media guides, newspapers and box scores; 1952, 1958 and 1962-2026; bowl games included) is kept whole,
including players with no page yet, so a player added later gets his stats at the next build. Run after
build_college_fills.py --merge (build_players.py and refresh-players.yml do).

Merge rule: a value the file has wins; a season, category or stat only players.json has is kept (a stat missing from
the file was not recorded, it is not a zero).
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYERS = os.path.join(ROOT, "data", "players.json")
RESEARCH = os.path.join(ROOT, "data", "husker-research-stats.json")


def load_research():
    research = json.load(open(RESEARCH, encoding="utf-8"))["players"]
    # A player the file lists under another name (config/site.json "playerAliases": "Jay Sims" is its "James Sims").
    slug = lambda n: re.sub(r"[^a-z0-9]+", "-", n.lower()).strip("-")
    aliases = json.load(open(os.path.join(ROOT, "config", "site.json"), encoding="utf-8")).get("playerAliases", {})
    for name, others in aliases.items():
        for other in (others if isinstance(others, list) else []):
            if slug(other) in research and slug(name) not in research:
                research[slug(name)] = dict(research.pop(slug(other)), name=name)
    return research


def match(p, research):
    """The file's entry for this player record: same slug, football, and seasons that fit his final year
    (guards against a namesake added later)."""
    r = research.get(p["slug"])
    if not r or p.get("sport") != "football": return None
    final = str(p.get("finalYear") or "")
    if final.isdigit():
        last = max(int(y) for y in r["college"])
        if not int(final) - 2 <= last <= int(final) + 1: return None
    return r


def merge():
    research = load_research()
    data = json.load(open(PLAYERS, encoding="utf-8"))
    n = 0
    for p in data["players"]:
        r = match(p, research)
        if not r: continue
        col = p.get("college") or {}
        for y, cats in r["college"].items():
            for c, stats in cats.items():
                col.setdefault(y, {}).setdefault(c, {}).update(stats)
        p["college"] = {y: col[y] for y in sorted(col)}
        p["collegeSource"] = "husker-research"
        n += 1
    json.dump(data, open(PLAYERS, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"compiled Husker stats merged for {n} players")


if __name__ == "__main__":
    merge()
