#!/usr/bin/env python3
"""Saves the Nebraska football rosters from huskermax.com (one page per season, 1890 on): name, position, height,
weight, class, hometown. Writes data/huskermax-bio.json {"seasons": {year: [[name, pos, ht, wt, yr, city, state, school], ...]}}.
One page per second; seasons already saved are skipped (pass --all to redo). Used by scripts/build_positions.py only where
nothing else gives a position."""
import json, re, ssl, sys, time, urllib.request, html, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
ctx = ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt')
out = ROOT/'data/huskermax-bio.json'
cur = json.load(open(out)) if out.exists() and '--all' not in sys.argv else {"_help": "Nebraska football rosters from huskermax.com, one list per season: [name, position, height, weight, class, city, state, school]. Saved by scripts/huskermax_bio.py; scripts/build_positions.py reads it for players with no other position.", "seasons": {}}
def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'card-site-bio-check'}), context=ctx, timeout=40).read().decode('utf-8', 'replace')
def clean(c): return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', c))).strip()
def name(s):
    # Cells read "Last FirstFirst Last" (older seasons), "LastFirst Last", "Last, FirstFirst Last", "WrightJJavin Wright" or "017First Last": keep the real name.
    s = re.sub(r'^\d+', '', s).strip()
    for i in range(3, len(s) - 2):
        a, b = s[:i].split(), s[i:].split()
        if a and b and a[::-1] == b: return s[i:]
    m = re.match(r'^([^,]+),\s*(.+)$', s)
    if m:
        r = m.group(2)
        for i in range(1, len(r)):
            if r[i:].startswith(r[:i] + ' '): return r[i:]
        return r + ' ' + m.group(1)
    for i in range(2, len(s) - 2):
        rest = s[i:]
        if s[:i].isalpha() and rest.endswith(' ' + s[:i]) or re.search(r' ' + re.escape(s[:i]) + r' (?:Jr\.|Sr\.|II|III|IV)$', rest):
            rest = re.sub(r'^(?:Jr\.|Sr\.|III|II|IV)(?=[A-Z])', '', rest)
            if len(rest) > 2 and rest[0] == rest[1] and rest[0].isupper() and rest[2].islower(): rest = rest[1:]
            return rest
    return s
years = sorted({int(y) for y in re.findall(r'rosters/(\d{4})-roster/', get('https://www.huskermax.com/rosters/fb-rosters'))})
for y in years:
    if str(y) in cur['seasons']: continue
    try: h = get(f'https://www.huskermax.com/rosters/{y}-roster/')
    except Exception as e: print(y, type(e).__name__); time.sleep(1); continue
    rows = []
    for tb in re.findall(r'<table.*?</table>', h, flags=re.S):
        for r in re.findall(r'<tr.*?</tr>', tb, flags=re.S):
            c = [clean(x) for x in re.findall(r'<t[dh].*?</t[dh]>', r, flags=re.S)]
            if len(c) >= 9 and c[0] != 'No.' and c[1]: rows.append([name(c[1])] + c[2:9])
    if rows: cur['seasons'][str(y)] = rows
    print(y, len(rows), flush=True)
    time.sleep(1)
    json.dump(cur, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
print('seasons', len(cur['seasons']))
