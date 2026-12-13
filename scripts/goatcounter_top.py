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
    pages = [{"path": h["path"], "title": (h.get("title") or "").strip(), "count": h.get("count", 0)} for h in d.get("hits", []) if not h.get("event")]
    pages.sort(key=lambda p: -p["count"])
    out = {"generated": end.strftime("%Y-%m-%d"), "days": days, "total": sum(p["count"] for p in pages), "pages": pages[:50]}
    with open(os.path.join(ROOT, "data/top-pages.json"), "w", encoding="utf-8") as f: json.dump(out, f, ensure_ascii=False, indent=1); f.write("\n")
    print("goatcounter_top: saved", len(out["pages"]), "pages,", out["total"], "views in", days, "days")


if __name__ == "__main__": main()
