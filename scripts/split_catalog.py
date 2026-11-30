"""Writes data/site.json: the small part of data/catalog.json that every visit needs (settings, collections, photos,
and the scan count and card dates for the first screen). The card list itself stays in data/catalog.json and loads only
on pages that show cards. Run after scripts/build_catalog.py (see .github/workflows/update-catalog.yml).
    python3 scripts/split_catalog.py
The filters below match assets/app.js load(): sold / gifted cards, and second and third copies, are left out.
"""
import json
import os
import re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "data", "catalog.json")
OUT = os.path.join(ROOT, "data", "site.json")

SOLD = re.compile(r"\bsold\b|\bgifted to\b", re.I)
COPY = re.compile(r"\s\(?(?:2nd|3rd|\d+th)\)?(?:\s+back)?\s*(?:\([^)]*\))?\s*$", re.I)
CUSTOM = re.compile(r"\bcustom\b", re.I)

cat = json.load(open(SRC, encoding="utf-8"))
kept = [c for c in cat["cards"] if not SOLD.search(c[2]) and not (COPY.search(c[2]) and not CUSTOM.search(c[2]))]
kinds = [s.get("kind") for s in cat["sections"]]
scans = sum(1 for c in kept if kinds[c[3]] != "want")
dates = sorted({c[5] for c in kept}, reverse=True)

site = {k: v for k, v in cat.items() if k not in ("cards", "dupes")}
site["scans"] = scans
site["dates"] = dates
with open(OUT, "w", encoding="utf-8") as fh:
    json.dump(site, fh, separators=(",", ":"), ensure_ascii=False)
print(f"Wrote {OUT}: {scans} scans, {os.path.getsize(OUT)} bytes", flush=True)
