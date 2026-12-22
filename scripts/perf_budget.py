"""Size budget for the files a visitor downloads (run by .github/workflows/perf-budget.yml).

Sizes are what the phone receives: gzip for text files (GitHub Pages compresses them the same way), raw for images.
A budget is a limit set above the current size, so growth shows up before it reaches phones. (Raised 25% on 2026-12-12, Ian's request, after repeated alerts.)
    python3 scripts/perf_budget.py
Exits with 1 when a file is over its budget.
"""
import glob
import gzip
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
KB = 1024

# (glob, how to measure, limit in KB, what it is)
BUDGETS = [
    ("assets/app.min.js", "gzip", 115, "card viewer and site code (minified)"),
    ("assets/style.min.css", "gzip", 44, "site styles (minified)"),
    ("assets/theater.min.js", "gzip", 15, "Highlight Theater code (only on #/theater pages)"),
    ("assets/theater.min.css", "gzip", 7, "Highlight Theater styles (only on #/theater pages)"),
    ("data/theater*.json", "gzip", 40, "Highlight Theater exhibits and card index (10 exhibits, as sent)"),
    ("assets/fonts.css", "gzip", 5, "font list"),
    ("assets/fonts/*.woff2", "raw-total", 750, "fonts, all subsets together"),
    ("data/site.json", "gzip", 58, "collections and settings (every visit)"),
    ("data/catalog.json", "gzip", 875, "card list (pages that show cards)"),
    ("data/players.json", "gzip", 438, "player bios (player pages)"),
    ("data/rainbow-wants.json", "gzip", 640, "TCDb want list and collection, incl. Husker rainbows built from TCDb (loads only on search and rainbow pages)"),
    ("data/tracker.json", "gzip", 150, "completeness tracker"),
    ("assets/home-*.jpg", "raw-total", 3750, "home page tile artwork (full resolution by request)"),
    ("assets/hero.webp", "raw", 250, "hero photo"),
]


def size(paths, how):
    if how == "gzip":
        return sum(len(gzip.compress(open(p, "rb").read(), 9)) for p in paths)
    return sum(os.path.getsize(p) for p in paths)


failed = []
print(f"{'file':34} {'size':>10} {'budget':>10}  what")
for pattern, how, limit, what in BUDGETS:
    paths = sorted(glob.glob(os.path.join(ROOT, pattern)))
    if not paths:
        failed.append(f"{pattern}: no file found")
        print(f"{pattern:34} {'MISSING':>10}")
        continue
    kb = size(paths, how) / KB
    flag = "  OVER" if kb > limit else ""
    print(f"{pattern:34} {kb:9.1f}K {limit:9}K  {what}{flag}")
    if kb > limit:
        failed.append(f"{pattern} is {kb:.1f} KB, budget {limit} KB")

if failed:
    print("\nBudget problems:")
    for f in failed:
        print(" -", f)
    sys.exit(1)
print("\nAll files are within budget.")
