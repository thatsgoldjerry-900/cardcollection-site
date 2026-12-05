#!/usr/bin/env python3
"""Nebraska's team seasons, for the "Nebraska seasons" box on player pages (Ian, 2026-12-05).

  python3 scripts/build_nebraska_seasons.py
      writes data/nebraska-seasons.json:
        football:   CollegeFootballData (api.collegefootballdata.com): each season's record and conference record (/records),
                    its bowl or playoff games (/games, postseason, only for seasons with one; bowl names and the conference
                    record and finish from Wikipedia's "List of Nebraska Cornhuskers football seasons") and the final AP rank when Nebraska
                    was in the final AP Top 25 (/rankings, postseason poll; only asked for winning seasons since 1936, the AP poll's start).
        basketball: CollegeBasketballData (api.collegebasketballdata.com), men's: each season's record (/stats/team/season),
                    its NCAA or NIT games (/games, postseason) and the final AP rank when in the Top 25 (/rankings).
        baseball:   Wikipedia's "List of Nebraska Cornhuskers baseball seasons" (CC BY-SA, credited on the page): overall and conference
                    record, conference finish, postseason and final rank (kept only when Top 25).
  python3 scripts/build_nebraska_seasons.py --wiki-only
      re-reads only the two Wikipedia lists and keeps the API data already in the file (the APIs have a monthly call quota:
      a full run makes about 110 football and 230 basketball calls).
      Team facts only (no player data), so the file is rebuilt whole each run. Needs CFBD_API_KEY / CBBD_API_KEY, or a proxy that adds them.
"""
import html, json, os, re, sys, time
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "nebraska-seasons.json")
PLAYERS = os.path.join(ROOT, "data", "players.json")
FB = "https://api.collegefootballdata.com"
BB = "https://api.collegebasketballdata.com"


def get(base, path, params, key):
    for attempt in range(8):
        r = requests.get(base + path, params=params, timeout=90,
                         headers={"Authorization": "Bearer " + os.environ.get(key, "proxy-injected")})
        if r.status_code == 429 or r.status_code >= 500:
            time.sleep(10 * (attempt + 1)); continue
        r.raise_for_status(); time.sleep(0.6)
        return r.json()
    raise SystemExit(f"{path} {params}: no answer")


def merge_wiki(fb):
    """Wikipedia's conference record and finish (they agree with each other; CFBD counts title games in conference play) and bowl names."""
    wk = football_wiki()
    for y, s in fb.items():
        w = wk.get(y, {})
        if "cw" in w and "conf" in s: s.update(cw=w["cw"], cl=w["cl"], ct=w["ct"])
        if w.get("finish") and "conf" in s: s["finish"] = w["finish"]
        # Bowls are the season's last games; CFBD also counts an earlier conference title game (e.g. 1996 Big 12 Championship) as postseason.
        post, bowls = s.get("post") or [], w.get("bowls", [])
        if post and bowls and len(bowls) <= len(post):
            extra = len(post) - len(bowls)
            for g in post[:extra]: g["name"] = f"{s.get('conf', 'Conference')} Championship"
            for g, n in zip(post[extra:], bowls): g["name"] = n
    return fb


def football():
    out = {}
    for rec in get(FB, "/records", {"team": "Nebraska"}, "CFBD_API_KEY"):
        y, t, c = rec["year"], rec["total"], rec["conferenceGames"]
        s = {"w": t["wins"], "l": t["losses"], "t": t["ties"]}
        if rec.get("conference") and c["games"]:
            s.update(conf=rec["conference"], cw=c["wins"], cl=c["losses"], ct=c["ties"])
        if rec["postseason"]["games"]:
            post = []
            for g in get(FB, "/games", {"year": y, "team": "Nebraska", "seasonType": "postseason"}, "CFBD_API_KEY"):
                home = g["homeTeam"] == "Nebraska"
                us, them = (g["homePoints"], g["awayPoints"]) if home else (g["awayPoints"], g["homePoints"])
                if us is None or them is None: continue
                note = (g.get("notes") or "").strip()
                post.append({"opp": g["awayTeam"] if home else g["homeTeam"], "us": us, "them": them,
                             **({"name": note} if re.search(r"bowl|playoff|championship|classic", note, re.I) else {})})
            if post: s["post"] = post
        if y >= 1936 and t["wins"] > t["losses"]:
            for w in get(FB, "/rankings", {"year": y, "seasonType": "postseason"}, "CFBD_API_KEY"):
                for p in w["polls"]:
                    if p["poll"] == "AP Top 25":
                        r = next((x["rank"] for x in p["ranks"] if x["school"] == "Nebraska"), None)
                        if r and r <= 25: s["ap"] = r
        out[str(y)] = s
    return merge_wiki(dict(sorted(out.items())))


def basketball(first, last):
    out = {}
    for season in range(first, last + 1):
        st = get(BB, "/stats/team/season", {"season": season, "team": "Nebraska"}, "CBBD_API_KEY")
        if not st: continue
        s = {"label": f"{season - 1}–{str(season)[-2:]}", "w": st[0]["wins"], "l": st[0]["losses"]}
        post = {}
        for g in get(BB, "/games", {"season": season, "team": "Nebraska", "seasonType": "postseason"}, "CBBD_API_KEY"):
            tour = g.get("tournament")
            if tour not in ("NCAA", "NIT") or g.get("homePoints") is None: continue
            home = g["homeTeam"] == "Nebraska"
            us, them = (g["homePoints"], g["awayPoints"]) if home else (g["awayPoints"], g["homePoints"])
            t = post.setdefault(tour, {"name": tour, "w": 0, "l": 0})
            t["w" if us > them else "l"] += 1
        if post: s["post"] = list(post.values())
        for r in get(BB, "/rankings", {"season": season, "team": "Nebraska"}, "CBBD_API_KEY"):
            if r["seasonType"] == "postseason" and r["pollType"] == "AP Top 25" and r.get("ranking") and r["ranking"] <= 25:
                s["ap"] = r["ranking"]
        out[str(season)] = s
    return out


WIKI = "https://en.wikipedia.org/w/api.php"


def wiki_rows(table):
    """Rows of a wikitable as lists of cell texts, with rowspan and colspan filled in."""
    out, carry = [], {}
    for tr in re.findall(r"<tr.*?</tr>", table, re.S):
        row, col = [], 0
        cells = re.findall(r"<(t[hd])([^>]*)>(.*?)</t[hd]>", tr, re.S)
        k = 0
        while k < len(cells) or col in carry:
            if col in carry:
                txt, left = carry[col]; row.append(txt)
                if left > 1: carry[col] = (txt, left - 1)
                else: del carry[col]
                col += 1; continue
            _, attrs, inner = cells[k]; k += 1
            inner = re.sub(r"<sup.*?</sup>", "", inner, flags=re.S)
            txt = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", inner))).strip()
            rs = int((re.search(r'rowspan="?(\d+)', attrs) or [0, 1])[1]); cs = int((re.search(r'colspan="?(\d+)', attrs) or [0, 1])[1])
            for c in range(cs):
                row.append(txt)
                if rs > 1: carry[col] = (txt, rs - 1)
                col += 1
        out.append(row)
    return out


def wiki_table(title):
    for attempt in range(5):
        r = requests.get(WIKI, params={"action": "parse", "page": title, "prop": "text", "format": "json", "formatversion": 2},
                         headers={"User-Agent": "card-site-builder/1.0"}, timeout=90)
        if r.ok and r.text.startswith("{"):
            time.sleep(2)
            page = r.json()["parse"]["text"]
            return max(re.findall(r'<table class="wikitable.*?</table>', page, re.S), key=len)
        time.sleep(10 * (attempt + 1))
    raise SystemExit(f"Wikipedia: {title}: no answer")


def football_wiki():
    """Bowl names and conference finish from Wikipedia's List of Nebraska Cornhuskers football seasons."""
    rows = wiki_rows(wiki_table("List of Nebraska Cornhuskers football seasons"))
    head = [h.lower() for h in rows[0]]
    iY, iC, iSt, iB = head.index("year"), head.index("conference"), head.index("standing"), next(i for i, h in enumerate(head) if h.startswith("bowl"))
    out = {}
    for row in rows[1:]:
        if len(row) <= iB or not re.match(r"^(?:18|19|20)\d{2}$", row[iY]): continue
        s = {}
        cr = re.match(r"^(\d+)[–-](\d+)(?:[–-](\d+))?", row[iC])
        if cr: s.update(cw=int(cr[1]), cl=int(cr[2]), ct=int(cr[3] or 0))
        if row[iSt] and row[iSt] not in ("—", "-") and cr: s["finish"] = row[iSt]
        names = [re.sub(r"\s*\(.*?\)", "", n).strip() for _, n in re.findall(r"(?:^|,\s*)([WLT])\s+([^,]+)", row[iB])]
        names = [n if re.search(r"bowl|classic|playoff|game|championship", n, re.I) else n + " Bowl" for n in names if n]
        if names: s["bowls"] = names
        out[row[iY]] = s
    return out


def baseball():
    rows = wiki_rows(wiki_table("List of Nebraska Cornhuskers baseball seasons"))
    head = [re.sub(r"\[.*?\]", "", h).strip().lower() for h in rows[0]]
    ix = lambda name: next(i for i, h in enumerate(head) if h.startswith(name))
    iS, iO, iC, iSt, iP, iR = ix("season"), ix("overall"), ix("conference"), ix("standing"), ix("postseason"), ix("final")
    out, conf = {}, ""
    for row in rows[1:]:
        if len(set(row)) == 1:   # a heading row such as "Big Eight Conference (1928–1996)"
            conf = re.sub(r"\s*\(.*$", "", row[0]).replace(" Conference", "").strip()
            continue
        m = re.match(r"^((?:18|19|20)\d{2})$", row[iS] if len(row) > iS else "")
        if not m or len(row) <= iR: continue
        rec = re.match(r"^(\d+)[–-](\d+)(?:[–-](\d+))?", row[iO])
        if not rec: continue
        s = {"w": int(rec[1]), "l": int(rec[2]), "t": int(rec[3] or 0)}
        cr = re.match(r"^(\d+)[–-](\d+)(?:[–-](\d+))?", row[iC])
        if cr and conf and not conf.startswith("Independent"):
            s.update(conf=conf, cw=int(cr[1]), cl=int(cr[2]), ct=int(cr[3] or 0))
            if row[iSt] and row[iSt] not in ("—", "-"): s["finish"] = row[iSt]
        if row[iP] and row[iP] not in ("—", "-"):
            s["postName"] = re.sub(r"^NCAA Division I\s+(?=College World Series)", "", row[iP]).replace("NCAA Division I ", "NCAA ")
        rk = re.match(r"^(\d+)$", row[iR])
        if rk and int(rk[1]) <= 25: s["ap"] = int(rk[1])
        out[m[1]] = s
    return out


def main():
    if "--wiki-only" in sys.argv:   # re-read the two Wikipedia lists only; keep the API data already in the file (saves API calls)
        data = json.load(open(OUT))
        data["baseball"] = baseball(); data["football"] = merge_wiki(data["football"])
        json.dump(data, open(OUT, "w"), indent=1, ensure_ascii=False)
        return print(f"updated {OUT} from Wikipedia")
    players = json.load(open(PLAYERS))["players"]
    bb_years = [int(m) for p in players if p["sport"] == "basketball" for m in re.findall(r"(?:19|20)\d{2}", str(p.get("finalYear", "")))]
    first = (min(bb_years) - 5) if bb_years else 1950
    data = {"_help": "Nebraska team seasons for the player pages' Nebraska seasons box. Built by scripts/build_nebraska_seasons.py from "
                     "CollegeFootballData (football) and CollegeBasketballData (men's basketball; keyed by the year the season ends) "
                     "and Wikipedia's List of Nebraska Cornhuskers baseball seasons (CC BY-SA). "
                     "Do not edit by hand: rerun the script.",
            "baseball": baseball(), "football": football(), "basketball": basketball(max(1950, first), time.gmtime().tm_year + (1 if time.gmtime().tm_mon >= 11 else 0))}
    json.dump(data, open(OUT, "w"), indent=1, ensure_ascii=False)
    print(f"wrote {OUT}: {len(data['football'])} football, {len(data['basketball'])} basketball and {len(data['baseball'])} baseball seasons")


if __name__ == "__main__":
    main()
