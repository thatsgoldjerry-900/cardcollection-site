#!/usr/bin/env python3
"""Parse the University of Nebraska's career stat files into data/college-stats.json, the source for the college stat tables on
baseball and basketball bio pages. Only players already on the site (data/players.json) are kept. Each is matched by name and
checked against the letter years (data/letter-years.json) so a namesake is never used.

  python3 scripts/college_stats_from_files.py --baseball Nebraska_Baseball_Individual_Stats.pdf \
                                              --basketball Nebraska_Basketball_Individual_Stats.htm [--dry-run]

Sources (Ian's files, 2026-12-04): the huskers.com baseball "All-Time Player Statistics" PDF (rosters 1976-2024; two columns per page) and
the Nebraska basketball "Individual Career History" report (Apr 10, 2025). Needs pdfplumber (baseball only).

The counts in each season row are the file's own; every rate (AVG, SLG, FLD%, ERA, FG%, 3P%, FT%, MPG, RPG, PPG) is recalculated here from
those counts (rounded half up), as are basketball points (2 per field goal + 1 per three + 1 per free throw) and rebounds (offensive +
defensive), so a slip in the file's rate cannot get through. The Total row is calculated from the season rows and compared with the Total
row the file prints; every correction and difference is reported and saved in the player's "checks" (not shown on the site). Opponents'
batting average (B/AVG) needs at-bats against, which the files lack, so season values are the file's and the pitching Total is a dash. Seasons the file marks "*" (played at another school) are kept when the school can be named from Wikipedia's infobox (shown in a School column; Totals for Nebraska and for all schools); otherwise they are left out. A player with one season gets no Total row (it would repeat the season).
Batting tables (Ian, 2026-12-04) run Year G AB R H 2B 3B HR RBI SB CS BB K AVG SLG, then fielding PO A E FLD%; CS is attempts minus SB, OBP (and OPS = OBP + SLG) appears only for
players whose hand-checked card-back College table supplies it (the file has no hit-by-pitch or sacrifice flies), and a column is dropped when any season lacks it (see batting_layout).
A stat the file never recorded for a season (old basketball minutes, assists...) shows "–", and a Total is "–" when any season lacks it.

--dry-run prints the report and writes nothing. Without it, entries for the matched players are written (replacing their old entries);
other entries in data/college-stats.json are kept. Merged into data/players.json as "collegeStats" by scripts/build_college_stats.py --merge.
"""
import argparse, html, json, os, re, sys

sys.path.insert(0, os.path.dirname(__file__))
from build_players import norm  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "college-stats.json")
PLAYERS = os.path.join(ROOT, "data", "players.json")
LETTERS = os.path.join(ROOT, "data", "letter-years.json")
DASH = "–"

SRC = {
    "baseball": "University of Nebraska baseball, All-Time Player Statistics (huskers.com; players on a roster from 1976 to 2024)",
    "basketball": "University of Nebraska men's basketball, Individual Career History (huskers.com stat report of Apr 10, 2025)",
}
# The file lists a player under another form of his first name.
NAME_ALIAS = {"stu lantz": "stuart lantz"}
# Typos in the file, fixed from the file's own other numbers: (sport, slug, season, column) -> (printed value, correct value, why).
FIXES = {
    ("baseball", "cody-asche", "2010", "AB"): ("2-0", "209", "printed '2-0'; the file's Total AB (541) minus 2009 (124) and 2011 (208) is 209, and 65 H / .311 AVG = 209"),
}

POS = r"(?:PITCHER|CATCHER|INFIELDER|OUTFIELDER|FIRST BASEMAN|SECOND BASEMAN|THIRD BASEMAN|SHORTSTOP|DESIGNATED HITTER|UTILITY)"
POSLINE = re.compile(r"^(?P<name>[A-Z][A-Z .'’\-]+?)\s+(?P<pos>" + POS + r"(?:/" + POS + r")*)\s*•")
HIT = ["Year", "AVG", "SLG", "GP", "GS", "AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "SO", "SB-A", "PO", "A", "E", "FLD%"]
PIT = ["Year", "ERA", "W-L", "G", "GS", "CG", "SV", "IP", "H", "R", "ER", "BB", "SO", "HR", "B/AVG", "WP", "HBP", "BK"]
BKT = ["Year", "GP", "GS", "MIN", "MPG", "FG-FGA", "FG%", "3P-3PA", "3P%", "FT-FTA", "FT%", "Off-Def", "REB", "RPG", "PF-FO", "AST", "TO", "BLK", "STL", "PTS", "PPG"]


# ------------------------------------------------------------------ small helpers
def num(t):
    """An int/float from a printed cell, or None for '-' or blank."""
    t = (t or "").strip().replace(",", "")
    return None if t in ("", "-") else (float(t) if "." in t else int(t))


def pair(t):
    """'43-33' -> (43, 33); '62--' -> (62, None); '9--' -> (9, None)."""
    m = re.fullmatch(r"(-?\d+)-(-?\d+)?-?", t.strip())
    if not m: raise ValueError(t)
    return int(m[1]), (int(m[2]) if m[2] is not None else None)


def rnd(a, b, nd):
    """a / b rounded half up to nd decimals, from whole numbers (no float rounding), as a string like '0.262'."""
    q = (a * 10 ** nd * 2 + b) // (2 * b)
    s = str(q).rjust(nd + 1, "0")
    return s[:-nd] + "." + s[-nd:]


def pct(a, b):
    """A rate like .262 (1.000 for all); a dash when nothing was attempted."""
    if not b: return DASH
    s = rnd(a, b, 3)
    return s[1:] if s.startswith("0.") else s


def per(a, g):
    return DASH if not g else rnd(a, g, 1)


def ssum(vals):
    """Sum, or None when any season lacks the number."""
    return None if any(v is None for v in vals) else sum(vals)


def cell(v):
    return DASH if v is None else str(v)


def ip_thirds(t):
    w, _, f = t.partition(".")
    return int(w) * 3 + int(f or 0)


def ip_str(th):
    return f"{th // 3}.{th % 3}"


# ------------------------------------------------------------------ baseball PDF
def pdf_blocks(path):
    """Player blocks in reading order: {name, pos, tables: [{kind, rows: [[token, ...]]}]}. Each page is two columns; a column's
    words are grouped into lines by their vertical position and a row is that line's tokens (the printed columns never merge)."""
    import pdfplumber
    blocks, cur, tab = [], None, None
    with pdfplumber.open(path) as pdf:
        for pg in pdf.pages:
            for x0, x1 in ((0, 306), (306, 612)):
                lines = {}
                for w in pg.crop((x0, 0, x1, pg.height)).extract_words():
                    lines.setdefault(round(w["top"] / 3), []).append(w)
                for k in sorted(lines):
                    line = " ".join(w["text"] for w in sorted(lines[k], key=lambda w: w["x0"]))
                    m = POSLINE.match(line)
                    if m:
                        cur = {"name": m["name"].strip(), "pos": m["pos"], "tables": []}; blocks.append(cur); tab = None
                    elif re.match(r"^YEAR\b", line, re.I) and cur is not None:
                        tab = {"kind": "pitch" if re.search(r"\bERA\b", line, re.I) else "hit", "rows": []}; cur["tables"].append(tab)
                    elif tab is not None and re.match(r"^(\d{4}|TOTAL)\b", line):
                        tab["rows"].append(line.split())
    return blocks


def bb_row(tok, kind):
    """Cells of one baseball row in the site's column order (GP-GS and G-GS split into two columns)."""
    if kind == "hit":
        y, avg, gps, ab, r, h, d, t, hr, rbi, bb, so, sba, po, a, e, fld = tok
        gp, gs = pair(gps)
        gp, gs = str(gp), "-" if gs is None else str(gs)
        return [y, avg, "-", gp, gs, ab, r, h, d, t, hr, rbi, bb, so, sba, po, a, e, fld]
    y, era, wl, ggs, cg, sv, ip, h, r, er, bb, so, hr, bavg, wp, hbp, bk = tok
    g, gs = pair(ggs)
    g, gs = str(g), "-" if gs is None else str(gs)
    return [y, era, wl, g, gs, cg, sv, ip, h, r, er, bb, so, hr, bavg, wp, hbp, bk]


def build_baseball_table(block, tab, slug, issues):
    kind = tab["kind"]; head = HIT if kind == "hit" else PIT
    seasons, filed = [], None
    for tok in tab["rows"]:
        if len(tok) != 17: issues.append(f"{slug}: row has {len(tok)} cells: {' '.join(tok)}"); return None
        if tok[0] == "TOTAL": filed = tok; continue
        seasons.append(tok)
    # Typos fixed from the file's own other numbers
    for tok in seasons:
        for (sp, sl, yr, col), (bad, good, why) in FIXES.items():
            if sp == "baseball" and sl == slug and tok[0] == yr:
                i = {"AB": 3}[col]
                if tok[i] == bad: tok[i] = good; issues.append(f"{slug}: fixed {yr} {col}: {why}")
    rows = [bb_row(t, kind) for t in seasons]
    fl = bb_row(filed, kind) if filed else None
    h = {c: i for i, c in enumerate(head)}
    col = lambda c, f=num: [f(r[h[c]]) for r in rows]
    if kind == "hit":
        # Our own numbers: every rate is recalculated from the counts, so an error in the file's rate cannot get through.
        for r in rows:
            ab, hh, po, a_, e = (num(r[h[c]]) for c in ("AB", "H", "PO", "A", "E"))
            if None in (ab, hh): continue
            if hh > ab or hh < num(r[h["2B"]]) + num(r[h["3B"]]) + num(r[h["HR"]]): issues.append(f"{slug}: {r[0]} hits do not fit at-bats and extra-base hits: {r}")
            # Slugging: total bases (a single is 1, so H + 2B + 2 x 3B + 3 x HR) over at-bats; the files do not print it
            r[h["SLG"]] = pct(hh + num(r[h["2B"]]) + 2 * num(r[h["3B"]]) + 3 * num(r[h["HR"]]), ab)
            for c, new in (("AVG", pct(hh, ab)), ("FLD%", pct(po + a_, po + a_ + e))):
                if str(r[h[c]]) != new and not (new == DASH and r[h[c]] == "-"):
                    issues.append(f"{slug}: corrected: {r[0]} {c} printed {r[h[c]]}, recalculated {new}"); r[h[c]] = new
        tot = [DASH] * len(head); tot[0] = "Total"
        for c in ("GP", "AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "SO", "PO", "A", "E"): tot[h[c]] = cell(ssum(col(c)))
        gs = ssum(col("GS")); tot[h["GS"]] = cell(gs)
        tot[h["AVG"]] = pct(sum(col("H")), sum(col("AB")))
        tot[h["SLG"]] = pct(sum(col("H")) + sum(col("2B")) + 2 * sum(col("3B")) + 3 * sum(col("HR")), sum(col("AB")))
        sb = [pair(r[h["SB-A"]]) if re.match(r"^\d+-", r[h["SB-A"]]) else None for r in rows]
        sbn = ssum([s[0] if s else None for s in sb]); sba = ssum([s[1] if s else None for s in sb])
        tot[h["SB-A"]] = DASH if sbn is None else (f"{sbn}-{sba}" if sba is not None else str(sbn))
        po, a, e = (sum(col(c)) for c in ("PO", "A", "E"))
        tot[h["FLD%"]] = pct(po + a, po + a + e)
        for r in rows:  # a stolen-base cell the file prints as '9--' means attempts were not recorded
            sbc = r[h["SB-A"]]; m = re.fullmatch(r"(\d+)-+", sbc)
            if m: r[h["SB-A"]] = m[1]
    else:
        W = [pair(r[h["W-L"]]) for r in rows]
        th = [ip_thirds(r[h["IP"]]) for r in rows]
        tot = [DASH] * len(head); tot[0] = "Total"
        tot[h["W-L"]] = f"{sum(w for w, _ in W)}-{sum(l for _, l in W)}"
        tot[h["G"]] = cell(ssum(col("G"))); tot[h["GS"]] = cell(ssum(col("GS")))
        for c in ("CG", "SV", "H", "R", "ER", "BB", "SO", "HR", "WP", "HBP", "BK"): tot[h[c]] = cell(ssum(col(c)))
        tot[h["IP"]] = ip_str(sum(th))
        er = sum(col("ER"))
        tot[h["ERA"]] = rnd(er * 27, sum(th), 2) if sum(th) else DASH
        # Opponents' batting average needs at-bats against, which the file does not give, so no Total is shown.
        tot[h["B/AVG"]] = DASH
        # Each season's ERA is recalculated from its earned runs and innings (innings are thirds: 22.1 is 22 and 1/3).
        for r, t3 in zip(rows, th):
            er_ = num(r[h["ER"]])
            new = rnd(er_ * 27, t3, 2) if t3 and er_ is not None else DASH
            if str(r[h["ERA"]]) != new and not (new == DASH and r[h["ERA"]] in ("-", "INF")):
                issues.append(f"{slug}: corrected: {r[0]} ERA printed {r[h['ERA']]}, recalculated {new}"); r[h["ERA"]] = new
    # A season cell printed '-' (not recorded) shows as a dash
    out = [[(DASH if v == "-" else str(v)) for v in r] for r in rows]
    # Compare with the file's printed Total
    if fl is not None:
        for i, c in enumerate(head):
            fv = DASH if str(fl[i]) == "-" else str(fl[i])
            if c in ("Year", "B/AVG", "SLG") or tot[i] == fv: continue
            try:
                if abs(float(tot[i]) - float(fv)) <= 0.0011: continue  # a rounding step in AVG or ERA
            except ValueError: pass
            issues.append(f"{slug}: Total {c}: calculated {tot[i]}, file prints {fv}")
    if kind == "hit": head, out, tot = batting_layout(head, out, tot, slug, issues)
    # One season needs no Total row: it would repeat the season
    return {"title": "College batting" if kind == "hit" else "College pitching", "head": head, "rows": out + ([tot] if len(out) > 1 else [])}


def add3(a, b):
    """Two rates like .426 and .495 added as whole thousandths: '.921' (1.140 over one)."""
    n = int(round(float("0" + a) * 1000)) + int(round(float("0" + b) * 1000))
    return f"{n // 1000 or ''}.{n % 1000:03d}"


def card_obp(slug):
    """OBP per season (and Total) from the hand-checked College batting table in data/baseball-stats.json, or None."""
    f = os.path.join(ROOT, "data", "baseball-stats.json")
    for t in (json.load(open(f, encoding="utf-8")).get("players", {}).get(slug, {}).get("tables") or []):
        if t.get("level") != "College" or "OBP" not in t["head"]: continue
        hd = {c: i for i, c in enumerate(t["head"])}
        pick = lambda r: {c: r[hd[c]] for c in ("G", "AB", "H", "BB", "OBP") if c in hd}
        rows = {r[0]: pick(r) for r in t["rows"] if r[0].isdigit()}
        tot = next((pick(r) for r in t["rows"] if r[0].lower() == "total"), None)
        if all(len(v) == 5 for v in rows.values()): return {"rows": rows, "total": tot if tot and len(tot) == 5 else None}
    return None


def batting_layout(head, rows, tot, slug, issues):
    """Ian's batting layout (2026-12-04): G AB R H 2B 3B HR RBI SB CS BB K AVG OBP SLG, then fielding. SB and CS come from the file's
    SB-A (stolen bases - attempts; CS = attempts - SB, so a season printed '9--' has SB only). OBP needs hit-by-pitch and sacrifice flies,
    which the file does not have, so OBP is taken from the hand-checked College table in data/baseball-stats.json (season rows matched by year and
    checked against our G, AB, H and BB; Total OBP is that table's Total) and left out for everyone else. OPS is OBP + SLG, calculated here.
    A column is dropped when any season lacks it, and GS is not in the layout."""
    h = {c: i for i, c in enumerate(head)}
    def split(r):
        v = r[h["SB-A"]]; m = re.fullmatch(r"(\d+)(?:-(\d+))?", v)
        return (m[1], str(int(m[2]) - int(m[1])) if m[2] else DASH) if m else (DASH, DASH)
    new = ["Year", "G", "AB", "R", "H", "2B", "3B", "HR", "RBI", "SB", "CS", "BB", "K", "AVG", "OBP", "SLG", "OPS", "PO", "A", "E", "FLD%"]
    src = {"G": "GP", "K": "SO"}
    def mk(r):
        sb, cs = split(r)
        return [sb if c == "SB" else cs if c == "CS" else DASH if c in ("OBP", "OPS") else r[h[src.get(c, c)]] for c in new]
    nrows = [mk(r) for r in rows]
    ntot = mk(tot)
    obp = card_obp(slug)
    if obp:
        o, sl, ops, gi = new.index("OBP"), new.index("SLG"), new.index("OPS"), {c: new.index(c) for c in ("G", "AB", "H", "BB")}
        ok = all(r[0] in obp["rows"] and all(obp["rows"][r[0]][c] == r[gi[c]] for c in gi) for r in nrows)
        if not ok: issues.append(f"{slug}: OBP not added: the card-back College table's seasons or counts differ from the file's")
        else:
            for r in nrows: r[o] = obp["rows"][r[0]]["OBP"]; r[ops] = add3(r[o], r[sl])
            t = obp.get("total")
            if t and all(c is not None for c in t.values()) and t["G"] == ntot[gi["G"]] and t["AB"] == ntot[gi["AB"]] and t["H"] == ntot[gi["H"]]:
                ntot[o] = t["OBP"]; ntot[ops] = add3(ntot[o], ntot[sl])
            issues.append(f"{slug}: OBP is from the hand-checked card-back College table (no hit-by-pitch or sacrifice flies in the file); OPS = OBP + SLG")
    keep = [i for i, c in enumerate(new) if i == 0 or all(r[i] != DASH for r in nrows)]
    return [new[i] for i in keep], [[r[i] for i in keep] for r in nrows], [ntot[i] for i in keep]


# ------------------------------------------------------------------ basketball HTML
def basketball_blocks(path):
    raw = open(path, "rb").read().decode("cp1252", "replace")
    out = []
    for m in re.finditer(r'<a name="([^"]+)">([^<]*)</a>\s*</h3><pre>(.*?)</pre>', raw, re.S):
        anchor, label, body = m.groups()
        if anchor.endswith(".FCA"): continue
        rows = []
        for l in html.unescape(re.sub(r"<[^>]+>", "", body)).splitlines():
            if re.match(r"^(\d{4}-\d\d\*?|TOTAL|All\*?)\s", l): rows.append(l.split())
        out.append({"label": label.strip(), "rows": rows})
    return out


def flip(label):
    if "," in label:
        last, first = label.split(",", 1); return f"{first.strip()} {last.strip()}"
    return label


def other_school(p, season):
    """The school a '*' season (stats from a prior school) was played at, from the Wikipedia infobox "College" lines of the player
    (e.g. "Kansas (2012-2014)"): the one whose year range holds the whole season. None when no school or more than one fits."""
    rows = ((p.get("wiki") or {}).get("sections") or {}).get("Career information") or []
    start = int(season[:4]); end = start + 1
    hits = []
    for r in rows:
        if r[0] != "College": continue
        for line in r[1].split("\n"):
            m = re.match(r"^(.+?)\s*\((\d{4})(?:[–-](\d{4}))?\)$", line.strip())
            if m and m[1] != "Nebraska" and int(m[2]) <= start and end <= int(m[3] or m[2]): hits.append(m[1])
    return hits[0] if len(set(hits)) == 1 else None


def season_dict(t, slug, issues):
    gp, gs = pair(t[1]); mn, _ = t[2].split("/"); fg, fga = pair(t[3]); t3, t3a = pair(t[5]) if t[5] != "-" else (0, 0)
    ft, fta = pair(t[7]); off, de = pair(t[9]); pf, fo = pair(t[12]); pts = int(t[17].split("/")[0])
    # Our own numbers: points are 2 per field goal, 1 more per three, 1 per free throw; rebounds are offensive plus defensive
    # (before the two were split the file prints 0 and the total). Rates are recalculated from the counts wherever they are shown.
    if pts != 2 * fg + t3 + ft:
        issues.append(f"{slug}: corrected: {t[0]} points printed {pts}, recalculated {2 * fg + t3 + ft}"); pts = 2 * fg + t3 + ft
    reb = int(t[10])
    if off and off + de != reb:
        issues.append(f"{slug}: corrected: {t[0]} rebounds printed {reb}, recalculated {off + de}"); reb = off + de
    d = dict(y=t[0].rstrip("*"), gp=gp, gs=gs, mn=int(mn), fg=fg, fga=fga, t3=t3, t3a=t3a, ft=ft, fta=fta, off=off, de=de, reb=reb,
             pf=pf, fo=fo, ast=int(t[13]), to=int(t[14]), blk=int(t[15]), stl=int(t[16]), pts=pts)
    # Seasons before the stat crew tracked minutes, assists... print zeros; and rebounds before offense/defense were split print 0-total.
    d["tracked"] = not (d["mn"] == 0 and d["ast"] == d["to"] == d["blk"] == d["stl"] == 0)
    d["split"] = not (off == 0 and de == d["reb"])
    # Check the row's own printed averages against its numbers
    if t[2].split("/")[1] and gp and abs(int(mn) / gp - float(t[2].split("/")[1])) > 0.051 and d["mn"]:
        issues.append(f"{slug}: {t[0]} minutes average {t[2]} does not match {mn}/{gp}")
    if gp and abs(pts / gp - float(t[17].split("/")[1])) > 0.051: issues.append(f"{slug}: {t[0]} points average {t[17]} does not match")
    if fga and abs(fg / fga - float(t[4])) > 0.0006: issues.append(f"{slug}: {t[0]} FG% {t[4]} does not match {fg}/{fga}")
    return d


def bk_row(label, P, school=None, single=False):
    """One table row: a season (P has one dict) or a total (P has several)."""
    S = lambda k: sum(d[k] for d in P)
    allt = lambda k: all(d[k] for d in P)
    g = S("gp"); tr = allt("tracked")
    r = [label, str(g), str(S("gs")), str(S("mn")) if tr else DASH, per(S("mn"), g) if tr else DASH,
         f"{S('fg')}-{S('fga')}", pct(S("fg"), S("fga")), f"{S('t3')}-{S('t3a')}" if S("t3a") or S("t3") else DASH, pct(S("t3"), S("t3a")),
         f"{S('ft')}-{S('fta')}", pct(S("ft"), S("fta")),
         f"{S('off')}-{S('de')}" if allt("split") else DASH, str(S("reb")), per(S("reb"), g), f"{S('pf')}-{S('fo')}",
         *(str(S(k)) if tr else DASH for k in ("ast", "to", "blk", "stl")), str(S("pts")), per(S("pts"), g)]
    return r


def check_total(slug, name, P, filed, issues):
    S = lambda k: sum(d[k] for d in P)
    gp, gs = pair(filed[1]); fg, fga = pair(filed[3]); ft, fta = pair(filed[7]); mins = filed[2].split("/")
    checks = [("GP", S("gp"), gp), ("GS", S("gs"), gs), ("FG", S("fg"), fg), ("FGA", S("fga"), fga), ("FT", S("ft"), ft), ("FTA", S("fta"), fta),
              ("REB", S("reb"), int(filed[10])), ("PTS", S("pts"), int(filed[17].split("/")[0])), ("MIN", S("mn"), int(mins[0])),
              ("AST", S("ast"), int(filed[13])), ("TO", S("to"), int(filed[14])), ("BLK", S("blk"), int(filed[15])), ("STL", S("stl"), int(filed[16]))]
    for n, mine, theirs in checks:
        if mine != theirs: issues.append(f"{slug}: {name} {n}: calculated {mine}, file prints {theirs}")
    g = S("gp")
    if g and abs(S("pts") / g - float(filed[17].split("/")[1])) > 0.051: issues.append(f"{slug}: {name} PPG calculated {per(S('pts'), g)}, file prints {filed[17]}")
    if g and abs(S("reb") / g - float(filed[11])) > 0.051: issues.append(f"{slug}: {name} RPG calculated {per(S('reb'), g)}, file prints {filed[11]}")


def build_basketball_table(block, p, issues, report):
    """Nebraska seasons, plus any seasons at other schools (rows the file marks '*'). With other-school rows the table gets a School
    column tagging every row, and totals for Nebraska (when it has more than one season) and for all schools."""
    slug = p["slug"]
    neb, oth, filed, filed_all = [], [], None, None
    for tok in block["rows"]:
        if len(tok) != 18: issues.append(f"{slug}: row has {len(tok)} cells: {' '.join(tok)}"); return None
        if tok[0] == "TOTAL": filed = tok
        elif tok[0].startswith("All"): filed_all = tok
        elif tok[0].endswith("*"): oth.append(tok)
        else: neb.append(tok)
    if not neb: return None
    N = [season_dict(t, slug, issues) for t in neb]
    O = []
    for t in oth:
        d = season_dict(t, slug, issues); d["school"] = other_school(p, d["y"])
        if not d["school"]: report.append(f"{p['name']}: {d['y']} was at another school, but its name is not in Wikipedia's infobox, so that season is left out"); continue
        O.append(d)
    O.sort(key=lambda d: d["y"])
    rows, tag = [], bool(O)
    for d in O + N: rows.append(bk_row(d["y"], [d]) + [d.get("school", "Nebraska")])
    if filed: check_total(slug, "Total", N, filed, issues)
    if O and len(O) == len(oth) and filed_all: check_total(slug, "All-schools total", O + N, filed_all, issues)
    if tag:
        if len(N) > 1: rows.append(bk_row("Total (Nebraska)", N) + [""])
        rows.append(bk_row("Total (all schools)", O + N) + [""])
    elif len(N) > 1: rows.append(bk_row("Total", N) + [""])
    head = BKT + ["School"]
    # Move School next to Year, drop columns with nothing in any row (a stat the file never recorded for that player), and the School column when only Nebraska
    order = [0, len(BKT)] + list(range(1, len(BKT))) if tag else list(range(len(BKT)))
    keep = [i for i in order if (i == len(BKT) or any(r[i] != DASH for r in rows)) and (tag or i != len(BKT))]
    return {"title": "College basketball", "head": [head[i] for i in keep], "rows": [[r[i] for i in keep] for r in rows]}, \
           sorted({int(d["y"][:4]) + 1 for d in N})


# ------------------------------------------------------------------ match, build, write
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--baseball"); ap.add_argument("--basketball"); ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    if not (a.baseball or a.basketball): ap.error("give --baseball and/or --basketball")
    players = json.load(open(PLAYERS, encoding="utf-8"))["players"]
    issues, report, found = [], [], {}
    if a.baseball:
        idx = {}
        for b in pdf_blocks(a.baseball): idx.setdefault(norm(b["name"]), []).append(b)
        for p in (x for x in players if x.get("sport") == "baseball"):
            hits = idx.get(NAME_ALIAS.get(norm(p["name"]), norm(p["name"])), [])
            if not hits: report.append(f"no match in the baseball file: {p['name']}"); continue
            if len(hits) > 1: report.append(f"{p['name']}: {len(hits)} namesakes in the file, skipped"); continue
            b = hits[0]; tables = [t for t in (build_baseball_table(b, tab, p["slug"], issues) for tab in b["tables"]) if t]
            yrs = sorted({int(r[0]) for tab in b["tables"] for r in tab["rows"] if r[0].isdigit()})
            lett = (p.get("letters") or {}).get("baseball") or []
            if lett and not set(yrs) & set(lett): report.append(f"{p['name']}: file seasons {yrs} do not overlap letter years {lett}, skipped"); continue
            if set(lett) - set(yrs): report.append(f"{p['name']}: letter years {sorted(set(lett) - set(yrs))} have no season row in the file")
            if tables: found[p["slug"]] = {"sport": "baseball", "source": SRC["baseball"], "tables": tables}
    if a.basketball:
        idx = {}
        for b in basketball_blocks(a.basketball): idx.setdefault(norm(flip(b["label"])), []).append(b)
        for p in (x for x in players if x.get("sport") == "basketball"):
            hits = idx.get(NAME_ALIAS.get(norm(p["name"]), norm(p["name"])), [])
            if not hits: report.append(f"no match in the basketball file: {p['name']}"); continue
            if len(hits) > 1: report.append(f"{p['name']}: {len(hits)} namesakes in the file, skipped"); continue
            res = build_basketball_table(hits[0], p, issues, report)
            if not res: report.append(f"{p['name']}: no Nebraska season rows"); continue
            t, yrs = res
            lett = (p.get("letters") or {}).get("basketball") or []
            if lett and not set(yrs) & set(lett): report.append(f"{p['name']}: file seasons {yrs} do not overlap letter years {lett}, skipped"); continue
            if set(lett) ^ set(yrs): report.append(f"{p['name']}: letter years {lett} vs file seasons ending {yrs}")
            found[p["slug"]] = {"sport": "basketball", "source": SRC["basketball"], "tables": [t]}
    for slug, e in found.items():
        mine = [i[len(slug) + 2:] for i in issues if i.startswith(slug + ":")]
        if mine: e["checks"] = mine   # what the recalculation corrected or flagged, for review (not shown on the site)
    print(f"matched {len(found)} players")
    for r in report: print("note:", r)
    for i in issues: print("check:", i)
    if a.dry_run: return
    old = json.load(open(OUT, encoding="utf-8")).get("players", {}) if os.path.exists(OUT) else {}
    old.update(found)
    help_ = ("College stat tables for baseball and basketball bio pages, parsed from the University of Nebraska's career stat files by "
             "scripts/college_stats_from_files.py (the files' counts; every rate and the Total row recalculated by us, with corrections and "
             "differences from the file listed under each player's checks). A '–' is a stat the file never recorded. Merged into data/players.json as collegeStats "
             "by scripts/build_college_stats.py --merge. Hand fixes live in FIXES in the parser.")
    json.dump({"_help": help_, "players": dict(sorted(old.items()))}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
