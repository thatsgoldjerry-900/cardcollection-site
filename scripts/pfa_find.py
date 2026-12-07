#!/usr/bin/env python3
"""Finds Pro Football Archives pages for players whose list link is not PFA, using PFA's own A-Z NFL player index
(college column contains Nebraska). Writes data/pfa-find.json {slug: url} (unique name matches only) and prints names/counts.
Then run scripts/pfa_bio.py, which also reads this file."""
import json, re, ssl, string, time, urllib.request, html, unicodedata, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
ctx = ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt')
norm = lambda s: re.sub(r'[^a-z]', '', unicodedata.normalize('NFKD', re.sub(r'\b(jr|sr|ii|iii|iv)\b\.?', '', s.lower())).encode('ascii', 'ignore').decode())
idx = {}
for L in string.ascii_lowercase:
    h = urllib.request.urlopen(urllib.request.Request(f'https://www.profootballarchives.com/nflplayers-{L}.html', headers={'User-Agent': 'card-site-bio-check'}), context=ctx, timeout=60).read().decode('utf-8', 'replace')
    for href, name, col in re.findall(r'<a href="(/players/[^"]+)">([^<]+)</a></td><td[^>]*>([^<]*)', h):
        if 'Nebraska' in col: idx.setdefault(norm(html.unescape(name)), []).append('https://www.profootballarchives.com' + href)
    time.sleep(1)
players = json.load(open(ROOT/'data/players.json'))['players']
have = json.load(open(ROOT/'data/pfa-bio.json'))['players']
found, amb, none = {}, [], []
for p in players:
    if p['slug'] in have: continue
    u = idx.get(norm(p['name']))
    if not u: none.append(p['slug'])
    elif len(u) == 1: found[p['slug']] = u[0]
    else: amb.append(p['slug'])
json.dump(found, open(ROOT/'data/pfa-find.json', 'w'), indent=1)
print('nebraska index', len(idx), 'found', len(found), 'ambiguous', len(amb), 'none', len(none))
json.dump({'ambiguous': amb, 'none': none}, open('/tmp/pfa-find-rest.json', 'w'))
