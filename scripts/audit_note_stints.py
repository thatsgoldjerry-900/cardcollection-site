#!/usr/bin/env python3
"""Tier 2 timeline audit: which players' notes name a league stop the timeline cannot read.

Reads the private list build (data/lists/husker-pros.json, never committed). Prints player NAMES and counts only,
never note text (Ian's rule: no spreadsheet data in public logs). Names are already public on the site.
A stop is read when the note says "City (League) year" (assets/app.js careerTimeline). Anything else naming a league is listed.
"""
import json, re, sys
LG = r"XFL|USFL|UFL|CFL|AFL|AAFC|WFL|NFL Europe|NFLE|Arena|IFL|FXFL|AAF|Spring League|TUFL"
OK = re.compile(r"((?:[A-Z][\w.'’-]*\s+){0,3}[A-Z][\w.'’-]*)\s*\((%s)\)\s*,?\s*(?:(?:19|20)\d{2})" % LG)
IN = re.compile(r"\b(?:in|with)\s+the\s+(?:%s)\s+in\s+(?:19|20)\d{2}" % LG)
ANY = re.compile(r"\b(%s)\b" % LG)
slugs = set(sys.argv[1:]) or {"nfl-tier-2-huskers"}
d = json.load(open("data/lists/husker-pros.json"))
rows = []
for l in d.get("lists", []):
    if l.get("slug") not in slugs:
        continue
    for name, note in (l.get("notes") or {}).items():
        n = len(ANY.findall(note)); ok = len(OK.findall(note)) + len(IN.findall(note))
        if n > ok:
            rows.append((name, n - ok))
print(f"Tier 2 notes naming a league the timeline can't read: {len(rows)} players")
for name, k in sorted(rows):
    print(f"- {name} ({k})")
