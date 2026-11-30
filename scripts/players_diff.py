#!/usr/bin/env python3
"""Before/after report for the weekly player batch (.github/workflows/refresh-players.yml).

  python3 scripts/players_diff.py BEFORE.json AFTER.json OUT_DIR

Writes OUT_DIR/report.md (for the email) and OUT_DIR/report.json. Compares every player page by field and lists each
change as before -> after, trimmed to 160 characters. Counts and changed fields come first. The report is saved as a
run artifact and emailed only to Ian; it is never committed.
"""
import json, os, sys

def players(path):
    d = json.load(open(path, encoding="utf-8"))
    out = {}
    for key in ("players", "cardPlayers"):
        for p in d.get(key, []):
            if isinstance(p, dict) and p.get("slug"):
                out[f"{key}:{p['slug']}"] = p
    return out

def short(v, n=160):
    t = json.dumps(v, ensure_ascii=False) if not isinstance(v, str) else v
    return t if len(t) <= n else t[: n - 1] + "…"

before, after = players(sys.argv[1]), players(sys.argv[2])
out_dir = sys.argv[3]
os.makedirs(out_dir, exist_ok=True)
rows = []
for k in sorted(set(before) | set(after)):
    b, a = before.get(k), after.get(k)
    name = (a or b).get("name", k)
    if b is None or a is None:
        rows.append({"player": name, "status": "added" if b is None else "removed", "fields": []})
        continue
    fields = []
    for f in sorted(set(b) | set(a)):
        if f in ("checked",):
            continue
        if b.get(f) != a.get(f):
            fields.append({"field": f, "before": short(b.get(f)), "after": short(a.get(f))})
    if fields:
        rows.append({"player": name, "status": "changed", "fields": fields})

added = sum(r["status"] == "added" for r in rows)
removed = sum(r["status"] == "removed" for r in rows)
changed = sum(r["status"] == "changed" for r in rows)
lines = [f"# Player refresh report", "",
         f"Players checked: {len(after)}. Changed: {changed}. Added: {added}. Removed: {removed}.", ""]
for r in rows:
    lines.append(f"## {r['player']} ({r['status']})")
    for f in r["fields"]:
        lines.append(f"- **{f['field']}**: {f['before'] or '(none)'} → {f['after'] or '(none)'}")
    lines.append("")
if not rows:
    lines.append("No changes this week.")
open(os.path.join(out_dir, "report.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
json.dump({"checked": len(after), "changed": changed, "added": added, "removed": removed, "rows": rows},
          open(os.path.join(out_dir, "report.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"changed {changed}, added {added}, removed {removed}")
