# Handoff (2026-12-28)

## State
- 193 new neon signatures added and leveled; Ian marked contact sheet 1 and those 14 were redrawn by hand, live.
- Compiled Husker stats merged into bios; private Husker Career Stats page built (Ian to review).
- "By the Numbers" write-ups for 780 players, below the Wikipedia bio, Private Pages only; live.
  50 hand-written (data/stat-bios-written.json), the rest generated (scripts/build_stat_bios.py).
- Google "soft 404": robots.txt no longer blocks /data/; live.
- Bio pill reads "View His Highlight Theater".
- Ian asked about llms.txt: not needed, none added.

## Open items
- Signatures: Ian's markups of the other sheets (blue = gaps/loops, red = redraw by hand, green = bumps).
- Charles Toogood trace is weak (sig_check THIN); if Ian rejects it, he traces it and we use his drawing.
- Ian to decide whether By the Numbers goes public.
- Search Console: press Validate Fix again for Failed pages; recheck "Crawled - not indexed" around Jan 3.
- The Tommie Frazier theater 404 in Google's report is expected (private).
- A push can skip publishing if the Instagram log commit lands on main first; start update-catalog.yml by hand.
- Rainbow layout not checked on a 2-card page or phone width; Ian may want one neutral Have It color.
- No CFBD/CBBD API calls until Jan 2027.

## Next step
- Get Ian's feedback on the 14 redraws and the other signature sheets.

## Files
- scripts/build_stat_bios.py, data/stat-bios.json, data/stat-bios-written.json
- data/husker-research-stats.json, scripts/build_research_stats.py
- assets/app.js (+ .min), sw.js, robots.txt, index.html (?v=20261227d)
- docs/sig-traces/ (hand-trace stroke points, scan coords; draw.py renders them), assets/signatures/
