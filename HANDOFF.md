# Handoff (2026-12-22)

## State
- Logo Patches page (private), NFL Huskers page public, GoatCounter metrics + nightly stats, Search Console fixes (canonical, sitemap, soft 404, player-page text) all live.
- Home: scroll chevron; Newest Additions strip now skips Want List cards. Recent Additions page already did.
- Search: card numbers work ("Kenny Bell 107").
- Rainbows from TCDb alone: ~3,900 Husker groups (2+ versions, one mine) built by scripts/build_rainbow_wants.py; the app groups them in `rainbowOf` (TSEEDS). Search shows max 3 with "See More Rainbows".
- Rainbow pages: Need It cards all light pink; player name no longer picks card color; cards sized to fit window height on desktop.
- perf budget for data/rainbow-wants.json raised to 640 KB gzip (it is 581 KB).

## Open items
- Rainbow layout checked on Ahman Green only; not the 2-card Brad Eldred / Alex Gordon page, nor phone width.
- Have It cards still use the parallel color (Ian may want one neutral color).
- Search Console: recheck "Crawled - not indexed" URLs around Jan 3; Soft 404 validation pending.
- No CFBD/CBBD API calls until Jan 2027.

## Next step
- Look at a 2-card rainbow at desktop and phone width; ask Ian about Have It color.

## Files
- assets/app.js, assets/style.css (+ .min), index.html (?v=20261222c)
- scripts/build_rainbow_wants.py, scripts/perf_budget.py, data/rainbow-wants.json, config/site.json (tcdbRainbows now unneeded)
