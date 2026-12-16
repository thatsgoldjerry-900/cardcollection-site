# Launch checklist: full details and history

The short open-items list is ../LAUNCH-CHECKLIST.md. Read this file only when working on one of these features.

Housekeeping to do just before or after the new site replaces the Google Site at ianbadeer.com.
Claude: bring this list up when Ian says he is ready to publish or switch the domain, and remind Ian of
"Ian's to-dos" only when he asks what's left (not at session start).

## Ian's to-dos
- [x] **Fix the letter codes in letterman card names** (the number is the letter's spot in the word). Ian fixed these 2026-11-18; Claude checks the new names after Ian uploads the files:
  - [x] 2009 Bowman Draft College Letter Patch Autographs #ML Marlon Lucky **3U** → likely **2U** (LUCKY: L1 U2 C3 K4 Y5)
  - [x] 2013 Upper Deck - Rookie Lettermen Autographs #RL-RB Rex Burkhead **9R** → likely **10R** (CORNHUSKERS: E is 9, R is 10)
  - [x] 2013 Upper Deck Rookie Lettermen Autographs #RLRB7 Rex Burkhead **6S** → **7S** if it's an S card, or **6U** if it's a U
  - [x] 2012 Upper Deck Rookie Lettermen Signatures #RLAD Alfonzo Dennard **8S** → likely **7S** (8 is the K)
  - [x] Check for a double upload: Jared Crick **2O** appears twice ("#'d 8 of 25" and "#'d to 25"), and
    Rex Burkhead **11S** appears twice ("#'d 24 of 50" and "#'d to 50"). If each is one card, keep one file.
- [x] **Add the non-sport customs (e.g. Sonic the Hedgehog).** Ian made the "Customs - Non-Sport" Drive folder (2026-11-22);
  connected as a hidden section in config/site.json ("customs": true, "hidden": true): its scans show only under the Customs
  page's Non-Sport filter.
- [ ] **Turn off downloads in the shared Drive folders.** In each folder's Share settings (gear icon), untick
  "Viewers and commenters can see the option to download, print, and copy", then open one card file to check
  the download option is gone there too. The site keeps working; this removes Drive's "Download all" zip.
- [ ] **Set up GoatCounter analytics** (free, no cookies, no cookie banner needed).
  1. Sign up at goatcounter.com.
  2. Pick a site code, e.g. "ianbadeer" (the dashboard becomes ianbadeer.goatcounter.com).
  3. Send Claude the code. Claude puts it in `analytics.goatcounter` in `config/site.json`; every page then
     counts on its own (e.g. `#/player/ricky-simmons`), and visits show up in the GoatCounter dashboard.
- [x] (done by Ian 2026-12-11: full overhaul of the spreadsheet; the Google bot reads it directly) **Add years for Huskers by NFL Team** (108 players; 40 now show a year from Pro Football Archives, marked "PFA").
  For those, the site already shows PFA's year; copy it into your research note when convenient. For the rest, put a date
  or year in the same sentence as the team in the note, e.g. "Released by the Broncos on 8/24/94" or "the Raiders in '92", or a line per stint like "04 - Chiefs (Preseason)" (Aaron Golliday's note, done 2026-11-24).
  Team pages and career timelines pick it up after the next data update. Cross a player off once his year is in your note.
  - [ ] Arizona Cardinals: Chris Spachman, Jeff Lake, Jon Zatechka
  - [ ] Atlanta Falcons: Corey Dixon (PFA: 1994–1995), Pat Ricketts
  - [ ] Baltimore Ravens: Terrence Moore (PFA: 2012)
  - [ ] Carolina Panthers: Adi Kunalic, Brian Schuster
  - [ ] Chicago Bears: Bert Gissler, Dana Stephenson (PFA: 1970), George Abel, Kenny Wilhite (PFA: 1993), Lynn Senkbeil (PFA: 1966–1967)
  - [ ] Cincinnati Bengals: Jack Gangwish, Kenny Brown (PFA: 1981), Paul Rogers
  - [ ] Cleveland Browns: Dedrick Young, Randy Poeschl (PFA: 1979)
  - [ ] Dallas Cowboys: Bob Taucher (PFA: 1968), Dave Volk, Glenn Patterson (PFA: 1970), Larry Mushinskie (PFA: 1976), Ola Dagunduro, P.J. Mangieri
  - [ ] Denver Broncos: John Havekost (PFA: 1980–1981)
  - [ ] Detroit Lions: Loran Kaiser, Patrick Kabongo (PFA: 2004), Phil Bates (PFA: 1982), Preston Love (PFA: 1965), Ray Novak (PFA: 1954)
  - [ ] Green Bay Packers: Al Grubaugh (PFA: 1944), Bert Gissler, Charles Bryant (PFA: 1955), Curenski Gilleylen, Fred Preston (PFA: 1942), Terrell Farley (PFA: 1998), Terry Connealy, Tony Jeter (PFA: 1966), Wilson Thomas
  - [ ] Houston Texans: Damion Daniels, Pheldarious Payne
  - [ ] Indianapolis Colts: Ron Kirkland (PFA: 1967), Van Brownson (PFA: 1972)
  - [ ] Jacksonville Jaguars: Benard Thomas, Kevin Maurice, Kyler Reed, Oliver Martin, Todd Peterson
  - [ ] Kansas City Chiefs: Brandon Kinnie, Guy Ingles, Jake Andersen, Ray Novak
  - [ ] Las Vegas Raiders: Phalen Sanford
  - [ ] Los Angeles Chargers: Barry Cryer, Ben Cotton, Mike Green (PFA: 1970)
  - [ ] Los Angeles Rams: Bobby Reynolds, Clarence Cook (PFA: 1957), Cortney Grixby, Dave Theisen (PFA: 1963–1964), Pat Tyrance (PFA: 1991), Walter "Butch" Luther (PFA: 1941)
  - [ ] Minnesota Vikings: Ira Cooper, Mike Caputo, Terrell Newby, Tyler Hoppes
  - [ ] New England Patriots: Chris Spachman, Dan Hadenfeldt, Eric Alford, Jerry Murtaugh, Sam Cotton
  - [ ] New Orleans Saints: Bob Taucher (PFA: 1968–1969), Jermarcus Hardrick
  - [ ] New York Giants: Bert Gissler, Bob Mills (PFA: 1939), Greg Jorgensen (PFA: 1978), Matt O'Hanlon
  - [ ] New York Jets: Dave Butterfield (PFA: 1977), George Mills, Jamie Burrow, Josh Davis (PFA: 2004–2005), Mike Anderson, Scott Raridon
  - [ ] Philadelphia Eagles: Ted Connor (PFA: 1954), Ty Steinkuhler
  - [ ] Pittsburgh Steelers: Byron McCane (PFA: 1968), Tamon Lynum, Tony Jeter (PFA: 1966–1969)
  - [ ] San Francisco 49ers: Anthony West
  - [ ] Seattle Seahawks: Austin Cassidy, Deontai Williams, Kevin Dixon, Rickey Thenarse
  - [ ] Tampa Bay Buccaneers: Ben Scott, Daniel Davie, Jermarcus Hardrick, Keven Lightner (PFA: 1988), Matt Herian, Nash Hutmacher, Steve Kriewald, Tracey Wistrom (PFA: 2002)
  - [ ] Tennessee Titans: Jon Clanton, Mike Erickson
  - [ ] Washington Commanders: Ardell Johnson (PFA: 1975), Elmer Dohrmann (PFA: 1938), Jason Schwab, Jerald Foster, Jerry Minnick (PFA: 1954)
- [x] **More team logos on career timelines** (done 2026-11-22): the script now reads each team article's infobox logo, so
  98 of 156 team names have one (was 63). Still none for ~49 teams, mostly early NFL clubs (Canton Bulldogs, Frankford Yellow
  Jackets), NFL Europe and 1980s USFL teams whose Wikipedia names are shared by later teams; ~9 entries aren't team names
  ("Los Angeles", "Oklahoma State"). Could be finished later with hand-picked Wikipedia pages per team.
- [ ] **Neon signatures: 230 live.** Automatic searching costs too many tokens for what it finds (Ian, 2026-11-23): stopped after
  168 of the 253 Tier 1 players without one (85 unchecked). Add more only from signatures Ian cleans up and sends, or cards he
  names. Exception, 2026-12-04 overnight run (Ian's go-ahead): 108 added from Fan Day sheets and autos on clean white
  backgrounds (index cards, Fan Day pages, white signature strips), each one rendered and checked; busy backgrounds skipped. Standard: clean version (fill holes/streaks, keep the pen's stroke width, no card design or extra words; jersey # or
  nickname OK), saved in assets/signatures/ and set in config "signatures" with "src". Don't over-thicken (Adduci looked blobby).
  2026-12-06 basketball batch (Ian's request): 6 added (Eric Johnson, Roby, Banton, McVeigh, Piatkowski, Tony Farmer). Not clean enough from the scans I have, so skipped: Stu Lantz (faint ink on a slabbed photo), Dave Hoppen and Rich King (black ink merges with dark card art), Mikki Moore (over a busy jersey), Erick Strickland (crosses the printed "Autographics" word and the ball). Need a better scan or a clean image from Ian.
- [x] **Wikipedia bios (and college stats) for the card-only bios** (done 2026-11-22, run from Claude's machine; Wikipedia
  answered again). scripts/build_players.py now also reads config/site.json `cardPlayers` (same sports filters) and saves them as
  `cardPlayers` in data/players.json; the page shows the bio under Ian's write-up, plus a Coaching career list for coaches.
  Found: Osborne, Devaney, Pete Elliott (override "card:Pete Elliot"), Dana X. Bible, Biff Jones, Pelini, Mike Riley, Brewer Hicklen
  (override; he didn't play at Nebraska). No Wikipedia article: Larry Frost, Whaley, Bomberger, Reeves, Hubka, Omar Manning,
  Maurice Washington, Stoltenberg, Foltz, Ron Brown (coach). College stats (CFBD) added for Whaley, Washington, Stoltenberg, Foltz.
- [ ] **Team logos: hand-match the ~49 teams still without one** (USFL 1980s, NFL Europe, early NFL; data/logos.json era part, "tried").
  Give exact Wikipedia article names per team; ~9 "tried" entries aren't teams ("Los Angeles", "Oklahoma State"…). Runs in the Action.
- [ ] **Card picks (stars) and the Duplicates page are live** (2026-11-22/23). Picks: up to 50, saved on the visitor's device,
  shared as /picks/<ids>/ (ids = last 8 characters of the scan's Drive ID). Duplicates: 2nd/3rd… copies plus "SN23 of 50" copies
  of a card also listed as "SN50" (scripts/build_catalog.py). Nothing pending; noted so a new chat knows they exist.
- [x] **Neon signatures for Tier 2/3 from the Fan Day sheets** (done 2026-11-22: 23 players, Ian approved; red Sharpie ink mode added).
  Tier 2/3 card batch (10) and Tier 1 black/red-ink batch (9) done too. The rest of that batch came from signatures Ian
  cleaned up himself (assets/signatures/, config "src"); send more the same way anytime. The rest of Tier 2/3 (and Tier 1) need hand-picked cards (black ink, busy labels).
- [ ] (2026-12-11, Ian: the 2009, 2010 and 2015 pages are done and their autos cropped; only the 2023 roster card, 2 players, is left) **More Fan Day sheets:** the 2022–2025 sheets are matched (the newest box is the main picture for players with no signed trading card scan; config "fanDay"). The 2015
  "Signed Page", the 2009/2010 Fan Day sheets and the 2023 roster card have no name boxes, so they aren't matched yet.
- [ ] **Scan these certified autograph cards** (listed as "Certified Card" in my lists, but no autograph scan on the site yet; checked 2026-11-22):
  - NFL Tier 1: John Bullock, Omar Brown, Wan'Dale Robinson, Chris Payton-Jones, Eric Hagg, Zack Bowman
  - NFL Tier 2: Dane Key, DeShon Singleton, Isaac Gifford, Ben Scott, Quinton Newsome, Oliver Martin
  - NFL Tier 3: Bryce Benhart, Alex Bullock, Tommi Hill
  (If one is scanned but named differently, e.g. without "AU", tell Claude the file name.)
- [ ] **Scan the front of the 2008 TK Legacy All-American Autographs #AA4 Johnny Rodgers (AU, SN100)** and upload it;
  its back is already in the football folder and will pair with it automatically.
- [x] **After the football re-upload is live:** (done 2026-11-20) tell Claude, who checks the new names on the site and turns off
  "freshUpload" in config/site.json (it keeps the big batch from all showing as NEW).

- [ ] **TCDb want list and collection on rainbow pages are live** (2026-11-21, football: want list 28,357 cards (TCDb's want list export included the collection; taken out),
  collection 21,937). To refresh: export from TCDb as CSV and send it to Claude. Ian's current export is ONE file for all sports
  (columns Sport, List = collection/wants, Card, SetID, CardID; first used 2026-12-13): `python3 scripts/tcdb_import.py <csv> all` writes all ten data/tcdb files
  (collection first, then want lists without those cards), skipping Hockey, Soccer and Non-Sport; then run `build_rainbow_wants.py` and `build_chases.py`.
  The older per-sport form still works (`<csv> football collection`, then `... wantlist`). Files hold card names
  and TCDb links only, with TCDb's extra tags (RC, ROO, CO, SR, UER…) dropped so names read like Ian's file names. Each Drive
  update matches them to the scans (scripts/build_rainbow_wants.py). On a rainbow page, a want list card is a red "Need it"
  (never 1/1s: Ian doesn't chase them), a collection card without a scan is a green "Have it"; a scan replaces either.
  Collection exports for baseball (43,186), basketball (1,329), multi-sport (1,407) and misc sports (187) imported 2026-11-23
  (`... baseball collection` etc.); want lists next, imported with the same sport names (combined exports are fine: the
  collection is taken out). Collection cards that match a scan exactly are left out of data/rainbow-wants.json (smaller file).

- [ ] **Player reference images are live** (2026-11-22): Drive folder "Nebraska Player Reference Images" (read by name each update,
  scripts/build_catalog.py "refs"). The file name names the player (e.g. "John Howell"); the image shows in a column on the right of
  his page (below the bio on phones) and opens in the viewer. Extra words are fine ("John Howell Compilation"). Nothing pending.

- [x] **Jermaine Dye re-upload** (2026-11-23; Ian finished it 2026-11-25, and his section's "freshUploadDate" is removed): the section now reads the Drive folder "Jermaine Dye" by name (team subfolders =
  groups); the old per-team folder IDs are gone from config. ~900 renamed scans the robot couldn't match got "freshUploadDate":
  "2025-01-01" (section setting) instead of showing as NEW. Remove that setting once the re-upload is finished.
  Same for Nebraska Baseball ("Nebraska Baseball Cards & Autos") and the Royals ("Kansas City Royals", now one list, no groups),
  switched 2026-11-23. The Royals' old "Dirt Relics" group is gone: the dirt glow now goes only to cards with "Dirt" in the name.

- [ ] **New: Detroit Lions folder and Nebraska Other Sports page** (2026-11-25). The Lions page now shows Ian's own Drive folder
  "Detroit Lions" combined with the Husker Lions cards (the "Detroit Lions" subfolder in Nebraska Football Cards & Autos). New section
  "Nebraska Other Sports Cards & Autos" (#/c/husker-other, Nebraska Cornhuskers menu) reads the Drive folder of that name; no bios
  for these players. A section stays hidden until its folder has scans. Ian: check both pages after the next update.
- [ ] **Chase pages are live** (2026-11-23): Nebraska Cracked Ice and Nebraska Precious Metal Gems (#/chase/<slug>, config
  "chases": match / exclude; scripts/build_chases.py makes data/chases.json from data/tcdb). Huskers only (scans in the Nebraska
  collections or Alex Gordon's, or on Ian's lists). Oldest first; filters for sport, College/Pro (config "chaseCollege", by set
  name) and Autographs, all updating the progress. Cracked Ice leaves out colored versions (incl. Prizm Green Crystals).
  Jordan Burroughs (wrestling) isn't counted: not on a list, no scans. Add more chases with a name and a match phrase.
- [x] **Alex Gordon re-upload done** (Ian, 2026-11-24): the section reads the Drive folder "Alex Gordon" by name; the 8 old
  per-year folder IDs are gone from config. Groups are year ranges from the year at the start of each file name ("maxYear",
  same groups as before; 845 renamed scans the robot could not match were back-dated to 2025-01-01, not NEW). Its "Duplicates" subfolder goes to the Duplicates page (scripts/build_catalog.py DUP_FOLDER; works in
  any collection's folder). Checks done 2026-11-24 (old list of 2,671 vs new 2,832, matched by player + set + number):
  nothing lost (Ian confirmed the 4 missing/renamed cards as intended, 2026-11-25); store parallels were renamed, not lost (Walmart -> Blue, Target -> Red /
  Throwbacks); old double uploads ("#'d 2 of 50" + "#'d to 50") are now one card. Button (5) and Nameplate (9) relics are all
  tagged, with Immaculate Dual Players Black "(Button)" and 2014 In the Name "(Nameplate)" new. Lost auto/relic tags follow Ian's
  codes (e.g. Just Autographs Black/Gold/Silver without AU, Sweet Spot glove leather autos without MEM). chaseCollegeCards
  updated to the new Black Friday name.
  After all re-uploads: remove "freshUploadDate" from the alex-gordon, jermaine-dye, royals and husker-baseball sections in config/site.json.
- Session notes 2026-11-25 (also live): the "Customs" Drive folder is read (config section customs-folder, hidden): its scans
  show on the Customs page (Huskers, or Royals when the name/subfolder says so) and on player pages; a custom also filed in a
  collection is shown once. Player-page cards: a Husker with his own collection (Alex Gordon) now shows a Nebraska autograph
  from it (2015 Panini Nebraska Signatures) instead of the unsigned Honors card from the Nebraska Baseball folder.
- Session notes 2026-11-23 (also live): Huskers by NFL Team pages end with Ian's cards of that team (Drive team folders);
  Nebraska Basketball Cards & Autos page; letterman pages are Huskers only, split by parallel and autograph, ignore letter codes
  in set names / card numbers, and Own The Name cards count as nameplate relics; filters Button / Nameplate / Dirt relics (config
  "dirtRelics" for names with no room); TCDb collections + want lists for all five sports imported.
- [ ] Numbered cards that look like real autographs but have no `AU` tag (37 names; Ian, 2026-12-11). Add `AU` to each file name that is a real auto. Want List cards and the Signature Rookies Auto Phonex phone card are left out:
  - 1925 Ad Liska Autograph PSA DNA #L14844
  - 1925 Ad Liska Autograph PSA DNA #L14847
  - 1925 Ad Liska Autograph PSA DNA #L14850
  - 1955 Topps All American #31 George Sauer Sr. PSA-DNA Certified VG 3 Auto 8
  - 1972 Topps #16 Stu Lantz PSA Certified Authentic Autograph
  - 1990 Pro Set #751 Ken Clark (BGS Authentic Autograph)
  - 1994 Goal Line Art #165 Link Lyman SN5000 (Cut Autograph)
  - 1995 Signature Rookies Tetrad Autobilia - Autographed Photos #28 Jermaine Dye SN3000
  - 1996-97 Score Board Autographed Collection #41 Jermaine Dye
  - 1997 Best Full Count Autographs #2 Dee Brown
  - 1998 SkyBox Premium - Autographics Blue Ink #NNO Jason Peter SN50
  - 2003 Donruss - Recollection Autographs #274 Mike Sweeney SN19
  - 2003 Topps 205 Autographs #MS Mike Sweeney B1
  - 2006 Just Autographs #21 Alex Gordon
  - 2006 Just Autographs - 2007 Preview Black #JApr-5 Alex Gordon SN50 (Auto Authenticated by Tristar)
  - 2006 Just Autographs - 2007 Preview Gold #JApr-5 Alex Gordon SN100
  - 2006 Just Autographs - 2007 Preview Silver #JApr-5 Alex Gordon SN200
  - 2006 Just Autographs - Black #21 Alex Gordon SN50
  - 2006 Just Autographs - Gold #21 Alex Gordon SN100
  - 2006 Just Autographs - Silver #21 Alex Gordon SN200
  - 2008 Just Autographs - Gold #09 Billy Butler SN100
  - 2009 Fan Day #53 Thaddeus Randle - #58 Justin Jackson - #62 Cole Pensick - #63 Ben Martin - #90 Terrence Moore - #94 Jared Crick Autographs
  - 2014 Bowman Draft Picks & Prospects AFLAC Perfect Game Under Armour All-American Autographs #UAA14 Ashe Russell SN199
  - 2014 Bowman Platinum - Prospect Autographs Red Refractors #AP-CB Christian Binford SN8 of 25
  - 2014 Bowman Sterling - Prospect Autographs Green Refractors #BSPA-FG Foster Griffin SN125
  - 2015 Topps Chrome - Autographed Rookies #AR-JS Jorge Soler
  - 2015 Topps Museum Collection Signature Swatches Triple Relic Autographs #SSTYV Yordano Ventura SN329
  - 2016 Topps - World Series Champion Autographs #WCA-AE Alcides Escobar SN50
  - 2016 Topps Triple Threads Autographed Relics #TTARKM5 Kendrys Morales SN18
  - 2017 Bowman Platinum Top Prospects Autographs #TPBP Brett Phillips
  - 2018 Gypsy Queen Autographs #GQABP Brett Phillips
  - 2018 Leaf Trinity Patch Autographs Button #PACH1 Carlos Hernandez SN5
  - 2019 Prizm Power Autographs Power Plaid Prizm #57 Scott Barlow SN75
  - 2019 Topps Five Star - Five Star Autographed Jumbo Patch Silver Rainbow #AJP-WM Whit Merrifield MEM, SN5
  - 2022 Panini Chronicles - Contenders Rookie Ticket Autographs Cracked Ice Variation #16 Jake Meyers SN23
  - 2022-23 Panini Immaculate Collection Collegiate - Rookie Patch Autographs Red #45 Bryce McGowens SN25
  - 2024 Sportkings - Autograph #A136 Eric Crouch

## Before the switch
- [ ] **Decide: watermark built into the grid pictures?** (Ian, 2026-11-25: review before the site goes live.) The card
  grids show IANBADEER.COM on top of each picture, but "Open image in new tab" on a grid card gives the clean scan. The bio
  photo and the viewer's Save already use a copy with the mark built in. Doing that for every grid picture means extra work
  on each page load and could slow big collections on phones.
- [ ] **Image renames finished.** Ian is renaming card images in his database and Drive.
  - [ ] Make set names consistent (e.g. the two TK Legacy styles) and drop private notes from file names, like
    "2nd (Sold to … for $15 on 4-22)": file names show on the site as captions and in search.
- [ ] (2026-12-11, Ian: Dirty/Button/Nameplate tagging is done. The Want List is the one section still on the old Drive structure; Ian is building a new want list in the new folders, then Claude repoints `want-list` in config/site.json.) **Read straight from the main Drive folder** (`driveRoot` in `config/site.json`, parent folder `18u_eEO7u8WP7Db8Hyo5VypOwIQTWTqWV`).
  - [ ] Make the Drive folder names match the site section titles, or map them. Today "Royals" and "Nebraska Baseball & Softball" differ. The Lions page reads its own Drive folder "Detroit Lions" plus the cards tagged "Detroit Lions" in other collections (since 2026-11-25).
  - [ ] Check the new card names: count, auto and relic tags, and that every section still fills.
  - [ ] **Don't double uploads.** A scan copied into two folders counts as two cards (today ~147 names appear twice,
    mostly Gordon cards also in the Royals Button Relics / Nameplates / Dirt Relics groups).
  - [ ] **Consider tagging instead of copies** for groups like Dirt Relics, Button Relics and Nameplates: add a tag in
    parentheses at the end of the file name, leaving the TCDb name itself as is: "(Dirty)" for Dirt Relics,
    "(Button)" for Button Relics, "(Nameplate)" for Nameplates, e.g. "… Alex Gordon (Dirty)". The site
    reads the tag to place the card in that group, so one file shows in its home collection and the group; the tag can
    be hidden from the displayed name. (Alternatives: Drive shortcuts, or a list of card IDs in the site settings.)
- [ ] **A plain, crawlable page for every player** (like `/nfl-huskers/`), so searches for a player's name can land on Ian's page about him.
- [x] **Real page addresses** (done 2026-11-22): /player/ricky-simmons/, /c/royals/, /customs/, /checklist/tier-2/… (the Husker
  Bios hub is /husker-bios/, since /nfl-huskers/ holds the plain list pages). Each main page has its own file with its own
  title, description and link-preview picture (scripts/build_route_pages.py, run by the Action; also added to sitemap.xml).
  Other addresses (searches, cards) go through 404.html to the site. Old #/ links still work.
  - [ ] Keep old `#/` links working.
- [x] **Link previews** (2026-11-22): site-wide preview image (assets/preview.jpg, 2400x1260 "Pro Huskers", 2026-12-16; rebuilt by scripts/make_site_preview.py; bump ?v= on og:image to force re-fetches), title and description in index.html; the plain
  player and list pages have their own title, description and card picture. Collections have their own previews too (2026-11-22):
  the Share button on a collection gives a c/<slug>/ link with that collection's picture (assets/previews/, remake with
  scripts/make_preview_images.py). Media and player pages share the site preview until pages have real addresses. At the switch, update the addresses in index.html's preview tags.
- [x] **A 404 page** that sends people to the right place (done: 404.html with search, random card and main links). At the switch, old Google Sites addresses can be added to it as redirects.

## The switch
- [x] (done 2026-12-16: A records, www CNAME, domain verified, HTTPS on) Point ianbadeer.com at GitHub Pages (Ian changes the DNS records at the registrar; add a `CNAME` file and turn on HTTPS in the repo settings).
- [x] (not needed, Ian 2026-12-16: ianbadeer.com only ever forwarded to sites.google.com, so no old ianbadeer.com addresses exist to redirect.) Old Google Sites page addresses: leave the old site up with a "moved to ianbadeer.com" banner (banner added by Ian 2026-12-16) until the new site is confirmed, then archive it.
- [x] (done 2026-12-16: Ian's published links, TCDb included, already use ianbadeer.com; README updated; Instagram bios left off the site for now) Update any links that still use `thatsgoldjerry-900.github.io` (README, Instagram bios, TCDb profile).
- [x] (done 2026-12-16) Change `siteUrl` in `config/site.json` to `https://ianbadeer.com/` so the sitemap lists the new addresses.
- [x] (done 2026-12-16: 200 at the root) Check `robots.txt` is served at ianbadeer.com/robots.txt (it only counts at a domain's root, so the AI-crawler opt-out starts with the switch).

## After the switch
- [ ] Add the site to Google Search Console and submit a sitemap. Include the plain NFL Husker pages (`/nfl-huskers/`, tier-1/2/3.html).
- [ ] Add the site to **Bing Webmaster Tools** too (it feeds ChatGPT search, Copilot and DuckDuckGo) and submit the same sitemap.
- [ ] Have the robot ping **IndexNow** (Bing and others) when pages change, so updates get picked up quickly.
- [ ] Get linked: ask podcast and video hosts to add the site to episode descriptions; add it to Instagram bios and the TCDb profile; share the NFL Husker lists in Husker communities; reach out to nflhuskers.com about linking each other.
- [ ] Test shared links in a text message, Facebook and Instagram.
- [ ] Unpublish or archive the old Google Site once the new one is confirmed working.

## Open odds and ends (no rush)
- [x] Kansas City Star article: dated June 2020 on the Media page, linked to the PDF in Drive (done). A summary page or asking the Star for permission is on hold.
- [ ] Short huskers.com-sourced summaries for Tier 2 and Tier 3 players with no Wikipedia article (305 players).
- [x] Delete the unused Apps Script files in `tools/` (done).
- [x] (done 2026-11-20: 113 backs, reviewed by Ian) Transcribe the custom card backs (89 customs have a back scan) into `data/card-text.json`: the full text for
  "Read the back", plus the player, new facts and new stats for the player page's "From my custom card" section.
  Only facts/stats the player page doesn't already show. Ian checks them before they go live.
  2026-12-06 to revisit (Ian): Carlos Davis neon signature (redone 2026-12-06 with the even-thickness check, still to review). Cleaned image is rebuilt from the Team Tandems card; the tops of his two tall strokes are redrawn (hidden by the red jersey), the thin stroke is joined by hand, and the "C" curve and loop meet inside the jersey with a small gap. Ian said parts were missed on the first try; redo again when better detection or a clearer scan is available.
