"""data/stat-bios.json: a short "By the Numbers" paragraph per Husker football player, written only from the
compiled stats (data/husker-research-stats.json). The biggest names are written by hand in
data/stat-bios-written.json. Shown on bio pages with Private Pages on, while Ian reviews it.
Ranks and team leads are among the players in that file, so they are never called school records.
    python3 scripts/build_stat_bios.py
"""
import hashlib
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


# Wording for the generated write-ups. Openers: a star season, a solid one, a small role. Every line states only
# what the stats and the team's record show.
OPEN = {
    "pass": ["When Nebraska put the ball in {p} hands in {y}, good things happened: {s}.",
             "{y} was {p} show, and the numbers still jump off the page: {s}.",
             "{n} ran the Husker offense with real punch in {y}, piling up {s}.",
             "Defenses had to account for {n} on every snap in {y}, when he put together {s}."],
    "run": ["Give {n} a crease in {y} and he was gone. He churned out {s}.",
            "{y} was the year {n} became a problem for every defense on the schedule, with {s}.",
            "{n} ran like a man with somewhere to be in {y}: {s}.",
            "The Huskers kept feeding {n} in {y}, and he kept delivering, to the tune of {s}."],
    "catch": ["Throw it anywhere near {n} in {y} and something good was coming: {s}.",
              "{n} was a weapon in {y}, stretching defenses on the way to {s}.",
              "{y} put {n} squarely on the scouting report, thanks to {s}.",
              "When the Huskers needed a play through the air in {y}, {n} answered with {s}."],
    "def": ["{n} was a menace in {y}, showing up all over the field with {s}.",
            "Offenses could not get away from {n} in {y}: {s}.",
            "If there was a play to be made in {y}, {n} was usually near it, finishing with {s}.",
            "The Blackshirts had a difference maker in {n} in {y}, and {s} tell the story."],
    "kick": ["{n} gave Nebraska a leg it could count on in {y}: {s}.",
             "Field position and points ran through {p} foot in {y}, with {s}.",
             "{y} showed what a weapon the kicking game could be with {n} in it: {s}.",
             "Every swing of {p} leg mattered in {y}, and he produced {s}."],
    "ret": ["Kicking to {n} in {y} was a gamble, and he made teams pay with {s}.",
            "{n} was electric with a return to run in {y}: {s}.",
            "Crowds leaned forward when {n} dropped back for a kick in {y}, and {s} show why.",
            "{n} flipped the field for Nebraska in {y}, racking up {s}."],
}
SOLID = {
    "pass": ["{n} took hold of the offense in {y} and produced {s}.",
             "In {y}, {n} gave the Huskers a steady hand at the controls, with {s}.",
             "{y} was {p} turn to drive the offense, and he delivered {s}."],
    "run": ["{n} did the tough running Nebraska is known for in {y}, adding up to {s}.",
            "In {y}, {n} earned his carries and made them count: {s}.",
            "{p} legs gave the offense a lift in {y}, good for {s}."],
    "catch": ["{n} became a trusted target in {y}, coming through with {s}.",
              "In {y}, {n} gave Husker passers somewhere to go, with {s}.",
              "{y} was a breakout stretch for {n}, who hauled in {s}."],
    "def": ["{n} brought the Blackshirt edge in {y}, turning in {s}.",
            "In {y}, {n} did real work for the Husker defense: {s}.",
            "Opposing offenses got to know {n} in {y}, when he posted {s}."],
    "kick": ["{n} handled the kicking duties with purpose in {y}: {s}.",
             "In {y}, Nebraska leaned on {p} foot for {s}.",
             "{y} found {n} doing the quiet work that wins games, with {s}."],
    "ret": ["{n} gave the return game some juice in {y}, with {s}.",
            "In {y}, {n} helped win the field position battle, adding {s}.",
            "{p} returns gave Nebraska a spark in {y}: {s}."],
}
ROLE = ["{n} carved out his place in Lincoln in {y}, chipping in {s}.",
        "{p} mark on the Nebraska stat sheet came in {y}: {s}.",
        "In {y}, {n} got his chance in scarlet and cream and put up {s}.",
        "Big programs are built on players like {n}, who contributed {s} in {y}.",
        "{n} did his part for the Huskers in {y}, adding {s}.",
        "Look through the {y} numbers and you will find {n} pitching in with {s}."]
LEAD = ["Nobody on the roster did more: he {x}.", "He set the pace for the Huskers, as he {x}.",
        "That put him out front: he {x}.", "When the season was over, he had {x}.", "No teammate topped him, and he {x}."]
MARK = ["That is big-time company: {c} {v} the {m} in any season in the compiled Husker stats.",
        "Few Huskers have matched it, as {c} {v} the {m} in any season in the compiled Husker stats.",
        "Put it in perspective: {c} {v} the {m} in any season in the compiled Husker stats."]
MARK_TOP = ["Nobody in the compiled Husker stats has done better: {c} {v} the {m} in any season.",
            "That is the standard, too: {c} {v} the {m} in any season in the compiled Husker stats."]
CAREER = ["Across {k} seasons on record, {n} stacked up {t}.", "The full body of work runs {k} seasons and {t}.",
          "Add up his {k} seasons on record and you get {t}.", "He kept at it over {k} seasons on record, finishing with {t}."]
CAREER_RANK = ["That career places him {r} among Huskers in the compiled stats.",
               "In the long line of Huskers in the compiled stats, he sits {r}.",
               "His name holds up over time: {r} among Huskers in the compiled stats."]
TITLES = {"1970", "1971", "1994", "1995", "1997"}


def team_line(year, r, pick):
    """One sentence on the team's season, from data/nebraska-seasons.json."""
    w, l, t = r["w"], r["l"], r.get("t", 0)
    record = f"{w}-{l}" + (f"-{t}" if t else "")
    bowl = next((g for g in r.get("post", []) if g.get("name", "").endswith("Bowl") and g["us"] > g["them"]), None)
    end = f", capped by {'an' if bowl['name'][0] in 'AEIOU' else 'a'} {bowl['name']} win over {bowl['opp']}" if bowl else ""
    finish, conf = r.get("finish", ""), r.get("conf", "")
    crown = (f" and won the {conf}" if finish == "1st" else f" and shared the {conf} title" if finish == "T–1st" else "")
    if year in TITLES:
        perfect = "" if l or t else ", without a loss or a tie"
        lines = [f"And what a team to do it for: the {year} Huskers went {record} and won the national championship.",
                 f"It was part of a national championship season, a {record} run that Nebraska fans still talk about.",
                 f"The timing was perfect, because the {year} Huskers finished {record} as national champions.",
                 f"That was a title year in Lincoln, with a {record} record{end}.",
                 f"He did it on a national championship team, one that went {record}{perfect}.",
                 f"By season's end the Huskers were {record} and on top of college football.",
                 f"Few players get to be part of a season like {year}: {record} and a national title.",
                 f"The {year} team needs no introduction in Nebraska: {record}, national champions.",
                 f"All of it fed into a {record} season that brought a national championship home to Lincoln.",
                 f"Those Huskers went {record}{crown} on the way to the national title."]
        if bowl:
            lines += [f"The season ended with {'an' if bowl['name'][0] in 'AEIOU' else 'a'} {bowl['name']} win over {bowl['opp']} and a national championship.",
                      f"Nebraska closed that {record} season by beating {bowl['opp']} in the {bowl['name']} and claiming the national title."]
        return pick(lines, "title")
    if w >= 9:
        return pick([f"It helped power a {record} season{end}.", f"The Huskers went {record} that year{crown}{end}.",
                     f"That team won {w} games, finishing {record}{end}."], "team")
    if w > l:
        return pick([f"Nebraska finished that season {record}{end}.", f"The Huskers came out on the winning side that year at {record}{end}."], "team")
    return pick([f"The team went {record} that season.", f"That came during a {record} season."], "team")


def build():
    players = load_research()
    positions = load("data/positions.json")["players"]
    seasons = load("data/nebraska-seasons.json")["football"]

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

        def pick(options, salt):   # varies the wording from player to player, the same on every run
            return options[int(hashlib.md5(f"{slug}:{salt}".encode()).hexdigest(), 16) % len(options)]

        # Team leads that season: only where enough teammates have the stat recorded for "led" to mean something.
        led, shared = [], []
        for k in keys:
            v, team = val(s, k), by_year[k].get(year, [])
            if v >= STATS[k][2] and len(team) >= 5 and v >= max(team):
                (shared if team.count(v) > 1 else led).append(STATS[k][1] or STATS[k][0] + "s")
        # Best season mark among every season in the file.
        marks = []
        for k in keys:
            v = val(s, k)
            if v >= STATS[k][2]:
                n, tie = rank(season[k].values(), v)
                if n <= 10:
                    marks.append((n, tie, v, k))
        tier = 0 if marks or len(led) > 1 else 1 if led or shared or score(year, keys) >= 2 else 2
        kind = {id(PASS): "pass", id(RUSH): "run", id(CATCH): "catch", id(DEF): "def", id(KICK): "kick", id(RET): "ret"}[id(keys)]
        stats = join(line)
        openers = [OPEN[kind], SOLID[kind], ROLE][tier]
        text = [pick(openers, "open").format(y=year, n=last, p=poss, s=stats)]
        if led or shared:
            bits = ([f"led Nebraska in {join(led)}"] if led else []) + ([f"shared the team lead in {join(shared)}"] if shared else [])
            text.append(pick(LEAD, "lead").format(x=" and ".join(bits)))
        rec = seasons.get(year)
        if rec and int(year) < 2026:
            text.append(team_line(year, rec, pick))
        if marks:
            n, tie, v, k = min(marks, key=lambda m: m[0])
            most = "most" if n == 1 else f"{ordinal(n)}-most"
            what = count(v, *STATS[k][:2])
            verb = ("ties for" if v == 1 else "tie for") if tie else ("stands as" if v == 1 else "stand as")
            form = pick(MARK_TOP if n == 1 else MARK, "mark")
            text.append(form.format(c=what, v=verb, m=most))
        if len(years) > 1:
            total = [(k, career[k].get(slug, 0)) for k in keys]
            total = [(k, v) for k, v in total if v > 0]
            if total and (len(total) > 1 or total[0][1] > val(s, total[0][0])):
                text.append(pick(CAREER, "career").format(
                    k=len(years), n=last, p=poss, t=join([count(v, *STATS[k][:2]) for k, v in total])))
                top = []
                for k, v in total:
                    n, tie = rank(career[k].values(), v)
                    if n <= 15 and v >= STATS[k][2]:
                        top.append((n, f"{'tied for ' if tie else ''}{ordinal(n)} in {STATS[k][1] or STATS[k][0] + 's'}"))
                if top:
                    text.append(pick(CAREER_RANK, "rank").format(r=join([t for _, t in sorted(top)[:3]])))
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
