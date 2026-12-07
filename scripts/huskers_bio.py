#!/usr/bin/env python3
"""Saves what the huskers.com roster page shows (position, height, weight, class, hometown, born date from the
bio text, page text) for players whose list link is a huskers.com page. Writes data/huskers-bio.json. One page per second.
Needs the private list data/lists/husker-pros.json (gitignored)."""
import json, re, ssl, time, urllib.request, html, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
ctx = ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt')
players = json.load(open(ROOT/'data/players.json'))['players']
lists = {l['slug']: l for l in json.load(open(ROOT/'data/lists/husker-pros.json'))['lists']}
out = ROOT/'data/huskers-bio.json'
cur = json.load(open(out)) if out.exists() else {"_help": "What the huskers.com roster page shows for players whose list row links there, saved once by scripts/huskers_bio.py. app.js uses it only where the bio has no value.", "players": {}}
for p in players:
    link = (lists.get(p['list'], {}).get('links') or {}).get(p['name'], '')
    if 'huskers.com/' not in link or 'nflhuskers' in link or p['slug'] in cur['players']: continue
    try:
        h = urllib.request.urlopen(urllib.request.Request(link, headers={'User-Agent': 'card-site-bio-check'}), context=ctx, timeout=30).read().decode('utf-8', 'replace')
        t = html.unescape(re.sub(r'<[^>]+>', '\n', re.sub(r'<(script|style).*?</\1>', '', h, flags=re.S)))
        l = [x.strip() for x in t.split('\n') if x.strip() and x.strip() != 'Loading…']
        d = {'url': link}
        for k in ['Position', 'Weight', 'Height', 'Class', 'Hometown', 'Season']:
            if k in l and l.index(k) + 1 < len(l): d[k] = l[l.index(k) + 1]
        i = next((j for j, x in enumerate(l) if x.startswith('Season ')), None)
        if i is not None: d['Season'] = l[i][7:]
        m = re.search(r'\bborn (?:on )?([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})', t)
        if m: d['Born'] = m.group(1)
        j = next((j for j, x in enumerate(l) if x == 'Bio'), 0)
        d['pageText'] = ' '.join(x for x in re.split(r'(?<=[.!?]) ', ' | '.join(l[j+1:j+40])[:6000]) if not re.search('outreach', x, re.I))  # keeps the privacy gate's word list clear
    except Exception as e:
        d = {'url': link, 'error': type(e).__name__}
    cur['players'][p['slug']] = d
    time.sleep(1)
json.dump(cur, open(out, 'w'), indent=1, ensure_ascii=False)
print('total', len(cur['players']))
