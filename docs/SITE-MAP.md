# Site map: where everything lives (start here)

For a new chat. Read `CLAUDE.md` (Ian's standing rules) first, then this file. Other docs, and when to read them:

| Doc | Read it when |
|---|---|
| `CLAUDE.md` | Always. Ian's rules: privacy, sources, what to hide, deploy to `main`. |
| `docs/SITE-MAP.md` (this file) | Always. Where each piece of information is built, stored and shown. |
| `docs/AUTOMATION.md` | Before changing any workflow, gate or script they run. |
| `docs/FIELD-MAP.md` | Before touching a player field. Generated: field → source file → writer script → app.js lines. |
| `docs/DATA-AUDIT.md` | For the history of the 2026-11-30 data audit (overlaps, conflicts, what was fixed, what is open). |
| `docs/CHECKLIST-DETAILS.md` | Only when working on a feature it covers (launch items). Don't volunteer it to Ian. |
| `README.md` | Ian's own how-to: adding cards, hosting, running locally. |
| `LAUNCH-CHECKLIST.md` | Only if Ian asks for it. |

## How the site works

A static site on GitHub Pages: `index.html` + `assets/app.js` (vanilla JS) + `assets/style.css`. **The browser builds the pages**
from JSON in `data/`. `index.html` loads the minified copies `assets/app.min.js` and `assets/style.min.css`, built by
`scripts/minify_assets.sh` (CI fails if they're stale). After changing `app.js` or `style.css`: run the script and bump the `?v=` on both
links in `index.html`. `sw.js` is the service worker (data files show from the phone first, then refresh). `404.html` hands any unknown
address to the site.

Cards come from Google Drive file names (`scripts/build_catalog.py` → `data/catalog.json`); `scripts/split_catalog.py` writes the small
`data/site.json` (settings, collections, photos) that the first screen needs.
A collection's `driveFolderName` is a folder the robot finds by name; a path such as `Wantlist/Alex Gordon` (the Want List page) picks a folder inside another, for a name shared with another collection.

### Pages (hash routes in `assets/app.js`, the `route()` function near the end of the file)

| Address | Function | Data it reads |
|---|---|---|
| `#/` home, `#/cards` | `home`, `cardsHome` | `data/site.json`, `data/catalog.json` |
| `#/c/<slug>`, `#/customs`, `#/all`, `#/rarest`, `#/duplicates`, `#/recent`, `#/search` | `collection` | `catalog.json`, `logos.json` ("site"), `config` sections via `site.json` |
| `#/checklist[/tier-2 \| tier-3 \| mlb \| nba]` | `checklist` | `data/lists/husker-pros.json` (private, CI only), `players.json`, `logos.json` ("clubs") |
| `#/nfl-huskers` | `hub` | same lists, `players.json` |
| `#/nfl-teams[/<team>]` | `nflTeams` | `nfl-teams.json`, `team-years.json`, `logos.json` ("era") |
| `#/huskers-in-the-nfl`, `#/husker-faq` (Private Pages until Ian approves; no real address or sitemap entry yet) | `prosPage`, `faqPage` (answers from `prosFacts`/`prosQA`, counted at runtime) | the private lists, `players.json` (proLast, NFL draft line, positions), `hall-of-fame.json` ("pro"), `team-years.json` ("drafts"), `positions.json`, `nfl-teams.json`, `nfl-season.json` (this season's games, `nfl_season_games.py`: splits the season list into "Played in the NFL" and "Also With an NFL Team") |
| `#/huskers-in-mlb`, `#/huskers-in-mlb/minors` (Private Pages until Ian approves) | `mlbPage` (facts from `mlbFacts`, FAQ answers `mlbQA`, also shown in `#/husker-faq`) | the MLB list (Ian's "MLB Teams" column first, else Wikipedia Teams lines), `players.json` (MLB debut, stats, awards), `logos.json` clubs, `positions.json`; the minors view reads a future `baseball-minors` list (`MINOR_LIST`) and shows Coming Soon until it exists |
| `#/husker-stats` (Private Pages until Ian approves) | `statsHubPage`: Nebraska-only career totals added up in the browser (`hsTotals`), filtered by category, position, years, minimum and name | `husker-research-stats.json`, `players.json` (page links, record-book seasons), `positions.json` |
| `#/player/<slug>` | `player` | `players.json`, `hall-of-fame.json`, `card-text.json`, `catalog.json`, `logos.json`, `team-years.json`, `nfl-teams.json`, the private lists (ProBallers ids, notes) |
| `#/player-cards/<slug>`, `#/set/<id>`, `#/letters[/<id>]` | `playerCardsPage`, `setPage`, `allLettersPage` | `catalog.json` |
| `#/rainbow/<id>`, `#/chase/<slug>` | `rainbow`, `chasePage` | `rainbow-wants.json`, `chases.json`, `data/tcdb/*.json` |
| `#/theater`, `#/theater/<slug>` | `theaterPage` → `assets/theater.js` (loaded only there; see `docs/THEATER.md`) | `data/theater.json`, `data/theater-built.json` (never the full catalog) |
| `#/dye-career` | redirects to `#/theater/jermaine-dye` | |
| `#/stats`, `#/stats/players`, `#/tracker` | `statsPage`, `statsPlayers`, `trackerPage` | `tracker.json` (which embeds the launch-check and link-check results), `data/lists/inventory-stats.json` (private) |
| `#/media`, `#/about`, `#/picks` | `media`, `aboutPage`, `picksPage` | `config/site.json` |
| `#/card/<id>` | (opens a card over its collection) | `catalog.json` |

Crawlable copies: `build_static_pages.py` writes plain HTML player and list pages plus `sitemap.xml`; `build_route_pages.py` writes a copy of
`index.html` at each real address. These folders (`c/`, `player/`, `players/`, `nfl-huskers/`, `checklist/`, `site-map/` (the HTML site map, from `build_route_pages.py`), …) are built by CI and are in
`.gitignore`, never committed.
The plain pages (`nfl-huskers/`, `players/`) name their real page (`player/<slug>/`, `checklist/…`) as canonical and send browsers on to it, so Google results open the real site (Ian, 2026-12-18); they are left out of `sitemap.xml`, and `?plain` keeps a person on the plain copy.

## Data files (`data/`)

Rule for all of them: **never rewrite researched data automatically.** Edit hand-written files by hand; builders only touch their own file.
`update-catalog.yml` commits any change under `data/` that its build made (so `catalog.json`, `site.json`, `tracker*.json`, `logos.json` "era", etc.).

| File | What it holds | Written by | Hand-edited? |
|---|---|---|---|
| `catalog.json`, `site.json` | Every card (from Drive names) and the small core | `build_catalog.py`, `split_catalog.py` | no |
| `lists/*.json` | Ian's private spreadsheet lists (approved columns only) | `build_lists.py` in CI | **never committed** (`.gitignore`); locally fetch from the live site (README) |
| `players.json` | One page of facts per player (`players`, plus `cardPlayers` for custom-card pages) | `build_players.py` then the merges below | no: rebuilt, see "Player data" |
| `letter-years.json`, `letter-aliases.json` | University letter-winner years by player; name aliases and multi-sport players | `build_letter_years.py` (PDFs by hand), aliases by hand | aliases yes |
| `positions.json`, `position-overrides.json` | Position Filter groups per player (football QB, WR/TE, RB/FB, OL, DL, LB, DB, K/P/LS, CO; baseball C, 1B, 2B, 3B, SS, OF, P, CO; basketball G, F, C, CO). Menu on card pages, Husker Bios and the autograph lists (app.js `loadPositions`, `cardPositions`). Every football, baseball and basketball player has a position now | `build_positions.py` (reads players.json, pfa-bio, huskers-bio, huskermax-bio; run by hand after player data changes), fixes by slug in the overrides file | overrides yes |
| `top-pages.json` | Top 50 pages by views, last 30 days, from GoatCounter (counts only). Shown in the Top Pages box on `#/tracker` | `goatcounter_top.py` (nightly, needs the `GOATCOUNTER` secret) | no |
| `huskermax-bio.json`, `huskermax/games.json.gz`, `huskermax/posts.json.gz` | Saved copy of huskermax.com for local use, not shown on the site: football rosters by season with positions (1890 on), every game page (score, scoring plays, team and individual stats) and all site posts (recaps, postgame notes). The site does not load them | `huskermax_bio.py`, `huskermax_games.py` (one page per second; skip what is saved) | no |
| `roster-years.json` | CollegeFootballData roster seasons for players with no Nebraska range | `build_roster_years.py` | no |
| `college-notes.json` | Ian's hand-written Nebraska years and "also played at" lines | nobody (hand) | yes |
| `college-fills.json` | College stats filled from box scores or the record book | the two `college_from_*.py` scripts | no |
| `college-stats.json` | The University's season-by-season college tables for baseball (huskers.com all-time player statistics PDF, 1976-2024 rosters) and basketball (Individual Career History, Apr 2025): the files' counts with every rate and the Total row recalculated by us (corrections listed under `checks`); batting tables run G AB R H 2B 3B HR RBI SB CS BB K AVG SLG then fielding, columns any season lacks dropped, OBP and OPS only where the hand-checked card-back College table in `baseball-stats.json` supplies OBP (the file has no HBP/SF), and that duplicate card-back table is then hidden (Ian, 2026-12-04); shown on the bio instead of Wikipedia's college table (2026-12-04) | `college_stats_from_files.py` (manual: needs the PDF and HTM) | fixes yes (`FIXES` in the script) |
| `husker-research-stats.json` | Ian's compiled Husker football season stats (media guides, newspapers, box scores; 1952, 1958, 1962-2026; bowls included), by slug, including players with no page yet, so a new player picks them up at the next build. Its values win over CollegeFootballData, box-score and record-book ones | `build_research_stats.py` (merge only; the file comes from Ian, replace it whole when he sends a new one) | no |
| `stat-bios.json` | "By the Numbers" write-up per player (Private Pages only), built by `scripts/build_stat_bios.py` (hand-written ones: `stat-bios-written.json`) |
| `baseball-stats.json` | Stat tables read from card backs (`hold: true` keeps one out until Ian checks it) | nobody (hand) | yes |
| `team-years.json` | NFL team years from Pro Football Archives where Ian's notes give none (`players`), the NFL draft line for players with no Wikipedia article (`drafts`), and whole NFL careers for players Wikipedia has none for (`careers`, hand-checked from PFA pages; 2026-12-04 sweep). Note: `pfa_team_years.py` rewrites only `players`, so it would drop `careers`; merge by hand | `pfa_team_years.py` (manual) | `careers` yes |
| `nebraska-seasons.json` | Nebraska team seasons for the player pages' "Huskers in his seasons" box: football (CollegeFootballData records, bowl scores and final AP rank; bowl names and conference finish from Wikipedia's seasons list), men's basketball (CollegeBasketballData, keyed by the year a season ends), baseball (Wikipedia's seasons list) | `build_nebraska_seasons.py` (manual; `--wiki-only` skips the APIs, which have a monthly call quota) | no |
| `nfl-teams.json` | The 32 franchises: names, nicknames, logo, colors | nobody (hand) | yes |
| `logos.json` | All team logos: `era` (past NFL names, other leagues), `clubs` (MLB/NBA and each player's clubs), `site` (team collection pages, Dye filter) | `build_team_logos.py` (era), `build_sports_team_logos.py` (clubs; its `MANUAL` dict holds logos Ian picked by hand, e.g. Colt .45s from `assets/logos/`, and is never pruned); site by hand | site, and `MANUAL` |
| `hall-of-fame.json` | Nebraska Football Hall of Fame (huskers.com) and Pro Hall of Fame links | nobody (hand) | yes |
| `card-text.json` | Transcriptions of custom card backs (Ian checks them before they go live) | nobody (hand) | yes |
| `rainbow-wants.json`, `chases.json`, `data/tcdb/*.json` | TCDb collection and want lists; chase pages | `tcdb_import.py` (CSV in; `all` mode reads the one-file TCDb export with Sport and List columns), `build_rainbow_wants.py`, `build_chases.py` | tcdb: import |
| `tracker.json`, `tracker-history.json`, `launch-checks.json`, `link-check.json` | Completeness tracker; launch and link results are inputs to `build_tracker.py` (the site fetches only `tracker.json`) | `scrape_tracker.js` + `build_tracker.py`, `launch_checks.py`, `check_links.py` (CI) | no |
| `lists-structure.json` | Shape of the private lists (no values) | `build_lists.py` | no |
| `logo-patches.json` | Ian's Logo Patches list for the private `#/chase/logo-patches` page (group, Have, logo, note); scans match by name, Have = owned but unscanned, No = needed | `logo_patches_from_xlsx.py` (manual, from his workbook) | no |
| `theater.json` | Highlight Theater exhibits: players, eras, YouTube moments, card ids (`docs/THEATER.md`) | nobody (hand) | yes |
| `theater-built.json` | The theater's card and bio index, from `theater.json` + `catalog.json` + `players.json` | `build_theater.py` (nightly, after the catalog) | no |

Docs generated from the code, never edited by hand: `docs/FIELD-MAP.md` and `docs/field-map.json` (`python3 scripts/field_map.py`).

## Config (`config/`)

- `config/site.json`: everything Ian edits: intro text, links, sections and Drive folder IDs, `cardPlayers`, `playerAliases`, `signatures`, `chases`, `media`, `tcdb` names, `awardsAdd`, `dyeStory`, contact (encoded, never plain). Keys starting with `_` are help text.
- `config/players.json`: which lists get player pages and Wikipedia article overrides (`overrides`, `"none"` drops a wrong match).
- `config/private-lists.json`: the approved private spreadsheet lists and ranges. The robot account is read-only; publish only what is listed here.

## Player data (the part most worth understanding)

Three layers, always in this order:

1. **Sources** (`data/*.json` satellites above, Ian's checklist, Wikipedia, CollegeFootballData). Researched and hand-checked values live here.
2. **Build:** `build_players.py` rebuilds `data/players.json` from scratch (Wikipedia, CollegeFootballData, Ian's list). It then re-runs the merges.
3. **Merges** copy each satellite back into `players.json`: `build_letter_years.py` (`letters`, `collegeNote`), `build_roster_years.py --merge` (`rosterYears`),
   `build_college_fills.py --merge` (`college`, `collegeSource`), `build_research_stats.py` (`college`, `collegeSource`; after the fills), `build_baseball_stats.py --merge` (`baseballStats`), `build_college_stats.py --merge` (`collegeStats`), `pro_seasons.py` (`proLast`).
   Exception (2026-12-04): the checklist's `Nebraska Years` and `Other Schools` columns are not copied into `players.json`; the player page reads them live from the published list (`data/lists/husker-pros.json`, rebuilt every run) and they rank first, so they can't drift. The sheet's `Last Neb Year` heading is renamed to `Last Year` by `columnAliases` in `config/private-lists.json`.
   The site reads **only the `players.json` copy** (plus `team-years.json` and `logos.json`, which are separate files).

Because step 2 rewrites the file, a value stored only in `players.json` and not in a satellite is lost on the next rebuild. To add a field:
give it a source file, a merge step run after `build_players.py` (in `build_players.py`'s closing list and in `refresh-players.yml`),
a check in `scripts/data_drift_check.py`, and a line in `docs/FIELD-MAP.md` (rerun `field_map.py`).

Safety nets: `players_gate.py` (no player or filled field may disappear), `data_drift_check.py` (each merged copy equals its source),
`privacy_check.py`. The weekly refresh never commits: its result is an artifact for a person to review.

Where each fact on a player page comes from: the table "What a player's bio page is built from" in `docs/AUTOMATION.md`, and per field in `docs/FIELD-MAP.md`.

## Scripts (`scripts/`)

| Purpose | Scripts |
|---|---|
| Card list | `build_catalog.py`, `split_catalog.py`, `catalog_gate.py` |
| Private lists | `build_lists.py` |
| Player data | `build_players.py`, `build_letter_years.py`, `build_roster_years.py`, `build_college_fills.py`, `build_research_stats.py`, `college_from_games.py`, `college_from_recordbook.py`, `build_baseball_stats.py`, `college_stats_from_files.py`, `build_college_stats.py`, `pfa_team_years.py`, `pro_seasons.py` |
| Logos | `build_team_logos.py`, `build_sports_team_logos.py`, `logos_file.py` (shared reader/writer for `data/logos.json`) |
| TCDb, chases, rainbow | `tcdb_import.py`, `build_rainbow_wants.py`, `build_chases.py` |
| Highlight Theater | `build_theater.py` |
| Crawlable pages | `build_static_pages.py`, `build_route_pages.py`, `make_preview_images.py` (link previews in `assets/previews/`) |
| Tracker and checks | `scrape_tracker.js`, `build_tracker.py`, `launch_checks.py`, `check_links.py` |
| Gates and tests | `players_gate.py`, `players_diff.py`, `data_drift_check.py`, `privacy_check.py`, `site_check.js`, `perf_budget.py` |
| Docs and build | `field_map.py`, `minify_assets.sh` |

## Workflows (`.github/workflows/`, details in `docs/AUTOMATION.md`)

- `update-catalog.yml`: pushes to `main` only publish (private lists are re-read, Drive and the data commit are skipped). The Drive re-read runs nightly at 2am Central and by hand when Ian says Drive or the spreadsheet changed: Drive → catalog → lists → static pages → deploy.
- `refresh-players.yml`: Mondays: 25 players (15 active pros, 10 oldest checks) refreshed, gates run, artifact only, nothing committed.
- `qa-review.yml`: privacy check, drift check, browser smoke test on every site change.
- `perf-budget.yml`: minified files current and under budget. `dead-links.yml`: Tuesdays, link check.

## Before you commit (checklist)

```bash
python3 scripts/data_drift_check.py && python3 scripts/privacy_check.py && python3 scripts/perf_budget.py
python3 -m http.server 8123 --bind 127.0.0.1 &      # then:
NODE_PATH="$(npm root -g)" node scripts/site_check.js http://127.0.0.1:8123/
```

If `app.js` or `style.css` changed: `scripts/minify_assets.sh`, bump `?v=` in `index.html`. If a player field or data file changed:
`python3 scripts/field_map.py`. Commit and push straight to `main` (never a `claude/*` branch). Pages that need the private lists
(checklists, team pages, player timelines) can't render locally without them: fetch them as described in the README, never commit them.

**Card Collection Stats tab (Ian, 2026-12-05):** `data/lists/inventory-rankings.json` (private, built by `scripts/build_lists.py` layout `rankings`, config `inventory-rankings` in `config/private-lists.json`) holds per-player card counts from the Husker Football, Baseball and Basketball Rankings tabs of Inventory Stats (name, total cards, chase cards without 1/1s, cards owned, chase %). `assets/app.js` (`RANK`, `myCardsHTML`) shows them in the player page's "Card Stats" tab (four stat badges), matched by name within the sport.

### huskers.com bio capture (data/huskers-bio.json)
Ian, 2026-12-07: one-off sweep of the huskers.com roster pages linked in the list (scripts/huskers_bio.py: Position, Height, Weight, Class, Hometown, Born from the bio text, page text). app.js uses it only where neither the bio nor PFA has a value. pfa-bio.json also holds 171 more players found through PFA's A-Z index (scripts/pfa_find.py -> data/pfa-find.json). FootballDB and ProBallers answer with a Cloudflare challenge and were not fetched; Sports Reference and the Baseball Cube are blocked by the network allowlist.

### PFA bio capture (data/pfa-bio.json)
Saved once by `scripts/pfa_bio.py` (one page per second, needs the private list for the links; do not re-run unless players are added): for every player whose list row links to a Pro Football Archives page, the born date and place, died, height, weight, position, high school, draft, college years, pro seasons and transactions (`pageText`, `seasons`). `assets/app.js` (`PFABIO`) uses it only where the bio has no value of its own (Born, Died, Height / weight, Position, High school, NFL draft); Wikipedia, Ian's checklist and the hand-checked files always win. Players whose link is FootballDB, huskers.com, Baseball Cube or Sports Reference are not covered (those sites are linked only, never scraped). Checked by `data_drift_check.py`.

**Time on site (Ian, 2026-12-17):** `timeOnSite()` in assets/app.js sends GoatCounter events `time-on-site/10s`, `30s`, `1m`, `3m`, `10m` once per visit when active time (tab visible) first reaches each mark. Each event count = visits that stayed at least that long. `goatcounter_top.py` skips events, so Top Pages is unaffected.

## Structured data (JSON-LD)

scripts/build_route_pages.py adds labels for search engines to the real addresses: an ItemList of the players on each `checklist/` page, and a Person (with Wikipedia as sameAs) plus a BreadcrumbList on each `player/<slug>/` page. index.html carries a WebSite label (`id="ld-site"`) that only the home page keeps. Public facts only: never notes or list columns. When the FAQ goes public, give it a real address and a FAQPage label built from the same answers.
