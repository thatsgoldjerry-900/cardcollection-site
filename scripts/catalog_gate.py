#!/usr/bin/env python3
"""Safety gate for the card list (.github/workflows/update-catalog.yml).

  python3 scripts/catalog_gate.py BEFORE.json AFTER.json

Stops the publish (exit 1) when the rebuilt card list lost more than MAX_DROP of its cards, or came out empty,
so a partial Drive read can't quietly publish a smaller collection. Prints counts only.
Set ALLOW_CARD_DROP=1 (manual runs, input "allow_card_drop") for a removal Ian made on purpose.
"""
import json, os, sys

MAX_DROP = 0.03

def count(path):
    d = json.load(open(path, encoding="utf-8"))
    return len(d.get("cards", [])), len(d.get("dupes", []))

nb, db = count(sys.argv[1])
na, da = count(sys.argv[2])
print(f"cards before: {nb}, after: {na}   (2nd/3rd copies before: {db}, after: {da})")
if na == 0:
    print("FAIL the rebuilt card list is empty"); sys.exit(1)
drop = (nb - na) / nb if nb else 0
if drop > MAX_DROP and not os.environ.get("ALLOW_CARD_DROP"):
    print(f"FAIL {nb - na} cards missing ({drop:.1%}); limit is {MAX_DROP:.0%}. Not published."); sys.exit(1)
print("ok" if drop <= MAX_DROP else f"ok (drop of {drop:.1%} allowed by ALLOW_CARD_DROP)")
