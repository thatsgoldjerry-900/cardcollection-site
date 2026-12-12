#!/usr/bin/env python3
"""Position groups for the Position filter (Ian, 2026-12-12): data/positions.json.

One entry per player: name, sport and the filter groups his position text maps to.
  Football:   QB, WR/TE, RB/FB, OL, DL, LB, DB, K/P/LS, CO
  Baseball:   C, 1B, 2B, 3B, SS, OF, P, CO
  Basketball: G, F, C, CO
Position text comes, first one that names a position wins, from: data/position-overrides.json (Ian's hand fixes, groups
listed outright), the position in data/players.json / config/site.json cardPlayers, Wikipedia's infobox lines saved in
players.json, Pro Football Archives and huskers.com (pfa-bio.json, huskers-bio.json), then the first sentence of the
Wikipedia intro. Coaches are CO. A player with no position text anywhere gets no group (he shows under All Positions only).
Never touches players.json. Run: python3 scripts/build_positions.py [--report]
"""
import collections, json, re, sys, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def load(p, d=None):
    try:
        with open(os.path.join(ROOT, p), encoding="utf-8") as f: return json.load(f)
    except FileNotFoundError: return d

ORDER = {"football": ["QB", "WR/TE", "RB/FB", "OL", "DL", "LB", "DB", "K/P/LS", "CO"],
         "baseball": ["C", "1B", "2B", "3B", "SS", "OF", "P", "CO"],
         "basketball": ["G", "F", "C", "CO"]}
COACH = re.compile(r"\b(?:head |assistant |associate |defensive |offensive |special teams |strength |athletic )?(?:coach|coordinator|manager|trainer|director)\b", re.I)

FOOTBALL = [  # (group, regex); defensive words are tested before the generic tackle/end/guard words
    ("QB", r"quarterback|\bqb\b"),
    ("DL", r"defensive (?:end|tackle|line|lineman|linemen)|nose (?:tackle|guard)|\bd[etl]\b|\bnt\b|\bdl\b"),
    ("LB", r"linebacker|\b[oim]?lb\b"),
    ("DB", r"cornerback|safety|defensive back|nickel|\bcb\b|\bdb\b|\b[fs]s\b"),
    ("K/P/LS", r"kicker|punter|long snapper|snapper|\bpk\b|\bls\b|\bk/p\b"),
    ("RB/FB", r"running back|halfback|fullback|tailback|wingback|i-?back|h-?back|\brb\b|\bfb\b|\bhb\b|\bib\b|^back\b|\bback$"),
    ("WR/TE", r"receiver|split end|flanker|tight end|\bwr\b|\bte\b|^end\b"),
    ("OL", r"offensive (?:tackle|guard|line|lineman|linemen)|\btackle\b|\bguard\b|\bcenter\b|\bot\b|\bog\b|\bol\b|\bg\b|\bt\b|\bc\b"),
]
BASEBALL = [("P", r"pitcher|\brhp\b|\blhp\b"), ("C", r"catcher"), ("1B", r"first base|1b"), ("2B", r"second base|2b"), ("3B", r"third base|3b"),
            ("SS", r"shortstop"), ("OF", r"outfield|left field|center field|right field|fielder")]
BASKETBALL = [("G", r"guard"), ("F", r"forward"), ("C", r"\bcenter\b")]
# Old and short codes from Pro Football Archives and huskers.com ("E" end, "B" back, "WB" wingback, "MG" middle guard...). E is read as an
# offensive end (pass catcher); fix a two-way player in data/position-overrides.json.
ABBR = {"e": "WR/TE", "se": "WR/TE", "fl": "WR/TE", "b": "RB/FB", "wb": "RB/FB", "tb": "RB/FB", "hb": "RB/FB", "h": "RB/FB", "s": "DB", "mon": "DB", "k": "K/P/LS",
        "p": "K/P/LS", "mg": "DL", "re": "DL", "le": "DL", "rg": "OL", "lg": "OL", "rt": "OL", "lt": "OL", "slb": "LB", "wlb": "LB", "mlb": "LB", "olb": "LB",
        "ilb": "LB", "lb": "LB", "ng": "DL", "q": "QB", "rcb": "DB", "lcb": "DB", "rov": "DB", "will": "LB", "mike": "LB", "edge": "DL", "lre": "DL", "rre": "DL"}
RULES = {"football": FOOTBALL, "baseball": BASEBALL, "basketball": BASKETBALL}

def groups(text, sport):
    t = re.sub(r"\([^)]*\)", " ", text or "").lower()
    t = re.sub(r"return specialist|kick returner|punt returner|returner", " ", t)
    out = []
    # "Defensive tackle, tackle, end": split on separators so a defensive piece is not also read as offensive.
    for part in re.split(r"[,/;\n&]|\band\b|\bor\b", t):
        part = part.strip()
        if not part: continue
        if sport == "football" and part in ABBR:
            if ABBR[part] not in out: out.append(ABBR[part])
            continue
        for g, rx in RULES[sport]:
            if re.search(rx, part, re.I):
                if g not in out: out.append(g)
                break   # first rule that fits this piece (defensive rules come first)
    return out

def wiki_texts(w, sport):
    """Position lines Wikipedia's infobox gave (saved in players.json), best first, then the intro's first sentence."""
    if not w: return [], ""
    sec = w.get("sections") or {}
    rows = [r for v in sec.values() for r in v]
    t = [r[1] for r in rows if len(r) == 2 and r[0] == "Position"]
    lines = [r[0] for r in list(w.get("facts") or []) + rows if len(r) == 1]
    if sport == "baseball":
        first = next(iter(sec.items()), None)
        cand = []
        if first and not re.search(r"debut|statistics|teams|appearance", first[0], re.I) and first[1] and len(first[1][0]) == 1: cand.append(first[1][0][0])
        cand += [r[0] for r in (w.get("facts") or []) if len(r) == 1]
        t += [c for c in cand if c and not re.search(r"[:\d]", c) and len(c) < 60][:1]
    intro = ((w.get("intro") or "").split(". ")[0])
    return t, intro

def normname(n):
    n = re.sub(r"\b(jr|sr|ii|iii|iv)\b", " ", n.lower().replace(".", ""))
    return " ".join(re.sub(r"[^a-z ]", "", n).split())

HM = {}
HMI = {}   # (last name, first initial) -> [(season, position)]: rosters list legal first names (Douglas for Doug), so a nickname is matched by initial and years
def load_huskermax():
    for y, rows in ((load("data/huskermax-bio.json", {}) or {}).get("seasons", {})).items():
        for r in rows:
            if r[1]:
                HM.setdefault(normname(r[0]), []).append(r[1])
                w = normname(r[0]).split()
                if len(w) >= 2: HMI.setdefault((w[-1], w[0][0]), []).append((int(y), r[1]))

def main():
    load_huskermax()
    pl = load("data/players.json"); pfa = (load("data/pfa-bio.json") or {}).get("players", {}); hb = (load("data/huskers-bio.json") or {}).get("players", {})
    ov = {k: v for k, v in (load("data/position-overrides.json", {}) or {}).items() if not k.startswith("_")}
    cfg = load("config/site.json") or {}
    out, unknown = {}, []
    cardpos = {}; other = set()
    rosters = (load("data/roster-years.json", {}) or {}).get("players", {})
    notes = (load("data/college-notes.json", {}) or {}).get("players", {})
    for where, people in (cfg.get("cardPlayers") or {}).items():
        if where.startswith("_"): continue
        if where != "football":
            for x in people: other.add(x["name"])   # Royals/Lions card pages: not Husker Bios
            continue
        for x in people: cardpos[x["name"]] = x.get("position", "")
    for p in pl["players"] + pl.get("cardPlayers", []):
        slug, name = p["slug"], p["name"]; sport = p.get("sport") or "football"
        if sport not in ORDER or (name in other and name not in cardpos and slug not in ov): continue
        if slug in ov: g = ov[slug]; src = "override"
        else:
            w = p.get("wiki") or {}
            wt, intro = wiki_texts(w, sport)
            cands = [("players", p.get("position") or ""), ("config", cardpos.get(name, ""))] + [("wiki", x) for x in wt] \
                + [("pfa", (pfa.get(slug) or {}).get("Position", "")), ("huskers.com", (hb.get(slug) or {}).get("Position", ""))]
            g, src = [], ""
            coach = any(COACH.search(c[1] or "") for c in cands[:2]) or (sport != "football" and any(COACH.search(c[1]) for c in cands if c[0] == "wiki"))
            for s, text in cands:
                if text and not (COACH.search(text) and not groups(text, sport)):
                    g = groups(text, sport)
                    if g: src = s; break
            if not g and intro:
                m = re.search(r"\b(?:american football|basketball|baseball)?\s*(" + "|".join(["quarterback", "running back", "fullback", "halfback", "wide receiver", "tight end", "offensive (?:tackle|guard|lineman)", "defensive (?:end|tackle|lineman)", "linebacker", "cornerback", "safety", "kicker", "punter", "long snapper", "center", "guard", "tackle", "pitcher", "catcher", "first baseman", "second baseman", "third baseman", "shortstop", "outfielder", "point guard", "shooting guard", "small forward", "power forward", "forward"]) + r")", intro, re.I)
                if m: g = groups(m.group(1), sport); src = "intro" if g else ""
            if not g and sport == "football":
                # huskermax.com season rosters (saved by scripts/huskermax_bio.py): the position that player is listed at most often.
                hm = HM.get(normname(name))
                if not hm:
                    w = normname(name).split(); yrs = set()
                    for v in (p.get("letters") or {}).values(): yrs |= set(v)
                    yrs |= set(p.get("rosterYears") or []); yrs |= set(rosters.get(name) or [])
                    if p.get("finalYear"): yrs.add(p["finalYear"])
                    if len(w) >= 2 and yrs:
                        hm = [pos for y, pos in HMI.get((w[-1], w[0][0]), []) if any(abs(y - q) <= 1 for q in yrs)]
                if hm:
                    best = collections.Counter(hm).most_common(1)[0][0]
                    g = groups(best, sport); src = "huskermax" if g else ""
            if not g and sport == "football" and p.get("college"):
                # Last resort: the college stat tables in players.json. Only the clear cases: passing = QB, kicking = K/P/LS, receiving alone = WR/TE,
                # interceptions alone = DB. Mixed tables (rushing + receiving, tackles only) say too little and stay blank.
                cats = set()
                for yr in p["college"].values():
                    if isinstance(yr, dict): cats |= set(yr)
                cats -= {"kickReturns", "puntReturns", "fumbles", "scoring"}
                guess = {frozenset({"passing"}): "QB", frozenset({"passing", "receiving", "rushing"}): "QB", frozenset({"kicking"}): "K/P/LS",
                         frozenset({"receiving"}): "WR/TE", frozenset({"interceptions"}): "DB"}.get(frozenset(cats))
                if guess: g = [guess]; src = "stats"
            if re.search(r"\b(?:coach|manager)\b", intro, re.I) and not re.search(r"\bscout\b", intro, re.I): coach = True   # "is an American football coach"
            if coach and "CO" not in g: g = g + ["CO"]
            if coach: src = src or "coach"
            # Coaches who never played at Nebraska (no letter, roster year or hand-written Nebraska line) get CO only (Ian, 2026-12-12).
            if coach and not (p.get("letters") or name in rosters or (notes.get(name) or {}).get("nebraska")): g = ["CO"]; src = "coach"
        g = [x for x in ORDER[sport] if x in g]
        out[slug] = {"n": name, "s": sport, "g": g, "src": src}
        if not g: unknown.append((sport, name))
    # A two-sport player (Darin Erstad: baseball, and punter in football; Ian, 2026-12-12): "slug@sport" in the overrides adds a second entry for that sport.
    for k, g in ov.items():
        if "@" in k:
            slug, sp = k.split("@", 1)
            if slug in out and sp in ORDER: out[k] = {"n": out[slug]["n"], "s": sp, "g": [x for x in ORDER[sp] if x in g], "src": "override"}
    # Players the lists have but players.json does not are not here; the page reads only what is in this file.
    res = {"_help": "Position filter groups per player (scripts/build_positions.py; hand fixes in data/position-overrides.json). n = name, s = sport, g = groups, src = where the position text came from.",
           "order": ORDER, "players": out}
    if "--report" in sys.argv:
        c = collections.Counter((v["s"], "has" if v["g"] else "none") for v in out.values()); print(dict(c))
        for s in ORDER:
            d = collections.Counter(g for v in out.values() if v["s"] == s for g in v["g"]); print(s, dict(d))
        print("no position:", len(unknown))
        return
    with open(os.path.join(ROOT, "data/positions.json"), "w", encoding="utf-8") as f: json.dump(res, f, ensure_ascii=False, indent=1); f.write("\n")
    print("wrote data/positions.json:", len(out), "players,", len(unknown), "with no position")

if __name__ == "__main__": main()
