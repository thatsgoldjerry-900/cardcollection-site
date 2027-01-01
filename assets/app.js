/* IanBadeer.com — reads data/catalog.json (built from the Google Drive folders) and renders the gallery. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const NUMFMT = new Intl.NumberFormat("en-US"), fmt = (n) => NUMFMT.format(n);   // one formatter, reused (toLocaleString rebuilds it every call)

  // Image URLs straight from Google Drive. A page can override this (used by the offline preview).
  const imgSrc = window.IMG_SRC || ((id, rk, w) => `https://lh3.googleusercontent.com/d/${id}=w${w}${rk ? `?resourcekey=${rk}` : ""}`);
  // Data saver (remembered on this device): card images are requested at 60% of their normal size.
  let SAVER = (() => { try { const v = localStorage.getItem("dataSaver"); if (v !== null) return v === "1"; } catch (e) {} return !!(navigator.connection && navigator.connection.saveData); })();
  // Private pages (Ian, 2026-12-10): Cracked Ice, Precious Metal Gems and Site Completeness stay out of menus and answer "not found" until
  // the Data saver button is tapped 5 times quickly on this device (tap 5 times again to lock). Hides them from visitors; it is not security.
  let PRIV = false; try { PRIV = localStorage.getItem("priv") === "1"; } catch (e) {}
  const PRIV_PAGES = new Set(["chase/cracked-ice", "chase/logo-patches", "chase/precious-metal-gems", "tracker", "huskers-in-mlb", "husker-stats"]);   // the NFL Huskers main page and FAQ: private until Ian says they are done (2026-12-18)
  const img = (id, rk, w) => imgSrc(id, rk, SAVER ? Math.round(w * 0.6) : w);

  let DATA, SECTIONS, NEW_CUTOFF, CARDS = [];
  let CARDS_READY = false, CARDS_LOAD = null;
  let INS = {};   // Bible verse inscriptions by Drive file ID (data/inscriptions.json)
  let PHOTOS = [], INV = {}, REFS = [], RANK = {};

  /* ---------- File-name parsing ---------- */
  const RX = {
    main: /^(\d{4}(?:-\d{2})?)\s+(.*?)\s+#([A-Za-z]{1,6}\s\d{1,3}(?=\s)|\S+)\s+(.*)$/,   // a spaced number (#LL 1, #RJ 7) stays together (Ian, 2026-12-12)
    // Serial-numbered cards. A print run ("Print Run of 99", PR99) is read separately (printRun) and counts the same.
    serial: /#'?d\s*(?:to\s*)?(\d+)\s*(?:of\s*(\d+))?|\b(\d+)\s+of\s+(\d+)\b/i,
    grade: /\b(PSA|BGS|SGC|CGC|BVG|HGA)\b(?:\s+(?:DNA|GEM MT|GEM MINT|MINT|NM-MT|AUTH(?:ENTIC)?))*(?:\s+(\d+(?:\.\d)?))?/i,
    auto: /\b(auto(?:graph)?s?|autographed|signed|signatures?|sigs?|ink)\b/i,
    relic: /\b(fabrics?|ball hoggs|souvenirs|leather and laces|piece of action|threads|swatch(?:es)?|towels?|laces|socks?|cleats?|relics?|patch(?:es)?|jerseys?|bat|materials?|buttons?|nameplates?|dirt|game[- ]used|glove|logoman|laundry|tag|letter|memorabilia|rpm|footballs)\b/i,
    custom: /\bcustom\b/i,
    rc: /\b(RC|rookie)\b/i,
  };
  /* Ian's tag codes at the end of a file name (from Nov 2026): AU autograph, MEM game-used memorabilia, MANU
     manufactured patch, SN25 / SN43 of 50 serial-numbered, PR25 print run, RC rookie, SP/SSP short print.
     When a name has them they're the authority (more accurate than guessing from words like "Signatures"),
     and they're left out of the card's caption. They're read only after the card number, so brands like
     "SP Authentic" never count. */
  const CODE = /^(?:AU|BV|MEM|MANU|RC|SP|SSP|SN\d+(?:\s+of\s+\d+)?|PR\d+|1 of 1|1\/1)$/;
  const CODE_RUN = /(?:^|\s)((?:(?:AU|BV|MEM|MANU|RC|SSP|SP|SN\d+(?:\s+of\s+\d+)?|PR\d+|1 of 1|1\/1)(?:\s*,\s*|\s+(?=(?:AU|BV|MEM|MANU|RC|SSP|SP)\b|SN\d|PR\d|1 of 1|1\/1)))*(?:AU|BV|MEM|MANU|RC|SSP|SP|SN\d+(?:\s+of\s+\d+)?|PR\d+|1 of 1|1\/1))(?=\s|$|\(|\)|,)/;
  function readCodes(name) {
    const h = name.indexOf("#"), tail = h >= 0 ? name.slice(h) : name.replace(/^.*?\b(?:custom|autograph|signed)\b/i, "");
    const m = tail.match(CODE_RUN); if (!m) return null;
    const codes = m[1].split(/\s*,\s*|\s+(?=[A-Z]|1 of 1|1\/1)/).map((x) => x.trim()).filter((x) => CODE.test(x)); if (!codes.length) return null;
    const c = { text: m[1], au: codes.includes("AU"), mem: codes.includes("MEM"), manu: codes.includes("MANU"), rc: codes.includes("RC"),
      sp: codes.some((x) => x === "SP" || x === "SSP"), sn: 0, of: 0, pr: 0 };
    codes.forEach((x) => { let k = x.match(/^SN(\d+)(?:\s+of\s+(\d+))?$/); if (k) { c.sn = +k[1]; c.of = +(k[2] || 0); } k = x.match(/^PR(\d+)$/); if (k) c.pr = +k[1]; });
    // "1 of 1" wins over everything: e.g. the first card of an SN50 run made as a one-of-one holofoil.
    if (codes.includes("1 of 1") || codes.includes("1/1")) { c.sn = 1; c.of = 0; c.pr = 0; }
    // Ian's new tag list has at least one of AU/MEM/MANU/SN/PR. A lone "SP" or "RC" is the older naming (e.g. "Alex Gordon SP"),
    // so it only adds those tags and changes nothing else.
    c.full = c.au || c.mem || c.manu || !!c.sn || !!c.pr;
    if (!c.full && h < 0) return null;
    return c;
  }
  const DUAL_GRADE = /\b(PSA|BGS|SGC|CGC)(?:[- ]DNA)?\b[^#]*?(?:\b[A-Z]{1,4}(?:-[A-Z]{1,4})?\s+)?(\d+(?:\.\d)?)\s+Auto\s+(\d+(?:\.\d)?)\b/i;
  function parse(name) {
    const out = { title: name, sub: "", par: "", year: 9999, serial: 0, printRun: 0, one: false, grade: "", tags: new Set() };
    const codes = readCodes(name);
    const pr = name.match(/print run of\s*(\d+)/i); if (pr) out.printRun = +pr[1];
    const y = name.match(/^(\d{4})/); if (y) out.year = +y[1];
    const s = name.match(RX.serial);
    if (s) {
      const a = +(s[1] || s[3] || 0), b = +(s[2] || s[4] || 0);
      out.serial = b || a; out.one = (b ? b === 1 : a === 1) || /\b1\s*of\s*1\b|1\/1/i.test(name);
    }
    const g = name.match(RX.grade); if (g) out.grade = (g[1].toUpperCase() + (g[2] ? " " + g[2] : "")).trim();
    // Card and autograph graded separately: "PSA-DNA Certified VG 3 Auto 8" → "PSA 3 · Auto 8".
    const dual = name.match(DUAL_GRADE); if (dual) out.grade = `${dual[1].toUpperCase()} ${dual[2]} · Auto ${dual[3]}`;
    // Auto tag (Ian, 2026-12-11): only the AU code, a Custom card with "Autograph" or "Signature" in the title, "Hand Signed" in the name, or a plain
    // item with no card number that says Autograph(s), Autographed or Signed.
    // Words like "Signature", "Signatures" or "Ink" in a set name never count. (Codes below add AU for tagged names.)
    if ((/\bcustom\b/i.test(name) && /\b(?:autograph(?:s|ed)?|signatures?)\b/i.test(name)) || /\bhand[- ]signed\b/i.test(name)
      || (!name.includes("#") && /\b(?:autograph(?:s|ed)?|signed)\b/i.test(name))) out.tags.add("auto");   // plain items with no card number (letters, 8x10s, pages)
    // Brand names that sound like relics but aren't (Absolute Memorabilia, Certified Materials, Throwback Threads,
    // Alternate Threads, SP Game Used): their real relics also say Materials, Fabric, Jersey, Patch and so on.
    // On photo variations (VAR), "Blue Jersey" or "Logo" describes the picture, not a swatch.
    // A jersey mentioned in a note describes the photo, e.g. "(grabbing Jersey)", so it doesn't count either,
    // nor do picture variations and inserts with relic-sounding names (Missing Nameplate, Hot Button, Glove Stories).
    // Topps Triple Threads and Donruss Threads relics say "Relics", "Materials", "Jersey" and so on.
    let relicName = name.replace(/\([^)]*jersey[^)]*\)/gi, " ")
      .replace(/\b(?:(?:playoff\s+)?absolute\s+memorabilia|(?:leaf\s+)?certified\s+materials|(?:topps\s+)?triple\s+threads|donruss\s+threads|throwback\s+threads|alternate\s+threads|sp\s+game\s+(?:used|bat)(?:\s+(?:patch|edition|milestone))?)\b/gi, "")
      .replace(/\b(?:missing\s+nameplate|hot\s+button|glove\s+stories)\b/gi, "");
    if (/\bVAR\b/.test(relicName)) relicName = relicName.replace(/\b(?:jerseys?|logo)\b/gi, "");
    // Absolute Memorabilia's Tools of the Trade inserts carry swatches; older sets with that name don't.
    if (RX.relic.test(relicName) || /absolute.*tools of the trade/i.test(name)) out.tags.add("relic");
    if (RX.custom.test(name)) out.tags.add("custom");
    // An inscribed autograph: Ian adds the word "inscription" to the file name. (Plural "Inscriptions" is a set name, e.g.
    // Score Inscriptions, so only the singular word counts.)
    if (/\binscription\b/i.test(name)) out.tags.add("inscr");
    // A Bible verse inscription: the file name says "Bible Verse" or BV (e.g. "Bible Verse Inscription Autograph Custom").
    // "BV" (Ian's tag code) counts too (Ian, 2026-12-05).
    if (/\bbible\s+verses?\b/i.test(name) || /\bBV\b/.test(name)) out.tags.add("bible");
    // "RC" inside a card number (#BTL-RC, #SS-RC = Roger Craig's initials) isn't a rookie card.
    if (RX.rc.test(name.replace(/#\S+/g, " "))) out.tags.add("rc");
    if (codes && !codes.full) { if (codes.rc) out.tags.add("rc"); if (codes.sp) out.tags.add("sp"); }
    if (codes && codes.full) {   // Ian's codes override the guesses above
      out.tags.delete("auto"); out.tags.delete("relic");
      if (codes.au) out.tags.add("auto");
      if (codes.mem) out.tags.add("relic");   // MANU (manufactured patch) is not a relic
      if (codes.manu) out.tags.add("manu");
      if (codes.rc) out.tags.add("rc");
      if (codes.sp) out.tags.add("sp");
      if (codes.sn) { out.serial = codes.of || codes.sn; out.one = out.serial === 1; }
      if (codes.pr) out.printRun = codes.pr;
    }
    // A print run (PR25, "Print Run of 99") counts like a serial number, and wins over one: with both ("SN255, PR85"),
    // the print run is the smaller run of that variation, so it's the number shown and sorted by.
    if (out.printRun) { out.serial = out.printRun; out.one = out.printRun === 1; }
    if (out.serial) out.tags.add("numbered");
    if (out.one) out.tags.add("one");
    if (out.grade) out.tags.add("graded");
    const m = name.match(RX.main);
    if (m) {
      let [, yr, set, num, rest] = m;
      let par = "";
      const dash = set.indexOf(" - ");
      if (dash > 0) { par = set.slice(dash + 3); set = set.slice(0, dash); }
      // A letter code after the number belongs to the number ("#64 SR Neil Smith" = card 64 SR; Ian, 2026-12-12). Only known codes and set-name initials
      // count, since initials can be a player's name ("#169 MJ Melendez", "#110 AJ Bush").
      const cm = rest.match(/^([A-Z]{1,4})\s+(?=\S)/);
      if (cm && /^\d+$/.test(num)) {
        const ini = (set + " " + par).replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).join("");
        if (/^(?:SR|SRE|BI|WP)$/.test(cm[1]) || (cm[1].length > 1 && ini.includes(cm[1]))) { num += " " + cm[1]; rest = rest.slice(cm[0].length); }
      }
      if (codes && codes.full) rest = rest.replace(codes.text, " ");
      if (DUAL_GRADE.test(rest)) rest = rest.replace(DUAL_GRADE, " ");
      let player = rest.replace(RX.serial, "").replace(/print run of\s*\d+/i, "").replace(RX.grade, "").replace(/\((?:[^)]*)\)/g, "").replace(/\s+(Back|2nd|3rd|\d)$/i, "").replace(/\s{2,}/g, " ").trim();
      // Hidden codes leave their comma behind ("Quincy Enunwa AU, SN22, VAR - …" → "Quincy Enunwa, VAR - …").
      player = player.replace(/\s+,/g, ",").replace(/^,\s*|\s*,$/g, "").trim();
      out.title = player || rest; out.sub = `${yr} ${set} #${num}`; out.par = par;
    } else if (codes && codes.full) out.title = name.replace(codes.text, " ").replace(/\s*,\s*(?=\s|$)/g, " ").replace(/\s{2,}/g, " ").trim();
    return out;
  }

  // A landscape card (e.g. a horizontal patch auto) gets a landscape frame instead of a tall, mostly empty one.
  window.fitFrame = (im) => { im.classList.add("ok"); if (im.naturalWidth > im.naturalHeight * 1.1) { im.parentNode.classList.add("land"); im.classList.add("limg"); } };

  /* ---------- Addresses: real paths (/player/ricky-simmons/) instead of #/player/ricky-simmons ----------
     The app still thinks in "#/…" routes (HASH() gives the current one); toURL() turns one into a real address under
     the site's folder, and go() moves there. Links written as href="#/…" are rewritten to real addresses (so search
     engines can follow them) and open in place. Old #/ links still work: they're turned into real addresses on arrival.
     GitHub Pages serves a page for each main address (built by scripts/build_route_pages.py); any other address
     reaches 404.html, which hands it back to the app. */
  const BASE = location.pathname.indexOf("/cardcollection-site/") === 0 ? "/cardcollection-site/" : "/";
  const ALIAS = { "nfl-huskers": "husker-bios" };   // app route → address (nfl-huskers/ holds the plain list pages)
  const UNALIAS = { ...Object.fromEntries(Object.entries(ALIAS).map(([a, b]) => [b, a])), "player-pages": "nfl-huskers" };   // player-pages/: its first address
  function toURL(h) {
    const [path, qs] = String(h || "").replace(/^#?\/?/, "").split("?");
    const parts = path.split("/").filter(Boolean); if (parts.length && ALIAS[parts[0]]) parts[0] = ALIAS[parts[0]];
    return BASE + parts.map((x) => encodeURIComponent(decodeURIComponent(x))).join("/") + (parts.length ? "/" : "") + (qs ? "?" + qs : "");
  }
  const absURL = (h) => location.origin + toURL(h);
  // The route an href points to ("#/…" as written, or the real address it was turned into).
  function hashOf(href) {
    if (!href || href.startsWith("#/")) return href;
    let u; try { u = new URL(href, location.href); } catch (e) { return href; }
    const parts = u.pathname.slice(BASE.length).split("/").filter(Boolean); if (parts.length && UNALIAS[parts[0]]) parts[0] = UNALIAS[parts[0]];
    return "#/" + parts.join("/") + u.search;
  }
  function HASH() {
    const rel = location.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, "").replace(/(^|\/)index\.html$/, "");
    const parts = rel.split("/").filter(Boolean); if (parts.length && UNALIAS[parts[0]]) parts[0] = UNALIAS[parts[0]];
    return "#/" + parts.join("/") + location.search;
  }
  let LAST_HASH = null;
  const fireRoute = () => { const h = HASH(); if (h === LAST_HASH) return; LAST_HASH = h; window.dispatchEvent(new HashChangeEvent("hashchange")); };
  // A card open in the viewer shows the card's address on the page underneath without a route change, so a link clicked there
  // (the player's name) must always route, even to the very page the card was opened from (else only the address changes).
  const navFire = () => { if (!document.getElementById("viewer").hidden) LAST_HASH = null; fireRoute(); };
  function go(h, replace) { history[replace ? "replaceState" : "pushState"](null, "", toURL(h)); navFire(); }
  // An old #/… address (shared links, bookmarks, 404.html's hand-off): show it at its real address.
  if (/^#\//.test(location.hash)) history.replaceState(null, "", toURL(location.hash));
  addEventListener("popstate", () => setTimeout(fireRoute, 0));
  // Links: "#/…" → real address in the page (for crawlers and long-press "copy link"), opened in place.
  const fixLinks = (root) => (root.querySelectorAll ? root.querySelectorAll('a[href^="#/"]') : []).forEach((a) => a.setAttribute("href", toURL(a.getAttribute("href"))));
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches('a[href^="#/"]')) n.setAttribute("href", toURL(n.getAttribute("href"))); fixLinks(n); } }))).observe(document.documentElement, { childList: true, subtree: true });
  fixLinks(document);
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest("a[href]"); if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const raw = a.getAttribute("href");
    if (raw.startsWith("#/")) { e.preventDefault(); go(raw); return; }
    let u; try { u = new URL(a.href); } catch (err) { return; }
    if (u.origin !== location.origin || !u.pathname.startsWith(BASE)) return;
    const rel = u.pathname.slice(BASE.length);
    if (/^(assets|data|nfl-huskers|players|site-map)\//.test(rel) || /\.[a-z0-9]+$/i.test(rel)) return;   // files and the plain pages
    e.preventDefault(); history.pushState(null, "", u.pathname + u.search); navFire();
  });
  /* ---------- Data ---------- */
  let DUPES = []; const DUP0 = 1000000;
  const cardAt = (i) => (i >= DUP0 ? DUPES[i - DUP0] : CARDS[i]);
  function load(json) {
    DATA = json; SECTIONS = json.sections;
    if (json.cards) setCards(json);   // a full catalog (window.CATALOG) already has the cards
    // Photos of athletes with my custom cards. The file name is the caption; the part before the first
    // " - " or sentence break is the short label on the strip ("Jr." and similar don't count as a break).
    const caps = (json.site.customsPhotos || {}).captions || {};
    // Player reference images (Drive "Nebraska Player Reference Images"): open in the viewer like photos, caption = file name.
    REFS = (json.refs || []).map(([id, rk, name, added]) => ({ photo: true, ref: true, id, rk, name, added, caption: name, short: name }));
    PHOTOS = (json.photos || []).map(([id, rk, name, added]) => {
      const caption = (caps[name] || name).trim();
      const short = caption.split(/\s+[-–—]\s+|(?<!\b(?:Jr|Sr|St|Dr|Mr|Mrs|No|vs|Jan|Feb|Aug|Sept|Oct|Nov|Dec))[.!?]\s+/)[0].replace(/[.!?]$/, "");
      // "Jerald Foster with his custom card" → "Jerald Foster" on the strip; the full caption shows when opened.
      // config customsPhotos.focus: where the strip crops the photo (CSS object-position), e.g. "50% 0%" keeps a head in frame.
      const pos = ((json.site.customsPhotos || {}).focus || {})[name] || "";
      return { photo: true, id, rk, name, added, caption, pos, short: short.replace(/\s+with (?:his|her|their)\b.*$/i, "") || short };
    });
    // A collection's progress comes from its live "Have %" when the robot has published one.
    SECTIONS.forEach((sec) => {
      const have = (INV[sec.slug] || []).find((r) => /^have\s*%$/i.test(r[0]));
      const n = have && parseFloat(String(have[1]).replace(/[^\d.]/g, ""));
      if (n >= 0 && n <= 100) { sec.progress = n; sec.progressText = String(have[1]).trim(); }
    });
    $("#q").placeholder = phoneBar.matches ? "Search cards" : `Search ${fmt(scansCount())} scans… try “Triple Threads”`;
    renderNav(); renderFoot(); route();
  }

  /* The full card list (data/catalog.json). Pages that show cards wait for it; the home page doesn't need it. */
  function scansCount() { return CARDS_READY ? ownedCount() : (DATA && DATA.scans) || 0; }
  function setCards(json) {
    if (CARDS_READY) return;
    // Not on the site: sold cards and second/third copies. Customs always stay (numbered customs are separate commissions). scripts/build_catalog.py leaves them out too.
    json.cards = json.cards.filter((c) => !/\bsold\b|\bgifted to\b/i.test(c[2]) && !(/\s\(?(?:2nd|3rd|\d+th)\)?(?:\s+back)?(?:\s+(?:PSA|BGS|SGC|CGC|BVG|CSG|HGA)\s*[\d.]+)?\s*(?:\([^)]*\))?\s*$/i.test(c[2]) && !/\bcustom\b/i.test(c[2])));
    const mk = (c, i) => {
      const [id, rk, name, si, gi, added, backId, backRk, team = "", fromBase = 0] = c;
      const p = parse(name);
      if (INS[id]) p.tags.add("bible");   // a verse inscription listed in data/inscriptions.json
      if (backId) p.tags.add("back");
      // Customs page filters: which kind of custom it is, from the collection it lives in (or "non-sport" in the name).
      // A customs-only Drive folder (config "customs": true, e.g. "Customs - Non-Sport"): every scan in it is a custom.
      if (SECTIONS[si].customs) p.tags.add("custom");
      if (p.tags.has("custom")) {
        const sl = SECTIONS[si].slug, own = name + " " + team;
        if (/non[- ]?sport/i.test(own + " " + sl)) p.tags.add("nonsport");
        else if (/^husker-/.test(sl)) p.tags.add("huskers");
        else if (["royals", "alex-gordon", "jermaine-dye"].includes(sl)) p.tags.add("royals");
        // The "Customs" Drive folder holds every kind: Royals if the name or its subfolder says so, otherwise Huskers.
        else if (SECTIONS[si].customs) p.tags.add(/\broyals\b|kansas city/i.test(own) && !/husker|nebraska/i.test(own) ? "royals" : "huskers");
      }
      // Relic kinds for the Button / Nameplate / Dirt filters: from the name (Ian adds "(Button)", "(Nameplate)",
      // "(Dirty Relic)" where the set name doesn't say it), or config "dirtRelics". Topps "Hot Button" and Gypsy Queen
      // "Missing Nameplate" aren't relics.
      if (/\bbuttons?\b/i.test(name) && !/\bhot button\b/i.test(name)) p.tags.add("button");
      if ((/\bnameplates?\b/i.test(name) || /\bown the name\b/i.test(name)) && !/\bmissing nameplate\b/i.test(name)) p.tags.add("nameplate");
      if (/\bdirt\b|\(dirty\b/i.test(name) || (json.site.dirtRelics || []).includes(name)) p.tags.add("dirt");
      // Hand corrections from config/site.json "tagFixes", e.g. {"auto": {"add": [card names], "remove": [card names]}}.
      for (const [tag, fix] of Object.entries(json.site.tagFixes || {})) {
        if ((fix.add || []).includes(name)) p.tags.add(tag);
        if ((fix.remove || []).includes(name)) p.tags.delete(tag);
      }
      return { i, id, rk, name, si, gi, added, backId, backRk, team, fb: !!fromBase, ...p, hay: (name + " " + SECTIONS[si].title + " " + SECTIONS[si].groups[gi].label).toLowerCase() + (name.includes(".") ? " " + name.replace(/\./g, "").toLowerCase() : "") };
    };
    CARDS = json.cards.map(mk);
    // Extra copies (names ending "2nd", "3rd", "4th"...): only on the Duplicates page, never in collections, search or counts.
    // Numbered from DUP0 so a card's number still finds it (cardAt).
    DUPES = (json.dupes || []).filter((c) => SECTIONS[c[3]]).map((c, k) => ({ ...mk(c, DUP0 + k), dup: true }));
    const dates = [...new Set(CARDS.map((c) => c.added))].sort().reverse();
    NEW_CUTOFF = dates[Math.min(dates.length - 1, 1)] || ""; // cards from the two most recent "drops" count as new
    const d30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    if (NEW_CUTOFF < d30) NEW_CUTOFF = dates[0];
    CARDS_READY = true;
    renderNav();
    $("#q").placeholder = phoneBar.matches ? "Search cards" : `Search ${fmt(ownedCount())} scans… try “Triple Threads”`;
  }
  function loadCards() {
    if (CARDS_READY) return Promise.resolve();
    return CARDS_LOAD || (CARDS_LOAD = Promise.all([
      fetch("data/catalog.json").then((r) => { if (!r.ok) throw new Error("catalog"); return r.json(); }),
      fetch("data/inscriptions.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}))])
      .then(([j, d]) => { INS = (d && d.cards) || {}; setCards(j); }).catch((err) => { CARDS_LOAD = null; throw err; }));
  }

  /* ---------- Shared bits ---------- */
  // The Customs page has its own filters (all its cards are customs).
  // Extra filter chips for particular pages.
  const INSCR = ["inscr", "Inscriptions"], BIBLE = ["bible", "Bible Verses"], PAGE_FILTERS = { "husker-football": [INSCR], customs: [INSCR] };
  // The Bible Verses chip shows on every page except the Want List and the Detroit Lions (Ian, 2026-12-01).
  const BIBLE_OFF = new Set(["want-list", "lions"]);
  const CUSTOM_FILTERS = [["auto", "Autographs"], ["relic", "Relics & Patches"], ["royals", "Royals"], ["huskers", "Huskers"], ["nonsport", "Non-Sport"]];
  // Kinds only some collections have: their chip shows only where the page has at least one such card.
  const RARE_FILTERS = new Set(["button", "nameplate", "dirt"]);
  // No Rookies filter (Ian doesn't use the RC tag, so it can't be accurate) and no "Has back scan" filter (Ian, 2026-11-25).
  const FILTERS = [["auto", "Autographs"], ["relic", "Relics & Patches"], ["button", "Button Relics"], ["nameplate", "Nameplate Relics"], ["dirt", "Dirt Relics"], ["numbered", "Numbered"], ["one", "1 of 1"], ["graded", "Graded"], ["custom", "Customs"]];
  // Filters a page leaves out: the Want List has no customs, button relics, 1 of 1s or graded cards to pick from.
  const PAGE_NO_FILTERS = { "want-list": new Set(["custom", "button", "one", "graded"]) };
  const SORTS = [["new", "Newest Added"], ["old", "Year: Oldest First"], ["recent", "Year: Newest First"], ["az", "A–Z"], ["serial", "Lowest Print Run"]];
  // A page's own default order: oldest to newest everywhere (Ian, 2026-11-26), except Rarest Cards (by print run) and Recent Additions (newest added).
  const defaultSort = (key) => ({ rarest: "serial", recent: "new" })[key] || "old";
  const state = { filters: new Set(), sort: "old", decade: "", team: "", pos: "", cpos: null, list: [], shown: 0, q: "", where: null };

  const SET_COLLATOR = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const setOrder = (a, b) => SET_COLLATOR.compare(a.name.replace(/^\d{4}(?:-\d{2})?\s+/, ""), b.name.replace(/^\d{4}(?:-\d{2})?\s+/, ""));
  function sortList(list, how) {
    const by = {
      new: (a, b) => (b.added > a.added ? 1 : b.added < a.added ? -1 : a.i - b.i),
      // Oldest first: by year, then set name A–Z (then card number, naturally: #2 before #10).
      // Newest first is the exact reverse: newest year first, set names Z–A within each year.
      old: (a, b) => a.year - b.year || setOrder(a, b) || a.i - b.i,
      recent: (a, b) => (b.year === 9999 ? 0 : b.year) - (a.year === 9999 ? 0 : a.year) || setOrder(b, a) || a.i - b.i,
      az: (a, b) => a.name.localeCompare(b.name),
      serial: (a, b) => rarity(a) - rarity(b) || a.i - b.i,
    }[how];
    return list.slice().sort(by);
  }
  function hl(text, q) {
    const t = esc(text); if (!q) return t;
    const words = q.split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return words.length ? t.replace(new RegExp(`(${words.map(esc).join("|")})`, "gi"), "<mark>$1</mark>") : t;
  }
  // How rare a card is, for sorting: its serial number, else its print run (unnumbered cards last).
  const rarity = (c) => c.serial || c.printRun || 1e9;
  // lite (letterman pages): no print run or AUTO badge; the print run is in the set's description instead.
  function badges(c, lite) {
    let b = "";
    if (c.added >= NEW_CUTOFF) b += `<span class="bd new">NEW</span>`;
    if (lite) {} else if (c.one) b += `<span class="bd one">1/1</span>`; else if (c.serial) b += `<span class="bd">/${c.serial}</span>`;
    else if (c.printRun) b += `<span class="bd pr" title="Print run of ${c.printRun} (not serial-numbered)">PR ${c.printRun}</span>`;
    if (c.tags.has("auto") && !lite) b += `<span class="bd auto">AUTO</span>`;
    if (c.tags.has("relic")) b += `<span class="bd mem" title="Memorabilia (relic)">MEM</span>`;
    if (c.grade) b += `<span class="bd">${esc(c.grade)}</span>`;
    if (c.backId) b += `<span class="bd back" title="Front and back">⇆</span>`;
    return b;
  }
  /* ---------- My picks: visitors star cards they like (owned cards only, not the Want List), up to 50. Saved in their
     own browser; #/picks shows them, and a shared link (#/picks/<ids>) shows the same cards to anyone. ---------- */
  const PICK_MAX = 50, PICK_KEY = "ian-picks";
  const pickId = (c) => cid(c).slice(-8);   // the end of the scan's Drive ID: short and unique across the collection
  // Want List items are other people's photos of cards I'm after, not scans of my cards: they're called "items" and left out of every count and stat.
  const isOwnedScan = (c) => !c.photo && !(SECTIONS[c.si] && SECTIONS[c.si].kind === "want");
  const ownedCount = () => CARDS.filter(isOwnedScan).length;
  const canPick = (c) => c && !c.photo && SECTIONS[c.si] && SECTIONS[c.si].kind !== "want";
  let PICKS = (() => { try { return JSON.parse(localStorage.getItem(PICK_KEY) || "[]").filter((x) => typeof x === "string").slice(0, PICK_MAX); } catch (e) { return []; } })();
  const isPicked = (c) => PICKS.includes(pickId(c));
  function savePicks() { try { localStorage.setItem(PICK_KEY, JSON.stringify(PICKS)); } catch (e) {} pickCount(); }
  const STAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>`;
  function pickStar(c) {
    if (!canPick(c)) return "";
    const on = isPicked(c);
    return `<span class="pick${on ? " on" : ""}" role="button" tabindex="0" data-pick="${c.i}" aria-pressed="${on}" aria-label="${on ? "Remove from" : "Add to"} my picks" title="${on ? "Remove from" : "Add to"} my picks">${STAR}</span>`;
  }
  function togglePick(c) {
    const id = pickId(c);
    if (PICKS.includes(id)) PICKS = PICKS.filter((x) => x !== id);
    else if (PICKS.length >= PICK_MAX) { toast(`You've picked ${PICK_MAX} cards, the most a list can hold. Remove one to add another.`); return false; }
    else PICKS.push(id);
    savePicks();
    document.querySelectorAll(`[data-pick="${c.i}"]`).forEach((el) => { const on = isPicked(c); el.classList.toggle("on", on); el.setAttribute("aria-pressed", on);
      el.setAttribute("aria-label", `${on ? "Remove from" : "Add to"} my picks`); el.title = `${on ? "Remove from" : "Add to"} my picks`; });
    if ((HASH() || "") === "#/picks") route();
    return true;
  }
  function pickCount() {
    const b = $("#picks-link"); if (!b) return;
    b.hidden = !PICKS.length; b.querySelector("b").textContent = PICKS.length;
    b.setAttribute("aria-label", `My picks: ${PICKS.length} card${PICKS.length === 1 ? "" : "s"}`);
  }
  function toast(msg) {
    let t = $("#toast"); if (!t) { document.body.insertAdjacentHTML("beforeend", `<div id="toast" class="toast" role="status"></div>`); t = $("#toast"); }
    t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 3200);
  }
  // A star sits inside the card button, so it handles the tap itself (and keeps the card from opening).
  const onStar = (e) => { const s = e.target.closest("[data-pick]"); if (!s) return false; e.preventDefault(); e.stopPropagation(); togglePick(cardAt(+s.dataset.pick)); return true; };
  document.addEventListener("click", onStar, true);
  document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-pick]")) onStar(e); }, true);
  function picksPage(shared) {
    const ids = shared ? shared.split(".").filter(Boolean).slice(0, PICK_MAX) : PICKS;
    const byId = new Map([...CARDS, ...DUPES].filter(canPick).map((c) => [pickId(c), c]));
    const list = ids.map((id) => byId.get(id)).filter(Boolean), missing = ids.length - list.length;
    setNav(""); setTitle(shared ? "Shared Picks" : "My Picks");
    const url = absURL("#/picks/" + list.map(pickId).join("."));
    const body = `Hi Ian,\n\nI'm interested in these cards from your site:\n\n${list.map((c, k) => `${k + 1}. ${c.name}`).join("\n")}\n\nSee them all: ${url}\n\n`;
    $("#app").innerHTML = `<div class="wrap coll c-royal"><div style="grid-column:1/-1;min-width:0">
      <div class="c-head"><div class="kick">${shared ? "Shared with you" : "Saved on this device"}</div><h1>${shared ? "Shared Picks" : "My Picks"}</h1>
      <p>${list.length ? `${fmt(list.length)} card${list.length === 1 ? "" : "s"}${shared ? " someone picked from my collection" : ` (up to ${PICK_MAX}). Tap the star on any card to add or remove it`}.` : `No picks yet. Tap the ☆ on any card in my collection to add it here (up to ${PICK_MAX}).`}${missing ? ` ${missing} card${missing === 1 ? " is" : "s are"} no longer on the site.` : ""}</p></div>
      ${list.length ? `<div class="b-row picks-tools">${binderBtn()}
        <button type="button" class="btn" id="pk-share">Share these picks</button>
        ${shared ? (list.some((c) => !isPicked(c)) && PICKS.length < PICK_MAX ? `<button type="button" class="btn" id="pk-add">Add these to my picks</button>` : "") : `<button type="button" class="btn" id="pk-clear">Clear all</button>`}</div>
        ${shared ? "" : contactHTML("Send these to Ian", `Cards I'm interested in (${list.length})`, body, `${list.length} picked cards`)}` : ""}
      <div class="grid" id="grid">${list.map((c) => cardHTML(c)).join("")}</div></div></div>`;
    state.list = list; state.binderItems = list;
    $("#pk-share")?.addEventListener("click", async (e) => {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title: "Card picks from IanBadeer.com", url }); } catch (err) {} return; }
      try { await navigator.clipboard.writeText(url); e.target.textContent = "Link copied"; } catch (err) { prompt("Copy this link:", url); }
      setTimeout(() => (e.target.textContent = "Share these picks"), 2000);
    });
    $("#pk-clear")?.addEventListener("click", () => { if (confirm(`Remove all ${list.length} picks?`)) { PICKS = []; savePicks(); picksPage(); } });
    $("#pk-add")?.addEventListener("click", () => { list.forEach((c) => { if (!isPicked(c) && PICKS.length < PICK_MAX) PICKS.push(pickId(c)); }); savePicks(); picksPage(shared); toast("Added to your picks."); });
  }
  // lite: letterman pages show the card without print run, AUTO or picks star.
  function cardHTML(c, q, lite) {
    // The tile is a plain box; its one keyboard button and the pick star sit side by side, never inside each other (nested controls break screen readers).
    // Clicking anywhere on the tile opens the card through the delegated click handler (see "Viewer").
    return `<div class="cd" data-i="${c.i}"><button class="cd-hit" type="button" aria-label="${esc(c.name)}"></button>
      <div class="ph"><img loading="lazy" decoding="async" alt="" src="${img(c.id, c.rk, 400)}" onload="this.classList.add('ok')"><div class="badges">${badges(c, lite)}</div>${lite ? "" : pickStar(c)}</div>
      <div class="cap"><b>${hl(c.title, q)}</b>${hl(c.sub, q)}${c.par ? `<br><span class="par">${hl(c.par, q)}</span>` : ""}</div></div>`;
  }
  const pctText = (sec) => sec.progressText || sec.progress + "%";
  // The live summary table for a collection, laid out like the Inventory Stats master:
  // a header row, then what's collected, then what's left (from "Left to Collect" on).
  function invBox(slug) {
    const rows = INV[slug]; if (!rows || rows.length < 2) return "";
    const [head, ...body] = rows, cut = body.findIndex((r) => /^left to collect/i.test(r[0]));
    const part = (list, cls) => list.length ? `<tbody class="${cls}">${list.map((r) => `<tr class="${/%$/.test(r[1]) || /^left to collect/i.test(r[0]) ? "key" : ""}"><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join("")}</tbody>` : "";
    return `<aside class="inv" aria-label="Collection stats"><table>
      <thead><tr><th>${esc(head[0])}</th><th>${esc(head[1] || "")}</th></tr></thead>
      ${part(cut < 0 ? body : body.slice(0, cut), "got")}${cut < 0 ? "" : part(body.slice(cut), "left")}</table></aside>`;
  }
  // Super Collection pages whose player has a Highlight Theater get a condensed preview box on the right (Ian, 2026-12-17); the section slug is the theater slug.
  const THEATER_SECS = new Set(["alex-gordon", "jermaine-dye"]);
  const theaterPrev = (slug) => THEATER_SECS.has(slug) ? `<a class="go-story th-prev" href="#/theater/${esc(slug)}" data-th-prev="${esc(slug)}" hidden></a>` : "";
  function fillTheaterPrev() {
    const el = $(".th-prev[data-th-prev]"); if (!el) return; const slug = el.dataset.thPrev;
    (ROT_DATA || (ROT_DATA = fetch("data/theater.json").then((r) => (r.ok ? r.json() : null)).catch(() => null))).then((d) => {
      const p = d && (d.players || []).find((x) => x.slug === slug && (x.moments || []).length && (PRIV || !x.private)); if (!p || !el.isConnected) return;
      const ids = [p.hero, ...p.eras.flatMap((e) => (e.cards || []).map((c) => c.id))].filter((x, k, a) => x && a.indexOf(x) === k).slice(0, 3);
      const cs = ids.map((id) => CARDS.find((c) => c.id === id)).filter(Boolean), n = p.moments.length;
      el.innerHTML = `<div class="go-fan">${cs.map((c) => `<img alt="" src="${img(c.id, c.rk, 240)}">`).join("")}</div>
        <div><span class="kick">Highlight Theater</span><h3>${esc(p.name)}</h3><p>${n} ${n === 1 ? "Stop" : "Stops"} With Video and Cards</p><span class="go-more">Enter the Theater →</span></div>`;
      el.hidden = false;
    });
  }
  // A section with a teamTag (Detroit Lions) shows its own Drive folder plus every card tagged with that team elsewhere
  // (e.g. the "Detroit Lions" subfolder in Nebraska Football Cards & Autos); each card is still filed once, in its home collection.
  // "alsoShow" (Royals): Alex Gordon's Royals-tagged cards and Ken Harvey's cards also show there (Ian, 2026-11-28).
  function sectionCards(si) { const t = SECTIONS[si] && SECTIONS[si].teamTag, also = (SECTIONS[si] && SECTIONS[si].alsoShow) || [];
    return CARDS.filter((c) => c.si === si || (SECTIONS[c.si].kind !== "want" && ((t && c.team === t) || also.some((r) =>
      (!r.section || (SECTIONS[c.si].slug === r.section && (!r.team || c.team === r.team))) && (!r.player || new RegExp("\\b" + r.player + "\\b").test(c.name)))))); }
  // A section with no scans yet (e.g. a new folder still being filled) stays out of menus and tiles.
  // A hidden section (config "hidden": true, e.g. Customs - Non-Sport) shows only through the Customs page.
  // Until the card list loads, every visible collection shows in the menu; once it's in, empty ones drop out.
  function shown(s) { return !s.hidden && (!CARDS_READY || sectionCards(SECTIONS.indexOf(s)).length > 0); }
  /* Fuzzy search: when a word matches nothing, swap in the closest known word (one typo, or two in long words). */
  let VOCAB = null;
  function cardVocab() {
    if (VOCAB) return VOCAB;
    VOCAB = new Map();
    CARDS.forEach((c) => c.hay.split(/[^a-z0-9']+/).forEach((w) => w.length > 2 && !/^\d+$/.test(w) && VOCAB.set(w, (VOCAB.get(w) || 0) + 1)));
    return VOCAB;
  }
  // Edit distance with swapped letters counting as one typo; gives up early once it's over `max`.
  function typoDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let p2 = null, p = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const r = [i]; let lo = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (p2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
        r.push(v); if (v < lo) lo = v;
      }
      if (lo > max) return max + 1;
      p2 = p; p = r;
    }
    return p[b.length];
  }
  function fixQuery(q, vocab, known, minLen = 4) {
    let changed = false;
    const out = q.toLowerCase().split(/\s+/).filter(Boolean).map((w) => {
      if (w.length < minLen || /\d/.test(w) || known(w)) return w;
      const max = w.length >= 8 ? 2 : 1;
      let best = null, bd = max + 1, bn = 0;
      vocab.forEach((n, t) => { const d = typoDist(w, t, max); if (d <= max && (d < bd || (d === bd && n > bn))) { best = t; bd = d; bn = n; } });
      if (best) { changed = true; return best; }
      return w;
    });
    return changed ? out.join(" ") : null;
  }
  // Plain-English search: "Gordon autos under /50", "1/1 relics", "Dye rookies 2000s", "Huskers patches before 1990".
  // Kind words, print runs and years become filters; the other words still have to appear in the card.
  const KIND_WORDS = [[/^(autos?|autographs?|autographed|signed|signatures?)$/, "auto", "autographs"], [/^(relics?|patch(es)?|memorabilia|swatch(es)?|game-?used)$/, "relic", "relics"],
    [/^(rookies?|rcs?)$/, "rc", "rookies"], [/^(numbered|serial(ized)?)$/, "numbered", "numbered"], [/^(graded|slabbed|slabs?)$/, "graded", "graded"],
    [/^(customs?)$/, "custom", "customs"], [/^(1\/1s?|one-of-ones?|oneofones?)$/, "one", "1 of 1"]];
  const FILLER = new Set("show me my all the a an of with and cards card i have from in for by on any that are is".split(" "));
  function parseQuery(q) {
    // "=Jermaine Dye": exactly that player's own cards (used by the players ranking, so its counts match).
    if (q.startsWith("=")) { const who = q.slice(1).trim().toLowerCase(); return { words: [], tests: [(x) => plainTitle(x).toLowerCase() === who], said: [`only ${q.slice(1).trim()}`] }; }
    let t = q.toLowerCase().replace(/[“”]/g, '"').replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1").replace(/\b([a-z]{2})\.(?=\s|$)/g, "$1").replace(/\bone of (one|1)\b|\b1 of 1\b/g, "1/1");
    const tests = [], said = [];
    // Print runs: "under /50", "/25 or less", "numbered to 10 or lower", "less than 100", "below /99"
    t = t.replace(/\b(?:under|below|less than|lower than|up to|at most)\s*\/?\s*(\d+)\b|\/(\d+)\s*(?:or\s*(?:less|lower|under|below))|(?:numbered|#'?d)\s*(?:to\s*)?\/?(\d+)\s*or\s*(?:less|lower)/g, (m, a, b, c) => {
      const n = +(a || b || c), under = /under|below|less than|lower than/.test(m); tests.push((x) => x.serial > 0 && (under ? x.serial < n : x.serial <= n)); said.push(under ? `numbered under /${n}` : `numbered /${n} or lower`); return " "; });
    t = t.replace(/\b(?:over|above|more than|higher than)\s*\/\s*(\d+)\b/g, (m, a) => { tests.push((x) => x.serial > +a); said.push(`numbered over /${a}`); return " "; });
    // Years: "2010s", "1990-1995", "before 1990", "after 2010", "since 2015"
    t = t.replace(/\b((?:19|20)\d)0'?s\b/g, (m, d) => { const a = +d * 10; tests.push((x) => x.year >= a && x.year <= a + 9); said.push(`${a}s`); return " "; });
    t = t.replace(/\b((?:19|20)\d{2})\s*(?:-|–|to)\s*((?:19|20)\d{2})\b/g, (m, a, b) => { tests.push((x) => x.year >= +a && x.year <= +b); said.push(`${a}–${b}`); return " "; });
    t = t.replace(/\b(before|pre|after|since|post)[- ]?((?:19|20)\d{2})\b/g, (m, w, y) => { const before = /before|pre/.test(w);
      tests.push((x) => x.year < 9999 && (before ? x.year < +y : w === "since" ? x.year >= +y : x.year > +y)); said.push(`${w} ${y}`); return " "; });
    const words = [];
    t.split(/\s+/).filter(Boolean).forEach((w) => {
      const k = KIND_WORDS.find(([re]) => re.test(w));
      if (k) { tests.push((x) => x.tags.has(k[1])); said.push(k[2]); }
      else if (/^(19|20)\d{2}$/.test(w)) { tests.push((x) => x.year === +w); said.push(w); }
      else if (/^(huskers?|cornhuskers?|nebraska)$/.test(w)) { tests.push((x) => /nebraska|husker/.test(x.hay)); said.push("Huskers"); }
      else if (!FILLER.has(w)) words.push(w);
    });
    return { words, tests, said: [...new Set(said)] };
  }
  function search(list, q) {
    const { words, tests } = parseQuery(q);
    if (!words.length && !tests.length) return list;
    // A bare number ("kenny bell 107", "#107") matches that whole number (card #107, SN107, /107), never part of a longer one (1107, 2107).
    const hit = words.map((w) => { const m = /^#?(\d{1,4})$/.exec(w); return m ? ((re) => (c) => re.test(c.hay))(new RegExp("(?<!\\d)" + m[1] + "(?!\\d)")) : (c) => c.hay.includes(w); });
    return list.filter((c) => hit.every((f) => f(c)) && tests.every((f) => f(c)));
  }

  /* ---------- Views ---------- */
  // One order everywhere (menu, home tiles, sidebar): the Nebraska sections, Gordon, Dye, Customs,
  // the other collections, Detroit Lions last. "customs" stands for the Customs page.
  const LAST = ["lions"];
  function siteOrder() {
    const secs = SECTIONS.filter(shown), other = secs.filter((s) => !isNeb(s));
    const lead = other.filter((s) => !LAST.includes(s.slug)).slice(0, 2);
    return [...secs.filter(isNeb), ...lead, "customs", ...other.filter((s) => !lead.includes(s) && !LAST.includes(s.slug)), ...other.filter((s) => LAST.includes(s.slug))];
  }
  // Nebraska sections and the Husker autograph pages share one "Nebraska Cornhuskers" dropdown.
  const isNeb = (s) => /^husker-/.test(s.slug);
  function renderNav() {
    const neb = SECTIONS.filter((s) => shown(s) && isNeb(s));
    // Four menus: Nebraska Cornhuskers, Super Collections, Team Collections, Explore.
    const sl = (slug) => SECTIONS.find((x) => x.slug === slug && shown(x));
    const sec = (slug) => { const x = sl(slug); return x ? `<a href="#/c/${x.slug}" data-s="${x.slug}">${esc(x.title)}</a>` : ""; };
    const used = ["alex-gordon", "jermaine-dye", "royals", "lions", "want-list"];
    const rest = SECTIONS.filter((x) => shown(x) && !isNeb(x) && !used.includes(x.slug)).map((x) => sec(x.slug));
    const groups = [
      ["Super Collections", "dd-menu-super", [sec("alex-gordon"), sec("jermaine-dye")]],
      ["Team Collections", "dd-menu-team", [sec("royals"), sec("lions")]],
      ["Explore", "dd-menu-explore", [`<a href="#/recent" data-s="recent">Recent Additions</a>`, `<a href="#/customs" data-s="customs">Custom Cards</a>`, `<a href="#/theater" data-s="theater">Highlight Theater</a>`, `<a href="#/duplicates" data-s="duplicates">Duplicates</a>`, sec("want-list"), (DATA.site.media?.items || []).length ? `<a href="#/media" data-s="media">Media</a>` : "", PRIV ? `<a href="#/tracker" data-s="tracker">Site Completeness</a>` : "", ...rest]],
    ].map(([t, id, items]) => [t, id, items.filter(Boolean)]).filter((g) => g[2].length);
    // Explore lists its pages A to Z by label (Ian, 2026-12-11).
    const label = (a) => a.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&");
    groups.forEach((g) => { if (g[1] === "dd-menu-explore") g[2].sort((a, b) => label(a).localeCompare(label(b), "en", { sensitivity: "base" })); });
    const btn = (t, id, bid) => `<button type="button" class="dd-btn"${bid ? ` id="${bid}"` : ""} data-menu="${id}" aria-expanded="false" aria-controls="${id}">${t} <span aria-hidden="true">▾</span></button>`;
    $("#nav").innerHTML = btn("Nebraska Cornhuskers", "dd-menu", "dd-btn") + groups.map((g) => btn(g[0], g[1])).join("");
    const chases = (DATA.site.chases || []).filter((x) => PRIV || !PRIV_PAGES.has("chase/" + x.slug)).map((x, k) => `<a href="#/chase/${x.slug}" data-s="chase-${x.slug}"${k === 0 ? ' class="sep"' : ""}>${esc(x.title)}</a>`).join("");
    document.body.insertAdjacentHTML("beforeend", `<div class="dd-menu" id="dd-menu" hidden>${neb.map((s) => `<a href="#/c/${s.slug}" data-s="${s.slug}">${esc(s.title)}</a>`).join("")}${chases}</div>`
      + groups.map((g) => `<div class="dd-menu" id="${g[1]}" hidden>${g[2].join("")}</div>`).join(""));
    document.querySelectorAll(".dd-btn[data-menu]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const m = $("#" + b.dataset.menu), was = !m.hidden; closeDD(); if (!was) openDD(b); }));
    // The autograph pages appear once the checklist data has been published.
    fetch("data/lists/husker-pros.json", { method: "HEAD" }).then((r) => {
      if (!r.ok || $('#dd-menu a[data-s="checklist"]')) return;
      $("#dd-menu").insertAdjacentHTML("beforeend", `${CK_PAGES.map((x, k) => `<a href="#/checklist${x.path}" data-s="checklist${x.path}"${k === 0 ? ' class="sep"' : ""}>${x.label}</a>`).join("")}
        <a href="#/nfl-huskers" data-s="nfl-huskers" class="sep">Husker Bios</a>
        <a href="#/nfl-teams" data-s="nfl-teams">Huskers by NFL Team</a><a href="#/huskers-in-the-nfl" data-s="huskers-in-the-nfl">Nebraska Huskers in the NFL</a>${PRIV ? `<a href="#/huskers-in-mlb" data-s="huskers-in-mlb">Nebraska Huskers in MLB</a><a href="#/husker-stats" data-s="husker-stats">Husker Career Stats</a>` : ""}<a href="#/husker-faq" data-s="husker-faq">Husker Pros FAQ</a>`);
      setNav(NAV_NOW);
    }).catch(() => {});
  }
  function openDD(at) {
    const btn = at || $("#dd-btn"), m = $("#" + (btn.dataset.menu || "dd-menu"));
    if (m.querySelector('a[href="#/nfl-huskers"]')) warmHub();
    closeDD();
    const b = btn.getBoundingClientRect();
    m.hidden = false;
    const w = m.offsetWidth, z = pageZoom();
    m.style.top = b.bottom / z + 6 + "px";
    m.style.left = Math.max(12, Math.min(b.left / z, innerWidth / z - w - 12)) + "px";
    m.style.maxHeight = innerHeight / z - b.bottom / z - 18 + "px";   // a long menu scrolls inside itself; scrolling the page would close it
    m.scrollTop = 0;
    if (btn.classList.contains("dd-btn")) btn.setAttribute("aria-expanded", "true");
  }
  function closeDD() {
    document.querySelectorAll(".dd-menu").forEach((m) => { m.hidden = true; m.querySelectorAll("a.tap").forEach((a) => a.classList.remove("tap")); });
    document.querySelectorAll(".dd-btn").forEach((b) => b.setAttribute("aria-expanded", "false"));
  }
  document.addEventListener("click", (e) => { if (!e.target.closest(".dd-menu")) closeDD(); else if (e.target.closest("a")) { const a = e.target.closest("a"); a.classList.add("tap"); setTimeout(closeDD, 160); } });
  // Husker Bios is a big page: begin its downloads the moment a finger lands on the link, or the menu opens.
  document.addEventListener("pointerdown", (e) => { const a = e.target.closest && e.target.closest('.dd-menu a[href="#/nfl-huskers"]'); if (a) warmHub(); }, { passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.querySelector(".dd-menu:not([hidden])")) { closeDD(); $("#dd-btn").focus(); } });
  addEventListener("scroll", closeDD, { passive: true }); addEventListener("resize", closeDD);
  $("#nav").addEventListener("scroll", closeDD, { passive: true });
  function renderFoot() {
    const s = DATA.site;
    $("#foot").innerHTML = `<div class="wrap"><span>Trades, questions, or a card I need? ${gform() ? `<button type="button" class="linkish" data-form data-item="" data-body="">Send me a message</button> · ` : ""}<button type="button" class="linkish" data-mail data-subject="Hello from IanBadeer.com">Email me</button> · <button type="button" class="linkish" data-copymail>Copy my email</button></span><span>Site Updated ${esc(DATA.generated.slice(5, 7) + "-" + DATA.generated.slice(0, 4))} · <a href="#/about">About &amp; sharing</a> · <a href="site-map/">Site map</a></span></div>`;
  }
  // Each page gets its own browser-tab title, so tabs, bookmarks and shared links say where they go.
  function setTitle(t) { document.title = t ? `${t} · IanBadeer.com` : "IanBadeer.com"; }
  let NAV_NOW = null;
  function setNav(slug) {
    NAV_NOW = slug;
    document.querySelectorAll("#nav a, .dd-menu a").forEach((a) => (a.dataset.s === slug ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    document.querySelectorAll(".dd-btn[data-menu]").forEach((b) => b.classList.toggle("on", !!$("#" + b.dataset.menu + " a[aria-current]")));
    mbarCat();
  }
  /* ---------- Phones: the slim bar that stays at the top once the header has scrolled away ---------- */
  // Its middle button is the collection you're in: "Nebraska" opens the Nebraska menu, others go to their page.
  function mbarCat() {
    const el = $("#mb-cat"), s = NAV_NOW || ""; if (!el) return;
    const neb = /^(husker-|checklist|nfl-|chase-)/.test(s), a = !neb && s && document.querySelector(`.dd-menu a[data-s="${s}"]`);
    el.hidden = !(neb || a); el.classList.toggle("dd", neb);
    el.textContent = neb ? "Nebraska" : a ? a.textContent : "";
    el.setAttribute("href", neb ? toURL("#/") : a ? a.getAttribute("href") : toURL("#/"));
  }
  $("#mb-cat").addEventListener("click", (e) => {
    if (!e.currentTarget.classList.contains("dd")) return;
    e.preventDefault(); e.stopPropagation();
    $("#dd-menu") && ($("#dd-menu").hidden ? openDD(e.currentTarget) : closeDD());
  });
  // Phones: the whole search box lives in the slim top bar (on every page); wider screens keep it in the header.
  const phoneBar = window.matchMedia("(max-width: 860px)"), searchForm = $("#search-form"), headDice = $("#dice");
  function placeSearch() {
    if (phoneBar.matches) $("#mbar").insertBefore(searchForm, $("#mb-dice"));
    else headDice.parentNode.insertBefore(searchForm, $("#picks-link"));
    scopeUI();
  }
  function sitePlaceholder() {
    return phoneBar.matches ? "Search cards" : `Search ${fmt(scansCount())} scans… try “Triple Threads”`;
  }
  let pageApply = null;   // set by a collection page: re-runs its grid with the box's text
  phoneBar.addEventListener("change", placeSearch); placeSearch();
  $("#mb-dice").addEventListener("click", () => $("#dice").click());
  // Data saver: the header button (desktop) and the slim bar's button (phones) both switch it. Green = on, grey = off.
  const saverBtns = [...document.querySelectorAll("[data-saver]")];
  function applySaver() { saverBtns.forEach((b) => { b.setAttribute("aria-pressed", String(SAVER)); b.title = SAVER ? "Data saver on: smaller images" : "Data saver off: full-size images"; }); }
  function setSaver(on) {
    SAVER = on; try { localStorage.setItem("dataSaver", on ? "1" : "0"); } catch (e) {}
    applySaver();
    if ($("#viewer").hidden) route(); else showCard();   // redraw with the new image sizes
  }
  let saverTaps = [];
  saverBtns.forEach((b) => b.addEventListener("click", () => {
    const now = Date.now(); saverTaps = saverTaps.filter((x) => now - x < 2500); saverTaps.push(now);
    if (saverTaps.length >= 5) {   // the 4 earlier taps toggled Data saver back to where it started, so this one only flips the private pages
      saverTaps = []; PRIV = !PRIV; try { localStorage.setItem("priv", PRIV ? "1" : "0"); } catch (e) {}
      toast(PRIV ? "Private Pages On" : "Private Pages Off"); setTimeout(() => { if (!PRIV && /^#\/(chase\/(cracked-ice|logo-patches|precious-metal-gems)|tracker|huskers-in-mlb|husker-stats)/.test(location.hash)) location.hash = "#/"; location.reload(); }, 700);
      return;
    }
    setSaver(!SAVER);
  }));
  applySaver();
  $("#q").addEventListener("focus", () => { if (!CARDS_READY) loadCards().catch(() => {}); });
  if ("IntersectionObserver" in window) new IntersectionObserver(([en]) => { $("#mbar").classList.toggle("on", !en.isIntersecting); closeDD(); }).observe($(".top"));

  /* ---------- Contact: my address is only put together when someone clicks, so scrapers can't read it ---------- */
  const myEmail = () => { const c = DATA.site.contact || {}; try { return c.code ? atob(c.code).split("").reverse().join("") : ""; } catch (e) { return ""; } };
  // An email button (opens the visitor's mail app with the subject and message filled in), plus a fallback
  // for people without a mail app: copy my email, or the Google Form when one is set up.
  // A Google Form, filled in from a form on this page, delivers messages to me (config: contact.googleForm =
  // {"id": "<form id from its link>", "fields": {"name": "entry…", "email": "entry…", "item": "entry…", "message": "entry…"}}).
  const gform = () => { const g = (DATA.site.contact || {}).googleForm || {}; return g.id && g.fields && g.fields.email && g.fields.message ? g : null; };
  // A contact button: opens the form on this page when it's set up, otherwise the visitor's email app.
  // Underneath, the other ways to reach me.
  function contactHTML(label, subject, body, item) {
    const data = `data-subject="${esc(subject)}" data-body="${esc(body)}" data-item="${esc(item || "")}"`;
    if (gform()) return `<div class="cta"><button type="button" class="btn have-btn" data-form ${data}>✉ ${esc(label)}</button>
      <small class="cta-alt">Prefer email? <button type="button" class="linkish" data-mail ${data}>Email me</button> · <button type="button" class="linkish" data-copymail>Copy my email</button></small></div>`;
    return `<div class="cta"><button type="button" class="btn have-btn" data-mail ${data}>✉ ${esc(label)}</button>
      <small class="cta-alt">No email app? <button type="button" class="linkish" data-copymail>Copy my email</button></small></div>`;
  }
  function openForm(item, body) {
    const g = gform(); if (!g) return;
    let dlg = $("#cform");
    if (!dlg) {
      document.body.insertAdjacentHTML("beforeend", `<dialog id="cform" class="cform" aria-labelledby="cform-h">
        <form method="dialog" novalidate>
          <div class="cf-top"><h2 id="cform-h">Send Me a Message</h2><button type="button" class="cf-x" aria-label="Close">✕</button></div>
          <label>Your name<input name="name" autocomplete="name" required></label>
          <label>Your email<input name="email" type="email" autocomplete="email" required></label>
          <label>Card or player<input name="about"></label>
          <label>Message<textarea name="message" rows="5" required></textarea></label>
          <label class="cf-hp" aria-hidden="true">Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label>
          <p class="cf-err" hidden></p>
          <div class="cf-go"><button type="submit" class="btn have-btn">Send</button><small>I'll reply by email.</small></div>
        </form>
        <div class="cf-done" hidden><h2>Thanks!</h2><p>Your message is on its way. I'll reply by email.</p><button type="button" class="btn cf-x">Close</button></div>
      </dialog>`);
      dlg = $("#cform");
      dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest(".cf-x")) dlg.close(); });
      dlg.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.target, err = f.querySelector(".cf-err"), v = (n) => f.elements.namedItem(n).value.trim();
        if (v("website")) { dlg.querySelector(".cf-done").hidden = false; f.hidden = true; return; }   // a bot filled the trap field
        if (!v("name") || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v("email")) || !v("message")) {
          err.textContent = "Please add your name, a valid email address and a message."; err.hidden = false; return;
        }
        const g2 = gform(), fd = new FormData();
        // With no separate card/player question on the Google Form, the card or player goes at the top of the message.
        const msg = !g2.fields.item && v("about") ? `About: ${v("about")}\n\n${v("message")}` : v("message");
        [["name", v("name")], ["email", v("email")], ["item", v("about")], ["message", msg]].forEach(([k, val]) => g2.fields[k] && fd.append(g2.fields[k], val));
        f.querySelector("[type=submit]").disabled = true;
        try {
          // Google Forms doesn't let other sites read its reply, so a request that goes through counts as sent.
          await fetch(`https://docs.google.com/forms/d/e/${encodeURIComponent(g2.id)}/formResponse`, { method: "POST", mode: "no-cors", body: fd });
          f.hidden = true; dlg.querySelector(".cf-done").hidden = false;
        } catch (x) {
          err.textContent = "That didn't send. Check your connection, or use “Email me” instead."; err.hidden = false;
        } finally { f.querySelector("[type=submit]").disabled = false; }
      });
    }
    const f = dlg.querySelector("form");
    f.reset(); f.hidden = false; f.querySelector(".cf-err").hidden = true; dlg.querySelector(".cf-done").hidden = true;
    f.elements.namedItem("about").value = item || ""; f.elements.message.value = body ? body.replace(/^Hi Ian,\s*/, "") : "";
    dlg.showModal(); f.elements.name.focus();
  }
  document.addEventListener("click", async (e) => {
    const fb = e.target.closest("[data-form]");
    if (fb) { openForm(fb.dataset.item, fb.dataset.body); return; }
    const m = e.target.closest("[data-mail]");
    if (m) { location.href = `mailto:${myEmail()}?subject=${encodeURIComponent(m.dataset.subject || m.dataset.mail || "")}&body=${encodeURIComponent(m.dataset.body || "")}`; return; }
    const cp = e.target.closest("[data-copymail]"); if (!cp) return;
    const a = myEmail();
    try { await navigator.clipboard.writeText(a); cp.textContent = `Copied ${a}`; } catch (err) { cp.textContent = a; }
  });

  // Home: three quick paths for different visitors, and the Jermaine Dye career story.
  function startHere() {
    const go = (h, t) => `<a href="${h}">${t} →</a>`;
    const col = (slug, t) => SECTIONS.some((x) => x.slug === slug) ? go(`#/c/${slug}`, t) : "";
    return `<section class="start" aria-label="Start here">
      <div class="go-card"><div class="go-logos"><img class="go-logo" alt="Kansas City Royals logo" loading="lazy" src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/78/Kansas_City_Royals_Primary_Logo.svg/120px-Kansas_City_Royals_Primary_Logo.svg.png" onerror="this.remove()"></div><h3>Royals Fans</h3><p>Check out the Gordon and Dye Super Collections, or the Kansas City Royals Team Collection.</p>
        <div class="go-links">${col("alex-gordon", "Alex Gordon")}${col("jermaine-dye", "Jermaine Dye")}${col("royals", "Kansas City Royals")}</div></div>
      <div class="go-card"><div class="go-logos"><img class="go-logo" alt="Nebraska Cornhuskers logo" loading="lazy" src="https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Nebraska_Cornhuskers_logo.svg/120px-Nebraska_Cornhuskers_logo.svg.png" onerror="this.remove()"></div><h3>Husker Fans</h3><p>Dig into the history of NFL Huskers, check out the autographs, and see an epic Husker card collection.</p>
        <div class="go-links">${go("#/checklist", "NFL Huskers Autograph List")}${go("#/nfl-huskers", "Husker Bios")}${col("husker-football", "Nebraska Football Cards &amp; Autos")}</div></div>
      <div class="go-card"><div class="go-logos"><span class="go-logo tcdb-badge" aria-label="TCDb">TCDb</span><img class="go-logo" alt="YouTube logo" loading="lazy" src="https://upload.wikimedia.org/wikipedia/commons/thumb/0/09/YouTube_full-color_icon_%282017%29.svg/120px-YouTube_full-color_icon_%282017%29.svg.png" onerror="this.remove()"></div><h3>Collectors &amp; Traders</h3><p>Interviews, my TCDb how-to videos, the cards I'm still hunting, and my duplicates.</p>
        <div class="go-links">${(DATA.site.media?.items || []).length ? go("#/media", "Media &amp; interviews") : ""}${col("want-list", "Want List")}${go("#/duplicates", "Duplicates")}${go("https://www.tcdb.com/Profile.cfm/DyeHardFan", "Trade with me on TCDb").replace("<a ", '<a class="go-tcdb" ').replace("→", "↗").replace("<a ", '<a target="_blank" rel="noopener" ')}</div></div>
      <a class="go-story go-theater" href="#/theater" data-rot aria-live="off" hidden></a>
    </section>`;
  }

  // Home: a Highlight Theater player that changes every few seconds (pauses while hovered or focused; stays put for reduced motion).
  let ROT_DATA = null;
  function startRotator() {
    const el = $("[data-rot]"); if (!el) return;
    (ROT_DATA || (ROT_DATA = fetch("data/theater.json").then((r) => (r.ok ? r.json() : null)).catch(() => null))).then((d) => {
      const list = d && (d.players || []).filter((p) => (p.moments || []).length && (PRIV || !p.private)); if (!list.length || !el.isConnected) return;
      let i = Math.floor(Date.now() / 864e5) % list.length, timer = 0, held = false;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const show = () => {
        const p = list[i], ids = [p.hero, ...p.eras.flatMap((e) => (e.cards || []).map((c) => c.id))].filter((x, k, a) => x && a.indexOf(x) === k).slice(0, 3);
        const cs = ids.map((id) => CARDS.find((c) => c.id === id)).filter(Boolean);
        const n = p.moments.length;
        el.href = `#/theater/${p.slug}`;
        el.innerHTML = `<div class="go-fan">${cs.map((c) => `<img alt="" src="${img(c.id, c.rk, 240)}">`).join("")}</div>
          <div><span class="kick">Highlight Theater</span><h3>${esc(p.name)}</h3><p>${esc([p.position, p.years].filter(Boolean).join(" · "))} · ${n} ${n === 1 ? "Stop" : "Stops"} With Video and Cards</p><span class="go-more">Enter the Theater →</span></div>`;
        el.hidden = false;
      };
      const step = () => { if (!el.isConnected) return clearInterval(timer); if (held) return; el.classList.add("out"); setTimeout(() => { i = (i + 1) % list.length; show(); el.classList.remove("out"); }, reduce ? 0 : 350); };
      show();
      if (list.length > 1 && !reduce) timer = setInterval(step, 6000);
      ["mouseenter", "focusin", "touchstart"].forEach((e) => el.addEventListener(e, () => { held = true; }, { passive: true }));
      ["mouseleave", "focusout"].forEach((e) => el.addEventListener(e, () => { held = false; }));
    });
  }

  // Card of the day: one card from the best of the best, the same all day. The top of the rarest list: 1 of 1s and
  // numbered /5 or less, never customs, programs, schedules, index cards, posters, oversize or letters.
  const COTD_BAD = /custom|program|schedule|index|poster|postcard|fathead|magazine|ticket|newspaper|letter|\b\d+x\d+\b|box (?:loader|topper)|checklist|\bsold\b/i;
  function cardOfDay() {
    const ok = (c) => !c.tags.has("custom") && !c.photo && (c.one || (c.serial && c.serial <= 5))
      && /^(?:19|20)\d\d(?:-\d\d)?\s.+#\S+/.test(c.name) && !COTD_BAD.test(c.name);
    const pool = CARDS.filter(ok); if (!pool.length) return "";
    const d = new Date(), day = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    let h = day; h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    const c = pool[(h >>> 0) % pool.length];
    return `<aside class="cotd-big" aria-label="Card of the day"><span class="kick">Card of the day</span>
      <a class="cotd-card" href="#/card/${cid(c)}" aria-label="${esc(c.name)}"><img alt="" src="${img(c.id, c.rk, 1200)}"></a>
      <div class="cap"><b>${esc(c.title)}</b>${esc(c.sub)}${c.par ? `<br><span class="par">${esc(c.par)}</span>` : ""}</div></aside>`;
  }

  // Homepage: two full-screen doors. Each section sticks to the top and the next one slides up over it.
  // Scans over time: cards added per week (bars) and the running total of scans (line), from each card's added date.
  function scanChart(list = CARDS) {
    const DAY = 864e5, dated = list.map((c) => c.added).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x || ""));
    if (!dated.length) return "";
    const monday = (t) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
    const perWeek = new Map();
    dated.forEach((x) => { const [y, m, d] = x.split("-").map(Number), k = monday(Date.UTC(y, m - 1, d)); perWeek.set(k, (perWeek.get(k) || 0) + 1); });
    // The chart starts at the week of 1 November 2026; the running total still counts every scan before it.
    const keys = [...perWeek.keys()], first = monday(Date.UTC(2026, 10, 1)), last = Math.max(...keys);
    let cum = 0; keys.forEach((k) => { if (k < first) cum += perWeek.get(k); });
    const base = cum, series = [];
    for (let t = first; t <= last; t += 7 * DAY) { const n = perWeek.get(t) || 0; cum += n; series.push({ t, n, cum }); }
    const total = cum, maxN = Math.max(1, ...series.map((s) => s.n)), peak = series.reduce((a, b) => (b.n > a.n ? b : a));
    const latest = series[series.length - 1];
    const W = 640, H = 240, pl = 40, pr = 44, pt = 14, pb = 26, pw = W - pl - pr, ph = H - pt - pb, step = pw / series.length, bw = Math.max(2, step * 0.8);
    const yBar = (n) => pt + ph * (1 - n / maxN), yCum = (c) => pt + ph * (1 - (c - base) / Math.max(1, total - base));
    const bars = series.map((s, i) => `<rect class="sc-bar" x="${(pl + i * step + (step - bw) / 2).toFixed(1)}" y="${yBar(s.n).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pt + ph - yBar(s.n)).toFixed(1)}"/>`).join("");
    const pts = series.map((s, i) => `${(pl + i * step + step / 2).toFixed(1)},${yCum(s.cum).toFixed(1)}`);
    const years = series.map((s, i) => { const e = new Date(s.t + 6 * DAY); return e.getUTCMonth() === 0 && e.getUTCDate() <= 7 ? `<text class="sc-ax" x="${(pl + i * step).toFixed(1)}" y="${H - 8}">${e.getUTCFullYear()}</text>` : ""; }).join("");
    const fmt = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return `<section class="scan-chart" aria-label="Scans over time">
      <p class="sc-sum"><b>${total.toLocaleString("en-US")}</b> scans · most added in one week: <b>${peak.n.toLocaleString("en-US")}</b> (week of ${fmt(peak.t)}) · latest week: <b>${latest.n.toLocaleString("en-US")}</b></p>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cards added per week and total scans over time, ${total} scans so far">
        <line class="sc-base" x1="${pl}" x2="${W - pr}" y1="${pt + ph}" y2="${pt + ph}"/>
        <text class="sc-ax" x="${pl - 6}" y="${pt + 4}" text-anchor="end">${maxN}</text>
        <text class="sc-ax" x="${pl - 6}" y="${pt + ph}" text-anchor="end">0</text>
        <text class="sc-ax" x="${W - pr + 6}" y="${pt + 4}">${total.toLocaleString("en-US")}</text>
        <text class="sc-ax" x="${W - pr + 6}" y="${pt + ph}">${base.toLocaleString("en-US")}</text>
        ${bars}
        <polyline class="sc-line" points="${pts.join(" ")}"/>
        ${years}
      </svg>
      <div class="sc-key"><span><i class="sw sw-bar"></i>Added that week (left)</span><span><i class="sw sw-line"></i>Total scans (right)</span></div>
    </section>`;
  }

  function home() {
    setNav(null); setTitle("");
    $("#app").innerHTML = `<div class="wrap-tiles"><span class="scroll-cue" aria-hidden="true"></span>
      <a class="tile-full tile-cards" href="#/cards" style="--tile-bg:#0b0d10;--tile-fg:#ffffff">
        <div class="tile-copy"><h1>The Cards</h1>
          <p>Legends remembered through cardboard treasures</p></div>
        <img class="tile-bg" width="3400" height="1818" src="assets/home-cards.jpg?v=2" alt="">
      </a>
      <a class="tile-full tile-players" href="#/nfl-huskers" style="--tile-bg:#e0283f;--tile-fg:#fff8e7">
        <div class="tile-copy"><p class="tile-k">Husker pro history</p><h1>The Players</h1>
          <p>Nebraska players who went on to the NFL, MLB, NBA and beyond.</p></div>
        <img class="tile-bg" width="2752" height="1536" src="assets/home-players.jpg?v=2" alt="Illustrative artwork of a vintage football player (not a real person)">
        <span class="tile-tag">Illustrative</span>
      </a>
      <a class="tile-full tile-chase" href="#/checklist" style="--tile-bg:#c9a46a;--tile-fg:#2a1a08">
        <div class="tile-copy"><h1>The Chase</h1>
          <p>One autograph of every Husker to play in the NFL</p></div>
        <img class="tile-bg" width="3400" height="2261" src="assets/home-chase.jpg?v=2" alt="">
      </a>
    </div>`;
    const cue = $(".scroll-cue");
    if (cue) { const hide = () => { if (window.scrollY > 40) { cue.classList.add("gone"); window.removeEventListener("scroll", hide); } }; window.addEventListener("scroll", hide, { passive: true }); }
  }

  // The cards page: the card of the day, the collection stats and the collection tiles.
  function cardsHome() {
    setNav(null); setTitle("");
    const s = DATA.site;
    const newest = sortList(CARDS.filter(isOwnedScan), "new").slice(0, 40);
    const ones = CARDS.filter((c) => c.one).length;
    const tiles = siteOrder().map((sec) => {
      if (sec === "customs") return customsTile();
      const si = SECTIONS.indexOf(sec);
      const list = sectionCards(si);
      const pick = [...list.filter((c) => c.one || c.tags.has("relic")), ...list].filter((c, k, a) => a.indexOf(c) === k);
      const step = Math.max(1, Math.floor(pick.length / 4));
      const four = [0, 1, 2, 3].map((k) => pick[k * step]).filter(Boolean);
      return `<a class="tile c-${sec.color}" href="#/c/${sec.slug}">
        <div class="fan">${four.map((c) => `<img loading="lazy" alt="" src="${img(c.id, c.rk, 240)}">`).join("")}</div>
        <h3>${esc(sec.title.replace(/\s*Cards & Autos$/i, ""))}</h3>
        ${sec.progress ? `<div class="bar"><i style="width:${sec.progress}%"></i></div>` : ""}
        <div class="tm"><span>${fmt(list.length)} ${sec.kind === "want" ? "items" : "scans"}</span><span>${sec.progress ? pctText(sec) + " complete" : sec.groups.length > 1 ? sec.groups.length + " groups" : ""}</span></div></a>`;
    }).join("");
    function customsTile() {   // Customs isn't a Drive section (cards are tagged custom), so it gets its own tile
      const list = CARDS.filter((c) => c.tags.has("custom")); if (!list.length) return "";
      const step = Math.max(1, Math.floor(list.length / 4)), four = [0, 1, 2, 3].map((k) => list[k * step]).filter(Boolean);
      return `<a class="tile c-gold" href="#/customs"><div class="fan">${four.map((c) => `<img loading="lazy" alt="" src="${img(c.id, c.rk, 240)}">`).join("")}</div>
        <h3>Customs</h3><div class="tm"><span>${fmt(list.length)} scans</span><span>${PHOTOS.length ? PHOTOS.length + " photos with players" : ""}</span></div></a>`;
    }
    const nCust = CARDS.filter((c) => c.tags.has("custom")).length;
    $("#app").innerHTML = `<div class="wrap cards-landing">
      <header class="cl-head">
        <div><span class="kick">${fmt(ownedCount())} scans · ${fmt(ones)} one-of-ones</span>
          <h1>The Cards</h1>
          <p>Legends remembered through cardboard treasures. Pick a collection to dive in, or jump straight to something below.</p></div>
        <nav class="cl-quick" aria-label="Quick links">
          <a href="#/all">Everything</a><a href="#/recent">Newest</a><a href="#/rarest">Rarest</a>${nCust ? `<a href="#/customs">Customs</a>` : ""}<a href="#/letters">Letterman sets</a>${DUPES.length ? `<a href="#/duplicates">Duplicates</a>` : ""}<a href="#/stats">Stats</a><a href="#/random">Surprise me</a>
        </nav>
      </header>
      <div class="sec-h"><h2>Collections</h2></div>
      <section class="tiles" style="margin-bottom:48px">${tiles}</section>
      <div class="cl-feature">
        ${cardOfDay()}
        <div class="cl-feature-r">
          <div class="sec-h"><h2>Newest Additions</h2><a href="#/all">Browse everything →</a></div>
          <section class="mq" aria-label="Newest additions">
            <div class="mq-track" style="--dur:${newest.length * 4}s">${newest.map((c) => cardHTML(c)).join("")}<div class="mq-dup" aria-hidden="true">${newest.map((c) => cardHTML(c)).join("")}</div></div>
          </section>
        </div>
      </div>
      <div class="sec-h"><h2>Progress &amp; Stats</h2></div>
      <section class="stats" aria-label="Collection stats">
        <a class="stat link has-logo c-husker" id="stat-nfl" href="#/checklist" hidden><b><i class="sn"></i><img class="stat-logo" alt="" src="https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Nebraska_Cornhuskers_logo.svg/120px-Nebraska_Cornhuskers_logo.svg.png" onerror="this.remove()"></b><span>NFL Husker Auto Chase →</span><div class="bar"><i style="width:0"></i></div></a>
        ${SECTIONS.filter((x) => x.progress).map((x) => `<a class="stat link has-logo ${x.slug === "alex-gordon" || x.slug === "jermaine-dye" ? "c-royal c-gold-bar" : "c-royal"}" href="#/c/${x.slug}"><b><i class="sn">${pctText(x)}</i><img class="stat-logo" alt="" src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/78/Kansas_City_Royals_Primary_Logo.svg/120px-Kansas_City_Royals_Primary_Logo.svg.png" onerror="this.remove()"></b><span>${esc(x.title)} Chase →</span><div class="bar"><i style="width:${parseFloat(pctText(x)) || 0}%"></i></div></a>`).join("")}
        <a class="stat link" href="#/stats"><b>📊</b><span>Scanned Collection Stats →</span></a>
        <a class="stat link" href="#/rarest"><b>💎</b><span>Rarest Cards →</span></a>
        <a class="stat link" href="#/letters"><b><img class="stat-ic" alt="" src="assets/letterman-icon.webp" width="76" height="36"></b><span>Letterman Sets →</span></a>
      </section>
      ${scanChart()}
      <div class="sec-h"><h2>New Here?</h2></div>
      ${startHere()}
      <section class="hero cl-about">
        <div>
          <h1><span class="nw">Alex Gordon</span> &amp; <span class="nw">Jermaine Dye</span> <em class="nw">super collector</em></h1>
        </div>
        <figure class="hero-ph"><img alt="Alex Gordon (left) and Ian Badeer (right) in Nebraska gear" width="1024" height="1024" src="assets/hero.webp" srcset="assets/hero-560.webp 560w, assets/hero.webp 1024w" sizes="(max-width: 800px) 320px, 560px"></figure>
      </section>
      <div style="height:56px"></div>
    </div>`;
    // The copy only exists so the loop looks seamless; keep it out of keyboard tab order.
    document.querySelectorAll(".mq-dup .cd-hit, .mq-dup .pick").forEach((b) => (b.tabIndex = -1));
    state.list = newest;
    startRotator();
    // Live from the checklist: share of NFL Huskers whose autograph is in the collection.
    loadCheckQuiet().then(() => {
      const t = allPlayers().filter((p) => p.listSlug === "nfl-tier-1-huskers"), el = $("#stat-nfl");
      if (!el || !t.length) return;
      el.querySelector(".sn").textContent = ((t.filter((p) => p.have).length / t.length) * 100).toFixed(2) + "%"; el.querySelector(".bar i").style.width = el.querySelector(".sn").textContent; el.hidden = false;
    }).catch(() => {});
  }

  function collection(slug, gslug) {
    const virtual = slug === "customs" || slug === "all" || slug === "search" || slug === "rarest" || slug === "duplicates" || slug === "recent";
    const si = SECTIONS.findIndex((x) => x.slug === slug);
    const sec = virtual ? null : SECTIONS[si];
    if (!virtual && !sec) return notFound();
    if (sec && sec.hidden) return go("#/c/customs", true);
    setNav(slug);
    let base, title, kick, blurb = "", groups = [], gi = -1, color = "royal", prog = "";
    if (sec) {
      base = sectionCards(si); title = sec.title; color = sec.color; blurb = sec.blurb || "";
      kick = { pc: "Player collection", chase: "Autograph chase", team: "Team collection", want: "Still hunting" }[sec.kind] || "Collection";
      groups = sec.groups;
      gi = groups.findIndex((g) => g.slug === gslug);
      if (gslug && gi < 0 && groups.length <= 1) { history.replaceState(history.state, "", toURL("#/c/" + slug)); gslug = ""; }   // a group that's gone (e.g. 2009-and-older)
      if (gi >= 0) base = base.filter((c) => c.gi === gi);
      if (sec.progress) prog = `<div class="prog"><b>${pctText(sec)}</b><div class="bar"><i style="width:${sec.progress}%"></i></div><small>${esc(sec.progressLabel || "complete")}</small></div>`;
      // Links to pages on this site open in place (→); outside links open a new tab (↗).
      blurb = esc(blurb) + (sec.extraLinks || []).map((l) => l.url.startsWith("#")
        ? ` <a href="${esc(l.url)}" style="color:var(--acc)">${esc(l.label)} →</a>`
        : ` <a href="${esc(l.url)}" target="_blank" rel="noopener" style="color:var(--acc)">${esc(l.label)} ↗</a>`).join(" ·");
    } else if (slug === "customs") {
      base = CARDS.filter((c) => c.tags.has("custom")); title = "Custom Cards"; kick = "Made by hand"; color = "gold";
      blurb = "Custom cards are a labor of love. I make mini cardboard treasures for myself, for friends, and as keepsakes for the athletes themselves.";
    } else if (slug === "duplicates") {
      base = DUPES.slice(); title = "Duplicates"; kick = "Whole collection";
      blurb = "Cards/Items that I have more than one copy of. A duplicate doesn't guarantee that it's available for trade, but it doesn't hurt to ask. "
        + `This list isn't complete: my full, up-to-date list of cards for trade is on <a href="https://www.tcdb.com/Profile.cfm/DyeHardFan" target="_blank" rel="noopener" style="color:var(--acc)">TCDb ↗</a>, and each player page links to that player's cards for trade.`;
    } else if (slug === "recent") {
      // The 120 most recently uploaded cards (the Want List isn't part of the collection).
      base = sortList(CARDS.filter((c) => SECTIONS[c.si].kind !== "want"), "new").slice(0, 120); title = "Recent Additions"; kick = "Whole collection";
      blurb = "The newest scans to land in my collection, most recent first.";
    } else if (slug === "rarest") {
      // Rarest cards: every numbered card, lowest print run first (1/1s, then /2, /3 …).
      base = CARDS.filter((c) => isOwnedScan(c) && (c.one || c.serial || c.printRun)); title = "Rarest Cards"; kick = "Whole collection";
      blurb = "Every numbered card I've scanned, rarest first: one-of-ones, then /2, /3 and up.";
    } else {
      base = slug === "search" ? CARDS : CARDS.filter(isOwnedScan); title = state.q ? (state.q.startsWith("=") ? `${esc(state.q.slice(1))}’s cards` : `Results for “${esc(state.q)}”`) : "Every card"; kick = "Whole collection";
    }
    setTitle(slug === "search" ? `Search: ${state.q}` : slug === "all" ? "Every card" : slug === "rarest" ? "Rarest Cards" : slug === "duplicates" ? "Duplicates" : slug === "recent" ? "Recent Additions" : (sec ? sec.title : title) + (gi >= 0 ? ` (${groups[gi].label})` : ""));
    const side = "";   // desktop: no year list in the left bar (Ian, 2026-11-25); phones keep the .mgroups strip
    const others = `<div><h4>Collections</h4><ul>${siteOrder().map((x) => x === "customs"
        ? `<li><a href="#/customs" aria-current="${slug === "customs"}">Customs<span>${fmt(CARDS.filter((c) => c.tags.has("custom")).length)}</span></a></li>`
        : `<li><a href="#/c/${x.slug}" aria-current="${x.slug === slug}">${esc(x.title)}<span>${fmt(sectionCards(SECTIONS.indexOf(x)).length)}</span></a></li>`).join("")}</ul></div>`;
    const mg = groups.length > 1 ? `<nav class="mgroups" aria-label="Groups"><a href="#/c/${slug}" aria-current="${gi < 0}">All</a>${groups.map((g, k) => `<a href="#/c/${slug}/${g.slug}" aria-current="${k === gi}">${esc(g.label)}</a>`).join("")}</nav>` : "";
    // A search that finds nothing tries fixing misspelled words ("gordan" → "gordon").
    let q = state.q, fixed = null;
    if (slug === "search" && q && !search(base, q).length) { const f = fixQuery(q, cardVocab(), (w) => CARDS.some((c) => c.hay.includes(w))); if (f && search(base, f).length) q = fixed = f; }
    state.hq = q;
    if (fixed) title = `Results for “${esc(fixed)}”`;
    // A TCDb-only rainbow (config "tcdbRainbows") matching the search (player name, and the card number if one was typed) is linked above the results.
    if (slug === "search" && q) tcdbWants().then(() => {
      const box = $("#rbmatch"), ws = norm(q).split(" ").filter(Boolean); if (!box) return; rainbowOf(CARDS[0]); if (!TSEEDS.length) return;
      const rows = TSEEDS.filter((x) => ws.every((w) => norm(`${x.player} ${x.year} ${x.number} ${x.set || ""}`).split(" ").includes(w) || norm(x.player).includes(w))).map((x) => {
        const n = x.have;
        return `<p class="fixnote"><a href="#/rainbow/${x.id}">🌈 ${esc(x.player)} · ${esc(x.year)} ${esc(x.set || "")} #${esc(x.number)} Rainbow</a> (${n} versions I have, not scanned yet)</p>`; });
      // Three rainbows at most; a "See More" button shows the rest.
      box.innerHTML = rows.slice(0, 3).join("") + (rows.length > 3 ? `<div class="rbmore" hidden>${rows.slice(3).join("")}</div><button type="button" class="btn rb-more">See More Rainbows (${rows.length - 3})</button>` : "");
      const mb = box.querySelector(".rb-more"); if (mb) mb.addEventListener("click", () => { box.querySelector(".rbmore").hidden = false; mb.remove(); });
    });
    $("#app").innerHTML = `<div class="wrap coll c-${color}">
      <aside class="side">${side}${others}</aside>
      <div style="min-width:0">
        <div class="c-top${sec && (invBox(sec.slug) || theaterPrev(sec.slug)) ? " with-inv" : ""}${sec && theaterPrev(sec.slug) ? " with-th" : ""}${slug === "customs" && customVideos() ? " with-inv with-vid" : ""}"><div class="c-head"><div class="kick">${kick}${gi >= 0 ? " · " + esc(groups[gi].label) : ""}</div><h1>${title}</h1>${blurb ? `<p>${blurb}</p>` : ""}<div class="c-logos" id="c-logos"></div>${prog}</div>${sec ? (theaterPrev(sec.slug) ? `<div class="c-right">${invBox(sec.slug)}${theaterPrev(sec.slug)}</div>` : invBox(sec.slug)) : ""}${slug === "customs" ? customVideos() : ""}</div>
        ${mg}
        ${slug === "search" && parseQuery(q).said.length ? `<p class="fixnote smart">Showing ${parseQuery(q).words.length ? `<b>${esc(parseQuery(q).words.join(" "))}</b> · ` : ""}${parseQuery(q).said.map((x) => `<span class="sq">${esc(x)}</span>`).join(" ")}</p>` : ""}
        ${fixed ? `<p class="fixnote">Nothing matched “${esc(state.q)}”, so these are results for <b>${esc(fixed)}</b>.</p>` : ""}
        ${slug === "search" ? `${pageShortcut(state.q)}<div id="pmatch"></div><div id="rbmatch"></div>` : ""}
        ${slug === "customs" ? withPlayers() : ""}
        <div class="tools">
          <div class="chips" role="group" aria-label="Filters">${[...(slug === "customs" ? CUSTOM_FILTERS : FILTERS), ...(PAGE_FILTERS[slug] || []), ...(BIBLE_OFF.has(slug) ? [] : [BIBLE])].filter(([k]) => !(PAGE_NO_FILTERS[slug] || new Set()).has(k)).filter(([k]) => !RARE_FILTERS.has(k) || state.filters.has(k) || base.some((c) => c.tags.has(k))).map(([k, l]) => `<label class="chip fchip" data-f="${k}"><input type="checkbox" data-f="${k}"${state.filters.has(k) ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
          <div class="tools-r">${binderBtn()}${(sec || slug === "customs") && gi < 0 ? `<button type="button" class="btn" data-share-c="${slug}" aria-label="Share this collection">Share</button>` : ""}<span class="count" id="count"></span>${(() => { const ds = [...new Set(base.filter((c) => c.year < 9999).map((c) => Math.floor(c.year / 10) * 10))].sort((a, b) => b - a);
            const teams = [...new Set(base.map((c) => c.team).filter(Boolean))].sort((a, b) => a.localeCompare(b));
            const tm = teams.length ? `<label class="sr" for="tm">Team</label><select id="tm"><option value="">All Teams</option>${teams.map((t) => `<option value="${esc(t)}"${state.team === t ? " selected" : ""}>${esc(t)} (${fmt(base.filter((c) => c.team === t).length)})</option>`).join("")}</select>` : "";
            return tm + (ds.length > 1 ? `<label class="sr" for="yr">Years</label><select id="yr"><option value="">All Years</option>${ds.map((d) => `<option value="${d}"${state.decade === String(d) ? " selected" : ""}>${d}s</option>`).join("")}</select>` : ""); })()}<label class="sr" for="pos">Position</label><select id="pos" hidden></select><label class="sr" for="sort">Sort</label><select id="sort">${SORTS.map(([k, l]) => `<option value="${k}"${state.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>
        </div>
        <div class="grid" id="grid"></div><div class="sentinel" id="sentinel"></div><p class="c-logo-cr" id="c-logo-cr"></p>
      </div></div>`;
    fillTheaterPrev();
    const apply = () => {
      let list = search(base, q);
      if (state.pq) list = search(list, state.pq);   // the search box set to "This page"
      state.hq = state.pq || q;
      if (!matchMedia("(max-width:860px)").matches) state.filters.forEach((f) => (list = list.filter((c) => c.tags.has(f))));   // phones have no filter chips
      if (state.decade && (!$("#yr") || $("#yr").value !== state.decade)) state.decade = "";   // a decade this page doesn't have
      if (state.decade) list = list.filter((c) => Math.floor(c.year / 10) * 10 === +state.decade);   // the Years menu
      if (state.team && (!$("#tm") || $("#tm").value !== state.team)) state.team = "";
      if (state.team) list = list.filter((c) => c.team === state.team);   // the Team menu (team subfolders in Drive)
      if (state.pos && state.cpos) list = list.filter((c) => (state.cpos.get(c.i) || new Set()).has(state.pos));   // the Position menu
      state.list = sortList(list, state.sort); state.shown = 0;
      $("#grid").innerHTML = state.list.length ? "" : `<p class="empty">${state.pq ? `No cards on this page match “${esc(state.pq)}”. <button type="button" class="linkbtn" data-site-search>Search the whole site</button>` : slug === "customs" && state.filters.has("nonsport") ? "Non-sport customs, like my Sonic the Hedgehog cards, are coming soon." : state.filters.size || state.pos ? "No cards match. Try removing a filter or a search word." : `No cards match “${esc(state.q)}”. Try a player (Alex Gordon), a set (Triple Threads) or a year (2013).`}</p>`;
      $("#count").textContent = `${fmt(state.list.length)} ${sec && sec.kind === "want" ? "item" : "scan"}${state.list.length === 1 ? "" : "s"}`;
      more();
    };
    $(".chips").addEventListener("change", (e) => {
      const b = e.target.closest("input[data-f]"); if (!b) return;
      b.checked ? state.filters.add(b.dataset.f) : state.filters.delete(b.dataset.f);
      apply(); syncURL();
    });
    // Desktop: the filters and buttons live in the left bar; phones keep them above the cards.
    const tools = $(".coll .tools"), mainCol = tools.parentNode, aside = $(".coll .side");
    placeTools = () => { if (!tools.isConnected) return;
      if (matchMedia("(min-width:861px)").matches) { tools.classList.add("in-side"); aside.prepend(tools); }
      else { tools.classList.remove("in-side"); mainCol.insertBefore(tools, mainCol.querySelector("#grid")); } };
    placeTools();
    $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; apply(); syncURL(); });
    $("#yr")?.addEventListener("change", (e) => { state.decade = e.target.value; apply(); syncURL(); });
    $("#tm")?.addEventListener("change", (e) => { state.team = e.target.value; apply(); syncURL(); pageBg(""); drawLogos(slug); });
    $("#pos").addEventListener("change", (e) => { state.pos = e.target.value; apply(); syncURL(); });
    // The Position menu appears once the position file is in, and only when some card on this page shows a player with a position on file.
    state.cpos = null;
    loadPositions(() => { if (!$("#pos") || $("#pos").dataset.done) return;
      const cp = cardPositions(base), counts = new Map(), mine = new Set(base.map((c) => c.i));
      cp.forEach((set, i) => { if (mine.has(i)) set.forEach((k) => counts.set(k, (counts.get(k) || 0) + 1)); });
      if (state.pos && !counts.has(state.pos)) state.pos = "";
      $("#pos").dataset.done = "1"; state.cpos = cp;
      if (counts.size) { $("#pos").innerHTML = posOptions(counts, state.pos); $("#pos").hidden = false; }
      if (state.pos) apply(); });
    drawLogos(slug);
    pageApply = slug === "search" ? null : apply; scopeUI();   // the search box can now filter this page
    apply();
    if (state.filters.size || state.pos || state.sort !== defaultSort(state.where)) syncURL();
    io.observe($("#sentinel"));
    if (slug === "search") playerMatches(q, state.q);
  }
  let placeTools = null;
  matchMedia("(min-width:861px)").addEventListener("change", () => placeTools && placeTools());
  // Share a collection: its c/<slug>/ link, which shows the collection's own picture and title in texts and on social media.
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-share-c]"); if (!b) return;
    const url = absURL(b.dataset.shareC === "customs" ? "#/customs" : "#/c/" + b.dataset.shareC), title = document.title;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title, url }); } catch (err) {} return; }
    try { await navigator.clipboard.writeText(url); b.textContent = "Link copied"; } catch (err) { prompt("Copy this link:", url); }
    setTimeout(() => (b.textContent = "Share"), 2000);
  });
  // Searching for a page by what it's about puts that page first ("letter", "letterman", "lettermen" → all letterman sets).
  function pageShortcut(q) {
    if (/^\s*(duplicates?|dupes?|doubles|extras?)\s*$/i.test(q || "") && DUPES.length) return `<div class="pmatch"><h4>Page</h4><div class="pm-list"><a class="pm" href="#/duplicates"><span class="pm-ph pm-ic" aria-hidden="true">⧉</span>
      <span class="pm-t"><b>Duplicates</b><small>Cards I have more than one copy of</small></span><span class="pm-go">→</span></a></div></div>`;
    if (!/^\s*(letter|letters|letterman|lettermans|lettermen)(\s+sets?)?\s*$/i.test(q || "")) return "";
    return `<div class="pmatch"><h4>Page</h4><div class="pm-list"><a class="pm" href="#/letters"><span class="pm-ph pm-ic pm-wide" aria-hidden="true"><img alt="" src="assets/letterman-icon.webp" width="76" height="36" style="opacity:1"></span>
      <span class="pm-t"><b>All letterman sets</b><small>Every set by the word it spells, with the letters I still need</small></span><span class="pm-go">→</span></a></div></div>`;
  }
  // Searching a name also offers that player's NFL Huskers page.
  // Position words in the search bar ("quarterbacks", "qbs") → a sport and its position groups (data/positions.json).
  const POS_WORDS = [[/^(?:quarterbacks?|qbs?)$/, "football", ["QB"], "Quarterbacks"], [/^(?:wide receivers?|receivers?|wrs?)$/, "football", ["WR/TE"], "Receivers"], [/^(?:tight ends?|tes?)$/, "football", ["WR/TE"], "Tight Ends"],
    [/^(?:running backs?|halfbacks?|rbs?)$/, "football", ["RB/FB"], "Running Backs"], [/^(?:fullbacks?|fbs?)$/, "football", ["RB/FB"], "Fullbacks"],
    [/^(?:offensive (?:line|linemen|lineman)|o-?line(?:men|man)?|ols?)$/, "football", ["OL"], "Offensive Linemen"], [/^(?:defensive (?:line|linemen|lineman|ends?|tackles?)|d-?line(?:men|man)?|dls?)$/, "football", ["DL"], "Defensive Linemen"],
    [/^(?:linebackers?|lbs?)$/, "football", ["LB"], "Linebackers"], [/^(?:defensive backs?|cornerbacks?|corners?|safet(?:y|ies)|dbs?|cbs?)$/, "football", ["DB"], "Defensive Backs"],
    [/^(?:kickers?|punters?|long snappers?|snappers?|specialists?)$/, "football", ["K/P/LS"], "Kickers, Punters and Snappers"],
    [/^(?:pitchers?)$/, "baseball", ["P"], "Pitchers"], [/^(?:catchers?)$/, "baseball", ["C"], "Catchers"], [/^(?:first basem[ae]n|1b)$/, "baseball", ["1B"], "First Basemen"], [/^(?:second basem[ae]n|2b)$/, "baseball", ["2B"], "Second Basemen"],
    [/^(?:third basem[ae]n|3b)$/, "baseball", ["3B"], "Third Basemen"], [/^(?:shortstops?|ss)$/, "baseball", ["SS"], "Shortstops"], [/^(?:outfielders?|of)$/, "baseball", ["OF"], "Outfielders"],
    [/^(?:guards?)$/, "basketball", ["G"], "Guards"], [/^(?:forwards?)$/, "basketball", ["F"], "Forwards"]];
  const POS_FILLER = new Set("players player huskers husker nebraska cornhuskers all my show me the a an of nfl mlb nba".split(" "));
  function positionAsk(q) {
    const t = norm(q).split(" ").filter((w) => w && !POS_FILLER.has(w)).join(" "); if (!t) return null;
    const m = POS_WORDS.find(([re]) => re.test(t)); return m ? { sport: m[1], groups: m[2], label: m[3] } : null;
  }
  // Every team a player had a stop with, as searchable text: Wikipedia's career history, other leagues, the teams in his research notes (NFL franchises by every name they went by).
  let TEAMTEXT = null;
  function teamText(teams) {
    if (TEAMTEXT) return TEAMTEXT;
    const out = new Map(), add = (slug, t) => { t = String(t || "").trim(); if (t) (out.get(slug) || out.set(slug, []).get(slug)).push(t); };
    (PLAYERS.players || []).forEach((p) => {
      const sec = (p.wiki || {}).sections || {};
      [...(sec["Career history"] || []), ...(sec["Playing"] || []), ...(sec["Teams"] || [])].forEach((r) => add(p.slug, r.length === 1 ? r[0] : r.join(" ")));
      (sec["Playing career"] || []).forEach((r) => r.length === 2 && String(r[1]).split("/").forEach((n) => add(p.slug, n)));
      (TEAMCAREERS[p.slug] || []).forEach((t) => add(p.slug, t));
      (TEAMLEAGUES[p.slug] || []).forEach((t) => add(p.slug, t.label));
    });
    const idx = teamIndex(teams);
    teams.forEach((t) => (idx[t.slug] || []).forEach((e) => t.names.forEach((n) => add(e.x.slug, n))));
    TEAMTEXT = new Map([...out].map(([k, v]) => [k, [...new Set(v)].map((t) => [t, " " + norm(t) + " "])]));
    return TEAMTEXT;
  }
  const PM_SHOWN = 6;   // search results list only a handful of players per team or position
  // Searching a name also offers that player's NFL Huskers page; a team name or a position lists players too.
  function playerMatches(q, asked = q) {
    if (norm(q).length < 2) return;
    const row = (p, sub, mark) => { const sc0 = p.have ? bestScan(p.name, p.sport) : null, sc = sc0 && fanDayOf(p.slug) && playerPhotoTier(sc0, p.name) > 7 ? null : sc0;
      return `<a class="pm" href="#/player/${p.slug}">${pmPh(sc, p.slug)}
        <span class="pm-t"><b>${hl(p.name, mark)}${hofMarks(p)}</b><small>${sub}</small></span><span class="pm-go">→</span></a>`; };
    const group = (title, items, total) => `<div class="pmatch"><h4>${esc(title)}</h4><div class="pm-list">${items.join("")}</div>${total > items.length ? `<p class="pm-more">${fmt(total - items.length)} more not shown</p>` : ""}</div>`;
    const ready = Promise.all([loadCheckQuiet(), Promise.all(hubNeed()).catch(() => {})]);
    ready.then(() => {
      const box = $("#pmatch"); if (!box || state.q !== asked) return;
      const find = (t) => { const words = norm(t).split(" ").filter(Boolean);
        return allPlayers().filter((p) => { const h = " " + norm(p.name) + " " + p.name.toLowerCase() + " "; return words.every((w) => h.includes(w)); }).slice(0, 8); };
      let hits = find(q);
      if (!hits.length) {   // a misspelled name ("ricky simons") still finds the player page
        const names = allPlayers().map((p) => norm(p.name)), V = new Map();
        names.forEach((n) => n.split(" ").forEach((w) => w.length > 2 && V.set(w, (V.get(w) || 0) + 1)));
        const f = fixQuery(norm(q), V, (w) => names.some((n) => n.includes(w)));
        if (f) hits = find(f);
      }
      const sub = (p) => `${p.tagline ? esc(p.tagline) : `${p.league} Husker`}${p.year ? ` · ${/^\d/.test(p.year) ? "Nebraska through " + esc(p.year) : "On the Nebraska roster"}` : ""}`;
      const parts = [];
      if (hits.length) parts.push(`<div class="pmatch"><h4>Bios</h4><div class="pm-list">${hits.map((p) => row(p, sub(p), q)).join("")}</div></div>`);
      box.innerHTML = parts.join("");
      const byRank = (a, b) => (b.have ? 1 : 0) - (a.have ? 1 : 0) || a.name.localeCompare(b.name);
      // Position: "quarterbacks", "qbs" → players in that position group.
      const pa = positionAsk(asked);
      if (pa) loadPositions(() => {
        if (state.q !== asked || !$("#pmatch")) return;
        const seen = new Set(), ps = allPlayers().filter((p) => p.sport === pa.sport && posOf(p.name, p.sport).some((g) => pa.groups.includes(g)) && !seen.has(norm(p.name)) && seen.add(norm(p.name))).sort(byRank);
        if (!ps.length) return;
        box.insertAdjacentHTML("beforeend", group(pa.label, ps.slice(0, PM_SHOWN).map((p) => row(p, sub(p), "")), ps.length));
      });
      // Team: "denver", "broncos", "argonauts" → players with a stop with that team on their timeline.
      const words = norm(asked).split(" ").filter((w) => w && !POS_FILLER.has(w) && !FILLER.has(w));
      if (words.join("").length >= 4 && !pa) nflTeamData().then((teams) => {
        if (state.q !== asked || !$("#pmatch")) return;
        const tt = teamText(teams), ps = [], seen = new Set();
        allPlayers().forEach((p) => { const m = (tt.get(p.slug) || []).find(([, h]) => words.every((w) => h.includes(" " + w)));
          if (m && !seen.has(norm(p.name))) { seen.add(norm(p.name)); ps.push([p, m[0]]); } });
        if (!ps.length) return;
        ps.sort((a, b) => byRank(a[0], b[0]));
        const label = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
        box.insertAdjacentHTML("beforeend", group(`Played for ${label}`, ps.slice(0, PM_SHOWN).map(([p, t]) => row(p, esc(t.replace(/\s*\*$/, "")), words.join(" "))), ps.length));
      });
    }).catch(() => {});
  }
  // Customs page: a slowly rotating strip of photos with the players, then the videos.
  function withPlayers() {
    const tile = (p, k) => `<button type="button" class="ph-tile" data-photo="${k}" aria-label="${esc(p.caption)}">
      <img decoding="async" alt="" src="${img(p.id, p.rk, 500)}"${p.pos ? ` style="object-position:${esc(p.pos)}"` : ""} onload="this.classList.add('ok')"><span><em>${esc(p.short)}</em></span></button>`;
    // A still row of photos; one at a time fades out and another fades in (startPhotoRow).
    const strip = PHOTOS.length ? `<h2 class="sub-h">With the Players</h2><section class="ph-row" id="ph-row" aria-label="Photos with the players"></section>` : "";
    return strip ? `<div class="players">${strip}<h2 class="sub-h">The Cards</h2></div>` : "";
  }
  // The Customs page's video(s): small, in the top right corner beside the page title (Ian, 2026-11-25).
  function customVideos() {
    const vids = ((DATA.site.customsPhotos || {}).videos || []).filter((v) => v.id);
    return vids.length ? `<div class="vids vids-top">${vids.map((v) => `<figure class="vid">
        <div class="vid-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}${v.start ? `?start=${+v.start}` : ""}" title="${esc(v.caption || "Video")}" loading="lazy"
          referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
        ${v.caption ? `<figcaption>${esc(v.caption)}</figcaption>` : ""}</figure>`).join("")}</div>` : "";
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-photo]"); if (!b) return;
    openViewer(+b.dataset.photo, PHOTOS);
  });
  // A player's reference images: the file name names the player ("Rex Burkhead Compilation"). Each image goes to the
  // player with the longest name found in it, so "Rex Burkhead" never also lands on a shorter name it contains.
  let REF_OWNER = null;
  function refsFor(name) {
    if (!REF_OWNER) {
      const names = [...new Set(allPlayers().map((x) => norm(x.name)))].filter(Boolean).sort((a, b) => b.length - a.length);
      REF_OWNER = new Map(REFS.map((r) => [r, names.find((n) => ` ${norm(r.name)} `.includes(` ${n} `)) || ""]));
    }
    return REFS.filter((r) => REF_OWNER.get(r) === norm(name));
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ref]"); if (!b) return;
    const list = refsFor(b.dataset.refName); openViewer(Math.max(0, list.findIndex((r) => r.id === b.dataset.ref)), list);
  });
  function more() {
    const grid = $("#grid"); if (!grid) return;
    const next = state.list.slice(state.shown, state.shown + 72);
    grid.insertAdjacentHTML("beforeend", next.map((c) => cardHTML(c, state.hq ?? state.q)).join(""));
    state.shown += next.length;
  }
  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && state.shown < state.list.length && more()), { rootMargin: "1200px" });

  /* ---------- Husker checklist (from the private master, published columns only) ---------- */
  let CHECK = null;
  const CK = { list: 0, q: "", show: "all", sort: "year", dir: 1, pos: "" };
  // Autograph list sorting: Year (the list's own order, the default), last name, NFL games played, or need/have (needs first).
  const CK_SORTS = [["year", "Year"], ["name", "Last name"], ["games", "Games played"], ["have", "Need / Have"], ["signed", "Signed on"]];
  const lastName = (n) => { const w = String(n).replace(/["“][^"”]*["”]/g, " ").replace(/\b(jr|sr|ii|iii|iv)\b\.?/gi, " ").replace(/[.,]/g, " ").trim().split(/\s+/); return (w[w.length - 1] + " " + w.slice(0, -1).join(" ")).toLowerCase(); };
  const norm = (t) => String(t).toLowerCase().replace(/\b([a-z])\.(?=[a-z](?:\.|\b))/g, "$1").replace(/["“”][^"“”]*["“”]/g, " ").replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  // A player's scans come only from their own sport's Nebraska section, so two Huskers with the
  // same name in different sports (e.g. Eric Johnson, football and basketball) never share cards.
  const scanIndex = {}, scanWords = {}, scanMemo = {};
  const SPORT_OF_LIST = { "nfl-tier-1-huskers": "football", "nfl-tier-2-huskers": "football", "pro-football-huskers": "football", "baseball-mlb": "baseball", "basketball-nba": "basketball", "college-huskers": "football" };
  // Father and son with one name (config "suffixSplit": {"Freeman White": "iii"}): the plain name is the father, "Freeman White III" is the son.
  // A card counts for the father only when the name appears at least once without the suffix, and for the son only when it says the suffix.
  const suffixOk = (name, text) => {
    const sp = (DATA && DATA.site.suffixSplit) || {}, t = " " + String(text).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
    const m = String(name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (sp[name]) return new RegExp(" " + m + " (?!" + sp[name] + " )").test(t + " ");
    const base = Object.keys(sp).find((k) => m === k.toLowerCase() + " " + sp[k]);
    return base ? t.includes(" " + m + " ") : true;
  };
  /* ---------- Position filter (Ian, 2026-12-12) ----------
     data/positions.json (scripts/build_positions.py, hand fixes in data/position-overrides.json): each player's groups. Football: QB, WR/TE, RB/FB, OL, DL, LB, DB, K/P/LS, CO;
     baseball: C, 1B, 2B, 3B, SS, OF, P, CO; basketball: G, F, C, CO. The Position menu is on card pages, Husker Bios and the autograph lists; a player with no
     position on file shows under All Positions only. Menu values are "sport|group" because C and CO mean different things in different sports. */
  let POS = null, POS_LOAD = null;
  const POS_SPORTS = [["football", "Football"], ["baseball", "Baseball"], ["basketball", "Basketball"]];
  function loadPositions(cb) {
    if (POS) return cb();
    (POS_LOAD = POS_LOAD || fetch("data/positions.json").then((r) => (r.ok ? r.json() : null)).catch(() => null)).then((d) => {
      if (!POS) {
        const by = new Map(), list = Object.entries((d && d.players) || {}).map(([slug, x]) => ({ ...x, slug }));
        list.forEach((x) => { const k = x.s + "|" + norm(x.n); by.set(k, [...new Set([...(by.get(k) || []), ...x.g])]); });
        POS = { order: (d && d.order) || {}, by, list: list.filter((x) => x.g.length) };
      }
      cb();
    });
  }
  const posOf = (name, sport) => (POS && POS.by.get(sport + "|" + norm(name))) || [];
  // Menu options from counts ("sport|group" → number): groups follow Ian's order; sports get headings only when a page has more than one.
  function posOptions(counts, cur) {
    const sports = POS_SPORTS.filter(([k]) => ((POS && POS.order[k]) || []).some((g) => counts.get(k + "|" + g)));
    const opt = (k, g) => `<option value="${k}|${g}"${cur === k + "|" + g ? " selected" : ""}>${esc(g)} (${fmt(counts.get(k + "|" + g))})</option>`;
    return `<option value="">All Positions</option>` + sports.map(([k, t]) => { const o = POS.order[k].filter((g) => counts.get(k + "|" + g)).map((g) => opt(k, g)).join(""); return sports.length > 1 ? `<optgroup label="${t}">${o}</optgroup>` : o; }).join("");
  }
  // Which cards show which positions: a card shows a player when his name is in the card's name (the same match the player pages use), within his sport's section.
  function cardPositions(cards) {
    const words = new Map(), AL = (DATA && DATA.site.playerAliases) || {}, out = new Map();
    cards.forEach((c) => { const m = c.name.match(/\(\s*hand signed by ([^)]+)\)/i), t = " " + norm(m ? m[1] : c.name) + " ";
      new Set(t.trim().split(" ")).forEach((w) => { const a = words.get(w); if (a) a.push([c, t]); else words.set(w, [[c, t]]); }); });
    POS.list.forEach((x) => [x.n, ...(AL[x.n] || [])].forEach((nm) => {
      const n = norm(nm); if (n.split(" ").length < 2) return;
      (words.get(n.split(" ")[0]) || []).forEach(([c, t]) => {
        const sl = (SECTIONS[c.si] || {}).slug || "", only = (sl.match(/^husker-(\w+)/) || [])[1];
        if ((only && !SECTIONS[c.si].customs && only !== x.s) || !t.includes(" " + n + " ") || !suffixOk(x.n, c.name)) return;
        const set = out.get(c.i) || out.set(c.i, new Set()).get(c.i); x.g.forEach((g) => set.add(x.s + "|" + g));
      });
    }));
    return out;
  }
  function scansFor(name, sport = "football") {
    if (!scanIndex[sport]) {
      // A sport ("football" → my Nebraska football section) or a section slug ("royals", for cardPlayers).
      const si = SECTIONS.findIndex((s) => s.slug === "husker-" + sport) >= 0 ? SECTIONS.findIndex((s) => s.slug === "husker-" + sport) : SECTIONS.findIndex((s) => s.slug === sport);
      // "(Hand Signed by Tyrone Fahie)": the autograph is his, so the card goes on his page only, not the pictured player's.
      const who = (c) => { const m = c.name.match(/\(\s*hand signed by ([^)]+)\)/i); return m ? m[1] : c.name; };
      // Plus the customs-only Drive folders ("Customs"): a custom of him shows on his page wherever Ian files it.
      scanIndex[sport] = si < 0 ? [] : CARDS.filter((c) => c.si === si || (SECTIONS[c.si].customs && SECTIONS[si].slug.startsWith("husker-"))).map((c) => [" " + norm(who(c)) + " ", c]);
      // Word index: a name can only be in a card's text if its first word is one of that card's words, so look up that word's cards
      // instead of testing every card for every player (the Husker Bios list asks for hundreds of players at once).
      const W = new Map(); scanIndex[sport].forEach((e, k) => new Set(e[0].trim().split(" ")).forEach((w) => { const a = W.get(w); if (a) a.push(k); else W.set(w, [k]); }));
      scanWords[sport] = W; scanMemo[sport] = new Map();
    }
    const n = norm(name); if (n.split(" ").length < 2) return [];
    // Cards filed under another name for him (config/site.json "playerAliases": "Les McDonald" → "Lester McDonald").
    const ns = [n, ...(((DATA && DATA.site.playerAliases) || {})[name] || []).map(norm)];
    const key = ns.join("|"), memo = scanMemo[sport]; if (memo.has(key)) return memo.get(key).slice();
    const E = scanIndex[sport], W = scanWords[sport], ids = new Set();
    ns.forEach((x) => (W.get(x.split(" ")[0]) || []).forEach((k) => { if (E[k][0].includes(" " + x + " ")) ids.add(k); }));
    const out = [...ids].sort((a, b) => a - b).map((k) => E[k][1]).filter((c) => !isPlainBack(c) && suffixOk(name, c.name));
    memo.set(key, out); return out.slice();
  }
  // Card backs stay out of a player's photo box (Ian, 2026-12-05) unless the back shows the autograph: Star Pics, Pro Line portraits
  // and Kent Wells' Elete card. A back is its own file whose name ends in "Back" (optionally followed by "(Hand Signed by ...)").
  const isPlainBack = (c) => /\bback\s*(?:\([^)]*\))?\s*$/i.test(c.name) && !/star pics|pro line|\belete\b|\(\s*hand signed by\b/i.test(c.name);   // a back signed by someone ("(Hand Signed by Tyrone Fahie)") is the autograph itself
  // One page per published list. #/checklist (no suffix) stays the NFL page so old links keep working.
  const CK_PAGES = [
    { path: "", slug: "nfl-tier-1-huskers", label: "NFL Tier 1 Huskers Autograph List", blurb: "One autograph of every Husker who played in at least one NFL game." },
    { path: "/tier-2", slug: "nfl-tier-2-huskers", label: "NFL Tier 2 Huskers Autograph List", blurb: "One autograph of every Husker who made an NFL active roster, preseason roster, injured reserve or practice squad without playing in a game." },
    { path: "/tier-3", slug: "pro-football-huskers", label: "NFL Tier 3 Huskers Autograph List", blurb: "One autograph of every Husker who was drafted by, went to camp with or tried out for an NFL team, or played in another pro league." },
    { path: "/mlb", slug: "baseball-mlb", label: "MLB Huskers Autograph List", blurb: "One autograph of every Husker who played in the major leagues." },
    { path: "/nba", slug: "basketball-nba", label: "NBA Huskers Autograph List", blurb: "One autograph of every Husker who played in the NBA." },
  ];
  /* "Find a player" boxes: other names a player goes by also find him. Sources: common nicknames (Cam = Cameron,
     Mike = Michael…), the name Wikipedia opens his article with ("Cameron Jurgens"), and hand-added names in
     config/site.json "playerAliases" ("JoJo Domann": ["Johansen Domann"]). Each word typed must match one of them;
     a name that finds nobody is then spell-checked against the list's names (fixQuery). */
  const NICK_GROUPS = ["cam cameron", "mike michael mikey", "matt matthew", "chris christopher", "nick nicholas nicky", "tom thomas tommy",
    "bob robert rob bobby robbie", "bill william will billy willie", "jim james jimmy jamie", "joe joseph joey", "dave david davey", "dan daniel danny",
    "ben benjamin benny", "tony anthony", "andy andrew drew", "steve steven stephen", "jon jonathan john johnny jack", "ed edward eddie ted",
    "rick richard rich ricky dick", "pat patrick", "sam samuel sammy", "alex alexander", "zach zachary zack zac", "jake jacob", "josh joshua",
    "ken kenneth kenny", "ron ronald ronnie", "don donald donnie", "greg gregory", "jeff jeffrey jeffery", "larry lawrence", "jerry gerald jerald",
    "charlie charles chuck charley", "fred frederick freddie", "tim timothy timmy", "vince vincent", "nate nathan nathaniel", "gabe gabriel",
    "max maxwell", "doug douglas", "phil phillip philip", "ray raymond", "al albert alan allen", "gene eugene", "herb herbert", "les lester",
    "lenny leonard leo", "walt walter", "hank henry", "harry harold", "jojo johansen", "tj", "dj", "aj", "cj", "jj"];
  const NICKS = new Map(); NICK_GROUPS.forEach((g) => { const w = g.split(" "); w.forEach((x) => NICKS.set(x, w)); });
  const ALIAS_CACHE = new Map();
  function playerHay(name) {
    if (ALIAS_CACHE.has(name)) return ALIAS_CACHE.get(name);
    const names = [name, ...((DATA && DATA.site.playerAliases) || {})[name] || []];
    const p = PLAYERS && (PLAYERS.players || []).find((x) => x.name === name);
    const m = p && ((p.wiki || {}).intro || "").match(/^([A-Z][^(,]{2,60}?)\s*\(/); if (m) names.push(m[1].replace(/["“][^"”]*["”]/g, " "));
    const words = new Set(names.flatMap((n) => norm(n).split(" ")).filter(Boolean));
    names.forEach((n) => { if (n.includes(".")) norm(n.replace(/\./g, "")).split(" ").forEach((w) => w && words.add(w)); });   // "T.J." also matches "TJ"
    [...words].forEach((w) => (NICKS.get(w) || []).forEach((x) => words.add(x)));
    const hay = " " + [...words].join(" ") + " " + names.join(" ").toLowerCase() + " ";
    if (PLAYERS) ALIAS_CACHE.set(name, hay);
    return hay;
  }
  // Does this player match what was typed? Every word has to start a word of one of his names (or appear in "extra").
  const playerMatch = (name, q, extra = "") => { const hay = playerHay(name) + " " + extra.toLowerCase();
    return norm(q).split(" ").filter(Boolean).every((w) => hay.includes(" " + w) || (w.length > 3 && hay.includes(w))); };
  // A typed name that finds nobody: the closest spelling among these names (and their other names).
  function fixPlayerQuery(q, names, ok) {
    const vocab = new Map(); names.forEach((n) => playerHay(n).split(" ").forEach((w) => w.length > 2 && /^[a-z]+$/.test(w) && vocab.set(w, (vocab.get(w) || 0) + 1)));
    const f = fixQuery(q.toLowerCase(), vocab, (w) => vocab.has(w), 3);
    return f && ok(f) ? f : null;
  }
  // Every team logo lives in data/logos.json (era / clubs / site parts, scripts/logos_file.py); one fetch, made when a page first needs a logo.
  let LOGOS_P = null;
  const logosFile = () => LOGOS_P || (LOGOS_P = fetch("data/logos.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  let SPORTTEAMS = null;   // { teams: { club: { logo } }, players: { name: [club, ...] } }
  function checklist(which) {
    const page = CK_PAGES.find((x) => x.path === (which ? "/" + which : "")) || CK_PAGES[0];
    setNav("checklist" + page.path); setTitle(page.label);
    if (!PLAYERS) fetch("data/players.json").then((r) => (r.ok ? r.json() : null)).then((d) => { if (!d || PLAYERS) return; PLAYERS = withCardBios(d); ALIAS_CACHE.clear(); if (CK.q && $("#ck-table")) table(); }).catch(() => {});
    if (!CHECK) {
      $("#app").innerHTML = `<p class="loading">Loading the checklist…</p>`;
      fetch("data/lists/husker-pros.json").then((r) => { if (!r.ok) throw 0; return r.json(); })
        .then((d) => { CHECK = d; checklist(which); })
        .catch(() => ($("#app").innerHTML = `<p class="empty">The checklist isn't available yet.</p>`));
      return;
    }
    CK.list = CHECK.lists.findIndex((x) => x.slug === page.slug);
    if (CK.list < 0) return ($("#app").innerHTML = `<p class="empty">This list isn't available yet.</p>`);
    // MLB and NBA lists: which clubs each player played for, and their logos (data/logos.json, "clubs").
    if (["baseball", "basketball"].includes(SPORT_OF_LIST[CHECK.lists[CK.list].slug]) && !SPORTTEAMS) {
      logosFile().then((d) => d.clubs || {})
        .then((d) => { SPORTTEAMS = d; checklist(which); });
      return;
    }
    if (CK.page !== page.path) { CK.page = page.path; CK.q = ""; CK.show = "all"; CK.pos = ""; }
    const l = CHECK.lists[CK.list], ai = l.columns.indexOf("Autograph"), si = l.columns.indexOf("Signed");
    let n = 0, y = 0; const types = {};
    l.groups.forEach((g) => g.rows.forEach((r) => { n++; if (r[ai] === "Yes") y++; if (si >= 0 && r[si]) types[r[si]] = (types[r[si]] || 0) + 1; }));
    const pct = n ? (y / n) * 100 : 0;
    const typeRows = Object.entries(types).sort((a, b) => b[1] - a[1]);
    const tmax = typeRows.length ? typeRows[0][1] : 1;
    // Each autograph list: three autographed cards from players on the list, picked at random each visit.
    const sport = SPORT_OF_LIST[l.slug], showcase = [];
    {
      var pool = l.groups.flatMap((g) => g.rows).filter((r) => r[ai] === "Yes")
        .map((r) => scansFor(r[0], sport).filter((c) => c.tags.has("auto"))).filter((x) => x.length);
      const rest = pool.slice();
      while (showcase.length < 3 && rest.length) { const k = Math.floor(Math.random() * rest.length), list = rest.splice(k, 1)[0]; showcase.push(list[Math.floor(Math.random() * list.length)]); }
    }
    $("#app").innerHTML = `<div class="wrap ck c-husker">
      <div class="${showcase.length ? "ck-top" : ""}"><div class="c-head">
        <div class="kick">Autograph checklist · updated from my collection spreadsheet</div>
        <div class="c-title"><h1>${esc(page.label)}</h1><div class="c-logos" id="c-logos"></div></div>
        ${page.path === "" && DATA.site.nflListStory ? `<div class="story short">${DATA.site.nflListStory.map((t) => `<p>${esc(t)}</p>`).join("")}<button type="button" class="story-more" onclick="this.parentNode.classList.remove('short')">Read the full story</button></div>` : ""}
        <p>${esc(page.blurb)} Green means it's in my collection. If you can help with anyone marked <b>Need</b>, I'd love to hear from you.</p>
        <div class="prog"><b>${pct.toFixed(2)}%</b><div class="bar"><i style="width:${pct}%"></i></div><small>${fmt(y)} of ${fmt(n)} signed</small></div>
      </div>${showcase.length ? `<div class="ck-fan" aria-label="Autographs from this list">${showcase.map((c) => `<button type="button" class="cd" data-i="${c.i}" aria-label="${esc(c.name)}">
        <img alt="" src="${img(c.id, c.rk, 400)}" onload="fanFit(this); this.classList.add('ok')"></button>`).join("")}</div>` : ""}</div>
      ${{ "nfl-tier-1-huskers": "tier-1", "nfl-tier-2-huskers": "tier-2", "pro-football-huskers": "tier-3" }[page.slug]
        ? `<p class="ck-plain"><a href="nfl-huskers/${{ "nfl-tier-1-huskers": "tier-1", "nfl-tier-2-huskers": "tier-2", "pro-football-huskers": "tier-3" }[page.slug]}.html">Plain version of this list to share or cite →</a></p>` : ""}
      <nav class="ck-others" aria-label="Other autograph lists">${CK_PAGES.filter((x) => x !== page && CHECK.lists.some((m) => m.slug === x.slug)).map((x) => `<a href="#/checklist${x.path}">${esc(x.label)} →</a>`).join("")}</nav>
      <div class="ck-body${typeRows.length ? "" : " solo"}">
        <div style="min-width:0">
          <div class="tools">
            <div class="chips" role="group" aria-label="Show">${[["all", "Everyone"], ["have", "Have"], ["need", "Need"]].map(([k, t]) => `<button type="button" class="chip" data-show="${k}" aria-pressed="${CK.show === k}">${t}</button>`).join("")}</div>
            <div class="tools-r"><label class="sr" for="ck-q">Search this list</label><input id="ck-q" class="ck-q" type="search" placeholder="Find a player" value="${esc(CK.q)}">
              <label class="sr" for="ck-pos">Position</label><select id="ck-pos" hidden></select>
              <label class="sr" for="ck-sort">Sort</label><select id="ck-sort">${CK_SORTS.filter(([k]) => (k !== "games" || CHECK.lists[CK.list].columns.includes("NFL Games Played")) && (k !== "signed" || CHECK.lists[CK.list].columns.includes("Signed"))).map(([k, t]) => `<option value="${k}"${CK.sort === k ? " selected" : ""}>Sort: ${t}</option>`).join("")}</select><span class="count" id="ck-count"></span></div>
          </div>
          <div class="ck-table" id="ck-table"></div>
        </div>
        ${typeRows.length ? `<aside class="ck-side"><h4>What they signed</h4>${typeRows.map(([t, c]) => `<div class="ty"><span>${esc(t)}</span><span class="tn">${fmt(c)}</span><div class="bar"><i style="width:${(c / tmax) * 100}%"></i></div></div>`).join("")}</aside>` : ""}
      </div><p class="c-logo-cr" id="c-logo-cr"></p>${["baseball", "basketball"].includes(SPORT_OF_LIST[l.slug]) ? `<p class="c-logo-cr">Team logos from each club's Wikipedia article. Team names and logos are trademarks of their clubs.</p>` : ""}</div>`;
    drawLogos("husker-football");
    $("#ck-sort").addEventListener("change", (e) => { CK.sort = e.target.value; CK.dir = 1; table(); });
    $("#ck-table").addEventListener("click", (e) => { const b = e.target.closest("[data-sort]"); if (!b) return;
      if (CK.sort === b.dataset.sort) CK.dir = -CK.dir; else { CK.sort = b.dataset.sort; CK.dir = 1; }
      $("#ck-sort").value = CK.sort; table(); });
    $(".ck .chips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (!b) return; CK.show = b.dataset.show; document.querySelectorAll(".ck .chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); table(); });
    $("#ck-q").addEventListener("input", (e) => { CK.q = e.target.value.trim(); table(); });
    $("#ck-pos").addEventListener("change", (e) => { CK.pos = e.target.value; table(); });
    state.list = showcase;
    if (showcase.length === 3 && pool.length > 3) cycleFan(pool, showcase);
    table();
    loadPositions(() => {
      const sp = SPORT_OF_LIST[l.slug], counts = new Map(), sel = $("#ck-pos"); if (!sel) return;
      l.groups.forEach((g) => g.rows.forEach((r) => posOf(r[0], sp).forEach((x) => counts.set(sp + "|" + x, (counts.get(sp + "|" + x) || 0) + 1))));
      if (!counts.size) return;
      sel.innerHTML = posOptions(counts, CK.pos); sel.hidden = false;
      if (CK.pos) table();
    });
  }
  // Every 5 seconds one of the three cards fades out and a different player's autograph fades in,
  // taking turns left to right. Pauses under the mouse, in a background tab, and for reduced motion.
  let fanTimer = null;
  function cycleFan(pool, shown) {
    clearInterval(fanTimer);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fan = $(".ck-fan"); let slot = 0, busy = false;
    fanTimer = setInterval(() => {
      if (!document.body.contains(fan)) return clearInterval(fanTimer);
      if (busy || document.hidden || fan.matches(":hover") || !$("#viewer").hidden) return;
      const others = pool.filter((list) => !shown.some((c) => list.includes(c)));
      if (!others.length) return;
      const list = others[Math.floor(Math.random() * others.length)], next = list[Math.floor(Math.random() * list.length)];
      const btn = fan.children[slot], im = btn.querySelector("img"); busy = true;
      btn.classList.add("swap");
      setTimeout(() => {
        const pre = new Image();
        pre.onload = pre.onerror = () => {
          im.src = pre.src; fanFit(im, pre); btn.dataset.i = next.i; btn.setAttribute("aria-label", next.name);
          shown[slot] = next; btn.classList.remove("swap"); slot = (slot + 1) % 3; busy = false;
        };
        pre.src = img(next.id, next.rk, 400);
      }, 450);
    }, 5000);
  }
  function table() {
    const l = CHECK.lists[CK.list], cols = l.columns, ai = cols.indexOf("Autograph");
    const hasPages = SPORT_LISTS.some((x) => x[1] === l.slug);   // only these lists have player pages to link to
    const shown = cols.map((c, i) => i).filter((i) => i !== ai && cols[i] !== "Other Schools" && cols[i] !== "Nebraska Years");   // those two feed the timelines, not this table
    const opt = (c) => /notes|games|role/i.test(c) ? " opt" : "";
    const label = (c) => (c === "Signed" ? "Signed on" : c);
    // A name that finds nobody tries the closest spelling among this list's players ("ndamukong sue" → "ndamukong suh").
    let q = CK.q.toLowerCase(), fixedQ = null;
    const passes = (r, qq) => (CK.show === "all" || (CK.show === "have") === (r[ai] === "Yes")) && (!qq || playerMatch(r[0], qq, r.slice(1).join(" "))) && (!CK.pos || posOf(r[0], SPORT_OF_LIST[l.slug]).some((g) => SPORT_OF_LIST[l.slug] + "|" + g === CK.pos));
    if (q && !l.groups.some((g) => g.rows.some((r) => passes(r, q)))) {
      const f = fixPlayerQuery(q, l.groups.flatMap((g) => g.rows.map((r) => r[0])), (f) => l.groups.some((g) => g.rows.some((r) => passes(r, f))));
      if (f) { q = f; fixedQ = f; }
    }
    let count = 0;
    const gi = cols.indexOf("NFL Games Played"), yi = cols.indexOf("Last Year"), si = cols.indexOf("Signed");
    if ((CK.sort === "games" && gi < 0) || (CK.sort === "signed" && si < 0)) CK.sort = "year";
    const num = (v) => { const n = parseInt(String(v).replace(/[^\d]/g, ""), 10); return isNaN(n) ? -1 : n; };
    const cmp = { year: (a, b) => (num(b.r[yi]) - num(a.r[yi])) || a.k - b.k, name: (a, b) => lastName(a.r[0]).localeCompare(lastName(b.r[0])),
      games: (a, b) => (num(b.r[gi]) - num(a.r[gi])) || lastName(a.r[0]).localeCompare(lastName(b.r[0])),
      signed: (a, b) => (!a.r[si]) - (!b.r[si]) || String(a.r[si] || "").localeCompare(String(b.r[si] || "")) || (num(b.r[yi]) - num(a.r[yi])) || a.k - b.k,
      have: (a, b) => ((a.r[ai] === "Yes") - (b.r[ai] === "Yes")) || (num(b.r[yi]) - num(a.r[yi])) || a.k - b.k }[CK.sort];
    const sortRows = (rows) => rows.map((r, k) => ({ r, k })).sort((a, b) => cmp(a, b) * CK.dir).map((x) => x.r);
    // MLB and NBA lists are short, so each player's default card (his bio's picture) gets a column before the scans.
    const photos = ["baseball", "basketball"].includes(SPORT_OF_LIST[l.slug]);
    const mlbCol = cols.indexOf("MLB Teams"), mlbOf = {};   // baseball: the logos follow my MLB Teams column
    if (mlbCol >= 0) l.groups.forEach((g) => g.rows.forEach((r) => { mlbOf[r[0]] = r[mlbCol]; }));
    const clubs = (name) => (mlbOf[name] ? sheetTeams(mlbOf[name], (SPORTTEAMS || {}).teams).map((t) => t.full) : (SPORTTEAMS && SPORTTEAMS.players && SPORTTEAMS.players[name]) || []);
    // One logo per club, or the club's name as text when there is no logo. `yrs` (baseball) follows it: (logo) 2023–2026.
    const clubMark = (t, yrs) => { const L = ((SPORTTEAMS || {}).teams || {})[ERA_LOGO[t] || t] || {}, name = esc(t), y = yrs ? `<span class="tm-y">${esc(yrs)}</span>` : "";
      return `<span class="ck-tm">${L.logo ? `<img class="tl" alt="${name}" title="${name}" src="${esc(L.logo)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'tl-txt',textContent:'${name}'}))">` : `<span class="tl-txt">${name}</span>`}${y}</span>`; };
    const clubLogos = (name) => clubs(name).map((t) => clubMark(t)).join("");
    // Baseball: the MLB Teams cell itself shows the logos with their years, where the team text used to be (Ian, 2026-12-04).
    const mlbCell = (name) => sheetTeams(mlbOf[name], (SPORTTEAMS || {}).teams).map((t) => clubMark(t.full, t.yrs)).join("");
    const clubsCol = photos && mlbCol < 0;   // lists with no MLB Teams column (basketball) keep a separate logo column
    const body = l.groups.map((g) => {
      const rows = sortRows(g.rows.filter((r) => passes(r, q)));
      count += rows.length; if (!rows.length) return "";
      return (g.title ? `<tr class="grp"><th colspan="${shown.length + 2 + (clubsCol ? 1 : 0) + (photos ? 1 : 0)}">${esc(g.title)}</th></tr>` : "") + rows.map((r) => {
        const have = r[ai] === "Yes", scans = have ? scansFor(r[0], SPORT_OF_LIST[l.slug]) : [];
        const hero = have && photos ? bestScan(r[0], SPORT_OF_LIST[l.slug]) : null, heroK = hero ? Math.max(0, scans.indexOf(hero)) : 0;
        return `<tr class="${have ? "have" : "need"}"${scans.length ? ` data-peek="${esc(r[0])}" data-sport="${SPORT_OF_LIST[l.slug]}"` : ""}><td><span class="st ${have ? "have" : "need"}">${have ? "Have" : "Need"}</span>${(l.notes || {})[r[0]] ? `<button type="button" class="nt-btn nt-m" data-note="${esc(r[0])}" aria-expanded="false" aria-label="Why ${esc(r[0])} is on this list">i</button>` : ""}</td>
          ${shown.map((i, k) => `<td class="${k === 0 ? "nm" : ""}${opt(cols[i])}">${i === mlbCol && photos ? `<div class="tms-in">${mlbCell(r[0])}</div>` : k === 0 ? (hasPages ? `<a class="pl-link" href="#/player/${slugFor(l.slug, r[i])}">${hl(r[i], fixedQ || CK.q)}</a>` : hl(r[i], fixedQ || CK.q)) + ((l.leagues || {})[r[i]] ? ` <span class="lg-tag">${esc(l.leagues[r[i]])}</span>` : "") + ((l.notes || {})[r[i]] ? ` <button type="button" class="nt-btn nt-d" data-note="${esc(r[i])}" aria-expanded="false" aria-label="Why ${esc(r[i])} is on this list" title="Why he's on this list">i</button>` : "") : esc(r[i])}</td>`).join("")}
          ${clubsCol ? `<td class="tms"><div class="tms-in">${clubLogos(r[0])}</div></td>` : ""}
          ${photos ? `<td class="ph">${hero ? `<button type="button" class="ck-ph" data-scan="${esc(r[0])}" data-sport="${SPORT_OF_LIST[l.slug]}" data-k="${heroK}" aria-label="View ${esc(r[0])}'s card: ${esc(hero.title || hero.name)}"><img alt="" loading="lazy" src="${img(hero.id, hero.rk, 240)}" onload="thumbFit(this)"></button>` : ""}</td>` : ""}
          <td class="sc">${scans.length ? `<button type="button" class="btn sm" data-scan="${esc(r[0])}" data-sport="${SPORT_OF_LIST[l.slug]}">${scans.length === 1 ? "Scan" : scans.length + " scans"}</button>` : ""}</td></tr>`;
      }).join("");
    }).join("");
    $("#ck-count").textContent = `${fmt(count)} ${count === 1 ? "person" : "people"}`;
    const SORT_OF = { Player: "name", "NFL Games Played": "games", "Last Year": "year", Signed: "signed" };
    // Arrows show the direction on screen: Year and Games start highest first (▼), Last name A–Z (▲).
    const down = (key) => (key === "year" || key === "games" ? CK.dir > 0 : CK.dir < 0);
    const th = (text, key, cls = "") => `<th class="${cls}"${key ? ` aria-sort="${CK.sort === key ? (down(key) ? "descending" : "ascending") : "none"}"` : ""}>${key ? `<button type="button" class="th-sort${CK.sort === key ? " on" : ""}" data-sort="${key}">${esc(text)}<span aria-hidden="true">${CK.sort === key ? (down(key) ? " ▼" : " ▲") : " ↕"}</span></button>` : esc(text)}</th>`;
    $("#ck-table").innerHTML = (fixedQ ? `<p class="fixnote">No one matched “${esc(CK.q)}”, so these are results for <b>${esc(fixedQ)}</b>.</p>` : "") + (count ? `<table><thead><tr>${th("Status", "have")}${shown.map((i) => th(label(cols[i]), SORT_OF[cols[i]], opt(cols[i]).trim())).join("")}${clubsCol ? `<th class="tms">Clubs</th>` : ""}${photos ? `<th class="ph">Card</th>` : ""}<th></th></tr></thead><tbody>${body}</tbody></table>` : `<p class="empty">Nobody matches. Try another name or switch to Everyone.</p>`);
  }
  // My research note on why a player is on the Tier 2 or Tier 3 list opens in a row under his name.
  const noteHTML = (t) => t.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#ck-table .nt-btn"); if (!b) return;
    const tr = b.closest("tr"), open = tr.nextElementSibling && tr.nextElementSibling.classList.contains("nt-row");
    const both = tr.querySelectorAll(".nt-btn");
    if (open) { tr.nextElementSibling.remove(); both.forEach((x) => x.setAttribute("aria-expanded", "false")); return; }
    const l = CHECK.lists[CK.list], t = (l.notes || {})[b.dataset.note]; if (!t) return;
    tr.insertAdjacentHTML("afterend", `<tr class="nt-row"><td colspan="${tr.children.length}"><div class="nt">${noteHTML(t)}</div></td></tr>`);
    both.forEach((x) => x.setAttribute("aria-expanded", "true"));
  });
  // Pause the mouse on a player's name or Scan button in an autograph list to see a small preview of the card.
  const peek = document.createElement("div"); peek.className = "peek"; peek.hidden = true; document.body.appendChild(peek);
  let peekTimer = null, peekRow = null;
  const hidePeek = () => { clearTimeout(peekTimer); peekTimer = null; peekRow = null; peek.hidden = true; };
  if (matchMedia("(hover: hover)").matches) {
    document.addEventListener("mouseover", (e) => {
      const t = e.target.closest("#ck-table .pl-link, #ck-table [data-scan]"), row = t && t.closest("tr[data-peek]");
      if (!row) { if (peekRow && !e.target.closest(".peek")) hidePeek(); return; }
      if (row === peekRow) return;
      hidePeek(); peekRow = row;
      peekTimer = setTimeout(() => {
        const c = bestScan(row.dataset.peek, row.dataset.sport); if (!c || peekRow !== row) return;
        peek.innerHTML = `<img alt="" src="${img(c.id, c.rk, 400)}" onload="this.classList.add('ok')"><small>${esc(c.title || c.name)}</small>`;
        const z = pageZoom(), r = t.getBoundingClientRect(), w = 190, h = 300;
        peek.style.left = Math.max(8, Math.min(r.right / z + 14, innerWidth / z - w - 8)) + "px";
        peek.style.top = Math.max(8, Math.min((r.top + r.height / 2) / z - h / 2, innerHeight / z - h - 8)) + "px";
        peek.hidden = false;
      }, 350);
    });
    addEventListener("scroll", hidePeek, { passive: true });
    addEventListener("hashchange", hidePeek);
  }
  document.addEventListener("click", (e) => {
    if (!peek.hidden) hidePeek();
    const b = e.target.closest("[data-scan]"); if (!b) return;
    const list = scansFor(b.dataset.scan, b.dataset.sport || "football"); if (list.length) openViewer(+b.dataset.k || 0, list);
  });

  /* ---------- NFL Tier 1 Huskers: list with autographs, and a page per player ---------- */
  let PLAYERS = null;
  // Bios for the custom-card pages (config cardPlayers) are kept in their own list in players.json; the pages use both.
  const withCardBios = (d) => ({ ...d, players: [...(d.players || []), ...(d.cardPlayers || [])] });
  // Husker Bios buttons (Ian, 2026-12-06): NFL Tier 1 is the default; "All Football" is every football player (coaches have their own button).
  const HUB_CHIPS = [["t1", "NFL Tier 1"], ["t2", "NFL Tier 2"], ["fb", "All Football"], ["mlb", "MLB"], ["nba", "NBA"], ["coach", "Husker Coaches"], ["all", "Everyone"]];
  const HUB_SETS = { all: () => true, t1: (p) => p.listSlug === "nfl-tier-1-huskers", t2: (p) => p.listSlug === "nfl-tier-2-huskers", fb: (p) => p.sport === "football" && !p.coach,
    mlb: (p) => p.group === "mlb", nba: (p) => p.group === "nba", coach: (p) => p.coach };
  const HUB = { q: "", show: "t1", sort: "scans", shown: 0, rows: [], pos: "" };
  // Nebraska Football Hall of Fame (data/hall-of-fame.json, from huskers.com). A player matches on his name
  // (nicknames, Jr. and punctuation aside) and, for players, Nebraska years that line up with his.
  let HOF = null, HOFN = null, CHOF = null, CHOFN = null, PROHOF = {}, PROHOFURL = {};
  const hofName = (n) => String(n || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/["“][^"”]*["”]/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/gi, " ").toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/).filter(Boolean);
  function hofFor(info, college) {
    const LIST = college ? CHOF : HOF, AL = (DATA && DATA.site.playerAliases) || {};
    const alt = (AL[info.name] || []).map((n) => hofFor({ ...info, name: n }, college)).find(Boolean);
    const me = hofName(info.name); if (!me.length || !LIST) return null;
    const last = +(info.finalYear || info.year) || 0;
    const idx = college ? (CHOFN = CHOFN || LIST.map((h) => [hofName(h.name), h])) : (HOFN = HOFN || LIST.map((h) => [hofName(h.name), h]));
    return (idx.find(([n, h]) => {
      const same = n.join(" ") === me.join(" ") || (n[0] === me[0] && n[n.length - 1] === me[me.length - 1]);
      if (!same) return false;
      const ys = (String(h.years || "").match(/\d{2,4}/g) || []).map(Number), a = ys[0], b = ys.length > 1 ? ys[ys.length - 1] : a;
      if (h.role || !last || !a) return n.join(" ") === me.join(" ") || !h.role;
      const end = b < 100 ? Math.floor(a / 100) * 100 + b + (b < a % 100 ? 100 : 0) : b;
      return last >= a - 1 && last <= end + (n.join(" ") === me.join(" ") ? 8 : 1);
    }) || [])[1] || alt || null;
  }
  // Small Hall of Fame marks after a name in player lists: bronze for Canton, gold for Nebraska.
  const hofMarks = (x) => (PROHOF[x.slug] ? `<i class="hof-mk pro" title="Pro Football Hall of Fame">${HOF_ICON}</i>` : "")
    + (HOF && hofFor(x) ? `<i class="hof-mk" title="Nebraska Football Hall of Fame">${HOF_ICON}</i>` : "");
  let HUBNEED = null;
  function hubNeed(light) {
    if (HUBNEED && !light) return HUBNEED;
    const need = [];
    if (!CHECK) need.push(fetch("data/lists/husker-pros.json").then((r) => { if (!r.ok) throw 0; return r.json(); }).then((d) => (CHECK = d)));
    if (!HOF) need.push(fetch("data/hall-of-fame.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => ((HOF = d.members || []), (CHOF = d.college || []), (PROHOF = d.pro || {}), (PROHOFURL = d.proPaths || {}))));
    if (!PLAYERS && !light) need.push(fetch("data/players.json").then((r) => (r.ok ? r.json() : { players: [] })).catch(() => ({ players: [] })).then((d) => (PLAYERS = withCardBios(d))));
    if (need.length && !light) { HUBNEED = need; Promise.all(need).then(() => { HUBNEED = null; }, () => { HUBNEED = null; }); }
    return need;
  }
  // Start the Husker Bios downloads early (when the Nebraska menu opens or a finger lands on its link), so the page is ready by the time the tap completes.
  const warmHub = () => { try { hubNeed(true); } catch (e) {} };
  // light: the Husker Bios list needs only the autograph list and the Hall of Fame; the big player file (1.2 MB) loads after the list is on screen.
  function loadHub(then, light) {
    const need = hubNeed(light);
    if (!need.length) return then();
    if (!$("#sk")) $("#app").innerHTML = `<p class="loading">Loading…</p>`;   // first load: keep the page outline from index.html
    Promise.all(need).then(then).catch(() => ($("#app").innerHTML = `<p class="empty">This page isn't available yet.</p>`));
  }
  // The home page stat and search's player matches only need the autograph lists, not the (larger) player info.
  function loadCheckQuiet() {
    return Promise.resolve(CHECK || fetch("data/lists/husker-pros.json").then((r) => { if (!r.ok) throw 0; return r.json(); }).then((d) => (CHECK = d)));
  }
  const pslug = (n) => norm(n).replace(/ /g, "-");
  // A player's main card: prefer a card with a picture over an index card, cut autograph or signed letter
  // (those are "YEAR Player Autograph …" with no set, or say Cut / Letter). Signed pictures first.
  const PICTURE = /\b(photo|8x10|11x14|16x20|magazine|illustrated|poster|program|schedules?|postcard|card)\b/i;
  const noPicture = (c, name) => !c.tags.has("custom") && !PICTURE.test(c.name.replace(/index card/i, "")) && (/\bcut\b|index card|\b(?:signed|autographed)\s+letter\b/i.test(c.name)
    || new RegExp(`^\\d{4}(?:-\\d{2})?\\s+${norm(name).split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^#]*?")}[^#]*?\\b(?:signed\\s+)?(?:cut\\s+)?autograph`, "i").test(c.name));
  function bestScan(name, sport = "football") {
    // A Husker with his own collection (Alex Gordon): its Nebraska cards count too, so a Nebraska autograph filed there
    // beats an unsigned card in the Nebraska folder. Its autographs count even without "Nebraska" in the name (Jermaine Dye).
    const own = SECTIONS.findIndex((x) => !x.customs && norm(x.title) === norm(name));
    const all = [...scansFor(name, sport), ...(own < 0 ? [] : CARDS.filter((c) => c.si === own && (/\b(?:nebraska|(?:corn)?huskers?)\b/i.test(c.name) || c.tags.has("auto"))))];
    const tier = (c) => playerPhotoTier(c, name), better = (a, b) => { const k = a.findIndex((v, i) => v !== b[i]); return k >= 0 && a[k]; };
    // Within a tier: him alone (not a group card or program page), then a picture of him (not a cut or index card).
    const rank = (c) => { const t = tier(c); return [...TIERS.map((_, k) => t === k), !multiPlayer(c, name), !noPicture(c, name)]; };
    let best = null, bestR = null;   // ties keep the earlier card
    all.forEach((c) => { const r = rank(c); if (!best || better(r, bestR)) { best = c; bestR = r; } });
    return best;
  }
  // Which card shows on a player's page and thumbnails, Ian's order (2026-11-25), best first. A card is a trading card
  // (custom cards count); photos, 8x10s, programs, magazines, letters, index cards and cuts are "items". Certified means
  // signed for the card company: a numbered card without "Hand Signed", TTM, in person or private signing in its name.
  // Husker uniform: the card's team (its Drive team folder) or name says Nebraska; a custom from the Husker side of the
  // Customs folder counts too.
  const TIERS = ["certified Husker", "custom Husker", "certified", "custom", "hand signed card Husker", "hand signed Husker",
    "hand signed solo", "any autograph", "Husker card", "any card"];
  const HAND_SIGNED = /\bhand[- ]?signed\b|\bTTM\b|\bthrough the mail\b|\bIP\b|\bin[- ]person\b|\bprivate signing\b/i;
  const NOT_A_CARD = /\b(deca|booklets?|oversized?|box ?loaders?|box ?toppers?|post ?cards?|posters?|fathead|photos?|magazines?|illustrated|programs?|letters?|notes?|pages?|calendars?|index cards?|contracts?|schedules?|caps?)\b|\b\d{1,2}(\.\d+)?\s*[x×]\s*\d{1,2}(\.\d+)?\b/i;
  function playerPhotoTier(c, name) {
    const custom = c.tags.has("custom"), auto = c.tags.has("auto");
    const card = custom || (!NOT_A_CARD.test(c.name) && /#|\bcards?\b/i.test(c.name));
    const husker = /\b(?:nebraska|(?:corn)?huskers?)\b/i.test(`${c.team || ""} ${c.name}`) || (custom && !c.team && c.tags.has("huskers"));
    const handSigned = auto && !custom && (HAND_SIGNED.test(c.name) || !card || !/#/.test(c.name));
    if (auto && custom) return husker ? 1 : 3;
    if (auto && card && !handSigned) return husker ? 0 : 2;
    if (auto && handSigned && card && husker) return 4;
    if (auto && handSigned && husker) return 5;
    if (auto && handSigned && !multiPlayer(c, name)) return 6;
    if (auto) return 7;
    if (card && husker) return 8;
    if (card) return 9;
    return 10;
  }
  // Nebraska years: the Wikipedia range, widened by any letter years outside it (letter years fill gaps; not every season is on the list).
  // With no Wikipedia range, the letter years alone, as ranges.
  const yearRanges = (ys) => { const out = []; let a = ys[0], b = ys[0];
    for (const y of [...ys.slice(1), null]) { if (y === b + 1) { b = y; continue; } out.push(a === b ? `${a}` : `${a}–${b}`); if (y !== null) { a = b = y; } }
    return out.join(", "); };
  const nebYears = (wiki, letters) => { const w = (wiki.match(/(?:19|20)\d{2}/g) || []).map(Number);
    if (!letters.length) return wiki;
    if (!w.length) return yearRanges([...new Set(letters)].sort((x, y) => x - y));
    const lo = Math.min(w[0], ...letters), hi = Math.max(w[w.length - 1], ...letters);
    return lo === w[0] && hi === w[w.length - 1] ? wiki : `${lo}–${hi}`; };
  // Ian's "MLB Teams" column (2026-12-04): "Padres 2023-2026; Blue Jays 2026" -> [{ full: "San Diego Padres", yrs: "2023–2026" }, ...]. `teams` is a logos.json clubs.teams object.
  // Club names of the time (Ian, 2026-12-04): the sheet writes "Athletics 1993-1995"; the page shows Oakland, not Kansas City. ERA_LOGO sends an old name to the logo of the club it became.
  const ERA_LOGO = { "California Angels": "Los Angeles Angels", "Anaheim Angels": "Los Angeles Angels", "Florida Marlins": "Miami Marlins", "Tampa Bay Devil Rays": "Tampa Bay Rays", "Philadelphia Athletics": "Oakland Athletics" };
  const eraClub = (nick, y) => ({
    Athletics: y < 1955 ? "Philadelphia Athletics" : y < 1968 ? "Kansas City Athletics" : y <= 2024 ? "Oakland Athletics" : "Athletics",
    Angels: y <= 1964 ? "Los Angeles Angels" : y <= 1996 ? "California Angels" : y <= 2004 ? "Anaheim Angels" : "Los Angeles Angels",
    Indians: "Cleveland Indians", Guardians: "Cleveland Guardians", "Colt .45s": "Houston Colt .45s",
    Marlins: y <= 2011 ? "Florida Marlins" : "Miami Marlins", Rays: y <= 2007 ? "Tampa Bay Devil Rays" : "Tampa Bay Rays" })[nick] || "";
  const sheetTeams = (str, teams) => String(str || "").split(";").map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^(.*?)\s+((?:19|20)\d{2}.*)$/), nick = (m ? m[1] : x).trim(), names = Object.keys(teams || {}), y = m ? +m[2].slice(0, 4) : 0;
    const full = (y && eraClub(nick, y)) || names.find((t) => t === nick) || names.find((t) => t.endsWith(" " + nick)) || nick;
    return { nick, full, key: ERA_LOGO[full] || full, yrs: m ? m[2].replace(/(\d)\s*-\s*(\d)/g, "$1–$2") : "" }; });
  let PNAMES = null, PSET = null, PMAX = 2;
  function multiPlayer(c, name) {
    // A list of signers: "Program Page 15 - Randy Florell, Derrie Nelson, Dan Pensick, Bill Barnett".
    if (/[A-Z][\w.'’-]+(?: [A-Z][\w.'’-]+)+\s*,\s*[A-Z][\w.'’-]+(?: [A-Z][\w.'’-]+)+/.test(c.name.replace(/\b(?:AU|MEM|MANU|RC|SSP|SP|SN\d+|PR\d+)\b,?/g, ""))) return true;
    if (/\b(dual|duos?|trios?|triple|quad|quads|tandem|combos?|pairings|teammates|and (?:\w+ )?others)\b/i.test(c.name.replace(/triple threads/i, ""))) return true;
    if (!PNAMES) { PNAMES = [...new Set((CHECK ? allPlayers() : []).map((p) => norm(p.name)).filter((n) => n.split(" ").length > 1))]; PSET = new Set(PNAMES); PMAX = Math.max(2, ...PNAMES.map((n) => n.split(" ").length)); }
    // Is another player's full name a run of words in this card's name? Look up each run of words instead of testing every player name.
    const me = norm(name), ws = norm(c.name).split(" ");
    for (let i = 0; i < ws.length; i++) for (let L = 2, ph = ws[i]; L <= PMAX && i + L <= ws.length; L++) { ph += " " + ws[i + L - 1]; if (PSET.has(ph) && ph !== me && !me.includes(ph)) return true; }
    return false;
  }
  // Player pages for every name on the NFL, MLB and NBA lists. Slugs match scripts/build_players.py:
  // a name already used by an earlier list gets "-baseball" or "-basketball" added.
  // [sport, list, label, back link, back label, slug suffix for a name already used by an earlier list].
  // Order matters (it decides who gets the plain slug) and must match SPORTS in scripts/build_players.py.
  const SPORT_LISTS = [["football", "nfl-tier-1-huskers", "NFL", "#/nfl-huskers", "Husker Bios", "football"],
    ["baseball", "baseball-mlb", "MLB", "#/checklist/mlb", "MLB Huskers Autograph List", "baseball"],
    ["basketball", "basketball-nba", "NBA", "#/checklist/nba", "NBA Huskers Autograph List", "basketball"],
    ["football", "nfl-tier-2-huskers", "NFL Tier 2", "#/checklist/tier-2", "NFL Tier 2 Huskers Autograph List", "tier-2"],
    ["football", "pro-football-huskers", "Pro Football", "#/checklist/tier-3", "NFL Tier 3 Huskers Autograph List", "tier-3"],
    // College-only Huskers (Ian, 2026-11-28): a page each, but no list page of their own.
    ["football", "college-huskers", "College", "#/nfl-huskers", "Husker Bios", "college"]];
  let ALL = null;
  const TAG_RE = /^(.*?)\s*\(([A-Z]{2,5})\)\s*$/, untag = (n) => String(n).trim().replace(TAG_RE, "$1");
  function allPlayers() {
    if (ALL) return ALL;
    const used = new Set(); ALL = [];
    SPORT_LISTS.forEach(([sport, listSlug, league, back, backLabel, suffix]) => {
      const l = CHECK.lists.find((x) => x.slug === listSlug); if (!l) return;
      const c = Object.fromEntries(l.columns.map((k, i) => [k, i]));
      l.groups.flatMap((g) => g.rows).forEach((r) => {
        // "Grant Simmons (ABA)": the list's "leagues" map (scripts/build_lists.py) or a tag still on the name marks a player of another league (Ian, 2026-12-18).
        const name = untag(r[0]), lg = (l.leagues || {})[name] || ((r[0].match(TAG_RE) || [])[2] || ""); let slug = pslug(name);
        if (used.has(slug)) slug += "-" + suffix;
        used.add(slug);
        ALL.push({ sport, league: lg || league, listSlug, back, backLabel, name, slug, year: r[c["Last Year"]], have: r[c["Autograph"]] === "Yes",
          games: c["NFL Games Played"] >= 0 ? r[c["NFL Games Played"]] : "", notes: c["Career Notes"] >= 0 && listSlug !== "college-huskers" ? r[c["Career Notes"]] : "",
          signed: c["Signed"] >= 0 ? r[c["Signed"]] : "", link: (l.links || {})[r[0]] || (l.links || {})[name] || "",
          // Ian's checklist columns (2026-12-04): his Nebraska years and other schools rank first for the page's range and timeline.
          chkTeams: c["MLB Teams"] >= 0 ? r[c["MLB Teams"]] : "", chkNeb: c["Nebraska Years"] >= 0 ? r[c["Nebraska Years"]] : "", chkSchools: c["Other Schools"] >= 0 ? r[c["Other Schools"]] : "" });
      });
    });
    // People I made custom cards of who aren't on a list (config "cardPlayers"): a page from their cards and my write-ups.
    Object.entries((DATA.site.cardPlayers) || {}).filter(([k]) => !k.startsWith("_")).forEach(([where, people]) => people.forEach((x) => {
      let slug = pslug(x.name); if (used.has(slug)) slug += "-card"; used.add(slug);
      const sec = SECTIONS.find((s) => s.slug === (where === "football" ? "husker-football" : where)) || {};
      ALL.push({ sport: where, league: "Nebraska", tagline: x.tagline || "", listSlug: "card-" + where, back: "#/c/" + (sec.slug || ""), backLabel: sec.title || "",
        name: x.name, slug, year: x.year || "", position: x.position || "", have: true, games: "", notes: "", signed: "", link: "", card: true });
    }));
    return ALL;
  }
  // The player page for the person on a card: a listed name in the card's name ("(Hand Signed by …)" names the signer),
  // from the card's own sport first. Cards with two or more listed players get no link.
  function bioFor(c) {
    const m = c.name.match(/\(\s*hand signed by ([^)]+)\)/i), t = " " + norm(m ? m[1] : c.title || c.name) + " ";
    const AL = (DATA && DATA.site.playerAliases) || {}, alias = (p) => (AL[p.name] || []).map(norm);
    const hits = allPlayers().filter((p) => norm(p.name).includes(" ") && [norm(p.name), ...alias(p)].some((x) => t.includes(" " + x + " ")));
    const names = new Set(hits.map((p) => norm(p.name)).filter((n) => ![...hits].some((q) => norm(q.name) !== n && norm(q.name).includes(n))));
    if (names.size !== 1) return null;
    const sl = (SECTIONS[c.si] || {}).slug || "", sport = (sl.match(/^husker-(\w+)/) || [])[1];
    const mine = hits.filter((p) => names.has(norm(p.name)));
    return mine.find((p) => p.sport === sport && !p.card) || mine.find((p) => !p.card) || mine[0];
  }
  const slugFor = (listSlug, name) => (allPlayers().find((p) => p.listSlug === listSlug && p.name === untag(name)) || {}).slug || pslug(untag(name));
  function tier1() {
    const l = CHECK.lists.find((x) => x.slug === "nfl-tier-1-huskers");
    const c = Object.fromEntries(l.columns.map((k, i) => [k, i]));
    const pages = new Set((PLAYERS.players || []).filter((p) => p.wiki).map((p) => p.slug));
    return l.groups.flatMap((g) => g.rows).map((r) => ({
      name: r[c["Player"]].trim(), games: r[c["NFL Games Played"]], notes: r[c["Career Notes"]], year: r[c["Last Year"]],
      signed: r[c["Signed"]], have: r[c["Autograph"]] === "Yes", slug: pslug(r[c["Player"]]), page: pages.has(pslug(r[c["Player"]])),
      link: (l.links || {})[r[c["Player"]]] || "",
    }));
  }
  // The stats page linked from each name in my checklist, labelled by site.
  const SITES = { "footballdb.com": "FootballDB", "profootballarchives.com": "Pro Football Archives", "pro-football-reference.com": "Pro Football Reference",
    "sports-reference.com": "Sports Reference", "baseball-reference.com": "Baseball Reference", "basketball-reference.com": "Basketball Reference", "wikipedia.org": "Wikipedia", "huskers.com": "Huskers.com", "thebaseballcube.com": "The Baseball Cube" };
  function siteName(url) {
    let h = ""; try { h = new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
    const k = Object.keys(SITES).find((d) => h === d || h.endsWith("." + d));
    return k ? SITES[k] : h;
  }
  /* ---------- Huskers by NFL Team ---------- */
  // Each NFL Husker's teams come from his Wikipedia career history ("St. Louis Rams (2003)" counts toward today's
  // Rams; "*" marks an offseason or practice-squad stint) and from the teams named in my research notes.
  let NFLTEAMS = null, TEAMIDX = null, NFLTEAMS_LIST = null;
  // Team years from Pro Football Archives, for teams my notes name without a year (data/team-years.json).
  let NFLDEFUNCT = [], NOTNFL = [], TEAMYEARS = {}, TEAMLEAGUES = {}, TEAMCAREERS = {}, TEAMDRAFTS = {}, TEAMLOGOS = {}, TEAMLOGOSYR = {}, PFABIO = {}, HUSKBIO = {};   // TEAMLOGOS: logos by team name of the time (data/logos.json, "era")
  // MLB club logos for the player timelines (data/logos.json "clubs": teams, alias = career-table name → club key).
  let SPORTLOGOS = {};
  const sportLogosData = () => logosFile().then((d) => (SPORTLOGOS = d.clubs || {}));
  const nflTeamData = () => NFLTEAMS || (NFLTEAMS = Promise.all([
    fetch("data/nfl-teams.json").then((r) => (r.ok ? r.json() : { teams: [] })).then((d) => { NFLDEFUNCT = (d.defunct || []).map((n) => n.toLowerCase()); NOTNFL = d.notNfl || []; return d.teams || []; }).catch(() => []),
    fetch("data/team-years.json").then((r) => (r.ok ? r.json() : {})).then((d) => { TEAMYEARS = d.players || {}; TEAMCAREERS = d.careers || {}; TEAMLEAGUES = d.leagues || {}; TEAMDRAFTS = d.drafts || {}; }).catch(() => {}),
    // Born / height / weight / position / high school from each player's Pro Football Archives page (data/pfa-bio.json); only fills what the bio lacks.
    fetch("data/pfa-bio.json").then((r) => (r.ok ? r.json() : {})).then((d) => { PFABIO = d.players || {}; }).catch(() => {}),
    fetch("data/huskers-bio.json").then((r) => (r.ok ? r.json() : {})).then((d) => { HUSKBIO = d.players || {}; }).catch(() => {}),
    logosFile().then((d) => (TEAMLOGOS = (d.era || {}).byName || {}, TEAMLOGOSYR = (d.era || {}).byYear || {}))]).then(([t]) => t));
  // The year a research note gives for a team: the nearest date after the team's name in that sentence
  // ("Released by the Broncos on 8/24/94", "the Raiders in '92"), else the nearest one before it
  // ("Released 8/17/88 after the Bears"), stopping at another team's name. A line can also start with the year
  // ("04 - Chiefs (Preseason)"). Two-digit years are 19xx or 20xx.
  const YEAR_RE = /(?:^|[^\d/])\d{1,2}[/.-]\d{1,2}[/.-](\d{4}|\d{2})\b|['’](\d{2})\b|\b((?:19|20)\d{2})\b|^[ \t]*(\d{2})[ \t]*[-–—][ \t]/gm;
  function noteYear(note, i, e, nick) {
    const cut = (str) => { const k = str.search(/[.!?](\s|$)|\n/); return k < 0 ? str.length : k; };
    const startS = Math.max(note.lastIndexOf("\n", i) + 1, ...[...note.slice(0, i).matchAll(/[.!?]\s/g)].map((x) => x.index + 2));
    const endS = e + cut(note.slice(e));
    const others = [...note.slice(startS, endS).matchAll(new RegExp(nick.source, "g"))].map((x) => [startS + x.index, startS + x.index + x[0].length]).filter(([a]) => a !== i);
    const fwdEnd = Math.min(endS, ...others.filter(([a]) => a > i).map(([a]) => a)), backStart = Math.max(startS, ...others.filter(([a]) => a < i).map(([, z]) => z));
    const yearsIn = (str) => [...str.matchAll(YEAR_RE)].map((x) => { const y = x[1] || x[2] || x[3] || x[4]; if (y.length === 4) return +y;
      const n = +y, cy = new Date().getFullYear() % 100; return n <= cy ? 2000 + n : 1900 + n; });
    const f = yearsIn(note.slice(e, fwdEnd)), bk = yearsIn(note.slice(backStart, i));
    // A range right after the team ("with the Buccaneers from 2025-2026", "Bears 1987 to 1989") is the stint (Ian, 2026-12-10, Ben Scott).
    const rg = note.slice(e, fwdEnd).match(/^(?:\s*(?:from|in|during|between|of|:|\()\s*)?\b((?:19|20)\d{2})\s*(?:-|–|—|to)\s*((?:19|20)\d{2})\b/);
    if (rg && +rg[2] > +rg[1] && +rg[2] - +rg[1] < 25) return rg[1] + "–" + rg[2];
    // "1978 with the Raiders, and 1980-1982 with the Broncos": the forward year belongs to the next team, so the Raiders keep 1978.
    if (f.length && bk.length && /\b(?:with|for|by|at|to)\s+(?:the\s+)?$/i.test(note.slice(e, fwdEnd)) && /\b(?:19|20)\d{2}(?:\s*(?:-|–|—|to)\s*(?:19|20)\d{2})?\s+(?:with|for)\b/i.test(note.slice(e, fwdEnd)) && fwdEnd < endS) return String(bk[bk.length - 1]);
    if (!f.length && !bk.length) {
      // "Mini camps with the Chiefs and San Francisco 49ers in 2025": the year after the last of a chain of teams is shared (Ian, 2026-12-14).
      let from = e;
      for (const [a, z] of others.filter(([a]) => a > i)) {
        if (!/^[\s,]*(?:and\s+|or\s+)?(?:the\s+)?(?:[A-Z][\w.'’-]*\s+){0,3}$/.test(note.slice(from, a))) break;
        const nextO = others.find(([q]) => q > a); const sh = yearsIn(note.slice(z, nextO ? nextO[0] : endS)); if (sh.length) return String(sh[0]); from = z;
      }
      // "1964: Signed ... Also signed and released by the Rams": a year heading before the team (Ian, 2026-12-14, Dennis Stuewe).
      const hd = [...note.slice(0, i).matchAll(/(?:^|\n)\s*((?:19|20)\d{2}):/g)].pop(); if (hd) return hd[1];
    }
    return String(f.length ? f[0] : bk.length ? bk[bk.length - 1] : "");
  }
  const NOT_STOP = (e) => /^Team Texas\b/i.test(e) || /\n[^\n]*\b(coach|coordinator|assistant|scout|director)\b/i.test(e);
  function teamIndex(teams) {
    if (TEAMIDX) return TEAMIDX;
    const byName = teams.flatMap((t) => t.names.map((n) => [n.toLowerCase(), t])).sort((a, b) => b[0].length - a[0].length);
    const nick = new RegExp(`\\b(${teams.flatMap((t) => t.nick).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "g");
    const byNick = Object.fromEntries(teams.flatMap((t) => t.nick.map((n) => [n, t])));
    TEAMIDX = Object.fromEntries(teams.map((t) => [t.slug, []]));
    const NFL = { "nfl-tier-1-huskers": 1, "nfl-tier-2-huskers": 2, "pro-football-huskers": 3 };
    allPlayers().filter((x) => NFL[x.listSlug]).forEach((x) => {
      const p = (PLAYERS.players || []).find((q) => q.slug === x.slug) || {};
      const stints = {};
      // Playing years only: "Career history" (or its "Playing" part when Wikipedia splits playing and coaching),
      // and older pages' "Playing career" table ("1931–1936 | Portsmouth Spartans/Detroit Lions").
      const secs = (p.wiki || {}).sections || {};
      const entries = [...secs["Career history"] || [], ...secs["Playing"] || []].filter((r) => r.length === 1).map((r) => r[0])
        .concat((secs["Playing career"] || []).filter((r) => r.length === 2 && /\d{4}/.test(r[0])).flatMap(([y, t]) => t.split("/").map((n) => `${n.trim()} (${y})`)));
      for (const e of entries) {
        if (NOT_STOP(e)) continue;
        const hit = byName.find(([n]) => e.toLowerCase().startsWith(n)); if (!hit) continue;
        const yrs = (e.match(/\(([^)]*)\)/) || [])[1] || "", star = /\*\s*$/.test(e);
        (stints[hit[1].slug] = stints[hit[1].slug] || []).push(yrs + (star ? " (offseason / practice squad)" : ""));
      }
      const fromWiki = new Set(Object.keys(stints));
      const l = CHECK.lists.find((q) => q.slug === x.listSlug), note = l && (l.notes || {})[x.name];
      for (const m of (note || "").matchAll(nick)) {
        if (/\b(BC|B\.C\.)\s$/.test(note.slice(Math.max(0, m.index - 5), m.index))) continue;   // the CFL's BC Lions
        const t = byNick[m[1]]; if (!t || fromWiki.has(t.slug)) continue;
        if (/^\s*\((?!NFL\)|AFL\)|AAFC\))[A-Z][A-Za-z ]*\)/.test(note.slice(m.index + m[0].length))) continue;   // "Jacksonville Jaguars (NAFL)" is a minor-league club, not the NFL team
        // A team named only as an opponent ("a scrimmage against the Patriots"), as a sender of letters ("I got letters from the Bears") or as a baseball club
        // ("baseball with the Lincoln Chiefs") is not a team he was on.
        const before = note.slice(0, m.index), sentence = before.slice(Math.max(before.lastIndexOf("."), before.lastIndexOf("\n"), before.lastIndexOf("!"), before.lastIndexOf("?")) + 1);
        if (/\b(?:against|vs\.?|versus)\s+(?:the\s+)?(?:[A-Z][\w.'’-]*\s+){0,2}$/.test(before.slice(-45)) || /\b(?:letters? from|baseball)\b/i.test(sentence)) continue;
        const y = noteYear(note, m.index, m.index + m[0].length, nick);
        // "Drafted by the Buffalo Bills (AFL) and Cleveland Browns in 1966": he could sign with only one, so a drafted-by team with no year of its own is no stop (Ian, 2026-12-14, Dick Czap).
        if (!y && /\bdrafted\s+(?:by|in)\b[^.!?\n]*$/i.test(sentence) && (sentence + note.slice(m.index).split(/[.!?\n]/)[0]).match(nick).length >= 2) continue;
        (stints[t.slug] = stints[t.slug] || []).push(y);
      }
      Object.entries(stints).forEach(([slug, yrs]) => { let y = [...new Set(yrs.filter(Boolean))].join(", "), pfa = false;
        if (!y && (TEAMYEARS[x.slug] || {})[slug]) { y = TEAMYEARS[x.slug][slug]; pfa = true; }
        TEAMIDX[slug].push({ x, tier: NFL[x.listSlug], yrs: y, pfa }); });
    });
    return TEAMIDX;
  }
  // A team's colors for its page: --tc1/--tc2 for the banner, --tca a readable accent on the dark site.
  const lum = (h) => { const n = parseInt(h.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const teamVars = (t) => { const [a, b] = t.colors || ["#3b6fd8", "#9aa4b2"]; const acc = [a, b].filter((x) => lum(x) > 0.08 && lum(x) < 0.9).sort((x, y) => lum(y) - lum(x))[0] || "#c9d1db";
    return `--tc1:${a};--tc2:${b};--tca:${acc};--tct:${lum(a) > 0.4 ? "#10141a" : "#fff"}`; };
  /* Team logos on the team collection pages (Wikipedia, data/logos.json "site"). Jermaine Dye's page shows his four teams' logos;
     picking one in his Team menu (or tapping its logo) leaves just that logo, and the page takes that team's colors (style.css team-*). */
  const SECTION_LOGO = { "husker-football": "nebraska", "husker-baseball": "nebraska", "husker-basketball": "nebraska", "husker-other": "nebraska", royals: "royals", lions: "lions" };
  const SLUG_TEAMS = { "alex-gordon": [["nebraska", /nebraska|husker/i], ["usa", /usa/i], ["minor", /minor/i], ["royals", /royals/i]], "jermaine-dye": [["braves", /braves/i], ["royals", /royals/i], ["athletics", /athletics|a's/i], ["white-sox", /white sox/i]] };
  const teamKey = (slug, t) => { const m = (SLUG_TEAMS[slug] || []).find(([, re]) => re.test(t || "")); return m ? m[0] : ""; };
  const DYE_TEAMS = { "Atlanta Braves": "braves", "Kansas City Royals": "royals", "Oakland Athletics": "athletics", "Chicago White Sox": "white-sox" };
  let SITELOGOS_P = null;   // fetched when a page first draws logos, not at load (data/logos.json is bigger than the old site-team-logos.json)
  const SITELOGOS = { then: (f) => (SITELOGOS_P || (SITELOGOS_P = logosFile().then((d) => (d.site || {}).teams || {}))).then(f) };
  function drawLogos(slug) {
    const el = $("#c-logos"); if (!el) return;
    SITELOGOS.then((T) => {
      if ($("#c-logos") !== el) return;
      let keys, names = {};
      if (SLUG_TEAMS[slug]) {
        const have = [...document.querySelectorAll("#tm option")].map((o) => o.value).filter(Boolean);
        SLUG_TEAMS[slug].forEach(([k]) => { const n = have.find((h) => teamKey(slug, h) === k); if (n) names[k] = n; });
        keys = state.team && teamKey(slug, state.team) ? [teamKey(slug, state.team)] : Object.keys(names);
      } else keys = SECTION_LOGO[slug] ? [SECTION_LOGO[slug]] : [];
      keys = keys.filter((k) => T[k]);
      el.classList.toggle("solo", keys.length === 1 && !T[keys[0]].logos);
      if (el.parentElement) el.parentElement.classList.toggle("logo-r", !SLUG_TEAMS[slug] && keys.length > 0);
      el.innerHTML = keys.map((k) => { const t = T[k], img = (t.logos || [t]).map((l) => `<img alt="${esc(l.name)} logo" src="${esc(l.logo)}" onerror="this.remove()">`).join("");
        if (!names[k]) return `<span class="c-logo" title="${esc(t.name)}">${img}</span>`;
        return `<button type="button" class="c-logo${T[k].logos ? " multi" : ""}" data-team="${esc(names[k])}" title="${state.team ? "Show all teams" : "Show only " + esc(t.name)}" aria-label="${state.team ? "Show all teams" : "Show only " + esc(t.name)}">${img}</button>`; }).join("");
      const cr = $("#c-logo-cr"); if (cr) cr.innerHTML = keys.length ? `Logos: ${keys.flatMap((k) => T[k].logos || [T[k]]).map((l) => l.logoPage ? `<a href="${esc(l.logoPage)}" target="_blank" rel="noopener">${esc(l.name)}</a>` : esc(l.name)).join(", ")}${keys.flatMap((k) => T[k].logos || [T[k]]).every((l) => l.logoPage) ? " (Wikipedia)" : " (most from Wikipedia)"}. Team names and logos are trademarks of their teams.` : "";
      el.querySelectorAll("button.c-logo").forEach((b) => b.addEventListener("click", () => { const sel = $("#tm"); if (!sel) return; sel.value = state.team ? "" : b.dataset.team; sel.dispatchEvent(new Event("change")); }));
    });
  }
  const teamLogo = (t, cls) => t.logo ? `<img class="${cls}" alt="${esc(t.name)} logo" loading="lazy" src="${esc(t.logo)}" onerror="this.remove()">` : "";
  function nflTeams(slug) {
    setNav("nfl-teams");
    loadHub(() => nflTeamData().then((teams) => {
      const idx = teamIndex(teams);
      const rows = teams.map((t) => ({ t, n: idx[t.slug].length, t1: idx[t.slug].filter((e) => e.tier === 1).length })).sort((a, b) => b.n - a.n || a.t.name.localeCompare(b.t.name));
      if (!slug) {
        setTitle("Huskers by NFL Team");
        $("#app").innerHTML = `<div class="wrap tm"><div class="c-head"><div class="kick">NFL Huskers</div><div class="c-title"><h1>Huskers by NFL Team</h1><div class="c-logos" id="c-logos"></div></div>
          <p>Every Nebraska Cornhusker on my NFL lists, by the franchise he was with. Past team names count toward today's franchise (St. Louis Rams → Los Angeles Rams).</p></div>
          <div class="tm-grid">${rows.map(({ t, n, t1 }) => `<a class="tm-tile" style="${teamVars(t)}" href="#/nfl-teams/${t.slug}">${teamLogo(t, "tm-logo")}<b>${esc(t.name)}</b><span>${fmt(n)} Husker${n === 1 ? "" : "s"}${t1 ? ` · ${fmt(t1)} played in games` : ""}</span></a>`).join("")}</div><p class="c-logo-cr" id="c-logo-cr"></p></div>`;
        drawLogos("husker-football");
        return;
      }
      const t = teams.find((q) => q.slug === slug); if (!t) return notFound();
      setTitle(`Huskers on the ${t.name}`);
      const list = idx[slug].slice().sort((a, b) => a.tier - b.tier || (parseInt(b.yrs) || +b.x.year || 0) - (parseInt(a.yrs) || +a.x.year || 0) || a.x.name.localeCompare(b.x.name));
      const card = (e) => { const sc = pmScan(e.x, "football");
        return `<a class="pm" href="#/player/${e.x.slug}">${e.x.have ? pmPh(sc, e.x.slug) : `<span class="pm-ph pm-need" title="No autograph yet: I need one"><b>Need<br>auto</b></span>`}
          <span class="pm-t"><b>${esc(e.x.name)}${hofMarks(e.x)}</b>${e.yrs ? `<small>${esc(e.yrs)}${e.pfa ? ` <span class="src" title="Year from Pro Football Archives">· Pro Football Archives</span>` : ""}</small>` : ""}</span><span class="pm-go">→</span></a>`; };
      // My cards of this team: scans filed in a Drive folder named for the team (any of its names, e.g. St. Louis Rams), oldest first.
      const names = new Set(t.names.map((n) => n.toLowerCase()));
      const mine = sortList(CARDS.filter((c) => c.team && names.has(c.team.toLowerCase()) && SECTIONS[c.si].kind !== "want"), "old");
      state.list = mine; state.binderItems = null;
      const TIER = { 1: "Played in games (Tier 1)", 2: "Active roster, preseason, injured reserve or practice squad (Tier 2)", 3: "Camp, tryout or draft (Tier 3)" };
      $("#app").innerHTML = `<div class="wrap tm tm-team" style="${teamVars(t)}"><a class="back" href="#/nfl-teams">← Huskers by NFL Team</a>
        <div class="tm-banner">${teamLogo(t, "tm-blogo")}<div class="c-head"><div class="kick">Huskers by NFL Team</div><h1>Huskers on the ${esc(t.name)}</h1>
        <p>${fmt(list.length)} Nebraska Cornhuskers from my NFL lists spent time with the ${esc(t.name)}.${t.names.length > 1 ? ` Past team names count too: ${esc(t.names.slice(1).join(", "))}.` : ""}</p></div></div>
        ${[1, 2, 3].map((n) => { const g = list.filter((e) => e.tier === n); return g.length ? `<h2 class="more-h">${TIER[n]} · ${g.length}</h2><div class="pm-list">${g.map(card).join("")}</div>` : ""; }).join("")}
        ${list.length ? "" : `<p class="empty">No Huskers from my lists yet.</p>`}
        ${mine.length ? `<h2 class="more-h tm-cards-h">My ${esc(t.name)} Cards · ${fmt(mine.length)}</h2><div class="b-row">${binderBtn()}</div><div class="grid" id="grid">${mine.map((c) => cardHTML(c)).join("")}</div>` : ""}
        ${(() => { const k = rows.findIndex((r) => r.t.slug === slug), tm = (r) => r && { href: "#/nfl-teams/" + r.t.slug, name: r.t.name };
          return navLinks(tm(rows[k - 1]), tm(rows[k + 1]), "Previous and next team", "team"); })()}
        ${t.logoPage ? `<p class="tm-credit">Logo: <a href="${esc(t.logoPage)}" target="_blank" rel="noopener">Wikipedia</a>. Team names and logos are trademarks of their teams.</p>` : ""}</div>`;
    }));
  }

  /* Nebraska Huskers in the NFL (#/huskers-in-the-nfl) and the Husker Pros FAQ (#/husker-faq), Ian 2026-12-18: a main page for searches like
     "Huskers in the NFL", "NFL Huskers", "pro Huskers", and questions whose answers are counted from the site's own lists and player files,
     so they stay current as the lists change. Private Pages until Ian says they are done (PRIV_PAGES). */
  const POS_PLURAL = { QB: "Quarterbacks", "WR/TE": "Receivers and Tight Ends", "RB/FB": "Running Backs and Fullbacks", OL: "Offensive Linemen", DL: "Defensive Linemen",
    LB: "Linebackers", DB: "Defensive Backs", "K/P/LS": "Kickers, Punters and Long Snappers" };
  const ordN = (n) => n + (/1[123]$/.test(n) ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
  const andList = (a) => (a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
  // The NFL teams a player was on in a given season, from the same stints as Huskers by NFL Team (Wikipedia career history, Ian's notes,
  // Pro Football Archives), so CFL, USFL, XFL and UFL years never count as NFL years (Ian, 2026-12-18).
  const stintYears = (s) => { const cy = new Date().getFullYear(), out = [];
    for (const m of String(s || "").replace(/present/gi, String(cy)).matchAll(/((?:19|20)\d{2})(?:\s*[–—-]\s*((?:19|20)\d{2}))?/g)) { const a = +m[1], b = m[2] ? +m[2] : a; for (let y = a; y <= b && y - a < 30; y++) out.push(y); }
    return out; };
  function nflSeasons(teams) {
    const by = new Map(); if (!teams || !teams.length) return by;
    const idx = teamIndex(teams);
    teams.forEach((t) => (idx[t.slug] || []).forEach((e) => stintYears(e.yrs).forEach((y) => {
      const k = e.x.slug + "|" + y; if (!by.has(k)) by.set(k, []); if (!by.get(k).includes(t)) by.get(k).push(t); })));
    return by;
  }
  function prosFacts(teams) {
    const all = allPlayers(), info = new Map(((PLAYERS && PLAYERS.players) || []).map((p) => [p.slug, p]));
    const on = (l) => all.filter((x) => x.listSlug === l);
    const t1 = on("nfl-tier-1-huskers"), t2 = on("nfl-tier-2-huskers"), t3 = on("pro-football-huskers"), mlb = on("baseball-mlb"), nba = on("basketball-nba");
    const nfl = [...t1, ...t2, ...t3], ii = (x) => info.get(x.slug) || {};
    const lastPro = (x) => +ii(x).proLast || 0;
    const nflBy = nflSeasons(teams), nflYears = [...nflBy.keys()].map((k) => +k.split("|")[1]);
    const season = Math.min(new Date().getFullYear(), Math.max(0, ...nflYears));
    const nflTeamsIn = (x, y) => nflBy.get(x.slug + "|" + y) || [];
    const otherSeason = Math.min(new Date().getFullYear(), Math.max(0, ...[...mlb, ...nba].map(lastPro)));
    // The NFL draft line from the player's Wikipedia box ("2010: 1st round, 2nd overall pick"), else Pro Football Archives (data/team-years.json "drafts").
    const draftOf = (x) => { const r = Object.values((ii(x).wiki || {}).sections || {}).flat().find((q) => q.length === 2 && q[0] === "NFL draft");
      const s = (r && r[1]) || TEAMDRAFTS[x.slug] || ""; const m = s.match(/^((?:19|20)\d{2})\b\s*:?\s*(.*)$/); if (!m) return null;
      const rd = m[2].match(/(\d+)(?:st|nd|rd|th) round/i), pk = m[2].match(/(\d+)(?:st|nd|rd|th) overall/i);
      return { y: +m[1], undrafted: /undrafted/i.test(m[2]), round: rd ? +rd[1] : 0, pick: pk ? +pk[1] : 0 }; };
    const drafts = [...t1, ...t2, ...t3].map((x) => ({ x, d: draftOf(x) })).filter((e) => e.d);
    const picked = drafts.filter((e) => !e.d.undrafted && e.d.pick);
    const draftYear = Math.max(0, ...picked.map((e) => e.d.y));
    const games = (x) => { const n = parseInt(x.games); return isNaN(n) ? 0 : n; };
    const byGames = t1.filter((x) => games(x) > 0).sort((a, b) => games(b) - games(a) || a.name.localeCompare(b.name));
    const proHof = Object.entries(PROHOF || {}).map(([slug, y]) => ({ x: all.find((p) => p.slug === slug), y })).filter((e) => e.x).sort((a, b) => a.y - b.y);
    const posCount = new Map(); t1.forEach((x) => posOf(x.name, "football").filter((g) => g !== "CO").forEach((g) => posCount.set(g, (posCount.get(g) || 0) + 1)));
    return { all, t1, t2, t3, mlb, nba, nfl, season,
      nowNfl: [...t1, ...t2].filter((x) => nflTeamsIn(x, season).length), nflTeamsIn,
      // Played at least one NFL game this season (null = no season data, so the page keeps one list).
      playedNow: (x) => { const d = NFLSEASON && +NFLSEASON.season === season && NFLSEASON.players; if (!d) return null; const r = d[x.slug]; return !!(r && (r.games > 0 || r.played)); },
      seasonGames: (x) => { const r = NFLSEASON && +NFLSEASON.season === season && (NFLSEASON.players || {})[x.slug]; return r && r.games > 0 ? r.games : 0; },
      otherSeason, nowMlb: mlb.filter((x) => lastPro(x) === otherSeason), nowNba: nba.filter((x) => lastPro(x) === otherSeason),
      draftYear, draftClass: picked.filter((e) => e.d.y === draftYear).sort((a, b) => a.d.pick - b.d.pick),
      undraftedClass: drafts.filter((e) => e.d.undrafted && e.d.y === draftYear).sort((a, b) => a.x.name.localeCompare(b.x.name)),
      firstRound: picked.filter((e) => e.d.round === 1).sort((a, b) => b.d.y - a.d.y), top: picked.slice().sort((a, b) => a.d.pick - b.d.pick || a.d.y - b.d.y),
      byGames, games, proHof, positions: [...posCount].sort((a, b) => b[1] - a[1]), have: (l) => l.filter((x) => x.have).length };
  }
  const plink = (x) => `<a href="#/player/${x.slug}">${esc(x.name)}</a>`;
  const pickTxt = (d) => `${ordN(d.round)} round, ${ordN(d.pick)} overall`;
  // This season's NFL games per player (data/nfl-season.json, scripts/nfl_season_games.py: Wikipedia infobox totals now minus
  // before the season opened). {season, players: {slug: {games} or {played}}}; missing file = no split.
  let NFLSEASON = null;
  const nflSeasonData = () => NFLSEASON ? Promise.resolve(NFLSEASON) : fetch("data/nfl-season.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => (NFLSEASON = d));
  function prosLoad(then) {
    setNav("huskers-in-the-nfl");
    loadHub(() => Promise.all([nflTeamData(), new Promise((ok) => loadPositions(ok)), nflSeasonData()]).then(([teams]) => then(prosFacts(teams), teams)), false);
  }
  // The questions, each answered from prosFacts(); the main page shows the first few, the FAQ page all of them.
  function prosQA(F, teams) {
    const qa = [];
    qa.push(["How Many Nebraska Huskers Have Played in the NFL?", `<b>${fmt(F.t1.length)}</b> Nebraska Cornhuskers have played in at least one NFL game. Another
      <b>${fmt(F.t2.length)}</b> made an NFL active roster, preseason roster, injured reserve or practice squad without playing in a game, and <b>${fmt(F.t3.length)}</b>
      more were drafted, went to camp or tried out with an NFL team, or played in another pro league. That makes <b>${fmt(F.nfl.length)}</b> Huskers in pro football.
      The <a href="#/checklist">NFL Tier 1</a>, <a href="#/checklist/tier-2">Tier 2</a> and <a href="#/checklist/tier-3">Tier 3</a> lists name every one.`]);
    if (F.nowNfl.length) qa.push([`Which Huskers Are in the NFL Right Now?`, `<b>${fmt(F.nowNfl.length)}</b> Huskers were with an NFL team in the ${F.season} season: ${andList(F.nowNfl.slice().sort((a, b) => a.name.localeCompare(b.name)).map(plink))}.`]);
    if (F.draftClass.length || F.undraftedClass.length) qa.push([`Which Huskers Were Picked in the ${F.draftYear} NFL Draft?`,
      (F.draftClass.length ? `${F.draftClass.length === 1 ? "One Husker was" : `<b>${F.draftClass.length}</b> Huskers were`} drafted in ${F.draftYear}: ${andList(F.draftClass.map((e) => `${plink(e.x)} (${pickTxt(e.d)})`))}.` : "")
      + (F.undraftedClass.length ? ` ${andList(F.undraftedClass.map((e) => plink(e.x)))} signed as undrafted free agent${F.undraftedClass.length === 1 ? "" : "s"}.` : "")]);
    if (F.top.length) { const best = F.top.filter((e) => e.d.pick === F.top[0].d.pick);
      qa.push(["Who Is the Highest-Drafted Husker?", `${andList(best.map((e) => `${plink(e.x)} (${e.d.y})`))} ${best.length === 1 ? "was" : "were each"} the ${ordN(best[0].d.pick)} overall pick${best[0].d.pick === 1 ? ", the first player taken in the draft" : ""}.
        <b>${fmt(F.firstRound.length)}</b> Huskers have been first-round picks, most recently ${andList(F.firstRound.filter((e) => e.d.y === F.firstRound[0].d.y).map((e) => `${plink(e.x)} (${e.d.y})`))}.`]); }
    if (F.byGames.length) { const top = F.byGames.slice(0, 5);
      qa.push(["Which Husker Has Played the Most NFL Games?", `${plink(top[0])} has the most, with <b>${fmt(F.games(top[0]))}</b> NFL games. Next come ${andList(top.slice(1).map((x) => `${plink(x)} (${fmt(F.games(x))})`))}.`]); }
    if (F.proHof.length) qa.push(["Which Huskers Are in the Pro Football Hall of Fame?", `<b>${F.proHof.length}</b> Huskers are in the Pro Football Hall of Fame in Canton: ${andList(F.proHof.map((e) => `${plink(e.x)} (${e.y})`))}.`]);
    if (teams && teams.length) { const idx = teamIndex(teams), rows = teams.map((t) => ({ t, n: idx[t.slug].length })).sort((a, b) => b.n - a.n || a.t.name.localeCompare(b.t.name)).slice(0, 3);
      if (rows[0].n) qa.push(["Which NFL Team Has Had the Most Huskers?", `The <a href="#/nfl-teams/${rows[0].t.slug}">${esc(rows[0].t.name)}</a>, with <b>${fmt(rows[0].n)}</b> Huskers from my NFL lists, counting the team's past names.
        Next are the ${andList(rows.slice(1).map((r) => `<a href="#/nfl-teams/${r.t.slug}">${esc(r.t.name)}</a> (${fmt(r.n)})`))}. See <a href="#/nfl-teams">Huskers by NFL Team</a> for all 32.`]); }
    if (F.positions.length) qa.push(["Which Position Has Sent the Most Huskers to the NFL?", `${POS_PLURAL[F.positions[0][0]] || F.positions[0][0]}: <b>${fmt(F.positions[0][1])}</b> of the Huskers who played in NFL games.
      Then ${andList(F.positions.slice(1, 4).map(([g, n]) => `${(POS_PLURAL[g] || g).toLowerCase()} (${fmt(n)})`))}.`]);
    qa.push(["How Many Huskers Have Played in MLB and the NBA?", `<b>${fmt(F.mlb.length)}</b> Huskers have played in the major leagues (<a href="#/checklist/mlb">MLB list</a>) and <b>${fmt(F.nba.length)}</b> in the NBA (<a href="#/checklist/nba">NBA list</a>).`
      + (F.nowMlb.length ? ` In ${F.otherSeason}: ${andList(F.nowMlb.map(plink))} in MLB` : "") + (F.nowNba.length ? `${F.nowMlb.length ? ";" : ` In ${F.otherSeason}:`} ${andList(F.nowNba.map(plink))} in the NBA` : "") + (F.nowMlb.length || F.nowNba.length ? "." : "")]);
    qa.push(["What Are the NFL Tier 1, Tier 2 and Tier 3 Lists?", CK_PAGES.slice(0, 3).map((p, k) => `<b>Tier ${k + 1}:</b> ${esc(p.blurb.replace(/^One autograph of every Husker who /, "every Husker who ").replace(/^./, (c) => c.toUpperCase()))}`).join("<br>")]);
    const hv = F.have(F.nfl);
    qa.push(["How Many of These Huskers' Autographs Do I Have?", `<b>${fmt(hv)}</b> of the ${fmt(F.nfl.length)} pro football Huskers (${Math.floor((hv / (F.nfl.length || 1)) * 100)}%), including <b>${fmt(F.have(F.t1))}</b> of the ${fmt(F.t1.length)} who played in NFL games.
      ${hv < F.nfl.length ? `Each list shows the ${fmt(F.nfl.length - hv)} I still need.` : "I have every one of them."}`]);
    return qa;
  }
  const qaHTML = (qa) => qa.map(([q, a]) => `<section class="faq-q"><h2>${esc(q)}</h2><p>${a}</p></section>`).join("");
  function prosPage() {
    setTitle("Nebraska Huskers in the NFL");
    prosLoad((F, teams) => {
      const card = (x, sub) => `<a class="pm" href="#/player/${x.slug}">${pmPh(pmScan(x, x.sport), x.slug)}<span class="pm-t"><b>${esc(x.name)}${hofMarks(x)}</b>${sub ? `<small>${sub}</small>` : ""}</span><span class="pm-go">→</span></a>`;
      const tile = (href, n, t) => `<a class="pros-tile" href="${href}"><b>${fmt(n)}</b><span>${t}</span></a>`;
      const qa = prosQA(F, teams);
      $("#app").innerHTML = `<div class="wrap pros c-husker">
        <div class="c-head"><div class="kick">Nebraska Cornhuskers</div><div class="c-title"><h1>Nebraska Huskers in the NFL</h1><div class="c-logos" id="c-logos"></div></div>
          <p>Every Nebraska Cornhusker who made it to pro football: the Huskers who played in NFL games, the ones who made a roster or practice squad, and the ones who were drafted,
          went to camp or played in another pro league, plus the Huskers who played professionally in MLB and the NBA. Each has a bio page, and the numbers here are counted from my lists, so they stay current.</p></div>
        <div class="pros-tiles">${tile("#/checklist", F.t1.length, "Played in NFL Games")}${tile("#/checklist/tier-2", F.t2.length, "Made an NFL Roster or Practice Squad")}
          ${tile("#/checklist/tier-3", F.t3.length, "Drafted, in Camp or in Other Pro Leagues")}${tile("#/checklist/mlb", F.mlb.length, "Played in MLB")}${tile("#/checklist/nba", F.nba.length, "Played in the NBA")}</div>
        ${(() => { if (!F.nowNfl.length) return "";
          const sub = (x) => esc([ii0(x).position, F.nflTeamsIn(x, F.season).map((t) => { const e = (t.eras || []).find((r) => F.season >= r[1] && F.season <= r[2]); return (e ? e[0] : t.name).split(" ").pop(); }).join(", "), F.seasonGames(x) ? `${F.seasonGames(x)} game${F.seasonGames(x) === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "));
          const list = (h, xs) => xs.length ? `<h2 class="more-h">${h} · ${fmt(xs.length)}</h2><div class="pm-list">${xs.map((x) => card(x, sub(x))).join("")}</div>` : "";
          return list(`Huskers in the NFL in ${F.season}`, F.nowNfl.slice().sort((x, y) => F.seasonGames(y) - F.seasonGames(x))); })()}
        ${F.draftClass.length ? `<h2 class="more-h">${F.draftYear} NFL Draft</h2><div class="pm-list">${F.draftClass.map((e) => card(e.x, pickTxt(e.d))).join("")}</div>` : ""}
        ${F.byGames.length ? `<h2 class="more-h">Most NFL Games by a Husker</h2><div class="pm-list">${F.byGames.slice(0, 10).map((x) => card(x, `${fmt(F.games(x))} games`)).join("")}</div>` : ""}
        ${F.proHof.length ? `<h2 class="more-h">Pro Football Hall of Fame</h2><div class="pm-list">${F.proHof.map((e) => card(e.x, `Inducted ${e.y}`)).join("")}</div>` : ""}
        <h2 class="more-h">Questions</h2><div class="faq">${qaHTML(qa.slice(0, 3))}</div><p class="pros-more"><a class="btn" href="#/husker-faq">More Questions and Answers →</a></p>
        <h2 class="more-h">Explore</h2><div class="pros-go">${CK_PAGES.map((p) => `<a href="#/checklist${p.path}"><b>${esc(p.label)}</b><span>${esc(p.blurb)}</span></a>`).join("")}
          <a href="#/nfl-huskers"><b>Husker Bios</b><span>A page for every Husker who made the pros, with careers, stats, timelines and autographs.</span></a>
          <a href="#/nfl-teams"><b>Huskers by NFL Team</b><span>Every Husker by the NFL franchise he was with.</span></a></div></div>`;
      drawLogos("husker-football");
    });
  }
  const ii0 = (x) => ((PLAYERS && PLAYERS.players) || []).find((p) => p.slug === x.slug) || {};
  // The FAQ's card column (Ian, 2026-12-22): one pro-uniform card per Husker in the NFL this season. These picks were checked by eye;
  // a player not listed gets their first pro autograph or card, leaving out draft and college sets, which often show the Husker uniform.
  const FAQ_CARDS = { "ty-robinson": "1D8z02cP_q63lu67_CUBPDe8WVr33-LAr", "trey-palmer": "1n95yKVi9TxKPSFBGfitpktVSJ8eRICtf", "cam-jurgens": "15aatX__7wI4bZor40rm8ub9kPIwQAr5K",
    "adrian-martinez": "1Z5zODNEB3ReKMJTbvYM_3KOjrVBVlhj0", "cam-taylor-britt": "19aSinNey9GOOReiY81KJtkXEVQNBBqX_", "samori-toure": "1NXmxbBzd5CBbBnW5vORrsiv4Xmchvd7q",
    "luke-mccaffrey": "1B2eY7RLc2_NYfs17GVp2BpvnMqeeDOxS", "maliek-collins": "11w0agUk0f3Cf3t6v7kDyLnCF5WLHICM6", "ameer-abdullah": "1xgAyIP6ZfHczg-ev1ul8z1wpfmO3wsHi" };
  const proCard = (x) => (FAQ_CARDS[x.slug] && byCid(FAQ_CARDS[x.slug])) || playerCards(x.name)
    .filter((c) => [2, 3, 9].includes(playerPhotoTier(c, x.name)) && !isPlainBack(c) && !multiPlayer(c, x.name) && !c.grade && !/draft|collegiate|senior bowl|\bsage\b|\bleaf\b|all-america|college|\bback\b/i.test(c.name))
    .sort((a, b) => playerPhotoTier(a, x.name) - playerPhotoTier(b, x.name) || b.year - a.year)[0];
  function faqPage() {
    setTitle("Husker Pros FAQ");
    prosLoad((F, teams) => mlbLoad((M) => {
      const picks = F.nowNfl.slice().sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ x, c: proCard(x) })).filter((e) => e.c);
      const column = picks.length ? `<aside class="faq-cards" aria-label="${F.season} NFL Huskers cards"><h2 class="more-h">${F.season} NFL Huskers</h2><div class="faq-col">${picks.map((e) => cardHTML(e.c, "", true).replace(/<div class="cap">[\s\S]*<\/div><\/div>$/, `<div class="cap"><b>${esc(e.x.name)}</b></div></div>`)).join("")}</div></aside>` : "";
      $("#app").innerHTML = `<div class="wrap pros c-husker faq-page"><a class="back" href="#/huskers-in-the-nfl">← Nebraska Huskers in the NFL</a>
        <div class="c-head"><div class="kick">Nebraska Huskers in the NFL</div><div class="c-title"><h1>Husker Pros FAQ</h1><div class="c-logos" id="c-logos"></div></div>
          <p>Common questions about Nebraska Cornhuskers in the NFL and other pro leagues. The answers are counted from this site's lists and player pages, so they update when the lists do.</p></div>
        <h2 class="more-h">Huskers in the NFL</h2><div class="faq">${qaHTML(prosQA(F, teams))}</div>
        <h2 class="more-h" id="mlb-faq">Huskers in MLB</h2><div class="faq">${qaHTML(mlbQA(M))}</div></div>`;
      // Questions on the left, the card column on the right (below the questions on a phone).
      const wrap = $(".faq-page"), main = document.createElement("div"); main.className = "faq-main";
      main.append(...[...wrap.children].filter((el) => el.matches(".more-h, .faq"))); wrap.append(main); main.insertAdjacentHTML("afterend", column);
      state.list = picks.map((e) => e.c);
      drawLogos("husker-football");
      if (/mlb/.test(location.search + location.hash)) document.getElementById("mlb-faq")?.scrollIntoView();
    }, true));
  }
  /* Husker Career Stats (#/husker-stats, Ian 2026-12-26; private until Ian says it is done, PRIV_PAGES): Nebraska-only totals for every player,
     added up in the browser from data/husker-research-stats.json (1952, 1958, 1962 on; bowls included), plus the record-book seasons
     in players.json for players the file lacks. A stat missing from a season was not recorded, so rates use only seasons with both parts. */
  const HS_CATS = [["rushing", "Rushing", "YDS"], ["passing", "Passing", "YDS"], ["receiving", "Receiving", "YDS"], ["totalOffense", "Total Offense", "YDS"],
    ["allPurpose", "All-Purpose", "YDS"], ["scoring", "Scoring", "TP"], ["defensive", "Defense", "TOT"], ["interceptions", "Interceptions", "INT"],
    ["kicking", "Kicking", "PTS"], ["punting", "Punting", "YDS"], ["puntReturns", "Punt Returns", "YDS"], ["kickReturns", "Kick Returns", "YDS"]];
  const HS_HEAD = { TOT: "TCKL", COMPLETIONS: "COMP" };
  // Spelled-out names for the leader cards, the minimum box and the column tooltips.
  const HS_LONG = { G: "Games", YDS: "Yards", CAR: "Carries", YPC: "Yards per Carry", TD: "Touchdowns", LONG: "Longest", GAIN: "Yards Gained", LOSS: "Yards Lost",
    ATT: "Attempts", COMPLETIONS: "Completions", INT: "Interceptions", PCT: "Percentage", YPA: "Yards per Attempt", RTG: "Passer Rating", REC: "Receptions",
    YPR: "Yards per Catch", PLAYS: "Plays", AVG: "Average", TP: "Points", PTS: "Points", TOT: "Tackles", NO: "Returns", FGM: "Field Goals", FGA: "Field Goal Tries", YPP: "Yards per Punt" };
  const HS_MAX = new Set(["LONG"]);
  // Rate columns: [top, bottom, multiplier]; passing rating is the NCAA formula.
  const HS_RATE = { passing: { PCT: ["COMPLETIONS", "ATT", 100], YPA: ["YDS", "ATT"], RTG: null }, rushing: { YPC: ["YDS", "CAR"] }, receiving: { YPR: ["YDS", "REC"] },
    totalOffense: { AVG: ["YDS", "PLAYS"] }, interceptions: { AVG: ["YDS", "INT"] }, kickReturns: { AVG: ["YDS", "NO"] }, puntReturns: { AVG: ["YDS", "NO"] },
    punting: { YPP: ["YDS", "NO"] }, kicking: { PCT: ["FGM", "FGA", 100] } };
  let HS_P = null;
  const hsData = () => (HS_P = HS_P || Promise.all([fetch("data/husker-research-stats.json").then((r) => { if (!r.ok) throw 0; return r.json(); }),
    fetch("data/players.json").then((r) => r.json()), new Promise((ok) => loadPositions(ok))]).then(([R, D]) => {
    const onSite = new Map((D.players || []).filter((p) => p.sport === "football").map((p) => [p.slug, p]));
    // A player the file lists under another name shows under the site's one ("playerAliases": James Sims is Jay Sims).
    const other = new Map(Object.entries((DATA && DATA.site.playerAliases) || {}).flatMap(([name, l]) => [].concat(l).map((o) => [norm(o), name])));
    const rows = Object.entries(R.players).map(([slug, p]) => { const n = other.get(norm(p.name)); return { slug: n ? pslug(n) : slug, name: n || p.name, college: p.college }; });
    onSite.forEach((p, slug) => { if (!rows.some((x) => x.slug === slug) && p.college && p.collegeSource === "recordbook") rows.push({ slug, name: p.name, college: p.college }); });
    rows.forEach((x) => { x.page = onSite.has(x.slug); x.pos = posOf(x.name, "football").filter((g) => g !== "CO"); });
    return { rows, columns: R.columns, years: [...new Set(rows.flatMap((x) => Object.keys(x.college)))].map(Number).sort((a, b) => a - b) };
  }).catch((e) => { HS_P = null; throw e; }));
  function hsTotals(D, cat, from, to) {
    const rate = HS_RATE[cat] || {}, stats = (D.columns[cat] || {}).stats || [], out = [];
    const n = (v) => { const q = parseFloat(String(v).replace(/,/g, "")); return isNaN(q) ? null : q; };
    for (const x of D.rows) {
      const t = {}, seasons = [], part = {}; let G = 0;
      for (const [y, c] of Object.entries(x.college)) {
        if (+y < from || +y > to || !c[cat]) continue;
        const s = c[cat]; seasons.push(+y); G += n((c.games || {}).G) || 0;
        stats.forEach((k) => { if (k in rate) return; const v = n(s[k]); if (v === null) return; t[k] = k in t ? (HS_MAX.has(k) ? Math.max(t[k], v) : t[k] + v) : v; });
        Object.entries(rate).forEach(([k, d]) => {
          const need = d ? d.slice(0, 2) : ["ATT", "COMPLETIONS", "YDS", "TD", "INT"];
          if (need.every((q) => n(s[q]) !== null)) { const p = (part[k] = part[k] || {}); need.forEach((q) => (p[q] = (p[q] || 0) + n(s[q]))); }
        });
      }
      if (!seasons.length) continue;
      Object.entries(rate).forEach(([k, d]) => { const p = part[k]; if (!p) return;
        if (d) { if (p[d[1]]) t[k] = (p[d[0]] / p[d[1]]) * (d[2] || 1); }
        else if (p.ATT) t[k] = (8.4 * p.YDS + 330 * p.TD + 100 * p.COMPLETIONS - 200 * p.INT) / p.ATT; });
      if (!Object.values(t).some((v) => v)) continue;
      if (G) t.G = G;
      out.push({ x, t, a: Math.min(...seasons), b: Math.max(...seasons) });
    }
    return out;
  }
  const hsState = { cat: "rushing", pos: "", from: 0, to: 0, q: "", sort: "", asc: false, min: 0, n: 100 };
  function statsHubPage() {
    setTitle("Husker Career Stats"); setNav("husker-stats");
    if (!$("#hs")) $("#app").innerHTML = `<p class="loading">Loading…</p>`;
    hsData().then(hsDraw).catch(() => ($("#app").innerHTML = `<p class="empty">This page isn't available yet.</p>`));
  }
  function hsDraw(D) {
    if (!/^#\/husker-stats/.test(location.hash) && !/husker-stats/.test(location.pathname)) return;
    const S = hsState, lo = D.years[0], hi = D.years[D.years.length - 1];
    S.from = S.from || lo; S.to = S.to || hi;
    const opt = (v, t, cur) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${t}</option>`;
    const POSL = { QB: "Quarterback", "WR/TE": "Receiver / Tight End", "RB/FB": "Running Back", OL: "Offensive Line", DL: "Defensive Line", LB: "Linebacker", DB: "Defensive Back", "K/P/LS": "Kicker / Punter / Snapper" };
    $("#app").innerHTML = `<div class="wrap hs c-husker" id="hs">
      <div class="c-head"><div class="kick">Nebraska Cornhuskers</div><div class="c-title"><h1>Husker Career Stats</h1></div>
        <p>Career totals at Nebraska, bowl games included.</p>
        <p class="hs-src">Covers 1952, 1958 and 1962–${hi}, plus a few earlier record-book seasons. Not a complete all-time record.</p></div>
      <div class="chips hs-cats" role="group" aria-label="Category">${HS_CATS.map(([k, t]) => `<button type="button" class="chip" data-cat="${k}" aria-pressed="${k === S.cat}">${t}</button>`).join("")}</div>
      <div class="hs-f">
        <label>Position<select id="hs-pos">${opt("", "All Positions", S.pos)}${Object.entries(POSL).map(([k, t]) => opt(k, t, S.pos)).join("")}</select></label>
        <label>From<select id="hs-from">${D.years.map((y) => opt(y, y, S.from)).join("")}</select></label>
        <label>To<select id="hs-to">${D.years.map((y) => opt(y, y, S.to)).join("")}</select></label>
        <label><span id="hs-minl">Minimum</span><input id="hs-min" type="number" min="0" inputmode="numeric" value="${S.min || ""}" placeholder="0"></label>
        <label>Player<input id="hs-q" type="search" value="${esc(S.q)}" placeholder="Search name"></label>
      </div>
      <ol class="hs-top" id="hs-top"></ol>
      <p class="hs-n" id="hs-n"></p>
      <div class="hs-wrap"><table class="hs-t" id="hs-t"></table></div>
      <p class="pros-more"><button type="button" class="btn" id="hs-more">Show More</button></p></div>`;
    const table = () => {
      const [, , main] = HS_CATS.find((c) => c[0] === S.cat), rate = HS_RATE[S.cat] || {};
      const cols = ["G", ...((D.columns[S.cat] || {}).stats || [])], key = S.sort || main;
      // The minimum applies to the sorted column; a rate column uses its attempts instead, so one carry can't lead.
      const minKey = key in rate ? (rate[key] ? rate[key][1] : "ATT") : key;
      let rows = hsTotals(D, S.cat, Math.min(S.from, S.to), Math.max(S.from, S.to));
      rows = rows.filter((r) => (!S.pos || r.x.pos.includes(S.pos)) && (!S.min || (r.t[minKey] || 0) >= S.min));
      const val = (r) => (key === "name" ? r.x.name : key === "years" ? r.a : r.t[key]);
      rows.sort((p, q) => { const a = val(p), b = val(q); if (a === undefined || b === undefined) return (a === undefined) - (b === undefined);
        const d = typeof a === "string" ? a.localeCompare(b) : a - b; return (S.asc ? d : -d) || p.x.name.localeCompare(q.x.name); });
      rows.forEach((r, i) => (r.rank = i + 1));   // rank within the filters; the name search only narrows what is shown
      const shown = S.q ? rows.filter((r) => norm(r.x.name).includes(norm(S.q))) : rows;
      const fmtv = (k, v) => (v === undefined ? "–" : k in rate ? v.toFixed(1) + (k === "PCT" ? "%" : "") : (Math.round(v * 10) / 10).toLocaleString("en-US"));
      const th = (k, t) => `<th scope="col"${key === k ? ' class="on"' : ""} aria-sort="${key === k ? (S.asc ? "ascending" : "descending") : "none"}"><button type="button" data-sort="${k}"${HS_LONG[k] ? ` title="${HS_LONG[k]}"` : ""}>${t}${key === k ? (S.asc ? " ▲" : " ▼") : ""}</button></th>`;
      // On a phone the sorted column comes right after the name, so it shows without sliding the table.
      const all = ["years", ...cols], order = matchMedia("(max-width:600px)").matches && cols.includes(key) ? [key, ...all.filter((k) => k !== key)] : all;
      const head = (k) => th(k, k === "years" ? "Years" : HS_HEAD[k] || k);
      const cell = (r, k) => (k === "years" ? `<td${k === key ? ' class="on"' : ""}>${r.a}${r.b > r.a ? "–" + String(r.b).slice(2) : ""}</td>` : `<td${k === key ? ' class="on"' : ""}>${fmtv(k, r.t[k])}</td>`);
      $("#hs-t").innerHTML = `<thead><tr><th scope="col">#</th>${th("name", "Player")}${order.map(head).join("")}</tr></thead>
        <tbody>${shown.slice(0, S.n).map((r) => `<tr><td>${r.rank}</td><th scope="row">${r.x.page ? `<a href="#/player/${esc(r.x.slug)}">${esc(r.x.name)}</a>` : esc(r.x.name)}</th>
          ${order.map((k) => cell(r, k)).join("")}</tr>`).join("")}</tbody>`;
      // Leader cards: the top three of the sorted stat, only when it runs from most to least.
      const name = (r) => (r.x.page ? `<a href="#/player/${esc(r.x.slug)}">${esc(r.x.name)}</a>` : esc(r.x.name));
      const yrs = (r) => r.a + (r.b > r.a ? "–" + String(r.b).slice(2) : "");
      const top = !S.asc && !S.q && key !== "name" && key !== "years" ? rows.filter((r) => r.t[key] !== undefined).slice(0, 3) : [];
      $("#hs-top").hidden = top.length < 3;
      $("#hs-top").innerHTML = top.map((r) => `<li><span class="hs-rk">${r.rank}</span><span class="hs-who"><strong>${name(r)}</strong><small>${yrs(r)}</small></span>
        <span class="hs-big"><b>${fmtv(key, r.t[key])}</b><small>${HS_LONG[key] || HS_HEAD[key] || key}</small></span></li>`).join("");
      $("#hs-n").textContent = `${shown.length.toLocaleString("en-US")} players` + (S.pos ? ". Positions are known only for players with a page here." : "");
      $("#hs-minl").textContent = "Minimum " + (HS_LONG[minKey] || minKey);
      $("#hs-more").hidden = shown.length <= S.n;
    };
    const reset = () => { S.n = 100; table(); };
    $("#hs").addEventListener("click", (e) => {
      const c = e.target.closest("[data-cat]"), s = e.target.closest("[data-sort]");
      if (c) { Object.assign(S, { cat: c.dataset.cat, sort: "", asc: false, min: 0 }); $("#hs-min").value = ""; document.querySelectorAll("#hs [data-cat]").forEach((b) => b.setAttribute("aria-pressed", b === c)); reset(); }
      else if (s) { const k = s.dataset.sort, cur = S.sort || HS_CATS.find((q) => q[0] === S.cat)[2]; S.asc = k === cur ? !S.asc : k === "name" || k === "years"; S.sort = k; reset(); }
      else if (e.target.id === "hs-more") { S.n += 200; table(); }
    });
    $("#hs-pos").addEventListener("change", (e) => { S.pos = e.target.value; reset(); });
    $("#hs-from").addEventListener("change", (e) => { S.from = +e.target.value; reset(); });
    $("#hs-to").addEventListener("change", (e) => { S.to = +e.target.value; reset(); });
    $("#hs-min").addEventListener("input", (e) => { S.min = +e.target.value || 0; reset(); });
    $("#hs-q").addEventListener("input", (e) => { S.q = e.target.value; reset(); });
    table();
  }
  /* Nebraska Huskers in MLB (#/huskers-in-mlb, Ian 2026-12-18): the baseball twin of the NFL page, private until Ian says it is done (PRIV_PAGES).
     Everything is counted at runtime from the MLB list and players.json (Wikipedia's MLB debut, statistics, teams and awards lines).
     MLB stints come from Ian's checklist "MLB Teams" column first (sheetTeams), else Wikipedia's Teams lines for major-league clubs.
     The League Level filter has Minor Leagues ready for a future list (MINOR_LIST, add it to SPORT_LISTS when it exists); until then it says Coming Soon. */
  const MINOR_LIST = "baseball-minors";
  const MLB_FRANCHISE = { "Montreal Expos": "Washington Nationals", "Cleveland Indians": "Cleveland Guardians", "Florida Marlins": "Miami Marlins", "Tampa Bay Devil Rays": "Tampa Bay Rays",
    "Anaheim Angels": "Los Angeles Angels", "California Angels": "Los Angeles Angels", "Oakland Athletics": "Athletics", "Kansas City Athletics": "Athletics", "Philadelphia Athletics": "Athletics",
    "Houston Colt .45s": "Houston Astros", "Seattle Pilots": "Milwaukee Brewers", "St. Louis Browns": "Baltimore Orioles", "Brooklyn Dodgers": "Los Angeles Dodgers",
    "New York Giants": "San Francisco Giants", "Boston Braves": "Atlanta Braves", "Milwaukee Braves": "Atlanta Braves", "Los Angeles Angels of Anaheim": "Los Angeles Angels" };
  const MLB_CLUBS = new Set(["Arizona Diamondbacks", "Atlanta Braves", "Baltimore Orioles", "Boston Red Sox", "Chicago Cubs", "Chicago White Sox", "Cincinnati Reds", "Cleveland Guardians",
    "Colorado Rockies", "Detroit Tigers", "Houston Astros", "Kansas City Royals", "Los Angeles Angels", "Los Angeles Dodgers", "Miami Marlins", "Milwaukee Brewers", "Minnesota Twins",
    "New York Mets", "New York Yankees", "Athletics", "Philadelphia Phillies", "Pittsburgh Pirates", "San Diego Padres", "San Francisco Giants", "Seattle Mariners", "St. Louis Cardinals",
    "Tampa Bay Rays", "Texas Rangers", "Toronto Blue Jays", "Washington Nationals", "Washington Senators", ...Object.keys(MLB_FRANCHISE)]);
  const BB_POS = { C: "Catcher", "1B": "First baseman", "2B": "Second baseman", "3B": "Third baseman", SS: "Shortstop", OF: "Outfielder", P: "Pitcher", CO: "Coach" };
  const POS_PLURAL_BB = { C: "Catchers", "1B": "First Basemen", "2B": "Second Basemen", "3B": "Third Basemen", SS: "Shortstops", OF: "Outfielders", P: "Pitchers" };
  function mlbFacts() {
    const all = allPlayers(), on = (l) => all.filter((x) => x.listSlug === l), mlb = on("baseball-mlb"), minors = on(MINOR_LIST), cy = new Date().getFullYear();
    const sec = (x) => (ii0(x).wiki || {}).sections || {};
    const row1 = (x, key) => { const r = (sec(x)[key] || [])[0]; return r ? r.join(" ") : ""; };
    const stat = (x, k) => { for (const [key, rows] of Object.entries(sec(x))) if (/^MLB statistics/.test(key)) { const r = rows.find((q) => q[0] === k); if (r) return r[1]; } return ""; };
    const num = (v) => { const n = parseFloat(String(v).replace(/,/g, "")); return isNaN(n) ? 0 : n; };
    const stints = (x) => {
      const sheet = x.chkTeams ? sheetTeams(x.chkTeams, (SPORTLOGOS || {}).teams).map((t) => ({ club: t.full, yrs: t.yrs })) : [];
      if (sheet.length) return sheet;
      return (sec(x).Teams || []).map((r) => String(r[0] || "")).map((e) => { const m = e.match(/^(.*?)\s*\(([^)]*)\)/); return m ? { club: m[1].trim(), yrs: m[2] } : null; })
        .filter((t) => t && MLB_CLUBS.has(t.club));
    };
    const ST = new Map(mlb.map((x) => [x.slug, stints(x)]));
    const yearsOf = (x) => (ST.get(x.slug) || []).flatMap((t) => stintYears(t.yrs));
    const season = Math.min(cy, Math.max(0, ...mlb.flatMap(yearsOf)));
    const clubsIn = (x, y) => (ST.get(x.slug) || []).filter((t) => stintYears(t.yrs).includes(y)).map((t) => t.club);
    const when = (s) => { const m = s.match(/^([A-Z][a-z]+ \d{1,2}, (\d{4})),?\s*(?:for the (.*))?$/); return m ? { date: m[1], y: +m[2], t: +new Date(m[1]) || 0, club: m[3] || "" } : null; };
    const debut = (x) => when(row1(x, "MLB debut")), last = (x) => when(row1(x, "Last MLB appearance"));
    const debuts = mlb.map((x) => ({ x, d: debut(x) })).filter((e) => e.d).sort((a, b) => a.d.t - b.d.t);
    const lead = (k) => mlb.map((x) => ({ x, n: num(stat(x, k)), v: stat(x, k) })).filter((e) => e.n > 0).sort((a, b) => b.n - a.n || a.x.name.localeCompare(b.x.name));
    const wins = mlb.map((x) => { const m = stat(x, "Win–loss record").match(/(\d+)\s*[–-]\s*(\d+)/); return m ? { x, n: +m[1], v: m[1] + "–" + m[2] } : null; })
      .filter((e) => e && e.n > 0).sort((a, b) => b.n - a.n || a.x.name.localeCompare(b.x.name));
    const awards = (x) => (sec(x)["Career highlights and awards"] || []).map((r) => String(r[0] || ""));
    const award = (re) => mlb.map((x) => { const a = awards(x).find((l) => re.test(l)); return a ? { x, yrs: (a.match(/\(([^)]*)\)/) || [])[1] || "", n: +(a.match(/^(\d+)×/) || [0, 1])[1] } : null; })
      .filter(Boolean).sort((a, b) => b.n - a.n || String(a.yrs).localeCompare(String(b.yrs)));
    const clubCount = new Map(); mlb.forEach((x) => new Set((ST.get(x.slug) || []).map((t) => MLB_FRANCHISE[t.club] || t.club)).forEach((c) => clubCount.set(c, (clubCount.get(c) || 0) + 1)));
    const posCount = new Map(); mlb.forEach((x) => posOf(x.name, "baseball").filter((g) => g !== "CO").forEach((g) => posCount.set(g, (posCount.get(g) || 0) + 1)));
    const span = debuts.map((e) => { const l = last(e.x); const end = l ? l.y : yearsOf(e.x).includes(cy) || /present/.test(JSON.stringify(ST.get(e.x.slug))) ? cy : 0; return end ? { x: e.x, n: end - e.d.y + 1, a: e.d.y, b: end } : null; })
      .filter(Boolean).sort((a, b) => b.n - a.n || a.a - b.a);
    return { all, mlb, minors, season, clubsIn, now: mlb.filter((x) => clubsIn(x, season).length), debuts, hr: lead("Home runs"), so: lead("Strikeouts"), wins, span,
      allStar: award(/^(\d+× )?All-Star/), ws: award(/^(\d+× )?World Series champion/), roy: award(/Rookie of the Year/), gg: award(/^(\d+× )?Gold Glove/),
      clubs: [...clubCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), positions: [...posCount].sort((a, b) => b[1] - a[1]),
      have: (l) => l.filter((x) => x.have).length, posTxt: (x) => posOf(x.name, "baseball").filter((g) => g !== "CO").map((g) => BB_POS[g] || g).join(", ") };
  }
  function mlbLoad(then, quiet) {
    if (!quiet) setNav("huskers-in-mlb");
    loadHub(() => Promise.all([sportLogosData(), new Promise((ok) => loadPositions(ok))]).then(() => then(mlbFacts())), false);
  }
  function mlbQA(M) {
    const qa = [], yr = (e) => (e.yrs ? ` (${esc(e.yrs)})` : "");
    qa.push(["How Many Nebraska Huskers Have Played in MLB?", `<b>${fmt(M.mlb.length)}</b> Nebraska Cornhuskers have played in the major leagues. The <a href="#/checklist/mlb">MLB list</a> names every one, and each has a bio page.`]);
    if (M.now.length) qa.push(["Which Huskers Are in MLB Right Now?", `<b>${fmt(M.now.length)}</b> Huskers were with a major-league club in the ${M.season} season: ${andList(M.now.slice().sort((a, b) => a.name.localeCompare(b.name)).map((x) => `${plink(x)} (${esc(M.clubsIn(x, M.season).join(", "))})`))}.`]);
    if (M.debuts.length) { const f = M.debuts[0], n = M.debuts[M.debuts.length - 1];
      qa.push(["Who Was the First Husker to Play in MLB?", `${plink(f.x)}, who debuted on ${esc(f.d.date)}${f.d.club ? ` for the ${esc(f.d.club)}` : ""}. The most recent Husker to debut is ${plink(n.x)}, on ${esc(n.d.date)}${n.d.club ? ` for the ${esc(n.d.club)}` : ""}.`]); }
    if (M.hr.length) { const t = M.hr.slice(0, 4); qa.push(["Which Husker Has Hit the Most MLB Home Runs?", `${plink(t[0].x)}, with <b>${fmt(t[0].n)}</b>. Next come ${andList(t.slice(1).map((e) => `${plink(e.x)} (${fmt(e.n)})`))}.`]); }
    if (M.wins.length) { const t = M.wins.slice(0, 4); qa.push(["Which Husker Pitcher Has the Most MLB Wins?", `${plink(t[0].x)}, with <b>${fmt(t[0].n)}</b> wins (${t[0].v}). Next come ${andList(t.slice(1).map((e) => `${plink(e.x)} (${fmt(e.n)})`))}.`
      + (M.so.length ? ` The strikeout leader is ${plink(M.so[0].x)}, with <b>${fmt(M.so[0].n)}</b>.` : "")]); }
    if (M.allStar.length) qa.push(["Which Huskers Have Been MLB All-Stars?", `<b>${M.allStar.length}</b> Huskers: ${andList(M.allStar.map((e) => `${plink(e.x)}${yr(e)}`))}.`]);
    if (M.ws.length) qa.push(["Which Huskers Have Won the World Series?", `<b>${M.ws.length}</b> Huskers: ${andList(M.ws.map((e) => `${plink(e.x)}${yr(e)}`))}.`
      + (M.gg.length ? ` ${andList(M.gg.map((e) => plink(e.x)))} won Gold Glove Awards${M.roy.length ? `, and ${andList(M.roy.map((e) => `${plink(e.x)}${yr(e)}`))} ${M.roy.length === 1 ? "was" : "were"} Rookie of the Year` : ""}.` : "")]);
    if (M.clubs.length) { const t = M.clubs.slice(0, 4); qa.push(["Which MLB Team Has Had the Most Huskers?", `The ${esc(t[0][0])}, with <b>${fmt(t[0][1])}</b> Huskers, counting the team's past names. Next are the ${andList(t.slice(1).map(([c, n]) => `${esc(c)} (${fmt(n)})`))}.`]); }
    if (M.positions.length) qa.push(["Which Position Has Sent the Most Huskers to MLB?", `${POS_PLURAL_BB[M.positions[0][0]] || M.positions[0][0]}: <b>${fmt(M.positions[0][1])}</b>. Then ${andList(M.positions.slice(1, 4).map(([g, n]) => `${(POS_PLURAL_BB[g] || g).toLowerCase()} (${fmt(n)})`))}.`]);
    if (M.span.length) qa.push(["Which Husker Had the Longest MLB Career?", `${plink(M.span[0].x)}: <b>${M.span[0].n}</b> seasons, ${M.span[0].a}–${M.span[0].b}.`]);
    qa.push(["What About Huskers in the Minor Leagues?", M.minors.length ? `<b>${fmt(M.minors.length)}</b> more Huskers played in the minor leagues without reaching MLB. Pick Minor Leagues on the <a href="#/huskers-in-mlb/minors">Huskers in MLB</a> page to see them.`
      : `A list of the Huskers who played in the minor leagues without reaching MLB is coming. For now, the major leaguers' minor-league years are on their bio pages.`]);
    qa.push(["How Many of These Huskers' Autographs Do I Have?", `<b>${fmt(M.have(M.mlb))}</b> of the ${fmt(M.mlb.length)} Huskers who played in MLB (${Math.floor((M.have(M.mlb) / (M.mlb.length || 1)) * 100)}%). ${M.have(M.mlb) < M.mlb.length ? `The <a href="#/checklist/mlb">MLB list</a> shows the ${fmt(M.mlb.length - M.have(M.mlb))} I still need.` : `That's every one of them; the <a href="#/checklist/mlb">MLB list</a> names them all.`}`]);
    return qa;
  }
  function mlbPage(level) {
    const minor = level === "minors";
    setTitle(minor ? "Nebraska Huskers in the Minor Leagues" : "Nebraska Huskers in MLB");
    mlbLoad((M) => {
      const card = (x, sub) => `<a class="pm" href="#/player/${x.slug}">${pmPh(pmScan(x, x.sport), x.slug)}<span class="pm-t"><b>${esc(x.name)}${hofMarks(x)}</b>${sub ? `<small>${sub}</small>` : ""}</span><span class="pm-go">→</span></a>`;
      const tile = (href, n, t) => href ? `<a class="pros-tile" href="${href}"><b>${fmt(n)}</b><span>${t}</span></a>` : `<div class="pros-tile"><b>${fmt(n)}</b><span>${t}</span></div>`;
      const sect = (h, rows, sub) => rows.length ? `<h2 class="more-h">${h}</h2><div class="pm-list">${rows.map((e) => card(e.x || e, sub(e))).join("")}</div>` : "";
      const qa = mlbQA(M);
      const levels = `<div class="chips pros-lvl" role="group" aria-label="League Level">${[["", "Major Leagues", M.mlb.length], ["minors", "Minor Leagues", M.minors.length]]
        .map(([k, t, n]) => `<a class="chip" href="#/huskers-in-mlb${k ? "/" + k : ""}" aria-pressed="${(k === "minors") === minor}">${t} <small>${n ? fmt(n) : "Coming Soon"}</small></a>`).join("")}</div>`;
      const body = minor
        ? (M.minors.length ? `<div class="pros-tiles">${tile("", M.minors.length, "Played in the Minor Leagues")}${tile("", M.have(M.minors), "Autographs I Have")}</div>
            ${sect(`Huskers in the Minor Leagues · ${fmt(M.minors.length)}`, M.minors.slice().sort((a, b) => a.name.localeCompare(b.name)), (x) => esc(M.posTxt(x)))}`
          : `<div class="pros-soon"><b>Coming Soon</b><p>A list of every Husker who played in the minor leagues without reaching MLB is being built. Until then, the
              ${fmt(M.mlb.length)} major leaguers' minor-league years are on their bio pages, and the <a href="#/huskers-in-mlb">Major Leagues</a> view has all of them.</p></div>`)
        : `<div class="pros-tiles">${tile("#/checklist/mlb", M.mlb.length, "Played in MLB")}${M.now.length ? tile("", M.now.length, `In MLB in ${M.season}`) : ""}
            ${M.allStar.length ? tile("", M.allStar.length, "All-Stars") : ""}${M.ws.length ? tile("", M.ws.length, "World Series Champions") : ""}${tile("#/checklist/mlb", M.have(M.mlb), "Autographs I Have")}</div>
          ${sect(`Huskers in MLB in ${M.season} · ${fmt(M.now.length)}`, M.now, (x) => esc([M.posTxt(x), M.clubsIn(x, M.season).map((c) => c.replace(/^(?:\S+ )+(?=(?:Red Sox|White Sox|Blue Jays)$)|^(?:\S+ )+(?=\S+$)/, "")).join(", ")].filter(Boolean).join(" · ")))}
          ${sect("Most Recent MLB Debuts", M.debuts.slice(-5).reverse(), (e) => `Debuted ${esc(e.d.date)}`)}
          ${sect("Most MLB Home Runs by a Husker", M.hr.slice(0, 10), (e) => `${fmt(e.n)} home runs`)}
          ${sect("Most MLB Wins by a Husker", M.wins.slice(0, 10), (e) => `${fmt(e.n)} wins · ${e.v}`)}
          ${sect("MLB All-Stars", M.allStar, (e) => `${e.n > 1 ? e.n + "× " : ""}All-Star${e.yrs ? " · " + esc(e.yrs) : ""}`)}
          ${sect("World Series Champions", M.ws, (e) => `Won ${esc(e.yrs)}`)}
          <h2 class="more-h">Questions</h2><div class="faq">${qaHTML(qa.slice(0, 3))}</div><p class="pros-more"><a class="btn" href="#/husker-faq?mlb">More Questions and Answers →</a></p>`;
      $("#app").innerHTML = `<div class="wrap pros c-husker">
        <div class="c-head"><div class="kick">Nebraska Cornhuskers</div><div class="c-title"><h1>${minor ? "Nebraska Huskers in the Minor Leagues" : "Nebraska Huskers in MLB"}</h1><div class="c-logos" id="c-logos"></div></div>
          <p>Every Nebraska Cornhusker who made it to Major League Baseball, with the ones playing now, the home run and pitching leaders, the All-Stars and the World Series champions.
          Each has a bio page with his career, stats and autographs, and the numbers here are counted from my lists, so they stay current.</p></div>
        ${levels}${body}
        <h2 class="more-h">Explore</h2><div class="pros-go"><a href="#/checklist/mlb"><b>MLB Huskers Autograph List</b><span>One autograph of every Husker who played in the major leagues.</span></a>
          <a href="#/nfl-huskers"><b>Husker Bios</b><span>A page for every Husker who made the pros, with careers, stats, timelines and autographs.</span></a>
          <a href="#/huskers-in-the-nfl"><b>Nebraska Huskers in the NFL</b><span>The Huskers in pro football: who is playing now, the draft, games leaders and the Hall of Fame.</span></a></div></div>`;
      drawLogos("husker-football");
    });
  }
  function hub() {
    setNav("nfl-huskers"); setTitle("Husker Bios");
    // Phones have no filter buttons (Ian, 2026-12-07), so they start on Everyone and the search box looks at every bio.
    if (matchMedia("(max-width:860px)").matches) HUB.show = "all";
    loadHub(() => {
      // Every bio: NFL Tier 1, 2 and 3, MLB, NBA, and the Huskers I've made custom cards of (config cardPlayers).
      const wiki = new Set(((PLAYERS && PLAYERS.players) || []).filter((p) => p.wiki).map((p) => p.slug)), sigs = DATA.site.signatures || {};
      const GROUP = { "nfl-tier-1-huskers": "nfl", "nfl-tier-2-huskers": "pro", "pro-football-huskers": "pro", "baseball-mlb": "mlb", "basketball-nba": "nba", "college-huskers": "college" };
      // Huskers only (Ian, 2026-12-06): people whose custom-card pages sit outside Nebraska football (Brewer Hicklen, Jermaine Dye) stay off this list; their own pages still work.
      const all = allPlayers().filter((p) => !(p.card && p.sport !== "football")).map((p) => ({ ...p, page: wiki.has(p.slug), group: GROUP[p.listSlug] || "more", sig: !!sigs[p.slug], coach: !!p.card && /coach/i.test(p.position || "") }));
      const have = all.filter((p) => p.have).length, nsig = all.filter((p) => p.sig).length;
      $("#app").innerHTML = `<div class="wrap hub c-husker">
        <div class="c-head"><div class="kick">Nebraska Cornhuskers</div><div class="c-title"><h1>Husker Bios</h1><div class="c-logos" id="c-logos"></div></div>
          <p>A page for every Nebraska Cornhusker who made the pros, every college Husker I'm tracking, plus a few more I've made custom cards of. Each one tells his story: his Nebraska and pro careers, stats, Hall of Fame honors, a career timeline, my own write-ups from custom cards, and the cards and autographs I have of him.</p>
          <div class="hub-stats"><span><b>${fmt(all.length)}</b> bios</span><span><b>${fmt(nsig)}</b> neon signatures</span></div></div>
        <div class="tools">
          <div class="chips" role="group" aria-label="Show">${HUB_CHIPS.map(([k, t]) => `<button type="button" class="chip" data-show="${k}" aria-pressed="${HUB.show === k}">${t}</button>`).join("")}</div>
          <div class="tools-r"><label class="sr" for="hub-q">Find a player</label><input id="hub-q" class="ck-q" type="search" placeholder="Find a player" value="${esc(HUB.q)}">
            <label class="sr" for="hub-pos">Position</label><select id="hub-pos" hidden></select>
            <label class="sr" for="hub-sort">Sort</label><select id="hub-sort">${[["scans", "With autographs first"], ["new", "Newest first"], ["old", "Oldest first"], ["most", "Most NFL games"], ["fewest", "Fewest NFL games"], ["az", "A–Z"]].map(([k, t]) => `<option value="${k}"${HUB.sort === k ? " selected" : ""}>${t}</option>`).join("")}</select>
            <span class="count" id="hub-count"></span></div>
        </div>
        <ol class="hub-list" id="hub-list"></ol><div class="sentinel" id="hub-more"></div><p class="c-logo-cr" id="c-logo-cr"></p></div>`;
      drawLogos("husker-football");
      const apply = () => {
        let q = HUB.q; HUB.fixed = null;
        const shownBy = HUB_SETS[HUB.show] || HUB_SETS.all;
        let hits = (qq) => all.filter((p) => shownBy(p) && (!qq || playerMatch(p.name, qq)));
        // Position menu (Ian, 2026-12-12): the groups of the players this button shows, counted before any search or position pick.
        const counts = new Map(); if (POS) all.filter(shownBy).forEach((p) => posOf(p.name, p.sport).forEach((g) => { const k = p.sport + "|" + g; counts.set(k, (counts.get(k) || 0) + 1); }));
        if (HUB.pos && !counts.has(HUB.pos)) HUB.pos = "";
        if (POS) { $("#hub-pos").innerHTML = posOptions(counts, HUB.pos); $("#hub-pos").hidden = !counts.size; }
        const atPos = (p) => !HUB.pos || posOf(p.name, p.sport).some((g) => p.sport + "|" + g === HUB.pos);
        const hits0 = hits; hits = (qq) => hits0(qq).filter(atPos);
        HUB.rows = hits(q);
        if (q && !HUB.rows.length) { const f = fixPlayerQuery(q, all.map((p) => p.name), (f) => hits(f).length > 0); if (f) { HUB.fixed = f; HUB.rows = hits(f); } }
        // The checklist is newest first; "with autographs first" keeps that order within each group.
        const scanned = (p) => (p.have && bestScan(p.name, p.sport) ? 0 : 1), yr = (p) => parseInt(p.year) || 0;
        // Games like "1*" count as 1; players with no games listed go last either way.
        const gm = (p) => { const n = parseInt(p.games); return isNaN(n) ? null : n; };
        const byGames = (dir) => (a, b) => (gm(a) === null) - (gm(b) === null) || dir * ((gm(a) || 0) - (gm(b) || 0));
        const by = { scans: (a, b) => scanned(a) - scanned(b), new: (a, b) => yr(b) - yr(a), old: (a, b) => yr(a) - yr(b), most: byGames(-1), fewest: byGames(1), az: (a, b) => a.name.localeCompare(b.name) }[HUB.sort];
        HUB.rows = HUB.rows.map((p, i) => [p, i]).sort((a, b) => by(a[0], b[0]) || a[1] - b[1]).map(([p]) => p);
        HUB.shown = 0; $("#hub-list").innerHTML = HUB.rows.length ? (HUB.fixed ? `<li class="fixnote">No one matched “${esc(HUB.q)}”, so these are results for <b>${esc(HUB.fixed)}</b>.</li>` : "") : `<li class="empty">Nobody matches.</li>`;
        $("#hub-count").textContent = `${fmt(HUB.rows.length)} player${HUB.rows.length === 1 ? "" : "s"}`; hubMore();
      };
      $(".hub .chips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (!b) return; HUB.show = b.dataset.show; document.querySelectorAll(".hub .chip").forEach((x) => x.setAttribute("aria-pressed", x === b)); apply(); });
      $("#hub-q").addEventListener("input", (e) => { HUB.q = e.target.value.trim(); apply(); });
      $("#hub-sort").addEventListener("change", (e) => { HUB.sort = e.target.value; apply(); });
      $("#hub-pos").addEventListener("change", (e) => { HUB.pos = e.target.value; apply(); });
      apply(); hubIO.observe($("#hub-more"));
      loadPositions(() => { if ($("#hub-pos") && !$("#hub-pos").dataset.done) { $("#hub-pos").dataset.done = "1"; apply(); } });
      // The player file is only for nickname matching in the search box (and the next page): load it now that the list is showing.
      if (!PLAYERS) fetch("data/players.json").then((r) => (r.ok ? r.json() : null)).then((d) => { if (!d || PLAYERS) return; PLAYERS = withCardBios(d); ALIAS_CACHE.clear(); if (HUB.q && $("#hub-list")) apply(); }).catch(() => {});
    }, true);
  }
  function hubMore() {
    const list = $("#hub-list"); if (!list) return;
    const next = HUB.rows.slice(HUB.shown, HUB.shown + 60); HUB.shown += next.length;
    list.insertAdjacentHTML("beforeend", next.map((p) => {
      const sc0 = p.have ? bestScan(p.name, p.sport) : null, sc = sc0 && fanDayOf(p.slug) && playerPhotoTier(sc0, p.name) > 7 ? null : sc0;
      const nm = `<a class="hub-name" href="#/player/${p.slug}">${hl(p.name, HUB.fixed || HUB.q)}${hofMarks(p)}</a>`;
      return `<li class="hub-row ${p.have ? "have" : "need"}">
        ${sc ? `<button type="button" class="hub-ph" data-scan="${esc(p.name)}" data-sport="${p.sport || "football"}" data-k="${Math.max(0, scansFor(p.name, p.sport).indexOf(sc))}" aria-label="View ${esc(p.name)}'s autograph"><img loading="lazy" alt="" src="${img(sc.id, sc.rk, 180)}" onload="thumbFit(this)"></button>`
             : fanDayOf(p.slug) ? `<button type="button" class="hub-ph land fd" data-i="${fanDayOf(p.slug).c.i}" aria-label="View ${esc(p.name)}'s autograph on ${esc(fanDayOf(p.slug).c.name)}">${fdThumb(p.slug)}</button>`
             : `<div class="hub-ph none">${p.have ? esc(p.signed || "Signed") : "Need"}</div>`}
        <div class="hub-info">${nm}<div class="hub-meta">${esc({ nfl: "NFL", pro: "Pro football", college: "College", mlb: "MLB", nba: "NBA", more: p.tagline || (p.position ? "Nebraska · " + p.position : "Nebraska") }[p.group])}${p.year ? ` · ${/^\d/.test(p.year) ? "Nebraska through " + esc(p.year) : "On the Nebraska roster"}` : ""}${p.games ? ` · ${esc(p.games)} NFL game${parseInt(p.games) === 1 ? "" : "s"}` : ""}${p.group === "nfl" && p.notes ? ` · ${esc(p.notes)}` : ""}</div>
          <div class="hub-meta2">${p.have ? `<span class="st have">Autograph</span>` : ""}${p.sig ? `<span class="pill">Neon signature</span>` : ""}</div></div></li>`;
    }).join(""));
  }
  const hubIO = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && HUB.shown < HUB.rows.length && hubMore()), { rootMargin: "1000px" });

  // Videos that feature a player: Media items and Customs videos with "players": [player page slugs].
  function playerMedia(slug) {
    const s = DATA.site, yt = (v) => v.url || `https://www.youtube.com/watch?v=${encodeURIComponent(v.youtube || v.id)}${v.start ? `&t=${+v.start}s` : ""}`;
    return [...(s.media?.items || []), ...(s.customsPhotos?.videos || [])]
      .filter((v) => (v.players || []).includes(slug)).map((v) => ({ title: v.title || v.caption, url: yt(v) }));
  }
  // Bottom of a player page: previous / next player on the same list, and Huskers like him
  // (same list, same position when known, closest final Nebraska seasons).
  function moreHuskers(slug, info, p) {
    const list = allPlayers().filter((x) => x.listSlug === info.listSlug);
    const at = list.findIndex((x) => x.slug === slug); if (at < 0) return "";
    const pos = (x) => ((PLAYERS.players || []).find((q) => q.slug === x.slug) || {}).position || "";
    const group = (t) => { t = (t || "").toLowerCase(); const G = [["qb", /quarterback/], ["db", /cornerback|safety|defensive back|\bcb\b|\bdb\b/],
        ["dl", /defensive (end|tackle|line)|nose|\bdt\b|\bde\b/], ["lb", /linebacker/], ["rb", /running back|fullback|halfback|tailback|i-?back|wingback/],
        ["wr", /receiver|split end|flanker/], ["te", /tight end/], ["ol", /tackle|guard|center|offensive line/], ["k", /kicker|punter/],
        ["p", /pitcher/], ["c", /catcher/], ["if", /infield|shortstop|base/], ["of", /outfield|fielder/], ["bb", /forward|guard|center/]];
      const g = G.find(([, r]) => r.test(t)); return g ? g[0] : ""; };
    const mine = group((p && p.position) || ""), yr = +info.year || 0;
    const like = list.filter((x) => x.slug !== slug)
      .map((x) => ({ x, sameGroup: mine && group(pos(x)) === mine, gap: Math.abs((+x.year || 0) - yr) }))
      .sort((a, b) => (b.sameGroup - a.sameGroup) || (a.gap - b.gap)).slice(0, 6).map((o) => o.x);
    const card = (x) => { const sc = pmScan(x);
      return `<a class="pm" href="#/player/${x.slug}">${pmPh(sc, x.slug)}
        <span class="pm-t"><b>${esc(x.name)}${hofMarks(x)}</b><small>${esc(pos(x) || x.league + " Husker")}${x.year ? ` · ${/^\d/.test(x.year) ? "Nebraska through " + esc(x.year) : "On the Nebraska roster"}` : ""}</small></span><span class="pm-go">→</span></a>`; };
    return `<section class="more-huskers"><h2 class="more-h">More Huskers Like ${esc(info.name)}</h2><div class="pm-list">${like.map(card).join("")}</div>${playerNav(slug, info)}</section>`;
  }
  // Every year named in a Nebraska range ("2005–2009", "1936, 1938–1940", "1990-91"), in order.
  const yearsIn = (str) => { const out = new Set();
    for (const m of String(str || "").matchAll(/((?:18|19|20)\d{2})(?:\s*[–-]\s*((?:18|19|20)?\d{2}))?(?!\d)/g)) {
      const a = +m[1]; let b = m[2] ? +(m[2].length === 2 ? String(a).slice(0, 2) + m[2] : m[2]) : a; if (b < a || b - a > 12) b = a;
      for (let y = a; y <= b; y++) out.add(y); }
    return [...out].sort((x, y) => x - y); };
  // Steady pages, Bio tab (Ian, 2026-12-05): how Nebraska did in his seasons (data/nebraska-seasons.json, scripts/build_nebraska_seasons.py):
  // record, conference record and finish, bowl / tournament games, and the final AP rank only when Top 25.
  let SEASONS = null, SEASONS_P = null;
  function seasonsHTML(sport, years) {
    const D = (SEASONS || {})[sport] || {};
    // Basketball seasons are keyed by the year they end: "1989–1991" means the 1989–90 and 1990–91 seasons.
    const keys = (sport === "basketball" && years.length > 1 ? years.slice(1) : years).filter((y) => D[y]);
    if (!keys.length) return "";
    const rec = (w, l, t) => `${w}–${l}${t ? `–${t}` : ""}`, wl = (a, b) => (a > b ? "W" : a < b ? "L" : "T");
    let W = 0, L = 0, T = 0;
    const rows = keys.map((y) => { const x = D[y]; W += x.w; L += x.l; T += x.t || 0;
      const post = sport === "football" ? (x.post || []).map((g) => `${esc(g.name || "Bowl game")}: ${wl(g.us, g.them)} ${g.us}–${g.them} vs ${esc(g.opp)}`)
        : sport === "basketball" ? (x.post || []).map((t) => `${t.name === "NCAA" ? "NCAA Tournament" : esc(t.name)}: ${rec(t.w, t.l)}`) : x.postName ? [esc(x.postName)] : [];
      const conf = x.conf ? `${rec(x.cw, x.cl, x.ct)} ${esc(x.conf)}${x.finish ? ` · ${esc(x.finish)}` : ""}` : "";
      return `<li><span class="ss-y">${esc(x.label || String(y))}</span><b>${rec(x.w, x.l, x.t)}</b>${x.ap ? `<i class="ss-ap">#${x.ap} AP</i>` : "<i></i>"}${conf ? `<small>${conf}</small>` : ""}${post.map((t) => `<small class="ss-post">${t}</small>`).join("")}</li>`; }).join("");
    const src = sport === "football" ? `From <a href="https://collegefootballdata.com/" target="_blank" rel="noopener">CollegeFootballData</a> and <a href="https://en.wikipedia.org/wiki/List_of_Nebraska_Cornhuskers_football_seasons" target="_blank" rel="noopener">Wikipedia</a> (CC BY-SA).`
      : sport === "basketball" ? `From <a href="https://collegebasketballdata.com/" target="_blank" rel="noopener">CollegeBasketballData</a>.`
      : `From <a href="https://en.wikipedia.org/wiki/List_of_Nebraska_Cornhuskers_baseball_seasons" target="_blank" rel="noopener">Wikipedia</a> (CC BY-SA).`;
    return `<h3 class="st-k">The Huskers in His ${keys.length === 1 ? "Season" : "Seasons"}</h3><ol class="ss-list">${rows}</ol>${keys.length > 1 ? `<p class="ss-tot">Together <b>${rec(W, L, T)}</b></p>` : ""}<p class="note">${src}</p>`;
  }
  function fillSeasons() {
    const el = $("#app .st-seas"); if (!el) return;
    const go = () => { if (!el.isConnected) return; const h = seasonsHTML(el.dataset.sport, JSON.parse(el.dataset.years || "[]")); el.innerHTML = h; el.hidden = !h; scrollHints(); };
    if (SEASONS) return go();
    (SEASONS_P || (SEASONS_P = fetch("data/nebraska-seasons.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => (SEASONS = d)))).then(go);
  }
  // Teammates: players I have an autograph of (same sport) whose Nebraska years overlap his. Capped at six (Ian, 2026-12-05):
  // most shared seasons first, then Hall of Famers, then those with a scan to show.
  function teammatesHTML(slug, sport, years) {
    if (!years.length) return "";
    const mine = new Set(years), P = new Map(((PLAYERS && PLAYERS.players) || []).map((q) => [q.slug, q]));
    const wikiNeb = (q) => { for (const rows of Object.values(((q.wiki || {}).sections) || {})) for (const r of rows) if (r.length === 2 && r[0] === "College") { const m = r[1].match(/Nebraska\s*\(([^)]*)\)/i); if (m) return m[1]; } return ""; };
    const span = (x) => { const q = P.get(x.slug) || {};
      let ys = yearsIn(String(x.chkNeb || "").trim() || (q.collegeNote && q.collegeNote.nebraska) || wikiNeb(q));
      if (!ys.length) ys = [...new Set([...(((q.letters || {})[sport]) || []), ...(q.rosterYears || [])].map(Number))].sort((a, b) => a - b);
      if (!ys.length) ys = yearsIn(x.year).slice(-1);
      return ys; };
    const mates = allPlayers().filter((x) => x.sport === sport && x.have && x.slug !== slug)
      .map((x) => { const ys = span(x); return { x, ys, n: ys.filter((y) => mine.has(y)).length }; }).filter((o) => o.n)
      .map((o) => ({ ...o, sc: pmScan(o.x) }))
      .sort((a, b) => b.n - a.n || (!!(HOF && hofFor(b.x)) - !!(HOF && hofFor(a.x))) || (!!b.sc - !!a.sc) || a.x.name.localeCompare(b.x.name)).slice(0, 6);
    if (!mates.length) return "";
    const yr = (ys) => (ys.length > 1 ? `${ys[0]}–${String(ys[ys.length - 1]).slice(-2)}` : `${ys[0]}`);
    const row = ({ x, ys, sc }) => { const pos = (P.get(x.slug) || {}).position || "";
      return `<a class="pm" href="#/player/${x.slug}">${pmPh(sc, x.slug)}<span class="pm-t"><b>${esc(x.name)}${hofMarks(x)}</b><small>${pos ? `${esc(titlePos(pos, sport))} · ` : ""}Nebraska ${yr(ys)}</small></span></a>`; };
    return `<section class="st-mates"><h3 class="st-k">Teammates in My Collection</h3><div class="pm-list">${mates.map(row).join("")}</div></section>`;
  }
  // After a steady page is drawn: the name shrinks to fit one line, the scroll position carries over from ← / →,
  // and the previous and next players' photos start loading so they appear at once.
  // Steady pages: the timeline and tab boxes have a fixed height; while there is more below, their bottom edge fades.
  function scrollHints() {
    document.querySelectorAll("#app .st-scroll").forEach((b) => {
      const set = () => b.classList.toggle("more", b.scrollHeight - b.scrollTop - b.clientHeight > 4);
      if (!b.dataset.hint) { b.dataset.hint = "1"; b.addEventListener("scroll", set, { passive: true }); b.querySelectorAll("img").forEach((im) => im.addEventListener("load", set)); }
      set();
    });
  }
  window.addEventListener("resize", () => { if ($("#app .pl-steady")) scrollHints(); });
  function steadyAfter(slug, rot) {
    if (rot) photoRotator(rot);
    fillSeasons(); scrollHints(); setTimeout(scrollHints, 600); if (document.fonts && document.fonts.ready) document.fonts.ready.then(scrollHints);
    const h = $("#app .st-name");
    const fit = () => { if (!h || !h.isConnected) return; h.style.fontSize = ""; let f = parseFloat(getComputedStyle(h).fontSize);
      while (h.scrollWidth > h.clientWidth + 1 && f > 30) { f -= 2; h.style.fontSize = f + "px"; } };
    fit(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    window.removeEventListener("resize", window.__fitName); window.__fitName = fit; window.addEventListener("resize", fit);   // a phone turned sideways, or a window made narrower, refits the name
    if (KEEP_Y != null) { scrollTo(0, KEEP_Y); KEEP_Y = null; }
    document.querySelectorAll("#app .st-bar .pl-nav a").forEach((a) => {
      const x = allPlayers().find((q) => "#/player/" + q.slug === a.getAttribute("href")); if (!x || !x.have) return;
      const sc = bestScan(x.name, x.sport || "football"); if (sc) new Image().src = img(sc.id, sc.rk, 900);
    });
  }
  // Steady pages: the photo box turns through every card I have of him (Ian, 2026-12-05). It opens on his best card (playerPhotoTier),
  // holds it, then crossfades to the next, best first. Each card waits until its watermarked copy is ready and appears in one step
  // (one download per card, 900px; 540px with Data saver). No turning with Data saver on, with reduced motion, while hovered or focused,
  // while off screen or in a background tab. Tapping opens the card that is showing.
  function photoRotator({ scans, hero, name }) {
    const box = $("#app .pl-steady .pl-card .pl-ph[data-scan]"); if (!box || !hero || scans.length < 2 || !scans.includes(hero)) return;
    const cap = box.parentNode.querySelector("small");
    const order = [hero, ...scans.filter((c) => c !== hero).map((c, k) => ({ c, k, t: playerPhotoTier(c, name) })).sort((a, b) => a.t - b.t || a.k - b.k).map((o) => o.c)];
    const label = (k) => { if (cap) cap.textContent = `${k + 1} of ${order.length} · ${order[k].name}`; };
    label(0);
    if (SAVER || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let at = 0, hold = false, seen = true, busy = false;
    box.addEventListener("mouseenter", () => (hold = true)); box.addEventListener("mouseleave", () => (hold = false));
    box.addEventListener("focus", () => (hold = true)); box.addEventListener("blur", () => (hold = false));
    if (window.IntersectionObserver) new IntersectionObserver((es) => { seen = es[0].isIntersecting; }).observe(box);
    const step = () => {
      if (!box.isConnected) return;
      if (hold || !seen || document.hidden || busy) return setTimeout(step, 1000);
      busy = true; const k = (at + 1) % order.length, c = order[k];
      marked(c.id, c.rk, 900).then((u) => { const im = new Image(); im.src = u.marked; return im.decode().catch(() => {}).then(() => u); }).then((u) => {
        if (!box.isConnected) return;
        const old = box.querySelector("img.on") || box.querySelector("img"), nu = document.createElement("img");
        nu.alt = c.name; nu.className = "ok rot"; nu.onload = () => { if (nu.naturalWidth > nu.naturalHeight * 1.1) nu.classList.add("limg"); }; nu.src = u.marked; if (nu.complete && nu.naturalWidth > nu.naturalHeight * 1.1) nu.classList.add("limg");
        box.appendChild(nu); box.classList.add("baked");
        requestAnimationFrame(() => requestAnimationFrame(() => { nu.classList.add("on"); old.classList.remove("on"); old.classList.add("out"); box.classList.remove("pulse"); void box.offsetWidth; box.classList.add("pulse"); }));
        setTimeout(() => old.remove(), 1400);
        at = k; box.dataset.k = String(Math.max(0, scans.indexOf(c))); label(k);
      }).catch(() => { at = (at + 1) % order.length; }).finally(() => { busy = false; setTimeout(step, 5000); });
    };
    setTimeout(step, 7000);
  }
  // Steady pages: a tab stays open from player to player (for the visit).
  document.addEventListener("click", (e) => {
    const lv = e.target.closest && e.target.closest(".st-lvb"); if (lv) {
      const box = lv.closest(".st-pane");
      box.querySelectorAll(".st-lvb").forEach((x) => x.setAttribute("aria-pressed", String(x === lv)));
      box.querySelectorAll(".st-lvp").forEach((x) => { x.hidden = x.dataset.lv !== lv.dataset.lv; });
      scrollHints();
      return;
    }
    const b = e.target.closest && e.target.closest(".st-tab"); if (b) {
      STEADY_TAB = b.dataset.tab; try { sessionStorage.setItem("stTab", STEADY_TAB); } catch (err) {}
      document.querySelectorAll("#app .st-tab").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      document.querySelectorAll("#app .st-pane").forEach((x) => { x.hidden = x.id !== "st-p-" + STEADY_TAB; });
      const pn = $("#app .st-panel"); if (pn) pn.scrollTop = 0;
      scrollHints();
      return;
    }
    const a = e.target.closest && e.target.closest(".pl-steady .st-bar .pl-nav a"); if (a) KEEP_Y = scrollY;
  });
  // Previous / next player, in the order of the list you opened him from (as sorted and filtered there:
  // a checklist, Husker Bios or a team page); otherwise his own list's order. The ← and → keys follow it too.
  const navLinks = (prev, next, label, what) => `<nav class="pl-nav" aria-label="${label}">${prev ? `<a data-dir="prev" href="${prev.href}" title="Previous ${what} (← key)">← ${esc(prev.name)}</a>` : "<span></span>"}${next ? `<a data-dir="next" href="${next.href}" title="Next ${what} (→ key)">${esc(next.name)} →</a>` : ""}</nav>`;
  // Steady player-page layout: every player page since 2026-12-05 (trialed on six players first; Ian).
  let STEADY_TAB = "bio"; try { STEADY_TAB = sessionStorage.getItem("stTab") || "bio"; } catch (e) {}
  let KEEP_Y = null;   // scroll position kept when ← / → goes from one steady page to the next
  function playerNav(slug, info) {
    const seq = PSEQ && PSEQ.includes(slug) ? PSEQ : allPlayers().filter((x) => x.listSlug === info.listSlug).map((x) => x.slug);
    const at = seq.indexOf(slug); if (at < 0) return "";
    const who = (s) => { if (!s) return null; const x = allPlayers().find((q) => q.slug === s) || (PLAYERS.players || []).find((q) => q.slug === s); return x ? { href: "#/player/" + s, name: x.name } : null; };
    return navLinks(who(seq[at - 1]), who(seq[at + 1]), "Previous and next player", "player");
  }
  // The list order a player was opened from: kept for the visit (sessionStorage), so a reload keeps it.
  let PSEQ = null; try { PSEQ = JSON.parse(sessionStorage.getItem("pseq") || "null"); } catch (e) {}
  const setPSEQ = (v) => { PSEQ = v; try { v ? sessionStorage.setItem("pseq", JSON.stringify(v)) : sessionStorage.removeItem("pseq"); } catch (e) {} };
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
    const h = hashOf(a.getAttribute("href")) || ""; if (!h.startsWith("#/player/")) return;
    const here = HASH();
    if (here.startsWith("#/player/")) return;   // from a player page (← →, Huskers like him): keep the list you came from
    const slugOf = (x) => decodeURIComponent((hashOf(x.getAttribute("href")) || "").replace(/^#\/player\//, "").split(/[/?]/)[0]);
    if (a.closest("#hub-list")) setPSEQ(HUB.rows.map((p) => p.slug));   // all of them, also the rows not loaded yet
    else if (/^#\/(checklist|nfl-teams\/)/.test(here) && a.closest("#app") && a.classList.length) {
      const sel = "a." + [...a.classList].join(".");
      setPSEQ([...new Set([...$("#app").querySelectorAll(sel)].map(slugOf))]);
    } else setPSEQ(null);
  }, true);

  // Every card I have of a player, from every collection on the site (not the Want List, not back scans).
  function playerCards(name) {
    const n = norm(name); if (n.split(" ").length < 2) return [];
    return CARDS.filter((c) => SECTIONS[c.si].kind !== "want" && (" " + norm(c.name) + " ").includes(" " + n + " ") && suffixOk(name, c.name))
      .sort((p, q) => (p.year || 0) - (q.year || 0) || p.name.localeCompare(q.name));
  }
  // Have/Need and "Signed" come from the spreadsheet list rebuilt on every update, never the saved bios in players.json.
  const live = (row) => (row ? { have: row.have, signed: row.signed } : {});
  function playerCardsPage(slug) {
    loadHub(() => {
      const p = (PLAYERS.players || []).find((x) => x.slug === slug), row = allPlayers().find((x) => x.slug === slug);
      if (!p && !row) return notFound();
      const info = { ...(row || {}), ...(p || {}), ...live(row) }, all = playerCards(info.name); if (!all.length) return notFound();
      setNav(info.back && info.back.startsWith("#/checklist/") ? info.back.slice(2) : "nfl-huskers"); setTitle(`${info.name} cards`);
      const where = [...new Set(all.map((c) => SECTIONS[c.si].title))];
      $("#app").innerHTML = `<div class="wrap coll c-husker"><div style="grid-column:1/-1;min-width:0">
        <a class="back" href="#/player/${esc(slug)}">← ${esc(info.name)}</a>
        <div class="c-head"><div class="kick">Every card I have</div><h1>${esc(info.name)}</h1>
        <p>${fmt(all.length)} scan${all.length === 1 ? "" : "s"} in my collection, oldest first${where.length > 1 ? `, from ${where.map(esc).join(", ")}` : ""}.</p></div>
        <div class="grid" id="grid">${all.map((c) => cardHTML(c)).join("")}</div></div></div>`;
      state.list = all;
    });
  }
  /* ---------- Career timeline (player pages): college and pro stops as bars, events as marks, left to right ---------- */
  // No "Released" / "Waived" marks (Ian, 2026-12-06): cuts are not milestones, and they sat before the team bar of the same year.
  const EVENT_WORDS = [[/\bdrafted\b/i, "Drafted"], [/\bclaimed\b/i, "Claimed"],
    [/\btraded\b/i, "Traded"], [/practice squad/i, "Practice squad"], [/active roster/i, "Active roster"], [/injured reserve|\bIR\b/, "Injured reserve"], [/preseason/i, "Preseason"], [/\bretired\b/i, "Retired"]];
  const POSFULL = { football: { QB: "Quarterback", RB: "Running Back", HB: "Halfback", FB: "Fullback", WR: "Wide Receiver", SE: "Split End", TE: "Tight End", WB: "Wingback", OL: "Offensive Lineman", OT: "Offensive Tackle", OG: "Offensive Guard", G: "Guard", T: "Tackle", C: "Center", E: "End", DL: "Defensive Lineman", DE: "Defensive End", DT: "Defensive Tackle", NT: "Nose Tackle", LB: "Linebacker", ILB: "Inside Linebacker", OLB: "Outside Linebacker", MLB: "Middle Linebacker", IB: "Inside Linebacker", DB: "Defensive Back", CB: "Cornerback", S: "Safety", FS: "Free Safety", SS: "Strong Safety", K: "Kicker", P: "Punter", PK: "Placekicker", LS: "Long Snapper", B: "Back" },
    baseball: { P: "Pitcher", C: "Catcher", "1B": "First Baseman", "2B": "Second Baseman", "3B": "Third Baseman", SS: "Shortstop", IF: "Infielder", OF: "Outfielder", LF: "Left Fielder", CF: "Center Fielder", RF: "Right Fielder", DH: "Designated Hitter", RHP: "Right-Handed Pitcher", LHP: "Left-Handed Pitcher" },
    basketball: { G: "Guard", F: "Forward", C: "Center", PG: "Point Guard", SG: "Shooting Guard", SF: "Small Forward", PF: "Power Forward" } };
  const posWords = (t, sport) => { t = String(t || "").trim(); const M = POSFULL[sport] || POSFULL.football, toks = t.split(/\s*[-/,]\s*/); return toks.length && toks.every((x) => M[x]) ? toks.map((x) => M[x]).join(" / ") : t; };
  const titlePos = (t, sport) => posWords(t, sport).replace(/(^|[\s/(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());   // "Left fielder" → "Left Fielder"
  function careerTimeline({ pfaCareer, info, schools, careerLines, draft, draftLabel = "NFL draft", note, hof, pro, neb, noteTeams = [], mlb = false, vertical = false, leagues = [] }) {
    const NOW = new Date().getFullYear(), spans = [], marks = [], undated = [];
    // NFL team for a career-history name ("St. Louis Rams" → the Rams), for its logo.
    const teamOf = (name) => (NFLTEAMS_LIST || []).find((t) => t.names.some((n) => name.toLowerCase().startsWith(n.toLowerCase())));
    const logo = (t) => t && t.logo ? `<img class="tl-logo" alt="" loading="lazy" src="${esc(t.logo)}" onerror="this.remove()">` : "";
    const NEB = { logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Nebraska_Cornhuskers_logo.svg/120px-Nebraska_Cornhuskers_logo.svg.png" };
    const yrs = (str) => (String(str).match(/(?:19|20)\d{2}|present/g) || []).map((y) => (y === "present" ? NOW : +y));
    // College: Nebraska and any other school, else his final Nebraska season.
    // Nebraska is drawn from the page's Nebraska years (neb), so the bar matches the stat box and Hall of Fame card.
    // The timeline covers playing years only: no Hall of Fame markers, and the Hall of Fame years never widen the bar.
    const nebV = yrs(neb || "");
    if (nebV.length) spans.push({ lane: "c", a: Math.min(...nebV), b: Math.max(...nebV), label: "Nebraska", neb: true });
    schools.forEach(([n, y]) => { if (nebV.length && /nebraska/i.test(n)) return; const v = yrs(y); if (v.length) spans.push({ lane: "c", a: v[0], b: v[v.length - 1], label: n, neb: /nebraska/i.test(n) }); });
    (info.playingCollege || []).forEach(([y, n]) => { if (nebV.length && /nebraska/i.test(n)) return; const v = yrs(y); if (v.length && !spans.some((x) => x.lane === "c" && x.label === n)) spans.push({ lane: "c", a: v[0], b: v[v.length - 1], label: n, neb: /nebraska/i.test(n) }); });
    // A school with no readable name would draw as an empty grey bar (Ian, 2026-12-08, Carl Peterson): drop it.
    for (let i = spans.length - 1; i >= 0; i--) if (spans[i].lane === "c" && !String(spans[i].label || "").replace(/[\s\u200b-\u200f\u00a0\ufeff]/g, "")) spans.splice(i, 1);
    if (!spans.some((x) => x.neb) && +(info.year || info.finalYear)) marks.push({ y: +(info.year || info.finalYear), label: "Final Nebraska season", kind: "c" });
    // Pro stops from Wikipedia ("Detroit Lions (2001–2014)", "*" = offseason / practice squad).
    careerLines.forEach((e) => {
      if (NOT_STOP(e)) return;   // coaching jobs (Wikipedia lists the role under the team) and leagues that never played (Team Texas, Ian 2026-12-14)
      const m = e.match(/^(.*?)\s*\(([^)]*)\)\s*(\*?)/); if (!m) return;
      m[2].split(/,\s*/).forEach((part) => { const v = yrs(part); if (v.length) spans.push({ lane: "p", a: v[0], b: v[v.length - 1], label: m[1].trim(), soft: !!m[3] }); });
    });
    spans.forEach((x) => { if (x.lane !== "p") return; x.team = teamOf(x.label);
      // The logo of the time: "St. Louis Rams" gets the St. Louis Rams logo, a CFL team its own logo.
      // MLB clubs use their club logo (data/logos.json "clubs"), matched by the career-table name; other teams use the NFL era logo.
      const nm = x.label.replace(/\*$/, "").trim();
      if (mlb) { const L = ((SPORTLOGOS.teams || {})[(SPORTLOGOS.alias || {})[nm] || ERA_LOGO[nm] || nm] || {}); if (L.logo) x.eraLogo = { logo: L.logo }; }
      else if (TEAMLOGOSYR[nm] || TEAMLOGOSYR[nm.replace(/\*$/, "")]) { const E = TEAMLOGOSYR[nm] || TEAMLOGOSYR[nm.replace(/\*$/, "")];   // sportslogos.net: the logo in use in the span's first year, else the nearest era
        const hit = E.find((e) => x.a >= e[0] && x.a <= e[1]) || E.slice().sort((p, q) => Math.min(Math.abs(x.a - p[0]), Math.abs(x.a - p[1])) - Math.min(Math.abs(x.a - q[0]), Math.abs(x.a - q[1])))[0]; x.eraLogo = { logo: hit[2] }; }
      else if (TEAMLOGOS[nm]) x.eraLogo = { logo: TEAMLOGOS[nm] }; });
    // Teams from my research notes (as on Huskers by NFL Team): a bar when the note gives a year, otherwise listed below.
    // A Redshirt Draft future claim ("Drafted by the Chiefs and the Bears in 1965 as a future claim...") is a draft mark naming both, not a stop with either (Ian, 2026-12-26, Lynn Senkbeil).
    const claim = (String(note || "").match(/\bdrafted by\b[^.!?\n]*?\b(?:redshirt draft|future claim)\b/i) || [""])[0];
    noteTeams.forEach(({ t, yrs: ys, pfa, tier }) => {
      if (claim && (t.nick || []).some((n) => claim.includes(n))) return;
      if (spans.some((x) => x.lane === "p" && x.team === t)) return;
      const v = yrs(ys);
      if (v.length) spans.push({ lane: "p", a: Math.min(...v), b: Math.max(...v), label: (((t.eras || []).find((e) => Math.min(...v) >= e[1] && Math.min(...v) <= e[2]) || [])[0]) || t.name, team: t, soft: /offseason|practice/i.test(ys) || tier === 3, fromNote: !pfa, pfa });
      else if (!undated.includes(t)) undated.push(t);
    });
    // Other leagues named in my notes: "St. Louis (XFL) 2023", "Houston (USFL) 2023–24", "Signed with the Orlando Storm (UFL) in January 2026",
    // "Played for the Omaha Mustangs (COFL) from 1968-1969": one bar per team. The years are the ones in the rest of the sentence, up to the next
    // team (a year after the last of "A (USFL) and B (USFL) in 1975" is shared). A team that was only drafted ("Drafted by the Denver Gold (USFL)") is no stop.
    if (note && !mlb) {
      const LG = "XFL|USFL|UFL|CFL|AFL|AAFC|WFL|WLAF|NFL Europe|NFLE|Arena|IFL|FXFL|AAF|Spring League|TUFL|COFL|PFLA|TFL|ACFL|PCFL|WIFU|NAFL|NIFL|UIF|SFL|DFL|Indoor Football League|The Spring League|[Ii]ndependent";
      const CFLN = "BC Lions|Calgary Stampeders|Edmonton (?:Elks|Eskimos)|Saskatchewan Roughriders|Winnipeg Blue Bombers|Hamilton Tiger-Cats|Toronto Argonauts|Ottawa (?:Redblacks|Rough Riders)|Montreal Alouettes|Ironton Tanks";
      const TM = new RegExp(`((?:[A-Z][\\w.'’-]*\\s+){0,3}[A-Z][\\w.'’-]*)\\s*\\((${LG})\\)|\\b(${CFLN})\\b(?!\\s*\\()`, "g");
      const hits = [...note.matchAll(TM)].map((m) => ({ i: m.index, e: m.index + m[0].length, label: m[3] ? `${m[3]} (${/^Ironton/.test(m[3]) ? "Independent" : "CFL"})` : `${m[1].trim()} (${m[2].replace(/^independent$/i, "Independent")})` }));
      const yrOf = (str) => { const v = []; for (const q of str.matchAll(/(?:^|[^\d])((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)?\d{2}))?(?!\d)/g)) { const a = +q[1], b = q[2] ? (q[2].length === 2 ? Math.floor(a / 100) * 100 + +q[2] : +q[2]) : a; v.push(a, b); } return v; };
      const endOfSentence = (from) => { const m = note.slice(from).match(/[.!?](?=\s|$)|\n/); return m ? from + m.index : note.length; };
      // "Played for the Omaha Mustangs in 1968 (COFL) and 1970 (TFL)": one club, a year then its league, twice (Ian, 2026-12-14, Dennis Morrison).
      for (const m of note.matchAll(new RegExp(`((?:[A-Z][\\w.'’-]*\\s+){1,3})in\\s+((?:19|20)\\d{2})\\s*\\((${LG})\\)\\s*and\\s+((?:19|20)\\d{2})\\s*\\((${LG})\\)`, "g"))) {
        const nm = m[1].trim(); [[m[2], m[3]], [m[4], m[5]]].forEach(([y, lg]) => { if (!spans.some((x) => x.lane === "p" && x.label === `${nm} (${lg})`)) spans.push({ lane: "p", a: +y, b: +y, label: `${nm} (${lg})`, fromNote: true }); });
      }
      hits.forEach((h, k) => {
        const sentEnd = endOfSentence(h.e), nxt = hits[k + 1];
        const limit = nxt && nxt.i < sentEnd ? nxt.i : sentEnd;
        let v = yrOf(note.slice(h.e, limit));
        if (!v.length && nxt && nxt.i < sentEnd && /^\s*(?:,\s*)?(?:and\s+|,\s*)?(?:the\s+)?$/i.test(note.slice(h.e, nxt.i))) { for (let j = k + 1; j < hits.length && !v.length; j++) { const lim = hits[j + 1] && hits[j + 1].i < endOfSentence(hits[j].e) ? hits[j + 1].i : endOfSentence(hits[j].e); v = yrOf(note.slice(hits[j].e, lim)); } }
        if (!v.length) { const hd = [...note.slice(0, h.i).matchAll(/(?:^|[.\n]\s*)((?:19|20)\d{2}):/g)].pop(); if (hd) v = [+hd[1]]; }
        if (!v.length) { const ss = Math.max(note.lastIndexOf("\n", h.i) + 1, ...[...note.slice(0, h.i).matchAll(/[.!?]\s/g)].map((x) => x.index + 2)); v = yrOf(note.slice(ss, h.i)); }
        if (/\bdrafted\s+(?:by|in)\s+(?:the\s+)?(?:[A-Z][\w.'’-]*\s+){0,3}$/i.test(note.slice(Math.max(0, h.i - 40), h.i))) {
          // "Drafted by the Edmonton Eskimos (CFL) in 1992, and played for them from 1993-1994. Signed again on 3/8/1995": the draft year is not a stop, the years after "played" (and a re-signing) are (Ian, 2026-12-14, Terris Chorney).
          const pm = note.slice(h.e, limit).match(/\b(?:played|spent|suited up)\b/i); if (!pm) return;
          let end = limit; for (let g = 0; g < 3; g++) { const nx = note.slice(end + 1).match(/^\s*(?:Signed again|Re-?signed|Returned|Rejoined|Released|Cut|Waived)\b[^.!?\n]*/i); if (!nx || (nxt && nxt.i < end + 1 + nx[0].length)) break; end = end + 1 + nx[0].length; }
          v = yrOf(note.slice(h.e + pm.index, end)); if (!v.length) return;
        }
        if (/\((?:AFL|AAFC)\)$/.test(h.label) && /\b(?:released|waived|cut)\s+by\b/i.test(note.slice(Math.max(0, h.i - 30), h.i))) return;
        if (v.length && !spans.some((x) => x.lane === "p" && x.label === h.label)) spans.push({ lane: "p", a: Math.min(...v), b: Math.max(...v), label: h.label, fromNote: true });
      });
    }
    // "Also played in the XFL in 2020", "went to play in the CFL in 1955-1956": the league as the stop.
    if (note && !mlb) {
      for (const m of note.matchAll(/\b(?:in|with)\s+the\s+(XFL|USFL|UFL|CFL|AFL|AAFC|WFL|NFL Europe|Arena Football League|IFL|FXFL|AAF)\s+in\s+((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)?\d{2}))?/g)) {
        const a = +m[2], b = m[3] ? (m[3].length === 2 ? Math.floor(a / 100) * 100 + +m[3] : +m[3]) : a;
        if (!spans.some((x) => x.lane === "p" && x.label.endsWith(`(${m[1]})`) && x.a === a) && !spans.some((x) => x.lane === "p" && x.label === m[1] && x.a === a)) spans.push({ lane: "p", a, b, label: m[1], fromNote: true });
      }
    }
    // "Other stops: Philadelphia Bell (WFL, 1974-1975), Omaha Nighthawks (UFL, 2011)": a team, its league and years together in one bracket (Ian, 2026-12-14).
    if (note && !mlb) {
      const LG2 = "XFL|USFL|UFL|CFL|AFL|AAFC|WFL|WLAF|NFL Europe|NFLE|Arena|IFL|FXFL|AAF|Spring League|TUFL|COFL|PFLA|TFL|ACFL|PCFL|WIFU|NAFL|NIFL|UIF|SFL|DFL|The Spring League";
      for (const m of note.matchAll(new RegExp(`((?:[A-Z][\\w.'’/-]*\\s+){0,3}[A-Z][\\w.'’/-]*)\\s*\\((${LG2}),\\s*((?:19|20)\\d{2})(?:\\s*[-–]\\s*((?:19|20)?\\d{2}))?\\)`, "g"))) {
        const a = +m[3], b = m[4] ? (m[4].length === 2 ? Math.floor(a / 100) * 100 + +m[4] : +m[4]) : a, label = `${m[1].trim()} (${m[2]})`;
        const bn = (t) => String(t).replace(/^→\s*/, "").replace(/\*$/, "").replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
        if (!spans.some((x) => x.lane === "p" && (x.label === label || bn(x.label) === bn(label)) && x.a <= b && x.b >= a)) spans.push({ lane: "p", a, b, label, fromNote: true });
      }
    }
    // Hand-checked league stops for players whose notes give no years (data/team-years.json "leagues"); a stop the note already gives wins.
    for (const L of leagues || []) {
      if (!spans.some((x) => x.lane === "p" && x.label === L.label)) spans.push({ lane: "p", a: L.a, b: L.b, label: L.label, fromNote: true });
    }
    // A short CFL name from the notes ("Saskatchewan (CFL)", "BC (CFL)") becomes the full club name; a team already listed under its full name in the same years wins.
    if (!mlb) { const CFLT = ["BC Lions", "Calgary Stampeders", "Edmonton Elks", "Saskatchewan Roughriders", "Winnipeg Blue Bombers", "Hamilton Tiger-Cats", "Toronto Argonauts", "Ottawa Redblacks", "Montreal Alouettes"];
      spans.forEach((x) => { const m = x.lane === "p" && x.fromNote && String(x.label).match(/^(.+?)\s*\(CFL\)$/);
        if (!m) return; const w = m[1].trim().toLowerCase(); if (CFLT.some((t) => t.toLowerCase() === w)) return;
        const hit = CFLT.filter((t) => t.toLowerCase().startsWith(w + " ") || (w.length > 3 && t.toLowerCase().split(" ").some((q) => q === w)));
        if (hit.length === 1) x.label = `${hit[0]} (CFL)`; });
      for (let i = spans.length - 1; i >= 0; i--) if (spans[i].lane === "p" && spans[i].fromNote && spans.some((y, j) => j < i && y.lane === "p" && y.label === spans[i].label && y.a === spans[i].a && y.b === spans[i].b)) spans.splice(i, 1); }
    // A stop the notes give with its league ("Salt Lake Stallions (AAF) 2019") replaces the same club listed without it in overlapping years.
    for (let i = spans.length - 1; i >= 0; i--) {
      const x = spans[i]; if (x.lane !== "p" || x.team || String(x.label).includes("(")) continue;
      const nm = String(x.label).replace(/\*$/, "").trim().toLowerCase();
      if (spans.some((y, j) => j !== i && y.lane === "p" && y.fromNote && y.a <= x.b && y.b >= x.a && String(y.label).toLowerCase().replace(/\s*\([^)]*\)\s*$/, "") === nm && /\([^)]*\)\s*$/.test(y.label))) spans.splice(i, 1);
    }
    // "Arlington (UFL)" from the notes next to a full "Arlington Renegades" stop in the same years is one stop, not two (Ian, 2026-12-12, Austin Allen).
    for (let i = spans.length - 1; i >= 0; i--) {
      const x = spans[i], m = x.lane === "p" && x.fromNote && String(x.label).match(/^(.+?)\s*\((?:XFL|USFL|UFL|CFL|AFL|AAFC|WFL|WLAF|NFL Europe|NFLE|Arena|IFL|FXFL|AAF|Spring League|TUFL|COFL|PFLA|TFL|ACFL|PCFL|WIFU|NAFL|NIFL|UIF|SFL|DFL|Indoor Football League|The Spring League)\)$/);
      if (m && spans.some((y, j) => j !== i && y.lane === "p" && y.a === x.a && y.b === x.b && String(y.label).toLowerCase().startsWith(m[1].trim().toLowerCase() + " "))) spans.splice(i, 1);
    }
    // "Other stops" writes a team with its league ("San Diego Chargers (AFL), 1964"); the same club already drawn from the NFL-team notes or Wikipedia in overlapping years is one stop, not two (Ian, 2026-12-14).
    for (let i = spans.length - 1; i >= 0; i--) {
      const x = spans[i]; if (x.lane !== "p" || !x.fromNote || !/\([^)]*\)\s*$/.test(String(x.label))) continue;
      const bn = (t) => String(t).replace(/^→\s*/, "").replace(/\*$/, "").replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
      if (spans.some((y, j) => j !== i && y.lane === "p" && y.a <= x.b && y.b >= x.a && bn(y.label) === bn(x.label) && !/\([^)]*\)\s*$/.test(String(y.label).replace(/,.*$/, "")))) spans.splice(i, 1);
    }
    // League stops from the notes (e.g. "Saskatchewan (CFL)") take a logo too when one is saved under that label.
    if (!mlb) spans.forEach((x) => { if (x.lane === "p" && x.fromNote && !x.eraLogo) { const nm = String(x.label).replace(/\*$/, "").trim(), bare = nm.replace(/\s*\(CFL\)$/, ""); const L = TEAMLOGOS[nm] || (bare !== nm && TEAMLOGOS[bare]); if (L) x.eraLogo = { logo: L }; } });
    // Non-NFL leagues (AFL, UFL, XFL, CFL, USFL...) get their own color (Ian, 2026-12-08): a football pro stop with no NFL team behind it.
    if (!mlb) spans.forEach((x) => {
      if (x.lane !== "p") return;
      const nm = x.label.replace(/\*$/, "").trim().toLowerCase();
      // A stop wholly inside years the NFL does not recognize (AAFC 1946-49 Browns, 49ers, Bills, Colts...; nfl-teams.json "notNfl") is another league's.
      const names = [nm, ...(x.team ? x.team.names.map((n) => n.toLowerCase()) : [])];
      if (NOTNFL.some((r) => x.a >= r.a && x.b <= r.b && r.names.some((t) => names.some((n) => n.startsWith(t.toLowerCase()))))) { x.lg = true; return; }
      if (x.team) return;
      // A defunct early-NFL franchise (nfl-teams.json "defunct") is an NFL stop unless the label names another league: "St. Louis Gunners (AFL)".
      const tag = (nm.match(/\(([^)]*)\)\s*$/) || [])[1];
      x.lg = !(tag ? /^nfl$/i.test(tag) : NFLDEFUNCT.some((t) => nm.replace(/\s*\/\s*/g, " / ").startsWith(t.replace(/\s*\/\s*/g, " / ")) || nm.split(/\s*\/\s*/).some((q) => q.startsWith(t))));
    });
    const d = /undrafted/i.test(String(draft || "")) ? null : String(draft || "").match(/((?:19|20)\d{2})\s*[:/]?\s*(.*)/);
    if (d) marks.push({ y: +d[1], label: draftLabel, sub: d[2].replace(/(\d+)(?:st|nd|rd|th) round,?\s*/i, "Rd $1, ").replace(/(\d+)(?:st|nd|rd|th) overall pick/i, "#$1").replace(/,\s*$/, ""), kind: "d" });
    // Dated moments from my research notes ("Signed by the Broncos on 8/24/94"), one per sentence.
    const hadDraft = marks.some((m) => m.kind === "d");   // the draft is already a mark: a "drafted in 1975" sentence in the notes is the same fact (Ian, 2026-12-13, Marvin Crenshaw)
    if (note && TEAMIDX_NICK) {
      note.split(/(?<=[.!?])\s+|\n+/).forEach((sent) => {
        const ym = [...sent.matchAll(YEAR_RE)][0]; if (!ym) return;
        const yv = ym[1] || ym[2] || ym[3] || ym[4], y = yv.length === 4 ? +yv : (+yv <= NOW % 100 ? 2000 : 1900) + +yv;
        const w = EVENT_WORDS.find(([re]) => re.test(sent)); if (!w) return;
        // Drafted but never signed ("Drafted by the Boston Yanks in 1944, but did not sign"): the draft and the team's name on the timeline, no team bar, and the timeline counts as complete (Ian, 2026-12-14).
        if (w[1] === "Drafted" && /\b(?:did\s*n[o']t|didn['’]t|never|not)\s+sign(?:ed)?\b|no evidence (?:he|she|they)\s+signed/i.test(sent)) {
          const tm = (sent.match(/\b[Dd]rafted\s+by\s+(?:the\s+)?((?:[A-Z][\w.'’-]*\s+){0,3}[A-Z][\w.'’-]*(?:\s*\([^)]*\))?)/) || [])[1];
          if (!hadDraft) marks.push({ y, label: "Drafted", sub: tm || "", full: sent.trim(), kind: "d dn" });
          return;
        }
        if (hadDraft && w[1] === "Drafted") { return; }
        // Ian, 2026-12-10 (Randy Poeschl): a sentence that only rules the preseason out or guesses at it is not a Preseason event.
        if (w[1] === "Preseason" && /(?:before|prior to|until|after) [^.,]{0,30}?pre-?season|n.t\b|cannot|unknown|would be|\bretired\b/i.test(sent)) return;
        let team = (sent.match(TEAMIDX_NICK) || [])[0] || "";
        if (w[1] === "Drafted" && claim && sent.includes(claim)) team = [...new Set(sent.match(new RegExp(TEAMIDX_NICK.source, "g")) || [])].join(" & ");
        marks.push({ y, label: w[1], sub: team, full: sent.trim(), kind: "n" });
      });
    }
    // Dotted = preseason / offseason only; solid = on the active roster, practice squad, taxi squad or injured reserve in a regular season (Ian, 2026-12-10).
    // Tier 2 and 3 players: a stop is solid only when my note says so for that team (Wikipedia's plain, unstarred rows stay solid).
    const ptier = (noteTeams[0] || {}).tier || 1;
    if (ptier >= 2 && !mlb) {
      const REG = /\b(?:active roster|practice squad|taxi squad|injured reserve|IR)\b/, NEG = /(?:\bnever\b|\bnot\b|\bno\b|\bwithout\b|n['’]t\b)[^.,;]{0,25}\b(?:active roster|practice squad|taxi squad|injured reserve|IR)\b/gi;
      const sents = String(note || "").split(/(?<=[.!?])\s+|\n+/);
      const regOf = (tm) => { let cur = null; return sents.some((s) => {
        const hits = tm.nick.filter((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(s));
        const named = TEAMIDX_NICK && (s.match(TEAMIDX_NICK) || [])[0];
        if (named) cur = hits.length ? tm : null;   // a sentence naming a team sets whose sentence follows
        return (hits.length || (!named && cur === tm) || (!named && cur === null && spans.filter((x) => x.lane === "p" && x.team).length === 1)) && REG.test(s.replace(NEG, "")) && !/before the (?:regular )?season|without playing in a preseason|released (?:in|during) (?:the )?(?:preseason|camp)/i.test(s);
      }); };
      spans.forEach((x) => { if (x.lane === "p" && x.team && (x.fromNote || x.pfa || x.soft)) x.soft = !regOf(x.team); });
      // A Preseason mark for a team whose dotted bar already covers that year is the same fact: the bar carries it.
      for (let i = marks.length - 1; i >= 0; i--) { const m = marks[i];
        if (m.kind === "n" && m.label === "Preseason" && spans.some((x) => x.lane === "p" && x.soft && x.team && x.a <= m.y && m.y <= x.b && x.team.nick.includes(m.sub))) marks.splice(i, 1); }
    }
    if (spans.length + marks.length + undated.length < 2 && !spans.some((x) => x.neb)) return "";   // a lone Nebraska bar still shows (Ian: years show as a bar, not only text)
    const all = [...spans.flatMap((x) => [x.a, x.b]), ...marks.map((x) => x.y)].filter((y) => y > 1850 && y <= NOW + 1);
    if (!all.length) return "";
    // Positions are percentages, so a short career fills the width; long careers get a minimum spacing and scroll.
    const lo = Math.min(...all), hi = Math.max(...all), n = hi - lo + 1, px = (y) => ((y - lo) / n) * 100, step = n > 30 ? 10 : n > 14 ? 5 : n > 8 ? 2 : 1;
    const credit = `From Wikipedia, my research notes${pfaCareer || spans.some((x) => x.pfa) ? ` and <a href="https://www.profootballarchives.com/" target="_blank" rel="noopener">Pro Football Archives</a>` : ""}.`;
    if (vertical) return vTimeline({ spans, marks, undated, logo, NEB, credit });
    // Bars that would overlap go on another row.
    const rowsFor = (items, a, b) => { const ends = []; return items.map((it) => { let r = ends.findIndex((e) => e < a(it)); if (r < 0) r = ends.length; ends[r] = b(it); return r; }); };
    const bars = (lane) => { const it = spans.filter((x) => x.lane === lane).sort((x, y) => x.a - y.a), rows = rowsFor(it, (x) => x.a, (x) => x.b);
      return it.map((x, k) => `<div class="tl-bar ${lane}${x.neb ? " neb" : ""}${x.lg ? " lg" : ""}${x.soft ? " soft" : ""}" style="left:${px(x.a)}%;width:calc(${px(x.b + 1) - px(x.a)}% - 3px);top:${rows[k] * 30}px" title="${esc(x.label)} (${x.a}${x.b > x.a ? "–" + x.b : ""})${x.soft ? ", preseason / offseason only" : ""}${x.fromNote ? " (from my research notes)" : x.pfa ? " (year from Pro Football Archives)" : ""}">${logo(x.neb ? NEB : x.eraLogo || x.team)}<span class="tl-t">${esc(x.label)}</span></div>`).join("")
        + `<i class="tl-h" style="height:${(Math.max(-1, ...rows) + 1) * 30}px"></i>`; };
    requestAnimationFrame(() => tlFit(document.querySelector(".tl-sec")));
    const gap = Math.max(2, Math.ceil(n / 6)), ms = marks.slice().sort((x, y) => x.y - y.y), mrows = rowsFor(ms, (x) => x.y, (x) => x.y + gap);
    const cap = mrows.length ? Math.max(...mrows) + 1 : 0;
    return `<section class="wide-sec tl-sec"><h2>Career Timeline</h2><div class="tl-scroll"><div class="tl" style="min-width:${n * 12 + 60}px">
      <div class="tl-years">${Array.from({ length: n }, (_, k) => lo + k).filter((y) => y % step === 0 || (y === lo && (Math.ceil(lo / step) * step - lo) * 2 >= step)).map((y) => `<span style="left:${px(y)}%">${y}</span>`).join("")}</div>
      ${spans.some((x) => x.lane === "c") ? `<div class="tl-lane"><b class="tl-k">College</b><div class="tl-track">${bars("c")}</div></div>` : ""}
      ${spans.some((x) => x.lane === "p") ? `<div class="tl-lane"><b class="tl-k">Pro</b><div class="tl-track">${bars("p")}</div></div>` : ""}
      ${ms.length ? `<div class="tl-marks" style="height:${cap * 46}px">${ms.map((x, k) => `<div class="tl-m ${x.kind}${px(x.y) > 62 ? " r" : ""}" style="left:calc(${px(x.y) + 50 / n}% - 6px);top:${mrows[k] * 46}px"${x.full ? ` title="${esc(x.full)}"` : ""}>${x.kind === "c" ? `<i class="tl-n">${logo(NEB)}</i>` : "<i></i>"}<span><b>${esc(x.label)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}<small>${x.y}</small></span></div>`).join("")}</div>` : ""}
    </div></div>${undated.length ? `<div class="tl-undated"><b>With these teams</b> <span>(year not in my notes)</span>${undated.map((t) => `<a class="tl-team" href="#/nfl-teams/${t.slug}">${logo(t)}${esc(t.name)}</a>`).join("")}</div>` : ""}
    <p class="note">${credit} Swipe sideways for more years.</p></section>`;
  }
  // The same timeline standing up (steady player pages, wide screens; Ian 2026-12-05): years run down the left, earliest at the top,
  // each stop is a bar down its years, and its team sits to the right. Labels that would overlap are nudged apart.
  function vTimeline({ spans, marks, undated, logo, NEB, credit }) {
    // Each stop is a block with the team's name inside, in time order, its years on the left; a longer stay makes a taller block.
    // Stints at the same time follow one another, so nothing overlaps however crowded the career. The box keeps a fixed height and scrolls inside.
    const yrTxt = (a, b) => (b > a ? `${a}–${String(b).slice(-2)}` : `${a}`);
    const rows = [...spans.map((x) => ({ y: x.a, end: x.b, o: x.lane === "c" ? 0 : 2, x })), ...marks.map((m) => ({ y: m.y, end: m.y, o: 1, m }))]
      .sort((a, b) => a.y - b.y || a.o - b.o);
    let last = null;
    const html = rows.map((r) => {
      const gap = last != null && r.y > last + 1 ? Math.min(36, (r.y - last - 1) * 10) : 0;
      if (!r.m || r.m.kind !== "n") last = Math.max(last ?? r.end, r.end);
      const st = gap ? ` style="margin-top:${gap + 6}px"` : "";
      if (r.m) return `<li class="vtl-r mk"${st}${r.m.full ? ` title="${esc(r.m.full)}"` : ""}><span class="vtl-y">${r.m.y}</span><div class="vtl-m ${r.m.kind}"><i></i>${esc(r.m.label)}${r.m.sub ? ` <em>${esc(r.m.sub)}</em>` : ""}</div></li>`;
      const x = r.x, title = `${x.label} (${x.a}${x.b > x.a ? "–" + x.b : ""})${x.soft ? ", preseason / offseason only" : ""}${x.fromNote ? " (from my research notes)" : x.pfa ? " (year from Pro Football Archives)" : ""}`;
      return `<li class="vtl-r"${st} title="${esc(title)}"><span class="vtl-y">${yrTxt(x.a, x.b)}</span><div class="vtl-b ${x.lane}${x.neb ? " neb" : ""}${x.lg ? " lg" : ""}${x.soft ? " soft" : ""}" style="min-height:${30 + (x.b - x.a) * 14}px">${logo(x.neb ? NEB : x.eraLogo || x.team)}<b>${esc(x.label)}</b></div></li>`;
    }).join("");
    return `<section class="vtl" aria-label="Career timeline"><div class="st-k">Career timeline</div>
      <div class="vtl-box st-scroll" tabindex="0"><ol class="vtl-list">${html}</ol>
      ${undated.length ? `<p class="vtl-und">Also with ${undated.map((t) => `<a href="#/nfl-teams/${t.slug}">${esc(t.name)}</a>`).join(", ")} (year not in my notes)</p>` : ""}
      <p class="note">${credit}</p></div></section>`;
  }
  // Bars too short for their name are widened just enough to hold it (the start year stays true; a bar at the far right is nudged left), then stacked by pixel overlap so bars never collide.
  function tlFit(sec) {
    if (!sec) return;
    sec.querySelectorAll(".tl-track").forEach((tr) => {
      const W = tr.clientWidth; if (!W) return;
      const items = [...tr.querySelectorAll(".tl-bar")].map((b) => {
        if (!b.dataset.l) b.dataset.l = parseFloat(b.style.left);
        b.style.minWidth = ""; b.style.left = b.dataset.l + "%";
        const t = b.querySelector(".tl-t"), w = b.offsetWidth, need = t && t.scrollWidth > t.clientWidth + 1 ? w + (t.scrollWidth - t.clientWidth) + 1 : w;
        let l = b.dataset.l / 100 * W;
        if (need > w) { b.style.minWidth = need + "px"; if (l + need > W) { l = Math.max(0, W - need); b.style.left = l + "px"; } }
        return { b, l, r: l + need };
      }).sort((x, y) => x.l - y.l);
      const ends = [];
      items.forEach((it) => { let r = ends.findIndex((e) => e + 4 < it.l); if (r < 0) r = ends.length; ends[r] = it.r; it.b.style.top = r * 30 + "px"; });
      const h = tr.querySelector(".tl-h"); if (h) h.style.height = Math.max(1, ends.length) * 30 + "px";
    });
  }
  if (!window._tlResize) { window._tlResize = 1; let tm; window.addEventListener("resize", () => { clearTimeout(tm); tm = setTimeout(() => tlFit(document.querySelector(".tl-sec")), 150); }); }
  let TEAMIDX_NICK = null;
  const HOF_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v3a5 5 0 0 1-10 0V4zM7 5H4v1a3 3 0 0 0 3 3M17 5h3v1a3 3 0 0 1-3 3M12 12v4M8 20h8M9 20l1-4h4l1 4"/></svg>`;
  // Signature showcase (config "signatures", Ian's request): the signature's ink lifted out of one autograph scan and shown
  // as a glowing red neon sign on black. Done on screen only, in a canvas; the scan itself is never changed. Just a picture, not a link.
  // Per player: id (scan), box [left, top, width, height] as fractions, ar (scan width / height),
  // ink "blue" (blue marker), "red" (red Sharpie), "dark" (black marker: darker than the card around it),
  // "black" (very dark ink on white; t ~150), "purple" (purple Sharpie: ignores a gray box border),
  // "gray" (black/gray marker on a colored card: only colorless dark ink counts; t ~110) or "both",
  // t (ink threshold), w (scan width to load; Fan Day sheets use 2000), grow (thicken strokes, pixels).
  // Fan Day sheets (config "fanDay"): the player's own box from a multi-signed sheet, cropped on screen only (files
  // untouched). Tap to open the whole sheet.
  function fanDayOf(slug) {   // the newest Fan Day box for this player
    return ((DATA.site.fanDay || {})[slug] || []).map((g) => ({ g, c: CARDS.find((x) => x.id === g.id) })).filter((x) => x.c)
      .sort((a, b) => (b.c.year || 0) - (a.c.year || 0))[0] || null;
  }
  function fanDayCrop({ g, c }, name) {
    const [x, y, w, h] = g.box, pos = (v, s) => (s >= 1 ? 0 : (v / (1 - s)) * 100);
    return `<button type="button" class="fd-item" data-i="${c.i}" aria-label="${esc(name)}'s autograph on ${esc(c.name)}. Opens the whole sheet.">
      <span class="fd-crop" style="aspect-ratio:${((w * (g.ar || 1.3)) / h).toFixed(3)};background-image:url('${img(c.id, c.rk, 1600)}');background-size:${(100 / w).toFixed(2)}% ${(100 / h).toFixed(2)}%;background-position:${pos(x, w).toFixed(2)}% ${pos(y, h).toFixed(2)}%"></span></button>`;
  }
  // A small Fan Day crop for list thumbnails (team pages, Husker Bios), where a player has no card scan of his own.
  // The sheet is loaded only when its row scrolls into view (data-bg, see fdLazy below), and only as wide as the crop needs:
  // the crop is at most ~150px wide on screen, so the sheet needs about 2 x 150 / (the crop's width as a fraction of the sheet) pixels.
  function fdThumb(slug, size) {
    const f = fanDayOf(slug); if (!f) return "";
    const { g, c } = f, [x, y, w, h] = g.box, pos = (v, s) => (s >= 1 ? 0 : (v / (1 - s)) * 100);
    return `<span class="fd-crop fd-th" style="--ar:${((w * (g.ar || 1.3)) / h).toFixed(3)};aspect-ratio:${((w * (g.ar || 1.3)) / h).toFixed(3)};background-size:${(100 / w).toFixed(2)}% ${(100 / h).toFixed(2)}%;background-position:${pos(x, w).toFixed(2)}% ${pos(y, h).toFixed(2)}%" data-bg="${esc(img(c.id, c.rk, size || Math.min(1600, Math.max(400, Math.ceil(300 / w / 100) * 100))))}"></span>`;
  }
  // The scan a small player preview shows: a Fan Day autograph replaces a scan that is not an autograph (tier above 7), as on the hub and the bio page.
  const pmScan = (p, sport = p.sport) => { const sc0 = p.have ? bestScan(p.name, sport) : null; return sc0 && fanDayOf(p.slug) && playerPhotoTier(sc0, p.name) > 7 ? null : sc0; };
  const pmPh = (sc, slug) => { const fd = !sc && fdThumb(slug);
    return fd ? `<span class="pm-ph land fd">${fd}</span>` : `<span class="pm-ph">${sc ? `<img alt="" loading="lazy" src="${img(sc.id, sc.rk, 160)}" onload="thumbFit(this)">` : ""}</span>`; };
  const fdLabel = (c) => (c.name.match(/^\d{4}\s+Husker Fan Day/i) || [c.name])[0];
  function signatureHTML(slug, name) {
    const g = (DATA.site.signatures || {})[slug]; if (!g || !g.box || !g.src) return "";   // only saved, reviewed images (assets/signatures/); the site no longer lifts ink from a scan on demand (Ian, 2026-12-10)
    const c = {};
    const [, , w, h] = g.box, ar = g.ar || 0.7;
    requestAnimationFrame(() => drawNeon(slug, c, g));
    return `<div class="sig-panel" role="img" aria-label="${esc(name)}'s signature">
      <canvas class="sig-neon" id="sig-${esc(slug)}" style="aspect-ratio:${((w * ar) / h).toFixed(3)}" aria-hidden="true"></canvas></div>`;
  }
  function drawNeon(slug, c, g) {
    const cv = document.getElementById("sig-" + slug); if (!cv) return;
    const im = new Image(); im.crossOrigin = "anonymous";
    im.onload = () => {
      const [x, y, w, h] = g.box, sx = x * im.naturalWidth, sy = y * im.naturalHeight, sw = w * im.naturalWidth, sh = h * im.naturalHeight;
      const W = 900, H = Math.round((W * sh) / sw);
      const cx = document.createElement("canvas"); cx.width = W; cx.height = H;
      const t = cx.getContext("2d", { willReadFrequently: true }); t.drawImage(im, sx, sy, sw, sh, 0, 0, W, H);
      let d; try { d = t.getImageData(0, 0, W, H); } catch (e) { return; }
      const px = d.data, N = W * H, lum = new Float32Array(N), m = new Float32Array(N);
      for (let k = 0; k < N; k++) lum[k] = 0.299 * px[4 * k] + 0.587 * px[4 * k + 1] + 0.114 * px[4 * k + 2];
      // "Darker than the card around it": compare with a wide box blur of the brightness (the local background).
      let bg = null;
      if (g.ink === "dark" || g.ink === "both") {
        const R = 24, I = new Float64Array((W + 1) * (H + 1));
        for (let yy = 0; yy < H; yy++) { let row = 0; for (let xx = 0; xx < W; xx++) { row += lum[yy * W + xx]; I[(yy + 1) * (W + 1) + xx + 1] = I[yy * (W + 1) + xx + 1] + row; } }
        bg = new Float32Array(N);
        for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
          const a = Math.max(0, xx - R), b = Math.max(0, yy - R), e = Math.min(W, xx + R + 1), f = Math.min(H, yy + R + 1);
          bg[yy * W + xx] = (I[f * (W + 1) + e] - I[b * (W + 1) + e] - I[f * (W + 1) + a] + I[b * (W + 1) + a]) / ((e - a) * (f - b));
        }
      }
      const th = g.t || 40;
      for (let k = 0; k < N; k++) {
        const blue = (px[4 * k + 2] - (px[4 * k] + px[4 * k + 1]) / 2) * 1.6, dark = bg ? bg[k] - lum[k] : 0;
        const red = (px[4 * k] - (px[4 * k + 1] + px[4 * k + 2]) / 2) * 1.6;
        const sc = g.ink === "dark" ? dark : g.ink === "black" ? 255 - lum[k] : g.ink === "gray" ? (Math.max(px[4 * k], px[4 * k + 1], px[4 * k + 2]) - Math.min(px[4 * k], px[4 * k + 1], px[4 * k + 2]) < 45 ? 255 - lum[k] : 0) : g.ink === "purple" ? ((px[4 * k] + px[4 * k + 2]) / 2 - px[4 * k + 1]) * 2.4 : g.ink === "red" ? red : g.ink === "both" ? Math.max(blue, dark) : blue;
        m[k] = Math.min(1, Math.max(0, (sc - th) / 30));
      }
      // Drop specks (foil sparkle, printed patterns): pieces of ink smaller than 0.15% of the area.
      const lab = new Int32Array(N), keep = new Uint8Array(N + 1), stack = new Int32Array(N); let n = 0;
      for (let k = 0; k < N; k++) {
        if (m[k] < 0.5 || lab[k]) continue;
        n++; let sp = 0, size = 0; stack[sp++] = k; lab[k] = n;
        while (sp) { const q = stack[--sp]; size++; const qx = q % W;
          for (const r of [q - W, q + W, qx > 0 ? q - 1 : -1, qx < W - 1 ? q + 1 : -1]) if (r >= 0 && r < N && !lab[r] && m[r] >= 0.5) { lab[r] = n; stack[sp++] = r; } }
        keep[n] = size >= (g.minArea || 0.0015) * N ? 1 : 0;   // minArea: smaller, to keep an i-dot on a clean image
      }
      // Soft edges stay only next to kept ink.
      const near = (k) => { const kx = k % W; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = kx + dx, r = k + dy * W + dx; if (xx >= 0 && xx < W && r >= 0 && r < N && keep[lab[r]]) return true; } return false; };
      for (let k = 0; k < N; k++) if (m[k] > 0 && !(lab[k] && keep[lab[k]]) && !near(k)) m[k] = 0;
      // grow: thicken the strokes by this many pixels (bold markers look thin at this size otherwise).
      for (let n = 0; n < (g.grow || 0); n++) {
        const src = m.slice();
        for (let k = 0; k < N; k++) { const kx = k % W; let v = src[k];
          if (kx > 0) v = Math.max(v, src[k - 1]); if (kx < W - 1) v = Math.max(v, src[k + 1]);
          if (k >= W) v = Math.max(v, src[k - W]); if (k < N - W) v = Math.max(v, src[k + W]); m[k] = v; }
      }
      // Anti-aliasing: soften each stroke's edge by one pixel (thickened strokes otherwise show stair steps).
      { const src = m.slice();
        for (let k = 0; k < N; k++) { const kx = k % W; let sum = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = kx + dx, r = k + dy * W + dx;
            if (xx >= 0 && xx < W && r >= 0 && r < N) { sum += src[r] * (dx || dy ? 1 : 2); n += dx || dy ? 1 : 2; } }
          m[k] = sum / n; } }
      // The tube: hot pinkish-white in the middle of each stroke, red toward its edges.
      const core = new Float32Array(N);
      for (let k = 0; k < N; k++) { if (m[k] < 0.5) continue; const kx = k % W; let lo = 1;
        for (let dy = -2; dy <= 2 && lo > 0; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = kx + dx, r = k + dy * W + dx; lo = Math.min(lo, xx >= 0 && xx < W && r >= 0 && r < N ? m[r] : 0); }
        core[k] = lo; }
      const out = t.createImageData(W, H), o = out.data;
      for (let k = 0; k < N; k++) { const a = m[k]; if (!a) continue; const cc = core[k];
        o[4 * k] = 255; o[4 * k + 1] = Math.round(40 + 190 * cc); o[4 * k + 2] = Math.round(30 + 180 * cc); o[4 * k + 3] = Math.round(255 * a); }
      cv.width = W; cv.height = H; cv.getContext("2d").putImageData(out, 0, 0); cv.classList.add("on");
    };
    im.src = g.src;   // a signature image that was cleaned, reviewed and saved in assets/signatures/
  }
  function player(slug) {
    setNav("nfl-huskers");
    loadHub(() => Promise.all([backText(), nflTeamData().then((t) => (NFLTEAMS_LIST = t)), sportLogosData(), new Promise((ok) => loadPositions(ok))]).then(([CB]) => {
      const p = (PLAYERS.players || []).find((x) => x.slug === slug);
      const row = allPlayers().find((x) => x.slug === slug);
      if (!p && !row) return notFound();
      const info = { ...(row || {}), ...(p || {}), ...live(row) }, w = (p && p.wiki) || null, hof = hofFor(info), chof = hofFor(info, true), pro = PROHOF[slug];
      if (!TEAMIDX_NICK && NFLTEAMS_LIST) TEAMIDX_NICK = new RegExp(`\\b(${NFLTEAMS_LIST.flatMap((t) => t.nick).join("|")})\\b`);
      const football = (info.sport || "football") === "football";
      setTitle(info.name);
      if (info.back && info.back.startsWith("#/checklist/")) setNav(info.back.slice(2));
      const back = info.back || "#/nfl-huskers", backLabel = info.backLabel || "Husker Bios";
      const sport = info.sport || "football";
      const scans = scansFor(info.name, sport);
      // A Husker with his own collection on the site (Alex Gordon): show one of those autographs and link to it.
      const pcIdx = SECTIONS.findIndex((x) => norm(x.title) === norm(info.name));
      const pc = pcIdx >= 0 ? sectionCards(pcIdx) : [];
      const hero = info.have ? bestScan(info.name, sport) || pc.find((c) => c.tags.has("auto")) || null : null;
      const sec = (w && w.sections) || {};
      const pick = (label) => Object.values(sec).flat().find((r) => r.length === 2 && r[0] === label);
      // Baseball infoboxes put position, birth and bats/throws in single lines under the team heading.
      const lines = [...((w && w.facts) || []), ...Object.values(sec).flat()].filter((r) => r.length === 1).map((r) => r[0]);
      const line = (re) => (lines.find((t) => re.test(t)) || "").replace(re, "").trim();
      // Active players' first heading is their team, with the position as its first line; retired players' isn't.
      const [firstKey, firstSec = []] = Object.entries(sec)[0] || [];
      const looksLikePos = (t) => t && !/[:\d]/.test(t) && t.length < 60;
      const bbPos0 = football ? "" : (firstKey && !/debut|statistics|teams|appearance/i.test(firstKey) && firstSec[0] && firstSec[0].length === 1 && looksLikePos(firstSec[0][0]) ? firstSec[0][0]
        : (((w && w.facts) || []).find((r) => r.length === 1 && looksLikePos(r[0])) || [""])[0]);
      // A coach or manager's infobox says only "Coach" (Cody Asche, Ian 2026-12-05): his playing positions come from the intro's first sentence instead, in the order it names them.
      const bbPos = !football && /^(?:assistant |associate |bench |hitting |pitching |base |first base |third base )?(?:coach|manager|scout|instructor|coordinator|director)\b/i.test(bbPos0)
        ? [...new Set(((((w && w.intro) || "").split(/(?<=\.)\s/)[0]).match(/\b(?:first|second|third) baseman|shortstop|catcher|pitcher|(?:left|center|right) fielder|outfielder|infielder|designated hitter/gi) || []).map((x) => x.toLowerCase()))].map((x, i) => (i ? x : x)).join(" / ") || bbPos0
        : bbPos0;
      const debut = Object.entries(sec).find(([k]) => /debut$/i.test(k));
      // The College line can list several schools, e.g. "LSU (2019–2021)Nebraska (2022)".
      const schools = [...((pick("College") || [])[1] || "").matchAll(/([^()\n]+?)\s*\(([^)]*)\)/g)].map((m) => [m[1].trim(), m[2].trim()]);
      // Nebraska years: Wikipedia's range when its last year agrees with my final season; otherwise (or with no range) my final season only.
      const myFinal = info.year || info.finalYear, wikiNeb = (schools.find(([n]) => /nebraska/i.test(n)) || [])[1] || "";
      const wikiLast = Math.max(0, ...(wikiNeb.match(/(?:19|20)\d{2}/g) || []).map(Number)), useWiki = wikiLast && (!myFinal || +myFinal === wikiLast);
      // rosterYears: CollegeFootballData roster seasons (scripts/build_roster_years.py), used only for players with no Wikipedia range or letter years.
      // One Nebraska range per page: the stat box, the Hall of Fame card and the career timeline all read this value.
      // Card-back college years (baseball) widen the Nebraska range too.
      const cardCollegeYrs = !football && p && p.baseballStats ? p.baseballStats.tables.filter((t) => t.level === "College").flatMap((t) => t.rows.map((r) => +r[0]).filter((y) => y > 1900)) : [];
      // "2022-2025" and "1936, 1938-1940" from the checklist: en dashes, same look as the other sources. It ranks first (Ian, 2026-12-04).
      const chkNeb = String(info.chkNeb || "").replace(/(\d)\s*-\s*(\d)/g, "$1–$2").trim();
      // "Wyoming 2020-2021; Texas 2022-2023" becomes "Wyoming (2020–2021), Texas (2022–2023)", the shape the Also played at line and the timeline read.
      const chkAlso = String(info.chkSchools || "").split(";").map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^(.*?)\s+((?:19|20)\d{2}.*)$/); return m ? `${m[1]} (${m[2].replace(/(\d)\s*-\s*(\d)/g, "$1–$2")})` : x; }).join(", ");
      const nebStr = chkNeb || (info.collegeNote && info.collegeNote.nebraska) || nebYears(useWiki ? wikiNeb : "", [...(((info.letters || {})[sport]) || info.rosterYears || []), ...cardCollegeYrs]);
      // The final season is the Nebraska range's last year (Ian, 2026-11-26), so the box shows only when there is no range. The spreadsheet's Last Year can be a pro year.
      const nebLast = Math.max(0, ...(nebStr.match(/(?:19|20)\d{2}/g) || []).map(Number));
      // Hand-written "also" line (data/college-notes.json): its schools join the timeline, and a school with an alsoLinks URL is linked.
      const alsoNote = chkAlso || (info.collegeNote && info.collegeNote.also) || "", alsoLinks = (info.collegeNote && info.collegeNote.alsoLinks) || {};
      const alsoSchools = [...alsoNote.matchAll(/([^(),]+?(?:\s*\((?![^)]*\d{4})[^)]*\))?)\s*\(([^)]*)\)/g)].map((m) => [m[1].trim(), m[2].trim()]).filter(([n]) => !/nebraska/i.test(n));
      const alsoHtml = alsoNote && Object.keys(alsoLinks).length ? { html: alsoNote.split(/,\s*(?![^()]*\))/).map((part) => { const n = Object.keys(alsoLinks).find((k) => part.startsWith(k)); return n ? `<a href="${esc(alsoLinks[n])}" target="_blank" rel="noopener">${esc(n)}</a>${esc(part.slice(n.length))}` : esc(part); }).join(", ") } : "";
      // ProBallers id: the spreadsheet's ProBallers column (config/private-lists.json proballersRange), else config/site.json proballers.ids.
      const pbId = (DATA.site.proballers?.ids || {})[slug] || (((CHECK.lists.find((x) => x.slug === (row && row.listSlug)) || {}).proballers || {})[(row && row.name) || info.name]);
      const hb = HUSKBIO[slug] || {};   // huskers.com roster page (data/huskers-bio.json): last fallback, blanks only
      const hbHome = (hb.Hometown || "").replace(/\s*\/.*$/, "");
      const pfa0 = PFABIO[slug] ? { ...PFABIO[slug], hs: PFABIO[slug]["High School"] } : {};
      const pfa = { ...pfa0, Position: pfa0.Position || hb.Position, Height: pfa0.Height || hb.Height, Weight: pfa0.Weight || (hb.Weight || "").replace(/\s*lbs?\.?$/i, ""), Born: pfa0.Born || hb.Born };
      const facts = [["Position", titlePos(info.position || (pick("Position") || [])[1] || bbPos || pfa.Position, info.sport)], [myFinal === "Active" ? "Nebraska roster" : "Final season at Nebraska", !nebLast && myFinal ? (myFinal === "Active" ? "Current" : myFinal) : ""],
        ["Nebraska years", nebStr],
        // A player who lettered in another sport too (multiSport in data/letter-aliases.json): a timeline for each.
        ...Object.entries(info.letters || {}).filter(([sp]) => sp !== sport).map(([sp, ys]) => [`Nebraska ${sp} years`, yearRanges([...new Set(ys)].sort((x, y) => x - y))]),
        // No "Also played at" box (Ian, 2026-12-05): the career timeline already shows those schools.
        ["NFL draft", (pick("NFL draft") || [])[1] || (football && TEAMDRAFTS[slug]) || (football && pfa.Draft) || ""], ["NBA draft", (pick("NBA draft") || [])[1]], ["MLB draft", (pick("MLB draft") || [])[1]],
        [debut ? debut[0] : "", debut ? (debut[1][0] || [])[0] : ""],
        ["NFL games", football ? info.games || info.nflGames : ""], ["Born", (pick("Born") || [])[1] || line(/^Born:\s*/) || pfa.Born], ["Died", (pick("Died") || [])[1] || pfa.Died],
        ["Bats / throws", line(/^(?=Bat(?:s|ted):)/).replace(/Bat(?:s|ted):\s*/, "").replace(/\s*Thr(?:ows|ew):\s*/, " / ")],
        ...Object.entries(sec).filter(([k]) => /^Last .*appearance$/i.test(k)).map(([k, v]) => [k, (v[0] || [])[0]]),
        ["High school", (pick("High school") || [])[1] || pfa.hs], ["Height / weight", [(pick("Listed height") || [])[1], (pick("Listed weight") || [])[1]].filter(Boolean).join(" · ") || [pfa.Height && pfa.Height.replace(/^(\d+)-(\d+)$/, "$1 ft $2 in"), pfa.Weight && /^\d+$/.test(pfa.Weight) ? pfa.Weight + " lb" : ""].filter(Boolean).join(" · ")]]
        .filter(([k, v]) => v && String(v).trim() && !(/draft$/i.test(k) && /undrafted/i.test(String(v))));   // no "undrafted" box (Ian, 2026-12-04)
      // What Ian's custom card backs add (data/card-text.json, "player": this page): facts join the facts grid,
      // stats get a box next to the other stats, and his write-up leads the bio. Marked ★ so sources stay clear.
      // A card about several players ("people") gives each his own part. Several cards often repeat the same write-up
      // or facts: each is shown once, and a card's fact never repeats one the page already has (e.g. "Born").
      // His own cards come before group cards. Per kind of fact (any "Statistics…" line counts as one kind) the fullest
      // version is kept. Only write-ups go in the bio (a back with only an authenticity note adds nothing here).
      const mine = Object.values(CB || {}).flatMap((e) => (!e ? [] : e.people ? e.people.map((q) => ({ ...q, group: true })) : [e]))
        .filter((e) => e.player === slug).sort((a, b) => !!a.group - !!b.group);
      const haveKey = new Set(facts.map(([k]) => k.toLowerCase())), kind = (k) => (/stat/i.test(k) ? "stats" : k.toLowerCase()), best = new Map();
      mine.forEach((e) => (e.facts || []).filter((r) => r.length === 2).forEach(([k, v]) => {
        if (haveKey.has(k.toLowerCase()) || /^(nebraska class|home)$/i.test(k.trim())) return;   // no "Home" box (Ian, 2026-12-06)
        const b = best.get(kind(k)); if (!b || String(v).length > String(b[1]).length) best.set(kind(k), [k, v, true]); }));
      facts.push(...best.values());
      const cardStats = mine.map((e) => e.stats).filter((st) => st && (st.rows || []).length > 1);
      const ianBio = [...new Set(mine.flatMap((e) => String(e.story || "").split(/\n\n+/)).map((t) => t.trim()).filter((t) => t && !/^This custom art card is designed as an homage/i.test(t)))].join("\n\n");   // each paragraph once; the card-design line stays on the card back only (Ian, 2026-12-06)
      const statKey = Object.keys(sec).find((k) => /statistics/i.test(k));
      // A list section, in whichever name this sport's infobox uses; "2022–2024 | Team" rows read as "Team (2022–2024)".
      const list = (...ks) => { const k = ks.find((x) => sec[x] && sec[x].length); return k ? sec[k].map((r) => `<li>${esc((r.length === 2 ? `${r[1].replace(/^→\s*/, "↳ ")} (${r[0]})` : r[0]).replace(/\s*\n\s*/g, " · "))}</li>`).join("") : ""; };
      const teams = list("Career history", "Playing", "Teams"), awards = list("Awards and highlights", "Career highlights and awards", "Career highlights");
      // Coaches (custom-card pages such as Tom Osborne): their coaching career, as Wikipedia lists it. Older infoboxes put
      // playing and coaching years together under "Football", with the "Position" row between them: coaching is what follows it.
      const fb = sec["Football"] || [], posAt = fb.findIndex((r) => r[0] === "Position");
      const coachRows = [sec["Coaching"], sec["Coaching career (HC unless noted)"], sec["Coaching career"], fb.length ? fb.slice(posAt + 1) : null]
        .find((r) => r && r.length) || [];
      const coaching = info.card ? coachRows.filter((r) => r[0] !== "Position").map((r) => `<li>${esc((r.length === 2 ? `${r[1]} (${r[0]})` : r[0]).replace(/\s*\n\s*/g, " · "))}</li>`).join("") : "";
      const statsLink = (football || sport === "baseball") && /^https?:\/\//i.test(info.link || "") ? info.link :   // baseball: the Baseball Cube link on the name in my MLB list (Ian, 2026-12-04)
         w && w.statsLink ? w.statsLink.url : "";
      const college = p && p.college;
      const DEF = /defensive|linebacker|cornerback|safety|end\b|tackle/i;
      const CATS = [["games", "Games", ["G", "GS", "RECORD"]], ["passing", "Passing", ["COMPLETIONS", "ATT", "PCT", "YDS", "YPA", "TD", "INT", "LONG", "RTG"]],
        ["rushing", "Rushing", ["CAR", "YDS", "YPC", "LONG", "TD", "GAIN", "LOSS"]], ["receiving", "Receiving", ["REC", "YDS", "YPR", "LONG", "TD"]],
        ["totalOffense", "Total offense", ["PLAYS", "YDS", "AVG"]],
        ["defensive", "Defense", ["TOT", "SOLO", "AST", "TFL", "TFL YDS", "SACKS", "SACK YDS", "QB HUR", "PD", "PDEF", "FF", "FR", "FR YDS", "BLK", "SAF", "TD"]],
        ["interceptions", "Interceptions", ["INT", "YDS", "AVG", "TD"]], ["kickReturns", "Kick returns", ["NO", "YDS", "AVG", "LONG", "TD"]],
        ["puntReturns", "Punt returns", ["NO", "YDS", "AVG", "LONG", "TD"]], ["kicking", "Kicking", ["FGM", "FGA", "PCT", "LONG", "XPM", "XPA", "PTS", "1-19", "20-29", "30-39", "40-49", "50+"]],
        ["punting", "Punting", ["NO", "YDS", "YPP", "LONG", "IN 20", "TB", "FC", "BLK"]], ["scoring", "Scoring", ["TD", "XP1", "XP2", "FG", "SAF", "TP"]], ["allPurpose", "All-purpose yards", ["RUSH", "REC", "PR", "KR", "INT", "YDS"]]];
      const LABEL = { TOT: "TCKL", COMPLETIONS: "CMP", "QB HUR": "QBH", XP1: "XP", XP2: "2PT", TP: "PTS", RECORD: "W-L" };
      // Career row: the sources give season lines, so counts are added up ("made-tried" pairs on each side), LONG is the best season's, and
      // rates are worked out from the seasons that recorded both numbers.
      // Passing completion percentage reads "57.1%" everywhere (Ian, 2026-12-26).
      const pctText1 = (v) => { const n = parseFloat(v); return isNaN(n) ? v : ((/^(0?\.|0$|1(\.0+)?$)/.test(String(v)) ? n * 100 : n)).toFixed(1) + "%"; };
      // The same in a Wikipedia table: find the passing group's completion percentage column and format its numbers.
      const pctColumn = (rows) => {
        const g = rows.findIndex((r) => r.some(([v]) => /^passing$/i.test(v))), sub = rows[g + 1];
        if (g < 0 || !sub) return rows;
        const at = rows[g].findIndex(([v]) => /^passing$/i.test(v)), start = rows[g].slice(0, at).reduce((a, [, n]) => a + n, 0);
        const cmp = sub.findIndex(([v]) => /^(cmp|comp)$/i.test(v)), pct = sub.findIndex(([v]) => /^(pct|cmp%|comp%)$/i.test(v));
        if (cmp < 0 || pct < 0) return rows;
        const col = start + pct - cmp;
        return rows.map((r, i) => { if (i <= g + 1) return r; let j = 0; return r.map(([v, n]) => { const here = j === col && n === 1; j += n; return [here && /^\d*\.?\d+$/.test(v) ? pctText1(v) : v, n]; }); });
      };
      const careerRow = (key, cols, rows) => {
        const has = (r, k) => r[k] !== undefined && r[k] !== "", n = (r, k) => parseFloat(String(r[k] ?? "").replace(/,/g, "")) || 0, sum = (k, rs = rows) => rs.reduce((a, r) => a + n(r, k), 0);
        const t = {}; cols.forEach((k) => { const v = rows.filter((r) => has(r, k)).map((r) => String(r[k]));
          t[k] = k === "RECORD" ? v.reduce((a, x) => { const b = x.split("-"); return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] || 0) + (+b[i] || 0)); }, []).join("-") : k === "LONG" ? Math.max(...rows.map((r) => n(r, k))) : v.length && v.every((x) => /^\d+-\d+$/.test(x)) ? v.reduce((a, x) => x.split("-").map((y, i) => a[i] + +y), [0, 0]).join("-") : sum(k); });
        const div = (top, bot, d, mult = 1) => { const rs = rows.filter((r) => has(r, top) && has(r, bot)), b = sum(bot, rs); return (b ? (sum(top, rs) * mult) / b : 0).toFixed(d); };
        if (t.PCT !== undefined) t.PCT = key === "passing" ? pctText1(div("COMPLETIONS", "ATT", 3)) : div("FGM", "FGA", 3);
        if (t.YPA !== undefined) t.YPA = div("YDS", "ATT", 1);
        if (t.RTG !== undefined) t.RTG = (t.ATT ? (8.4 * t.YDS + 330 * t.TD - 200 * t.INT + 100 * t.COMPLETIONS) / t.ATT : 0).toFixed(1);
        if (t.YPC !== undefined) t.YPC = div("YDS", "CAR", 1);
        if (t.YPR !== undefined) t.YPR = div("YDS", "REC", 1);
        if (t.YPP !== undefined) t.YPP = div("YDS", "NO", 1);
        if (t.AVG !== undefined) t.AVG = div("YDS", key === "interceptions" ? "INT" : key === "totalOffense" ? "PLAYS" : "NO", 1);
        return cols.map((k, i) => `<td${i ? "" : ' class="gs"'}>${esc(Number.isInteger(t[k]) || typeof t[k] === "string" ? t[k] : Math.round(t[k] * 10) / 10)}</td>`).join("");
      };
      // Seasons Wikipedia has that the compiled stats don't (other schools, mostly) go into the same table (Ian, 2026-12-26: one
      // table per player, nothing unique dropped). wikiSeasons turns a Wikipedia college table into { y, school, note, data } cLines.
      const wikiSeasons = (t) => {
        const out = []; let head = null, sub = null, school = "";
        let prev = null;
        for (const r of t.rows) {
          const first = String((r[0] || [""])[0]).trim(), above = prev;
          prev = r;
          if (r.length === 1) { if (!/statistics/i.test(first)) school = first.replace(/ (Cardinal|Cornhuskers)$/, ""); continue; }
          if (/^(season|year)$/i.test(first)) {
            // Some tables put the group headings ("Passing", "Rushing") on their own row above the column names.
            const span = (x) => x.reduce((a, [, n]) => a + n, 0);
            if (above && !String(above[0][0]).trim() && above[0][1] === 1 && above.some(([, n]) => n > 1) && span(above) === span(r)) { head = [r[0], ...above.slice(1)]; sub = r.slice(1); }
            else head = r;
            continue;
          }
          if (!/^\d{4}/.test(first)) { if (head && !out.length && !/career|total/i.test(first)) sub = r; continue; }
          if (!head) continue;
          // Column names with the heading above each: games columns are recognized by name, the rest fill the groups in order.
          const subs = (sub || []).map((c) => c[0]), cols = [];
          const spare = subs.length - head.reduce((a, [, n]) => a + (n > 1 ? n : 0), 0);
          let k = 0;
          const isGames = (v) => /^(g|gp|gs|starts|record|games)$/i.test(v);
          head.forEach(([v, n]) => {
            if (n === 1) { cols.push(["", /^games$/i.test(v) && spare > 0 && /^gp$/i.test(subs[k]) ? subs[k++] : v]); return; }
            for (let i = 0; i < n; i++) { while (isGames(subs[k] || "") && !/^games$/i.test(v)) cols.push(["", subs[k++]]); cols.push([v, subs[k++] || ""]); }
          });
          const line = { y: first.slice(0, 4), school, note: "", data: {} };
          let j = 0;
          for (const [v, n] of r) {
            const [group, label] = cols[j] || ["", ""], g = group.toLowerCase(), l = label.toLowerCase(), val = String(v).replace(/,/g, "").replace(/[−–]/g, "-").trim();
            j += n;
            if (/^(season|year)$/.test(l)) continue;
            if (/^(team|school)$/.test(l)) { line.school = v; continue; }
            if (/redshirt|did not play|^dnp$/i.test(val)) { line.note = v; continue; }
            if (!val || /^[—–-]+$/.test(val)) continue;
            const put = (cat, key, x = val) => { (line.data[cat] = line.data[cat] || {})[key] = x; };
            if (l === "g" || l === "gp" || l === "games") put("games", "G");
            else if (l === "gs" || l === "starts") put("games", "GS");
            else if (l === "record") put("games", "RECORD");
            else if (/^passing/.test(g)) { const key = { cmp: "COMPLETIONS", comp: "COMPLETIONS", att: "ATT", pct: "PCT", yds: "YDS", yards: "YDS", avg: "YPA", "y/a": "YPA", td: "TD", int: "INT", rtg: "RTG", rate: "RTG", rating: "RTG" }[l];
              if (key) put("passing", key, key === "PCT" ? (parseFloat(val) / 100).toFixed(3) : val); }
            else if (/^(rushing|receiving)/.test(g)) { const rush = /^rush/.test(g), key = { att: "CAR", rec: "REC", yds: "YDS", yards: "YDS", avg: rush ? "YPC" : "YPR", lng: "LONG", td: "TD" }[l];
              if (key) put(rush ? "rushing" : "receiving", key); }
            else if (l === "int") put("interceptions", "INT");
            else if (l === "sacks-yards") { const m = val.match(/-(\d+)$/); if (m && +m[1]) put("defensive", "SACK YDS", m[1]); }
            else { const key = { solo: "SOLO", ast: "AST", tot: "TOT", tfl: "TFL", sacks: "SACKS", pd: "PD", pbu: "PD", pdef: "PDEF", ff: "FF", fr: "FR" }[l]; if (key) put("defensive", key); }
          }
          out.push(line);
        }
        return out;
      };
      // One table for the whole college career: a row per season, the categories side by side under their own headings.
      const cLines = Object.keys(college || {}).sort().map((y) => ({ y, school: "Nebraska", note: "", data: college[y] }));
      const wikiLines = college && p.collegeSource === "husker-research" ? (p.collegeTables || []).flatMap(wikiSeasons) : [];
      // A table that names no school is the Nebraska one for any year the compiled stats have.
      wikiLines.forEach((x) => { if (!x.school && college[x.y]) x.school = "Nebraska"; });
      const played = (x) => x.school !== "Nebraska" || !college[x.y];
      const otherSchools = wikiLines.some((x) => played(x) && Object.values(x.data).some((c) => Object.values(c).some((v) => /^[1-9]/.test(v))));
      if (otherSchools) {
        const compiled = [...cLines];
        wikiLines.forEach((w2) => {
          // Also the same season when the yardage matches exactly: Wikipedia sometimes names the old school on the Nebraska year.
          const mine = compiled.find((x) => x.y === w2.y && (w2.school === "Nebraska" || ["passing", "rushing", "receiving"].some((c) => +((w2.data[c] || {}).YDS) > 0 && +((w2.data[c] || {}).YDS) === +((x.data[c] || {}).YDS))));
          if (!mine) { cLines.push(w2); return; }
          // Same season: the compiled number wins, Wikipedia only fills what it doesn't have (win-loss record, an extra column).
          const data = { ...mine.data };
          Object.entries(w2.data).forEach(([cat, vals]) => { data[cat] = { ...vals, ...data[cat] }; });
          mine.data = data;
        });
        cLines.sort((a, b) => a.y - b.y);
      }
      const tableSchools = otherSchools ? [...new Set(cLines.map((x) => x.school))] : [];
      const groups = CATS.map(([key, title, order]) => ({ key, title, cols: order.filter((k) => cLines.some((x) => x.data[key] && x.data[key][k] !== undefined)) })).filter((g) => g.cols.length);
      // The stats of his position come first, after Games (Ian, 2026-12-26): the first position his record names, else his first group in data/positions.json.
      // Backs and receivers: whichever he gained more yards at leads.
      const [g1] = posOf(info.name, "football");
      const yds = (c) => cLines.reduce((t, x) => t + (+String(x.data[c]?.YDS).replace(/,/g, "") || 0), 0);
      const first = g1 === "QB" ? "passing rushing" : /WR|RB/.test(g1) ? (yds("receiving") > yds("rushing") ? "receiving rushing" : "rushing receiving")
        : /DL|LB|DB/.test(g1) ? "defensive interceptions" : /K/.test(g1) ? "kicking punting" : "";
      const rank = (g) => `games ${first}`.indexOf(g.key) + 1 || 99;
      groups.sort((a, b) => rank(a) - rank(b));
      const gs = (i) => (i ? "" : ' class="gs"');
      const totals = (label, rows) => `<tr class="tot"><td>${label}</td>${otherSchools ? "<td></td>" : ""}${groups.map((g) => {
        const have = rows.filter((x) => x.data[g.key]);
        // A total that would leave out another school's seasons (categories only the compiled stats have) is left blank.
        const partial = !have.length || (/^(totalOffense|allPurpose|scoring)$/.test(g.key) && have.length < rows.filter((x) => Object.keys(x.data).some((c) => c !== "games")).length && new Set(rows.map((x) => x.school)).size > 1);
        if (partial) return g.cols.map((k, i) => `<td${gs(i)}>–</td>`).join("");
        // Same for a single column Wikipedia doesn't list for another school (long, yards lost...).
        const cells = careerRow(g.key, g.cols, have.map((x) => x.data[g.key])).match(/<td.*?<\/td>/g);
        return cells.map((c, i) => (!/^(PCT|YPA|RTG|YPC|YPR|AVG)$/.test(g.cols[i]) && have.some((x) => x.school !== "Nebraska" && !x.note && x.data[g.key][g.cols[i]] === undefined) ? `<td${gs(i)}>–</td>` : c)).join("");
      }).join("")}</tr>`;
      const nebLines = cLines.filter((x) => x.school === "Nebraska");
      const collegeHTML = groups.length ? `<div class="ct-wrap"><table class="ct ct-all"><thead><tr><th rowspan="2">Season</th>${otherSchools ? '<th rowspan="2">School</th>' : ""}${groups.map((g) => `<th class="gs" colspan="${g.cols.length}">${g.title}</th>`).join("")}</tr>
          <tr>${groups.map((g) => g.cols.map((k, i) => `<th${gs(i)}>${esc(LABEL[k] || k)}</th>`).join("")).join("")}</tr></thead>
          <tbody>${cLines.map((x, n) => `<tr class="${cLines.length > 3 && n % 2 ? "alt" : ""}"><td>${x.y}</td>${otherSchools ? `<td>${esc(x.school)}</td>` : ""}${x.note && !Object.keys(x.data).some((c) => c !== "games")
            ? `<td class="gs ct-note" colspan="${groups.reduce((a, g) => a + g.cols.length, 0)}">${esc(x.note)}</td>`
            : groups.map((g) => g.cols.map((k, i) => `<td${gs(i)}>${esc(g.key === "passing" && k === "PCT" ? pctText1((x.data[g.key] || {})[k] ?? "–") : (x.data[g.key] || {})[k] ?? "–")}</td>`).join("")).join("")}</tr>`).join("")}${tableSchools.length > 1 && nebLines.length > 1 ? totals("Nebraska", nebLines) : ""}${cLines.length > 1 ? totals("Career", cLines) : ""}</tbody></table></div>` : "";
      const isData = (r) => /^(\d{4}|career|total)/i.test((r[0] || [""])[0]);
      // Wikipedia tables with no career/total line get one: counts are added up, long is the best season's, rates and records are left blank.
      const SUMCOL = /^(g|gp|gs|solo|ast|tot|tkl|tfl|int|pd|ff|fr|td|att|cmp|comp|rec|car|yds|sacks|sck|xpm|xpa|fgm|fga|pts|no|ints|fum|fumbles|tackles|punts|ret|kr|pr)$/i;
      const totalRow = (head, body) => {
        const rows = body.filter((r) => /^\d{4}/.test((r[0] || [""])[0])); if (rows.length < 2 || body.some((r) => /^(career|total)/i.test((r[0] || [""])[0]))) return null;
        const labels = []; let k = 0;
        head[0].forEach(([v, n]) => { if (n === 1 || head.length < 2) labels.push(v); else for (let i = 0; i < n; i++) labels.push(head[1][k++]?.[0] || ""); });
        const w = rows[0].length; if (labels.length !== w || rows.some((r) => r.length !== w)) return null;
        const cells = labels.map((lb, j) => {
          if (j === 0) return "Career";
          const vals = rows.map((r) => r[j][0].replace(/,/g, "")); if (!vals.every((x) => /^-?\d+(\.\d+)?$/.test(x))) return "";
          const nums = vals.map(Number), isLong = /^(long|lng)$/i.test(lb);
          if (!isLong && !SUMCOL.test(lb.trim())) return "";
          const t = isLong ? Math.max(...nums) : nums.reduce((x, y) => x + y, 0); return String(Math.round(t * 10) / 10);
        });
        return cells.map((v) => [v, 1]);
      };
      const wtables = ((p && p.collegeTables) || []).map((t) => {
        const rows = pctColumn(t.rows), first = rows.findIndex(isData), head = first > 0 ? rows.slice(0, first) : rows.slice(0, 1), body = rows.slice(first > 0 ? first : 1);
        const tot = totalRow(head, body); if (tot) body.push(tot);
        const cell = (tag, rs) => ([v, n]) => `<${tag}${n > 1 ? ` colspan="${n}"` : ""}${rs && n === 1 ? ` rowspan="${rs}"` : ""}>${esc(v)}</${tag}>`;
        // Defense tables: the tackle total reads "Tckl", not "Tot" (Ian, 2026-12-26).
        const solo = head.some((r) => r.some(([v]) => /^solo$/i.test(v)));
        const hv = ([v, n]) => [solo && /^tot$/i.test(v) ? "Tckl" : v, n];
        // With two heading rows, single-column headings in the first row (Season, Team) span both rows.
        return `<div class="ct-wrap"><table class="ct"><thead>${head.map((r, i) => `<tr>${r.map(hv).map(cell("th", head.length === 2 && i === 0 ? 2 : 0)).join("")}</tr>`).join("")}</thead><tbody>${body.map((r, i) => `<tr class="${/^(career|total)/i.test(r[0][0]) ? "tot" : body.length > 3 && i % 2 ? "alt" : ""}">${r.map(cell("td")).join("")}</tr>`).join("")}</tbody></table></div>`;
      }).join("");
      // Baseball stat tables read from the backs of my cards (scripts/build_baseball_stats.py): minors, MLB, and any college table.
      const BB_GROUP = { College: "college", Minors: "minor", Independent: "minor", Majors: "pro", NFL: "pro", NBA: "pro", WNBA: "pro" };
      const BB_LEVEL = { College: "College", Minors: "Minor League", Independent: "Independent League", Majors: "Major League", NFL: "NFL", NBA: "NBA", WNBA: "WNBA" };
      const bbList = football || !p || !p.baseballStats ? [] : p.baseballStats.tables.map((t) => {
        const isTot = (r) => /^(career|total)/i.test(r[0] || "") || /^(career|total)/i.test(r[1] || "") || /\btotals?\b/i.test(r[0] || "");
        // Professional tables (Majors) mark each column's best value (career high) in bold red; minors and college never do.
        const pro = /^(Majors|NFL|NBA|WNBA)$/.test(t.level);
        const num = (v) => (/^-?\.?\d/.test(String(v).trim()) ? parseFloat(String(v).replace(/,/g, "")) : NaN);
        // Which way is "best" for each column: "max" (highest), "min" (lowest, ERA) or null (not marked).
        // Pitching tables have ERA or IP; for them walks and losses are ignored and strikeouts count as good. For hitters, strikeouts
        // are ignored and walks count as good. Interceptions count only for defensive players.
        const pitcher = t.head.some((h) => /^(era|ip)$/i.test(String(h).trim()));
        const defensive = /defensive|linebacker|cornerback|safety|end\b|tackle/i.test(p.position || "");
        const modeFor = (h) => {
          const H = String(h).trim().toUpperCase();
          if (H === "ERA") return pitcher ? "min" : null;
          if (H === "INT") return defensive ? "max" : null;
          if (pitcher) {
            if (/^(BB|L|HBP|WP|BK|H|R|ER|HR)$/.test(H)) return null;
            if (H === "SO" || H === "K" || H === "W") return "max";
          } else {
            if (H === "BB") return "max";
            if (H === "SO" || H === "K") return null;
          }
          if (/^(CS|GIDP|E|L|HBP|FUM|PB|WP|SF|TOV|PF|TA|ERA|BK|LOSS)$/.test(H)) return null;
          return pro ? "max" : null;
        };
        const best = {};
        // No career bests when the player has two seasons or fewer (Ian, 2026-12-05); seasons = distinct years, so a traded season's team rows count once.
        const seasons = new Set(t.rows.filter((r) => !isTot(r)).map((r) => String(r[0]).trim())).size;
        if (pro && seasons > 2) t.head.forEach((h, j) => {
          const mode = j < 2 ? null : modeFor(h);
          if (!mode) return;
          const vals = t.rows.filter((r) => !isTot(r)).map((r) => num(r[j])).filter((x) => !isNaN(x));
          if (vals.length) best[j] = mode === "min" ? Math.min(...vals) : Math.max(...vals);
        });
        let di = 0;
        const body = t.rows.map((r) => {
          const tot = isTot(r), alt = !tot && t.rows.length > 3 && di++ % 2 ? " alt" : "";
          return `<tr class="${tot ? "tot" : ""}${alt}">${r.map((v, j) => `<td${pro && !tot && best[j] !== undefined && num(v) === best[j] ? ' class="best"' : ""}>${esc(v)}</td>`).join("")}</tr>`;
        }).join("");
        return { g: BB_GROUP[t.level] || "minor", h: `<section class="wide-sec"><h2>${esc(BB_LEVEL[t.level] || t.level)} Stats</h2><div class="ct-wrap"><table class="ct"><thead><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div><p class="note">${esc(t.title || "")}. From the back of my card: ${esc(p.baseballStats.source)}.</p></section>` };
      });
      // The University of Nebraska's season-by-season college tables for baseball and basketball (data/college-stats.json, built by
      // scripts/college_stats_from_files.py), with a Total row added up from the seasons. They replace Wikipedia's college table.
      const csList = football || !p || !p.collegeStats ? [] : p.collegeStats.tables.map((t) => {
        let di = 0;
        const body = t.rows.map((r) => { const tot = /^total/i.test(r[0] || ""), alt = !tot && t.rows.length > 3 && di++ % 2 ? " alt" : ""; return `<tr class="${tot ? "tot" : ""}${alt}">${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`; }).join("");
        return `<section class="wide-sec"><h2>${esc(t.title)} Stats</h2><div class="ct-wrap"><table class="ct"><thead><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div><p class="note">${t.head.includes("School") ? "Seasons at other schools are tagged with the school" : "Nebraska seasons only"}; averages, percentages and totals are calculated from the counts shown. A dash means the stat wasn't recorded.</p></section>`;
      });
      // Reference images (e.g. a photo compilation) in a column on the right of the profile; tap to open larger.
      // Stats are one view with buttons: College, Minor league and Pro. Opens on College if there is any, else Pro, else Minor league.
      // Offensive linemen and long snappers have no college stat lines, so the box is left out (unless some stats exist); a player who also lists another position is not exempt.
      const oLine = football && (() => { const ps = String(info.position || (p && p.position) || (pick("Position") || [])[1] || "").replace(/\(.*?\)/g, "").split(/[,/;\n]/).filter((x) => x.trim()); return ps.length > 0 && ps.every((x) => /\b(center|guard|g|offensive (?:tackle|lineman|guard)|tackle|long snapper|snapper|lineman)\b/i.test(x) && !/defensive|nose/i.test(x)); })();
      const research = !!(p && p.collegeSource === "husker-research" && collegeHTML);
      const wiki = wtables ? `${wtables}<p class="note">From <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a>, CC BY-SA 4.0.</p>` : "";
      const collegeBody = research ? `${collegeHTML}<p class="note">Nebraska seasons, bowl games included; compiled from media guides, newspapers and box scores.${otherSchools && w && w.url ? ` Other seasons from <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a>, CC BY-SA 4.0.` : ""}</p>`
        : wiki || (collegeHTML ? `${collegeHTML}<p class="note">${p.collegeSource === "recordbook"
              ? `Seasons he led Nebraska in a category, from the <a href="https://huskers.com/football-history-and-records" target="_blank" rel="noopener">Nebraska Football Record Book</a> (huskers.com). Full stats for this era aren't in my data source yet.`
              : p.collegeSource === "games" ? "From CollegeFootballData.com (season totals added up from game box scores)." : "From CollegeFootballData.com."}</p>`
            : `<p class="muted">Not available yet.</p>`);
      const collegeSec = (!football || oLine || (info.card && !collegeHTML)) && !wtables && !collegeHTML ? "" : `<section class="wide-sec"><h2>College Stats</h2>${collegeBody}</section>`;
      const pbSec = pbId ? `<section class="pb-sec"><h2>Pro Stats</h2><div class="pb-wrap"><div class="proballers-widget-player-player-unit" data-proballers-player-id="${esc(String(pbId))}" data-proballers-locale="en" data-proballers-base-url="https://widgets.proballers.com"><a href="https://www.proballers.com/" target="_blank" rel="noopener">See stats on Proballers</a></div></div><p class="note">Stats widget from <a href="https://www.proballers.com/" target="_blank" rel="noopener">ProBallers</a>.</p><img alt="" width="1" height="1" class="pb-go" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="loadProballers()"></section>` : "";
      const sGroups = { college: [csList.length ? "" : collegeSec, ...csList, ...(csList.length ? [] : bbList.filter((x) => x.g === "college").map((x) => x.h))],  // a card-back College table only duplicates the University tables
        minor: bbList.filter((x) => x.g === "minor").map((x) => x.h), pro: bbList.filter((x) => x.g === "pro").map((x) => x.h) };
      // Baseball: the MLB club on each card-back season (abbreviation or nickname) is merged into the Wikipedia team lines,
      // so a team's years run from the earliest to the latest season either source gives; a club the lines lack is added.
      const BB_CLUB = { ATH: "Oakland Athletics", Athletics: "Oakland Athletics", Braves: "Atlanta Braves", HOU: "Houston Astros", NYY: "New York Yankees",
        Orioles: "Baltimore Orioles", PHI: "Philadelphia Phillies", Royals: "Kansas City Royals", TB: "Tampa Bay Rays", TEX: "Texas Rangers", "White Sox": "Chicago White Sox" };
      const clubYears = {};
      if (!football && p && p.baseballStats) p.baseballStats.tables.filter((t) => t.level === "Majors").forEach((t) => t.rows.forEach((r) => {
        const y = +r[0], n = BB_CLUB[String(r[1]).trim()]; if (y > 1900 && n) (clubYears[n] = clubYears[n] || []).push(y);
      }));
      // Baseball: my "MLB Teams" column is the list of major-league stints (Ian, 2026-12-04). Wikipedia lines for major-league clubs are dropped (that also keeps coaching jobs out);
      // its lines for any other club (foreign leagues) stay.
      const chkTeamList = !football && sport === "baseball" && info.chkTeams ? sheetTeams(info.chkTeams, (SPORTLOGOS || {}).teams) : [];
      const baseballCareer = (lines) => {
        if (!chkTeamList.length) return lines;
        const keep = lines.filter((e) => { const t = String(Array.isArray(e) ? e[0] : e).replace(/\s*\(.*$/, "").replace(/\*$/, "").trim();
          return !((SPORTLOGOS.teams || {})[t] || chkTeamList.some((x) => t === x.full || t.includes(x.nick))); });
        return [...keep, ...chkTeamList.map((x) => [x.yrs ? `${x.full} (${x.yrs})` : x.full])];
      };
      const mergeClubs = (lines) => {
        if (!Object.keys(clubYears).length) return lines;
        const txt = (e) => String(Array.isArray(e) ? e[0] : e);
        const out = lines.map((e) => ({ e, nm: txt(e).replace(/\s*\(.*$/, "").replace(/\*$/, "").trim() }));
        Object.keys(clubYears).forEach((n) => {
          const ys = clubYears[n], i = out.findIndex((o) => o.nm === n && (!Array.isArray(o.e) || o.e.length === 1));
          const cur = i >= 0 ? (txt(out[i].e).match(/(?:19|20)\d{2}|present/g) || []).map((y) => (y === "present" ? new Date().getFullYear() : +y)) : [];
          const all = [...cur, ...ys], soft = i >= 0 && /\*\s*$/.test(txt(out[i].e)) ? "*" : "";
          const line = [`${n} (${Math.min(...all)}–${Math.max(...all)})${soft}`];
          if (i >= 0) out[i].e = line; else out.push({ e: line, nm: n });
        });
        return out.map((o) => o.e);
      };
      const refs = refsFor(info.name);
      // Hall of Fame honors sit in the right-hand column (with any reference images), not as wide cards in the middle.
      const hofProH = pro ? `<a class="hof pro hof-link" href="https://www.profootballhof.com/players/${encodeURIComponent((PROHOFURL[slug] || slug))}" target="_blank" rel="noopener" aria-label="${esc(info.name)} at the Pro Football Hall of Fame"><div class="hof-ic">${HOF_ICON}</div><div><div class="hof-k">Pro Football Hall of Fame</div>
              <b>${pro >= new Date().getFullYear() ? "Class of" : "Inducted"} ${esc(String(pro))}</b><span>Canton, Ohio</span></div></a>` : "";
      const hofColH = chof ? `<a class="hof hof-link" href="${esc(chof.url || "https://www.cfbhall.com/inductees/")}" target="_blank" rel="noopener" aria-label="${esc(info.name)} at the College Football Hall of Fame"><div class="hof-ic">${HOF_ICON}</div><div><div class="hof-k">College Football Hall of Fame</div>
              <b>Class of ${esc(String(chof.class))}</b>${chof.role ? `<span>Inducted as a coach</span>` : ""}<span>Atlanta, Georgia</span></div></a>` : "";
      const hofNebH = hof ? `<section class="hof"><div class="hof-ic">${HOF_ICON}</div><div><div class="hof-k">Nebraska Football Hall of Fame</div>
              <b>Class of ${esc(String(hof.class))}</b>${hof.role ? `<span>${esc(hof.role === "Coach" ? "Inducted as a coach" : hof.role)}</span>` : ""}
              <a href="https://huskers.com/nebraska-football-hall-of-fame" target="_blank" rel="noopener">Full Hall of Fame at huskers.com ↗</a></div></section>` : "";
      const tcdbHTML = (() => { const T = DATA.site.tcdb || {}, pid = (T.players || {})[slug]; if (!pid) return "";
              const fill = (u) => u.replace("{pid}", pid).replace("{name}", encodeURIComponent(info.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, ""))).replace("{member}", encodeURIComponent(T.member || ""));
              return `<div class="tcdb-row">${T.collectionUrl ? `<a class="btn tcdb" href="${esc(fill(T.collectionUrl))}" target="_blank" rel="noopener">View my full ${esc(info.name)} collection on TCDb ↗</a>` : ""}${T.tradeUrl ? `<a class="btn tcdb trade" href="${esc(fill(T.tradeUrl))}" target="_blank" rel="noopener">View my ${esc(info.name)} cards for trade ↗</a>` : ""}</div>`; })();
      const tlArgs = (football || sport === "basketball" || sport === "baseball") && !info.card ? { pfaCareer: football && !!TEAMCAREERS[slug], leagues: TEAMLEAGUES[slug] || [], info: { ...info, playingCollege: useWiki || !myFinal ? (sec["Playing career"] || []).filter((r) => r.length === 2 && /\d{4}/.test(r[0]) && /nebraska/i.test(r[1])) : [] },
          schools: schools.filter(([n]) => (/nebraska/i.test(n) ? useWiki && !chkNeb : !chkAlso)).concat(alsoSchools.filter(([n]) => chkAlso || !schools.some(([m]) => m === n))), careerLines: baseballCareer(mergeClubs([...sec["Career history"] || [], ...sec["Playing"] || [], ...(football ? [] : sec["Teams"] || [])])).filter((r) => r.length === 1 || (football && r.length === 2 && /^\d{4}/.test(r[0]) && !/nebraska/i.test(r[1]))).map((r) => (r.length === 1 ? r[0] : `${r[1].replace(/\s*\n[\s\S]*/, "").trim()} (${r[0]})`))
            .concat((sec["Playing career"] || []).filter((r) => r.length === 2 && /\d{4}/.test(r[0]) && !/nebraska/i.test(r[1])).map(([y, t]) => `${t.trim()} (${y})`))
            // Older pages list a plain "Football" table of [years, team]: playing stops come first, coaching rows follow (marked "(line)", "(assistant)" or after one).
            .concat(football && !(sec["Playing career"] || []).length && !(sec["Career history"] || []).length && !(sec["Football"] || []).some((r) => r.length === 2 && /\d{4}/.test(r[0])) ? TEAMCAREERS[slug] || [] : [])
            .concat(football && !(sec["Playing career"] || []).length && !(sec["Career history"] || []).length ? (() => { const out = []; for (const r of sec["Football"] || []) { if (r.length !== 2 || !/^\d{4}/.test(r[0])) continue; if (/\(/.test(r[1])) break; if (!/nebraska/i.test(r[1])) out.push(`${r[1].trim()} (${r[0]})`); } return out; })() : [])
            // Basketball: Wikipedia's career history rows are [years, team]; "→" marks a G League assignment (drawn as a lighter bar).
            .concat(football ? [] : [...(sec["Career history"] || []), ...(sec["Playing"] || [])].filter((r) => r.length === 2 && /\d{4}/.test(r[0])).map(([y, t]) => `${t.replace(/^→/, "").trim()} (${y.replace(/\s*[;\n]\s*/g, ", ")})${/^→/.test(t) ? "*" : ""}`)),
          noteTeams: NFLTEAMS_LIST && football ? (() => { const idx = teamIndex(NFLTEAMS_LIST); return NFLTEAMS_LIST.flatMap((t) => (idx[t.slug] || []).filter((e) => (e.x.slug === slug || e.x.name === info.name)).map((e) => ({ t, yrs: e.yrs, pfa: e.pfa, tier: e.tier }))); })() : [],
          neb: nebStr, mlb: sport === "baseball" || sport === "basketball", draft: (pick(football ? "NFL draft" : "NBA draft") || [])[1] || (football && TEAMDRAFTS[slug]) || "", draftLabel: football ? "NFL draft" : "NBA draft", note: (() => { const l = row && CHECK.lists.find((x) => x.slug === row.listSlug); return l && (l.notes || {})[row.name]; })(), hof: football ? hof : null, pro: football ? pro : null } : null;
      const timelineHTML = tlArgs ? careerTimeline(tlArgs) : "";
      const photoHTML = (!hero || (fanDayOf(slug) && playerPhotoTier(hero, info.name) > 7)) && fanDayOf(slug) ? `<div class="pl-ph fd-hero">${fanDayCrop(fanDayOf(slug), info.name)}</div><small>${esc(fdLabel(fanDayOf(slug).c))}</small>` : hero ? `<button type="button" class="pl-ph${scans.includes(hero) ? "" : " cd"}" ${scans.includes(hero) ? `data-scan="${esc(info.name)}" data-sport="${sport}" data-k="${Math.max(0, scans.indexOf(hero))}"` : `data-i="${hero.i}"`}><img alt="${esc(hero.name)}" src="${img(hero.id, hero.rk, 900)}" onload="fitFrame(this)"></button><small>${esc(hero.name)}</small>`
            : `<div class="pl-ph none"><span class="st ${info.have ? "have" : "need"}">${info.have ? "Have" : "Need"}</span><p>${info.have ? `${info.signed ? `Signed ${esc(info.signed.toLowerCase())}. ` : ""}Scan coming soon.` : "I'm still looking for this autograph. Can you help?"}</p>${info.have ? "" : contactHTML("I can help with this autograph", `${info.name} autograph`, `Hi Ian,\n\nI saw you're looking for a ${info.name} autograph. I might be able to help:\n\n`, info.name)}</div>`;
      const kickText = esc(titlePos(info.position || bbPos, info.sport) || (football ? "Nebraska Cornhusker" : `Nebraska Cornhuskers ${info.sport}`));
      const videoHTML = (() => { const v = ((DATA.site.playerExtras || {})[slug] || {}).video; return v && v.youtube ? `<figure class="vid pl-vid"><div class="vid-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.youtube)}?rel=0&modestbranding=1&playsinline=1&iv_load_policy=3${v.start ? `&start=${+v.start}` : ""}" title="${esc(v.title || "Video")}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>${v.title ? `<figcaption>${esc(v.title)}</figcaption>` : ""}</figure>` : ""; })();
      const whyHTML = (() => { const l = row && CHECK.lists.find((x) => x.slug === row.listSlug), t = l && (l.notes || {})[row.name];
              return t ? `<section class="why"><h2>Why He's on the ${esc((row.backLabel || "").replace(/ Huskers Autograph List$/, ""))} list</h2>${noteHTML(t)}</section>` : ""; })();
      const statKeyHTML = statKey && !pbId && !(p && p.baseballStats && p.baseballStats.tables.some((t) => /^(Majors|NFL|NBA|WNBA)$/.test(t.level))) ? `<section><h2>${esc(statKey.replace(/\s*\n.*$/s, "").replace(/\s+as of.*$/i, ""))}</h2><table class="kv">${sec[statKey].filter((r) => r.length === 2).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table></section>` : "";
      const cardStatsHTML = cardStats.map((st) => { const [h, ...rows] = st.rows;
        // One row (career totals): a simple list; first column is just the row's label. Several rows (seasons): a table.
        const body = rows.length === 1
          ? `<table class="kv"><tbody>${h.map((k, n) => (n === 0 && h.length > 2 ? "" : `<tr><th>${esc(k)}</th><td>${esc(rows[0][n] ?? "")}</td></tr>`)).join("")}</tbody></table>`
          : `<div class="vt-tbl"><table><thead><tr>${h.map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
        return `<section><h2>${esc(st.title || "Stats")} <span class="star" title="From my custom card">★</span></h2>${body}<p class="note">From my custom card.</p></section>`; }).join("");
      // Hand-entered pro stat table (config playerExtras.<slug>.proStats): rows are [season, team, Rec, Yds, TD]; Avg (Yds / Rec) and the Career row are calculated here (Ian, 2026-12-14, Maurice Purify).
      const proExtraHTML = (() => { const x = ((DATA.site.playerExtras || {})[slug] || {}).proStats; if (!x || !x.rows || !x.rows.length) return "";
        const n = (v) => fmt(v), av = (y, r) => (r ? (y / r).toFixed(1) : "–"), sum = (i) => x.rows.reduce((t, r) => t + (+r[i] || 0), 0);
        const tr = (r, cls) => `<tr${cls ? ` class="${cls}"` : ""}><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${n(r[2])}</td><td>${n(r[3])}</td><td>${av(r[3], r[2])}</td><td>${n(r[4])}</td></tr>`;
        return `<section><h2>${esc(x.title || "Pro Stats")}</h2><div class="vt-tbl"><table><thead><tr>${x.head.map((k) => `<th>${esc(k)}</th>`).join("")}</tr></thead><tbody>${x.rows.map((r) => tr(r)).join("")}${tr(["Career", "", sum(2), sum(3), sum(4)], "tot")}</tbody></table></div></section>`; })();
      const tailHTML = `
        ${pc.length ? `<p class="pc-link"><a href="#/c/${SECTIONS[pcIdx].slug}">See all ${fmt(pc.length)} scans in my ${esc(SECTIONS[pcIdx].title)} collection →</a></p>` : ""}
        ${scans.length > 1 ? `<h2 class="more-h">More of ${esc(info.name)} in My Collection</h2><div class="grid small">${sortList(scans, "old").map((c) => cardHTML(c)).join("")}</div>` : ""}
        ${(() => { const n = playerCards(info.name).length; return n ? `<p class="pc-link"><a href="#/player-cards/${esc(slug)}">See ${n === 1 ? "the 1 scan" : `all ${fmt(n)} scans`} of ${esc(info.name)} in my collection →</a></p>` : ""; })()}
        ${moreHuskers(slug, info, p) || playerNav(slug, info)}
        <p class="ck-plain"><a href="${/^(nfl-tier-|pro-football)/.test(info.listSlug || p?.list || "") ? "nfl-huskers" : "players"}/${esc(slug)}.html">Plain version of this page to share or cite →</a></p>
        <p class="credit">${w ? `Biography and facts adapted from <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a>, licensed <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.` : ""}${w && w.pfr && w.pfr !== statsLink ? ` Full pro stats at <a href="${esc(w.pfr)}" target="_blank" rel="noopener">Pro Football Reference</a>.` : ""} Autograph status from my collection records.</p>
        <section class="fix-req"><h2>See Something Wrong?</h2><p>If anything on this page is incorrect or missing, let me know. Please include what should change and a link or source that shows it.</p>
          <button type="button" class="btn" data-mail data-subject="${esc(`Correction: ${info.name} (Husker Bios)`)}" data-body="${esc(`Hi Ian,\n\nI'd like to suggest a correction to this page:\n${absURL("#/player/" + slug)}\n\nWhat should change:\n\n\nSource or evidence (a link, book, newspaper article, media guide…):\n\n\nThanks!\n`)}">✉ Request a correction</button></section>`;
      // The badge box at the top right of a steady page (Ian, 2026-12-05): one fixed-size box that holds one to three badges, best first.
      // 1 Hall of Fame: Pro, College, Nebraska. 2 Honors from his Wikipedia awards list: All-Pro or MVP in any pro league, Pro Bowl or All-Star,
      // All-American (national college awards such as the Heisman or Outland just ahead of it), all-conference (conference awards just ahead),
      // Nebraska team honors, then championships (Super Bowl or NFL, World Series, NBA, then national champion; Ian, 2026-12-05).
      // One badge per kind of honor; conference and bowl titles, stat titles and team halls of fame aren't badges.
      // No honors: 3 notable stats (Nebraska first, including the other totals of his college table, then pro, then NFL games). Nothing else: his Nebraska years.
      const heroBadges = () => {
        const hon = [];
        [hofProH, hofColH, hofNebH].filter(Boolean).forEach((raw) => hon.push({ raw }));   // the Hall of Fame cards, as they look elsewhere
        const CONF = /^(?:Consensus |Unanimous |(?:First|Second|Third)-team |The Sporting News )?(?:All-)?(?:Big (?:Eight|Ten|12|Seven|Six)|Pac-\d+|SEC|ACC|AAC|MVFC|MVC|Mountain West|Sun Belt|MAC|Conference USA)\b/i;
        const RULES = [
          [60, /^(?:Super Bowl|NFL|World Series|NBA) champion/i],
          [62, /national champion/i],
          [0, /coach|hall of fame|champion|leader\b|all-rookie|freshman|greatest|all-time (?!all-american)|newcomer|NFL Alumni|protectors/i],
          [10, /\bAll-Pro\b|^(?:(?:First|Second)-team |\d+x )?All-(?:AFL|UFL|Arena)\b(?! All-Star)|All-Decade|(?<!\bBowl )\bMVP\b|Super Bowl MVP|Most Valuable Player/i],
          [0, /Bowl MVP/i],
          [20, /Pro Bowl|All-Star\b|Rookie of the Year|Gold Glove/i],
          [38, /of the Year/i, (t) => CONF.test(t)],
          [25, /Heisman|Outland|Lombardi|Nagurski|Bednarik|Butkus|Rimington|Draddy|Campbell Trophy|Maxwell|Walter Camp|O'Brien|Doak Walker|Biletnikoff|Groza|Ray Guy|Thorpe|Lott|Unitas|Willis Trophy|Parker Trophy|Vlade|Player of the Year|Lineman of the Year/i],
          [30, /All-American/i],
          [40, CONF],
          [50, /Guy Chamberlin|Tom Novak|Cornhuskers.*retired|Nebraska .*(?:Award|Trophy)/i]];
        const grade = (t) => (/unanimous/i.test(t) ? 0 : /consensus/i.test(t) ? 1 : /first-team/i.test(t) ? 2 : /second-team/i.test(t) ? 4 : /third-team/i.test(t) ? 5 : 3);
        const kindOf = (t) => (/All-American/i.test(t) ? "aa" : /\bAll-Pro\b|All-(?:AFL|UFL|Arena)\b/i.test(t) ? "ap" : /MVP|Most Valuable/i.test(t) ? "mvp" : /Pro Bowl/i.test(t) ? "pb" : /All-Star/i.test(t) ? "as" : CONF.test(t) && !/of the Year/i.test(t) ? "conf" : t.toLowerCase());
        const awardRows = ["Awards and highlights", "Career highlights and awards", "Career highlights", "Accomplishments and honors", "Awards"].flatMap((k) => sec[k] || []).map((r) => r.join(" ").replace(/\s*\n\s*/g, " ").trim());
        const seen = new Set(), aw = awardRows.map((line, i) => {
          const m = line.match(/^(\d+)\s*[×x]\s*/), yrs = (line.match(/\(([^)]*)\)\s*$/) || [])[1] || "";
          const t = line.replace(/^(\d+)\s*[×x]\s*/, "").replace(/\s*\([^)]*\)\s*$/, "").replace(/^first-team/, "First-team").trim();
          const rule = RULES.find(([, re, ok]) => re.test(t) && (!ok || ok(t))); const r = rule ? rule[0] : 0;
          return { r, g: grade(t), n: m ? +m[1] : 1, i, t, yrs, kind: kindOf(t) };
        }).filter((a) => a.r).sort((a, b) => a.r - b.r || a.g - b.g || b.n - a.n || a.i - b.i).filter((a) => !seen.has(a.kind) && seen.add(a.kind));
        // Icon: the trophy for a championship, the NFL shield for NFL honors, the Nebraska N for Nebraska team honors, else a medal.
        const icOf = (a) => (/^Super Bowl champion/i.test(a.t) ? "lombardi" : /^World Series champion/i.test(a.t) ? "ws" : /^NBA champion/i.test(a.t) ? "nba" : /national champion/i.test(a.t) ? "natl"
          : a.r === 50 ? "neb" : /^NFL champion/i.test(a.t) || (/All-Pro|Pro Bowl|^NFL |Super Bowl MVP|PFWA|All-Decade/i.test(a.t) && !/UFL|CFL|AFL|Arena/i.test(a.t)) ? "nfl" : "aw");
        // Conference honors show the conference's logo (Wikipedia; Ian, 2026-12-05). The Big Six and Big Seven (the Big Eight's earlier names) had none, so they keep the ribbon.
        const CONFLOGO = [
          [/\b(?:Big Ten)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/3/39/Big_Ten_Conference_logo.svg/120px-Big_Ten_Conference_logo.svg.png"],
          [/\b(?:Big 12)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/2/29/Big_12_Conference_%28cropped%29_logo.svg/120px-Big_12_Conference_%28cropped%29_logo.svg.png"],
          [/\b(?:Big (?:Eight|8))\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/3/32/Big_8_Conference.svg/120px-Big_8_Conference.svg.png"],
          [/\b(?:MVFC|Missouri Valley Football)\b/, "https://upload.wikimedia.org/wikipedia/en/thumb/9/97/Missouri_Valley_Football_Conference_logo.svg/120px-Missouri_Valley_Football_Conference_logo.svg.png"],
          [/\b(?:MVC|Missouri Valley)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d8/Missouri_Valley_Conference_logo.svg/120px-Missouri_Valley_Conference_logo.svg.png"],
          [/\b(?:Mountain West)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/3/30/Mountain_West_Conference_logo.svg/120px-Mountain_West_Conference_logo.svg.png"],
          [/\b(?:AAC|American Athletic)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/7/79/American_Athletic_Conference_logo.svg/120px-American_Athletic_Conference_logo.svg.png"],
          [/\b(?:SEC|Southeastern)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e1/Southeastern_Conference_logo_%282024%29.svg/120px-Southeastern_Conference_logo_%282024%29.svg.png"],
          [/\b(?:Pac-12)\b/, "https://upload.wikimedia.org/wikipedia/en/thumb/c/ce/Pac-12_2026_Logo.svg/120px-Pac-12_2026_Logo.svg.png"],
          [/\b(?:ACC|Atlantic Coast)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/Atlantic_Coast_Conference_logo.svg/120px-Atlantic_Coast_Conference_logo.svg.png"],
          [/\b(?:Sun Belt)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f9/Sun_Belt_Conference_2020_logo_and_name.svg/120px-Sun_Belt_Conference_2020_logo_and_name.svg.png"],
          [/\b(?:MAC|Mid-American)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a1/Mid-American_Conference_logo.svg/120px-Mid-American_Conference_logo.svg.png"],
          [/\b(?:Conference USA|C-USA)\b/, "https://upload.wikimedia.org/wikipedia/commons/thumb/3/38/CUSA_logo.svg/120px-CUSA_logo.svg.png"]];
        const CAT = { 10: "Pro honor", 20: "Pro honor", 25: "National award", 30: "All-American", 38: "Conference award", 40: "All-conference", 50: "Nebraska honor", 60: "Champion", 62: "Champion" };
        aw.forEach((a) => {
          const val = a.n > 1 ? `${a.n} times` : /^[IVXL]+$/.test(a.yrs) && /Super Bowl/i.test(a.t) ? `Super Bowl ${a.yrs}` : a.yrs;
          const logo = (a.r === 38 || a.r === 40) && (CONFLOGO.find(([re]) => re.test(a.t)) || [])[1];
          hon.push({ c: "aw", ic: icOf(a), logo, ...(val ? { k: a.t, b: val, s: a.n > 1 ? a.yrs : "" } : { k: CAT[a.r] || "Honor", b: a.t }) });
        });
        if (hon.length >= 3) return { head: "Honors", items: hon.slice(0, 3) };   // one or two honors are filled up to three with stat badges below (Ian, 2026-12-05)
        // 3 Notable stats.
        const num = (v) => parseFloat(String(v).replace(/[,%]/g, "").replace(/^\./, "0.")) || 0;
        const nf = (x) => (Number.isInteger(x) ? fmt(x) : String(Math.round(x * 10) / 10));
        // A stat of exactly 1 uses the singular label (Home Run, not Home Runs).
        const SING = [[/\bruns batted\b/i, "run batted"], [/\bpasses\b/i, "pass"], [/\btackles\b/i, "tackle"], [/\bgames\b/i, "game"], [/\binnings\b/i, "inning"],
          [/\b(yards|touchdowns|runs|goals|bases|walks|hits|wins|sacks|interceptions|receptions|assists|rebounds|steals|blocks|strikeouts|saves|points|losses|doubles|triples|homers)\b/i, null]];
        const one = (k) => { let o = String(k); for (const [re, to] of SING) { const m = o.match(re); if (!m) continue; const w = m[0], r = to || (/^losses$/i.test(w) ? w.slice(0, -2) : w.slice(0, -1)); o = o.replace(re, w[0] === w[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r); break; } return o; };
        const stat = (k, v, sc, sub) => ({ c: "nstat", k: (typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, ""))) === 1 && /^\d+$/.test(String(v)) ? one(k) : k, b: typeof v === "number" ? nf(v) : String(v), sc, s: sub || "" });
        let st = [];
        if (football && college) {
          const T = {}; Object.values(college).forEach((yr) => Object.entries(yr || {}).forEach(([cat, o]) => { const t = T[cat] || (T[cat] = {}); Object.entries(o || {}).forEach(([k, v]) => { t[k] = (t[k] || 0) + num(v); }); }));
          const g = (cat, k) => (T[cat] || {})[k] || 0, pos = String(info.position || (p && p.position) || "").toLowerCase(), NEBS = "At Nebraska";
          const C = {
            pass: g("passing", "YDS") >= 300 && [g("passing", "YDS") * 0.6, [stat("Passing yards", g("passing", "YDS"), NEBS), g("passing", "TD") && stat("Passing touchdowns", g("passing", "TD"), NEBS)]],
            rush: g("rushing", "YDS") >= 200 && [g("rushing", "YDS"), [stat("Rushing yards", g("rushing", "YDS"), NEBS), g("rushing", "TD") && stat("Rushing touchdowns", g("rushing", "TD"), NEBS)]],
            rec: g("receiving", "YDS") >= 200 && [g("receiving", "YDS"), [stat("Receiving yards", g("receiving", "YDS"), NEBS), g("receiving", "TD") ? stat("Receiving touchdowns", g("receiving", "TD"), NEBS) : stat("Receptions", g("receiving", "REC"), NEBS)]],
            def: (g("defensive", "TOT") >= 25 || g("defensive", "SACKS") >= 3 || g("interceptions", "INT") >= 3) && [g("defensive", "TOT") * 12, [stat("Tackles", g("defensive", "TOT"), NEBS),
              g("defensive", "SACKS") >= 3 ? stat("Sacks", g("defensive", "SACKS"), NEBS) : g("interceptions", "INT") >= 2 ? stat("Interceptions", g("interceptions", "INT"), NEBS) : g("defensive", "TFL") >= 3 ? stat("Tackles for loss", g("defensive", "TFL"), NEBS) : g("defensive", "PD") >= 3 ? stat("Passes defended", g("defensive", "PD"), NEBS) : null]],
            kick: g("kicking", "FGM") >= 5 && [g("kicking", "PTS") * 5, [stat("Field goals", g("kicking", "FGM"), NEBS), stat("Points", g("kicking", "PTS"), NEBS)]],
            ret: g("kickReturns", "YDS") + g("puntReturns", "YDS") >= 400 && [(g("kickReturns", "YDS") + g("puntReturns", "YDS")) * 0.8, [stat("Return yards", g("kickReturns", "YDS") + g("puntReturns", "YDS"), NEBS)]] };
          const hint = /quarterback/.test(pos) ? "pass" : /running back|fullback|halfback|tailback|\bback\b/.test(pos) ? "rush" : /receiver|tight end|wingback|split end/.test(pos) ? "rec" : DEF.test(pos) ? "def" : /kicker|punter/.test(pos) ? "kick" : "";
          const best = (hint && C[hint]) || Object.values(C).filter(Boolean).sort((a, b) => b[0] - a[0])[0];
          if (best) st = best[1].filter((x) => x && x.b !== "0");   // a stat the source never recorded reads 0: leave it out (Jean-Baptiste had no tackle numbers, Ian 2026-12-06)
        }
        const tot = !football && p && p.collegeStats && p.collegeStats.tables.map((t) => ({ h: t.head, r: t.rows.find((r) => /^total/i.test(r[0] || "")) || (t.rows.length === 1 ? t.rows[0] : null) })).find((t) => t.r);
        if (!st.length && tot) {
          const v = (k) => { const j = tot.h.indexOf(k); return j < 0 ? "" : tot.r[j]; }, NEBS = "At Nebraska";
          if (sport === "basketball" && v("PTS")) st = [stat("Points", num(v("PTS")), NEBS, v("PPG") ? `${v("PPG")} per game` : ""), num(v("AST")) > num(v("REB")) ? stat("Assists", num(v("AST")), NEBS) : v("REB") && stat("Rebounds", num(v("REB")), NEBS, v("RPG") ? `${v("RPG")} per game` : "")];
          else if (v("ERA")) st = [stat("Wins", num(v("W")), NEBS), stat("ERA", v("ERA"), NEBS)];
          else if (v("AVG")) st = [stat("Batting average", v("AVG"), NEBS), num(v("HR")) >= 10 ? stat("Home runs", num(v("HR")), NEBS) : stat("Runs batted in", num(v("RBI")), NEBS)];
          st = st.filter((x) => x && x.b && x.b !== "0");
        }
        if (!st.length && statKey) {
          const lg = /MLB/.test(statKey) ? "MLB career" : /NBA/.test(statKey) ? "NBA career" : /CFL/.test(statKey) ? "CFL career" : /AFL/.test(statKey) ? "AFL career" : "NFL career";
          st = sec[statKey].filter((r) => r.length === 2 && /\d/.test(r[1]) && !/average|rating|percent|per |games/i.test(r[0])).slice(0, 2).map(([k, v]) => stat(k, v, lg));
        }
        if (!st.length && football && +(info.games || info.nflGames) > 0) st = [stat("NFL games", +(info.games || info.nflGames), "Pro career")];
        // Fill up to three (Ian, 2026-12-05): his stats at Nebraska first (the other totals of his college table), then his pro career, then NFL games.
        const topUp = (list, need) => {
          const more = [...list], have = new Set(list.map((x) => x.k)), add = (x) => { if (x && x.b && x.b !== "0" && !have.has(x.k) && more.length < need) { have.add(x.k); more.push(x); } };
          if (tot && more.length < need) {
            const v = (k) => { const j = tot.h.indexOf(k); return j < 0 ? "" : tot.r[j]; };
            const NEB = sport === "basketball" ? [["PTS", "Points"], ["REB", "Rebounds"], ["AST", "Assists"], ["STL", "Steals"], ["BLK", "Blocks"]]
              : v("ERA") ? [["W", "Wins"], ["ERA", "ERA"], ["SO", "Strikeouts"], ["SV", "Saves"], ["IP", "Innings pitched"]]
              : [["AVG", "Batting average"], ["HR", "Home runs"], ["RBI", "Runs batted in"], ["H", "Hits"], ["R", "Runs"], ["SB", "Stolen bases"], ["BB", "Walks"]];
            NEB.forEach(([c, lb]) => { const x = v(c); if (x !== "" && x != null) add(stat(lb, c === "AVG" || c === "ERA" ? x : num(x), "At Nebraska")); });
          }
          if (statKey && more.length < need) sec[statKey].filter((r) => r.length === 2 && /\d/.test(r[1]) && !/average|rating|percent|per |games/i.test(r[0]))
            .forEach(([k, v]) => add(stat(k, v, /MLB/.test(statKey) ? "MLB career" : /NBA/.test(statKey) ? "NBA career" : /CFL/.test(statKey) ? "CFL career" : /AFL/.test(statKey) ? "AFL career" : "NFL career")));
          if (football && +(info.games || info.nflGames) > 0 && !more.some((x) => /games/i.test(x.k))) add(stat("NFL games", +(info.games || info.nflGames), "Pro career"));
          return more;
        };
        if (hon.length) return { head: "Honors", items: [...hon, ...topUp(st, 3 - hon.length).slice(0, 3 - hon.length).map((x) => ({ ...x, s: x.s || x.sc }))] };
        if (st.length) { const m = topUp(st, 3), sc = m[0].sc, one = m.every((x) => x.sc === sc);
          return { head: one ? `Notable stats · ${sc}` : "Notable stats", items: m.map((x) => ({ ...x, s: x.s || (one ? "" : x.sc) })) }; }
        const lt = ((info.letters || {})[sport] || []).length;
        return { head: "At Nebraska", items: [{ c: "yrs", k: "Nebraska years", b: nebStr || (myFinal && myFinal !== "Active" ? `Final season ${myFinal}` : "Cornhusker"), s: lt ? `${lt}× letterman` : "" }] };
      };
      // Steady layout (all players, Ian 2026-12-05): every player page has the same frame, so ← / → doesn't make the page jump.
      // Fixed photo box, one-line name, fixed signature space, an honors rail that is always there, six fact slots in a fixed order,
      // and the long content (bio, stats, video, awards, teams) in tabs that keep their place; the open tab carries over to the next player.
      const steadyHTML = () => {
        const SLOTS = { football: ["NFL draft", "NFL games", "Born", "High school", "Height / weight", "__spare"],
          baseball: ["MLB draft", /debut$/i, /^Last .*appearance$/i, "Born", "Bats / throws", "__spare"],
          basketball: ["NBA draft", "Born", "High school", "Height / weight", "Also played at", "__spare"] }[sport] || [];
        // No "Nebraska years" box (Ian, 2026-12-05): the career timeline right below shows it.
        const used = new Set(["Position", "Nebraska years", "Final season at Nebraska", "Nebraska roster"]), myYears = yearsIn(nebStr);
        const slots = SLOTS.map((k) => {
          const f = facts.find(([fk]) => (typeof k === "string" ? fk === k : k.test(fk)));
          if (f) { used.add(f[0]); return f; }
          if (k === "Nebraska years") { const fin = facts.find(([fk]) => /^(Final season at Nebraska|Nebraska roster)$/.test(fk)); if (fin) { used.add(fin[0]); return ["Nebraska years", `${fin[1]} (final season)`]; } }
          return [typeof k === "string" ? k : /debut/.test(k.source) ? "MLB debut" : "Last MLB appearance", ""];
        });
        let extra = facts.filter(([k]) => !used.has(k));
        // An empty slot (no draft, no high school…) takes another fact instead of a dash (Ian, 2026-12-05): a leftover fact first,
        // then his pro teams (names when three or fewer, else how many and the years), then his Nebraska letters, then my cards of him
        // (how many, how many signed; the year of the oldest). A long leftover (a custom card's stat line) stays in the bio instead.
        const proRows = [...(sec["Career history"] || []), ...(sec["Teams"] || []), ...(sec["Playing"] || [])].filter((r) => r.length && !/^\*/.test(r[0]) && !/nebraska/i.test(r.join(" ")));
        const tNames = [...new Set(proRows.map((r) => (r.length === 2 ? r[1] : r[0]).replace(/^→\s*/, "").replace(/\s*\n[\s\S]*$/, "").replace(/\s*\(.*$/, "").replace(/\*+$/, "").trim()).filter(Boolean))];
        const tYears = proRows.flatMap((r) => r.join(" ").match(/(?:19|20)\d{2}/g) || []).map(Number), lt = ((info.letters || {})[sport] || []).length;
        const spare = [...extra.filter(([k, v, star]) => !(v && v.html) && (String(v || "").length <= 48 || (star && /^honors$/i.test(k) && String(v).length <= 90))),
          tNames.length ? [sport === "baseball" && sec["Teams"] ? "MLB teams" : "Pro teams", tNames.length <= 3 ? tNames.join(", ") : `${tNames.length} teams${tYears.length ? `, ${Math.min(...tYears)}–${Math.max(...tYears)}` : ""}`] : null,
          lt ? ["Nebraska letters", String(lt)] : null].filter(Boolean);
        slots.forEach((f, i) => { if (!(f[1] && String(f[1]).trim()) && spare.length) slots[i] = spare.shift(); });
        { const h = slots.findIndex((f) => f[2] && /^honors$/i.test(f[0])); if (h >= 0) slots.push(...slots.splice(h, 1)); }   // a card's honors box sits last, as the sixth box
        // The sixth slot is only a place for a spare fact: with none left it is dropped, never shown as an empty box or a repeat.
        for (let i = slots.length - 1; i >= 0; i--) if (slots[i][0] === "__spare") slots.splice(i, 1);
        extra = extra.filter((f) => !slots.includes(f));
        // What's left from my custom cards goes to the tab it belongs in, not the bio (Ian, 2026-12-06): honors and halls of fame join the
        // Awards list (each once, ★), career stat lines open the College or Pro stats tab, head coach years join Coaching Career and other
        // teams join Pro Teams. Anything else stays in the bio.
        const STAR = ' <span class="star" title="From my custom card">★</span>', isHon = (k) => /^(honors|halls? of fame)$/i.test(k);
        const have = new Set((awards.match(/<li>[\s\S]*?<\/li>/g) || []).map((x) => norm(x.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&"))));
        const honX = [...new Set(mine.flatMap((e) => (e.facts || []).filter((r) => r.length === 2 && isHon(r[0])).flatMap((r) => String(r[1]).split(/\s*[,;]\s+(?![^()]*\))/)).map((x) => x.trim()).filter(Boolean)))]
          .filter((x, i, all) => { const n = norm(x), within = (m) => ` ${m} `.includes(` ${n} `);   // already listed (e.g. "Second-Team All-Big 12" vs Wikipedia's "(1998)"), or part of a fuller honor on the same card
            return ![...have].some(within) && !all.some((y, j) => j !== i && norm(y) !== n && within(norm(y))); });
        const statX = extra.filter(([k]) => /stat/i.test(k)), coachX = extra.filter(([k]) => /^head coach$/i.test(k)), teamX = extra.filter(([k]) => /^(other teams\/leagues|nfl)$/i.test(k));
        extra = extra.filter(([k]) => !isHon(k) && !/stat/i.test(k) && !(statX.length && /^(mlb|nfl|nba) (pitching|batting|career)/i.test(k)) && !/^(head coach|other teams\/leagues|nfl)$/i.test(k));
        // Any short fact still left over (Died, a second Position line...) joins the facts bar instead of sitting in the bio text (Ian, 2026-12-08); the bar wraps to a second row.
        { const mv = extra.filter(([, v]) => v && !v.html && String(v).length <= 140); slots.push(...mv); extra = extra.filter((f) => !mv.includes(f)); }
        // Died always sits right after Born (Ian, 2026-12-08).
        { const di = slots.findIndex(([k, v]) => k === "Died" && v), d = di >= 0 ? slots.splice(di, 1)[0] : null, bi = slots.findIndex(([k, v]) => k === "Born" && v);
          if (d) slots.splice(bi >= 0 ? bi + 1 : slots.length, 0, d); }
        const statSec = (rows) => rows.map(([k, v]) => `<section><h2>${esc(k)}${STAR}</h2><p>${esc(v)}</p><p class="note">From my custom card.</p></section>`).join("");
        const awardsAll = awards + honX.map((x) => `<li>${esc(x)}${STAR}</li>`).join("");
        const teamsAll = teams + teamX.flatMap(([, v]) => String(v).split(/\s*;\s*/)).filter(Boolean).map((x) => `<li>${esc(x)}${STAR}</li>`).join("");
        const coachingAll = coaching + coachX.map(([, v]) => `<li>Head coach (${esc(v)})${STAR}</li>`).join("");
        const factHTML = ([k, v, star]) => `<div><dt>${esc(k)}${star ? ' <span class="star" title="From my custom card">★</span>' : ""}</dt><dd${v === "—" ? ' class="no"' : v && !v.html ? ` title="${esc(v)}"` : ""}>${v && v.html ? v.html : esc(v)}</dd></div>`;
        const about = ((DATA.site.playerExtras || {})[slug] || {}).about;
        const watch = playerMedia(slug).map((m) => `<a class="statlink watch" href="${esc(m.url)}" target="_blank" rel="noopener">▶ Watch: ${esc(m.title)} ↗</a>`).join("");
        // Card Collection Stats tab (Ian, 2026-12-05): his spreadsheet's counts for this player (Inventory Stats, Husker Rankings tabs), not the scans.
        const rk = (RANK[sport] || []).find((r) => norm(r.name) === norm(info.name));
        const myCardsHTML = rk && (rk.total || rk.owned) ? `<section class="st-mycards"><div class="st-bdgs st-cbdgs">${[["Unique Cards I've Collected", rk.owned, 1], ["Total Chase Cards (Excludes 1/1s)", rk.chase], ["Chase %", rk.pct, 1], ["Total Unique Cards Available", rk.total]].filter(([, v]) => v !== "").map(([k, v, hi]) => `<div class="st-bdg nstat${hi ? " hi" : ""}"><div class="st-bt"><span class="st-bk">${esc(k)}</span><b>${esc(v)}</b></div></div>`).join("")}</div><div class="st-cdesc"><p>Trading Card statistics for ${esc(info.name)}.</p><p><b>Unique Cards I've Collected:</b> How many different trading cards I currently own of ${esc(info.name)}. Duplicates of the same card do not count toward this number.</p><p><b>Total Chase Cards:</b> Typically the number of Total Unique Cards Available for ${esc(info.name)} minus their 1/1 cards. I don't focus on chasing 1/1s, so this creates a more realistic collecting goal.</p><p><b>Chase %:</b> How many Unique Cards I've Collected divided by Total Chase Cards, showing my progress toward that goal.</p><p><b>Total Unique Cards Available:</b> How many different cards of ${esc(info.name)} have been made and documented on checklists. Modern players often have much higher counts because of the explosion of parallels: different color or serial-numbered versions (like Blue, Green, or Red) of the same base card.</p></div></section>` : "";
        const TABS = [
          ["bio", "Bio", `<div class="st-bio"><div class="st-bio-main">${refs.length ? `<div class="st-refs">${refs.map((r) => `<button type="button" class="pl-ref" data-ref="${esc(r.id)}" data-ref-name="${esc(info.name)}" aria-label="Open ${esc(r.name)}"><img alt="${esc(r.name)}" loading="lazy" src="${img(r.id, r.rk, 900)}"></button>`).join("")}</div>` : ""}${about ? `<p class="pl-about">${esc(about)}</p>` : ""}${whyHTML}${extra.length ? `<dl class="facts st-extra">${extra.map(factHTML).join("")}</dl>` : ""}${ianBio ? `<div class="bio ian">${textHTML(ianBio)}<p class="note">★ From my custom card, written by me.</p></div>` : ""}${w && w.intro ? `<div class="bio">${w.intro.split("\n\n").map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : !about && !whyHTML && !extra.length && !ianBio ? `<p class="muted">No biography for ${esc(info.name)} yet.</p>` : ""}${PRIV && football ? '<div class="bio st-nums"></div>' : ""}</div>
            <aside class="st-aside">${(() => { const x = (DATA.site.playerExtras || {})[slug] || {}, c = x.clipping; return c ? `<section class="st-clip"><a href="${esc(c.href)}" target="_blank" rel="noopener" aria-label="Open the Daily Nebraskan page"><img src="${esc(c.img)}" alt="${esc(c.alt || "")}" loading="lazy"></a></section>` : x.noCollege ? "" : `<section class="st-seas" hidden data-sport="${sport}" data-years="${esc(JSON.stringify(myYears))}"></section>`; })()}${teammatesHTML(slug, sport, myYears)}</aside></div>`],
          ["college", "College Stats", sGroups.college.filter(Boolean).join("") + statSec(statX.filter(([k]) => !/\b(NFL|MLB|NBA)\b/i.test(k)))],
          ["pro", "Pro Stats", (sGroups.minor.length && sGroups.pro.length)
            ? `<div class="st-lvl" role="group" aria-label="Pro stats level"><button type="button" class="st-lvb" data-lv="major" aria-pressed="true">Major League Stats</button><button type="button" class="st-lvb" data-lv="minor" aria-pressed="false">Minor League Stats</button></div><div class="st-lvp" data-lv="major">${[statKeyHTML, cardStatsHTML, proExtraHTML, ...sGroups.pro, pbSec, statSec(statX.filter(([k]) => /\b(NFL|MLB|NBA)\b/i.test(k)))].filter(Boolean).join("")}</div><div class="st-lvp" data-lv="minor" hidden>${sGroups.minor.join("")}</div>`
            : [statKeyHTML, cardStatsHTML, proExtraHTML, ...sGroups.minor, ...sGroups.pro, pbSec, statSec(statX.filter(([k]) => /\b(NFL|MLB|NBA)\b/i.test(k)))].filter(Boolean).join("")],
          ["cards", "Card Collection Stats", myCardsHTML],
          ["video", "Video", videoHTML + (watch ? `<div>${watch}</div>` : "")],
          ["awards", "Awards", awardsAll ? `<section class="st-awards"><h2>Awards and Highlights</h2><ul class="plain">${awardsAll}</ul></section>` : ""],
          ["teams", "Teams", `${teamsAll ? `<section><h2>Pro Teams</h2><ul class="plain">${teamsAll}</ul></section>` : ""}${coachingAll ? `<section><h2>Coaching Career</h2><ul class="plain">${coachingAll}</ul></section>` : ""}`]];
        if (((DATA.site.playerExtras || {})[slug] || {}).noCollege) TABS.splice(TABS.findIndex(([k]) => k === "college"), 1);   // never competed in college (Dave McDonald): no College Stats tab
        const on = TABS.some(([k]) => k === STEADY_TAB) ? STEADY_TAB : "bio";
        const tabBtns = TABS.map(([k, lb, html]) => `<button type="button" role="tab" class="st-tab${html ? "" : " off"}" id="st-t-${k}" data-tab="${k}" aria-controls="st-p-${k}" aria-selected="${k === on}">${lb}</button>`).join("");
        const panes = TABS.map(([k, lb, html]) => `<div class="st-pane" role="tabpanel" id="st-p-${k}" aria-labelledby="st-t-${k}"${k === on ? "" : " hidden"}>${html || `<p class="st-empty">No ${k === "bio" ? "biography" : lb.toLowerCase()} for ${esc(info.name)} yet.</p>`}</div>`).join("");
        const nav = playerNav(slug, info);
        const bdg = heroBadges();
        const TRO = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, LOGO = (u, alt) => `<img alt="${alt}" src="${u}" onerror="this.replaceWith(document.createTextNode('★'))">`;
        const BIC = {
          lombardi: TRO(`<ellipse cx="13" cy="6.2" rx="2.9" ry="4.6" transform="rotate(35 13 6.2)"/><path d="M11.4 7.6l1.9 1.3M10.6 11.2 10 19.5h4l-.6-7.6M7.5 19.5h9V22h-9z"/>`),
          ws: TRO(`<path d="M5.5 14 4.5 4.5M8.7 14 8.2 3.5M12 14V3M15.3 14l.5-10.5M18.5 14l1-9.5M4.5 4.5l2 .6-1.8 1M8.2 3.5l2 .6-1.8 1M12 3l2 .6-1.8 1M15.8 3.5l2 .6-1.8 1M19.5 4.5l2 .6-1.8 1"/><ellipse cx="12" cy="14.5" rx="7.5" ry="1.6"/><path d="M8 16.2 9 20h6l1-3.8M6.5 20h11V22h-11z"/>`),
          nba: TRO(`<circle cx="12" cy="4.8" r="2.8"/><path d="M9.2 4.8h5.6M12 2v5.6M7.5 8.5h9l-1.6 3.5H9.1zM9.6 9.5l1 2.5M14.4 9.5l-1 2.5M10.5 12 9.8 19.5h4.4l-.7-7.5M7.5 19.5h9V22h-9z"/>`),
          natl: TRO(`<path d="M12 2c2.6 2.6 3.1 7.4 0 13-3.1-5.6-2.6-10.4 0-13zM12 4.5v8M10.4 7h3.2M10.4 9.5h3.2M10.3 15h3.4l.9 4.5H9.4zM7.5 19.5h9V22h-9z"/>`),
          nfl: LOGO("https://upload.wikimedia.org/wikipedia/en/thumb/a/a2/National_Football_League_logo.svg/120px-National_Football_League_logo.svg.png", "NFL"),
          neb: LOGO("https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Nebraska_Cornhuskers_logo.svg/120px-Nebraska_Cornhuskers_logo.svg.png", "Nebraska"),
          aw: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/></svg>`,
          nstat: "", yrs: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>` };
        const badgeHTML = (x) => { if (x.raw) return x.raw;
          if (x.c === "aw") return `<div class="hof plq"><div class="hof-ic ic-${x.ic}${x.logo || /^(nfl|neb)$/.test(x.ic) ? " ic-logo" : ""}">${x.logo ? LOGO(x.logo, "") : BIC[x.ic]}</div><div><div class="hof-k">${esc(x.k)}</div><b>${esc(x.b)}</b>${x.s ? `<small>${esc(x.s)}</small>` : ""}</div></div>`;
          const tag = x.href ? "a" : "div", ic = x.ic || x.c;
          return `<${tag} class="st-bdg ${x.c}"${x.href ? ` href="${esc(x.href)}" target="_blank" rel="noopener"` : ""}><i class="st-bic ic-${ic}${/^(lombardi|ws|nba|natl)$/.test(ic) ? " ic-trophy" : /^(nfl|neb)$/.test(ic) ? " ic-logo" : ""}">${BIC[ic]}</i><div class="st-bt">${x.k ? `<span class="st-bk">${esc(x.k)}</span>` : ""}<b>${x.n ? `<em>${esc(x.n)}</em> ` : ""}${esc(x.b)}</b>${x.s ? `<small>${esc(x.s)}</small>` : ""}</div></${tag}>`; };
        return `<div class="wrap pl c-husker pl-steady">
        <div class="st-bar"><a class="back" href="${back}">← ${esc(backLabel)}</a>${nav}</div>
        <div class="st-hero">
          <div class="pl-card">${photoHTML}</div>
          <div class="st-main">
            <div class="kick">${kickText}</div>
            <h1 class="st-name">${esc(info.name)}</h1>
            <a class="th-pill" data-th="${esc(slug)}" href="#/theater/${esc(slug)}" hidden>▶ View His Highlight Theater</a>
            <div class="st-sig">${signatureHTML(slug, info.name)}</div>
          </div>
          <aside class="st-rail" aria-label="${esc(bdg.head)}">
            <div class="st-k">${esc(bdg.head)}</div>
            <div class="st-bdgs n${bdg.items.length}">${bdg.items.map(badgeHTML).join("")}</div>
            ${tcdbHTML}
          </aside>
        </div>
        <dl class="facts st-facts">${slots.map(([k, v, star]) => factHTML([k, v && String(v).trim() ? v : "—", star])).join("")}</dl>
        <div class="st-body">
          <aside class="st-side">${tlArgs ? careerTimeline({ ...tlArgs, vertical: true }) : ""}</aside>
          <div class="st-content">
            ${timelineHTML}
            <div class="st-tabrow"><div class="st-tabs" role="tablist" aria-label="${esc(info.name)}: details">${tabBtns}</div>${statsLink ? `<a class="st-statlink" href="${esc(statsLink)}" target="_blank" rel="noopener">Career stats at ${esc(siteName(statsLink))} ↗</a>` : ""}</div>
            <div class="pl-grid st-panel st-scroll" tabindex="0">${panes}</div>
          </div>
        </div>
        ${tailHTML.replace(/<section class="more-huskers">/, '<section class="more-huskers st-mh">')}
      </div>`;
      };
      $("#app").innerHTML = steadyHTML();
      // A published Highlight Theater (not private, with at least one stop) adds this pill under the player's name (Ian, 2026-12-17).
      (ROT_DATA || (ROT_DATA = fetch("data/theater.json").then((r) => (r.ok ? r.json() : null)).catch(() => null))).then((d) => {
        const t = d && (d.players || []).find((x) => x.slug === slug && (x.moments || []).length && (PRIV || !x.private)), el = $(".th-pill[data-th]");
        if (t && el && el.dataset.th === slug) el.hidden = false;
      });
      state.list = scans;
      steadyAfter(slug, { scans, hero, name: info.name });
      // Players who went on to coach show "/ Coach" after the position (Ian, 2026-12-12; the CO tag in data/positions.json).
      // A player whose sources give no position text still has a Position Filter group: the top line names it instead of the generic "Nebraska Cornhusker" (Ian, 2026-12-14).
      // Stat write-up, private while Ian reviews it (scripts/build_stat_bios.py).
      if (PRIV && football) fetch("data/stat-bios.json", { cache: "no-cache" }).then((r) => r.json()).then((d) => { const el = $("#app .st-nums"); if (el && d[slug]) el.innerHTML = `<h3>By the Numbers</h3><p>${esc(d[slug])}</p>`; });
      loadPositions(() => { const k = $("#app .st-main .kick"), G = { QB: "Quarterback", "WR/TE": "Wide Receiver / Tight End", "RB/FB": "Running Back / Fullback", OL: "Offensive Lineman", DL: "Defensive Lineman", LB: "Linebacker", DB: "Defensive Back", "K/P/LS": "Kicker / Punter", P: "Pitcher", C: "Catcher", "1B": "First Baseman", "2B": "Second Baseman", "3B": "Third Baseman", SS: "Shortstop", OF: "Outfielder", G: "Guard", F: "Forward" };
        if (k && /^Nebraska Cornhuskers?\b/i.test(k.textContent)) { const gs = posOf(info.name, sport).filter((g) => G[g]); const co = posOf(info.name, sport).includes("CO"); if (gs.length) k.textContent = gs.slice(0, 2).map((g) => G[g]).join(" / "); else if (co) k.textContent = "Coach"; }
      });
      loadPositions(() => { const k = $("#app .st-main .kick"); if (k && posOf(info.name, sport).includes("CO") && !/coach/i.test(k.textContent)) k.textContent += " / Coach"; if (k && sport === "baseball" && posOf(info.name, "football").includes("K/P/LS") && !/punter/i.test(k.textContent)) k.textContent = k.textContent.replace(/( \/ Coach)?$/, " / Punter$1");
        // Offensive linemen and long snappers with no college stats have no College Stats tab (Ian, 2026-12-13); ones with stats keep it.
        const gs = sport === "football" ? posOf(info.name, "football") : [], pane = $("#st-p-college");
        const noStats = pane && (pane.querySelector(".st-empty") || (!pane.querySelector("table, img, iframe, .pb-sec") && /^\s*(College Stats)?\s*(Not available yet\.)?\s*$/i.test(pane.textContent)));   // "Not available yet." counts as empty too (Doug Glaser; Ian, 2026-12-18)
        if (noStats && ((gs.includes("OL") && gs.every((g) => g === "OL" || g === "CO")) || /long snapper/i.test(String(info.position || "")))) { pane.remove(); const tb = $("#st-t-college"); if (tb) { if (tb.getAttribute("aria-selected") === "true") { const b = $("#st-t-bio"); b && b.click(); } tb.remove(); } } });
      // The photo itself becomes the watermarked copy (like the viewer's), so "Open image in new tab" or "Save image"
      // gets IANBADEER.COM too; the CSS mark shows until it's ready, then steps aside.
      const heroIm = hero && $(".pl-card .pl-ph:not(.fd-hero) img");
      if (heroIm) marked(hero.id, hero.rk).then((u) => {
        if (!heroIm.isConnected) return;
        heroIm.addEventListener("load", () => heroIm.parentNode.classList.add("baked"), { once: true });
        heroIm.src = u.marked;
      }).catch(() => {});
    }));
  }



  /* ---------- Media: articles, videos and podcasts (config/site.json "media") ---------- */
  function media() {
    setNav("media"); setTitle("Media");
    const m = DATA.site.media || {}, items = m.items || [];
    const when = (it) => it.date ? `<span>${esc(it.date)}</span>` : "";
    const meta = (it) => `<div class="md-meta"><b>${esc(it.outlet || "")}</b>${when(it)}</div>`;
    const watch = items.filter((it) => it.type === "video"), listen = items.filter((it) => it.type === "podcast"), read = items.filter((it) => it.type === "article");
    const vid = (it) => `<figure class="vid md-card">
        ${it.youtube ? `<div class="vid-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.youtube)}${it.start ? `?start=${+it.start}` : ""}" title="${esc(it.title || "Video")}" loading="lazy"
          referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>` : ""}
        ${/^https:\/\/(creators|open)\.spotify\.com\//.test(it.spotify || "") ? `<iframe class="md-pod" src="${esc(it.spotify)}" title="${esc(it.title || "Podcast")}" loading="lazy" allow="encrypted-media"></iframe>` : ""}
        <figcaption>${meta(it)}<h3>${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)} ↗</a>` : esc(it.title)}</h3>${it.note ? `<p>${esc(it.note)}</p>` : ""}</figcaption></figure>`;
    const art = (it) => `<a class="md-art md-card" href="${esc(it.url)}" target="_blank" rel="noopener">${meta(it)}<h3>${esc(it.title)} ↗</h3>${it.note ? `<p>${esc(it.note)}</p>` : ""}</a>`;
    $("#app").innerHTML = `<div class="wrap ck md"><div class="c-head">
      <div class="kick">In the media</div><h1>Media</h1></div>
      ${m.intro ? `<p class="md-intro">${esc(m.intro)}</p>` : ""}
      ${watch.length ? `<h2 class="sub-h">Video</h2><div class="vids">${watch.map(vid).join("")}</div>` : ""}
      ${listen.length ? `<h2 class="sub-h">Podcasts</h2><div class="vids">${listen.map(vid).join("")}</div>` : ""}
      ${read.length ? `<h2 class="sub-h">Articles</h2><div class="md-arts">${read.map(art).join("")}</div>` : ""}
      ${items.length ? "" : `<p class="empty">Nothing here yet.</p>`}
    </div>`;
  }


  /* ---------- Highlight Theater (#/theater, #/theater/<slug>): exhibits with YouTube highlights beside the cards ----------
     Its code (assets/theater.min.js + .min.css) and data (data/theater.json, data/theater-built.json) load only when a theater page
     is visited, so other pages download nothing extra, and it never needs the full card list. It gets the few site helpers it uses
     below (the watermarked copy for the big card, file-name reading, the card viewer). Details: docs/THEATER.md. */
  const THEATER_V = "20261216j";   // bump with any change to assets/theater.js or theater.css (after scripts/minify_assets.sh)
  let THEATER_LOAD = null;
  const addAsset = (tag, attrs) => new Promise((ok, no) => { const el = Object.assign(document.createElement(tag), attrs); el.onload = ok; el.onerror = no; document.head.appendChild(el); });
  const loadTheater = () => THEATER_LOAD || (THEATER_LOAD = Promise.all([
    addAsset("link", { rel: "stylesheet", href: `assets/theater.min.css?v=${THEATER_V}` }),
    addAsset("script", { src: `assets/theater.min.js?v=${THEATER_V}` }),
    fetch("data/theater.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error("theater")))),
    fetch("data/theater-built.json").then((r) => (r.ok ? r.json() : null)).catch(() => null)])
    .then(([, , data, built]) => ({ data: { ...data, players: (data.players || []).filter((p) => PRIV || !p.private) }, built })).catch((err) => { THEATER_LOAD = null; throw err; }));
  const THEATER_API = {
    esc, parse, setTitle, img: (id, rk, w) => img(id, rk, w), marked: (id, rk, w) => marked(id, rk, w), site: () => DATA.site,
    card: (id) => (CARDS_READY ? CARDS.find((c) => c.id === id) || null : null),
    // "Open Full Scan": the site's own card viewer (zoom, back, save); the card list loads first if it hasn't yet.
    openScans: (ids, k) => loadCards().then(() => { const list = ids.map((x) => CARDS.find((c) => c.id === x)).filter(Boolean); if (list.length) openViewer(Math.max(0, Math.min(k, list.length - 1)), list); }),
  };
  function theaterPage(slug, moment) {
    setNav("theater"); setTitle("Highlight Theater");
    const here = HASH().split("?")[0];
    if (!window.IBTheater && !$("#sk")) $("#app").innerHTML = '<div class="wrap"><p class="muted">Loading…</p></div>';
    loadTheater().then(({ data, built }) => { if (HASH().split("?")[0] === here) window.IBTheater.mount($("#app"), { data, built, slug: slug || "", moment: moment || "", api: THEATER_API }); },
      () => { if (HASH().split("?")[0] === here) $("#app").innerHTML = '<p class="empty">The Highlight Theater didn\'t load. Refresh the page to try again.</p>'; });
  }

  /* ---------- Rainbows: every version (parallel) I have of one card ---------- */
  // Same year, set, card number and player = one rainbow, whatever the color. A color or parallel word at the end of
  // the set name ("Signature Materials Black") is ignored; "Set - Parallel" names already keep the parallel apart.
  // A card's player without a letterman code ("Brandon Jackson 2A" → "Brandon Jackson").
  const plainTitle = (x) => (x.title || "").replace(/\bLetter\s+0?\d{1,2}\s+[A-Z]\b/g, " ").replace(/(?:^|\s)0?\d{1,2}\s?[A-Z](?=\s|$)|(?:^|\s)\d\s\d(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  const PARALLEL_WORDS = /(?:\s+(?:gold(?:en)?|silver|black|red|blue|green|orange|purple|pink|platinum|bronze|copper|emerald|sapphire|ruby|white|yellow|aqua|teal|magenta|holo(?:foil)?|refractors?|prizms?|parallel|foil|rainbow|mojo|wave|shimmer|atomic|x-?fractors?|superfractors?|printing plates?|press proofs?|proofs?|framed|vintage stock|independence day|camo|tie-?dye|cracked ice|mirror|spectrum|chrome|prime|limited))+$/i;
  // Product names that end in one of those words ("Panini Prizm", "Topps Chrome") keep it (Ian, 2026-12-22); only what follows can be a parallel.
  const PRODUCT = /^.*?(?:\b(?:Topps|Bowman(?: University| Draft)?|Stadium Club|& Ginter) Chrome(?: Platinum(?: Anniversary)?| Black| Sapphire)?|\bPanini (?:Prizm(?: Black)?|Black(?: Gold)?|Limited)|\b(?:Leaf|Donruss|Classic Images) Limited|\b(?:Topps|Bowman|Fleer) Platinum|\bTopps Turkey Red|\b(?:Upper Deck|UD) (?:Spectrum|Black)|\b(?:Topps|Playoff|Rookies Signature) Prime|\bPacific(?: Prism)? Atomic)(?![\w-])/i;
  const setName = (t) => { const p = (String(t).match(PRODUCT) || [""])[0]; return p + String(t).slice(p.length).replace(PARALLEL_WORDS, ""); };
  // A second or third copy of a card ("... 2nd (Sold to ...)") is the same card for rainbows and sets.
  const copyKey = (x) => x.name.toLowerCase().replace(/\s+(?:2nd|3rd|\d+th)\b(?:\s*\([^)]*\))?\s*$/, "").trim();
  let RAINBOWS = null;
  /* ---------- Binder view: any card list as 9-pocket binder pages (two pages side by side on wide screens) ----------
     Pockets frame the card; nothing is drawn on the scan. Letterman pages add empty "Need" pockets for missing letters. */
  const BINDER = { items: [], k: 0, title: "" };
  const binderBtn = () => `<button type="button" class="btn binder-btn" data-binder>${BINDER_ICON} Binder view</button>`;
  const BINDER_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5zM5 3v18M9 7h6M9 11h6"/></svg>`;
  function binderEl() {
    let b = $("#binder"); if (b) return b;
    document.body.insertAdjacentHTML("beforeend", `<div class="binder" id="binder" hidden role="dialog" aria-modal="true" aria-label="Binder view">
      <div class="v-top"><button type="button" class="v-ic" id="b-back" aria-label="Close binder"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <div class="v-mid"><b id="b-title"></b><span id="b-pos"></span></div>
        <div class="v-tools"><button type="button" class="v-ic" id="b-prev" aria-label="Previous page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" class="v-ic" id="b-next" aria-label="Next page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div></div>
      <div class="b-stage" id="b-stage"></div>
      <button type="button" class="b-side left" id="b-left" aria-label="Previous page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <button type="button" class="b-side right" id="b-right" aria-label="Next page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div>`);
    b = $("#binder");
    $("#b-back").onclick = () => closeBinder();
    $("#b-prev").onclick = $("#b-left").onclick = () => turn(-1); $("#b-next").onclick = $("#b-right").onclick = () => turn(1);
    let sx = null;
    $("#b-stage").addEventListener("touchstart", (e) => (sx = e.touches[0].clientX), { passive: true });
    $("#b-stage").addEventListener("touchend", (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 50) turn(dx < 0 ? 1 : -1); });
    $("#b-stage").addEventListener("click", (e) => {
      const p = e.target.closest("[data-bk]"); if (!p) return;
      const cards = BINDER.items.filter((x) => !x.empty), c = BINDER.items[+p.dataset.bk];
      openViewer(cards.indexOf(c), cards);
    });
    addEventListener("keydown", (e) => { if (b.hidden || !$("#viewer").hidden) return; if (e.key === "ArrowLeft") turn(-1); else if (e.key === "ArrowRight") turn(1); else if (e.key === "Escape") closeBinder(); });
    addEventListener("popstate", () => { if (!b.hidden && !(history.state && (history.state.binder || history.state.v))) hideBinder(); });
    return b;
  }
  const perView = () => (window.matchMedia("(min-width: 900px)").matches ? 2 : 1);
  // The binder has its own address (…?binder=3 = page 3), so a binder page can be shared or reloaded.
  const withBinder = (hash, page) => { const [path, qs = ""] = hash.split("?"); const prm = new URLSearchParams(qs); prm.delete("binder");
    if (page) prm.set("binder", page); const q = prm.toString().replace(/%2C/g, ","); return path + (q ? "?" + q : ""); };
  // Anything that doesn't fit a 9-pocket page stays out of the binder: decas and booklets, sizes written out
  // (3x5, 4x6, 5x7, 5x7.75, 8x10, 11x14…), oversized cards, box loaders and box toppers, postcards, posters,
  // Fatheads, photos, magazines and programs.
  const NOT_IN_BINDER = /\b(deca|booklets?|oversized?|box ?loaders?|box ?toppers?|post ?cards?|posters?|fathead|photos?|magazines?|programs?)\b|\b\d{1,2}(\.\d+)?\s*[x×]\s*\d{1,2}(\.\d+)?\b/i;
  function openBinder(items, title, page, shared) {
    const fits = (n) => !NOT_IN_BINDER.test(n.replace(/\b2\.5\s*[x×]\s*3\.5\b/gi, ""));   // a standard 2.5x3.5 card still fits
    items = items.filter((x) => x.empty || (fits(x.name || "") && !isWant(x)));   // Want List cards aren't in my binder
    const b = binderEl(); BINDER.items = items; BINDER.title = title;
    BINDER.k = Math.max(0, Math.min(Math.ceil(items.length / 9) - 1, (page || 1) - 1));
    if (shared) history.replaceState({ binder: 1 }, "", toURL(withBinder(HASH(), BINDER.k + 1)));
    else if (!(history.state && history.state.binder)) history.pushState({ binder: 1 }, "", toURL(withBinder(HASH(), BINDER.k + 1)));
    fitViewer(); b.hidden = false; document.body.style.overflow = "hidden"; drawBinder();
  }
  const binderAddress = () => { if (!$("#binder").hidden) history.replaceState(history.state, "", toURL(withBinder(HASH(), BINDER.k + 1))); };
  function hideBinder() { const b = $("#binder"); if (!b || b.hidden) return; b.hidden = true; document.body.style.overflow = ""; $("#b-stage").innerHTML = ""; }
  function closeBinder() {
    if (history.state && history.state.binder && !BINDER.shared) return history.back();
    hideBinder(); history.replaceState(null, "", toURL(withBinder(HASH(), 0))); BINDER.shared = false;
  }
  // Opening a shared binder address: wait for the page's cards, then open the binder on that page.
  function openSharedBinder(page) {
    let tries = 0;
    const go = () => { const items = state.binderItems && state.binderItems.length ? state.binderItems : state.list;
      if (items && items.length && !$("#sk") && $("#app h1")) { BINDER.shared = true; openBinder(items, $("#app h1").textContent, page, true); }
      else if (tries++ < 50) setTimeout(go, 100); };
    setTimeout(go, 50);
  }
  // Page turns: the page lifts at the spine and flips over in 3D, showing the next page on its back (a real binder).
  let FLIPPING = false, QUEUED = 0;
  async function turn(d) {
    if (FLIPPING) { QUEUED = d; return; }   // a tap during a turn happens right after it, instead of being dropped
    const pages = Math.ceil(BINDER.items.length / 9), n = perView(), k = BINDER.k + d * n;
    if (k < 0 || k >= pages) return;
    FLIPPING = true;
    await preloadPages([k, k + 1].filter((p) => p < pages));
    if ($("#binder").hidden) { FLIPPING = false; return; }
    const old = BINDER.k; BINDER.k = k;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { FLIPPING = false; return drawBinder(); }
    binderAddress();
    const P = (p) => pageHTML(p, pages), stage = $("#b-stage");
    let under, leaf;
    if (n === 2) {
      // Next: the right page swings over to the left. Prev: the left page swings over to the right.
      under = d > 0 ? P(old) + P(k + 1) : P(k) + P(old + 1);
      leaf = d > 0 ? `<div class="b-leaf to-left"><div class="face front">${P(old + 1)}</div><div class="face back">${P(k)}</div></div>`
                   : `<div class="b-leaf to-right"><div class="face front">${P(old)}</div><div class="face back">${P(k + 1)}</div></div>`;
      if (d < 0 && !P(old + 1)) under = P(k) + `<div class="b-page b-ghost"></div>`;
      if (d > 0 && !P(k + 1)) under = P(old) + `<div class="b-page b-ghost"></div>`;
    } else {
      // One page at a time (phones): next lifts the page away to the left; prev brings the earlier page back over it.
      under = d > 0 ? P(k) : P(old);
      leaf = d > 0 ? `<div class="b-leaf single out"><div class="face front">${P(old)}</div><div class="face back"><div class="b-page b-backside"></div></div></div>`
                   : `<div class="b-leaf single in"><div class="face front">${P(k)}</div><div class="face back"><div class="b-page b-backside"></div></div></div>`;
    }
    stage.innerHTML = `<div class="b-spread flipping${n === 2 ? " two" : ""}">${under}${leaf}</div>`;
    placeRings();
    const lf = stage.querySelector(".b-leaf");
    const done = () => { if (!FLIPPING) return; FLIPPING = false; drawBinder(); const q = QUEUED; QUEUED = 0; if (q) turn(q); };
    lf.addEventListener("animationend", (e) => { if (e.target === lf) done(); });
    setTimeout(() => FLIPPING && done(), 1400);   // safety net
    updateBinderBar(pages, n);
  }
  // Binder images are loaded and decoded before a page is shown, and remembered (with their shape), so turning
  // a page never shows empty pockets or images popping in.
  const BIMG = new Map();
  window.__bimg = (el) => { BIMG.set(el.getAttribute("src"), [el.naturalWidth, el.naturalHeight]); if (el.naturalWidth > el.naturalHeight * 1.05) el.classList.add("land"); el.classList.add("ok"); };
  const pocketURL = (x) => (x && !x.empty ? img(x.id, x.rk, 400) : "");
  function preloadPages(ps) {
    const urls = ps.flatMap((p) => BINDER.items.slice(p * 9, p * 9 + 9).map(pocketURL)).filter((u) => u && !BIMG.has(u));
    const one = (u) => new Promise((ok) => { const im = new Image(); im.onload = () => { (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => { BIMG.set(u, [im.naturalWidth, im.naturalHeight]); ok(); }); }; im.onerror = ok; im.src = u; });
    return Promise.race([Promise.all(urls.map(one)), new Promise((ok) => setTimeout(ok, 700))]);
  }
  function pocketHTML(x, i) {
    if (!x) return `<div class="b-pk empty"></div>`;
    if (x.empty) return `<div class="b-pk need"><div class="b-need${x.sub ? " b-have" : ""}"><b>${esc(x.label || "?")}</b><small>${esc(x.sub || "Need")}</small></div></div>`;
    const u = pocketURL(x), m = BIMG.get(u);
    // A graded card shows just the card in the pocket: the slab and its label are cropped away on screen
    // (the scan itself is untouched). Based on a standard PSA/BGS slab.
    // A slab scanned sideways (label strip on the right) gets its own crop, then turns like other horizontal cards.
    if (x.tags && x.tags.has("graded")) return `<button type="button" class="b-pk slab" data-bk="${i}" aria-label="${esc(x.name || x.caption || "")}"><span class="slabcrop${m && m[0] > m[1] ? " wide" : ""}"><img alt="" decoding="sync" src="${u}"${m ? ` class="ok"` : ` onload="if (this.naturalWidth > this.naturalHeight) this.parentNode.classList.add('wide'); this.classList.add('ok'); __bimg(this)"`}></span></button>`;
    const cls = m ? `ok${m[0] > m[1] * 1.05 ? " land" : ""}` : "";
    return `<button type="button" class="b-pk" data-bk="${i}" aria-label="${esc(x.name || x.caption || "")}"><img alt="" decoding="sync" src="${u}"${cls ? ` class="${cls}"` : ` onload="__bimg(this)"`}></button>`;
  }
  const HOLES = [17, 50, 83];
  const pageHTML = (p, pages) => p < 0 || p >= pages ? "" : `<div class="b-page${p % 2 ? " right" : ""}">${Array.from({ length: 9 }, (_, j) => pocketHTML(BINDER.items[p * 9 + j], p * 9 + j)).join("")}<span class="b-num">${p + 1}</span>${HOLES.map((t) => `<i class="b-hole" style="top:${t}%"></i>`).join("")}</div>`;
  // The D-ring mechanism, drawn from where the page holes actually are: a steel plate down the spine (or along the
  // left edge with one page) and three rings running into the holes.
  function placeRings() {
    const sp = $("#b-stage .b-spread"); if (!sp) return;
    sp.querySelector(".b-mech")?.remove();
    const r0 = sp.getBoundingClientRect(), two = sp.classList.contains("two"), zf = (sp.offsetWidth && r0.width / sp.offsetWidth) || 1;   // the binder is zoomed on big windows: measure in its own (unzoomed) pixels
    const pages = [...sp.children].filter((x) => x.classList.contains("b-page") && !x.classList.contains("b-ghost"));
    if (!pages.length || (two && pages.length < 2)) return;
    const hole = (pg, k) => { const h = pg.querySelectorAll(".b-hole")[k].getBoundingClientRect(); return [(h.left + h.width / 2 - r0.left) / zf, (h.top + h.height / 2 - r0.top) / zf, h.width / zf]; };
    const W = r0.width / zf, H = r0.height / zf, t = Math.max(7, Math.min(11, W / 90));
    const plateX = two ? W / 2 : 30, plateW = Math.max(16, t * 2.1);
    const ys = HOLES.map((_, k) => hole(pages[0], k)[1]), top = Math.max(22, ys[0] - (ys[1] - ys[0]) * 0.55), bot = Math.min(H - 22, ys[2] + (ys[1] - ys[0]) * 0.55);
    let svg = `<svg class="b-mech" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs>
      <linearGradient id="bm-plate" x1="0" x2="1"><stop offset="0" stop-color="#5d636a"/><stop offset=".18" stop-color="#aeb4ba"/><stop offset=".42" stop-color="#eef1f3"/><stop offset=".55" stop-color="#c9ced3"/><stop offset=".8" stop-color="#868c93"/><stop offset="1" stop-color="#53585e"/></linearGradient>
      <linearGradient id="bm-ring" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c8289"/><stop offset=".22" stop-color="#f4f6f7"/><stop offset=".42" stop-color="#d3d7db"/><stop offset=".7" stop-color="#7f858c"/><stop offset="1" stop-color="#4b5056"/></linearGradient>
</defs>
      <rect x="${plateX - plateW / 2 + 2}" y="${top + 3}" width="${plateW}" height="${bot - top}" rx="${plateW / 2}" fill="rgba(0,0,0,.22)"/>
      <rect x="${plateX - plateW / 2}" y="${top}" width="${plateW}" height="${bot - top}" rx="${plateW / 2}" fill="url(#bm-plate)" stroke="rgba(0,0,0,.35)" stroke-width=".8"/>
      ${[top + plateW * 0.75, bot - plateW * 0.75].map((y) => `<circle cx="${plateX}" cy="${y}" r="${plateW * 0.18}" fill="#8b9197" stroke="#4d5258" stroke-width=".8"/><circle cx="${plateX - plateW * 0.05}" cy="${y - plateW * 0.05}" r="${plateW * 0.07}" fill="#f2f4f5"/>`).join("")}`;
    HOLES.forEach((_, k) => {
      const [xa, y] = two ? hole(pages[0], k) : [plateX, hole(pages[0], k)[1]];
      const xb = two ? hole(pages[1], k)[0] : hole(pages[0], k)[0];
      // A ring seen from above: a round steel bar from hole to hole (from the plate to the hole with one page), its
      // shadow on the pages, and a bright line along the top where the light catches it.
      svg += `<rect x="${xa - t * 0.2}" y="${y - t / 2 + t * 0.55}" width="${xb - xa + t * 0.4}" height="${t}" rx="${t / 2}" fill="rgba(0,0,0,.25)"/>
        <rect x="${xa - t * 0.15}" y="${y - t / 2}" width="${xb - xa + t * 0.3}" height="${t}" rx="${t / 2}" fill="url(#bm-ring)" stroke="rgba(0,0,0,.4)" stroke-width=".7"/>
        <rect x="${xa + t * 0.3}" y="${y - t * 0.28}" width="${Math.max(0, xb - xa - t * 0.6)}" height="${t * 0.14}" rx="${t * 0.07}" fill="rgba(255,255,255,.85)"/>`;
    });
    sp.insertAdjacentHTML("beforeend", svg + "</svg>");
  }
  addEventListener("resize", () => { if ($("#binder") && !$("#binder").hidden && !FLIPPING) placeRings(); });
  function updateBinderBar(pages, n) {
    $("#b-title").textContent = BINDER.title;
    const last = Math.min(pages, BINDER.k + n);
    $("#b-pos").textContent = `${n === 2 && last > BINDER.k + 1 ? `Pages ${BINDER.k + 1}–${last}` : `Page ${BINDER.k + 1}`} of ${pages} · ${fmt(BINDER.items.filter((x) => !x.empty).length)} scans`;
    const first = BINDER.k === 0, end = BINDER.k + n >= pages;
    $("#b-prev").disabled = $("#b-left").disabled = first; $("#b-next").disabled = $("#b-right").disabled = end;
  }
  function drawBinder() {
    const pages = Math.max(1, Math.ceil(BINDER.items.length / 9)), n = perView();
    BINDER.k -= BINDER.k % n;
    binderAddress();
    // The D-ring mechanism is drawn after layout (placeRings), from where the holes are.
    $("#b-stage").innerHTML = `<div class="b-spread${n === 2 ? " two" : ""}">${pageHTML(BINDER.k, pages)}${n === 2 ? pageHTML(BINDER.k + 1, pages) : ""}</div>`;
    setTimeout(() => preloadPages([BINDER.k + n, BINDER.k + n + 1, BINDER.k - n, BINDER.k - n + 1].filter((p) => p >= 0 && p < pages)), 300);
    requestAnimationFrame(placeRings);
    updateBinderBar(pages, n);
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-binder]")) return;
    const items = state.binderItems && state.binderItems.length ? state.binderItems : state.list;
    if (items.length) openBinder(items, ($("#app h1") || {}).textContent || "Binder");
  });

  /* Best of the Best: the standout cards (1/1s, bat knobs, laundry tags, nameplates, buttons, shields, SSPs, low-numbered
     prime patches and autographs), cycling in and out on the stats page. */
  const BEST_RULES = [[/\bknob/i, 9], [/laundry|\btag\b|logo ?man/i, 8], [/nameplate|shield|button|barrel/i, 7], [/\bssp\b|\bSP\b(?! Authentic| Game| Legendary| Signature| Top| Chirography)|super short|image variation|\bvariation\b/i, 6],
    [/\bprime\b|jumbo/i, 4], [/booklet|dual auto|triple auto|quad auto|cut auto/i, 3]];
  function bestScore(c) {
    let n = BEST_RULES.reduce((t, [re, v]) => t + (re.test(c.name) ? v : 0), 0);
    if (c.one) n += 10; else if (c.serial && c.serial <= 5) n += 7; else if (c.serial && c.serial <= 10) n += 5; else if (c.serial && c.serial <= 25) n += 2;
    if (c.tags.has("auto") && c.tags.has("relic")) n += 3; else if (c.tags.has("auto")) n += 1;
    return n;
  }
  let BEST_TIMER = 0;
  function bestShow(cards) {
    clearInterval(BEST_TIMER);
    const pool = cards.filter((c) => !isWant(c))   // only cards I own, not the Want List
      .map((c) => [bestScore(c), c]).filter(([n]) => n >= 9).sort((a, b) => b[0] - a[0]).map((x) => x[1])
      .filter((c, k, a) => a.findIndex((x) => x.name === c.name) === k).slice(0, 80);   // a card filed in two collections counts once
    for (let k = pool.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [pool[k], pool[j]] = [pool[j], pool[k]]; }
    // As many cards as fit: two full rows on wide screens (three on phones), from the grid's column count.
    const box = () => $("#best");
    let N = 6, next = 0;
    const fit = () => { const b = box(); if (!b) return;
      b.innerHTML = '<div class="best-slot"></div>';
      const cols = getComputedStyle(b).gridTemplateColumns.split(" ").filter(Boolean).length || 2;
      N = Math.min(pool.length, cols * (cols <= 2 ? 3 : 2));
      b.innerHTML = pool.slice(next % pool.length).concat(pool).slice(0, N).map((c) => `<div class="best-slot">${cardHTML(c)}</div>`).join("");
      next += N; };
    setTimeout(fit, 0);
    let rt = 0; const onResize = () => { if (!box()) return removeEventListener("resize", onResize); clearTimeout(rt); rt = setTimeout(fit, 250); };
    addEventListener("resize", onResize);
    state.list = pool;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || pool.length <= 6) return pool;
    let slot = 0;
    BEST_TIMER = setInterval(() => {
      const b = box(); if (!b) return clearInterval(BEST_TIMER);
      if (!$("#viewer").hidden || document.hidden) return;
      if (pool.length <= N) return;
      const el = b.children[slot % N]; slot += 1 + Math.floor(Math.random() * Math.max(1, N - 1));
      const onScreen = new Set([...b.querySelectorAll(".cd[data-i]")].map((x) => +x.dataset.i));
      let c = pool[next++ % pool.length], tries = 0;
      while (onScreen.has(c.i) && tries++ < pool.length) c = pool[next++ % pool.length];
      el.classList.add("out");
      setTimeout(() => { el.innerHTML = cardHTML(c); el.classList.remove("out"); el.classList.add("in"); setTimeout(() => el.classList.remove("in"), 700); }, 600);
    }, 2600);
    return pool;
  }

  // Every player in the scans, most cards first (#/stats/players). Each row opens a search for that player.
  function statsPlayers() {
    setNav(""); setTitle("Players by number of scans");
    const m = new Map(); CARDS.forEach((c) => { if (!isOwnedScan(c) || !c.title) return; const n = plainTitle(c); if (n) m.set(n, (m.get(n) || 0) + 1); });
    const rows = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), max = rows.length ? rows[0][1] : 1;
    $("#app").innerHTML = `<div class="wrap stp"><a class="back" href="#/stats">← Scanned Collection Stats</a>
      <div class="c-head"><div class="kick">Scanned Collection Stats</div><h1>Players by Number of Scans</h1><p>${fmt(rows.length)} players, most scans first. These are the cards scanned into the site, not every card I own. Tap a player to see his scans.</p></div>
      <section class="st-box"><ol class="st-bars st-rank">${rows.map(([n, k], i) => `<li><a href="#/search/${encodeURIComponent("=" + n)}"><b><span class="st-r">${i + 1}</span>${esc(n)}</b><i style="--w:${(k / max) * 100}%"></i><em>${fmt(k)}</em></a></li>`).join("")}</ol></section></div>`;
  }

  // Player-list thumbnails: a horizontal card gets a horizontal frame of its own shape (same height, wider), shown whole.
  // ProBallers Player Unit widget: load its script once, then draw every widget on the page (the SPA adds pages after load).
  window.loadProballers = () => {
    // The widget's own render() runs once per page load (it sets rendered = true and returns early after that), so a second NBA player
    // reached without a reload never drew. After the first draw, call renderWidgets() directly (it also skips re-adding the font and CSS).
    const go = () => { try { const W = window.PbPlayerPlayerUnitWidget; if (!W) return; if (W.rendered) W.renderWidgets(); else W.render(); } catch (e) {} };
    if (window.PbPlayerPlayerUnitWidget) return go();
    if (window.__pbLoading) return; window.__pbLoading = true;
    const sc = document.createElement("script"); sc.src = "https://widgets.proballers.com/dist/player-player-unit-widget-v1.0.js"; sc.onload = go; document.head.appendChild(sc);
  };
  const fdLazy = (() => { const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; io.unobserve(e.target); const u = e.target.dataset.bg; if (u) e.target.style.backgroundImage = `url('${u}')`; }), { rootMargin: "300px" }) : null;
    const scan = (n) => { if (n.nodeType !== 1) return; (n.matches && n.matches("[data-bg]") ? [n] : []).concat([...n.querySelectorAll("[data-bg]")]).forEach((el) => { if (io) io.observe(el); else el.style.backgroundImage = `url('${el.dataset.bg}')`; }); };
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true });
    return scan; })();
  window.thumbFit = (im) => { const w = im.naturalWidth, h = im.naturalHeight, f = im.parentNode;
    if (w > h * 1.05) { f.classList.add("land"); f.style.aspectRatio = `${w} / ${h}`; f.style.setProperty("--ar", (w / h).toFixed(3)); } im.classList.add("ok"); };   // the frame's size comes from --ar in CSS, capped in width (custom crops can be very wide)
  // List-page fan: a horizontal card stays upright in a frame of its own shape (no bars, nothing trimmed), made wider
  // than the upright cards so it shows at a similar size.
  window.fanFit = (im, src = im) => {
    const w = src.naturalWidth, h = src.naturalHeight, land = w > h * 1.05, fr = im.parentNode;
    im.classList.toggle("land", land); fr.classList.toggle("land", land);
    fr.style.aspectRatio = land ? `${w} / ${h}` : ""; fr.style.setProperty("--ar", land ? (w / h).toFixed(3) : "");
  };

  /* ---------- About & sharing (#/about): config "sharing" ---------- */
  function aboutPage() {
    setNav(""); setTitle("About & sharing");
    const linkify = (t) => esc(t).replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, x, u) => `<a href="${u}" target="_blank" rel="noopener">${x}</a>`);
    const secs = ((DATA.site.sharing || {}).sections || []);
    $("#app").innerHTML = `<div class="wrap about"><div class="c-head"><h1>About &amp; Sharing</h1></div>
      ${secs.map((s) => `<section class="about-sec"><h2>${esc(s.title)}</h2><p>${linkify(s.text)}</p></section>`).join("")}</div>`;
  }
  /* ---------- Collection stats (#/stats) ---------- */
  // TCDb collection cards (data/tcdb/*-collection.json) that have a scan, matched like rainbow versions.
  let TCOV = null;
  const tcdbCoverage = () => TCOV || (TCOV = (async () => {
    const have = new Set(CARDS.filter((c) => !isWant(c)).map((c) => { const k = rainbowKey(c); return k ? k + "|" + haveKey(c) : ""; }).filter(Boolean)), out = [];
    for (const [f, label] of [["football", "Football"], ["baseball", "Baseball"], ["basketball", "Basketball"], ["multi-sport", "Multi-sport"], ["misc-sports", "Other sports"]]) {
      const d = await fetch(`data/tcdb/${f}-collection.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})); let got = 0, total = 0, skip = 0;
      (d.cards || []).forEach(([name]) => { const x = parse(name.replace(/\s+VAR(?:VAR)?:.*$/, "").trim()), k = x && x.tags ? rainbowKey(x) : null; if (!k) { skip++; return; } total++; if (have.has(k + "|" + haveKey(x))) got++; });
      out.push({ label, got, total, skip });
    }
    return out; })());
  /* ---------- Website completeness tracker (#/tracker, in the Explore menu) ----------
     Player numbers come from data/tracker.json (scripts/scrape_tracker.js + scripts/build_tracker.py read what each player page shows);
     rainbows are counted live from the scans and the TCDb collection. */
  function trackerPage() {
    setNav("tracker"); setTitle("Site completeness tracker");
    if (!TW) { $("#app").innerHTML = '<div class="wrap"><p class="muted">Loading…</p></div>'; return void tcdbWants().then(() => HASH().startsWith("#/tracker") && trackerPage()); }
    if (!window.TRK) { $("#app").innerHTML = '<div class="wrap"><p class="muted">Loading…</p></div>';
      return void fetch("data/tracker.json").then((r) => r.json()).catch(() => ({ players: [] })).then((d) => { window.TRK = d; HASH().startsWith("#/tracker") && trackerPage(); }); }
    const D = window.TRK, all = D.players.filter((r) => !r.coach), pc = (n, t) => (t ? Math.floor((n / t) * 100) : 0);
    const bar = (label, n, t, note = "") => `<div class="tk-bar"><div class="tk-top"><b>${esc(label)}</b><span>${fmt(n)} of ${fmt(t)} · <strong>${pc(n, t)}%</strong></span></div><div class="bar"><i style="width:${t ? (n / t) * 100 : 0}%"></i></div>${note ? `<small>${note}</small>` : ""}</div>`;
    const byList = (rows, ok) => [...new Set(rows.map((r) => r.list))].sort().map((l) => { const g = rows.filter((r) => r.list === l); return bar(l, g.filter(ok).length, g.length); }).join("");
    // Every list of players still to do is sorted by last name (Ian, 2026-12-12).
    const byLast = (rows, f = (r) => r.name) => [...rows].sort((a, b) => lastName(f(a)).localeCompare(lastName(f(b))));
    const names = (rows, why) => rows.length ? `<details class="tk-more"><summary>${fmt(rows.length)} to go</summary><ul>${byLast(rows).map((r) => `<li><a href="#/player/${esc(r.slug)}">${esc(r.name)}</a>${why ? ` <em>${esc(why(r))}</em>` : ""}</li>`).join("")}</ul></details>` : "";
    // Rainbows: every group with a scan; versions I have scanned vs versions in my TCDb collection I haven't scanned yet.
    const rb = [];
    RAINBOWS || rainbowOf(CARDS[0] || {});
    [...RAINBOWS.values()].forEach((l) => { const c = l.find((x) => !x.tw && !x.th && !isWant(x)); if (!c) return;
      const a = rainbowOf(c), h = rainbowHave(c, a), nd = rainbowNeeds(c, a, h); if (!a.length || a.length + h.length + nd.length < 2) return;
      rb.push({ c, scanned: a.length, unscanned: h.length, need: nd.length }); });
    const rbS = rb.reduce((n, x) => n + x.scanned, 0), rbU = rb.reduce((n, x) => n + x.unscanned, 0), rbFull = rb.filter((x) => !x.unscanned).length;
    const rbOpen = rb.filter((x) => x.unscanned).sort((x, y) => y.unscanned - x.unscanned);
    const bios = all, bioOk = (r) => r.bio;
    const tlOk = (r) => r.neb && ((r.pro && !r.undated) || r.dn || r.list === "College"), tlWhy = (r) => [!r.neb && "no Nebraska bar", !r.pro && !r.dn && r.list !== "College" && "no pro teams", r.undated && "team without a year"].filter(Boolean).join(", ");
    const logoRows = all.filter((r) => r.logoBars), logoHave = logoRows.reduce((n, r) => n + r.logoHave, 0), logoAll = logoRows.reduce((n, r) => n + r.logoBars, 0);
    const miss = new Map(); all.forEach((r) => r.logoMiss.forEach((t) => miss.set(t, (miss.get(t) || 0) + 1)));
    const stRows = all.filter((r) => !r.proStatsExempt), csRows = all.filter((r) => r.final >= 1962 && !(r.oline && !r.collegeStats));   // offensive linemen and long snappers are listed only when they show college stats (Ian, 2026-12-13)
    const sport = (rows, ok) => ["football", "baseball", "basketball"].map((s) => { const g = rows.filter((r) => r.sport === s); return g.length ? bar(s[0].toUpperCase() + s.slice(1), g.filter(ok).length, g.length) : ""; }).join("");
    // Hall of Fame: Nebraska and College members matched to a player page; Canton members that have a page.
    const hofDone = () => { const mk = (list, college) => { const pl = list.filter((m) => !m.role), hit = new Set(all.map((r) => hofFor({ name: r.name, finalYear: r.final }, college))), got = pl.filter((m) => hit.has(m)); return { pl, got, miss: pl.filter((m) => !got.includes(m)) }; };
      const slugs = new Set(all.map((r) => r.slug)), proAll = Object.keys(PROHOF || {}); return { neb: mk(HOF || [], false), col: mk(CHOF || [], true), pro: [proAll.filter((x) => slugs.has(x)), proAll] }; };
    const hofLoad = HOF ? Promise.resolve() : fetch("data/hall-of-fame.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => { HOF = d.members || []; CHOF = d.college || []; PROHOF = d.pro || {}; PROHOFURL = d.proPaths || {}; });
    // Signatures: neon signatures on the site versus players I have an autograph of.
    const sigs = Object.keys((DATA.site.signatures || {})).filter((k) => !k.startsWith("_")), sigSet = new Set(sigs), haveRows = all.filter((r) => r.have);
    const sigOpen = haveRows.filter((r) => !sigSet.has(r.slug));
    // Autograph scans: players I have an autograph from whose page still says "Scan coming soon" (what he signed is in r.soon).
    const scanRows = haveRows.filter((r) => !r.coach), soonRows = scanRows.filter((r) => r.soon), soonTypes = [...new Set(soonRows.map((r) => r.soon))].sort((x, y) => soonRows.filter((r) => r.soon === y).length - soonRows.filter((r) => r.soon === x).length);
    const scanBox = D.players.some((r) => r.soon !== undefined) ? `<section class="st-box"><h2>Autograph Scans</h2>${bar("Players with an autograph scan on their page", scanRows.length - soonRows.length, scanRows.length, "Of players I have an autograph from. The rest say \u201cScan coming soon\u201d until a card or Fan Day crop is added.")}
        ${soonTypes.map((t) => { const g = soonRows.filter((r) => r.soon === t); return `<details class="tk-more"><summary>${fmt(g.length)} signed ${esc(t)}</summary><ul>${byLast(g).map((r) => `<li><a href="#/player/${esc(r.slug)}">${esc(r.name)}</a> <em>${esc(r.list)}</em></li>`).join("")}</ul></details>`; }).join("")}</section>` : "";
    const dataChecks = all.filter((r) => r.check && r.check.length), stale = all.filter((r) => r.stale);
    const wide = all.filter((r) => r.wide), pgWide = Object.entries(D.pages || {});
    const metric = (k, label, d, t) => ({ k, label, d, t });
    const spark = (vals) => { if (vals.length < 2) return ""; const lo = Math.min(...vals), hi = Math.max(...vals), w = 90, h = 22, st = vals.length > 1 ? w / (vals.length - 1) : w;
      return `<svg class="tk-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" points="${vals.map((v, i) => `${(i * st).toFixed(1)},${(h - 2 - (hi === lo ? 0.5 : (v - lo) / (hi - lo)) * (h - 4)).toFixed(1)}`).join(" ")}"/></svg>`; };
    const NAMES = { bios: "Bio pages", timelines: "Complete timelines", logos: "Pro logos", proStats: "Pro stats", collegeStats: "College stats", scans: "Players with an autograph scan", signatures: "Neon signatures (of players with an autograph)", phoneOk: "Pages that fit a phone", dataChecks: "Players with no data warnings",
      rainbowScans: "Rainbow versions scanned", hof: "Hall of Fame players with a page", tcdb: "TCDb collection cards scanned", years: "Players with a year on every team", crawl: "Players in the sitemap", previews: "Pages with a complete link preview", setup: "Launch settings done", namesClean: "Card names without private notes", links: "Outside links that work" };
    const hist = D.history || [], last = hist[hist.length - 1], prev = hist[hist.length - 2];
    const trend = `<section class="st-box"><h2>Progress Over Time</h2>${hist.length < 2 ? `<p class="muted">First snapshot is ${esc(last ? last.date : D.built)}. Each time the numbers are refreshed, this shows what moved.</p>` : ""}
      <ul class="tk-trend">${Object.entries(NAMES).filter(([k]) => last && last.m[k]).map(([k, l]) => { const [n, t] = last.m[k], pn = prev && prev.m[k] ? prev.m[k] : null, dl = pn ? n - pn[0] : null;
        return `<li><span>${esc(l)}</span><b>${pc(n, t)}%</b><em class="${dl > 0 ? "up" : dl < 0 ? "down" : ""}">${dl == null ? "new" : (dl > 0 ? "+" : "") + fmt(dl)}</em>${spark(hist.filter((h) => h.m[k]).map((h) => h.m[k][1] ? h.m[k][0] / h.m[k][1] : 0))}</li>`; }).join("")}</ul></section>`;
    // Overall score: the average completion of the measured items (signatures left out, they can't reach 100%).
    const SCORE_KEYS = ["bios", "timelines", "logos", "proStats", "collegeStats", "phoneOk", "dataChecks", "years", "crawl", "previews", "setup", "namesClean", "links", "rainbowScans", "hof", "tcdb", "scans"];
    const scoreOf = (h) => { const v = SCORE_KEYS.filter((k) => h.m[k] && h.m[k][1]).map((k) => h.m[k][0] / h.m[k][1]); return v.length ? Math.round((v.reduce((x, y) => x + y, 0) / v.length) * 100) : null; };
    const scores = hist.map((h) => ({ date: h.date, s: scoreOf(h) })).filter((x) => x.s != null), nowS = scores.length ? scores[scores.length - 1].s : null;
    const scoreChart = (() => { if (scores.length < 2) return `<p class="muted tk-sc-note">The graph starts filling in tomorrow. It adds one point each day the numbers are refreshed.</p>`;
      const w = 420, h = 110, lo = Math.max(0, Math.min(...scores.map((x) => x.s)) - 5), hi = Math.min(100, Math.max(...scores.map((x) => x.s)) + 5), st = w / (scores.length - 1);
      const pts = scores.map((x, i) => `${(i * st).toFixed(1)},${(h - 4 - ((x.s - lo) / (hi - lo || 1)) * (h - 8)).toFixed(1)}`).join(" ");
      return `<svg class="tk-sc-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Score by day, ${scores[0].s} to ${nowS}"><polyline fill="none" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke" points="${pts}"/></svg><div class="tk-sc-axis"><span>${esc(scores[0].date)}</span><span>${lo}–${hi}</span><span>${esc(scores[scores.length - 1].date)}</span></div>`; })();
    const scoreBox = nowS == null ? "" : `<section class="st-box tk-score"><div class="tk-sc-num"><b>${nowS}</b><span>/ 100</span><em>Site completeness score</em></div><div class="tk-sc-graph">${scoreChart}</div></section>`;
    const extra = () => { const H = hofDone(), hp = (g) => bar(g.label, g.got.length, g.pl.length), hm = (g) => (g.miss.length ? `<details class="tk-more"><summary>${fmt(g.miss.length)} without a page</summary><ul>${byLast(g.miss, (m) => m.name).map((m) => `<li>${esc(m.name)} <em>class of ${m.class}</em></li>`).join("")}</ul></details>` : "");
      return `<section class="st-box"><h2>Hall of Fame</h2>${bar("Nebraska Football Hall of Fame players with a page", H.neb.got.length, H.neb.pl.length, "Coach inductees aren't counted.")}${hm(H.neb)}
        ${bar("College Football Hall of Fame players with a page", H.col.got.length, H.col.pl.length, "Player pages show this honor; lists don't have a College mark yet.")}${hm(H.col)}
        ${bar("Pro Football Hall of Fame players with a page", H.pro[0].length, H.pro[1].length)}</section>
${scanBox}
            <section class="st-box"><h2>Neon Signatures</h2>${bar("Players with a neon signature", sigs.length, haveRows.length, "Of players I have an autograph from. Only complete, clean signatures qualify, so this won't reach 100%.")}
        ${sigOpen.length ? `<details class="tk-more"><summary>${fmt(sigOpen.length)} autograph players without one</summary><ul>${byLast(sigOpen).map((r) => `<li><a href="#/player/${esc(r.slug)}">${esc(r.name)}</a></li>`).join("")}</ul></details>` : ""}</section>`; };
    $("#app").innerHTML = `<div class="wrap stp tk">
      <div class="c-head"><div class="kick">Behind the scenes</div><h1>Site Completeness</h1><p>What's finished and what's still missing across the player pages and rainbows. Player numbers were last counted ${esc(D.built || "")}; rainbows are live.</p></div>
      ${scoreBox}
      <section class="st-box"><h2>Rainbows</h2>
        ${bar("Versions scanned (of the versions I own)", rbS, rbS + rbU, `${fmt(rbU)} owned version${rbU === 1 ? "" : "s"} still have no scan`)}
        ${bar("Rainbows with every owned version scanned", rbFull, rb.length)}
        ${rbOpen.length ? `<details class="tk-more"><summary>${fmt(rbOpen.length)} rainbows with unscanned versions</summary><ul>${rbOpen.map((x) => `<li><a href="#/rainbow/${encodeURIComponent(cid(x.c))}">${esc(x.c.title)}</a> <em>${esc(setName(x.c.sub.replace(/\s+#[^#]+$/, "")).trim())} · ${x.unscanned} to scan</em></li>`).join("")}</ul></details>` : ""}</section>
      <section class="st-box"><h2>Bio Pages</h2>${bar("Players with a bio", bios.filter(bioOk).length, bios.length, "Players on the NFL Tier 1–3, MLB and NBA lists, coach-only bios left out.")}${byList(bios, bioOk)}${names(bios.filter((r) => !r.bio))}</section>
      <section class="st-box"><h2>Career Timelines</h2>${bar("Complete timelines", all.filter(tlOk).length, all.length, "Complete = a Nebraska bar and, for players who went pro, every team has its years. College-only players need just the Nebraska bar.")}${byList(all, tlOk)}${names(all.filter((r) => !tlOk(r)), tlWhy)}</section>
      <section class="st-box"><h2>Pro Team Logos on Timelines</h2>${bar("Pro stops with a logo", logoHave, logoAll, "Minor league and non-NBA international teams aren't counted.")}
        ${(() => { const lt = D.logoTeams || []; if (!lt.length) return ""; const cats = [...new Set(lt.map((x) => x.cat))].sort((a, b) => (a === "NFL" ? -1 : b === "NFL" ? 1 : a.localeCompare(b)));
          return cats.map((c) => { const g = lt.filter((x) => x.cat === c); return `<details class="tk-more"><summary>${fmt(g.length)} ${esc(c)} team${g.length === 1 ? "" : "s"} missing a logo</summary><ul>${g.map((x) => `<li>${esc(x.team)} <em>${x.n} player${x.n === 1 ? "" : "s"}</em></li>`).join("")}</ul></details>`; }).join(""); })()}</section>
      <section class="st-box"><h2>Pro Stats</h2>${bar("Players showing pro stats", stRows.filter((r) => r.proStats).length, stRows.length, "Left out: football players not on NFL Tier 1, offensive linemen, long snappers and players with no pro games.")}${sport(stRows, (r) => r.proStats)}${names(stRows.filter((r) => !r.proStats), (r) => r.pos)}</section>
      <section class="st-box"><h2>College Stats</h2>${bar("Players showing college stats", csRows.filter((r) => r.collegeStats).length, csRows.length, "Players whose final season was 1962 or later.")}${sport(csRows, (r) => r.collegeStats)}${names(csRows.filter((r) => !r.collegeStats), (r) => r.sport)}</section>
      <div id="tk-hof">${(HOF && CHOF) ? extra() : ""}</div>
      <section class="st-box"><h2>Positions</h2><div id="tk-pos"><p class="muted">Counting…</p></div></section>
      <section class="st-box"><h2>Top Pages</h2><div id="tk-pages"><p class="muted">Loading…</p></div></section>
      <section class="st-box"><h2>TCDb Collection Scanned</h2><div id="tk-tcdb"><p class="muted">Counting…</p></div></section>
      <section class="st-box"><h2>Data Checks</h2>${bar("Players with no warnings", all.length - dataChecks.length, all.length, "Wikipedia's Nebraska years versus my final year and the letter years.")}
        ${dataChecks.length ? `<details class="tk-more"><summary>${fmt(dataChecks.length)} year mismatches</summary><ul>${byLast(dataChecks).map((r) => `<li><a href="#/player/${esc(r.slug)}">${esc(r.name)}</a> <em>${esc(r.check.join("; "))}</em></li>`).join("")}</ul></details>` : ""}
        ${stale.length ? `<details class="tk-more"><summary>${fmt(stale.length)} bios that may be out of date</summary><ul>${byLast(stale).map((r) => `<li><a href="#/player/${esc(r.slug)}">${esc(r.name)}</a> <em>intro reads as current, last pro year is old</em></li>`).join("")}</ul></details>` : ""}</section>
      <section class="st-box"><h2>Phone Check</h2>${bar("Pages that fit a 390px screen", all.length + pgWide.length - wide.length - pgWide.filter(([, v]) => v).length, all.length + pgWide.length, "Player pages and the main site pages, measured when the numbers were last counted.")}
        ${wide.length + pgWide.filter(([, v]) => v).length ? `<details class="tk-more"><summary>${fmt(wide.length + pgWide.filter(([, v]) => v).length)} pages too wide</summary><ul>${pgWide.filter(([, v]) => v).map(([k, v]) => `<li><a href="#/${esc(k === "home" ? "" : k)}">${esc(k)}</a> <em>${v.px}px over · ${esc(v.el)}</em></li>`).join("")}${byLast(wide).map((r) => `<li><a href="#/player/${esc(r.slug)}">${esc(r.name)}</a> <em>${r.wide.px}px over · ${esc(r.wide.el)}</em></li>`).join("")}</ul></details>` : ""}</section>
      <section class="st-box"><h2>NFL Team Years</h2>${(() => { const yr = all.filter((r) => r.pro || (r.undatedTeams || []).length), no = yr.filter((r) => (r.undatedTeams || []).length), pfa = yr.reduce((n, r) => n + (r.pfaBars || 0), 0);
        return bar("Players with a year on every team", yr.length - no.length, yr.length, `${fmt(pfa)} team stops get their years from Pro Football Archives. The rest come from my notes or Wikipedia.`) + names(no, (r) => r.undatedTeams.join(", ")); })()}</section>
      <section class="st-box"><h2>Players with No Wikipedia Article</h2>${(() => { const nw = all.filter((r) => !r.bio); return bar("Players with no Wikipedia bio", nw.length, all.length, "These pages need a short huskers.com summary of their own.") + byList(all, (r) => !r.bio) + names(nw, (r) => r.list); })()}</section>
      ${(() => { const L = D.launch; if (!L) return ""; const ck = (ok) => (ok ? "✓" : "○");
        return `<section class="st-box"><h2>Launch Readiness</h2>
          <ul class="tk-checks">${L.setup.map(([t, ok]) => `<li class="${ok ? "ok" : ""}"><i>${ck(ok)}</i>${esc(t)}</li>`).join("")}</ul>
          ${bar("Players with a crawlable page in the sitemap", L.crawl.inSitemap, L.crawl.total, "Plain pages for search engines, one per player.")}
          ${L.crawl.missingPage.length || L.crawl.missingSitemap.length ? `<details class="tk-more"><summary>${fmt(L.crawl.missingPage.length + L.crawl.missingSitemap.length)} missing</summary><ul>${[...L.crawl.missingPage].sort((a, b) => lastName(a).localeCompare(lastName(b))).map((n) => `<li>${esc(n)} <em>no page</em></li>`).join("")}${[...L.crawl.missingSitemap].sort((a, b) => lastName(a).localeCompare(lastName(b))).map((n) => `<li>${esc(n)} <em>not in sitemap</em></li>`).join("")}</ul></details>` : ""}
          ${bar("Pages with a complete link preview", L.previews.ok, L.previews.pages, `Each needs a title, description and picture.${L.previews.duplicateTitles ? ` ${fmt(L.previews.duplicateTitles)} pages share a title with another page.` : ""}`)}
          ${L.previews.problems.length ? `<details class="tk-more"><summary>${fmt(L.previews.problems.length)} with problems</summary><ul>${L.previews.problems.map(([p, w]) => `<li>${esc(p)} <em>${esc(w)}</em></li>`).join("")}</ul></details>` : ""}
          ${(L.previews.duplicates || []).length ? `<details class="tk-more"><summary>Shared page titles</summary><ul>${L.previews.duplicates.map(([t, v]) => `<li>${esc(t)} <em>${esc(v.join(", "))}</em></li>`).join("")}</ul></details>` : ""}
          ${bar("Card names without private notes", L.names.cards - L.names.withNotes, L.names.cards, "Looks for words like Sold, Gifted to, Traded to, prices and web addresses in names.")}
          ${L.names.examples.length ? `<details class="tk-more"><summary>${fmt(L.names.withNotes)} to clean up</summary><ul>${L.names.examples.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></details>` : ""}
          <p class="tk-line"><b>"Super Collection" wording:</b> ${L.wording.count ? `${fmt(L.wording.count)} spelled differently` : "spelled the same everywhere in the site files"}${(() => { const live = all.filter((r) => (r.badName || []).length); return live.length ? `; ${fmt(live.length)} player pages show a different spelling` : ""; })()}.</p>
          ${L.wording.problems.length ? `<details class="tk-more"><summary>Where</summary><ul>${L.wording.problems.map(([f, m, ln]) => `<li>${esc(f)}: <b>${esc(m)}</b> <em>${esc(ln)}</em></li>`).join("")}</ul></details>` : ""}</section>`; })()}
      ${(() => { const K = D.links; if (!K) return ""; return `<section class="st-box"><h2>Outside Links</h2>${bar("Links that work", K.ok, K.total - K.unchecked, `Checked ${esc(K.checked)}. ${fmt(K.unchecked)} more couldn't be checked (the site blocked the check or didn't answer). Pro Football Reference, Sports Reference and FootballDB are never requested.`)}
          ${K.broken.length ? `<details class="tk-more" open><summary>${fmt(K.broken.length)} broken</summary><ul>${K.broken.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.where)}</a> <em>${esc(String(x.status))}</em></li>`).join("")}</ul></details>` : "<p class=\"muted\">No broken links found.</p>"}</section>`; })()}
      ${(() => { const A = D.a11y || {}, pgs = Object.keys(A); if (!pgs.length) return ""; const by = new Map(); pgs.forEach((p) => A[p].forEach((v) => { const e = by.get(v.id) || { ...v, n: 0, pages: [] }; e.n += v.n; e.pages.push(p); by.set(v.id, e); }));
        const ord = { critical: 0, serious: 1, moderate: 2, minor: 3 }, rows = [...by.values()].sort((a, b) => ord[a.impact] - ord[b.impact] || b.n - a.n);
        return `<section class="st-box"><h2>Accessibility</h2>${bar("Pages with no accessibility problems", pgs.filter((p) => !A[p].length).length, pgs.length, "Checked with axe on the main pages and every 30th player page, against the WCAG A and AA rules.")}
          ${rows.length ? `<details class="tk-more"><summary>${fmt(rows.length)} kinds of problem</summary><ul>${rows.map((v) => `<li><b>${esc(v.help)}</b> <em>${esc(v.impact)} · ${fmt(v.n)} spot${v.n === 1 ? "" : "s"} on ${v.pages.length} page${v.pages.length === 1 ? "" : "s"}</em></li>`).join("")}</ul></details>` : ""}</section>`; })()}
      ${(() => { const Pf = D.perf || {}, ks = Object.keys(Pf).filter((k) => !Pf[k].error); if (!ks.length) return ""; const mb = (n) => (n / 1048576).toFixed(1) + " MB", rows = ks.map((k) => ({ k, ...Pf[k] })).sort((a, b) => b.other + b.img - (a.other + a.img)).slice(0, 12), L = D.launch;
        return `<section class="st-box"><h2>Page Weight and Speed</h2><p class="muted">Heaviest pages when last measured, on a fast connection: the site's own files, picture downloads, and time to settle.</p>
          <ul class="tk-w">${rows.map((x) => `<li><a href="#/${esc(x.k === "home" ? "" : x.k)}">${esc(x.k)}</a><span>${mb(x.other)} site · ${mb(x.img)} pictures (${fmt(x.imgs)}) · ${(x.ms / 1000).toFixed(1)}s</span></li>`).join("")}</ul>
          ${L && L.weight ? `<details class="tk-more"><summary>Biggest data files (compressed)</summary><ul>${L.weight.map((x) => `<li>${esc(x.file)} <em>${mb(x.gz)} sent · ${mb(x.bytes)} on disk</em></li>`).join("")}</ul></details>` : ""}</section>`; })()}
      ${trend}
    </div>`;
    // Live numbers for the history (the scraper reads window.TRK_LIVE).
    const live = { rainbowScans: [rbS, rbS + rbU] }; window.TRK_LIVE = live;
    hofLoad.then(() => { const H = hofDone(); live.hof = [H.neb.got.length + H.col.got.length + H.pro[0].length, H.neb.pl.length + H.col.pl.length + H.pro[1].length]; $("#tk-hof").innerHTML = extra(); });
    const pe = $("#tk-pos"); if (pe) loadPositions(() => { const has = (r) => posOf(r.name, r.sport).length > 0, miss = all.filter((r) => !has(r));
        pe.innerHTML = bar("Players with a position", all.length - miss.length, all.length, "Drives the Position filter. Fix a missing one in data/position-overrides.json.") + sport(all, has) + names(miss, (r) => r.sport); });
    fetch("data/top-pages.json").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => { const el = $("#tk-pages"); if (!el) return;
      if (!d || !d.pages || !d.pages.length) { el.innerHTML = `<p class="muted">No visit counts saved yet. They appear after the nightly run once the GOATCOUNTER_TOKEN secret is set in GitHub.</p>`; return; }
      const row = (p, i) => `<li><span class="muted">${i + 1}.</span> <a href="${esc(p.path)}">${esc((p.title || p.path).replace(/\s*·\s*IanBadeer\.com$/i, ""))}</a> <b>${fmt(p.count)}</b></li>`;
      const V = d.visitStats, mm = (n) => (n >= 60 ? Math.floor(n / 60) + " min " + (n % 60) + " sec" : n + " sec");
      const vis = V ? `<p><b>Visits:</b> ${fmt(V.visits)} &middot; <b>Bounce rate:</b> ${V.bounce}% (left before 10 seconds) &middot; <b>Pages per visit:</b> ${V.pagesPerVisit} &middot; <b>Average time on site:</b> about ${mm(V.avgSeconds)} (estimated from the time marks). Stayed 30 sec: ${fmt(V.stay["30s"])}, 1 min: ${fmt(V.stay["1m"])}, 3 min: ${fmt(V.stay["3m"])}, 10 min: ${fmt(V.stay["10m"])}.</p>` : "";
      const SN = { direct: "Direct or Unknown", facebook: "Facebook", reddit: "Reddit", instagram: "Instagram", search: "Search", x: "X", other: "Other" };
      const src = (d.sources || []).length ? `<p><b>Bounce Rate by Source:</b> ${d.sources.map((r) => `${esc(SN[r.source] || r.source)} ${r.bounce}% (${fmt(r.visits)} visits)`).join(" &middot; ")}. Apps like Facebook often hide where a visit came from, so those land under Direct or Unknown.</p>` : "";
      const dev = (d.devices || []).length ? `<p><b>Bounce Rate by Device:</b> ${d.devices.map((r) => `${esc(r.source[0].toUpperCase() + r.source.slice(1))} ${r.bounce}% (${fmt(r.visits)} visits)`).join(" &middot; ")}.</p>` : "";
      el.innerHTML = vis + src + dev + `<p class="muted">Most visited pages, last ${fmt(d.days)} days (${fmt(d.total)} views in all), as of ${esc(d.generated)}. From GoatCounter; the count excludes visitors who block it.</p><ol class="tk-pl" style="list-style:none;padding:0;margin:0;display:grid;gap:4px">${d.pages.slice(0, 20).map(row).join("")}</ol>`
        + (d.pages.length > 20 ? `<details class="tk-more"><summary>Show ${fmt(d.pages.length - 20)} More</summary><ol class="tk-pl" style="list-style:none;padding:0;margin:8px 0 0;display:grid;gap:4px">${d.pages.slice(20).map((p, i) => row(p, i + 20)).join("")}</ol></details>` : ""); });
    tcdbCoverage().then((res) => { live.tcdb = [res.reduce((n, x) => n + x.got, 0), res.reduce((n, x) => n + x.total, 0)];
      const el = $("#tk-tcdb"); if (el) el.innerHTML = res.map((x) => bar(x.label, x.got, x.total, x.skip ? `${fmt(x.skip)} more can't be matched by number (no set card number).` : "")).join("") + `<p class="muted">Matched by year, set, card number, player and parallel against my scans.</p>`; });
  }
  function statsPage() {
    setNav(""); setTitle("Scanned Collection Stats");
    const cards = CARDS.filter(isOwnedScan), N = cards.length, pct = (n) => (N ? (n / N) * 100 : 0);
    const bar = (label, n, max, href) => `<li>${href ? `<a href="${href}">` : "<span>"}<b>${esc(label)}</b><i style="--w:${max ? (n / max) * 100 : 0}%"></i><em>${fmt(n)}</em>${href ? "</a>" : "</span>"}</li>`;
    // By card year
    const byYear = new Map(); cards.forEach((c) => c.year < 9999 && byYear.set(c.year, (byYear.get(c.year) || 0) + 1));
    const years = [...byYear.keys()].sort((a, b) => a - b), ymax = Math.max(1, ...byYear.values());
    const yearCols = years.length ? Array.from({ length: years[years.length - 1] - years[0] + 1 }, (_, k) => years[0] + k)
      .map((y) => `<a class="st-col" href="#/search/${y}" title="${y}: ${fmt(byYear.get(y) || 0)} scans"><i style="--h:${((byYear.get(y) || 0) / ymax) * 100}%"></i>${y % (years[years.length - 1] - years[0] > 40 ? 20 : 5) === 0 ? `<span>${y}</span>` : ""}</a>`).join("") : "";
    // What kind of card
    const has = (t) => cards.filter((c) => c.tags.has(t)).length;
    const both = cards.filter((c) => c.tags.has("auto") && c.tags.has("relic")).length;
    const kinds = [["Autographs", has("auto"), "#/search/autos"], ["Relics & patches", has("relic"), "#/search/relics"], ["Autograph + relic", both, "#/search/autos relics"],
      ["Numbered", has("numbered"), "#/search/numbered"], ["Customs", has("custom"), "#/customs"], ["Graded", has("graded"), "#/search/graded"]];
    const kmax = Math.max(...kinds.map((k) => k[1]));
    // Print runs
    const tiers = [["1 of 1", (c) => c.one, "1/1"], ["/2 – /5", (c) => !c.one && c.serial && c.serial <= 5, "over /1 /5 or less"], ["/6 – /10", (c) => c.serial > 5 && c.serial <= 10, "over /5 /10 or less"], ["/11 – /25", (c) => c.serial > 10 && c.serial <= 25, "over /10 /25 or less"],
      ["/26 – /50", (c) => c.serial > 25 && c.serial <= 50, "over /25 /50 or less"], ["/51 – /99", (c) => c.serial > 50 && c.serial <= 99, "over /50 /99 or less"], ["/100 – /250", (c) => c.serial > 99 && c.serial <= 250, "over /99 /250 or less"], ["/251 and up", (c) => c.serial > 250, "over /250"]]
      .map(([l, f, q]) => [l, cards.filter(f).length, "#/search/" + q]);
    const tmax = Math.max(1, ...tiers.map((t) => t[1]));
    // By collection
    const secs = SECTIONS.map((x, i) => [x, sectionCards(i).length]).filter(([x, n]) => n && shown(x) && x.kind !== "want").sort((a, b) => b[1] - a[1]), smax = Math.max(1, ...secs.map((x) => x[1]));
    // Leaderboards
    const rb = new Map(); cards.forEach((c) => { const k = !isWant(c) && rainbowKey(c); if (k) (rb.get(k) || rb.set(k, []).get(k)).push(c); });
    const rainbows = [...rb.values()].filter((l) => l.length > 2).sort((a, b) => b.length - a.length).slice(0, 10);
    const players = new Map(); cards.forEach((c) => c.title && players.set(plainTitle(c), (players.get(plainTitle(c)) || 0) + 1));
    const top = [...players.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10), pmax = Math.max(1, ...top.map((x) => x[1]));
    $("#app").innerHTML = `<div class="wrap stp">
      <div class="c-head"><div class="kick">Whole collection</div><h1>Scanned Collection Stats</h1><p>${fmt(N)} scans, by the numbers. These count the cards scanned into the site, not every card I own. Tap a number or bar to see those scans.</p></div>
      <div class="st-tiles"><a href="#/all"><b>${fmt(N)}</b><span>scans →</span></a><a href="#/search/1/1"><b>${fmt(has("one"))}</b><span>one-of-ones →</span></a>
        <a href="#/search/autos"><b>${fmt(has("auto"))}</b><span>autographs (${pct(has("auto")).toFixed(0)}%) →</span></a><a href="#/stats/players"><b>${fmt(players.size)}</b><span>players →</span></a>
        <a href="#/all?sort=old"><b>${years.length ? years[0] : "–"}</b><span>oldest card year →</span></a></div>
      ${scanChart(cards)}
      <section class="st-box"><h2>Scans by Card Year</h2><div class="st-years">${yearCols}</div></section>
      <div class="st-two">
        <section class="st-box"><h2>What Kind of Card</h2><ul class="st-bars">${kinds.map(([l, n, h]) => bar(l, n, kmax, h)).join("")}</ul></section>
        <section class="st-box"><h2>Print Runs</h2><ul class="st-bars">${tiers.map(([l, n, h]) => bar(l, n, tmax, h)).join("")}</ul></section>
        <section class="st-box"><h2>By Collection</h2><ul class="st-bars">${secs.map(([x, n]) => bar(x.title, n, smax, "#/c/" + x.slug)).join("")}</ul></section>
        <section class="st-box"><h2>Most scans of one player <a class="st-more" href="#/stats/players">All ${fmt(players.size)} →</a></h2><ul class="st-bars">${top.map(([n, k]) => bar(n, k, pmax, "#/search/" + encodeURIComponent("=" + n))).join("")}</ul></section>
      </div>
      <section class="st-box best"><h2>🔥 Best of the Best</h2><p class="best-sub">1/1s, bat knobs, laundry tags, nameplates, buttons, SSPs and the best patches, rotating through.</p><div class="grid small best-grid" id="best"></div></section>
      <section class="st-box"><h2>Biggest Rainbows</h2><ol class="st-rb">${rainbows.map((l) => `<li><a href="#/rainbow/${encodeURIComponent(cid(l[0]))}"><b>${esc(l[0].title)}</b><span>${esc(setName(l[0].sub.replace(/\s+#[^#]+$/, "")).trim())}</span><em>${l.length} versions scanned</em></a></li>`).join("")}</ol></section>
    </div>`;
    bestShow(cards);
  }
  function rainbowKey(c) {
    const m = (c.sub || "").match(/^(\S+)\s+(.*?)\s+#([^#]+)$/); if (!m || !c.title || /\bpolice\b/i.test(m[2])) return null;   // no rainbows for police cards (Ian, 2026-12-22)
    // Autographed and relic versions are their own rainbows (same card number, different card).
    const kind = (c.tags.has("auto") ? "a" : "") + (c.tags.has("relic") ? "r" : "");
    return [m[1], setName(m[2]).toLowerCase(), m[3].toLowerCase(), norm(c.title), kind].join("|");
  }
  // A back scan shown as its own card (its front isn't uploaded, or it's a "(back)"/"(inside)" scan): never a player's
  // main picture or a rainbow version. Names end "(back)", "Back" or "Back (note)", like the robot's pairing.
  // A card's address on the site. A back-only variation (Allen & Ginter "A and G Back", Topps 206 "Piedmont") shows its
  // base card's front scan, so its own back scan's ID tells it apart.
  function cid(x) { return x.fb ? x.backId : x.id; }
  function byCid(id) { return CARDS.find((x) => cid(x) === id); }

  // Big screens scale the whole page up (style.css, html zoom); window sizes and on-screen positions are divided by it to match CSS pixels.
  function pageZoom() { return parseFloat(getComputedStyle(document.documentElement).zoom) || 1; }
  const isWant = (x) => !!(x && (x.tw || (SECTIONS[x.si] && SECTIONS[x.si].kind === "want")));
  /* TCDb want list (data/rainbow-wants.json, from Ian's TCDb export via scripts/build_rainbow_wants.py): cards I still need,
     shown only as "Need it" placeholders on rainbow pages (never in collections, search or counts). Each links to TCDb.
     A version I have a scan of drops off by itself (rainbow()). Loaded once; rainbows are rebuilt when it arrives. */
  let TW = null, TWLOAD = null;
  const tcdbWants = () => TWLOAD || (TWLOAD = fetch("data/rainbow-wants.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
    .then((d) => { const mkT = (flag) => ([name, ids]) => { const n = name.replace(/\s+VAR(?:VAR)?:.*$/, "").trim();
        return { ...parse(n), name: n, [flag]: true, tcdb: ids, i: -1 }; };
      // cards: my TCDb want list; have: my TCDb collection (cards I have; without a scan they show as "Have it").
      TW = [...(d.cards || []).map(mkT("tw")), ...(d.have || []).map(mkT("th"))];
      RAINBOWS = null; return TW; }));
  // TCDb-only rainbows (config "tcdbRainbows"): a test of rainbow pages for cards with no scan at all.
  let TSEEDS = [];
    function rainbowOf(c, withWants = false) {
    if (!RAINBOWS) {
      RAINBOWS = new Map();
      const seen = new Set();   // a card uploaded twice counts once
      CARDS.forEach((x) => {
        if (seen.has(copyKey(x))) return; seen.add(copyKey(x));
        const k = rainbowKey(x); if (k) RAINBOWS.set(k, [...(RAINBOWS.get(k) || []), x]);
      });
      // TCDb cards join a rainbow I have scans of. A group with none scanned but two or more TCDb versions (one of them mine) is a TCDb-only rainbow ("seed").
      const grp = new Map(); TSEEDS = [];
      (TW || []).forEach((x) => { const k = rainbowKey(x); if (k) grp.set(k, [...(grp.get(k) || []), x]); });
      grp.forEach((g, k) => {
        if (RAINBOWS.has(k)) return void RAINBOWS.set(k, [...RAINBOWS.get(k), ...g]);
        if (g.length < 2 || !g.some((x) => x.th)) return;
        g.forEach((x) => { x.seed = true; }); RAINBOWS.set(k, g);
        const b = g.reduce((m, x) => (x.sub.length < m.sub.length ? x : m)), mm = b.sub.match(/^(\S+)\s+(.*?)\s+#([^#]+)$/);
        TSEEDS.push({ id: "t-" + k.replace(/[^a-z0-9]+/g, "-"), player: b.title, year: mm[1], set: mm[2], number: mm[3], c: g.find((x) => x.th), have: g.filter((x) => x.th).length });
      });
      TSEEDS.sort((a, b) => b.have - a.have || a.id.localeCompare(b.id));
    }
    const k = rainbowKey(c); let all = (k && RAINBOWS.get(k)) || [];
    if (!all.includes(c)) all = all.map((x) => (copyKey(x) === copyKey(c) ? c : x));   // opened the duplicate copy
    // Want List cards aren't part of a rainbow (they're shown as "Need it" placeholders on the rainbow page instead).
    all = all.filter((x) => withWants || !(isWant(x) || x.th));
    // Two copies of the same version (e.g. Prime 17/25 and 18/25) show once: the opened card, else the first copy.
    const ver = (x) => [isWant(x) ? "w" : "", (x.par || "").toLowerCase(), x.serial || 0, x.one ? 1 : 0].join("|");
    const pick = new Map(); all.forEach((x) => { const v = ver(x); if (!pick.has(v) || x === c) pick.set(v, x); });
    all = [...pick.values()];
    // 1/1 first, then lowest print run to highest, then unnumbered versions.
    return all.slice().sort((a, b) => rarity(a) - rarity(b) || a.name.localeCompare(b.name));
  }
  /* Set rainbows: one set or insert across players (e.g. 2008 TK Legacy Signature Series). Cards with a letter prefix
     in their number (#C1, #QB4) group by year, brand and prefix, so differently written set names still match;
     plain numbers (#97) group by year and set name. Shown when the set has two or more players. */
  const SET_NOISE = new Set(["nebraska", "cornhuskers", "huskers", "autographs", "autograph", "signature", "signatures", "series", "insert", "inserts"]);
  let SETS = null;
  function setKey(c) {
    const m = (c.sub || "").match(/^(\S+)\s+(.*?)\s+#([^#]+)$/); if (!m) return null;
    const pre = (m[3].match(/^[A-Za-z]+/) || [""])[0].toLowerCase();
    const words = norm(`${m[2]} ${(c.par || "").replace(PARALLEL_WORDS, "")}`).split(" ").filter((w) => w && !SET_NOISE.has(w));
    if (!words.length) return null;
    return pre ? `${m[1]}|${words[0]}|${pre}` : `${m[1]}|${words.join(" ")}`;
  }
  function setOf(c) {
    if (!SETS) {
      SETS = new Map(); const seen = new Set();
      CARDS.forEach((x) => {
        if (seen.has(copyKey(x))) return; seen.add(copyKey(x));
        const k = setKey(x); if (k) SETS.set(k, [...(SETS.get(k) || []), x]);
      });
    }
    const all = SETS.get(setKey(c)) || [];
    if (new Set(all.map((x) => norm(x.title))).size < 2) return [];
    const num = (x) => { const n = (x.sub.match(/#([^#]+)$/) || ["", ""])[1]; return [n.replace(/[^A-Za-z]/g, "").toLowerCase(), parseFloat(n.replace(/^[^0-9]*/, "")) || 0]; };
    return all.slice().sort((a, b) => { const [p, n] = num(a), [q, m] = num(b); return p.localeCompare(q) || n - m || (a.serial || 1e9) - (b.serial || 1e9) || a.name.localeCompare(b.name); });
  }
  function setPage(id) {
    const c = byCid(id); if (!c) return notFound();
    const all = setOf(c); if (!all.length) return notFound();
    const sec = SECTIONS[c.si], players = new Set(all.map((x) => norm(x.title))).size;
    const title = c.sub.replace(/\s+#[^#]+$/, "") + (c.par ? ` - ${c.par.replace(PARALLEL_WORDS, "")}` : "");
    setNav(sec.slug); setTitle(title);
    $("#app").innerHTML = `<div class="wrap coll solo rb-page c-${sec.color || "royal"}"><div style="min-width:0">
      <a class="back" href="#/c/${sec.slug}">← ${esc(sec.title)}</a>
      <div class="c-head"><div class="kick">Set</div><h1>${esc(title)}</h1><p>${fmt(players)} players, ${fmt(all.length)} scans, in card-number order.</p></div><div class="b-row">${binderBtn()}</div>
      <div class="grid" id="grid">${all.map((x) => cardHTML(x)).join("")}</div></div></div>`;
    state.list = all;
  }
  /* Letterman sets: each card is one letter (e.g. "4N", "Letter 03 R", "#AP 1P"). The page spells the word in order,
     with a blank spot for each letter I'm missing. The word is the one that fits every letter I have: the player's
     last or full name, CORNHUSKERS, HUSKERS or NEBRASKA, or one set in config/site.json "letterWords". */
  const letterOf = (c) => {
    const n = c.name.replace(/#'d.*$|\b1 of 1\b.*$/i, " ");
    // "4N", "Letter 03 R", "3 E", and digits in a word like 49ERS written with a space: "1 4", "2 9".
    const m = n.match(/\bLetter\s+0?(\d{1,2})\s+([A-Z0-9])\b/) || n.match(/(?:^|\s)0?(\d{1,2})\s?([A-Z])(?=\s|$|\)|,)/) || n.match(/(?:^|\s)(\d)\s(\d)(?=\s|$|,)/);
    return m && +m[1] > 0 ? { pos: +m[1], letter: m[2] } : null;
  };
  // Own The Name / nameplate letters are real jersey nameplate relics, not letterman cards (Ian files them under Nameplate).
  const isLetterSet = (c) => /\blett(?:er|erman|ermen)\b|by the letter/i.test(c.name) && !/(?:signed|autographed)\s+letter\b/i.test(c.name)
    && !/\bown the name\b|\bnameplates?\b/i.test(c.name);
  // A letter code written into the set or parallel name ("2008 Razor Letterman 1P", "Letterman 20 7I") isn't part of the set.
  const noLetterCode = (t) => (t || "").replace(/\s+(?:Letter\s+)?0?\d{1,2}\s?[A-Z](?=\s|$)/g, "").trim();
  // A letter set's name on the page: set and parallel, without the letter code.
  const letterSetTitle = (c) => noLetterCode(c.sub.replace(/\s+#[^#]+$/, "")) + (c.par && noLetterCode(c.par) ? ` - ${noLetterCode(c.par)}` : "");
  const letterGroupKey = (c) => {
    const m = (c.sub || "").match(/^(\S+)\s+(.*?)\s+#([^#]+)$/); if (!m) return null;
    // A card number ending in the card's own letter ("#AP-P", "#AP-I2") is the set's number plus that letter.
    const l = letterOf(c), num = l ? m[3].replace(new RegExp(`-${l.letter}\\d?$`, "i"), "") : m[3];
    const pre = num.replace(/[^A-Za-z]/g, "").toLowerCase();
    // The player, without the letter code that sits in the name ("Niles Paul 4N", "1P Aaron Pribanic", "Letter 03 R").
    const who = c.title.replace(/\b(?:creased|damaged|miscut|off-?center|dirty)\b/gi, " ").replace(/\bLetter\s+0?\d{1,2}\s+[A-Z]\b/g, " ").replace(/(?:^|\s)0?\d{1,2}\s?[A-Z](?=\s|$)|(?:^|\s)\d\s\d(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
    // An autographed version of a letter set is its own set (e.g. Roger Craig's 2009 Icons Immortal Lettermen /105 and
    // the /20 Autographs share a card number). Goes by the set's name, so one file missing its AU code stays in its set.
    const au = /autograph|signature|signed/i.test(c.name.split("#")[0]) || c.tags.has("auto");
    // Each parallel is its own set too (Brandon Jackson's 2007 SP Rookie Threads Lettermen: base /250, Silver /199, Black /25).
    const par = noLetterCode(c.par);
    return [m[1], norm(who), pre || norm(noLetterCode(m[2]))].join("|") + (au ? "|au" : "") + (par ? "|" + norm(par) : "");
  };
  let LETTERS = null;
  // Ian only chases letter sets of former Huskers: cards in the Nebraska collections and Alex Gordon's (a Husker).
  // Letter cards of other Royals (Billy Butler, Kila Ka'aihue, Daniel Cortes) aren't letter sets here.
  const huskerLetters = (c) => /^husker-|^alex-gordon$/.test(SECTIONS[c.si].slug);
  function lettersOf(c) {
    if (!isLetterSet(c) || !letterOf(c) || !huskerLetters(c)) return null;
    if (!LETTERS) {
      LETTERS = new Map(); const seen = new Set();
      CARDS.forEach((x) => {
        if (!isLetterSet(x) || !letterOf(x) || !huskerLetters(x)) return;
        const k = letterGroupKey(x), l = letterOf(x); if (!k) return;
        const id = k + "|" + l.pos + l.letter + "|" + (x.par || "") + "|" + (x.serial || ""); if (seen.has(id)) return; seen.add(id);
        LETTERS.set(k, [...(LETTERS.get(k) || []), x]);
      });
    }
    const k = letterGroupKey(c), cards = (k && LETTERS.get(k)) || [];
    const have = cards.map((x) => ({ x, ...letterOf(x) }));
    const custom = ((DATA.site.letterWords || {})[k] || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const name = c.title.replace(/\b(?:creased|damaged|miscut|off-?center|dirty)\b/gi, " ").replace(/\bLetter\s+0?\d{1,2}\s+[A-Z]\b/g, " ").replace(/(?:^|\s)0?\d{1,2}\s?[A-Z](?=\s|$)|(?:^|\s)\d\s\d(?=\s|$)/g, " ")
      .replace(/\b(jr|sr|ii|iii|iv)\.?\s*$/i, "").replace(/\s+/g, " ").trim().toUpperCase();
    const last = name.split(/\s+/).pop().replace(/[^A-Z]/g, "");
    // Words as shown (with spaces); matching ignores the spaces.
    const shows = [custom, last, name.replace(/[^A-Z ]/g, ""), "CORNHUSKERS", "HUSKERS", "NEBRASKA", "49ERS", "ROOKIE " + last, last + " KANSAS CITY ROYALS", last + " ROYALS"].filter(Boolean);
    const tries = shows.map((w) => w.replace(/[^A-Z0-9]/g, ""));
    // The word that fits the most letters I have (a mistyped letter in a file name shouldn't hide the whole word),
    // as long as at most two don't fit. A word set in config always wins.
    const fit = (w) => have.filter((h) => w[h.pos - 1] === h.letter).length;
    const best = custom || tries.slice().sort((p, q) => fit(q) - fit(p) || tries.indexOf(p) - tries.indexOf(q))[0] || "";
    const word = custom || (best && fit(best) >= Math.min(2, have.length) && have.length - fit(best) <= 2 && Math.max(...have.map((h) => h.pos)) <= best.length ? best : "");
    const shown = word ? (shows[tries.indexOf(word)] || word) : "";
    const len = word.length || Math.max(...have.map((h) => h.pos));
    const slots = Array.from({ length: len }, (_, i) => ({ pos: i + 1, letter: word ? word[i] : (have.find((h) => h.pos === i + 1) || {}).letter || "", cards: have.filter((h) => h.pos === i + 1).map((h) => h.x) }));
    return { key: k, word, shown, who: name.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()), slots, count: slots.filter((s) => s.cards.length).length };
  }
  // One column per letter; a second copy of a letter (another parallel) stacks under the first.
  const letterSlot = (s, shown) => s.cards.length
    ? `<div class="lt-slot"><span class="lt-l">${esc(s.letter)}</span>${s.cards.map((x) => { shown.push(x); return cardHTML(x, "", true); }).join("")}</div>`
    : `<div class="lt-slot lt-miss" aria-label="Missing ${esc(s.letter || "letter " + s.pos)}"><span class="lt-l">${esc(s.letter || "?")}</span><div class="lt-blank"><b>${esc(s.letter || "?")}</b><small>Need</small></div></div>`;
  // Each word on its own line ("GORDON" / "KANSAS" / "CITY" / "ROYALS"), its letters side by side. Every word uses the
  // longest word's column size, so all the cards are the same size.
  function letterRows(L, shown) {
    const lens = L.word ? (L.shown || L.word).split(/\s+/).map((w) => w.replace(/[^A-Z0-9]/g, "").length).filter(Boolean) : [L.slots.length];
    let at = 0; const cols = Math.max(...lens);
    return lens.map((n) => { const part = L.slots.slice(at, at + n); at += n;
      return `<div class="lt-word" style="--n:${cols}">${part.map((x) => letterSlot(x, shown)).join("")}</div>`; }).join("");
  }
  // The set's print run for its description (the cards themselves don't show it on letterman pages): "/25", "1 of 1",
  // "Print run of 99" (PR, no serial stamp).
  function letterRun(L) {
    const runs = [...new Set(L.slots.flatMap((s) => s.cards).map((x) => x.one ? "1 of 1" : x.printRun ? `Print run of ${fmt(x.printRun)}` : x.serial ? `/${fmt(x.serial)}` : "").filter(Boolean))];
    return runs.join(" & ");
  }
  // Every letterman set on one page (#/letters), grouped by the word it spells, with the letters I still need.
  function allLettersPage() {
    const first = CARDS.find((x) => isLetterSet(x) && letterOf(x)); if (!first) return notFound();
    lettersOf(first);   // builds LETTERS
    const sets = [...LETTERS.values()].map((cards) => ({ L: lettersOf(cards[0]), c: cards[0] })).filter((x) => x.L);
    setNav(SECTIONS[first.si].slug); setTitle("All letterman sets");
    // One group per player, newest set first; players ordered by their newest set (ties by name).
    const byWho = new Map();
    sets.forEach((x) => byWho.set(x.L.who, [...(byWho.get(x.L.who) || []), x]));
    byWho.forEach((l) => l.sort((p, q) => (q.c.year || 0) - (p.c.year || 0) || letterSetTitle(p.c).localeCompare(letterSetTitle(q.c))));
    const words = [...byWho.keys()].sort((p, q) => (byWho.get(q)[0].c.year || 0) - (byWho.get(p)[0].c.year || 0) || p.localeCompare(q));
    const done = sets.filter((x) => x.L.word && x.L.count === x.L.slots.length).length;
    const need = sets.reduce((n, x) => n + (x.L.word ? x.L.slots.length - x.L.count : 0), 0);
    const shown = [], binder = [];
    const body = words.map((w) => {
      const list = byWho.get(w);
      return `<section class="lt-group"><h2>${esc(w)} <small>${fmt(list.length)} set${list.length === 1 ? "" : "s"}</small></h2>${list.map(({ L, c }) => {
        const title = letterSetTitle(c);
        const miss = L.word ? L.slots.filter((x) => !x.cards.length).map((x) => x.letter) : [];
        binder.push(...L.slots.flatMap((x) => (x.cards.length ? x.cards : [{ empty: true, label: x.letter || "?" }])));
        // A complete set gets a celebration frame and badge (around the cards, never on them).
        const full = L.word && !miss.length;
        return `<section class="lt-set${full ? " lt-done" : ""}"><h3><a href="#/letters/${encodeURIComponent(cid(c))}">${esc(title)}</a>${full ? `<span class="lt-badge"><i aria-hidden="true">★</i>Complete set<b>${fmt(L.slots.length)}/${fmt(L.slots.length)}</b></span>` : ""}</h3>
          <p>${letterRun(L) ? `${esc(letterRun(L))} · ` : ""}${fmt(L.count)} of ${fmt(L.slots.length)}${L.word && !miss.length ? " · complete ✓" : miss.length ? ` · <b class="lt-need">Need: ${miss.map(esc).join(", ")}</b>` : ""}</p>
          <div class="lt-rows">${letterRows(L, shown)}</div></section>`; }).join("")}</section>`;
    }).join("");
    $("#app").innerHTML = `<div class="wrap coll c-husker"><div style="grid-column:1/-1;min-width:0">
      <div class="c-head"><div class="kick">Letterman sets</div><h1>All Letterman Sets</h1>
      <p>${fmt(sets.length)} sets, ${fmt(done)} complete, ${fmt(need)} letter${need === 1 ? "" : "s"} still needed. Grouped by player, newest first; tap a set's name for its page.</p></div>
      <div class="b-row">${binderBtn()}</div><div class="lt-words">${body}</div><p class="lt-tip">Tap a card for its details. "Need" boxes are letters I'm still looking for.</p></div></div>`;
    state.list = shown; state.binderItems = binder;
  }

  function lettersPage(id) {
    const c = byCid(id); if (!c) return notFound();
    const L = lettersOf(c); if (!L) return notFound();
    const sec = SECTIONS[c.si], title = letterSetTitle(c);
    setNav(sec.slug); setTitle(`${c.title} letters`);
    const shown = [], rows = letterRows(L, shown);
    $("#app").innerHTML = `<div class="wrap coll solo rb-page c-${sec.color || "royal"}"><div style="min-width:0">
      <a class="back" href="#/c/${sec.slug}">← ${esc(sec.title)}</a>
      <div class="c-head"><div class="kick">Letterman set</div><h1>${esc(L.shown || L.slots.map((x) => x.letter || "·").join(""))}</h1>
      <p>${esc(L.who)} · ${esc(title)}${letterRun(L) ? ` (${esc(letterRun(L))})` : ""}: ${fmt(L.count)} of ${fmt(L.slots.length)} letters scanned${L.word ? "" : " (the full word isn't known, so missing letters past the last one I have aren't shown)"}.</p></div>
      <div class="b-row">${binderBtn()}</div><div class="lt-words">${rows}</div><p class="lt-tip">Tap a card for its details. <a href="#/letters">All letterman sets →</a></p></div></div>`;
    state.list = shown;
    state.binderItems = L.slots.flatMap((x) => (x.cards.length ? x.cards : [{ empty: true, label: x.letter || "?" }]));
  }
  // Rainbow pages: a soft glow of each parallel's color behind its card (around it, never on the scan).
  // An American flag (stripes, blue canton with star dots) for Independence Day and other stars-and-stripes parallels.
  const FLAG = (() => { const h = 100 / 13; let svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 190 100' preserveAspectRatio='none'>`;
    for (let k = 0; k < 13; k++) svg += `<rect y='${(k * h).toFixed(2)}' width='190' height='${(h + 0.2).toFixed(2)}' fill='${k % 2 ? "#fff" : "#b22234"}'/>`;
    svg += `<rect width='76' height='${(7 * h).toFixed(2)}' fill='#3c3b6e'/>`;
    for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) svg += `<circle cx='${(6.3 + c * 12.6 + (r % 2 ? 6.3 : 0)).toFixed(1)}' cy='${(5.4 + r * 5.4).toFixed(1)}' r='1.7' fill='#fff'/>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg + "</svg>")}") center/cover no-repeat`; })();
  const PAR_COLORS = [[/independence day|stars (and|&) stripes|red,? white,? (and|&) blue|\bpatriotic\b/i, FLAG], [/superfractor|rainbow|tie[- ]?dye|mojo|prismatic|kaleidoscope|disco|camo/i, "conic-gradient(from 0deg,#ff5f6d,#ffc371,#5ee7a0,#5aa9ff,#b07cff,#ff5f6d)"],
    [/printing plates?\b.*\bcyan|\bcyan\b/i, "#22c4e0"], [/\bmagenta\b/i, "#d6339a"], [/printing plates?\b.*\byellow|\byellow\b/i, "#f2d33a"],
    [/\bgold(en)?\b/i, "#e0b13a"], [/\borange\b/i, "#f28c28"], [/\bruby\b/i, "#c4123c"], [/\bred\b/i, "#e0453a"], [/\bpink\b/i, "#f06aa8"],
    [/\bsapphire\b/i, "#2a5fd6"], [/\b(light|sky) blue\b|\baqua\b|\bteal\b/i, "#3cc8d8"], [/\bblue\b/i, "#3b74e0"], [/\bemerald\b|\bgreen\b/i, "#2ea85a"],
    [/\bpurple\b|\bviolet\b/i, "#9a62e0"], [/\bbronze\b|\bcopper\b/i, "#c07a3c"], [/\bplatinum\b/i, "#dfe3ea"], [/\bblack\b/i, "#5d6470"],
    [/\bwhite\b/i, "#eef1f5"], [/\bsilver\b|\bchrome\b|refractor|prizm|holo|foil/i, "#c3cad4"]];
  const parColor = (c) => { const t = (c.par || "") + " " + (c.title ? c.name.split(c.title).join(" ") : c.name);   // the player's name never picks the color (Ahman Green)
     const hit = PAR_COLORS.find(([re]) => re.test(t)); return hit ? hit[1] : ""; };
  // Want List / TCDb want list versions of a rainbow that I don't have a scan of yet (same parallel and print run).
  // 1/1s (printing plates, Superfractors…) are never listed as needed: Ian doesn't chase them.
  // TCDb collection versions I have but haven't scanned ("Have it"). A scan of the same version always wins.
  const haveKey = (x) => (x.par || "").toLowerCase() + "|" + (x.serial || 0);
  function rainbowHave(c, all = rainbowOf(c)) {
    const seen = new Set(all.map(haveKey));
    return rainbowOf(c, true).filter((x) => x.th && !seen.has(haveKey(x)) && seen.add(haveKey(x)));
  }
  function rainbowNeeds(c, all = rainbowOf(c), have = rainbowHave(c, all)) {
    const mine = new Set([...all, ...have].map(haveKey));
    return rainbowOf(c, true).filter((x) => isWant(x) && !x.one && !mine.has(haveKey(x)));
  }
  /* A glowing rainbow arcs up behind the cards for a finished rainbow (display only; skipped for reduced motion). */
  const RB_CELEB = new Set();
  let rbTurn = 0;   // the button alternates: the glowing rainbow, then falling rainbow confetti (Ian, 2026-12-06)
  function confetti() {
    const old = document.getElementById("rb-confetti"); if (old) old.remove();
    const cv = document.createElement("canvas"); cv.id = "rb-confetti"; cv.setAttribute("aria-hidden", "true");
    const dpr = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; document.body.appendChild(cv);
    const g = cv.getContext("2d"); g.scale(dpr, dpr);
    const n = Math.round(Math.min(300, Math.max(150, W / 4))), t0 = performance.now();
    // Pieces start in a band above the top edge, spread across the full width, and fall to the bottom of the screen, where they stack into a pile.
    const bits = Array.from({ length: n }, (_, k) => ({
      x: Math.random() * W, y: -20 - Math.random() * H * 0.6, w: 6 + Math.random() * 7, h: 9 + Math.random() * 9,
      hue: (k / n) * 360 + Math.random() * 20, vy: 140 + Math.random() * 160, sway: 20 + Math.random() * 40, ph: Math.random() * 6.28,
      sp: 2 + Math.random() * 4, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 8, on: true }));
    // The pile: a height for every 3px column, and a layer that holds the landed pieces.
    const COL = 3, hm = new Float32Array(Math.ceil(W / COL) + 2), pile = document.createElement("canvas");
    pile.width = W * dpr; pile.height = H * dpr; const pg = pile.getContext("2d"); pg.scale(dpr, dpr);
    let last = t0, raf = 0, fading = false;
    const stop = () => { cancelAnimationFrame(raf); cv.remove(); };
    addEventListener("hashchange", stop, { once: true });
    const land = (b, x) => {
      const c0 = Math.max(0, Math.floor((x - b.w / 2) / COL)), c1 = Math.min(hm.length - 1, Math.floor((x + b.w / 2) / COL));
      let top = 0; for (let c = c0; c <= c1; c++) top = Math.max(top, hm[c]);
      for (let c = c0; c <= c1; c++) hm[c] = top + 2.6;
      const y = H - top - 1.4; b.on = false;
      pg.save(); pg.translate(x, y); pg.rotate((Math.random() - 0.5) * 0.5); pg.scale(1, 0.28 + Math.random() * 0.12);
      pg.fillStyle = `hsl(${b.hue} 95% 58%)`; pg.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); pg.restore();
    };
    const frame = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      g.clearRect(0, 0, W, H); g.drawImage(pile, 0, 0, W, H); let falling = 0;
      bits.forEach((b) => {
        if (!b.on) return;
        b.y += b.vy * dt; b.rot += b.vr * dt; b.ph += b.sp * dt;
        const x = Math.max(0, Math.min(W, b.x + Math.sin(b.ph) * b.sway)), col = Math.min(hm.length - 1, Math.floor(x / COL));
        if (b.y + 3 >= H - hm[col] - 1.4) return land(b, x);
        falling++;
        if (b.y < -20) return;
        g.save(); g.translate(x, b.y); g.rotate(b.rot); g.scale(1, Math.cos(b.ph * 1.3));   // tumbling
        g.fillStyle = `hsl(${b.hue} 95% 58%)`; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
      });
      if (!falling && !fading) {   // everything has landed: hold the pile a moment, then let it fade slowly
        fading = true; setTimeout(() => { cv.style.transition = "opacity 4s ease-in"; cv.style.opacity = "0"; setTimeout(stop, 4200); }, 1500);
      }
      if (!fading || cv.style.opacity !== "0") raf = requestAnimationFrame(frame);
      if (now - t0 > 16000 && !fading) bits.forEach((b) => b.on && land(b, b.x));   // safety: never wait forever
    };
    raf = requestAnimationFrame(frame);
  }
  function celebrate() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (rbTurn++ % 2) return confetti();
    const old = document.getElementById("rb-glow"); if (old) old.remove();
    const el = document.createElement("div"); el.id = "rb-glow"; el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el); setTimeout(() => el.remove(), 9400);
    addEventListener("hashchange", () => el.remove(), { once: true });
  }
  /* The rainbow page layout (Ian, 2026-12-22). */
  function rbPage({ c, sec, base, both, all, needs, owned, total, complete, tracked, seed }) {
    // Short version names: the words every version shares (the insert name, then "Mirror" and the like) are dropped.
    const words = (x) => (x.par || "").trim().split(/\s+/).filter(Boolean);
    const trim = (lists) => { const full = lists.filter((l) => l.length); let n = 0; while (full.length && full.every((l) => l.length > n + 1 && l[n].toLowerCase() === (full[0][n] || "").toLowerCase())) n++; return n; };
    const all1 = both.map(words), a = all1.every((l) => l.length) ? (() => { let n = 0; while (all1.every((l) => l.length > n && l[n].toLowerCase() === (all1[0][n] || "").toLowerCase())) n++; return n; })() : 0;
    const rest = all1.map((l) => l.slice(a)), b = trim(rest);
    const short = new Map(both.map((x, i) => [x, rest[i].slice(b).join(" ") || "Base"]));
    const num = (x) => (x.one ? " 1 of 1" : x.serial ? " /" + x.serial : "");
    const got = (x) => !isWant(x) || x.th;
    const ink = (x) => { const col = parColor(x); return col && col.startsWith("#") ? col : "#cfd6e2"; };
    const tile = (x) => (isWant(x) || x.th
      ? `<div class="cd need-cd${x.th ? " have-cd" : ""}" data-need="${x.th ? "have" : "need"}" style="--ink:${ink(x)}" aria-label="${x.th ? "Have, not scanned yet" : "Need"}: ${esc(x.name)}"><div class="ph"><span class="rbd-pill">${x.th ? "Have" : "Need"}${esc(num(x))}</span></div><div class="cap">${esc(short.get(x) + num(x))}</div></div>`
      : cardHTML(x).replace("<div class=\"cd\"", `<div class="cd" style="--ink:${ink(x)}"`).replace(/<div class="cap">[\s\S]*<\/div><\/div>$/, `<div class="cap">${esc(short.get(x) + num(x))}</div></div>`));
    const pct = complete ? 100 : total ? Math.floor((owned / total) * 100) : 0;
    const setOK = !seed && setOf(c).length, setName = base;
    const allAuto = both.filter((x) => !isWant(x)).every((x) => x.tags.has("auto"));
    setNav(sec.slug); setTitle(`${c.title} rainbow`);
    $("#app").innerHTML = `<div class="wrap coll solo rb-page rbd${complete ? " rb-done" : ""}${allAuto ? " rbd-auto" : ""} c-${sec.color || "royal"}"><div style="min-width:0">
      <button type="button" class="btn rbd-back" id="rbd-back">← Back</button>
      <div class="rbd-top"><div class="rbd-box rbd-player"><div class="rbd-name"><h1>${esc(c.title)}</h1><img id="rbd-logo" alt="" hidden></div><p id="rbd-who" hidden></p>${/\bRC\b/.test(c.name) ? '<span class="rbd-rc">Rookie Card</span>' : ""}<small>${setOK ? `<a href="#/set/${encodeURIComponent(cid(c))}" title="View Set">` : ""}${esc(setName)} #${esc(c.sub.match(/#([^#]+)$/)[1])}${setOK ? "</a>" : ""}</small></div>
        ${tracked ? `<div class="rbd-box rbd-prog prog${complete ? " done" : ""}"><h4>Rainbow Progress</h4><p><b>${pct}%</b><span>${complete ? `Complete: All ${fmt(total)} Versions` : `${fmt(owned)} of ${fmt(total)} Versions`}</span></p><div class="bar"><i style="width:${pct}%"></i></div></div>` : ""}</div>
      <div class="rbd-tools"><div class="chips" role="group" aria-label="Show">${["All", "Owned", "Need"].map((l, i) => `<button type="button" class="chip" data-show="${l.toLowerCase()}" aria-pressed="${!i}">${l}</button>`).join("")}</div>${complete ? '<button type="button" class="rb-win" id="rb-win">🌈 Rainbow Complete! <span>Tap to Celebrate</span></button>' : ""}<div class="rbd-right"><button type="button" class="btn rbd-reset" id="rbd-reset" disabled>Reset</button><label class="rbd-zoom">Zoom <input type="range" id="rbd-zoom" min="70" max="200" step="5" value="100"><output>100%</output></label>${binderBtn().replace("Binder view", "Binder View")}</div></div>
      <div class="rbd-main"><aside class="rbd-box rbd-list" aria-label="Checklist for this rainbow"><h4>Checklist</h4><ul>${both.map((x) => `<li class="${got(x) ? "got" : "need"}" style="--ink:${ink(x)}"><i aria-hidden="true">${got(x) ? "✓" : ""}</i>${esc(short.get(x) + num(x))}<em class="sr">${got(x) ? "have" : "need"}</em></li>`).join("")}</ul></aside>
        <div class="grid rb-grid rbd-grid" id="grid">${both.map(tile).join("")}</div></div></div></div>`;
    // Back to the page they came from; opened straight from a link, there is none, so the collection page.
    $("#rbd-back").addEventListener("click", () => (history.length > 1 ? history.back() : go("#/c/" + sec.slug)));
    const grid = $("#grid"), chips = [...document.querySelectorAll(".rbd-tools .chip")];
    grid.querySelectorAll(".ph").forEach((ph) => ph.insertAdjacentHTML("afterbegin", '<i class="rbd-shim" aria-hidden="true"></i>'));
    chips.forEach((b) => b.addEventListener("click", () => {
      chips.forEach((x) => x.setAttribute("aria-pressed", x === b));
      const show = b.dataset.show;   // "Have" (not scanned yet) counts as owned
      [...grid.children].forEach((el) => { el.hidden = show !== "all" && (el.dataset.need === "need") !== (show === "need"); });
    }));
    // ⇆ turns the card over inside its box (the watermark sits on the box, so it stays on both sides).
    grid.querySelectorAll(".cd[data-i]").forEach((el) => {
      const x = CARDS[+el.dataset.i], mark = el.querySelector(".bd.back"); if (!x.backId) return; if (mark) mark.remove();
      el.querySelector(".ph").insertAdjacentHTML("beforeend", '<button type="button" class="rbd-flip" aria-pressed="false" aria-label="Flip to back" title="Flip to Back">⇆</button>');
      const btn = el.querySelector(".rbd-flip"), pic = el.querySelector(".ph img"), width = () => (el.dataset.big ? 800 : 400);
      let back = false, busy = false;
      btn.addEventListener("click", (e) => {
        e.stopPropagation(); if (busy) return; busy = true;
        const next = !back, src = next ? img(x.backId, x.backRk, width()) : img(x.id, x.rk, width()), pre = new Image();
        const turn = (frames) => (pic.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? pic.animate(frames, { duration: 160, easing: "ease-in-out", fill: "forwards" }).finished : Promise.resolve());
        pre.onload = () => turn([{ transform: "rotateY(0)" }, { transform: "rotateY(90deg)" }]).then(() => { pic.src = src; return pic.decode().catch(() => {}); })
          .then(() => turn([{ transform: "rotateY(-90deg)" }, { transform: "rotateY(0)" }])).then(() => { back = next; busy = false; btn.setAttribute("aria-pressed", back); btn.title = back ? "Flip to Front" : "Flip to Back"; btn.setAttribute("aria-label", btn.title); });
        pre.onerror = () => { busy = false; };
        pre.src = src;
      });
    });
    // Zoom (Ian, 2026-12-22): a slider on desktop, pinch on phones; 100% is the normal layout. Not remembered.
    const slider = $("#rbd-zoom"), reset = $("#rbd-reset");
    let zoom = 1, cardW = 0;
    const setZoom = (z) => {
      const phone = matchMedia("(max-width:899px)").matches;
      z = Math.min(2, Math.max(phone ? 0.62 : 0.7, z)); if (Math.abs(z - 1) < 0.03) z = 1;
      if (!cardW) { const first = [...grid.children].find((el) => !el.hidden); if (!first) return; cardW = first.offsetWidth; }
      zoom = z; grid.classList.toggle("rbd-zoomed", z !== 1); grid.classList.toggle("rbd-small", cardW * z < 140);
      grid.style.setProperty("--cw", Math.min(grid.clientWidth, Math.round(cardW * z)) + "px");
      slider.value = Math.round(z * 100); slider.nextElementSibling.textContent = slider.value + "%"; reset.disabled = z === 1;
      // Bigger boxes get the sharper copy of the scan.
      if (cardW * z * (window.devicePixelRatio || 1) > 480) grid.querySelectorAll(".cd[data-i]:not([data-big])").forEach((el) => {
        const x = CARDS[+el.dataset.i], pic = el.querySelector(".ph img"), pre = new Image(), side = () => el.querySelector(".rbd-flip[aria-pressed=true]");
        el.dataset.big = 1; const was = !!side(); pre.onload = () => { if (was === !!side()) pic.src = pre.src; };
        pre.src = was ? img(x.backId, x.backRk, 800) : img(x.id, x.rk, 800);
      });
    };
    slider.addEventListener("input", () => setZoom(slider.value / 100));
    reset.addEventListener("click", () => setZoom(1));
    let pinch = null, wide = window.innerWidth;
    const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    grid.addEventListener("touchstart", (e) => { if (e.touches.length === 2) pinch = { d: gap(e.touches), z: zoom }; }, { passive: true });
    grid.addEventListener("touchmove", (e) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); setZoom((pinch.z * gap(e.touches)) / pinch.d); }, { passive: false });
    grid.addEventListener("touchend", (e) => { if (e.touches.length < 2) pinch = null; });
    grid.addEventListener("gesturestart", (e) => e.preventDefault());   // iPhone Safari would zoom the whole page
    const resized = () => { if (!grid.isConnected) return window.removeEventListener("resize", resized); if (window.innerWidth === wide) return; wide = window.innerWidth; setZoom(1); cardW = 0; };
    window.addEventListener("resize", resized);
    // The sheen follows the pointer across a card box; it sits behind the card, never on the scan.
    grid.addEventListener("pointermove", (e) => { const ph = e.target.closest(".cd") && e.target.closest(".cd").querySelector(".ph"); if (!ph) return; const r = ph.getBoundingClientRect(); ph.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%"); ph.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%"); });
    // Position and the team for the card's year, from the player's bio data; a year with no known team shows none.
    const year = +(c.sub.match(/^\d{4}/) || [0])[0];
    (PLAYERS ? Promise.resolve(PLAYERS) : fetch("data/players.json").then((r) => r.json()).then((d) => (PLAYERS = PLAYERS || withCardBios(d)))).then((d) => {
      const el = $("#rbd-who"), p = d.players.find((y) => y.name === c.title && y.wiki); if (!el || !p) return;
      const sc = Object.values(p.wiki.sections || {}).flat(), pos = sc.find((r) => r[0] === "Position" && r[1]);
      const team = (((p.wiki.sections || {})["Career information"] || []).find((r) => r[0] === "Career history") || [])[1] || (p.wiki.sections || {})["Career history"] || [];
      const hit = [team].flat(2).map(String).join("\n").split("\n").find((l) => { const m = l.match(/\((\d{4})(?:[–-](\d{4}|present))?\)\s*$/); return m && year >= +m[1] && year <= (m[2] === "present" ? 9999 : +(m[2] || m[1])); });
      const txt = [pos && pos[1].replace(/(^|[\s\/-])([a-z])/g, (m, a, l) => a + l.toUpperCase()), hit && hit.replace(/\s*\(.*$/, "")].filter(Boolean).join(" • "); if (txt) { el.textContent = txt; el.hidden = false; }
      // The team's logo beside the name: today's franchise logo, or the logo of an older team name.
      const name = hit && hit.replace(/\s*\(.*$/, "").replace(/\*$/, "").trim(); if (!name) return;
      Promise.all([fetch("data/nfl-teams.json").then((r) => r.json()), logosFile()]).then(([n, l]) => {
        const f = (n.teams || []).find((t) => t.name === name), src = (f && f.logo) || ((l.era || {}).byName || {})[name] || (((l.clubs || {}).teams || {})[name] || {}).logo, img = $("#rbd-logo");
        if (src && img) { img.onerror = () => { img.hidden = true; }; img.src = src; img.alt = name + " logo"; img.hidden = false; }
      });
    }).catch(() => {});
  }
  function rainbow(id) {
    if (!TW) { $("#app").innerHTML = '<div class="wrap"><p class="muted">Loading…</p></div>'; return void tcdbWants().then(() => HASH().startsWith("#/rainbow/") && rainbow(id)); }
    if (id.startsWith("t-") && !RAINBOWS) rainbowOf(CARDS[0]);
    const seed = id.startsWith("t-") ? TSEEDS.find((x) => x.id === id) : null;
    const c = seed ? seed.c : byCid(id);
    if (!c) return notFound();
    const all = rainbowOf(c);
    // Want List versions of this rainbow I don't have yet: "Need it" placeholders in their rarity spot.
    const have = rainbowHave(c, all), needs = rainbowNeeds(c, all, have), extra = [...have, ...needs];
    if ((!all.length && !seed) || all.length + extra.length < 2) return notFound();
    const both = [...all, ...extra].sort((a, b) => (b.one - a.one) || rarity(a) - rarity(b) || a.name.localeCompare(b.name));
    // The rainbow's name: the set, plus its insert name with the colors taken off ("Five Star - Golden Graphs").
    // Only when every version shares it (no plain base card among them).
    const pars = all.map((x) => (x.par || "").replace(PARALLEL_WORDS, "").trim());
    const common = pars.every(Boolean) ? pars.slice().sort((p, q) => p.length - q.length).find((p) => pars.every((q) => q.toLowerCase().startsWith(p.toLowerCase()))) : "";
    const sec = seed ? (SECTIONS.find((x) => x.slug === "husker-football") || SECTIONS[0]) : SECTIONS[(isWant(c) ? all[0] : c).si], base = (seed ? c.sub.replace(/\s+#[^#]+$/, "") : setName(c.sub.replace(/\s+#[^#]+$/, ""))) + (common ? ` - ${common}` : "");
    // Progress tracker (like the collection pages): versions I have (scanned or not) out of every version I know of.
    // Shown only for rainbows on TCDb (a card on my want list or in my TCDb collection), where the full count is known.
    const owned = all.length + have.length, total = owned + needs.length;
    // Complete: nothing on my want list is missing (a version I still need always shows as a "Need it" card).
    const complete = !needs.length && owned >= 2;
    const tracked = complete || rainbowOf(c, true).some((x) => x.th || isWant(x));
    rbPage({ c, sec, base, both, all, needs, owned, total, complete, tracked, seed });
    document.querySelectorAll("#grid .cd[data-i]").forEach((el) => { const x = CARDS[+el.dataset.i], col = parColor(x);   // Need and Have boxes take their color from --ink (rbPage)
      if (col) { el.classList.add("par-bg"); el.style.setProperty(col.startsWith("#") ? "--pc" : "--pg", col); if (col === FLAG) el.classList.add("flag"); } });
    if (complete) { const w = $("#rb-win"); if (w) w.addEventListener("click", celebrate); if (!RB_CELEB.has(id)) { RB_CELEB.add(id); setTimeout(celebrate, 400); } }
    state.list = all;
    state.binderItems = both.map((x) => (isWant(x) || x.th ? { empty: true, sub: x.th ? "No Scan Yet" : "", label: x.th ? "Have" : x.one ? "1/1" : x.serial ? "/" + x.serial : "Need" } : x));
  }
  /* Chase pages (config "chases", e.g. Nebraska Cracked Ice): every Husker card of one kind, with progress. Scans in the
     Nebraska collections and Alex Gordon's, plus TCDb collection cards not scanned yet ("Have it") and TCDb want list cards
     ("Need it", never 1/1s) from data/chases.json (scripts/build_chases.py). A TCDb card I have a scan of drops off. */
  let CHASES = null, CHLOAD = null;
  let LOGOP = null;   // Logo Patches: Ian's starting list (new cards come in by "logo patch" in the card name, via scans and the TCDb csv) (data/logo-patches.json, scripts/logo_patches_from_xlsx.py)
  const logoData = () => LOGOP || (LOGOP = fetch("data/logo-patches.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => (LOGOP = d.cards || [])));
  const chaseData = () => CHLOAD || (CHLOAD = fetch("data/chases.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => (CHASES = d.chases || {})));
  // Same card whatever the tags: year, set and insert, card number, player's first two words, plus a photo variation
  // written Ian's way (", VAR - Ball in one hand"), so a variation and the main design count as two cards.
  // TCDb's "National Sports Collectors Convention (Wrapper Redemption)" is Ian's "National Convention" (same cards).
  const chaseKey = (name) => { const v = name.match(/,?\s+VAR\s+-\s+(.+)$/), base = v ? name.slice(0, v.index) : name;
    const m = base.replace(/\s+VAR(?:VAR)?:.*$/, "").match(/^(\d{4})(?:-\d{2})?\s+(.*?)\s+#(\S+)\s+(.*)$/); if (!m) return name.toLowerCase();
    return [m[1], norm(m[2]).replace(/national sports collectors convention( wrapper redemption)?/, "national convention"), m[3].toLowerCase().replace(/[^a-z0-9]/g, ""), norm(m[4].replace(/\([^)]*\)/g, " ")).split(" ").slice(0, 2).join(" "), v ? norm(v[1]) : ""].join("|"); };
  function chasePage(slug) {
    const ch = (DATA.site.chases || []).find((x) => x.slug === slug); if (!ch) return notFound();
    if (!CHASES || (ch.list && !Array.isArray(LOGOP))) { $("#app").innerHTML = '<div class="wrap"><p class="muted">Loading…</p></div>'; return void Promise.all([chaseData(), ch.list ? logoData() : 0]).then(() => HASH().startsWith("#/chase/") && chasePage(slug)); }
    const L = ch.list ? LOGOP : null, lk = L ? new Map(L.map((c) => [chaseKey(c.name), c])) : null;
    const rx = new RegExp(ch.match || "$^", "i"), ex = ch.exclude ? new RegExp(ch.exclude, "i") : null, d = CHASES[slug] || {};
    // "skip": cards left off this page by name (e.g. someone else's custom card), matched whatever the tags.
    const skip = new Set((ch.skip || []).map(chaseKey));
    const fits = (n) => (lk && lk.has(chaseKey(n)) || rx.test(n)) && !(ex && ex.test(n)) && !skip.has(chaseKey(n));
    // A scan's sport is its Nebraska collection (Alex Gordon: baseball); a TCDb card's comes with it (data/chases.json).
    const sportOf = (c) => (SECTIONS[c.si].slug === "alex-gordon" ? "baseball" : SECTIONS[c.si].slug.replace(/^husker-/, ""));
    const scans = CARDS.filter((c) => fits(c.name) && /^husker-|^alex-gordon$/.test(SECTIONS[c.si].slug)).map((c) => Object.assign(c, { chaseSport: sportOf(c) }));
    const seen = new Set(scans.map((c) => chaseKey(c.name)));
    const mk = (flag) => ([name, ids, sp]) => { const n = name.replace(/\s+VAR(?:VAR)?:.*$/, "").trim(); return { ...parse(n), name: n, [flag]: true, tcdb: ids, i: -1, chaseSport: sp || "other" }; };
    const keep = (x) => { if (!fits(x.name)) return false; const k = chaseKey(x.name); if (seen.has(k)) return false; seen.add(k); return true; };
    // Logo Patches: Ian's own list decides what belongs, and his Have column what is owned but not scanned yet.
    const fromList = (yes) => (L || []).filter((c) => c.have === yes).map((c) => ({ ...mk(yes ? "th" : "tw")([c.name, "", c.sport]), chaseLevel: c.group, par: c.logo || "", note: c.note || "" }));
    // Same card number and player with different logos (the Honors Recollection Suh cards) are separate entries here.
    const dupKeys = L ? new Set(L.map((c) => chaseKey(c.name)).filter((k, i, a) => a.indexOf(k) !== i)) : null;
    const keepL = (x) => { const k = chaseKey(x.name); if (!dupKeys.has(k)) return keep(x); const kk = k + "|" + x.par; if (seen.has(kk)) return false; seen.add(kk); return true; };
    const have = [...(L ? fromList(true).filter(keepL) : []), ...(d.have || []).map(mk("th")).filter(keep)], need = [...(L ? fromList(false).filter(keepL) : []), ...(d.need || []).map(mk("tw")).filter(keep)];
    // Oldest at the top, newest at the bottom.
    const every = [...scans, ...have, ...need].sort((a, b) => (a.year || 0) - (b.year || 0) || setOrder(a, b) || a.name.localeCompare(b.name));
    // College or pro card, from the set's name (config "chaseCollege": Contenders Draft Picks, Metal Universe Champions...),
    // or listed by name in "chaseCollegeCards" (college cards in mostly pro sets, e.g. Father's Day).
    const colRx = new RegExp(DATA.site.chaseCollege || "draft picks|collegiate|\\bcollege\\b", "i"), colCards = new Set((DATA.site.chaseCollegeCards || []).map(chaseKey));
    every.forEach((x) => { const lc = lk && lk.get(chaseKey(x.name)); if (lc) { x.chaseLevel = lc.group; if (!x.par) x.par = lc.logo || ""; return; } x.chaseLevel = colRx.test(x.name.replace(/\s+#.*$/, "")) || colCards.has(chaseKey(x.name)) ? "college" : "pro"; });
    const SPORTS = [["football", "Football"], ["baseball", "Baseball"], ["basketball", "Basketball"], ["other", "Other"]].filter(([k]) => every.some((x) => x.chaseSport === k));
    const tile = (x) => `<${x.tcdb ? `a href="https://www.tcdb.com/ViewCard.cfm/sid/${x.tcdb.split("/").map(encodeURIComponent).join("/cid/")}" target="_blank" rel="noopener" title="See it on TCDb"` : "div"} class="cd need-cd${x.tcdb ? " need-tcdb" : ""}${x.th ? " have-cd" : ""}" aria-label="${x.th ? "Have, not scanned yet" : "Need"}: ${esc(x.name)}"><div class="ph"><div class="need-stamp"><b>${x.th ? "Have it" : "Need it"}</b>${x.serial ? `<small>/${x.serial}</small>` : ""}</div></div>
      <div class="cap"><b>${esc(x.title)}</b>${esc(x.sub)}${x.par ? `<br><span class="par">${esc(x.par)}</span>` : ""}<br><span class="need-link">${lk ? (x.th ? "Not scanned yet" : "Still needed") : x.th ? "Not scanned yet · TCDb ↗" : "On my TCDb want list ↗"}</span></div></${x.tcdb ? "a" : "div"}>`;
    setNav("chase-" + slug); setTitle(ch.title);
    // The shard wallpaper goes on the Cracked Ice page (set here too, since the page can render before pageBg runs).
    document.body.classList.toggle("ice-bg", slug === "cracked-ice"); if (slug === "cracked-ice") iceWall();
    $("#app").innerHTML = `<div class="wrap coll c-husker"><div style="grid-column:1/-1;min-width:0">
      <div class="c-head"><div class="kick">Nebraska chase</div><div class="c-title-row"><h1>${esc(ch.title)}</h1><div class="c-logos" id="c-logos"></div></div><p id="ch-sum"></p><div class="prog" id="ch-prog"></div></div>
      <div class="chips ch-chips">${SPORTS.length > 1 ? `<span class="ch-grp" role="group" aria-label="Sport">${[["", "All sports"], ...SPORTS].map(([k, l]) => `<button type="button" class="chip" data-g="sport" data-v="${k}" aria-pressed="${!k}">${l}</button>`).join("")}</span>` : ""}
        ${lk ? "" : `<span class="ch-grp" role="group" aria-label="College or pro">${[["", "College & pro"], ["college", "College"], ["pro", "Pro"]].map(([k, l]) => `<button type="button" class="chip" data-g="level" data-v="${k}" aria-pressed="${!k}">${l}</button>`).join("")}</span>`}
        <span class="ch-grp"><button type="button" class="chip" data-g="auto" data-v="1" aria-pressed="false">Autographs</button></span></div>
      <div class="b-row">${binderBtn()}</div><div class="grid" id="grid"></div>
      <p class="lt-tip">${lk ? "The cards I haven't scanned or still need come from my own Logo Patches list. Tap a card for its details." : "The want list and the cards I haven't scanned come from my TCDb lists. Tap a card for its details."}</p><p class="c-logo-cr" id="c-logo-cr"></p></div></div>`;
    // Progress, counts and cards for the chosen filters (sport, college or pro, autographs), redrawn on every tap.
    drawLogos("husker-football");
    const f = { sport: "", level: "", auto: "" };
    const draw = () => {
      const sp = f.sport;
      const pick = (l) => l.filter((x) => (!sp || x.chaseSport === sp) && (!f.level || x.chaseLevel === f.level) && (!f.auto || x.tags.has("auto")));
      const sc = pick(scans), hv = pick(have), nd = pick(need), all = pick(every);
      // Logo Patches: Optional Cards are shown last and left out of the progress total.
      const opt = (x) => x.chaseLevel === "optional", cnt = (l) => (lk ? l.filter((x) => !opt(x)) : l);
      const owned = cnt(sc).length + cnt(hv).length, total = owned + cnt(nd).length, pct = total ? (owned / total) * 100 : 0;
      $("#ch-sum").textContent = `${ch.blurb || ""} ${fmt(cnt(sc).length)} scanned${cnt(hv).length ? `, ${fmt(cnt(hv).length)} more I have but haven't scanned yet` : ""}${cnt(nd).length ? `, ${fmt(cnt(nd).length)} still needed` : ""}${lk ? ". Optional cards are shown at the bottom and not counted" : ", oldest first"}.`;
      const label = [sp && (SPORTS.find(([k]) => k === sp) || [, ""])[1], f.level && { college: lk ? "College Logo" : "College", pro: lk ? "Pro Logo" : "Pro", optional: "Optional Cards" }[f.level], f.auto && "Autographs"].filter(Boolean).join(" · ");
      $("#ch-prog").innerHTML = total ? `<b>${cnt(nd).length ? Math.floor(pct) : 100}%</b><div class="bar"><i style="width:${pct}%"></i></div><small>${fmt(owned)} of ${fmt(total)} cards${label ? ` · ${esc(label)}` : ""}</small>` : `<small>No cards match these filters.</small>`;
      let shown = all;
      if (lk) {   // three sections (college I have, pro I have, still needed), then the optional cards
        const mine = (x) => !x.tw, secs = [["College Patches I Have", (x) => !opt(x) && mine(x) && x.chaseLevel === "college"], ["Pro Patches I Have", (x) => !opt(x) && mine(x) && x.chaseLevel !== "college"], ["Patches I Still Need", (x) => !opt(x) && !mine(x)], ["Optional Cards (Not Counted)", opt]];
        const parts = secs.map(([t, fn]) => [t, all.filter(fn)]).filter(([, l]) => l.length);
        shown = parts.flatMap(([, l]) => l);
        $("#grid").innerHTML = parts.map(([t, l]) => `<h2 class="lp-h">${t} <small>${l.length}</small></h2>${l.map((x) => (x.tw || x.th ? tile(x) : cardHTML(x))).join("")}`).join("");
      } else $("#grid").innerHTML = all.map((x) => (x.tw || x.th ? tile(x) : cardHTML(x))).join("");
      state.list = shown.filter((x) => !x.tw && !x.th);
      state.binderItems = shown.map((x) => (x.tw || x.th ? { empty: true, sub: x.th ? "No Scan Yet" : "", label: x.th ? "Have" : x.serial ? "/" + x.serial : "Need" } : x));
    };
    draw();
    $(".ch-chips").addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (!b) return;
      const g = b.dataset.g;
      if (g === "auto") { f.auto = f.auto ? "" : "1"; b.setAttribute("aria-pressed", !!f.auto); }
      else { f[g] = b.dataset.v; b.parentNode.querySelectorAll("[data-g]").forEach((x) => x.setAttribute("aria-pressed", x === b)); }
      draw(); });
  }
  function notFound() {
    setTitle("Page not found");
    $("#app").innerHTML = `<div class="wrap nf"><video class="nf-hero" src="assets/404.mp4" width="540" height="266" autoplay loop muted playsinline preload="auto" aria-label="Nebraska offensive linemen set up at the line of scrimmage"></video><h1>That Page Isn't Here</h1><p>The link may be old, or the page moved when the site was rebuilt. Search the collection, or try one of these:</p>
      <form class="nf-form"><input name="q" type="search" placeholder="Search 9,000+ cards or a player's name" aria-label="Search the collection"><button type="submit">Search</button></form>
      <div class="go-links"><a href="#/">Home →</a><a href="#/random">Show Me a Random Card →</a><a href="#/checklist">NFL Huskers Autograph List →</a><a href="#/media">Media &amp; Interviews →</a></div></div>`;
    const f = $("#app .nf-form");
    f.addEventListener("submit", (e) => { e.preventDefault(); const q = f.q.value.trim(); if (q) location.hash = "#/search/" + encodeURIComponent(q); });
  }

  /* ---------- Router ---------- */
  let LAST_BASE = null;
  // Sliding strips (.mq) start moving only once their pictures have loaded, so nothing changes width mid-slide
  // (that shoved the whole strip and made it stutter). Gives up waiting after 4 seconds.
  // Custom Cards "With the players": as many photos as fit in one row; every few seconds one fades out and a photo
  // not on screen fades in. Pauses on hover, off screen and in a background tab.
  let PHOTO_TIMER = 0;
  function startPhotoRow() {
    const row = $("#ph-row"); clearInterval(PHOTO_TIMER); if (!row || !PHOTOS.length) return;
    const order = PHOTOS.map((_, k) => k).sort(() => Math.random() - 0.5);
    const tile = (k) => { const p = PHOTOS[k]; return `<button type="button" class="ph-tile" data-photo="${k}" aria-label="${esc(p.caption)}"><img decoding="async" alt="" src="${img(p.id, p.rk, 500)}"${p.pos ? ` style="object-position:${esc(p.pos)}"` : ""} onload="this.classList.add('ok')"><span><em>${esc(p.short)}</em></span></button>`; };
    const n = Math.min(order.length, Math.max(2, Math.floor(row.clientWidth / 250)));
    row.style.setProperty("--n", n);
    row.innerHTML = order.slice(0, n).map((k) => `<div class="ph-slot">${tile(k)}</div>`).join("");
    if (order.length <= n || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let next = n, slot = 0, seen = true;
    new IntersectionObserver((es) => (seen = es[0].isIntersecting)).observe(row);
    // Load the next photo first, so it appears already drawn.
    const pre = (k) => new Promise((ok) => { const im = new Image(); im.onload = im.onerror = () => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()).then(ok); im.src = img(PHOTOS[k].id, PHOTOS[k].rk, 500); });
    PHOTO_TIMER = setInterval(async () => {
      if (!row.isConnected) return clearInterval(PHOTO_TIMER);
      if (!seen || document.hidden || row.matches(":hover") || !$("#viewer").hidden) return;
      const k = order[next++ % order.length], el = row.children[slot % n]; slot += 1 + Math.floor(Math.random() * Math.max(1, n - 1));
      await pre(k);
      el.classList.add("out");
      setTimeout(() => { el.innerHTML = tile(k); el.querySelector("img").classList.add("ok"); el.classList.remove("out"); }, 600);
    }, 3200);
  }
  function readyMarquees() {
    startPhotoRow();
    document.querySelectorAll(".mq:not(.ready)").forEach((m) => {
      const imgs = [...m.querySelectorAll("img")];
      const loaded = imgs.map((i) => (i.complete ? 0 : new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); })));
      Promise.race([Promise.all(loaded), new Promise((r) => setTimeout(r, 4000))]).then(() => m.classList.add("ready"));
    });
  }
  function route() {
    PREV_TITLE = document.title;
    LAST_HASH = HASH(); $("#app").classList.remove("from-card");
    requestAnimationFrame(() => requestAnimationFrame(readyMarquees));
    const bpage = +(new URLSearchParams(HASH().split("?")[1] || "").get("binder") || 0), base = withBinder(HASH(), 0);
    if (base === LAST_BASE && !$("#sk") && $("#app h1")) {   // only the binder part changed (e.g. Back out of the binder): keep the page as it is
      closeViewer(true);
      if (!bpage) hideBinder(); else if (!$("#binder") || $("#binder").hidden) openSharedBinder(bpage);
      return;
    }
    LAST_BASE = base;
    if (window.IBTheater) window.IBTheater.unmount();   // leaving (or re-entering) a theater page: stop its video, timers and listeners
    if (bpage) openSharedBinder(bpage);
    closeViewer(true); hideBinder(); state.binderItems = null;
    const [path, qs = ""] = HASH().replace(/^#\/?/, "").split("?");
    const h = decodeURIComponent(path).split("/");
    const [a, b, c] = h;
    if (a && a !== "theater" && !CARDS_READY) {   // every page except the home page and the theater shows cards: the full list loads first
      if (!$("#sk")) $("#app").innerHTML = '<div class="wrap"><p class="muted">Loading…</p></div>';   // first load: keep the page outline from index.html
      return void loadCards().then(route, () => { $("#app").innerHTML = '<p class="empty">The card list didn\'t load. Refresh the page to try again.</p>'; });
    }
    const key = a === "c" ? "c/" + b : a;
    // Filters and sort come from the address (?f=auto,relic&sort=old), so a filtered view can be shared or reloaded.
    // Moving between groups of the same collection keeps them.
    const prm = new URLSearchParams(qs), fs = (prm.get("f") || "").split(",").filter((k) => [...FILTERS, ...CUSTOM_FILTERS, INSCR].some(([x]) => x === k));
    const so = SORTS.some(([k]) => k === prm.get("sort")) ? prm.get("sort") : null;
    if (qs || key !== state.where) { state.filters = new Set(fs); state.sort = so || defaultSort(key); state.decade = /^\d{4}$/.test(prm.get("y") || "") ? prm.get("y") : ""; state.team = prm.get("t") || ""; state.pos = prm.get("p") || ""; }
    state.where = key;
    if (a !== "search") { state.q = ""; $("#q").value = ""; }
    state.pq = ""; pageApply = null; setScope("site"); scopeUI();   // each page starts with the box on "Whole site" (Ian, 2026-12-23)
    NAV_NOW = null;   // each page sets its own (the background below goes by it)
    if (!a) home();
    else if (a === "cards") cardsHome();
    else if (a === "c") collection(b, c);
    else if (a === "customs") collection("customs");
    else if (a === "all") collection("all");
    else if (a === "rarest") collection("rarest");
    else if (a === "duplicates") collection("duplicates");
    else if (a === "recent") collection("recent");
    else if (a === "checklist") checklist(b);
    else if (a === "nfl-huskers") hub();
    else if (a === "nfl-teams") nflTeams(b);
    else if (a === "media") media();
    else if (a === "about") aboutPage();
    else if (a === "picks") picksPage(b || "");
    else if (!PRIV && PRIV_PAGES.has(a === "chase" ? "chase/" + b : a)) notFound();
    else if (a === "tracker") trackerPage();
    else if (a === "huskers-in-the-nfl") prosPage();
    else if (a === "husker-faq") faqPage();
    else if (a === "huskers-in-mlb") mlbPage(b);
    else if (a === "husker-stats") statsHubPage();
    else if (a === "stats") (b === "players" ? statsPlayers() : statsPage());
    else if (a === "rainbow") rainbow(b);
    else if (a === "rainbow-draft") go("#/rainbow/" + b, true);   // the preview address
    else if (a === "chase") chasePage(b);
    else if (a === "set") setPage(b);
    else if (a === "letters") (b ? lettersPage(b) : allLettersPage());
    else if (a === "word") go("#/letters", true);   // the old one-word letterman pages are gone; their links go to all letterman sets
    else if (a === "random") { cardsHome(); history.replaceState(null, "", toURL("#/")); setTimeout(() => $("#dice").click(), 50); }
    else if (a === "dye-career") go("#/theater/jermaine-dye", true);   // the old career-story page became his Highlight Theater
    else if (a === "theater") theaterPage(b, c);
    else if (a === "player") player(b);
    else if (a === "player-cards") playerCardsPage(b);
    else if (a === "search") { state.q = h.slice(1).join("/"); $("#q").value = state.q; collection("search"); }
    else if (a === "card") {   // a shared card link opens the card over its own collection
      const k = CARDS.findIndex((x) => cid(x) === b); if (k < 0) return notFound();
      const card = CARDS[k], slug = SECTIONS[card.si].slug;
      history.replaceState(null, "", toURL("#/c/" + slug)); state.where = "c/" + slug; state.filters.clear(); state.sort = defaultSort(state.where);
      collection(slug); window.scrollTo(0, 0);
      const j = state.list.findIndex((x) => x.i === card.i);
      return openViewer(j >= 0 ? j : 0, j >= 0 ? state.list : [card]);
    }
    else notFound();
    pageBg(a);
    if (a !== "player") KEEP_Y = null;
    if (KEEP_Y == null) window.scrollTo(0, 0);
    track();
  }
  /* ---------- Page backgrounds (Ian, 2026-11-25; color theme in place of the photos): stadium lights in one team color per page. Royals blue on Alex Gordon, Jermaine Dye and Royals pages (not the Nebraska chase pages like Cracked Ice), Honolulu blue on the Lions page, Husker red on
     everything else (Nebraska pages and the general ones). The colors live in style.css (body[data-bg]). ---------- */
  // Cracked Ice page wallpaper: the same shards spread over the whole page, behind everything (Ian's request).
  // Drawn on a canvas in the fixed page background; redrawn when the window size changes.
  function iceWall() {
    const bg = document.querySelector(".page-bg"); if (!bg) return;
    let cv = bg.querySelector("canvas.pb-ice");
    if (!cv) { cv = document.createElement("canvas"); cv.className = "pb-ice"; bg.append(cv); }
    const W = innerWidth, H = innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = W + "x" + H; if (cv.dataset.key === key) return; cv.dataset.key = key;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    let sd = 4242;
    const R = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
    const sc = Math.max(0.6, Math.min(W, H) / 600), n = Math.round((W * H) / 2600);
    g.globalAlpha = 0.7;
    for (let i = 0; i < n; i++) paintShard(g, R, R() * W, R() * H, (1.2 + R() * 2.6) * sc);
    for (let i = 0; i < Math.round(n * 0.28); i++) paintShard(g, R, R() * W, R() * H, (3.5 + R() * 4.5) * sc);
    for (let i = 0; i < Math.round(n * 0.05); i++) paintShard(g, R, R() * W, R() * H, (8 + R() * 7) * sc);
  }
  let iceWallTimer = 0;
  addEventListener("resize", () => { clearTimeout(iceWallTimer); iceWallTimer = setTimeout(() => { if (document.body.classList.contains("ice-bg")) iceWall(); }, 150); });
  function pageBg(a) {
    document.body.classList.toggle("ice-bg", /^chase-cracked-ice$/.test(NAV_NOW || ""));
    if (document.body.classList.contains("ice-bg")) iceWall();
    const n = (NAV_NOW || "").replace(/^c\//, "");
    const dk = SLUG_TEAMS[n] && state.team ? teamKey(n, state.team) : "";
    document.body.dataset.bg = dk === "nebraska" ? "red" : dk && dk !== "royals" && dk !== "minor" ? "team-" + dk : /^(alex-gordon|jermaine-dye|royals)/.test(n) ? "royals"
      : /^lions/.test(n) ? "lions" : "red";
  }
  /* ---------- Analytics: GoatCounter (no cookies), when config analytics.goatcounter has my site code ---------- */
  // Each #/ page counts as its own page, e.g. /cardcollection-site/#/player/ricky-simmons.
  // Some pages set their title after loading data, so the count waits (up to 3s) for the title to change from the previous page's before sending it.
  let PREV_TITLE = "";
  // Time on site (Ian, 2026-12-17): GoatCounter events fired once per visit when a visitor's active time (tab visible) first reaches 10s, 30s, 1, 3 and 10 minutes.
  // Each event's count is the number of visits that stayed at least that long. Read them in GoatCounter under Pages (events), "time-on-site/...". No visitor data is sent.
  let TIME_ON = false, PAGES_SEEN = 0;
  // Pages per visit (Ian, 2026-12-20): events "pages-per-visit/2" ... fire once per visit when it reaches that many pages.
  function pageDepth() { PAGES_SEEN++; if ([2, 3, 5, 10].includes(PAGES_SEEN) && window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: "pages-per-visit/" + PAGES_SEEN, title: "Pages per Visit: " + PAGES_SEEN + " or More", event: true }); }
  // Traffic source (Ian, 2026-12-20): one word from document.referrer, added to the visit-start and 10-second events as "source/<name>/0s" and "/10s" so GoatCounter can show bounce by source. Counts only; the referrer itself is not sent.
  function trafficSource() {
    let h = ""; try { h = new URL(document.referrer).hostname.replace(/^www\./, ""); } catch (e) {}
    if (!h || h === location.hostname) return "direct";
    return /facebook\.com$|^fb\.com$/.test(h) ? "facebook" : /reddit\.com$/.test(h) ? "reddit" : /instagram\.com$/.test(h) ? "instagram" : /(^|\.)(google|bing|duckduckgo|yahoo)\./.test(h) ? "search" : /^(t\.co|twitter\.com|x\.com)$/.test(h) ? "x" : "other";
  }
  const deviceKind = () => { const m = Math.min(screen.width, screen.height); return m < 600 ? "phone" : m < 1000 && matchMedia("(pointer:coarse)").matches ? "tablet" : "computer"; };
  function timeOnSite() {
    if (TIME_ON) return; TIME_ON = true;
    const marks = [[10, "10s", "10 Seconds"], [30, "30s", "30 Seconds"], [60, "1m", "1 Minute"], [180, "3m", "3 Minutes"], [600, "10m", "10 Minutes"]];
    let active = 0, next = 0;
    const ev = (path, title) => { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path, title, event: true }); };
    ev("time-on-site/0s", "Time on Site: Visit Started"); // one per visit: the bounce-rate and average-time baseline
    const SRC = trafficSource(), srcEv = (k, t) => ev("source/" + SRC + "/" + k, "Source " + SRC + ": " + t);
    srcEv("0s", "Visit Started");
    const DEV = deviceKind(), devEv = (k, t) => ev("device/" + DEV + "/" + k, "Device " + DEV + ": " + t);
    devEv("0s", "Visit Started");
    setInterval(() => {
      if (document.hidden) return;
      active++;
      while (next < marks.length && active >= marks[next][0]) {
        const m = marks[next++];
        if (m[1] === "10s") { srcEv("10s", "10 Seconds or More"); devEv("10s", "10 Seconds or More"); }
        if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: "time-on-site/" + m[1], title: "Time on Site: " + m[2] + " or More", event: true });
      }
    }, 1000);
  }
  function track(tries) {
    if (tries === undefined && document.title === PREV_TITLE && PREV_TITLE) { let n = 0; const w = setInterval(() => { if (document.title !== PREV_TITLE || ++n > 20) { clearInterval(w); track(0); } }, 150); return; }
    const code = (DATA && DATA.site.analytics || {}).goatcounter; if (!code) return;
    const path = location.pathname;
    if (window.goatcounter && window.goatcounter.count) { timeOnSite(); pageDepth(); return void setTimeout(() => window.goatcounter.count({ path, title: document.title }), 300); }
    if (document.getElementById("gc-js")) return;
    window.goatcounter = { no_onload: true };
    const sc = document.createElement("script");
    sc.id = "gc-js"; sc.async = true; sc.src = "https://gc.zgo.at/count.js";
    sc.dataset.goatcounter = `https://${encodeURIComponent(code)}.goatcounter.com/count`;
    sc.onload = () => track(0);
    document.head.appendChild(sc);
  }
  function syncURL() {
    const p = [];
    if (state.filters.size) p.push("f=" + [...state.filters].join(","));
    if (state.sort !== defaultSort(state.where)) p.push("sort=" + state.sort);
    if (state.decade) p.push("y=" + state.decade);
    if (state.team) p.push("t=" + encodeURIComponent(state.team));
    if (state.pos) p.push("p=" + encodeURIComponent(state.pos));
    history.replaceState(history.state, "", toURL(HASH().split("?")[0] + (p.length ? "?" + p.join("&") : "")));
  }
  window.addEventListener("hashchange", route);

  /* ---------- Search box ---------- */
  // On a collection page the box can search just that page ("This page") or every card ("Whole site").
  const scopeVal = () => (document.querySelector('#scope input:checked') || {}).value || "site";
  function setScope(v) { const r = document.querySelector(`#scope input[value="${v}"]`); if (r) r.checked = true; }
  function scopeUI() {
    const on = !!pageApply;
    $("#scope").hidden = !on; searchForm.classList.toggle("scoped", on);
    $("#q").placeholder = on && scopeVal() === "page" ? "Search this page…" : sitePlaceholder();
  }
  function siteSearch(q) {
    if (q) history.replaceState(null, "", toURL("#/search/" + encodeURIComponent(q))), (state.q = q), (state.pq = ""), collection("search");
    else go("#/");
  }
  // Pressing on the panel must not pull focus off the search box (that closes the panel before the click lands).
  $("#scope").addEventListener("mousedown", (e) => e.preventDefault());
  $("#scope").addEventListener("change", () => {
    const q = $("#q").value.trim();
    state.pq = scopeVal() === "page" ? q : "";
    scopeUI();
    if (scopeVal() === "page") pageApply && pageApply(); else if (q) siteSearch(q); else pageApply && pageApply();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-site-search]")) return;
    setScope("site"); const q = $("#q").value.trim(); state.pq = ""; siteSearch(q);
  });
  let t;
  $("#q").addEventListener("input", (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      const q = e.target.value.trim();
      if (!$("#viewer").hidden) return;   // a card is open over the page: the search waits for Enter
      if (pageApply && scopeVal() === "page") { state.pq = q; pageApply(); return; }
      if (q) history.replaceState(null, "", toURL("#/search/" + encodeURIComponent(q))), (state.q = q), collection("search");
      else go("#/");
    }, 160);
  });
  $("#search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    // Binder view and the card viewer cover the page: Enter closes them so the results show (Ian, 2026-12-10, 2026-12-23).
    const bd = $("#binder"), binder = bd && !bd.hidden, viewer = !$("#viewer").hidden; if (!binder && !viewer) return;
    const q = $("#q").value.trim(); if (viewer && !q) return;
    clearTimeout(t);
    const show = () => {
      if (binder) { BINDER.shared = false; hideBinder(); }
      $("#q").value = q;
      if (pageApply && scopeVal() === "page") { history.replaceState(null, "", toURL(withBinder(HASH(), 0))); state.pq = q; pageApply(); }
      else siteSearch(q);
    };
    $("#q").blur();
    if (!viewer) return show();
    // The open card added a history step: step back off it first, then search on the page underneath.
    const step = history.state && history.state.v;
    if (step) addEventListener("popstate", () => setTimeout(show, 0), { once: true });
    closeViewer(); if (!step) show();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== $("#q") && $("#viewer").hidden) { e.preventDefault(); $("#q").focus(); }
  });

  // ← / → on a player or team page: the previous / next one (the page's pl-nav links).
  document.addEventListener("keydown", (e) => {
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    if (!$("#viewer").hidden || ($("#binder") && !$("#binder").hidden)) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (!/^#\/(player|nfl-teams)\/[^/?]/.test(HASH())) return;
    const a = $(`#app .pl-nav a[data-dir="${e.key === "ArrowLeft" ? "prev" : "next"}"]`); if (!a) return;
    e.preventDefault(); if ($("#app .pl-steady")) KEEP_Y = scrollY; a.click();
  });

  /* ---------- Viewer ---------- */
  const V = { list: [], k: 0, back: false };
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".cd[data-i], .fd-item[data-i], .hub-ph[data-i]"); if (!b) return;
    // From the home page's Newest strip, open the card over its own collection, so closing it leaves you browsing.
    if (b.closest(".mq")) { go("#/card/" + cid(cardAt(+b.dataset.i))); return; }
    const i = +b.dataset.i, list = state.list.length && state.list.some((c) => c.i === i) ? state.list : [cardAt(i)];
    openViewer(list.findIndex((c) => c.i === i), list);
  });
  // Desktop shows a card's front and back side by side; phones flip between them with a tap.
  const wide = window.matchMedia("(min-width: 900px)");
  // The site bar (the header, or the slim bar on phones) stays on screen above the viewer; the viewer starts just under it.
  function fitViewer() {
    const mb = $("#mbar"), bar = getComputedStyle(mb).display !== "none" ? mb : $(".top");
    const h = Math.max(0, bar.getBoundingClientRect().bottom / pageZoom()) + "px";
    document.documentElement.style.setProperty("--bar-h", h); document.documentElement.style.setProperty("--site-bar", getComputedStyle(mb).display !== "none" ? h : "0px");
  }
  fitViewer();
  addEventListener("resize", fitViewer);
  function openViewer(k, list, random) {
    V.list = list; V.k = k; V.back = false; V.zoom = false; V.random = !!random;
    // An extra history step, so the phone's Back button closes the card instead of leaving the page.
    // The step remembers which list and card were open, so coming Back to it reopens the same card.
    // Pushed before showCard(), which puts the card's address on the current step: that must be the new step,
    // not the page underneath (else Back lands on a card address and the card pops open again).
    if (!(history.state && history.state.v)) { const t = ++VSEQ; VIEWS.set(t, { list: V.list, k: V.k, random: V.random }); history.pushState({ v: 1, t }, "", location.href); }
    fitViewer(); $("#viewer").hidden = false; document.body.style.overflow = "hidden"; showCard(); $("#v-close").focus();
  }
  const VIEWS = new Map(); let VSEQ = 0, FROM_CARD = null, FROM_Y = 0;
  // Back onto a step where a card was open (e.g. from a rainbow or set page opened in the viewer): reopen that card.
  // And the page's own "← back" link goes back to the card too.
  addEventListener("hashchange", () => {
    const st = history.state, saved = st && st.v && VIEWS.get(st.t);
    if (saved && $("#viewer").hidden) {
      V.list = saved.list; V.k = saved.k; V.back = false; V.zoom = false; V.random = saved.random;
      // Back from a rainbow/set/letters page: put the page back where it was (the cards load in as it re-draws), then the card fades in.
      const y = FROM_Y; for (let n = 0, t = 0; n < 12 && y > 0; n++, t += 80) setTimeout(() => { if ($("#viewer").hidden || Math.abs(scrollY - y) < 2) return; scrollTo(0, y); }, t);
      fitViewer(); $("#viewer").hidden = false; document.body.style.overflow = "hidden"; showCard();
      const vw = $("#viewer"); vw.classList.remove("back-in"); void vw.offsetWidth; vw.classList.add("back-in");
    }
    if (FROM_CARD !== HASH()) { FROM_CARD = null; return; }
    // Reached from a card: a bar like the viewer's (round back button, page name), and the page slides in,
    // so it reads as a step forward, not as leaving.
    requestAnimationFrame(() => {
      const b = $("#app a.back"); if (!b) return;
      const kind = ($("#app .kick") || {}).textContent || "", name = ($("#app h1") || {}).textContent || "";
      b.outerHTML = `<div class="fc-bar"><a class="back v-ic" href="${esc(FROM_CARD)}" aria-label="Back to card"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a>
        <div class="v-mid"><b>${esc(kind)}${kind && name ? " · " : ""}${esc(name)}</b><a class="back" href="${esc(FROM_CARD)}">Back to card</a></div><span></span></div>`;
      // Compact page: the bar above already names it, so the big title goes and the summary text folds to two lines (tap to open),
      // which puts the cards right under the bar.
      const app = $("#app"), p = app.querySelector(".c-head p"); app.classList.add("from-card");
      if (p) p.addEventListener("click", () => p.classList.toggle("open"));
      $("#app").classList.remove("slide-in"); void $("#app").offsetWidth; $("#app").classList.add("slide-in");
    });
  });
  $("#viewer").addEventListener("click", (e) => { const a = e.target.closest("a[href]"); if (a && !a.target) { FROM_CARD = hashOf(a.getAttribute("href")); FROM_Y = scrollY; } });
  // Capture phase, so this runs before the site's general link handler (which would otherwise push the page's own
  // address again and leave Back going nowhere): the round back button returns to the card exactly like the browser's Back.
  document.addEventListener("click", (e) => {
    const a = e.target.closest("#app a.back");
    if (a && FROM_CARD && FROM_CARD === HASH()) { e.preventDefault(); e.stopPropagation(); history.back(); }
  }, true);
  function closeViewer(silent) {
    if ($("#viewer").hidden) return;
    $("#viewer").hidden = true; document.body.style.overflow = ""; $("#v-stage").classList.remove("zoom", "pair"); $("#viewer").classList.remove("focus"); ["#v-img", "#v-img2"].forEach((q) => { const e = $(q); e.removeAttribute("src"); e.classList.remove("wm"); e.dataset.id = ""; }); $("#v-aura").className = "v-aura";
    if (!silent && history.state && history.state.v) history.back();
  }
  window.addEventListener("popstate", () => { if (!$("#viewer").hidden && !(history.state && history.state.v)) closeViewer(true); });
  /* Watermark: anything saved from the card viewer carries "IANBADEER.COM" in the lower part of the card,
     centered, like COMC, while visitors see the clean card. The viewer's <img> holds the marked copy (so
     right-click / long-press "Save image" gets it) but hides it, and shows the clean copy as its background. */
  const MARKED = new Map();   // file id -> {plain, marked} object URLs (kept for this visit)
  // The mark itself, drawn on any size of card (also the quick small preview, so it shows with the card).
  function wmDraw(g, w, h) {
    // Centered, about 69% of the way down the card (Ian, 2026-11-25: moved up from 80% and about 2 pt smaller),
    // spanning ~56% of its width; see-through gray letters with a light edge so it reads on light and dark cards.
    const word = "IANBADEER.COM";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `800 100px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    const per = g.measureText(word).width / 100;
    const size = Math.max(14, Math.min((w * 0.565) / per, h * 0.08));
    g.font = `800 ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    const x = w / 2, y = h * 0.69;
    g.lineJoin = "round"; g.lineWidth = Math.max(1.5, size * 0.05);
    g.strokeStyle = "rgba(255,255,255,.42)"; g.strokeText(word, x, y);
    g.fillStyle = "rgba(60,60,60,.40)"; g.fillText(word, x, y);
  }
  function marked(id, rk, w = 1600) {
    const key = w === 1600 ? id : `${id}@${w}`;
    if (MARKED.has(key)) return MARKED.get(key);
    const p = new Promise((ok, no) => {
      const im = new Image(); im.crossOrigin = "anonymous";
      im.onload = () => {
        try {
          const cv = document.createElement("canvas"); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
          const g = cv.getContext("2d"); g.drawImage(im, 0, 0);
          // Small blob URLs (not huge data: URLs): phones redraw them without a blink.
          const plainP = new Promise((r) => cv.toBlob((b) => r(b && URL.createObjectURL(b)), "image/jpeg", 0.92));
          wmDraw(g, cv.width, cv.height);
          plainP.then((plain) => cv.toBlob((b) => (b && plain ? ok({ plain, marked: URL.createObjectURL(b) }) : no(new Error("no image"))), "image/jpeg", 0.9));
        } catch (e) { no(e); }
      };
      im.onerror = () => no(new Error("image failed"));
      im.src = img(id, rk, w);
    });
    p.catch(() => MARKED.delete(key));
    MARKED.set(key, p);
    return p;
  }
  // Both versions decoded and kept in memory, so swapping them in never blinks.
  const READY = new Map();
  const ready = (id, rk) => marked(id, rk).then((u) => u.keep ? u : Promise.all((u.keep = [u.plain, u.marked].map((s) => { const i = new Image(); i.src = s; return i; })).map((i) => i.decode().catch(() => {}))).then(() => (READY.set(id, u), u)));
  // Show a card in one step: the old card (and its aura, via `done`) stays until the new picture is decoded,
  // then picture and effects change together. The large clean/marked pair replaces the preview when it's ready.
  // The viewer image is sized to fill its space from the start: the quick small image shows at the size the sharp one
  // will have (it used to show at its own small size, then jump bigger when the sharp one arrived).
  function fitImg(el, w, h) {
    if (w && h) el.dataset.ar = w / h;
    const ar = +el.dataset.ar, st = $("#v-stage"); if (!ar || !st) return;
    if (st.classList.contains("zoom")) { el.style.width = el.style.height = ""; return; }
    const cs = getComputedStyle(st), pair = st.classList.contains("pair");
    let W = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (pair) W = (W - 24) / 2;
    if (W <= 0 || H <= 0) return;
    const k = Math.min(W / ar, H);
    el.style.height = Math.floor(k) + "px"; el.style.width = Math.floor(k * ar) + "px";
  }
  // Front and back side by side (wide screens): both images change together. Each side waits until the other is
  // ready too, so the old back never lingers next to the new front.
  function showGroup(need) {
    const g = { fns: [], fired: false, add(f) { if (this.fired) return requestAnimationFrame(f); this.fns.push(f); if (this.fns.length === need) this.fire(); },
      fire() { if (this.fired) return; this.fired = true; requestAnimationFrame(() => { this.fns.forEach((f) => f()); if (this.after) this.after(); }); } };
    setTimeout(() => g.fire(), 2500);   // safety net: never wait forever for a slow image
    return g;
  }
  function loadInto(el, c, id, rk, alt, done, group) {
    el.dataset.id = id; el.alt = alt;
    let big = false, open = !group, pend = null, told = false;
    const live = () => el.dataset.id === id && V.list[V.k] === c;
    const tell = () => { if (!told && done) { told = true; done(); } };
    // Every change to the image goes through the gate: straight away, or (side by side) when both sides are ready.
    const gate = (fn) => { if (open) return fn(); const first = !pend; pend = fn; if (first) group.add(() => { open = true; if (live()) pend(); }); };
    const showBig = (u) => gate(() => { big = true; el.style.setProperty("--plain", `url("${u.plain}")`); el.classList.add("wm"); el.src = u.marked; tell(); });
    if (READY.has(id)) { showBig(READY.get(id)); return; }
    // Site rule (Ian): one download per view. The marked copy (960px with data saver on, 1600px off) waits and
    // appears in one step with its watermark. No small preview.
    ready(id, rk).then((u) => { if (live()) requestAnimationFrame(() => { if (live()) showBig(u); }); })
      .catch(() => { if (live()) gate(() => { el.src = img(id, rk, 1600); tell(); }); });   // no mark possible: plain large image
  }
  // Get the next card ready while this one is looked at.
  const prefetch = () => { const n = V.list[V.k + 1]; if (!n || !n.id || n.photo) return;
    setTimeout(() => { if (!READY.has(n.id)) ready(n.id, n.rk).catch(() => {});
      if (n.backId && wide.matches && !READY.has(n.backId)) ready(n.backId, n.backRk).catch(() => {}); }, 600); };
  // "Save image": the marked image, named after the card.
  async function saveCard() {
    const c = V.list[V.k]; if (!c) return;
    const back = !isPair(c) && V.back && c.backId, id = back ? c.backId : c.id, rk = back ? c.backRk : c.rk;
    const b = $("#v-save"); b.dataset.tip = "Saving…";
    try {
      const u = (await marked(id, rk)).marked, a = document.createElement("a");
      a.href = u; a.download = (String(c.name || c.caption || "card").replace(/[\\/:*?"<>|#]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) + (back ? " (back)" : "")) + ".jpg";
      document.body.appendChild(a); a.click(); a.remove();
      b.dataset.tip = "Saved";
    } catch (e) { b.dataset.tip = "Couldn't save"; }
    setTimeout(() => delete b.dataset.tip, 1600);
  }
  const isPair = (c) => wide.matches && !!c.backId && !V.zoom;
  function showCard() {
    const c = V.list[V.k]; if (!c) return;
    // The address shows the open card (its card link), so a refresh reopens it instead of closing the viewer.
    if (!c.photo && !$("#viewer").hidden && CARDS.includes(c)) { const u = toURL("#/card/" + cid(c)); if (new URL(u, location.href).pathname !== location.pathname) history.replaceState(history.state, "", u); }
    if (typeof pzReset === "function" && PZ) pzReset();
    $("#v-copy").hidden = !!c.photo;
    { const vp = $("#v-pick"), on = isPicked(c); vp.hidden = !canPick(c); vp.classList.toggle("on", on); vp.setAttribute("aria-pressed", on); vp.setAttribute("aria-label", on ? "Remove from my picks" : "Add to my picks"); vp.dataset.tip = on ? "In my picks" : "Add to my picks"; }
    if (c.photo) {   // a photo with a player: caption instead of card details
      const stage = $("#v-stage"); stage.classList.remove("pair"); stage.classList.toggle("zoom", V.zoom && wide.matches);
      loadInto($("#v-img"), c, c.id, c.rk, c.caption, () => aura(c)); $("#v-img2").hidden = true;
      $("#v-title").innerHTML = `${esc(c.short)}${c.caption !== c.short ? `<small>${esc(c.caption)}</small>` : ""}`;
      $("#v-have").hidden = true; $("#v-more").innerHTML = ""; showBackText(null);
      $("#v-flip").hidden = true;
      $("#v-meta").innerHTML = `<span>${c.ref ? "Reference image" : "With the players"}</span><span>·</span><span>${V.k + 1} of ${fmt(V.list.length)}</span>`;
      navState();
      return;
    }
    const pair = isPair(c), stage = $("#v-stage"), im = $("#v-img"), im2 = $("#v-img2");
    const back = !pair && V.back;
    const id = back ? c.backId : c.id, rk = back ? c.backRk : c.rk;
    const g = pair ? showGroup(2) : null;
    // A back slot that was hidden (last card had no back) may still hold an old image: keep it invisible until both are ready.
    if (g && (im2.hidden || !im2.getAttribute("src"))) { im2.style.visibility = "hidden"; g.after = () => (im2.style.visibility = ""); }
    else im2.style.visibility = "";
    loadInto(im, c, id, rk, c.name + (back ? " (back)" : ""), () => aura(c), g);
    im2.hidden = !pair;
    if (pair) loadInto(im2, c, c.backId, c.backRk, c.name + " (back)", null, g);
    stage.classList.toggle("pair", pair);
    stage.classList.toggle("zoom", V.zoom && wide.matches);
    [im, im2].forEach((e) => e.dataset.id && e.getAttribute("src") && fitImg(e));
    $("#v-title").innerHTML = `${esc(c.title)}<small>${esc(c.sub || "")}${c.par ? " · " + esc(c.par) : ""}</small>`;
    $("#v-flip").hidden = !c.backId || pair; $("#v-flip").textContent = V.back ? "Show front" : "Show back";
    delete $("#v-save").dataset.tip;
    const sec = SECTIONS[c.si];
    // Want List cards get a button that starts an email to me with the card already named.
    $("#v-have").hidden = !(sec.kind === "want" && (DATA.site.contact || {}).code);
    if (!$("#v-have").hidden) $("#v-have").innerHTML = contactHTML("I have this card", "I have a card from your Want List: " + c.name,
      `Hi Ian,\n\nI have this card from your Want List:\n${c.name}\n${absURL("#/card/" + cid(c))}\n\n`, c.name);
        prefetch();
    showBackText(c);
    const setKey = (x) => x.sub.replace(/\s+#[^#]+$/, ""), same = (f) => CARDS.filter((x) => x !== c && f(x));
    const bySet = c.sub ? same((x) => x.sub && setKey(x) === setKey(c)) : [], byPlayer = c.title ? same((x) => plainTitle(x) === plainTitle(c)) : [];
    $("#v-more").innerHTML = (bySet.length ? `<button type="button" class="btn" data-more="set">More from ${esc(setKey(c))} (${fmt(bySet.length)} scan${bySet.length === 1 ? "" : "s"})</button>` : "")
      + (byPlayer.length && byPlayer.length < CARDS.length ? `<button type="button" class="btn" data-more="player">More of ${esc(plainTitle(c))} (${fmt(byPlayer.length)} scan${byPlayer.length === 1 ? "" : "s"})</button>` : "");
    // More of this player: oldest to newest (Ian), with this card in its place; the viewer moves on to the next one.
    V.more = { set: [c, ...bySet], player: sortList([c, ...byPlayer], "old") }; V.moreFrom = c;
    // The TCDb want list loads only when a card has a rainbow (it's about 1 MB); the viewer redraws once it arrives.
    if (!TW && rainbowKey(c)) tcdbWants().then(() => { if (V.list[V.k] === c) showCard(); });
    const rb = rainbowOf(c);
    const lt = lettersOf(c);
    if (lt && lt.count >= 1 && (lt.word || lt.count > 1)) $("#v-more").insertAdjacentHTML("afterbegin", `<a class="btn rb-btn" href="#/letters/${encodeURIComponent(cid(c))}">🔤 View letters (${lt.count} of ${lt.slots.length})</a>`);
    const st = setOf(c);
    if (st.length) $("#v-more").insertAdjacentHTML("afterbegin", `<a class="btn rb-btn" href="#/set/${encodeURIComponent(cid(c))}">📚 View set (${new Set(st.map((x) => norm(x.title))).size} players)</a>`);
    // With TCDb want list cards: "View rainbow (2 of 7)", and a rainbow of one scan plus cards I need counts too.
    // Owned = scanned + TCDb collection; "(5 of 8)" when TCDb want list cards are still needed.
    const rbHave = !isWant(c) && rb.length ? rainbowHave(c, rb) : [], rbNeed = !isWant(c) && rb.length ? rainbowNeeds(c, rb, rbHave).length : 0;
    const rbOwn = rb.length + rbHave.length;
    if (INS[c.id]) { const v = INS[c.id]; $("#v-more").insertAdjacentHTML("afterbegin", `<blockquote class="ins-verse"><b>Inscribed: ${esc(v.ref)}</b> ${esc(v.text)} <small>${esc(v.translation || "BSB")}, public domain</small></blockquote>`); }
    if (rbOwn > 1 || (rb.length && rbNeed)) $("#v-more").insertAdjacentHTML("afterbegin", `<a class="btn rb-btn" href="#/rainbow/${encodeURIComponent(cid(c))}">🌈 View rainbow (${rbNeed ? `${rbOwn} of ${rbOwn + rbNeed}` : rbOwn})</a>`);
    $("#v-meta").innerHTML = `${badges(c)}<span>${V.random ? "Random card" : `${V.k + 1} of ${fmt(V.list.length)}`}</span><span>·</span><span style="font-family:var(--f-m)">${esc(c.name)}</span>`;
    navState();
  }
  /* Card back text: transcriptions of custom card backs (data/card-text.json, keyed by Drive file ID),
     readable under "Read the back" and linked to the image for screen readers. Loaded the first time it's needed. */
  let BACKTEXT = null;
  const backText = () => BACKTEXT || (BACKTEXT = fetch("data/card-text.json").then((r) => (r.ok ? r.json() : {})).then((d) => d.cards || {}).catch(() => ({})));
  function textHTML(t) {
    const out = [];
    for (const block of String(t || "").split(/\n\s*\n/)) {
      const lines = block.split("\n").map((x) => x.trim()).filter(Boolean); if (!lines.length) continue;
      if (lines.every((l) => l.includes(" | "))) {
        const rows = lines.map((l) => l.split(" | ").map((x) => x.trim()));
        out.push(`<div class="vt-tbl"><table><thead><tr>${rows[0].map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      } else if (lines[0].startsWith("## ")) {
        out.push(`<h3>${esc(lines[0].slice(3))}</h3>` + (lines.length > 1 ? `<p>${lines.slice(1).map(esc).join("<br>")}</p>` : ""));
      } else out.push(`<p>${lines.map(esc).join("<br>")}</p>`);
    }
    return out.join("");
  }
  function showBackText(c) {
    // Only for card backs: the text is keyed to the back scan, and the button shows only while the back is on screen
    // (flipped to the back on a phone, or front and back side by side on a wide screen).
    const btn = $("#v-read"), box = $("#v-text");
    btn.hidden = true; box.hidden = true; box.innerHTML = ""; btn.setAttribute("aria-expanded", "false");
    ["#v-img", "#v-img2"].forEach((q) => $(q).removeAttribute("aria-describedby"));
    if (!c || c.photo || !c.backId || !c.tags.has("custom")) return;   // customs only: Ian's own writing
    const pair = isPair(c); if (!pair && !V.back) return;
    backText().then((all) => {
      if (V.list[V.k] !== c || (!isPair(c) && !V.back)) return;
      const e = all[c.backId]; if (!e || !e.text) return;
      box.innerHTML = `<div class="vt-in"><h2>Card Back</h2>${textHTML(e.text)}<button type="button" class="btn vt-close">Close</button></div>`;
      btn.hidden = false; $(pair ? "#v-img2" : "#v-img").setAttribute("aria-describedby", "v-text");
    });
  }
  $("#v-read").addEventListener("click", () => { const box = $("#v-text"), open = box.hidden; box.hidden = !open; $("#v-read").setAttribute("aria-expanded", String(open)); if (open) box.scrollTop = 0; });
  $("#v-text").addEventListener("click", (e) => { if (e.target.closest(".vt-close")) { $("#v-text").hidden = true; $("#v-read").setAttribute("aria-expanded", "false"); } });
  const step = (d) => { const n = V.k + d; if (n >= 0 && n < V.list.length) { V.k = n; V.back = false; V.zoom = false; showCard(); } };
  $("#v-prev").onclick = () => step(-1); $("#v-next").onclick = () => step(1);
  $("#v-close").onclick = $("#v-back").onclick = () => closeViewer();
  // Top bar (always shown; the main way around on phones): back, "3 of 24", and previous/next.
  function navState() {
    const st = history.state; if (st && st.v && VIEWS.has(st.t)) VIEWS.set(st.t, { list: V.list, k: V.k, random: V.random });
    const first = V.k <= 0, last = V.k >= V.list.length - 1;
    $("#v-prev").style.visibility = first ? "hidden" : "visible"; $("#v-next").style.visibility = last ? "hidden" : "visible";
    const cur = V.list[V.k] || {};
    $("#v-name").textContent = cur.title || cur.short || ""; $("#v-bio").hidden = true;
    // A player with a bio page on the site: his name links to it (lists load quietly the first time).
    if (!cur.photo && cur.name) loadCheckQuiet().then(() => {
      if (V.list[V.k] !== cur || $("#viewer").hidden) return;
      const p = bioFor(cur); if (!p) return;
      $("#v-name").innerHTML = `<a href="#/player/${esc(p.slug)}">${esc(cur.title || p.name)}</a>`; $("#v-bio").hidden = false;
    }).catch(() => {});
    $("#viewer").classList.toggle("focus", V.zoom && !wide.matches);
    $("#v-pos").textContent = V.random ? "Random card" : `${V.k + 1} of ${fmt(V.list.length)}`;
  }
  // Keep exploring inside the viewer: swap in the cards from the same set, or of the same player.
  $("#v-more").addEventListener("click", (e) => {
    const b = e.target.closest("[data-more]"); if (!b || !V.more) return;
    const list = V.more[b.dataset.more]; if (!list || list.length < 2) return;
    V.list = list; V.k = (list.indexOf(V.moreFrom) + 1) % list.length; V.back = false; V.zoom = false; V.random = false; showCard();
  });
  $("#v-save").onclick = saveCard;
  $("#v-flip").onclick = () => { V.back = !V.back; V.zoom = false; showCard(); };
  // Click an image: on desktop, zoom into that side (click again to go back);
  // on a phone, the page around the card hides so the whole card fills the screen (tap again to bring it back).
  function imageClick(side) {
    if (PZ.s > 1.02 || PZ.moved) { PZ.moved = false; return; }   // a tap after pinching/panning doesn't toggle
    const c = V.list[V.k];
    if (V.zoom) V.zoom = false;
    else { V.zoom = true; if (c.backId) V.back = side === "back"; }
    showCard();
  }
  $("#v-img").onclick = () => imageClick(isPair(V.list[V.k]) ? "front" : V.back ? "back" : "front");
  $("#v-img2").onclick = () => imageClick("back");
  wide.addEventListener("change", () => { if (!$("#viewer").hidden) { V.zoom = false; showCard(); } });
  $("#v-copy").onclick = async () => {
    const c = V.list[V.k], url = absURL("#/card/" + cid(c));
    try { await navigator.clipboard.writeText(url); $("#v-copy").dataset.tip = "Link copied"; }
    catch { $("#v-copy").dataset.tip = "Copy failed"; }
    setTimeout(() => delete $("#v-copy").dataset.tip, 1600);
  };
  document.addEventListener("keydown", (e) => {
    if ($("#viewer").hidden) return;
    if (e.key !== "Escape" && e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;   // typing in the search box: arrows and F are text
    if (e.key === "Escape") closeViewer(); else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1);
    else if (e.key.toLowerCase() === "f" && !$("#v-flip").hidden) $("#v-flip").click();
  });
  let tx = null;
  $("#v-stage").addEventListener("touchstart", (e) => (tx = e.touches.length === 1 && PZ.s <= 1.02 ? e.touches[0].clientX : null), { passive: true });
  $("#v-stage").addEventListener("touchend", (e) => { if (tx == null || PZ.s > 1.02 || PZ.pinched) { tx = null; PZ.pinched = false; return; } const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); tx = null; });
  // Pinch to zoom on phones (great for decas and other big cards): two fingers zoom in up to 5x around the pinch,
  // one finger then moves around the card; pinch back out (or change cards) to reset. The scan itself isn't changed.
  var PZ = { s: 1, x: 0, y: 0, el: null, pts: new Map(), start: null, moved: false, pinched: false };
  const pzApply = () => { if (!PZ.el) return; PZ.el.style.transform = PZ.s > 1.02 ? `translate(${PZ.x}px, ${PZ.y}px) scale(${PZ.s})` : "";
    $("#v-stage").classList.toggle("pinched", PZ.s > 1.02); };
  function pzReset() { PZ.s = 1; PZ.x = PZ.y = 0; PZ.start = null; PZ.pts.clear(); if (PZ.el) PZ.el.style.transform = ""; PZ.el = null; $("#v-stage").classList.remove("pinched"); }
  const stg = $("#v-stage");
  stg.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    const im = e.target.closest("#v-img, #v-img2"); if (!im && !PZ.el) return;
    if (im && PZ.el && im !== PZ.el) pzReset();
    if (im) PZ.el = im;
    PZ.pts.set(e.pointerId, [e.clientX, e.clientY]); PZ.start = null;
  });
  stg.addEventListener("pointermove", (e) => {
    if (!PZ.pts.has(e.pointerId) || !PZ.el) return;
    const prev = PZ.pts.get(e.pointerId); PZ.pts.set(e.pointerId, [e.clientX, e.clientY]);
    const P = [...PZ.pts.values()];
    if (P.length >= 2) {
      const d = Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]), mx = (P[0][0] + P[1][0]) / 2, my = (P[0][1] + P[1][1]) / 2;
      if (!PZ.start) { PZ.start = { d, s: PZ.s, x: PZ.x, y: PZ.y, mx, my }; PZ.pinched = true; return; }
      const r = PZ.el.getBoundingClientRect(), cx = r.left + r.width / 2 - PZ.x, cy = r.top + r.height / 2 - PZ.y;   // untransformed centre
      const s = Math.min(5, Math.max(1, PZ.start.s * d / PZ.start.d)), k = s / PZ.start.s;
      // keep the point between the fingers under the fingers
      PZ.x = mx - cx - (PZ.start.mx - cx - PZ.start.x) * k; PZ.y = my - cy - (PZ.start.my - cy - PZ.start.y) * k; PZ.s = s;
      if (s <= 1.02) { PZ.x = PZ.y = 0; }
      pzApply(); PZ.moved = true;
    } else if (PZ.s > 1.02) {
      PZ.x += e.clientX - prev[0]; PZ.y += e.clientY - prev[1]; pzApply();
      if (Math.abs(e.clientX - prev[0]) + Math.abs(e.clientY - prev[1]) > 2) PZ.moved = true;
    }
  });
  const pzUp = (e) => { PZ.pts.delete(e.pointerId); if (PZ.pts.size < 2) PZ.start = null; if (PZ.s <= 1.02 && !PZ.pts.size) { const el = PZ.el; pzReset(); PZ.el = el; } };
  stg.addEventListener("pointerup", pzUp); stg.addEventListener("pointercancel", pzUp);
  $("#viewer").addEventListener("click", (e) => { if (e.target.id === "v-stage" || e.target.id === "viewer") closeViewer(); });

  /* ---------- Card auras: effects around special cards in the viewer, never on the scan itself ---------- */
  // 1/1: gold glow, light rays and sparkles. Numbered /25 or lower: a soft pulsing glow. Autographs: a faint ink-blue
  // glow. Refractors, Prizms, chrome and foil: a rainbow halo circling the card's edge. The rarest one wins.
  const HOLO = /\b(refractors?|prizms?|chrome|foil|holo(?:foil|graphic)?|x-?fractors?|superfractors?|diffractors?|shimmer|mojo|cracked ice|mirror|atomic|spectrum|sapphire|optic|finest|wave|rainbow|galactic|lava|hyper|disco|scope)\b/i;
  // Dirt relics (the Dirt Relics group, "Dirt"/"(Dirty" in the name, or listed in config "dirtRelics" when the name has
  // no room): a dusty brown haze with kicked-up specks. Same card filed in another collection too (e.g. Alex Gordon) gets it as well.
  let DIRT;
  const isDirt = (c) => {
    DIRT ||= new Set([...CARDS.filter((x) => SECTIONS[x.si]?.groups[x.gi]?.slug === "dirt").map((x) => x.name), ...(DATA.site.dirtRelics || [])]);
    return DIRT.has(c.name) || /\bdirt\b|\(dirty\b/i.test(c.name);
  };
  // Cracked Ice look: named Cracked Ice, or Crystal Atomic / Topps Chrome Atomic (not Score Atomic).
  const ICE = /cracked ice|crystal atomic|topps chrome\b.*\batomic/i;
  // Colored refractors: the halo takes the parallel's color ("Orange Refractor" glows orange); plain ones keep the rainbow.
  const HC = "gold|silver|black|red|blue|green|orange|purple|pink|platinum|bronze|copper|emerald|ruby|sapphire|white|yellow|aqua|teal|magenta", HW = "refractors?|prizms?|foil|x-?fractors?|diffractors?|mojo|shimmer|wave|chrome";
  const holoColor = (n) => { const m = n.match(new RegExp("\\b(" + HC + ")\\b[\\s\\-–]*(?:(?:" + HC + "|wave)[\\s\\-–]*)*(?:" + HW + ")\\b|\\b(?:" + HW + ")\\b[\\s\\-–]*(" + HC + ")\\b", "i")); return m ? (m[1] || m[2]).toLowerCase() : ""; };
  const auraTier = (c) => !c || c.photo ? "" : c.one ? "one" : c.serial && c.serial <= 25 ? "low" : isDirt(c) ? "dirt" : ICE.test(c.name) ? "ice" : c.tags.has("auto") ? "auto" : HOLO.test(c.name.replace(/\b(topps|bowman|stadium club)\s+chrome\b/gi, "")) ? "holo" : "";
  function placeAura() {
    const a = $("#v-aura"), im = $("#v-img"), st = $("#v-stage");
    if (!a.className.match(/\bt-|has-ice/) || st.classList.contains("zoom") || !im.offsetWidth) { a.hidden = true; return; }
    a.hidden = false;
    // Dual view (front and back side by side): the aura wraps both cards, not just the front.
    const im2 = $("#v-img2"), both = !im2.hidden && im2.offsetWidth ? [im, im2] : [im];
    const L = Math.min(...both.map((e) => e.offsetLeft)), T = Math.min(...both.map((e) => e.offsetTop));
    const R = Math.max(...both.map((e) => e.offsetLeft + e.offsetWidth)), B = Math.max(...both.map((e) => e.offsetTop + e.offsetHeight));
    const w = R - L, h = B - T;
    Object.assign(a.style, { left: L + "px", top: T + "px", width: w + "px", height: h + "px" });
    if (a.classList.contains("t-dirt")) dirt(a, w, h);
    // Between the two cards (dual view), the shards fill the gap instead of showing the dark stage.
    let gap = null;
    if (both.length === 2) { const g0 = Math.min(im.offsetLeft + im.offsetWidth, im2.offsetLeft + im2.offsetWidth) - L, g1 = Math.max(im.offsetLeft, im2.offsetLeft) - L; if (g1 > g0) gap = [g0, g1]; }
    if (a.classList.contains("has-ice")) ice(a, w, h, gap);
    // The gap gets the card's own effect color (CSS .v-gap), so no dark stripe shows between the front and back.
    let gapEl = a.querySelector(":scope > .v-gap");
    if (!gapEl) { gapEl = document.createElement("div"); gapEl.className = "v-gap"; a.prepend(gapEl); }
    a.classList.toggle("dual", !!gap);
    if (gap) Object.assign(gapEl.style, { left: gap[0] + "px", width: gap[1] - gap[0] + "px", top: "0px", height: h + "px" });
  }
  // Dirt: crumbly clumps and fine powder drawn on a canvas around the card (behind it; the scan stays clean).
  // Seeded by the card, so the same card always gets the same pile.
  function dirt(a, w, h) {
    let cv = a.querySelector("canvas.v-dirt");
    const key = a.dataset.seed + "|" + w + "x" + h;
    if (cv && cv.dataset.key === key) return;
    if (!cv) { cv = document.createElement("canvas"); cv.className = "v-dirt"; a.append(cv); }
    cv.dataset.key = key;
    const m = Math.round(Math.min(w, h) * 0.22), W = w + 2 * m, H = h + 2 * m, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; Object.assign(cv.style, { left: -m + "px", top: -m + "px", width: W + "px", height: H + "px" });
    const g = cv.getContext("2d"); g.scale(dpr, dpr);
    let sd = [...String(a.dataset.seed)].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 7) || 1;
    const R = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
    // A point outside the card, mostly close to its edge, with more at the bottom (a little pile).
    const spot = (spread) => {
      for (;;) {
        const side = R(), d = Math.pow(R(), 1.8) * m * spread, t = R();
        let x, y;
        if (side < 0.4) { x = m + t * w; y = m + h - 4 + d; }
        else if (side < 0.6) { x = m + t * w; y = m + 4 - d; }
        else if (side < 0.8) { x = m + 4 - d; y = m + t * h; }
        else { x = m + w - 4 + d; y = m + t * h; }
        if (x > 0 && y > 0 && x < W && y < H) return [x, y];
      }
    };
    const browns = [[78, 48, 26], [98, 62, 34], [120, 80, 44], [64, 38, 20], [138, 94, 54]];
    // Fine powder first, then crumbs, then clumps on top.
    for (let i = 0; i < 6000; i++) {
      const [x, y] = spot(1), c = browns[(R() * browns.length) | 0];
      g.fillStyle = `rgba(${c},${0.25 + R() * 0.5})`; g.beginPath(); g.arc(x, y, 0.4 + R() * 1.3, 0, 7); g.fill();
    }
    const chunk = (x, y, r) => {
      const n = 6 + ((R() * 6) | 0), pts = [];
      for (let k = 0; k < n; k++) { const an = (k / n) * 6.283 + R() * 0.5, rr = r * (0.6 + R() * 0.55); pts.push([x + Math.cos(an) * rr, y + Math.sin(an) * rr * (0.75 + R() * 0.3)]); }
      const c = browns[(R() * browns.length) | 0];
      const gr = g.createLinearGradient(x - r, y - r, x + r, y + r);
      gr.addColorStop(0, `rgb(${c.map((v) => Math.min(255, v + 38))})`); gr.addColorStop(0.55, `rgb(${c})`); gr.addColorStop(1, `rgb(${c.map((v) => v * 0.55)})`);
      g.fillStyle = gr; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fill();
      if (r > 3) { g.strokeStyle = "rgba(160,115,70,.35)"; g.lineWidth = 0.8; g.stroke(); }
    };
    const sc = Math.min(w, h) / 400;
    for (let i = 0; i < 900; i++) { const [x, y] = spot(0.9); chunk(x, y, (1 + R() * 2.5) * Math.max(0.7, sc)); }
    for (let i = 0; i < 160; i++) { const [x, y] = spot(0.6); chunk(x, y, (3 + R() * 7) * Math.max(0.7, sc)); }
    for (let i = 0; i < 26; i++) { const [x, y] = spot(0.4); chunk(x, y, (8 + R() * 9) * Math.max(0.7, sc)); }
  }
  // One iridescent glass shard (pearly pastel facets with a bright edge). Shared by the card auras and the Cracked Ice wallpaper.
  const PEARL = [[190, 245, 255], [205, 190, 255], [255, 205, 235], [190, 255, 225], [235, 250, 255], [175, 215, 255], [255, 235, 205]];
  function paintShard(g, R, x, y, r) {
    const n = 3 + ((R() * 2) | 0), rot = R() * 6.283, pts = [];
    for (let k = 0; k < n; k++) { const an = rot + (k / n) * 6.283 + (R() - 0.5) * 0.9, rr = r * (0.35 + R() * 0.75); pts.push([x + Math.cos(an) * rr, y + Math.sin(an) * rr]); }
    const c1 = PEARL[(R() * PEARL.length) | 0], c2 = PEARL[(R() * PEARL.length) | 0];
    const gr = g.createLinearGradient(x - r, y - r, x + r, y + r);
    gr.addColorStop(0, `rgba(${c1},${0.8 + R() * 0.2})`); gr.addColorStop(0.6, `rgba(${c2},${0.7 + R() * 0.25})`); gr.addColorStop(1, `rgba(${c1},0.45)`);
    g.fillStyle = gr; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 0.6; g.stroke();
  }
  // Cracked Ice: iridescent glass shards scattered around the card (drawn in app.js, like the dirt), seeded by the card.
  // Pearly pastel facets with a bright edge; more of them near the card, fewer farther out.
  // gap (dual view): [x0, x1] across the middle of the aura, between the front and back, filled with the same shards.
  function ice(a, w, h, gap) {
    let cv = a.querySelector("canvas.v-ice");
    const key = a.dataset.seed + "|" + w + "x" + h + "|" + (gap ? gap.join(",") : "");
    if (cv && cv.dataset.key === key) return;
    if (!cv) { cv = document.createElement("canvas"); cv.className = "v-ice"; a.append(cv); }
    cv.dataset.key = key;
    const m = Math.round(Math.min(w, h) * 0.2), W = w + 2 * m, H = h + 2 * m, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; Object.assign(cv.style, { left: -m + "px", top: -m + "px", width: W + "px", height: H + "px" });
    const g = cv.getContext("2d"); g.scale(dpr, dpr);
    let sd = [...String(a.dataset.seed + "|ice")].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 7) || 1;
    const R = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
    // A point just outside the card's edge; the farther out, the rarer (power curve).
    const spot = (spread) => {
      for (;;) {
        const side = R(), d = Math.pow(R(), 1.6) * m * spread, t = R();
        let x, y;
        if (side < 0.25) { x = m + t * w; y = m + h + d - 6; }
        else if (side < 0.5) { x = m + t * w; y = m + 6 - d; }
        else if (side < 0.75) { x = m + 6 - d; y = m + t * h; }
        else { x = m + w + d - 6; y = m + t * h; }
        if (x > 0 && y > 0 && x < W && y < H) return [x, y];
      }
    };
    const sc = Math.max(0.7, Math.min(w, h) / 400);
    const shard = (x, y, r) => paintShard(g, R, x, y, r);
    for (let i = 0; i < 700; i++) { const [x, y] = spot(1); shard(x, y, (1.2 + R() * 2.6) * sc); }
    for (let i = 0; i < 200; i++) { const [x, y] = spot(0.8); shard(x, y, (3.5 + R() * 4.5) * sc); }
    for (let i = 0; i < 36; i++) { const [x, y] = spot(0.5); shard(x, y, (8 + R() * 7) * sc); }
    if (gap && gap[1] > gap[0]) {
      const n = Math.round(((gap[1] - gap[0]) * h) / 1500);
      for (let i = 0; i < n; i++) shard(m + gap[0] + R() * (gap[1] - gap[0]), m + R() * h, (1.2 + R() * 3.2) * sc);
      for (let i = 0; i < Math.round(n / 12); i++) shard(m + gap[0] + R() * (gap[1] - gap[0]), m + R() * h, (4 + R() * 5) * sc);
    }
  }
  function aura(c) {
    const a = $("#v-aura"), front = !(V.back && !isPair(c));
    a.className = "v-aura" + (front && auraTier(c) ? " t-" + auraTier(c) + (auraTier(c) === "holo" && holoColor(c.name.replace(/\b(topps|bowman|stadium club)\s+chrome\b/gi, "")) ? " hc-" + holoColor(c.name.replace(/\b(topps|bowman|stadium club)\s+chrome\b/gi, "")) : "") : "") + (front && c && ICE.test(c.name) ? " has-ice" : "");
    a.dataset.seed = c ? c.id : "";
    requestAnimationFrame(placeAura);
  }
  // Keep the aura on the front card: it moves when either image loads or changes size (e.g. the back arriving).
  ["#v-img", "#v-img2"].forEach((q) => $(q).addEventListener("load", (e) => { fitImg(e.target, e.target.naturalWidth, e.target.naturalHeight); requestAnimationFrame(placeAura); }));
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!$("#viewer").hidden) placeAura(); }); ro.observe($("#v-img")); ro.observe($("#v-img2")); ro.observe($("#v-stage"));
    new ResizeObserver(() => { if (!$("#viewer").hidden) { fitImg($("#v-img")); if (!$("#v-img2").hidden) fitImg($("#v-img2")); } }).observe($("#v-stage")); }
  window.addEventListener("resize", () => { if (!$("#viewer").hidden) placeAura(); });

  /* ---------- Random card: the dice in the header ---------- */
  // On a collection page it picks from that page's cards (with any filters on); anywhere else, from every card.
  let lastRandom = -1;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  function randomCard() {
    const here = /^(c\/|customs$|all$|search$)/.test(state.where || "") && state.list.length ? state.list : CARDS;
    const pool = here;
    if (!pool.length) return null;
    let c;
    for (let n = 0; n < 6; n++) { c = pool[Math.floor(Math.random() * pool.length)]; if (c.i !== lastRandom || pool.length === 1) break; }
    lastRandom = c.i; return c;
  }
  function roll(el) { if (!el || calm.matches) return; el.classList.remove("roll"); void el.offsetWidth; el.classList.add("roll"); }
  $("#v-pick").addEventListener("click", () => { const c = V.list[V.k]; if (c && togglePick(c)) showCard(); });
  pickCount();
  let vSwap = false;
  // The dice sits in the site bar, which stays above the card viewer, so it never moves. With a card open it deals another.
  $("#dice").addEventListener("click", () => {
    if (!CARDS_READY) return void loadCards().then(() => $("#dice").click());
    const c = randomCard(); if (!c) return;
    roll($("#mb-dice")); roll($("#dice"));
    if (!$("#viewer").hidden) {
      // Smooth swap: fade the card out, get the next one fully decoded (both sides when shown side by side), switch while
      // it's invisible, then fade in. No half-loaded preview, no flip, no flash.
      if (vSwap) return; vSwap = true;
      const st = $("#v-stage"), wait = [ready(c.id, c.rk)];
      if (wide.matches && c.backId) wait.push(ready(c.backId, c.backRk));
      st.classList.add("swap");
      Promise.all([Promise.race([Promise.all(wait.map((p) => p.catch(() => {}))), new Promise((r) => setTimeout(r, 1500))]), new Promise((r) => setTimeout(r, calm.matches ? 0 : 150))]).then(() => {
        V.list = [c]; V.k = 0; V.back = false; V.zoom = false; V.random = true; showCard();
        requestAnimationFrame(() => requestAnimationFrame(() => { st.classList.remove("swap"); vSwap = false; }));
      });
      return;
    }
    setTimeout(() => openViewer(0, [c], true), calm.matches ? 0 : 260);
  });

  /* ---------- Boot ---------- */
  // The live Gordon and Dye numbers from the Inventory Stats master (published by the robot) load alongside the cards.
  const statsReady = fetch("data/lists/inventory-stats.json").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => (INV = (d && d.tables) || {}));
  // Per-player card counts from the Husker Rankings tabs of Inventory Stats (Ian, 2026-12-05): the "My cards" tab on player pages.
  const rankReady = fetch("data/lists/inventory-rankings.json").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => (RANK = (d && d.players) || {}));
  if (window.CATALOG) Promise.all([statsReady, rankReady]).then(() => load(window.CATALOG));
  else Promise.all([fetch("data/site.json").then((r) => r.json()), statsReady, rankReady]).then(([site]) => load(site))
    .catch((err) => { console.error(err); $("#app").innerHTML = `<p class="empty">The card list didn't load. Refresh the page to try again.</p>`; });
})();
