# Automation: the workflows that keep the site running

Everything below runs on GitHub Actions. None of it needs a Claude session. Claude sessions only build or change these
workflows, or start a run by hand. Read this before changing any workflow or script it names.

## The workflows

| Workflow file | When it runs | What it does | Gate (stops before publishing or committing) |
|---|---|---|---|
| `update-catalog.yml` ("Update cards and publish") | Every 6 hours, on pushes to `main`, and by hand | Rebuilds the card list from Google Drive, the private lists, the rainbow and tracker data, and publishes the site to GitHub Pages | `catalog_gate.py`: stops if the card count drops more than 3% or the list is empty. Manual runs can set `allow_card_drop` for a deliberate removal. |
| `refresh-players.yml` ("Refresh player bios and stats") | Mondays 09:23 UTC, and by hand (`refresh` = re-fetch everyone) | Reads the Nebraska player lists, fetches Wikipedia bios and College Football Data stats (`build_players.py`), merges the baseball stats, and commits `data/players.json`, `data/baseball-stats.json` and `data/team-years.json` | `players_gate.py`: stops if more than 2% of players disappear or the file is empty. Then `privacy_check.py`. Commits only if something changed. |
| `qa-review.yml` ("QA review") | Every push or pull request that touches site files, data or scripts | `privacy_check.py` (no email addresses, private-note phrases or sold/gifted cards in public data) and `site_check.js` (main pages and card set/rainbow buttons at phone and desktop widths, no JavaScript errors) | Fails the run if either check fails |
| `dead-links.yml` ("Dead links") | Tuesdays 10:41 UTC, and by hand | `check_links.py` checks the outside links, writes `data/link-check.json`, and lists broken links in the run summary | Fails the run if any link is broken. Does not commit. |
| `perf-budget.yml` ("Performance budget") | Pushes and pull requests that touch assets, data or scripts | Rebuilds the minified files, fails if they're out of date, and checks file sizes against `scripts/perf_budget.py` | Fails if a file is over budget |

## Secrets the workflows need

- `GOOGLE_SERVICE_ACCOUNT_JSON`: read-only Google Drive access, used by `update-catalog.yml` and `refresh-players.yml`.
- `CFBD_API_KEY`: College Football Data, used by `refresh-players.yml`. Without it, football stats are missing.

## Rules these workflows follow (Ian's rules, see CLAUDE.md)

- Commit and push straight to `main`. Never a `claude/*` branch.
- Never print spreadsheet data, private notes or emails in logs or summaries. Checks print counts and file names only. The dead-link summary prints public URLs and the page they appear on.
- Nothing is committed when a gate fails, so the site keeps its last good version.
- `data/lists/` is never committed. It's rebuilt in each run and is in `.gitignore`.

## Scripts behind the workflows

- Data builds: `build_catalog.py`, `split_catalog.py`, `build_lists.py`, `build_players.py`, `build_baseball_stats.py`, `build_static_pages.py`, `build_route_pages.py`, `build_rainbow_wants.py`, `build_chases.py`, `build_tracker.py`.
- Checks: `privacy_check.py`, `site_check.js`, `players_gate.py`, `catalog_gate.py`, `check_links.py`, `launch_checks.py`, `perf_budget.py`.
- Minified files: `minify_assets.sh` (terser and clean-css, tools kept in `.tools/`).

## Changing an agent

1. Edit the workflow or script in a branch-free commit to `main`, as usual.
2. If the change touches site files, the QA review runs on it automatically.
3. To test a scheduled workflow now, start it by hand: Actions tab, pick the workflow, Run workflow. In this session, use the REST API (`gh api repos/<owner>/<repo>/actions/workflows/<file>/dispatches`), since `gh workflow run` needs GraphQL.
4. Check the run summary before assuming it worked.

## Not built (decided against)

- A bio-writing agent. Ian's rules require sourced text, so bios come from Wikipedia through the script, not written by an agent.
- Separate tracker and link agents. These run inside the existing workflows.
