#!/usr/bin/env python3
"""Checks the public site files for things Ian keeps private (CLAUDE.md, "Ian's standing rules").

Prints counts and file names only, never the matched text, because CI logs are public.
Exit 1 if anything is found.
   python3 scripts/privacy_check.py
"""
import glob, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

PUBLIC = ["index.html", "assets/app.js", "assets/style.css", "sw.js"] + glob.glob("data/*.json") + glob.glob("data/tcdb/*.json")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# Private-note phrases from the spreadsheets: outreach, "need to confirm", "Source:" lines.
PRIVATE_PHRASES = re.compile(r"need to confirm|\bSource:|outreach", re.I)
# Words that mark a card as not for the site ("sold" / "gifted to" cards are hidden).
HIDDEN_CARD = re.compile(r"\bsold\b|gifted to", re.I)

problems = []

def report(label, count, files):
    if count:
        problems.append(label)
        print(f"FAIL {label}: {count} match(es) in {len(files)} file(s): {', '.join(sorted(files))}")
    else:
        print(f"ok   {label}")

# 1. No email addresses in public files. (The site encodes Ian's address; plain text is not allowed.)
hits, files = 0, set()
for f in PUBLIC:
    if not os.path.exists(f):
        continue
    text = open(f, encoding="utf-8", errors="replace").read()
    found = [m for m in EMAIL.findall(text) if not m.endswith(("example.com", "example.org"))]
    if found:
        hits += len(found); files.add(f)
report("email addresses in public files", hits, files)

# 2. No private-note phrases in the published data.
hits, files = 0, set()
for f in glob.glob("data/*.json") + glob.glob("data/tcdb/*.json"):
    text = open(f, encoding="utf-8", errors="replace").read()
    n = len(PRIVATE_PHRASES.findall(text))
    if n:
        hits += n; files.add(f)
report("private-note phrases in data", hits, files)

# 3. No hidden (sold / gifted) cards in the card list.
try:
    cat = json.load(open("data/catalog.json", encoding="utf-8"))
    rows = cat.get("cards", []) + cat.get("dupes", [])
    hidden = sum(1 for r in rows if len(r) > 2 and HIDDEN_CARD.search(str(r[2])))
    report("sold/gifted cards in the catalog", hidden, {"data/catalog.json"} if hidden else set())
except FileNotFoundError:
    print("skip sold/gifted cards: data/catalog.json not found")

if problems:
    print(f"\n{len(problems)} privacy check(s) failed. Fix the source data, then rebuild.")
    sys.exit(1)
print("\nAll privacy checks passed.")
