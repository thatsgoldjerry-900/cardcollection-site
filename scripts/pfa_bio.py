#!/usr/bin/env python3
"""PFA bio sweep: fills Born/Died/Height/Weight/Position/High School/Draft for players whose
list row links to a Pro Football Archives page and whose bio lacks them. Writes data/pfa-bio.json
(only the `players` block; hand-checked values in other files always win in assets/app.js).
Needs data/lists/husker-pros.json (private, gitignored). One page per second. Names/counts only in logs."""
import json, re, ssl, sys, time, urllib.request, html
ROOT = __import__('pathlib').Path(__file__).resolve().parent.parent
ctx = ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt') if __import__('os').path.exists('/root/.ccr/ca-bundle.crt') else None
players = json.load(open(ROOT/'data/players.json'))['players']
lists = {l['slug']: l for l in json.load(open(ROOT/'data/lists/husker-pros.json'))['lists']}
out_path = ROOT/'data/pfa-bio.json'
cur = json.load(open(out_path)) if out_path.exists() else {"_help": "", "players": {}}
LABELS = ['Position', 'Height', 'Weight', 'Born', 'Died', 'High School', 'Draft', 'College', 'Nickname', 'Full Name']
def parse(h):
    h = re.sub(r'<script.*?</script>', '', h, flags=re.S)
    t = html.unescape(re.sub(r'<[^>]+>', '\n', h))
    lines = [x.strip() for x in t.split('\n') if x.strip()]
    d = {}
    for i, x in enumerate(lines[:80]):
        if x.endswith(':') and x[:-1] in LABELS and i+1 < len(lines):
            d[x[:-1]] = re.sub(r'\s+', ' ', lines[i+1]).strip()
    # Everything else on the page (college years, pro seasons, transactions), kept verbatim so no later sweep is needed.
    start = next((i for i, x in enumerate(lines) if x == 'Position:'), 0)
    stop = next((i for i, x in enumerate(lines) if i > start and x.startswith(('Roster Key', 'Copyright'))), len(lines))
    d['pageText'] = ' | '.join(lines[start:stop])[:6000]
    d['seasons'] = [{'year': int(m.group(1)), 'team': m.group(2)} for x in lines if (m := re.match(r'^((?:18|19|20)\d\d) (.+ \([A-Za-z0-9\- ]+\))$', x))]
    d['seasons'] = [dict(t) for t in dict.fromkeys(tuple(x.items()) for x in d['seasons'])]
    return d
todo = []
for p in players:
    link = (lists.get(p['list'], {}).get('links') or {}).get(p['name'], '')
    if 'profootballarchives.com/players/' in link:
        todo.append((p['slug'], link))
if (ROOT/'data/pfa-find.json').exists():
    todo += list(json.load(open(ROOT/'data/pfa-find.json')).items())
only = set(sys.argv[1:])
n = 0
for slug, link in todo:
    if only and slug not in only: continue
    if slug in cur['players']: continue
    try:
        h = urllib.request.urlopen(urllib.request.Request(link, headers={'User-Agent': 'card-site-bio-check'}), context=ctx, timeout=30).read().decode('utf-8', 'replace')
        d = parse(h)
    except Exception as e:
        d = {'error': type(e).__name__}
    cur['players'][slug] = {'url': link, **d}
    n += 1
    time.sleep(1)
    if n % 10 == 0: json.dump(cur, open(out_path, 'w'), indent=1, ensure_ascii=False)
json.dump(cur, open(out_path, 'w'), indent=1, ensure_ascii=False)
print('fetched', n, 'total', len(cur['players']), 'of', len(todo))
