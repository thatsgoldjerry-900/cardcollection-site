# Launch checklist (open items only)

Claude: read this only when Ian asks for it (what's left, to-dos, launch). Not loaded by default each session. Bring up the switch lists when he's ready to publish.
Full details, finished items and feature notes: docs/CHECKLIST-DETAILS.md (read only when working on that feature).

## Ian's to-dos
- [ ] Turn off downloads in the shared Drive folders (Share settings, untick "Viewers and commenters can see the option to download, print, and copy").
- [ ] Set up GoatCounter (goatcounter.com), then send Claude the site code for `analytics.goatcounter` in config/site.json.
- [ ] Decide: build the watermark into the grid pictures? (Review before launch; extra load on phones.)
- [ ] Finish the image renames (consistent set names). No file names should say "Sold to" except possibly a custom card (checked 2026-12-11: none in the catalog).
- [ ] Scan certified autograph cards with no scan yet (names in details file), and the front of 2008 TK Legacy #AA4 Johnny Rodgers.
- [ ] Check the new Detroit Lions and Nebraska Other Sports pages after the next update.
- [ ] Hand-match the ~49 teams without a logo (exact Wikipedia article names).
- [ ] Fan Day: only the 2023 roster card (2 players) is left; the 2009, 2010 and 2015 pages are done.
- [ ] Build an updated Want List and put it in the new Drive folder structure. The Want List is the one section still pointing at the old Drive folders (`want-list` in config/site.json); once it's in place, tell Claude to repoint it.
- [ ] When all re-uploads are done, remove "freshUploadDate" from alex-gordon, jermaine-dye, royals, husker-baseball in config/site.json.
- [ ] Check the numbered cards that look like real autographs but have no `AU` tag (37 names, list in details file). Add `AU` to each file name that is a real auto; the site tags Auto only from `AU` (Ian, 2026-12-11).
- [ ] GitHub shows 16 catalog-bot commits on main as Unverified (the Google robot's catalog Action). Decide whether to sign them with a key for the robot or yourself; do not re-attribute them to Anthropic.

## Before the switch
- [ ] After the Want List moves, confirm nothing else still reads the old Drive structure (`driveRoot`), and that no scan is uploaded twice. (The Dirty/Button/Nameplate tags are done.)
- [ ] A plain crawlable page for every player; keep old `#/` links working.

## The switch

## After the switch
- [ ] Bing Webmaster Tools (optional; Google Search Console is done 2026-12-16, sitemap accepted): submit the sitemap (incl. /nfl-huskers/ pages).
- [ ] Get linked (podcasts, Instagram, TCDb, Husker communities, nflhuskers.com); test shared links (text, Facebook, Instagram).
- [ ] Archive the old Google Site.

## No rush
- [ ] Short huskers.com summaries for Tier 2/3 players with no Wikipedia article (305).
- [ ] Neon signatures (108 live): add only from signatures Ian cleans up or cards he names.
- [ ] Daily Instagram post of one card (Ian, 2026-12-16; try later). A GitHub Action picks a card (skip "sold"/"gifted to", 2nd/3rd copies, private items), puts the unaltered watermarked scan on a 1080x1350 scarlet/cream canvas, writes the caption from the card's name/set/player plus its page link (no custom bios), and posts through Instagram's official publishing API; a log keeps picks from repeating. Ian's one-time setup: Business/Creator account, linked Facebook Page, Meta developer app and token saved as a GitHub secret (refresh every 60 days). Start with the image and caption builder plus a preview/approve step; decide later on fully automatic and on which cards (random vs highlights).

## Signatures to Redo
- **Tristan Gebbia** (`assets/signatures/tristan-gebbia.webp`, from his 2018 Autographed Custom card): the left side is awful (Ian, 2026-12-11). The loop tip and lower-stroke start over the dark-red CORNHUSKERS bar were recovered by a darker-red threshold plus short hand-drawn joins. Redo the left side properly, ideally from a better scan or a careful hand trace of the pen path.
