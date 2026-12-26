#!/usr/bin/env python3
"""Copy selected columns from private Excel masters (in Google Drive) into data/lists/*.json.

Runs in the GitHub Action with the service account key in the GOOGLE_SERVICE_ACCOUNT_JSON secret.
Only the columns listed in config/private-lists.json are written. Nothing from the masters is
printed to the log, because logs on a public repository are visible to anyone.

Local test without Google:  python3 scripts/build_lists.py --local path/to/master.xlsx
"""
import io, json, os, re, sys
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(ROOT, "config", "private-lists.json")
OUT_DIR = os.path.join(ROOT, "data", "lists")


def download(file_id, creds):
    import requests
    from google.auth.transport.requests import Request
    creds.refresh(Request())
    r = requests.get(f"https://www.googleapis.com/drive/v3/files/{file_id}",
                     params={"alt": "media", "supportsAllDrives": "true"},
                     headers={"Authorization": f"Bearer {creds.token}"}, timeout=120)
    if r.status_code in (403, 404):
        raise SystemExit(f"File {file_id}: no access (HTTP {r.status_code}). Is it shared (Viewer) with the service account?")
    r.raise_for_status()
    return r.content


def cell_text(v):
    if v is None: return ""
    if isinstance(v, float) and v.is_integer(): return str(int(v))
    if hasattr(v, "strftime"): return v.strftime("%Y-%m-%d")
    return str(v).strip()


def extract(xlsx_bytes, spec):
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), read_only=True, data_only=True)  # values, not formulas
    if spec["tab"] not in wb.sheetnames:
        raise SystemExit(f'List "{spec["name"]}": the master has no tab named "{spec["tab"]}".')
    rows = [[cell_text(v) for v in r] for r in wb[spec["tab"]].iter_rows(values_only=True)]
    hr = spec.get("headerRow", 1) - 1
    headers = rows[hr] if len(rows) > hr else []
    picks = []
    for name in spec["columns"]:
        if name not in headers:
            # Don't print the real titles: they would show up in the public log.
            raise SystemExit(f'List "{spec["name"]}": no column titled "{name}" on row {hr + 1} of tab "{spec["tab"]}".')
        picks.append(headers.index(name))
    out = []
    for r in rows[hr + 1:]:
        vals = [r[i] if i < len(r) else "" for i in picks]
        if any(vals): out.append(vals)
    return {"columns": spec["columns"], "rows": out}


# Private research in a player note never goes on the site: outreach (messaging someone, asking for an
# address), to-dos ("need to confirm") and "Source: …" credits. Removed sentence by sentence; the rest stays.
PRIVATE_NOTE = r"\b(messag(?:e|ed|ing)|reached out|reach out|mailing address|dm'?d|e-?mailed|wrote (?:to )?him|asked (?:him|his|her)|to see if (?:he|she|they) (?:knows?|has|have)|autograph requests?|(?:request(?:s|ed)?|ask(?:s|ed)?) (?:for )?(?:an? |his |her )?autographs?|mail(?:ed|ing) (?:him |her |them )?(?:an? |the )?(?:autograph|request|card|letter|envelope)|(?:sent|mailed) (?:him |her |them )?(?:an? |the )?(?:autograph )?(?:request|letter|envelope|cards?)|(?:his|her|their) [\w ]{0,20}address|(?:did not|didn't|hasn't|has not|never|no) (?:reply|replied|respond|responded|response)|\bttm\b|sase|need(?:s)? to confirm|to be confirmed|for checking|follow up|todo)\b"
TODO_NOTE = r"\b(?:(?:to|will|must|should) (?:verify|confirm)|(?:verify|confirm) (?:if|when|whether))\b"
def private_out(t):
    import re
    paras = []
    for p in re.split(r"\n\s*\n", t):
        p = re.sub(r"\s*(?:[-–—]\s*)?\bSource:[^\n]*", "", p)                       # "Source: …" to the end of the line
        sents = re.split(r"(?<=[.!?])\s+|(?<=[.!?][\"”’)])\s+", p.strip())
        # Open to-dos ("to verify...", "confirm when...") stay off the site, unless the sentence states a year: that is a finding ("Noted on the 1977 preseason depth charts, but I cannot ... confirm ...").
        todo = lambda x: re.search(TODO_NOTE, x, re.I) and not re.search(r"\b(?:19|20)\d{2}\b", x)
        p = " ".join(x for x in sents if x and not re.search(PRIVATE_NOTE, x, re.I) and not todo(x)).strip()
        if p: paras.append(p)
    return "\n\n".join(paras)


def slug_of(title):
    import re
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")


STRUCT = []   # structure of unpublished lists (titles, column headings, row counts), saved to data/lists-structure.json


def extract_side_by_side(xlsx_bytes, spec):
    """Several lists laid out side by side: list titles on titleRow, column titles on headerRow.
    Each list ends at its first blank row; a row with only a name is a subheading."""
    import re
    from datetime import date
    # Not read-only: hyperlinks are only available on a fully loaded workbook.
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True)
    if spec["tab"] not in wb.sheetnames:
        raise SystemExit(f'List "{spec["name"]}": the master has no tab named "{spec["tab"]}".')
    cells = list(wb[spec["tab"]].iter_rows())
    rows = [[cell_text(c.value) for c in r] for r in cells]
    def note_at(ri, ci):
        """The note (Excel comment) on a cell, without the author line or Excel's threaded-comment boilerplate."""
        if ci >= len(cells[ri]) or not cells[ri][ci].comment: return ""
        c = cells[ri][ci].comment
        t = (c.text or "").replace("\r", "")
        if "[Threaded comment]" in t:                 # newer Excel: the text follows "Comment:"
            t = t.split("Comment:", 1)[-1]
            t = re.sub(r"\n\s*Reply:.*", "", t, flags=re.S)
        author = (c.author or "").strip()
        if author and t.startswith(author + ":"): t = t[len(author) + 1:]
        t = re.sub(r"^[^\n:]{1,40}:\n", "", t)        # a leading "Name:" line Excel adds to notes
        # Web addresses in notes are left out (Ian's call); the note text around them stays.
        url = re.compile(r"(?:https?://|www\.)[^\s)\]>]+", re.I)
        out = []
        for line in t.split("\n"):
            if not url.search(line): out.append(line); continue
            l = url.sub("", line)
            l = re.sub(r"[(\[<]\s*[)\]>]", "", l)                 # "()" where the link was
            l = re.sub(r"\s+([.,;:!?])", r"\1", l).strip()
            l = re.sub(r"[\s:–—|-]+$", "", l)                      # "Source:" → "Source"
            if len(l.split()) <= 3 and not re.search(r"[.!?]$", l): continue   # only a label was left
            out.append(l)
        t = "\n".join(out)
        return private_out(re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", t)).strip())
    def link_at(ri, ci):
        """The web link on a cell (e.g. a player's name links to their stats page), if any."""
        if ci >= len(cells[ri]): return ""
        h = cells[ri][ci].hyperlink
        t = (h.target or "").strip() if h else ""
        return t if re.match(r"^https?://", t, re.I) else ""
    titles, headers = rows[spec["titleRow"] - 1], rows[spec["headerRow"] - 1]
    # Ian renamed "Last Year" to "Last Neb Year" (2026-12-04); everything downstream still reads "Last Year".
    alias = spec.get("columnAliases", {})
    headers = [alias.get(h, h) for h in headers]
    width = max(len(titles), len(headers))
    titles += [""] * (width - len(titles)); headers += [""] * (width - len(headers))
    starts = [i for i, t in enumerate(titles) if t]
    skip = set(spec.get("skipColumns", []))
    lists = []
    for k, s0 in enumerate(starts):
        end = starts[k + 1] if k + 1 < len(starts) else width
        cols = [i for i in range(s0, end) if headers[i] and headers[i] not in skip]
        if not cols: continue
        full = titles[s0]
        m = re.match(r"^(.*?)\s*\((.*)\)\s*$", full)
        title, sub = (m.group(1), m.group(2)) if m else (full, "")
        pr_state = {}
        groups, cur, links, notes, proballers, leagues = [], {"title": "", "rows": []}, {}, {}, {}, {}
        for ri in range(spec["headerRow"], len(rows)):
            r = rows[ri]
            vals = [r[i] if i < len(r) else "" for i in cols]
            if not vals[0]:
                if cur["rows"] or groups: break      # first blank row ends the list
                continue
            if not any(vals[1:]):                    # only a name: a subheading
                groups.append(cur); cur = {"title": vals[0], "rows": []}; continue
            # A league tag after the name, "Grant Simmons (ABA)" (Ian, 2026-12-18): the row keeps the plain name (so page
            # addresses and Wikipedia matching use it) and the list's "leagues" map keeps the tag.
            lm = re.match(r"^(.*?)\s*\(([A-Z]{2,5})\)\s*$", str(vals[0]))
            if lm: vals[0] = lm.group(1); leagues[vals[0]] = lm.group(2)
            cur["rows"].append(vals)
            if link_at(ri, cols[0]): links[vals[0]] = link_at(ri, cols[0])
            if note_at(ri, cols[0]): notes[vals[0]] = note_at(ri, cols[0])
            pr = spec.get("proballersRange")
            if pr and pr["list"] == slug_of(title) and int(pr["rows"].split(":")[0]) <= ri + 1 <= int(pr["rows"].split(":")[1]):
                ci = openpyxl.utils.column_index_from_string(pr["column"]) - 1
                if "formulas" not in pr_state: pr_state["formulas"] = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=False)[spec["tab"]]
                fcell = pr_state["formulas"].cell(row=ri + 1, column=ci + 1)
                srcs = [link_at(ri, ci), r[ci] if ci < len(r) else "", str(fcell.value or ""), (fcell.hyperlink.location or "") if fcell.hyperlink else ""]
                m = next((m for m in (re.search(r"proballers\.com/[^\s\"]*?/(?:player|joueur|jugador)/(\d+)", t, re.I) for t in srcs) if m), None)
                if m: proballers[vals[0]] = int(m.group(1))     # only the number is kept
                # Structure only (the log is public): which kind of cell held the link, never the address itself.
                print(f"ProBallers cell row {ri + 1}: hyperlink={'yes' if link_at(ri, ci) else 'no'} text={'yes' if (r[ci] if ci < len(r) else '') else 'no'} formula={'yes' if str(fcell.value or '').startswith('=') else 'no'} id={'yes' if m else 'no'}", file=sys.stderr)
        groups.append(cur)
        groups = [g for g in groups if g["rows"]]
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
        if spec.get("onlyLists") and slug not in spec["onlyLists"]:
            # Structure only (the log is public): which lists exist, their column titles and row counts. Never names or values.
            STRUCT.append({'slug': slug, 'startColumn': openpyxl.utils.get_column_letter(s0 + 1), 'columns': [headers[i] for i in cols], 'rows': sum(len(g['rows']) for g in groups)})
            print(f'Not published: list "{slug}" starts at column {openpyxl.utils.get_column_letter(s0 + 1)}, columns {[headers[i] for i in cols]}, {sum(len(g["rows"]) for g in groups)} rows.', file=sys.stderr)
            continue                                  # private list: never published
        skipg = set(spec.get("skipGroups", []))
        groups = [g for g in groups if g["title"] not in skipg]
        kept = {r[0] for g in groups for r in g["rows"]}
        notes.update({n: t for n, t in (spec.get("noteOverrides") or {}).items() if n in kept})
        lists.append({"slug": slug, "title": title, "subtitle": sub,
                      "columns": [headers[i] for i in cols], "groups": groups,
                      "links": {n: u for n, u in links.items() if n in kept},
                      **({"proballers": {n: i for n, i in proballers.items() if n in kept}} if proballers else {}),
                      **({"leagues": {n: t for n, t in leagues.items() if n in kept}} if leagues else {}),
                      # Notes on the player-name cells, only for lists approved in "notesLists".
                      **({"notes": {n: t for n, t in notes.items() if n in kept and n not in spec.get("hideNotes", [])}} if slug in spec.get("notesLists", []) else {})})
    return {"title": rows[0][0] if rows and rows[0] else spec["name"], "lists": lists}


def fmt_cell(c):
    """A cell's value the way Excel shows it, for the common cases: percentages and whole numbers."""
    v = c.value
    if v is None: return ""
    if isinstance(v, (int, float)) and "%" in (c.number_format or ""):
        places = len(c.number_format.split(".")[1].split("%")[0]) if "." in c.number_format else 0
        return f"{v * 100:.{places}f}%"
    if isinstance(v, (int, float)) and "," in (c.number_format or "") and float(v).is_integer(): return f"{int(v):,}"
    return cell_text(v)


def extract_ranges(xlsx_bytes, spec):
    """Small blocks of cells from one tab, e.g. a summary table at K2:L8. Only those cells are published."""
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True)
    ws = wb[spec["tab"]]
    out = {}
    for key, ref in spec["ranges"].items():
        rows = [[fmt_cell(c) for c in r] for r in ws[ref]]
        out[key] = [r for r in rows if any(r)]
    return {"tables": out}


def extract_rankings(xlsx_bytes, spec):
    """Per-player card counts from the Husker ranking tabs (Ian, 2026-12-05): name, total cards, chase cards, cards owned, chase %.
    Only those five columns are published, from the first row down until the names stop."""
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True)
    out = {}
    for sport, t in spec["tabs"].items():
        ws, rows, blank = wb[t["tab"]], [], 0
        r = t["firstRow"]
        while blank < 3 and r < t["firstRow"] + 2000:
            name = cell_text(ws[f'{t["name"]}{r}'].value).strip()
            r += 1
            if not name: blank += 1; continue
            blank = 0
            if re.match(r"(?i)^(totals?|grand total)\b", name): continue
            rows.append({"name": name, **{k: fmt_cell(ws[f'{t[k]}{r - 1}']) for k in ("total", "chase", "owned", "pct")}})
        out[sport] = rows
    return {"players": out}


def has_tab(xlsx_bytes, tab):
    return tab in openpyxl.load_workbook(io.BytesIO(xlsx_bytes), read_only=True).sheetnames


def main():
    cfg = json.load(open(CONFIG))
    lists = [l for l in cfg["lists"] if not (l.get("fileId") or "").startswith("PASTE_") and l.get("enabled", True)]
    local = sys.argv[2] if len(sys.argv) > 2 and sys.argv[1] == "--local" else None
    if not lists:
        print("No private lists configured yet; skipping."); return
    creds = None
    if not local:
        key = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
        if not key:
            print("GOOGLE_SERVICE_ACCOUNT_JSON is not set; skipping private lists."); return
        from google.oauth2 import service_account
        creds = service_account.Credentials.from_service_account_info(
            json.loads(key), scopes=["https://www.googleapis.com/auth/drive.readonly"])
    os.makedirs(OUT_DIR, exist_ok=True)
    cache = {}
    for spec in lists:
        if local:
            data = open(local, "rb").read()
        elif spec.get("fileIds"):
            # Several candidate files: use the first that has the tab. Only its position is logged.
            data = None
            for k, fid in enumerate(spec["fileIds"]):
                if fid not in cache: cache[fid] = download(fid, creds)
                if has_tab(cache[fid], spec["tab"]):
                    data = cache[fid]; print(f'List "{spec["name"]}": using candidate file {k + 1} of {len(spec["fileIds"])}.'); break
            if data is None:
                raise SystemExit(f'List "{spec["name"]}": none of its files has a tab named "{spec["tab"]}".')
        else:
            if spec["fileId"] not in cache: cache[spec["fileId"]] = download(spec["fileId"], creds)
            data = cache[spec["fileId"]]
        if not spec.get("columns") and spec.get("layout") not in ("side-by-side", "ranges", "rankings"):
            # Access check only: confirm the file opens. Report counts, never names or values.
            wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
            print(f'Access check "{spec["name"]}": opened OK, {len(wb.sheetnames)} tab(s). No columns chosen yet, nothing published.')
            continue
        result = (extract_side_by_side(data, spec) if spec.get("layout") == "side-by-side"
                  else extract_ranges(data, spec) if spec.get("layout") == "ranges"
                  else extract_rankings(data, spec) if spec.get("layout") == "rankings" else extract(data, spec))
        if STRUCT: json.dump(STRUCT, open(os.path.join(ROOT, "data", "lists-structure.json"), "w"), indent=1)
        path = os.path.join(OUT_DIR, spec["name"] + ".json")
        old = open(path).read() if os.path.exists(path) else None
        new = json.dumps(result, ensure_ascii=False, indent=0)
        if new != old:
            open(path, "w").write(new)
        if "players" in result:
            print(f'List "{spec["name"]}": ' + ", ".join(f"{k} {len(v)} players" for k, v in result["players"].items()) + ".")
        elif "tables" in result:
            print(f'List "{spec["name"]}": {len(result["tables"])} tables, {sum(len(t) for t in result["tables"].values())} rows.')
        elif "lists" in result:
            n = sum(len(g["rows"]) for l in result["lists"] for g in l["groups"])
            print(f'List "{spec["name"]}": {len(result["lists"])} lists, {n} rows.')
        else:
            print(f'List "{spec["name"]}": {len(result["rows"])} rows, {len(result["columns"])} columns.')


if __name__ == "__main__":
    main()
