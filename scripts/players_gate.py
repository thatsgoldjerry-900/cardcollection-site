#!/usr/bin/env python3
"""Safety gate for the bio and stats refresh (.github/workflows/refresh-players.yml).

  python3 scripts/players_gate.py BEFORE.json AFTER.json

Refuses (exit 1) when the refreshed players.json lost players or pages, or came out empty, so a failed
Wikipedia or stats fetch can't wipe out the last good version. Prints counts only.
"""
import json, sys

MAX_DROP = 0.02   # allow at most 2% fewer players than before (a player can be removed on purpose, by hand)

def load(path):
    """Every player page in players.json ("players" and "cardPlayers"), keyed by slug."""
    d = json.load(open(path, encoding="utf-8"))
    out = {}
    for key in ("players", "cardPlayers"):
        for p in d.get(key, []) if isinstance(d, dict) else []:
            if isinstance(p, dict) and p.get("slug"):
                out[f"{key}:{p['slug']}"] = p
    return out

before, after = load(sys.argv[1]), load(sys.argv[2])
nb, na = len(before), len(after)
print(f"players before: {nb}, after: {na}")
if na == 0:
    print("FAIL the refreshed file has no players"); sys.exit(1)
dropped = [k for k in before if k not in after]
if nb and len(dropped) / nb > MAX_DROP:
    print(f"FAIL {len(dropped)} players disappeared ({len(dropped) / nb:.1%}); limit is {MAX_DROP:.0%}"); sys.exit(1)
# Field-level check: a field that had a value before must still have one. Losing a researched line is what this catches.
lost = {}
for k, old in before.items():
    new = after.get(k)
    if new is None:
        continue
    for field, value in old.items():
        if value not in (None, "", [], {}) and new.get(field) in (None, "", [], {}):
            lost[field] = lost.get(field, 0) + 1
if lost:
    detail = ", ".join(f"{f} ({n})" for f, n in sorted(lost.items(), key=lambda x: -x[1]))
    print(f"FAIL fields lost on existing players: {detail}"); sys.exit(1)
gained = [k for k in after if k not in before]
changed = [k for k in after if k in before and after[k] != before[k]]
print(f"added {len(gained)}, changed {len(changed)}, removed {len(dropped)}")
print("ok")
