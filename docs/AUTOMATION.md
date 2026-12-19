# Automation: the workflows that keep the site running

Everything below runs on GitHub Actions. None of it needs a Claude session. Claude sessions only build or change these
workflows, or start a run by hand. Read this before changing any workflow or script it names. For where each page, data file and script lives, see `docs/SITE-MAP.md`.

## The workflows

| Workflow file | When it runs | What it does | Gate (stops before publishing or committing) |
|---|---|---|---|
| `update-catalog.yml` ("Update cards and publish") | Nightly at 2am Central (08:07 UTC) and by hand; pushes to `main` just publish | Rebuilds the card list from Google Drive, the private lists, the rainbow and tracker data, and publishes the site to GitHub Pages | `catalog_gate.py`: stops if the card count drops more than 3% or the list is empty. Manual runs can set `allow_card_drop` for a deliberate removal. Stale push publish (Ian, 2026-12-19): a push run skips its deploy if `main` has moved on since its commit, so an older push run can't overwrite a newer card list; scheduled and by-hand runs always deploy. |
| `refresh-players.yml` ("Refresh player bios and stats (weekly batch)") | Mondays 09:23 UTC, and by hand (input `batch_size`, default 25; or input `slugs`, e.g. `grant-simmons,herschell-turner`, to build just those players from Wikipedia with no College Football Data calls, for a player newly added to a list). **Scheduled runs paused until January 2027** (API quota; the `when` job skips them and they resume by themselves) | Picks the batch: 15 of the 25 are active pros (`proLast` within the last two seasons, oldest `checked` first) and 10 are the oldest `checked` overall (never-checked first). Refreshes only those with Wikipedia and College Football Data (`build_players.py --slugs=...`), then re-adds the letter years, college fills and baseball stats, and sets `proLast`. Everyone else's data is left as it is. | `players_gate.py`: stops if players disappear, the file is empty, or any field that had a value loses it. Then `privacy_check.py`. **Never commits.** `players_diff.py` writes a before/after report (`report.md`, `report.json`) and the run saves it with the refreshed file as the artifact `refreshed-player-data` (kept 60 days) for a person to review and commit by hand. No email is sent. |
| `instagram-post.yml` ("Post a card to Instagram") | 14:17 and 00:43 UTC daily (about 8:17am and 6:43pm Central), and by hand (input `dry_run`, default on) | `scripts/instagram_post.py` picks one Husker card from `data/catalog.json` per `config/instagram.json` (pool: `cardIds`, else `players`, else `sections`; no repeats until the pool is used up), puts the watermarked scan whole on a 1080x1350 canvas in the site's dark Husker color (#0b0b0c), hosts it briefly as an `ig-queue` release asset, posts it through the Instagram Graph API, deletes the asset and logs the card in `data/instagram-log.json` (commit marked `[skip ci]`) | With no `IG_USER_ID` / `IG_ACCESS_TOKEN` secrets, or on a dry run, nothing is published: the post is saved as the `instagram-post` artifact. Posts only ever show card names (public data) and never private notes. | Multi-account (Ian, 2026-12-17): one config file per account (`config/instagram.json` = Husker account, `config/instagram-gordon.json` = Alex Gordon cards only, account `ALEXGORDONCOLLECTOR`), each with its own `crons` (the workflow matrix runs a config only when the firing cron is in its list), `pool` and `log` (`data/instagram-log*.json`). By hand, inputs `config` (path or all) and `card_id` pick the account and an exact card; `probe` asks Instagram to accept the image without publishing.
| `qa-review.yml` ("QA review") | Every push or pull request that touches site files, data or scripts | `privacy_check.py` (no email addresses, private-note phrases or sold/gifted cards in public data), `data_drift_check.py` (every merged copy in players.json still matches its source file) and `site_check.js` (main pages and card set/rainbow buttons at phone and desktop widths, no JavaScript errors) | Fails the run if any check fails |
| `dead-links.yml` ("Dead links") | Tuesdays 10:41 UTC, and by hand | `check_links.py` checks the outside links, writes `data/link-check.json`, and lists broken links in the run summary | Fails the run if any link is broken. Does not commit. |
| `perf-budget.yml` ("Performance budget") | Pushes and pull requests that touch assets, data or scripts | Rebuilds the minified files, fails if they're out of date, and checks file sizes against `scripts/perf_budget.py` | Fails if a file is over budget |

## Secrets the workflows need

- `GOOGLE_SERVICE_ACCOUNT_JSON`: read-only Google Drive access, used by `update-catalog.yml` and `refresh-players.yml`.
- `CFBD_API_KEY`: College Football Data, used by `refresh-players.yml`. Without it, football stats are missing. The monthly call quota ran out on 2026-12-05: no CollegeFootballData or CollegeBasketballData calls until January 2027 (Ian).
- `GOATCOUNTER` (the token; the script reads it as the GOATCOUNTER_TOKEN variable): GoatCounter API token (Settings → API, "Read statistics"), used by `update-catalog.yml` step "Top pages from GoatCounter" (`scripts/goatcounter_top.py` → `data/top-pages.json`, shown in the Top Pages box on the Site Completeness page). Without it the step does nothing and the box says no counts are saved yet. Aggregate page paths and view counts only; the file is committed by the "Save the updated card list" step.

- `IG_USER_ID_<TAG>`, `IG_ACCESS_TOKEN_<TAG>` (one pair per account; `config/instagram.json` `account` picks the tag, now `HUSKERCARDCOLLECTOR`; a new account's pair is also listed in the workflow's env block): Instagram API with Unified login (EAA token, graph.facebook.com; set repo variable IG_GRAPH to change the host), used by `instagram-post.yml`. No Facebook Page needed. Needs an Instagram Business or Creator account and a Meta app with the Instagram product and `instagram_business_content_publish` permission; the token is a long-lived Instagram user token, valid 60 days and refreshable (Ian renews the secret; a post failing with an auth error means it expired). Never put them in the repo or a chat. The image link is a GitHub release asset, which Meta must be able to fetch: if the first live post fails on the image, change that first.

## Rules these workflows follow (Ian's rules, see CLAUDE.md)

- **Researched data is never rewritten automatically.** `data/players.json` is built from scratch by `build_players.py`,
  so the refresh only saves its result as an artifact. A person reviews it and commits by hand.

- Commit and push straight to `main`. Never a `claude/*` branch.
- Never print spreadsheet data, private notes or emails in logs or summaries. Checks print counts and file names only. The dead-link summary prints public URLs and the page they appear on.
- Nothing is committed when a gate fails, so the site keeps its last good version.
- Each weekly batch refreshes 25 players: 15 go to active pros (`proLast` within the last two seasons, oldest check first), 10 to the oldest checks overall, so the full list of about 1,200 still takes roughly a year and active players come round about every five weeks. Each
  player's `checked` date is updated when refreshed, so the rotation keeps going. A full re-fetch is a separate, manual run.
- The weekly batch also sets `proLast` (last pro season) for pro players, using `scripts/pro_seasons.py`. Baseball and
  basketball use the Wikipedia team history. NFL players use the same sources as the site's career timelines: Wikipedia
  team history, years in Ian's notes that name an NFL team, and Pro Football Archives years. The active pool is players with `proLast` within the last two seasons; the weekly batch uses it (see above). Players with no pro years stored are left out until their years are added.
- No workflow sends email. The weekly report is read from the run's artifact. An email route (a Claude scheduled task
  or a mail-service key in GitHub) was considered and dropped for now, since the work must not depend on a paid Claude
  subscription.
- `data/lists/` is never committed. It's rebuilt in each run and is in `.gitignore`.

## Scripts behind the workflows

- IndexNow (Ian, 2026-12-16): `indexnow.py`. In nightly and by-hand `update-catalog.yml` runs, the build job lists the sitemap pages whose content changed since the last run (`plan`; hashes ignore dates; saved in `data/indexnow-state.json` by the Save step) and the deploy job sends them to api.indexnow.org after the deploy (`ping`). The key is the root file `<32-hex>.txt`. Push runs do nothing. Pages sent before that have left the sitemap (the plain `nfl-huskers/` copies, which redirect to their real page; Ian, 2026-12-18) are sent once more, then dropped from the state. Never fails the deploy; if the ping fails, those pages are not resent until they change again (delete `data/indexnow-state.json` to resend everything).
- Data builds: `build_catalog.py`, `split_catalog.py`, `build_theater.py` (Highlight Theater index, right after `split_catalog.py`), `build_lists.py`, `build_players.py`, `build_baseball_stats.py`, `build_college_stats.py`, `build_college_fills.py`, `build_team_logos.py`, `build_sports_team_logos.py`, `build_static_pages.py`, `build_route_pages.py`, `build_rainbow_wants.py`, `build_chases.py`, `build_tracker.py`.
- Checks: `privacy_check.py`, `site_check.js`, `players_gate.py`, `data_drift_check.py`, `logos_file.py` (shared helper for `data/logos.json`), `field_map.py` (writes `docs/FIELD-MAP.md`), `catalog_gate.py`, `check_links.py`, `launch_checks.py`, `perf_budget.py`.
- Minified files: `minify_assets.sh` (terser and clean-css, tools kept in `.tools/`).

## What a player's bio page is built from

The weekly refresh gathers these parts. It never writes the text itself: bios come from Wikipedia (credited), stats
from College Football Data, and everything else from Ian's own lists and the sources below.

| Part of the page | Where it comes from | Built by | Stored in |
|---|---|---|---|
| Name, position, bio facts, Wikipedia link and text (sports content only) | Wikipedia | `build_players.py` | `data/players.json` |
| Football college stats by season | College Football Data (season totals) | `build_players.py`, then `college_from_games.py` (box scores fill gaps) | `data/players.json` |
| Football college stats filled from box scores or the record book | College Football Data game data, Nebraska record book PDF (manual runs) | `college_from_games.py`, `college_from_recordbook.py`; saved by `build_college_fills.py` | `data/college-fills.json`, merged into `data/players.json` (`college`, `collegeSource`) |
| Nebraska years (one range per player) | Wikipedia range, letter years from the University's lists, roster years from College Football Data, or Ian's hand-written line | `build_letter_years.py`, `build_roster_years.py` | `data/letter-years.json`, `data/roster-years.json`, merged into `data/players.json` |
| Final season, games, what's signed | Ian's Nebraska and pro checklist | `build_players.py` (reads `data/lists/husker-pros.json`) | `data/players.json` |
| Minor league, independent, college and MLB tables | `data/baseball-stats.json` (hand-checked entries marked `hold` stay out) | `build_baseball_stats.py --merge` | `data/players.json` as `baseballStats` |
| College stat tables for baseball and basketball (season rows plus a calculated Total row) | The University of Nebraska's baseball All-Time Player Statistics PDF and basketball Individual Career History (huskers.com), parsed by hand-run `college_stats_from_files.py` | `build_college_stats.py --merge` | `data/college-stats.json`, merged into `data/players.json` as `collegeStats` |
| NFL team years, where Ian's notes give none | Pro Football Archives | `pfa_team_years.py` (manual: it needs a list of players still missing years, which no script produces yet) | `data/team-years.json` |
| NFL games this season (splits the private "Huskers in the NFL" page into played vs. everyone else) | Wikipedia infobox career totals now minus the article as of September 1 (revision API) | `nfl_season_games.py` (nightly and by-hand catalog runs, never blocks the deploy; derived, safe to rebuild) | `data/nfl-season.json` |
| Hall of Fame entries | Nebraska Football Hall of Fame (huskers.com), Pro Football Hall of Fame links | committed file | `data/hall-of-fame.json` |
| Team logos on career timelines | Wikipedia (cached) | `build_team_logos.py` (in the catalog pipeline) | `data/logos.json` ("era" part; "clubs" is built by `build_sports_team_logos.py`, "site" is edited by hand) |
| Cards and photos on the page | Google Drive scans | `build_catalog.py` (catalog pipeline) | `data/catalog.json` |

Order matters: `build_players.py` rewrites `data/players.json` from scratch, so every merge runs after it. The weekly batch runs `build_letter_years.py`, `build_college_fills.py --merge`, `build_college_stats.py --merge` and `build_baseball_stats.py --merge` right after it, then `data_drift_check.py` (the QA workflow runs it too). `build_players.py` also re-runs the letter, roster, college-fill and college-stats merges itself. A push to `main` then rebuilds
the player pages (`build_static_pages.py`) in the catalog pipeline.

Known gaps:
- Roster years (`build_roster_years.py`) need a separate full run, and the gate would need to allow it. The box-score and
  record-book college fills (`college_from_games.py`, `college_from_recordbook.py`) are manual too, but their results are saved in
  `data/college-fills.json` and put back after each refresh.
- NFL team years from Pro Football Archives don't refresh weekly yet.
- Hall of Fame entries come from a committed file, so updating them is manual.
- The gate catches lost players and lost fields. It doesn't check other kinds of wrong data.

## Changing an agent

1. Edit the workflow or script in a branch-free commit to `main`, as usual.
2. If the change touches site files, the QA review runs on it automatically.
3. To test a scheduled workflow now, start it by hand: Actions tab, pick the workflow, Run workflow. In this session, use the REST API (`gh api repos/<owner>/<repo>/actions/workflows/<file>/dispatches`), since `gh workflow run` needs GraphQL.
4. Check the run summary before assuming it worked.

## Not built (decided against)

- A bio-writing agent. Ian's rules require sourced text, so bios come from Wikipedia through the script. The agent gathers the parts (above), it doesn't write any text.
- Separate tracker and link agents. These run inside the existing workflows.
