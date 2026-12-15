#!/usr/bin/env python3
"""Highlight Theater: checks data/theater.json and writes data/theater-built.json, the small index the theater reads.

  python3 scripts/build_theater.py            # warnings are printed, the file is still written (the nightly build uses this)
  python3 scripts/build_theater.py --strict   # exit 1 on any warning (run it after editing data/theater.json)

theater-built.json holds, for the cards the exhibits name, only what the page needs (resource key, file name, back scan) from
data/catalog.json, and the sports-only Wikipedia intro for exhibits with "bio": "wikipedia" from data/players.json. So a theater
page never downloads the full card list (about 700 KB) or players.json (about 350 KB). Rebuilt by update-catalog.yml after the
card list; data_drift_check.py checks that it still matches both sources. Prints ids and counts only.
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load = lambda *p: json.load(open(os.path.join(ROOT, *p), encoding="utf-8"))
SOLD = re.compile(r"\bsold\b|\bgifted to\b", re.I)
YT = re.compile(r"^[A-Za-z0-9_-]{11}$")
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def build():
    th = load("data", "theater.json")
    cat = load("data", "catalog.json")
    cards = {c[0]: c for c in cat["cards"] if not SOLD.search(c[2])}
    # An exhibit may name a hidden 2nd/3rd copy on purpose (Ian, 2026-12-15); same row layout.
    for c in cat.get("dupes", []):
        if c[0] not in cards and not SOLD.search(c[2]): cards[c[0]] = c
    pl = load("data", "players.json")
    by_slug = {p["slug"]: p for p in pl["players"]}
    extra_bios = {k: v for k, v in load("data", "theater-bios.json").items() if not k.startswith("_")}
    site = load("config", "site.json")
    warn, errs = [], []
    out_cards, bios = {}, {}
    seen = set()

    def use(cid, where):
        if not isinstance(cid, str) or not cid:
            errs.append(f"{where}: card id missing"); return
        c = cards.get(cid)
        if not c: warn.append(f"{where}: card {cid} is not in the card list (renamed to sold, deleted, or a typo); it shows as a placeholder"); return
        # [resource key, file name, back id, back resource key]
        out_cards[cid] = [c[1], c[2], c[6], c[7]]

    players = th.get("players")
    if not isinstance(players, list) or not players: errs.append("players: must be a non-empty list")
    for p in players or []:
        s = p.get("slug", "")
        w = f"players[{s or '?'}]"
        if not SLUG.match(s): errs.append(f"{w}: slug must be lowercase words joined by dashes")
        if s in seen: errs.append(f"{w}: slug used twice")
        seen.add(s)
        for k in ("name", "sport"):
            if not isinstance(p.get(k), str) or not p[k].strip(): errs.append(f"{w}: {k} is required")
        if p.get("bg", "red") not in ("red", "royals", "lions"): errs.append(f"{w}: bg must be red, royals or lions")
        bio = p.get("bio")
        if bio == "wikipedia":
            rec = by_slug.get(p.get("playerPage") or s)
            intro = ((rec or {}).get("wiki") or {}).get("intro")
            if intro: bios[s] = {"text": intro, "url": rec["wiki"].get("url", "")}
            elif s in extra_bios: bios[s] = extra_bios[s]
            else: warn.append(f"{w}: bio is wikipedia but player page {p.get('playerPage') or s} has no Wikipedia intro")
        elif bio == "dyeStory":
            if not (site.get("dyeStory") or {}).get("intro"): warn.append(f"{w}: config dyeStory has no intro")
        elif bio not in (None, ""): errs.append(f"{w}: bio must be wikipedia or dyeStory")
        eras = p.get("eras") or []
        if not eras: errs.append(f"{w}: at least one era is needed")
        era_ids = set()
        for e in eras:
            ew = f"{w}.eras[{e.get('id', '?')}]"
            if not e.get("id") or e["id"] in era_ids: errs.append(f"{ew}: era id missing or used twice")
            era_ids.add(e.get("id"))
            if not e.get("title"): errs.append(f"{ew}: title is required")
            for c in e.get("cards") or []: use(c.get("id") if isinstance(c, dict) else c, ew)
        mids = set()
        for m in p.get("moments") or []:
            mw = f"{w}.moments[{m.get('id', '?')}]"
            if not m.get("id") or m["id"] in mids: errs.append(f"{mw}: moment id missing or used twice")
            mids.add(m.get("id"))
            if m.get("era") not in era_ids: errs.append(f"{mw}: era {m.get('era')!r} is not one of this player's eras")
            if m.get("youtubeId") is None:
                if not m.get("cards"): errs.append(f"{mw}: a moment with no video needs cards")
            elif not YT.match(str(m.get("youtubeId", ""))): errs.append(f"{mw}: youtubeId must be the 11-character id from the video's address")
            st, en = m.get("startSeconds", 0), m.get("endSeconds")
            if not isinstance(st, (int, float)) or st < 0: errs.append(f"{mw}: startSeconds must be 0 or more")
            if en is not None and (not isinstance(en, (int, float)) or en <= (st or 0)): errs.append(f"{mw}: endSeconds must be after startSeconds (or null)")
            if not m.get("title"): errs.append(f"{mw}: title is required")
            if m.get("date") and not re.match(r"^\d{4}(-\d{2}-\d{2})?$", str(m["date"])): errs.append(f"{mw}: date must be YYYY or YYYY-MM-DD")
            for c in m.get("cards") or []: use(c, mw)
        if p.get("hero"): use(p["hero"], f"{w}.hero")
    if len(players or []) > 10: warn.append(f"{len(players)} exhibits: the lobby is designed for 2 to 10")
    return {"_about": "Built by scripts/build_theater.py from data/theater.json, data/catalog.json and data/players.json. Do not edit by hand.",
            "cards": dict(sorted(out_cards.items())), "bios": bios}, warn, errs


def main():
    built, warn, errs = build()
    for x in errs: print("ERROR  " + x)
    for x in warn: print("warn   " + x)
    if errs: sys.exit(1)
    path = os.path.join(ROOT, "data", "theater-built.json")
    # One line per card and bio, so a change shows as a one-line diff.
    rows = lambda d: ",\n".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in d.items())
    text = f'{{\n "_about": {json.dumps(built["_about"])},\n "cards": {{\n{rows(built["cards"])}\n }},\n "bios": {{\n{rows(built["bios"])}\n }}\n}}\n'
    json.loads(text)
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    if text != old: open(path, "w", encoding="utf-8").write(text)
    print(f"theater: {len(built['cards'])} cards, {len(built['bios'])} bios -> data/theater-built.json{'' if text != old else ' (unchanged)'}")
    if warn and "--strict" in sys.argv: sys.exit(1)


if __name__ == "__main__":
    main()
