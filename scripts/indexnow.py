#!/usr/bin/env python3
"""IndexNow: tell Bing and other participating search engines which pages changed (https://www.indexnow.org).

  python3 scripts/indexnow.py plan <urls-file>   after the pages are built: hash every sitemap page, compare with
                                                 data/indexnow-state.json, save the new state, and write the changed
                                                 page addresses to <urls-file> (the first run lists every page)
  python3 scripts/indexnow.py ping <urls-file>   after the deploy: send those addresses to IndexNow

The key is the name of the one 32-character hex .txt file in the repo root (it must contain the same key; keys are public
by design). Dates (YYYY-MM-DD) are ignored when hashing, so a page whose only change is its "updated" date is not resent.
Only public sitemap pages are ever sent. Nothing here reads private data."""
import glob, hashlib, json, os, re, sys, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE = os.path.join(ROOT, "data", "indexnow-state.json")
DATE = re.compile(rb"\d{4}-\d{2}-\d{2}")

def site_url():
    return (json.load(open(os.path.join(ROOT, "config", "site.json"))).get("siteUrl") or "").rstrip("/") + "/"

def key():
    ks = [os.path.basename(p)[:-4] for p in glob.glob(os.path.join(ROOT, "*.txt")) if re.fullmatch(r"[0-9a-f]{32}\.txt", os.path.basename(p))]
    if len(ks) != 1: sys.exit(f"IndexNow: expected exactly one key file in the repo root, found {len(ks)}")
    k = ks[0]
    if open(os.path.join(ROOT, k + ".txt")).read().strip() != k: sys.exit("IndexNow: the key file does not contain its own name")
    return k

def page_file(base, url):
    rel = url[len(base):]
    if rel == "" or rel.endswith("/"): rel += "index.html"
    return os.path.join(ROOT, rel)

def plan(out):
    base = site_url()
    sm = open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8").read()
    urls = list(dict.fromkeys(re.findall(r"<loc>([^<]+)</loc>", sm)))
    urls = [u for u in urls if u.startswith(base)]
    old = json.load(open(STATE)) if os.path.exists(STATE) else {}
    new, changed = {}, []
    for u in urls:
        f = page_file(base, u)
        if not os.path.isfile(f): continue
        h = hashlib.sha1(DATE.sub(b"", open(f, "rb").read())).hexdigest()[:10]
        new[u[len(base):]] = h
        if old.get(u[len(base):]) != h: changed.append(u)
    # Pages that were sent before but left the sitemap (e.g. the plain nfl-huskers/ copies, which now point to their real
    # page; Ian, 2026-12-18) are sent once more, so Bing re-reads them and sees the redirect, then dropped from the state.
    gone = [base + r for r in old if r not in new and os.path.isfile(page_file(base, base + r))]
    changed += gone
    json.dump(new, open(STATE, "w"), indent=0, sort_keys=True)
    open(out, "w").write("\n".join(changed) + ("\n" if changed else ""))
    print(f"IndexNow plan: {len(new)} pages, {len(changed) - len(gone)} new or changed, {len(gone)} left the sitemap.")

def ping(path):
    urls = [l.strip() for l in open(path) if l.strip()] if os.path.exists(path) else []
    if not urls: print("IndexNow: nothing changed."); return
    base = site_url(); host = base.split("//")[1].rstrip("/"); k = key()
    wait_for_key(base, k)
    for i in range(0, len(urls), 10000):
        chunk = urls[i:i + 10000]
        body = json.dumps({"host": host, "key": k, "keyLocation": f"{base}{k}.txt", "urlList": chunk}).encode()
        for attempt in range(1, 6):
            req = urllib.request.Request("https://api.indexnow.org/indexnow", body, {"Content-Type": "application/json; charset=utf-8"})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    print(f"IndexNow: sent {len(chunk)} addresses, answer {r.status}"); break
            except urllib.error.HTTPError as e:
                print(f"IndexNow: attempt {attempt}, HTTP {e.code} {e.read()[:200]!r}")
                if e.code not in (403, 429, 500, 502, 503, 504) or attempt == 5: sys.exit(1)
                time.sleep(60 * attempt)

def wait_for_key(base, k):
    """The deploy can finish before the key file is served everywhere; IndexNow answers 403 until it can read it."""
    for _ in range(20):
        try:
            if urllib.request.urlopen(f"{base}{k}.txt", timeout=30).read().decode().strip() == k: return
        except Exception as e: print(f"IndexNow: key file not served yet ({e})")
        time.sleep(30)

if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("plan", "ping"): sys.exit(__doc__)
    (plan if sys.argv[1] == "plan" else ping)(sys.argv[2])
