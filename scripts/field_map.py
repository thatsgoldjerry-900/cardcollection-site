#!/usr/bin/env python3
"""Field map: for every player field, where it comes from, which script writes it, which files copy it, and which
assets/app.js lines read it. Read-only: it changes no data and prints no values (field names, counts and line numbers only).

    python3 scripts/field_map.py            # writes docs/FIELD-MAP.md and docs/field-map.json

How it works (a static scan, so check surprises by hand):
  * Fields = every key on a record in data/players.json ("players" and "cardPlayers"), plus the keys under "wiki".
  * Files each script reads or writes = the data/*.json paths named in it (constants like OUT/PLAYERS are resolved;
    a path passed to open(..., "w") counts as written).
  * Writers of a field = lines in the scripts that write players.json that assign, pop, carry over or build the field.
  * Readers = assets/app.js lines (the readable source; index.html loads the minified copy built from it), plus other
    scripts that read players.json.
Words that are also common names in app.js (name, list, source...) are flagged "ambiguous": their line numbers include
unrelated objects, so confirm those by hand.
"""
import glob, json, os, re, sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
PLAYERS = "data/players.json"
AMBIGUOUS = {"name", "list", "have", "notes", "position", "sport", "source", "checked", "college", "signed", "slug",
             "wiki", "title", "url", "intro", "facts", "sections", "card"}

# Where a field's value first comes from outside the repo. Curated (a script can't know it); everything else in this
# file is found by scanning. Keep in step with docs/AUTOMATION.md.
ORIGIN = {
    "name": "Ian's checklist (data/lists/husker-pros.json, built from his private spreadsheet)",
    "slug": "derived from name by build_players.py",
    "sport": "which checklist list the player is on",
    "list": "which checklist list the player is on",
    "finalYear": "Ian's checklist, 'Last Year' column",
    "have": "Ian's checklist, 'Autograph' column",
    "nflGames": "Ian's checklist, 'NFL Games Played' column",
    "notes": "Ian's checklist, 'Career Notes' column (private; the site filters what it shows)",
    "signed": "Ian's checklist, 'Signed' column",
    "wiki": "Wikipedia (CC BY-SA), off-field sentences filtered",
    "position": "Wikipedia infobox",
    "collegeTables": "Wikipedia college stats tables",
    "college": "CollegeFootballData season totals; gaps filled from box scores or the Nebraska record book PDF; Ian's compiled stats (data/husker-research-stats.json) win where they have a value",
    "collegeSource": "set by college_from_games.py / college_from_recordbook.py / build_research_stats.py",
    "checked": "date of the last refresh (build_players.py)",
    "letters": "University of Nebraska letter winners lists (via data/letter-years.json)",
    "rosterYears": "CollegeFootballData /roster (via data/roster-years.json)",
    "collegeNote": "Ian's hand-written lines (data/college-notes.json)",
    "baseballStats": "Ian's reading of card backs (data/baseball-stats.json)",
    "collegeStats": "University of Nebraska baseball and basketball career stat files (data/college-stats.json)",
    "proLast": "computed from Wikipedia team history, Ian's notes and data/team-years.json (scripts/pro_seasons.py)",
    "card": "marks a custom-card page (config/site.json cardPlayers)",
}


MERGES = {"letters": "data/letter-years.json", "rosterYears": "data/roster-years.json",
          "baseballStats": "data/baseball-stats.json", "collegeNote": "data/college-notes.json",
          "collegeStats": "data/college-stats.json"}


def read(path):
    return open(path, encoding="utf-8").read()


def data_files_in(src):
    """(read, written) sets of data/ json paths named in a script, resolving constants like OUT = os.path.join(ROOT,"data",...)."""
    consts = {}
    for m in re.finditer(r"^(\w+)\s*=\s*(?:os\.path\.join\(ROOT,\s*)?((?:\"[\w./-]+\"(?:,\s*)?)+)\)?\s*$", src, re.M):
        parts = re.findall(r"\"([\w./-]+)\"", m.group(2))
        path = "/".join(parts)
        if path.startswith("data/") and path.endswith(".json"): consts[m.group(1)] = path
    if re.search(r"from build_players import[^\n]*\bOUT\b", src): consts["OUT"] = "data/players.json"   # imported constant
    found = set(re.findall(r"data/[\w/.-]+\.json", src))
    for m in re.finditer(r"\"data\",\s*\"([\w.-]+)\"(?:,\s*\"([\w.-]+)\")?", src):
        found.add("data/" + "/".join(x for x in m.groups() if x))
    found |= set(consts.values())
    written = set()
    for m in re.finditer(r"open\(\s*([^,()]+(?:\([^)]*\))?)\s*,\s*[\"']w", src):
        arg = m.group(1).strip()
        if arg in consts: written.add(consts[arg])
        else:
            lit = re.findall(r"data/[\w/.-]+\.json", arg)
            if lit: written.add(lit[0])
            else:
                parts = re.findall(r"\"([\w./-]+)\"", arg)
                if parts and parts[0] == "data": written.add("/".join(parts))
    found = {f for f in found if not f.endswith("/") and "*" not in f}
    return found - written, written


def field_hits(lines, f):
    """Classify how each line touches field f in a writer script."""
    q = r"[\"']" + re.escape(f) + r"[\"']"
    out = []
    for i, ln in enumerate(lines, 1):
        if not re.search(q, ln): continue
        s = ln.strip()
        if re.search(r"\[\s*" + q + r"\s*\]\s*=(?!=)", ln): kind = "assigns"
        elif re.search(r"\.pop\(\s*" + q, ln): kind = "removes"
        elif re.search(r"\.setdefault\(\s*" + q, ln): kind = "assigns"
        elif re.search(r"for k in \(.*" + q, ln): kind = "carries over from the previous file"
        elif re.search(q + r"\s*:", ln): kind = "builds"
        elif re.search(r"\.get\(\s*" + q + r"|\[\s*" + q + r"\s*\]", ln): kind = "reads"
        else: kind = "mentions"
        out.append((i, kind))
    return out


def js_hits(lines, f):
    pats = [re.compile(r"(?<!\d)\.\s*" + re.escape(f) + r"\b(?!\s*\()"), re.compile(r"[\"']" + re.escape(f) + r"[\"']")]
    return [i for i, ln in enumerate(lines, 1) if any(p.search(ln) for p in pats)]


def main():
    d = json.load(open(PLAYERS, encoding="utf-8"))
    recs = [("players", p) for p in d["players"]] + [("cardPlayers", p) for p in d.get("cardPlayers", [])]
    cnt, cntw = Counter(), Counter()
    cnt_by = {"players": Counter(), "cardPlayers": Counter()}
    for grp, p in recs:
        for k, v in p.items():
            has = v not in (None, "", [], {})
            cnt[k] += has; cnt_by[grp][k] += has
            if k == "wiki" and isinstance(v, dict):
                for kk, vv in v.items(): cntw[kk] += vv not in (None, "", [], {})
    fields = sorted(cnt)

    scripts = sorted(x for x in glob.glob("scripts/*.py") if not x.endswith("field_map.py"))
    src = {s: read(s) for s in scripts}
    io = {s: data_files_in(t) for s, t in src.items()}
    writers_of_players = [s for s in scripts if PLAYERS in io[s][1]]
    app = read("assets/app.js").splitlines()

    # --- data files: who writes, who reads (scripts and app.js) ---
    files = {}
    for s in scripts:
        for f in io[s][0]: files.setdefault(f, {"writtenBy": [], "readByScripts": [], "readByAppJs": []})["readByScripts"].append(s)
        for f in io[s][1]: files.setdefault(f, {"writtenBy": [], "readByScripts": [], "readByAppJs": []})["writtenBy"].append(s)
    for i, ln in enumerate(app, 1):
        if "fetch(" not in ln: continue   # only real loads, not comments that name a file
        for f in re.findall(r"data/[\w/.${}-]+\.json", ln):
            files.setdefault(f, {"writtenBy": [], "readByScripts": [], "readByAppJs": []})["readByAppJs"].append(i)
    for wf in sorted(glob.glob(".github/workflows/*.yml")):
        for m in re.finditer(r"scripts/(\w+\.(?:py|js|sh))", read(wf)):
            pass
    wf_calls = {}
    for wf in sorted(glob.glob(".github/workflows/*.yml")):
        wf_calls[os.path.basename(wf)] = sorted(set(re.findall(r"scripts/(\w+\.(?:py|js|sh))", read(wf))))

    # --- per field ---
    rows = {}
    for f in fields:
        writers = []
        for s in writers_of_players:
            hits = field_hits(src[s].splitlines(), f)
            if hits:
                satellites = sorted(x for x in io[s][0] if x != PLAYERS and x.startswith("data/") and not x.startswith("data/lists/")
                                    and re.search(r"[\"']" + re.escape(f) + r"[\"']", src[s]))
                writers.append({"script": s, "touches": [{"line": i, "how": k} for i, k in hits]})
        # files a merge script copies the field FROM: the satellite files it reads, when it assigns the field
        # Satellite file each field is copied from (curated, then checked: the writer script must name the file and assign the field).
        copies_from = []
        if f in MERGES:
            sf = MERGES[f]
            ok = any((sf in io[w["script"]][0] or sf in io[w["script"]][1]) and any(t["how"] == "assigns" for t in w["touches"]) for w in writers)
            copies_from = [sf] if ok else [sf + " (NOT CONFIRMED: no writer assigns it)"]
        other_readers = []
        for s in scripts:
            if s in writers_of_players or PLAYERS not in io[s][0]: continue
            hits = [i for i, k in field_hits(src[s].splitlines(), f) if k in ("reads", "mentions")]
            if hits: other_readers.append({"script": s, "lines": hits})
        js = js_hits(app, f)
        rows[f] = {
            "records_with_value": cnt[f], "of": len(recs),
            "origin": ORIGIN.get(f, "not documented"),
            "satelliteFileCopiedFrom": copies_from,
            "writtenByScripts": writers,
            "readByOtherScripts": other_readers,
            "appJsLines": js, "appJsAmbiguous": f in AMBIGUOUS,
            "ownedBy": "(Ian chooses)",
        }
    wikif = {k: {"records_with_value": n} for k, n in sorted(cntw.items())}

    # --- overlaps the handoff names ---
    overlaps = [
        {"field": "letters", "copy": "data/players.json letters", "source": "data/letter-years.json", "merge": "scripts/build_letter_years.py"},
        {"field": "rosterYears", "copy": "data/players.json rosterYears", "source": "data/roster-years.json", "merge": "scripts/build_roster_years.py --merge"},
        {"field": "baseballStats", "copy": "data/players.json baseballStats", "source": "data/baseball-stats.json", "merge": "scripts/build_baseball_stats.py --merge"},
        {"field": "collegeStats", "copy": "data/players.json collegeStats", "source": "data/college-stats.json", "merge": "scripts/build_college_stats.py --merge"},
        {"field": "collegeNote", "copy": "data/players.json collegeNote", "source": "data/college-notes.json", "merge": "scripts/build_letter_years.py"},
        {"field": "pro team years", "copy": "data/players.json wiki sections (Teams / Career history)", "source": "data/team-years.json", "merge": "none: app.js reads both"},
        {"field": "team logos", "copy": "data/logos.json (era / clubs / site parts)", "source": "was three files; merged 2026-11-30", "merge": "scripts/logos_file.py (each builder writes its own part)"},
    ]

    out = {"generatedBy": "scripts/field_map.py", "note": "Static scan: field names, counts and line numbers only. No values.",
           "recordCounts": {"players": len(d["players"]), "cardPlayers": len(d.get("cardPlayers", []))},
           "scriptsThatWritePlayersJson": writers_of_players, "workflowScripts": wf_calls,
           "fields": rows, "wikiSubfields": wikif, "dataFiles": dict(sorted(files.items())), "overlaps": overlaps,
           "appJsNote": "index.html loads assets/app.min.js, built from assets/app.js by scripts/minify_assets.sh; line numbers are for app.js."}
    json.dump(out, open("docs/field-map.json", "w", encoding="utf-8"), indent=1, ensure_ascii=False)

    # --- markdown ---
    L = ["# Field map (generated by scripts/field_map.py: don't edit by hand)", "",
         f"data/players.json: {len(d['players'])} players, {len(d.get('cardPlayers', []))} custom-card bios. "
         "Counts are records with a non-empty value. Line numbers: scripts as listed, `app.js` = assets/app.js "
         "(the site loads the minified `app.min.js` built from it).", "",
         f"Scripts that write players.json: {', '.join(f'`{s}`' for s in writers_of_players)}.", "",
         "## Player fields", "",
         "| Field | Records | Origin | Copied from file | Written by (script:line how) | Read by other scripts | app.js lines |",
         "|---|---|---|---|---|---|---|"]
    for f, r in rows.items():
        w = "; ".join(f"`{x['script'].split('/')[-1]}`:" + ",".join(f"{t['line']} {t['how']}" for t in x["touches"][:4]) for x in r["writtenByScripts"]) or "none found"
        o = "; ".join(f"`{x['script'].split('/')[-1]}`:{','.join(map(str, x['lines'][:4]))}" for x in r["readByOtherScripts"]) or ""
        j = ",".join(map(str, r["appJsLines"][:12])) + (f" (+{len(r['appJsLines']) - 12} more)" if len(r["appJsLines"]) > 12 else "")
        j = (j or "none") + (" (ambiguous word)" if r["appJsAmbiguous"] and r["appJsLines"] else "")
        L.append(f"| `{f}` | {r['records_with_value']} | {r['origin']} | {', '.join('`' + x + '`' for x in r['satelliteFileCopiedFrom']) or ''} | {w} | {o} | {j} |")
    L += ["", "## Wikipedia sub-fields (under `wiki`)", "", "| Key | Records |", "|---|---|"] + [f"| `{k}` | {v['records_with_value']} |" for k, v in wikif.items()]
    L += ["", "## Overlaps the handoff names", "", "| Field | Copy in players.json | Source file | What merges it |", "|---|---|---|---|"]
    L += [f"| {o['field']} | {o['copy']} | {o['source']} | {o['merge']} |" for o in overlaps]
    L += ["", "## Data files: written by, read by", "", "| File | Written by | Read by scripts | app.js lines |", "|---|---|---|---|"]
    for f, v in sorted(files.items()):
        L.append(f"| `{f}` | {', '.join('`' + s.split('/')[-1] + '`' for s in v['writtenBy']) or '(committed by hand or not found)'} | "
                 f"{', '.join('`' + s.split('/')[-1] + '`' for s in v['readByScripts'])} | {','.join(map(str, v['readByAppJs'][:8])) or ''} |")
    L += ["", "## Workflow script calls", ""] + [f"- `{k}`: {', '.join(v)}" for k, v in wf_calls.items()]
    open("docs/FIELD-MAP.md", "w", encoding="utf-8").write("\n".join(L) + "\n")
    print(f"wrote docs/FIELD-MAP.md and docs/field-map.json: {len(rows)} player fields, {len(files)} data files")


if __name__ == "__main__":
    sys.exit(main())
