"""data/stat-bios.json: a short "By the Numbers" paragraph per Husker football player, written only from the
compiled stats (data/husker-research-stats.json). The biggest names are written by hand in
data/stat-bios-written.json. Shown on bio pages with Private Pages on, while Ian reviews it.
Ranks and team leads are among the players in that file, so they are never called school records.
    python3 scripts/build_stat_bios.py
"""
import json
import os
import re

from build_research_stats import load_research

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def load(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return json.load(f)


def num(v):
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        return 0.0


def fmt(x):
    return f"{int(x):,}" if x == int(x) else f"{x:,.1f}"


def ordinal(n):
    return f"{n}{'th' if 10 < n % 100 < 14 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def count(x, one, many=None):
    return f"{fmt(x)} {one if x == 1 else many or one + 's'}"


def join(a):
    return a[0] if len(a) == 1 else " and ".join(a) if len(a) == 2 else ", ".join(a[:-1]) + " and " + a[-1]


# (category, stat): words for one and many, and the least worth writing about in a season.
STATS = {
    ("passing", "YDS"): ("passing yard", None, 500), ("passing", "TD"): ("touchdown pass", "touchdown passes", 5),
    ("rushing", "YDS"): ("rushing yard", None, 200), ("rushing", "TD"): ("rushing touchdown", None, 4),
    ("receiving", "REC"): ("catch", "catches", 15), ("receiving", "YDS"): ("receiving yard", None, 200),
    ("receiving", "TD"): ("touchdown catch", "touchdown catches", 3),
    ("defensive", "TOT"): ("tackle", None, 30), ("defensive", "TFL"): ("tackle for loss", "tackles for loss", 5),
    ("defensive", "SACKS"): ("sack", None, 3), ("defensive", "PD"): ("pass breakup", None, 5),
    ("interceptions", "INT"): ("interception", None, 3),
    ("kicking", "FGM"): ("field goal", None, 5), ("kicking", "PTS"): ("kicking point", None, 30),
    ("punting", "YDS"): ("punting yard", None, 800),
    ("kickReturns", "YDS"): ("kickoff return yard", None, 200), ("puntReturns", "YDS"): ("punt return yard", None, 150),
}
PASS = [("passing", "YDS"), ("passing", "TD"), ("rushing", "YDS"), ("rushing", "TD")]
RUSH = [("rushing", "YDS"), ("rushing", "TD"), ("receiving", "REC"), ("receiving", "YDS")]
CATCH = [("receiving", "REC"), ("receiving", "YDS"), ("receiving", "TD"), ("rushing", "YDS")]
DEF = [("defensive", "TOT"), ("defensive", "TFL"), ("defensive", "SACKS"), ("interceptions", "INT"), ("defensive", "PD")]
KICK = [("kicking", "FGM"), ("kicking", "PTS"), ("punting", "YDS")]
RET = [("kickReturns", "YDS"), ("puntReturns", "YDS")]


def build():
    players = load_research()
    positions = load("data/positions.json")["players"]

    def val(season, k):
        return num(season.get(k[0], {}).get(k[1], 0))

    season = {k: {} for k in STATS}  # stat -> {(slug, year): value}
    for slug, p in players.items():
        for y, s in p["college"].items():
            for k in STATS:
                if val(s, k):
                    season[k][(slug, y)] = val(s, k)
    career = {k: {} for k in STATS}
    by_year = {k: {} for k in STATS}
    for k, d in season.items():
        for (slug, y), v in d.items():
            career[k][slug] = career[k].get(slug, 0) + v
            by_year[k].setdefault(y, []).append(v)

    def rank(values, v):
        return 1 + sum(x > v for x in values), sum(x == v for x in values) > 1

    out = {}
    for slug, p in players.items():
        years = sorted(p["college"])
        if int(years[-1]) - int(years[0]) > 6:  # two players sharing a name
            continue
        words = p["name"].split()
        if len(words) > 2 and re.fullmatch(r"(Jr|Sr|II|III|IV)\.?", words[-1]):
            words = words[:-1]
        last = words[-1]
        group = next(iter(positions.get(slug, {}).get("g", [])), "")
        lists = {"QB": [PASS], "RB/FB": [RUSH], "WR/TE": [CATCH], "DL": [DEF], "LB": [DEF], "DB": [DEF],
                 "K/P/LS": [KICK]}.get(group, [PASS, RUSH, CATCH, DEF, KICK]) + [RET]

        def score(y, keys):
            return sum(val(p["college"][y], k) / STATS[k][2] for k in keys if val(p["college"][y], k) >= STATS[k][2])

        best = max(((score(y, keys), -i, y, keys) for i, keys in enumerate(lists) for y in years),
                   key=lambda t: (t[0] > 0 and t[1] > -len(lists) + 1, t[0]))
        if not best[0]:
            continue
        _, _, year, keys = best
        s = p["college"][year]
        line = [count(val(s, k), *STATS[k][:2]) for k in keys if val(s, k) > 0]
        poss = last + ("\u2019" if last.endswith("s") else "\u2019s")
        pick = sum(map(ord, slug)) % 4   # varies the wording from player to player, the same on every run
        text = [[f"{year} was the season {last} made his mark in Lincoln, with {join(line)}.",
                 f"{poss} finest work at Nebraska came in {year}: {join(line)}.",
                 f"Husker fans got the best of {last} in {year}, when he delivered {join(line)}.",
                 f"In {year}, {last} gave Nebraska {join(line)}, the high point of his time as a Husker."][pick]]
        # Team leads that season: only where enough teammates have the stat recorded for "led" to mean something.
        led, shared = [], []
        for k in keys:
            v, team = val(s, k), by_year[k].get(year, [])
            if v >= STATS[k][2] and len(team) >= 5 and v >= max(team):
                (shared if team.count(v) > 1 else led).append(STATS[k][1] or STATS[k][0] + "s")
        if led or shared:
            bits = ([f"led Nebraska in {join(led)}"] if led else []) + ([f"shared the team lead in {join(shared)}"] if shared else [])
            opener = ["Nobody on the roster did more: he", "He set the pace for the Huskers: he", "That put him out front, as he", "When the season was over, he had"][pick]
            text.append(f"{opener} {' and '.join(bits)}.")
        # Best season mark among every season in the file.
        marks = []
        for k in keys:
            v = val(s, k)
            if v >= STATS[k][2]:
                n, tie = rank(season[k].values(), v)
                if n <= 10:
                    marks.append((n, tie, v, k))
        if marks:
            n, tie, v, k = min(marks, key=lambda m: m[0])
            most = "most" if n == 1 else f"{ordinal(n)}-most"
            text.append(f"The {count(v, *STATS[k][:2])} {'tie for' if tie else 'rank as'} the {most} in any season in the compiled Husker stats."
                        .replace("The 1 ", "The single "))
        if len(years) > 1:
            total = [(k, career[k].get(slug, 0)) for k in keys]
            total = [(k, v) for k, v in total if v > 0]
            if total:
                text.append(f"Across {len(years)} seasons on record, {last} totaled {join([count(v, *STATS[k][:2]) for k, v in total])}.")
                top = []
                for k, v in total:
                    n, tie = rank(career[k].values(), v)
                    if n <= 15 and v >= STATS[k][2]:
                        top.append((n, f"{'tied for ' if tie else ''}{ordinal(n)} in {STATS[k][1] or STATS[k][0] + 's'}"))
                if top:
                    text.append(f"Among Huskers in those stats, that career ranks {join([t for _, t in sorted(top)[:3]])}.")
        out[slug] = " ".join(text)
    return out


if __name__ == "__main__":
    bios = build()
    bios.update(load("data/stat-bios-written.json")["bios"])   # hand-written ones win
    with open(os.path.join(ROOT, "data", "stat-bios.json"), "w", encoding="utf-8") as f:
        json.dump(bios, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    print(len(bios), "bios")
    for s in ("quincy-enunwa", "stanley-jean-baptiste", "eric-crouch", "ndamukong-suh", "mike-rozier", "alex-henery", "johnny-rodgers"):
        print(f"- {s}: {bios.get(s)}")
