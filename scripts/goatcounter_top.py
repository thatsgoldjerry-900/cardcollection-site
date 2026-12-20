#!/usr/bin/env python3
"""Save the most visited pages from GoatCounter to data/top-pages.json (counts only, no visitor data).

Needs the GOATCOUNTER_TOKEN secret (GoatCounter: Settings > API, permission "Read statistics"). Without it the
script says so and leaves the saved file alone. The site's Site Completeness page shows the file.
Usage: GOATCOUNTER_TOKEN=... python3 scripts/goatcounter_top.py [days]   (default 30)
"""
import datetime, json, os, sys, urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SITE = json.load(open(os.path.join(ROOT, "config/site.json")))
CODE = (SITE.get("analytics") or {}).get("goatcounter") or ""


MARKS = [("0s", 0), ("10s", 10), ("30s", 30), ("1m", 60), ("3m", 180), ("10m", 600)]
MID = [5, 20, 45, 120, 390, 900]  # assumed minutes-on-site (seconds) for a visit that stopped inside each band, used for the average estimate


def fetch(code, token, start, end):
    fmt = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"https://{code}.goatcounter.com/api/v0/stats/hits?start={fmt(start)}&end={fmt(end)}&limit=100"
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=60)).get("hits", [])


def visit_stats(hits):
    """Visit numbers from the site's own events: time-on-site/0s fires once per visit, 10s/30s/1m/3m/10m when a visit stays that long
    (active time), pages-per-visit/N when it reaches N pages. Counts only. Returns None when no visit was recorded."""
    ev = {h["path"]: h.get("count", 0) for h in hits if h.get("event")}
    views = sum(h.get("count", 0) for h in hits if not h.get("event"))
    v = ev.get("time-on-site/0s", 0)
    if not v: return None
    reach = [min(v, ev.get("time-on-site/" + m, 0)) for m, _ in MARKS[1:]]
    reach = [v] + reach
    for i in range(1, len(reach)): reach[i] = min(reach[i], reach[i - 1])
    bands = [reach[i] - (reach[i + 1] if i + 1 < len(reach) else 0) for i in range(len(reach))]
    avg = sum(b * m for b, m in zip(bands, MID)) / v
    return {"visits": v, "pageviews": views, "pagesPerVisit": round(views / v, 2), "bounce": round(100 * (v - reach[1]) / v, 1),
            "avgSeconds": round(avg), "stay": {m: reach[i] for i, (m, _) in enumerate(MARKS)},
            "pages": {n: ev.get("pages-per-visit/" + str(n), 0) for n in (2, 3, 5, 10)}}


def source_stats(hits, kind="source"):
    """Bounce by traffic source from the site's own events source/<name>/0s (visits) and source/<name>/10s (stayed 10 seconds)."""
    c = {}
    for h in hits:
        parts = h["path"].split("/")
        if h.get("event") and len(parts) == 3 and parts[0] == kind:
            c.setdefault(parts[1], {})[parts[2]] = h.get("count", 0)
    out = [{"source": k, "visits": v.get("0s", 0), "bounce": round(100 * (1 - min(v.get("10s", 0), v["0s"]) / v["0s"]), 1)} for k, v in c.items() if v.get("0s")]
    return sorted(out, key=lambda r: -r["visits"])


def main():
    token = os.environ.get("GOATCOUNTER_TOKEN", "")
    if not (token and CODE):
        print("goatcounter_top: no GOATCOUNTER_TOKEN or site code; top pages left as they were"); return
    days = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    end = datetime.datetime.now(datetime.timezone.utc); start = end - datetime.timedelta(days=days)
    fmt = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"https://{CODE}.goatcounter.com/api/v0/stats/hits?start={fmt(start)}&end={fmt(end)}&limit=100"
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        d = json.load(urllib.request.urlopen(req, timeout=60))
    except Exception as e:
        print("goatcounter_top: request failed (" + type(e).__name__ + " " + str(getattr(e, "code", "")) + " " + (e.read().decode("utf-8", "replace")[:200] if hasattr(e, "read") else str(e)) + "); top pages left as they were"); return
    day_stats = []
    for i in range(7, 0, -1):  # one call per day for the last 7 full days
        a = (end - datetime.timedelta(days=i)).replace(hour=0, minute=0, second=0, microsecond=0)
        try:
            vs = visit_stats(fetch(CODE, token, a, a + datetime.timedelta(days=1) - datetime.timedelta(seconds=1)))
        except Exception: vs = None
        if vs: day_stats.append(dict(vs, day=a.strftime("%Y-%m-%d")))
    pages = [{"path": h["path"], "title": (h.get("title") or "").strip(), "count": h.get("count", 0)} for h in d.get("hits", []) if not h.get("event")]
    pages.sort(key=lambda p: -p["count"])
    out = {"generated": end.strftime("%Y-%m-%d"), "days": days, "total": sum(p["count"] for p in pages), "pages": pages[:50], "visitStats": visit_stats(d.get("hits", [])), "sources": source_stats(d.get("hits", [])), "devices": source_stats(d.get("hits", []), "device"), "visitDays": day_stats}
    with open(os.path.join(ROOT, "data/top-pages.json"), "w", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, indent=1); f.write("\n")
    print("goatcounter_top: saved", len(out["pages"]), "pages,", out["total"], "views in", days, "days")


if __name__ == "__main__": main()
