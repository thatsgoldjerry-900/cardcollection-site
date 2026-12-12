#!/usr/bin/env python3
"""Saves every game page on huskermax.com (score, scoring plays, team stats, individual stats, links to recaps and PDFs) and
the site's posts (game recaps, postgame notes, columns) for local use. Writes data/huskermax/games.json.gz and
data/huskermax/posts.json.gz. One request per second; pages already saved are skipped (--all redoes them).
Game page text is kept as the page's lines (the tables read top to bottom: header row, then one value per line)."""
import gzip, html, json, pathlib, re, ssl, sys, time, urllib.request
ROOT = pathlib.Path(__file__).resolve().parent.parent
D = ROOT/'data/huskermax'; D.mkdir(exist_ok=True)
ctx = ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt')
def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'card-site-bio-check'}), context=ctx, timeout=45).read().decode('utf-8', 'replace')
def load(f, d):
    p = D/f
    return json.load(gzip.open(p, 'rt', encoding='utf-8')) if p.exists() and '--all' not in sys.argv else d
def save(f, o):
    with gzip.open(D/f, 'wt', encoding='utf-8', compresslevel=9) as w: json.dump(o, w, ensure_ascii=False, separators=(',', ':'))
def text(h):
    h = re.sub(r'<(script|style|noscript).*?</\1>', '', h, flags=re.S)
    t = html.unescape(re.sub(r'<[^>]+>', '\n', h)).replace('\xa0', ' ')
    return [x.strip() for x in t.split('\n') if x.strip() and x.strip() != 'Embed from Getty Images']
what = [a for a in sys.argv[1:] if not a.startswith('--')] or ['games', 'posts']
if 'games' in what:
    games = load('games.json.gz', {})
    urls = []
    for s in ('game-sitemap', 'game-sitemap2'):
        urls += re.findall(r'<loc>([^<]*/game/[^<]+/)</loc>', get(f'https://www.huskermax.com/{s}.xml'))
    for n, u in enumerate(urls):
        slug = u.rstrip('/').split('/')[-1]
        if slug in games: continue
        try: h = get(u)
        except Exception as e: print(slug, type(e).__name__, flush=True); time.sleep(1); continue
        m = re.search(r'<title>([^<]*)</title>', h)
        l = text(h)
        a = next((i for i, x in enumerate(l) if re.match(r'^[A-Z][a-z]+\.? \d{1,2}, \d{4}', x)), 0)   # date line starts the game block
        b = next((i for i, x in enumerate(l) if x in ('SHARE', 'Coverage')), len(l))
        links = sorted({x for x in re.findall(r'href="([^"#]+)"', h) if re.search(r'postgame|recap|\.pdf|stats|notes|game-notes|-vs-', x, re.I) and 'huskermax' in x or x.lower().endswith('.pdf')})
        games[slug] = {'url': u, 'title': html.unescape(m.group(1)).split(' - HuskerMax')[0] if m else '', 'lines': l[max(a - 6, 0):b], 'links': links}
        if n % 25 == 0: save('games.json.gz', games); print(n, len(urls), flush=True)
        time.sleep(1)
    save('games.json.gz', games); print('games', len(games), flush=True)
if 'posts' in what:
    posts, page = load('posts.json.gz', {}), 1
    while True:
        try: r = json.loads(get(f'https://www.huskermax.com/wp-json/wp/v2/posts?per_page=100&page={page}&_fields=id,date,slug,link,title,categories,content,excerpt').lstrip('﻿'))
        except Exception as e: print('posts page', page, type(e).__name__); break
        if not r: break
        for x in r:
            posts[str(x['id'])] = {'date': x['date'][:10], 'slug': x['slug'], 'title': html.unescape(re.sub(r'<[^>]+>', '', x['title']['rendered'])), 'cats': x['categories'],
                                   'text': '\n'.join(text(x['content']['rendered']))}
        print('posts page', page, len(posts), flush=True); page += 1; time.sleep(1)
    save('posts.json.gz', posts); print('posts', len(posts))
