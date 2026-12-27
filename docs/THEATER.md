# Highlight Theater (`#/theater`)

A few players shown as museum exhibits: a lobby (`#/theater`), one exhibit page per player (`#/theater/<slug>`), and a
full-screen theater where YouTube highlights play on one side and the cards for each moment sit on the other.

## Files

| File | What it is |
|---|---|
| `data/theater.json` | The exhibits. **Edit by hand.** Its `_schema` key explains every field. |
| `data/theater-built.json` | Built by `scripts/build_theater.py`: the file name, resource key and back scan of each card the exhibits name (from `data/catalog.json`) and the Wikipedia intros (from `data/players.json`). Lets a theater page skip the 700 KB card list. Never edit. |
| `assets/theater.js`, `assets/theater.css` | The pages and the theater. Minified to `theater.min.js` / `theater.min.css` by `scripts/minify_assets.sh`. |
| `assets/app.js` (`theaterPage`, `THEATER_API`, `THEATER_V`) | The route, the Explore menu link, and the lazy loader. Hands the theater the site's watermark (`marked`), file-name reader (`parse`) and card viewer. |

Nothing theater-related loads on other pages. On a theater page: `theater.min.js` (~9 KB gzip), `theater.min.css` (~4 KB),
the two JSON files (~6 KB gzip together), and card thumbnails as they scroll into view. The YouTube IFrame API and the video
load only when the theater opens; hovering a play button warms the connection first.

## Adding players 4 to 10

1. Add an object to `players` in `data/theater.json` (copy an existing one). Required: `slug`, `name`, `sport`, at least one era.
   - `bio`: `"wikipedia"` uses the sports-only intro from the player's page in `data/players.json` (its `playerPage` slug, else `slug`),
     credited. `"dyeStory"` uses Ian's own words from config `dyeStory`. Leave it out for no bio. Custom-written text must rest on facts on file (CLAUDE.md).
   - `bg`: `royals`, `red` or `lions` (the page and accent colors).
   - Cards are named by their **Drive file id** (the first field of each card in `data/catalog.json`, also the end of the site's
     `#/card/<id>` address), so renaming a file in Drive doesn't break the exhibit. Front/back, grade, print run, AUTO and relic are read from
     the file name. Optional per card in an era: `note`, `provenance`, `condition` (overrides the grade from the name).
   - Moments: `youtubeId` is the 11 characters after `watch?v=`. `startSeconds` / `endSeconds` cut a range from a longer video
     (`endSeconds: null` plays to the end). Moments play in the order listed: keep them chronological. Each moment's `cards`
     cycle on the stage during the clip, each getting an equal share of it.
   - A moment with no `youtubeId` is "cards only" (Alex Gordon's draft and rookie-card moments): a clock stands in for the video and it shows all its cards side by side and auto-advances after 30 seconds (or set `durationSeconds`).
   - Check that a video allows embedding (some MLB and network uploads don't). The theater shows a "Watch on YouTube" link and moves on
     if one refuses, but a working clip is better: `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<id>` answers 401
     for videos that can't be embedded, but a 200 there is not enough: some owners allow embedding only on their own sites (Fryar's Hail
     Mary and three NFL uploads passed oEmbed and still would not play here, 2026-12-11). Also fetch the embed page with a referer and
     keep the clip only when it says OK:
     `curl -s -H "Referer: https://ianbadeer.com/" https://www.youtube.com/embed/<id> | grep -o 'previewPlayabilityStatus\\":{\\"status\\":\\"[A-Z_]*'`
     (`OK` plays; `UNPLAYABLE` is blocked off YouTube).
2. Run `python3 scripts/build_theater.py --strict`. It checks the file (ids, eras, times, YouTube ids) and rewrites
   `data/theater-built.json`. Fix every ERROR and warning.
3. Commit both JSON files. The nightly catalog run rebuilds `theater-built.json` after the card list, and `data_drift_check.py`
   fails if it was forgotten.

The lobby filters by `sport` and sorts curated / A–Z / most moments / most cards; it's laid out for 2 to 10 exhibits.
There are 10 now (2026-12-11): Gordon, Dye, Frazier, Johnny Rodgers, Roger Craig, Mike Rozier, Irving Fryar, Eric Crouch, Roy Helu and
Ameer Abdullah, so a new one means replacing one. The data budget in `scripts/perf_budget.py` (gzip, 40 KB) is sized for 10.

## Card pictures

Scans come from Google Drive like everywhere else. Thumbnails are 400px with the CSS IANBADEER.COM mark (like grid cards); the big card on
the stage is the watermarked copy the card viewer uses (`marked()` in app.js), 1000px (600px with Data saver), shown in one step.
A card id that isn't in the card list (sold, deleted, typo) shows a "Scan Coming Soon" placeholder; a card with no back scan shows
"No Back Scan" and its Flip button is off. To use a `.webp` scan that isn't on Drive yet, upload it to the Drive folder: the
site has one image pipeline and every card must carry the watermark.

## Checking performance

- `python3 scripts/perf_budget.py`: `theater.min.js`, `theater.min.css` and `data/theater*.json` have their own budgets; `app.min.js` grew by 0.4 KB.
- Browser DevTools, Network tab, on `#/theater`: no `catalog.json`, `players.json` or YouTube requests until a play button is used.
- Performance tab while the theater plays and you tilt a card: no long tasks, no layout/paint storms (tilt, flip, progress bars and
  modal transitions change only `transform` / `opacity`; the poll runs every 250 ms only while a video plays).
- Memory: open and close the theater several times; the heap should return to where it was (player, timers and listeners are
  removed in `closeTheater()`, and `unmount()` runs on every route change).
- `node scripts/site_check.js http://127.0.0.1:8123/` covers `#/theater` and an exhibit at phone and desktop widths.

## Controls

Esc closes; ← / → previous / next moment; ↑ / ↓ previous / next card; Space plays / pauses; F flips. The phone's Back button
closes the theater. Flipping, stepping cards, tapping the card or opening Card Notes pauses auto-sync; Resume Sync (or choosing a
moment) returns the stage to the video.

Zoom (up to 4x): pinch on phones and tablets; on desktop the slider under the card with − / + and Fit, trackpad pinch or
ctrl+scroll over the card, and the + / − / 0 keys. Zoomed in, drag to look around; the card box clips the card. Zooming draws a flat copy
of the card (`.th-zview`) laid out at the zoomed size and moved with translate3d only, never `transform: scale` (the browser would stretch a
bitmap drawn at normal size and blur it). A quarter second after the zoom settles, the watermarked copy is swapped for the size the screen
needs (card width × zoom × device pixel ratio): 1000, 1600, 2400 or 3200px (2400px at most on phones), each fetched once and cached. A tap flips only at Fit; zooming pauses auto-sync; a new card or a flip resets it.

Flip: the side turned away is hidden with `visibility` at the half-way point of the turn (an even ease makes that exactly .3s), not
only with `backface-visibility`, which Safari doesn't apply to a face's own picture layer (the front used to show through the back there).
