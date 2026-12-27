# Working on Ian's card site

Static site (vanilla JS: index.html, assets/app.js, assets/style.css) on GitHub Pages. The GitHub Action
`.github/workflows/update-catalog.yml` rebuilds data from Google Drive and Ian's private spreadsheets.
LAUNCH-CHECKLIST.md (open launch items and "Ian's to-dos") is a resource for when Ian asks for it: do not read it or
remind him of it at session start.
Read docs/CHECKLIST-DETAILS.md only when working on a feature it covers.

Automation (the GitHub workflows, their gates and secrets) is documented in docs/AUTOMATION.md. Read it before
changing any workflow or the scripts they run.
Where everything lives (pages, data files, config, scripts, how player data is built and merged) is in docs/SITE-MAP.md: read it
at the start of any data or site task. Per-field detail (source file, writer script, app.js lines) is the generated docs/FIELD-MAP.md.

## Ian's standing rules (don't undo these)
- **API quota (Ian, 2026-12-05): don't call the CollegeFootballData or CollegeBasketballData APIs again until January 2027.** This month's call quota
  ran out on 2026-12-05 (building data/nebraska-seasons.json). Until then, use `scripts/build_nebraska_seasons.py --wiki-only`, which skips both APIs. The Monday player refresh
  (`refresh-players.yml`) skips its scheduled runs until January and resumes by itself.
- **Researched player data is never rewritten automatically (Ian, 2026-11-30).** No workflow may overwrite data/players.json from scratch
  without a gate and a human review, and any change to data must keep every researched field that currently has a value. Hand-checked
  values live in their own files (data/letter-years.json, college-notes.json, baseball-stats.json, college-fills.json, team-years.json, hall-of-fame.json);
  players.json holds derived copies that scripts/build_players.py rebuilds, so a new field needs a source file, a merge step and a
  check in scripts/data_drift_check.py (see docs/SITE-MAP.md, "Player data"). Never print spreadsheet data or private notes.
- **Compiled Husker football stats (Ian, 2026-12-25):** `data/husker-research-stats.json` (media guides, newspapers, box scores) is the first source for Nebraska football season stats; `scripts/build_research_stats.py` merges it into players.json after every rebuild, so new players with a matching slug get theirs. When Ian sends a newer file, replace it whole.
- **Private spreadsheets:** the robot account is read-only. Publish only the approved lists and ranges
  (`config/private-lists.json`). Never print spreadsheet data in public logs, never commit .xlsx files or
  `data/lists/`.
- **Private notes stay off the site (outreach about autograph requests, e.g. Stalbird, Rogers, Riley, is hidden by pattern in scripts/build_lists.py PRIVATE_NOTE and by name in `hideNotes`; Ian, 2026-12-04):** outreach, "need to confirm", "Source:" lines, URLs in notes, and players
  in `hideNotes`.
- **Sports focus:** Wikipedia bios keep only sports content; sentences about crimes, prison, suicide and
  similar are filtered out (scripts/build_players.py OFF_FIELD). Neutral jobs like "chief of police" are fine.
- **Sources:** Wikipedia (credited, CC BY-SA), CollegeFootballData, the Nebraska record book PDF, the University's Letter Winners lists (football 2026, baseball 2024, men's basketball 2026; only the letter years are kept, matched to player names within each sport; credited as the University of Nebraska's lists), the University's baseball (All-Time Player Statistics, 1976-2024 rosters) and men's basketball (Individual Career History, Apr 2025) stat files, which give the baseball and basketball bio pages their college stat tables with a calculated Total row (data/college-stats.json via scripts/college_stats_from_files.py; Ian, 2026-12-04; no source line is shown under these tables (Ian, 2026-12-04); they replace Wikipedia's college table on those pages), the Nebraska Football Hall of Fame list on huskers.com (data/hall-of-fame.json), and Pro Football Archives for NFL team years missing from Ian's notes (data/team-years.json via scripts/pfa_team_years.py; credited where shown). Page backgrounds: stadium lights in one team color per page (Ian, 2026-11-26; no gradients): Husker scarlet with cream on Nebraska and general
  pages (incl. the Cracked Ice chase pages), Royals blue with gold on Gordon/Dye/Royals, Honolulu blue with silver on the Lions. Team collection pages show the team's Wikipedia logo (data/logos.json, "site" part); Jermaine Dye's page shows his four teams' logos, narrows to one when a team is picked, and takes that team's colors (style.css team-*) (assets/app.js pageBg, assets/style.css .page-bg).
  (Old photos in assets/bg/ are unused.) Do not scrape
  FootballDB or Sports Reference (link to them only). Custom-written bios are allowed (Ian, 2026-12-27) when every claim comes from facts on file (stats, cited sources): nothing invented or guessed. Stat write-ups: scripts/build_stat_bios.py → data/stat-bios.json (hand-written ones in data/stat-bios-written.json, voice Ian approved), private until Ian says to publish. Don't republish the KC Star
  article; link Ian's PDF.
- **Auto tag (Ian, 2026-12-11):** a card is tagged Auto only when its name has the AU code, or it is a Custom card with "Autograph" or "Signature" in the title, or it says "Hand Signed", or it is a plain item with no card number (no `#`) that says Autograph, Autographs, Autographed or Signed. Otherwise words like "Signature", "Signatures" or "Ink" never tag it (assets/app.js `parse`). Older numbered cards that are real autos but lack AU are Ian's to fix by adding the tag in the file name.
- **Cards shown:** hide any card whose name says "sold" or "gifted to", and 2nd/3rd copies. Keep custom cards even when
  they're copies (they were commissions).
- **Image loading (Ian, 2026-12-01):** one download per card view. The viewer shows only the marked copy, which
  waits and appears in one step with its watermark. Data saver (the header / slim-bar toggle, `SAVER` in
  assets/app.js, remembered per device, starting from the browser's `navigator.connection.saveData`) makes that copy
  960px instead of 1600px. No small preview. Never show a card without its watermark.
- **Scans are never altered.** Effects go around the card (viewer auras), not on it. The IANBADEER.COM
  watermark shows on every card at all times (display only), and saved images carry it too.
  Signature showcase (player pages, config `signatures`): the signature's ink is lifted out on screen and shown as a red neon
  sign on black, Ian's request (display only, files untouched).
  Only complete, clean signatures: nothing cut off, no broken loops or streaky ink, no word inscriptions (a jersey # or nickname is fine).
  Check stroke thickness on every cleaned signature (Ian, 2026-12-06): a stroke must not jump between thick and thin; it should keep a pen-like even width and change gradually, or it stops looking like a real signature. Compare the cleaned image to the scan before shipping.
  **Neon signature workflow (Ian, 2026-12-06; follow it for every new or redone signature):**
  1. Assess and trace first. Zoom the scan (3x on the signature area) and read the pen path before extracting. Automatic thresholding is only a first
     guess: on busy backgrounds (holographic foil, dark jerseys, printed text touching the ink) it breaks loops and leaves gaps (Zack Bowman). When it
     does, trace the centerline by hand from the zoom as a smoothed (Catmull-Rom) polyline drawn at a constant pen width, then overlay it on the scan
     and nudge it until it sits on the ink.
  2. Cleanup review, in this order, on every signature: (a) fill gaps and pocks inside strokes; (b) close loops the scan breaks or hides;
     (c) even thickness along the whole signature (see the stroke-thickness rule below); (d) tidy extras: remove anything that is not on the card
     (specks, foil or printed text, border or wordmark bits, fragments of a neighboring signature, hand-drawn tags or flourishes you added). A jersey number
     or nickname that is really signed is fine; if it comes out blobby, leave it out and tell Ian.
  3. Gates before pushing (added 2026-12-06 after Sam Koch came out poorly even though the mask "looked fine"; a black-and-white mask judged from memory is not a review):
     (a) Stroke inventory: on the gridded 3x zoom, list every stroke, loop, crossing, tick and terminal of the signature BEFORE extracting, noting each ink color
         (black, blue-black, purple all count). After extracting, overlay the mask contour on the scan and tick off every item; hunt for ink the mask missed
         (a "missed ink" overlay: ink-colored scan pixels outside the mask, painted magenta, ignoring background) and for mask where there is no ink.
     (b) Never delete regions with hand-drawn rectangles where the signature crosses a busy area (helmet, shoe, stripe): that truncates real strokes. Remove
         background by color/size, or trace through the area, and check that every stroke runs to its true end.
     (c) Run `python3 scripts/sig_check.py assets/signatures/<slug>.webp`. It reports stroke width spread (even pen width), width as drawn in the 130px panel (THIN
         = hairline that looks broken; thicken or dilate until it is not), stray specks and ragged edges. Fix every flag or explain it to Ian.
     (h) Chopped-ink gate (Ian, 2026-12-08: Smith's C, Masterson's t and others were cut by my own crop boxes and zeroed rectangles, about 4 in 10):
         run `python3 scripts/sig_missed.py assets/signatures/<slug>.webp <scan-crop>.png <overlay>.png` (the crop that was extracted, same size as the webp).
         MISSED = ink-colored scan pixels next to the mask that the signature lacks (magenta in the overlay); EDGE = the mask reaches the extraction box edge.
         Look at the overlay, extend the box or fix the cleanup, and re-run. Only name a flag to Ian when it is truly not signature ink (card frame, postmark,
         printed text). Do not delete with rectangles near the signature: remove by color, component or thin-line shape, and check the scan at full size
         first. Before pushing, zoom the first and last letter and every tall stroke (t, l, d, b, h) of scan vs result.
         Every flag gets resolved before pushing (Ian, 2026-12-10: I saw Felici's six flags, called them grid lines without checking, and shipped nubs with a
         caveat in the caption). For each flagged region, open the overlay and the scan zoomed on it and decide: real ink (fix the mask) or not signature ink
         (printed text, card frame, grid lines; say which in the reply, having looked). Then look for the mirror problem the flags do not list: bumps, spikes
         and nubs on the mask edge where printed lines (calendar grids, index-card rules, card borders) crossed the ink. Fix those by detecting the lines in
         the scan as thin dark features (dark pixels that disappear under an opening of about 7px), dilating them 2px, and subtracting them from the mask only
         outside the eroded stroke core; check the removed pixels in red over the mask first. Opening or smoothing the mask alone does not remove them.
         A caveat in the caption is not a substitute for a fix: only ship a known flaw if it cannot be fixed, and then say so plainly.
     (d) Look at the neon panel at its real size AND blown up, next to the scan, not only the mask. Judge as Ian will: complete, even, clean, and not thinner or
         heavier than the other signatures on the site.
     (e) If the first extraction fails any gate, switch to tracing (step 1) instead of tuning thresholds again. For a hard scan (ink over dark stripes or
         photos, several ink colors, foil), ask Ian up front for a level-adjusted copy (he supplied one for Sam Koch and it extracted far better).
         Hand-drawing strokes from coordinates is a last resort (Ian, 2026-12-06: it reinvented Koch's S, "am", K and 4): first try an ink-color mask on the
         level-adjusted copy (dark in R and G, so black, blue-black and purple all count; drop shoe/stripe bits by whole component, never by rectangle), then fill
         small gaps with the purple mask, close and smooth. Overlay the contour on the scan before shipping; only trace where the scan truly hides the ink.
     (f) Show Ian a scan | result comparison for hard ones when finishing, and say which gates it passed.
     Hand traces (Ian, 2026-12-11, after his own trace of Jack Stoll and his correction of my notes): a hand trace copies the athlete's pen flow. It is not a cleaned-up
         mask or a skeleton. Find where the pen first touched the paper (the fattest, darkest blob is the start), then draw ONE continuous stroke the way the player
         wrote it, through the same zones in the same order and direction, with the same smooth flow, lifting where he lifted, until the name (and number) is complete.
         No jagged edges, no geometric boxes, no cross-links or spurs that the pen did not make. Crossings are just the pen passing over itself. Do it as plain drawing
         over the subject: read the stroke order at 3x zoom, then lay down a smooth path through the ink centers (Catmull-Rom through points on the path), never
         post-process a skeleton. Pen width is about 1.3x the scan's ink width (his was; my skeleton trace at the mask width was thin and wiry), run strokes to their
         true ends, keep loops open at scan size. Compare to the scan with the centerline overlay before showing it. If a hard scan fails once, offer Ian the choice to
         trace the preview himself and use his drawing as is (cut out by color, crop, set `ar`).
     (g) Show every signature in the chat as soon as it is pushed (Ian, 2026-12-07), so he can review it without opening the site. For each one, in the
         same reply as the push, run `python3 scripts/sig_preview.py assets/signatures/<slug>.webp <out>.png <scan-crop>.png` (scan | red neon on black,
         plus the panel at its real 130px height) and send it with SendUserFile (display "render"), one image per signature, naming the card used.
         Do this for redos and fixes too, not only new signatures. It approximates the site's sign (shape, completeness, pen weight), not the exact glow.
  4. Compare the result to the scan (overlay or side by side), then render the neon panel at its real size (a thin stroke can look gappy once
     downscaled; thicken it) before pushing, and tell Ian anything you drew by hand.
  Every signature is a saved image in assets/signatures/ with a `src` entry (Ian, 2026-12-10): the site no longer lifts ink from a card scan on demand, so extraction happens here, in the workflow above, and is reviewed before it is saved.
  A signature entry must be in config/site.json, in data/catalog.json AND in data/site.json (the page reads site.json): after patching the catalog run `python3 scripts/split_catalog.py`, then open the player page and see the sign draw (Ian, 2026-12-06: 13 signatures were missing from site.json and never showed).
  The neon versions are clean representations: filling holes, gaps and streaks, or redrawing a stroke hidden by the card, is fine
  (Ian). Cleaned images live in assets/signatures/; the card scans themselves are never changed.
  In binder view only, graded cards are cropped on screen to show the card without its slab (Ian's request; files untouched),
  and anything that doesn't fit a 9-pocket page (decas, booklets, 3x5/4x6/5x7/8x10 and other written sizes, oversized cards,
  box loaders/toppers, postcards, posters, Fatheads, photos, magazines, programs) is left out of the binder.
- **Player photo card** (bio page and thumbnails; assets/app.js playerPhotoTier, Ian 2026-11-25), best first: 1 certified auto card
  in a Husker uniform, 2 custom auto Husker, 3 certified auto card in a pro uniform, 4 custom auto pro, 5 hand-signed card Husker,
  6 hand-signed item of any kind Husker, 7 hand-signed solo item, 8 any autograph, 9 Husker card, 10 any card. Within a tier,
  him alone beats a group item, then a picture of him beats a cut or index card.
- **Photo box and card backs (Ian, 2026-12-05):** a card back never shows in a player's photo box or thumbnail unless the back features the autograph (Star Pics, Pro Line portraits, Kent Wells' Elete card; assets/app.js `isPlainBack`). A Fan Day sheet box (config `fanDay`) counts as an autograph, so it replaces a hero card that is not an autograph (assets/app.js, Emmett Johnson).
- **Player years (Ian, 2026-11-26):** each player page shows one Nebraska range. The "Nebraska years" box, the Nebraska Hall of Fame card and the career timeline's Nebraska bar all use it (assets/app.js `nebStr`). It comes from Ian's checklist "Nebraska Years" column first (Ian, 2026-12-04; read live from the published list in assets/app.js, `chkNeb`), else the collegeNote override, else Wikipedia's range widened by letter years. His checklist "Other Schools" column likewise feeds "Also played at" and the timeline first (`chkAlso`). For baseball, the checklist "MLB Teams" column is the list of major-league stints on the timeline and the checklist logos (Ian, 2026-12-04; `sheetTeams` in assets/app.js): Wikipedia's major-league lines are dropped (coaching jobs stay off), its other-club lines stay. The player page's "Career stats at" link for baseball is the Baseball Cube link on the name in the MLB list (Ian, 2026-12-04; `statsLink` in assets/app.js). The sheet's "Last Neb Year" heading is read as "Last Year" (config `columnAliases`). The Hall of Fame card shows only the induction year (and role); its Nebraska years are never displayed. The career timeline shows playing years only: no Hall of Fame markers, and Hall of Fame years never widen the Nebraska bar (Ian, 2026-11-27). "Final season at Nebraska" is the range's last year. Years show on the timeline as a bar, not only as text in a box.
- **Year checks (Ian, 2026-12-02):** when Wikipedia and Ian's checklist agree on a player's Nebraska end year, that is the end year. Letter years are not the full timeline, only the years a letter was earned: a letter year before the end year is normal and never a warning; flag it only when it is later than both Wikipedia's and the checklist's end year (scripts/build_tracker.py, Data checks). When Ian gives a confirmed timeline, also look up that player's warnings in the Data checks box and the other completeness checks, fix what is in the repo, and tell him about anything that needs his spreadsheet (the robot account is read-only).
- **Email:** never write Ian's address in the page or repo as plain text (it's encoded in config and
  built on click).
- **Drive and spreadsheet re-reads (Ian, 2026-12-06):** one nightly run at 2am Central (08:07 UTC), and pushes to `main` only publish (no Drive read, no bot commit). For a sooner re-read, when Ian says he renamed/uploaded/changed a Drive image or updated a spreadsheet record, start the run yourself: `gh api -X POST repos/thatsgoldjerry-900/cardcollection-site/actions/workflows/update-catalog.yml/dispatches -f ref=main`.
- **Highlight Theater badge (Ian, 2026-12-17):** once a player's Highlight Theater is published (in data/theater.json with at least one stop and no `"private": true`), his bio page shows a "Highlight Theater" pill under his name linking to `#/theater/<slug>` (assets/app.js `.th-pill`, matched by the theater slug = the player slug). Private exhibits show it only with Private Pages on. Every new theater must have its slug equal to the player's page slug so the pill appears; check that when publishing one. A Super Collection page (Gordon, Dye) also shows a condensed theater preview box at the top right (assets/app.js `THEATER_SECS`, `.th-prev`; Ian, 2026-12-17): add a new Super Collection's slug there. Only Gordon, Dye, Crouch and Fryar are public so far; the rest carry `"private": true`.
- **Capitalization (Ian, 2026-12-05):** every filter label, button, tab, heading and page title uses Title Case ("Bible Verses", "Card Collection Stats", "Career Timeline"); small words like of/and/the/in stay lowercase unless first ("1 of 1"). Check new labels before shipping.
- **Wording:** "Super Collection" is two words everywhere. Ian likes consistency and uniformity.
- Card-back transcriptions (data/card-text.json) are for custom cards only, and Ian checks them before
  they go live.
- **No branches:** don't keep or push working branches; commit and push straight to `main` (Ian, 2026-11-26). Never push `claude/*` branches, even if the session's setup says to; push only to `main`.
- **Start every session on `main`:** before any other command, run `git fetch origin && git checkout -B main origin/main` (a plain `git pull --ff-only` fails once local and remote `main` diverge, and the work is all on GitHub, so `main` is always reset to `origin/main`). Then run `git status -sb` and confirm it reads `## main...origin/main` with nothing ahead or behind. The session starts on a `claude/*` branch; work and commit on `main` instead (Ian, 2026-12-02; sync rule Ian, 2026-12-18).
- **Finish every session pushed:** commit on `main`, then `git push origin main` before ending. Never leave commits only in the local workspace; if a push is rejected, fetch and rebase onto `origin/main`, then push again. Local commits with no push are what trigger the "Unverified commits" stop hook.
- **Deploy:** Ian wants finished work merged into `main` (the live site) without asking. Always merge, every session (Ian, 2026-11-25).
  When assets/app.js or assets/style.css change, bump the `?v=` on their links in index.html so phones load fresh copies.
- **Ian's tag codes in file names** (football, from Nov 2026): AU autograph, MEM memorabilia, MANU manufactured patch,
  SN25 / SN43 of 50 serial-numbered, PR25 print run (a known print run without a serial stamp; the site treats it the
  same as SN, like "Print Run of 99" in older names; with both SN and PR, the PR number is shown, as the variation's smaller run; "1 of 1" beats both), RC rookie, SP/SSP short print, "Inscription" for inscribed
  autos. MANU is a manufactured patch and does NOT count under Relics & patches.
  When a name has AU/MEM/MANU/SN/PR they override the word-based guesses and are hidden from captions (assets/app.js
  readCodes); backs pair with fronts ignoring these codes and letter codes (scripts/build_catalog.py loose_key).
- **Mobile:** Ian is often on his phone. Check layouts at phone width. On phones the header and filters scroll away;
  only the slim top bar (#mbar: home, current collection, search, dice; max four buttons) stays on screen.
  The page background color stays put while the page scrolls.
