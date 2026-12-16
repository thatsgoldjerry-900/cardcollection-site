#!/usr/bin/env python3
"""Completeness tracker data: data/players.json + data/tracker-pages.json (scripts/scrape_tracker.js) -> data/tracker.json.
Everything is computed from what the player pages actually show. Rainbows are computed live in the browser."""
import json, os, re, collections
NOPRO = set(json.load(open('config/site.json')).get('noProStop') or [])
P = json.load(open('data/players.json'))['players']
T = json.load(open('data/tracker-pages.json'))
LISTS = {'nfl-tier-1-huskers': 'NFL Tier 1', 'nfl-tier-2-huskers': 'NFL Tier 2', 'pro-football-huskers': 'NFL Tier 3', 'baseball-mlb': 'MLB', 'basketball-nba': 'NBA', 'college-huskers': 'College'}
OLINE = re.compile(r'\b(center|guard|g|offensive (?:tackle|lineman|guard)|tackle|long snapper|snapper|lineman)\b', re.I)
DLINE = re.compile(r'defensive|nose', re.I)
# Not shown as missing: MLB minor league teams and non-NBA international basketball clubs (Ian). A pro stop with these words is skipped.
SKIP_LOGO = re.compile(r'\b(Triple-A|Double-A|Single-A|Class [A-D]|minor|Rookie League|Arizona League|Dominican|Gulf Coast)\b', re.I)

def wsec(p):
    return (p.get('wiki') or {}).get('sections', {}) or {}

def pos_of(p, pg):
    v = (pg.get('position') or p.get('position') or '')
    if not v:
        for rows in wsec(p).values():
            for r in rows:
                if len(r) == 2 and r[0] == 'Position': v = r[1]
    return v

def coach_only(p, pg):
    s = wsec(p); keys = ' '.join(s).lower()
    played = any(k in s for k in ('Career history', 'Playing', 'Teams', 'Playing career')) or any('statistics' in k.lower() for k in s)
    return bool(s) and ('coaching' in keys) and not played

def wiki_neb_last(p):
    for rows_ in wsec(p).values():
        for r in rows_:
            if len(r) == 2 and r[0] == 'College':
                m = re.search(r'Nebraska[^()\n]*\(([^)]*)\)', r[1])
                if m:
                    y = [int(x) for x in re.findall(r'(?:19|20)\d{2}', m.group(1))]
                    if y: return max(y), min(y)
    return 0, 0

def last_pro_year(pg):
    ys = [int(y) for b in pg.get('p', []) for y in re.findall(r'(?:19|20)\d{2}', b['t'].split('(', 1)[-1] if '(' in b['t'] else '')]
    return max(ys) if ys else 0

POS = (json.load(open('data/positions.json')).get('players') if os.path.exists('data/positions.json') else {}) or {}
NOW = __import__('datetime').date.today().year
bad = sum(1 for v in T.values() if isinstance(v, dict) and (v.get('error') or not v.get('h2')))
if bad > len(P) * 0.1: raise SystemExit(f'{bad} pages did not load; keeping the last tracker numbers')
rows = []
for p in P:
    pg = T.get(p['slug'], {}); pos = pos_of(p, pg)
    g = (pg.get('games') or p.get('nflGames') or '').strip()
    h2 = pg.get('h2', [])
    proStatsShown = any(re.search(r'statistics|pro stats', h, re.I) and not re.search(r'college', h, re.I) for h in h2)
    collegeStatsShown = any(re.search(r'college\b.*\bstats', h, re.I) for h in h2)
    # Football: the College Stats heading always renders, even over "Not available yet." (Ian, 2026-12-16), so count only players
    # who really have stat tables (CollegeFootballData / record book / Wikipedia tables).
    if p['sport'] == 'football': collegeStatsShown = collegeStatsShown and bool(p.get('college') or p.get('collegeTables'))
    pb = [b for b in pg.get('p', []) if not SKIP_LOGO.search(b['t'])]
    co = coach_only(p, pg)
    fin = p.get('finalYear') or 0
    try: fin = int(fin)
    except: fin = 0
    # offensive linemen only (guards, centers, offensive tackles, long snappers); a player who also lists another position is not exempt
    oline = p['sport'] == 'football' and all(OLINE.search(x) and not DLINE.search(x) for x in re.split(r'[,/]', pos) if x.strip()) if pos.strip() else False
    # Positions file (Ian, 2026-12-13): an OL-only player is an offensive lineman whatever the Wikipedia text says; ones with a CO tag still count.
    og = (POS.get(p['slug']) or {}).get('g') or []
    if p['sport'] == 'football' and 'OL' in og and all(x in ('OL', 'CO') for x in og): oline = True
    notT1 = p['sport'] == 'football' and LISTS.get(p['list'], p['list']) != 'NFL Tier 1'
    rows.append({
        'slug': p['slug'], 'name': p['name'], 'list': LISTS.get(p['list'], p['list']), 'sport': p['sport'], 'pos': pos, 'final': fin,
        'coach': co, 'bio': bool((p.get('wiki') or {}).get('intro')),
        'tl': bool(pg.get('tl')), 'neb': bool(pg.get('neb')), 'pro': len(pg.get('p', [])), 'undated': bool(pg.get('undated')), 'dn': bool(pg.get('dn')) or p['slug'] in NOPRO,
        'logoMiss': sorted({b['t'].split(' (')[0].strip() for b in pb if not b['logo']}), 'logoHave': sum(1 for b in pb if b['logo']), 'logoBars': len(pb),
        'games': g, 'proStats': proStatsShown, 'collegeStats': collegeStatsShown,
        'undatedTeams': pg.get('undatedTeams', []), 'pfaBars': sum(1 for x in pg.get('p', []) if x.get('pfa')), 'badName': pg.get('badName', []),
        'have': bool(p.get('have')), 'soon': pg.get('soon', ''), 'wide': pg.get('wide'),
        'check': (lambda wl, fin_, lt: [x for x in (
            (f'Wikipedia says Nebraska ended {wl[0]}, my final year is {fin_}' if wl[0] and fin_ and wl[0] != fin_ else ''),
            (f'letter years end {lt}, past Wikipedia ({wl[0]}) and my final year ({fin_ or "none"})' if wl[0] and lt and lt > wl[0] and (not fin_ or lt > fin_) else ''),   # a letter year before the end year is normal: letters are not the full timeline
        ) if x])(wiki_neb_last(p), fin, max([0] + list((p.get('letters') or {}).get(p['sport']) or []))),
        'stale': bool(re.search(r'\b(is an American|plays|is a (?:professional|free agent))', ((p.get('wiki') or {}).get('intro') or '')[:300]) and 0 < last_pro_year(pg) < NOW - 1 and p['sport'] == 'football' and not re.search(r'\bformer\b', ((p.get('wiki') or {}).get('intro') or '')[:200])),
        'oline': oline, 'proStatsExempt': 'not NFL Tier 1' if notT1 else 'lineman / long snapper' if oline else ('0 pro games' if g == '0' else ''),
    })
NFLN = {n.lower() for t in json.load(open('data/nfl-teams.json'))['teams'] for n in t['names']}
CFL = re.compile(r'Alouettes|Argonauts|Stampeders|Roughriders|Blue Bombers|Tiger-Cats|Eskimos|Elks|Redblacks|Renegades|Rough Riders|Ottawa|BC Lions|Lions \(CFL\)|Hamilton|Saskatchewan|Edmonton|Calgary|Winnipeg|Montreal|Toronto Argonauts|Shreveport|Sacramento Gold|Baltimore Stallions|Las Vegas Posse|Memphis Mad Dogs|San Antonio Texans|Birmingham Barracudas', re.I)
def league(t):
    n = t.lower()
    if any(n.startswith(x) for x in NFLN) or n in NFLN: return 'NFL'
    if CFL.search(t): return 'CFL'
    if re.search(r'USFL|XFL|UFL|Stallions|Generals|Gamblers|Panthers|Bandits|Breakers|Maulers|Showboats|Invaders|Outlaws|Wranglers|Express|Blitz|Wizards|Thunderbolts|Fire|Dragons|Hawks', t): return 'USFL/XFL/UFL'
    return 'Other'
lm = collections.Counter(); lcat = {}
for r in rows:
    if r['coach']: continue
    for t in r['logoMiss']: lm[t] += 1; lcat[t] = league(t)
logoTeams = [{'team': t, 'cat': lcat[t], 'n': n} for t, n in lm.most_common()]
def jl(f):
    try: return json.load(open(f))
    except Exception: return None
extra = {'logoTeams': logoTeams, 'launch': jl('data/launch-checks.json'), 'links': jl('data/link-check.json'),
         'a11y': T.get('_a11y') or {}, 'perf': T.get('_perf') or {}}
live = T.get('_live') or {}
pages = {k: v for k, v in (T.get('_pages') or {}).items() if v}
SIGS = len([k for k in (json.load(open('config/site.json')).get('signatures') or {}) if not k.startswith('_')])
pl_ = [r for r in rows if not r['coach']]
metrics = {
    'bios': [sum(r['bio'] for r in pl_), len(pl_)],
    'timelines': [sum(r['neb'] and ((r['pro'] and not r['undated']) or r['dn'] or r['list'] == 'College') for r in pl_), len(pl_)],
    'logos': [sum(r['logoHave'] for r in pl_), sum(r['logoBars'] for r in pl_)],
    'proStats': [sum(r['proStats'] for r in pl_ if not r['proStatsExempt']), sum(1 for r in pl_ if not r['proStatsExempt'])],
    'collegeStats': [sum(r['collegeStats'] for r in pl_ if r['final'] >= 1962 and not (r['oline'] and not r['collegeStats'])), sum(1 for r in pl_ if r['final'] >= 1962 and not (r['oline'] and not r['collegeStats']))],
    'scans': [sum(r['have'] and not r['soon'] for r in pl_), sum(r['have'] for r in pl_)],
    'signatures': [SIGS, sum(r['have'] for r in pl_)],
    'phoneOk': [len(pl_) + len(T.get('_pages') or {}) - sum(1 for r in pl_ if r['wide']) - len(pages), len(pl_) + len(T.get('_pages') or {})],
    'dataChecks': [len(pl_) - sum(1 for r in pl_ if r['check']), len(pl_)],
}
L = extra['launch'] or {}
yrs = [r for r in pl_ if r['pro'] or r['undatedTeams']]
metrics['years'] = [sum(1 for r in yrs if not r['undatedTeams']), len(yrs)]
if L:
    metrics['crawl'] = [L['crawl']['inSitemap'], L['crawl']['total']]
    metrics['previews'] = [L['previews']['ok'], L['previews']['pages']]
    metrics['setup'] = [sum(1 for _, ok in L['setup'] if ok), len(L['setup'])]
    metrics['namesClean'] = [L['names']['cards'] - L['names']['withNotes'], L['names']['cards']]
if extra['links']: metrics['links'] = [extra['links']['ok'], extra['links']['total'] - extra['links']['unchecked']]
for k, v in live.items(): metrics[k] = v   # rainbows, tcdb, hof: [done, total] counted in the browser
today = __import__('datetime').date.today().isoformat()
try: hist = json.load(open('data/tracker-history.json'))
except Exception: hist = []
hist = [h for h in hist if h['date'] != today] + [{'date': today, 'm': metrics}]
json.dump(hist, open('data/tracker-history.json', 'w'), separators=(',', ':'))
open('data/tracker.json', 'w').write(json.dumps({'built': today, 'players': rows, 'pages': pages, 'sigs': SIGS, **extra, 'history': hist}, separators=(',', ':')))
pl = [r for r in rows if not r['coach']]
print(len(rows), 'players;', len(rows) - len(pl), 'coach-only')
print('bios', sum(r['bio'] for r in pl), '/', len(pl))
tl = [r for r in pl if r['pro'] or r['tl']]
print('timeline complete', sum(r['neb'] and ((r['pro'] and not r['undated']) or r['dn'] or r['list'] == 'College') for r in pl), '/', len(pl))
print('logos', sum(r['logoHave'] for r in pl), '/', sum(r['logoBars'] for r in pl))
st = [r for r in pl if not r['proStatsExempt']]
print('pro stats', sum(r['proStats'] for r in st), '/', len(st), collections.Counter(r['proStatsExempt'] for r in pl))
cs = [r for r in pl if r['final'] >= 1962 and not (r['oline'] and not r['collegeStats'])]
print('college stats', sum(r['collegeStats'] for r in cs), '/', len(cs), collections.Counter((r['sport'], r['collegeStats']) for r in cs))

print('checks', sum(bool(r['check']) for r in pl), 'stale', sum(r['stale'] for r in pl), 'wide', sum(bool(r['wide']) for r in pl), 'pages wide', pages)
print('metrics', metrics)
