/* Highlight Theater (#/theater, #/theater/<slug>): exhibit pages and a full-screen split-screen player where YouTube
   highlights play beside the cards that remember them. Loaded by assets/app.js only when a theater page is visited, with
   data/theater.json (the exhibits, edited by hand) and data/theater-built.json (card and bio index, scripts/build_theater.py).
   The YouTube IFrame API loads only when the theater opens. Card pictures: thumbnails carry the CSS IANBADEER.COM mark like every
   grid card; the big card on the stage is the viewer's watermarked copy (app.js marked()), shown in one step. Scans are never changed.
   Everything this file starts (timers, listeners, the YouTube player) is stopped in closeTheater() / unmount(). */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  let API, DATA, BUILT, ROOT = null, PAGE_OFF = [];
  const esc = (s) => API.esc(s == null ? "" : s);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); return () => el.removeEventListener(ev, fn, opt); };

  /* ---------- Cards ---------- */
  // A card from its Drive id: the live card list when the site already has it, else the theater's own small index.
  function cardOf(ref) {
    const r = typeof ref === "string" ? { id: ref } : ref || {};
    const live = API.card(r.id), b = BUILT.cards[r.id];
    if (!live && !b) return { id: r.id, missing: true, title: "Scan Coming Soon", sub: "", tags: new Set(), note: r.note || "", provenance: r.provenance || "", condition: r.condition || "" };
    const name = live ? live.name : b[1], p = live || API.parse(name);
    return { id: r.id, rk: live ? live.rk : b[0], backId: live ? live.backId : b[2], backRk: live ? live.backRk : b[3], name,
      title: p.title, sub: p.sub, par: p.par, grade: p.grade, serial: p.serial, one: p.one, tags: p.tags,
      note: r.note || "", provenance: r.provenance || "", condition: r.condition || "" };
  }
  // Notes written on the exhibit's era list also follow the card into the theater.
  function notesFor(P) { const m = new Map(); P.eras.forEach((e) => (e.cards || []).forEach((c) => m.set(c.id, c))); return m; }
  const chips = (c) => {
    if (c.missing) return `<span class="th-chip mu">Image Not Added Yet</span>`;
    const out = [`<span class="th-chip">${c.backId ? "Front + Back" : "Front Only"}</span>`];
    if (c.condition || c.grade) out.push(`<span class="th-chip">${esc(c.condition || c.grade)}</span>`);
    if (c.one) out.push(`<span class="th-chip hot">1 of 1</span>`); else if (c.serial) out.push(`<span class="th-chip">/${c.serial}</span>`);
    if (c.tags.has("auto")) out.push(`<span class="th-chip au">Auto</span>`);
    if (c.tags.has("relic")) out.push(`<span class="th-chip">Relic</span>`);
    if (c.tags.has("manu")) out.push(`<span class="th-chip">Patch</span>`);
    return out.join("");
  };
  // A small picture with the site's CSS watermark. Fixed 5:7 box (no layout shift), lazy below the fold.
  const thumb = (c, eager) => c.missing ? `<div class="th-thumb none"><span>Scan Coming Soon</span></div>`
    : `<div class="th-thumb"><img src="${esc(API.img(c.id, c.rk, 400))}" alt="${esc(c.name)}" width="400" height="560" decoding="async"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}></div>`;

  /* ---------- Pages ---------- */
  function mount(el, o) {
    unmount();
    API = o.api; DATA = o.data; BUILT = o.built || { cards: {}, bios: {} }; ROOT = el;
    // Pictures fade in once loaded (load doesn't bubble: listen in the capture phase).
    PAGE_OFF.push(on(el, "load", (e) => { if (e.target.tagName === "IMG") e.target.classList.add("ok"); }, true));
    PAGE_OFF.push(on(el, "click", onPageClick));
    // Warm the YouTube connection when a play button is about to be used (hover / focus / touch).
    const warm = (e) => { if (e.target.closest && e.target.closest("[data-launch]")) preconnect(); };
    ["pointerover", "focusin", "touchstart"].forEach((ev) => PAGE_OFF.push(on(el, ev, warm, { passive: true })));
    const P = o.slug && DATA.players.find((p) => p.slug === o.slug);
    if (o.slug && !P) return void (el.innerHTML = `<div class="wrap th"><a class="back" href="#/theater">← Highlight Theater</a><p class="empty">There's no exhibit at this address.</p></div>`);
    P ? exhibit(P) : lobby();
    if (P && o.moment && (P.moments || []).some((m) => m.id === o.moment)) openTheater(P.slug, { moment: o.moment, from: null });
  }
  function unmount() {
    closeTheater(true);
    PAGE_OFF.forEach((f) => f()); PAGE_OFF = [];
    ROOT = null;
  }
  function onPageClick(e) {
    const t = e.target.closest("[data-launch],[data-scan],[data-sport]"); if (!t) return;
    if (t.dataset.launch) { e.preventDefault(); openTheater(t.dataset.launch, { era: t.dataset.era, moment: t.dataset.moment, card: t.dataset.card, from: t }); }
    else if (t.dataset.scan) { e.preventDefault(); const ids = JSON.parse(t.dataset.scans || "[]"); API.openScans(ids, ids.indexOf(t.dataset.scan)); }
    else if (t.dataset.sport != null) { LOBBY.sport = t.dataset.sport; drawWings(); }
  }
  const stat = (n, label) => `<span><b>${n}</b> ${label}${n === 1 ? "" : "s"}</span>`;
  const cardCount = (P) => new Set([...P.eras.flatMap((e) => (e.cards || []).map((c) => c.id)), ...(P.moments || []).flatMap((m) => m.cards || [])]).size;
  const heroOf = (P) => cardOf(P.hero || (P.eras[0].cards || [])[0]);
  const LOBBY = { sport: "", sort: "curated" };

  function lobby() {
    API.setTitle(DATA.title || "Highlight Theater"); document.body.dataset.bg = "red";
    const sports = [...new Set(DATA.players.map((p) => p.sport))];
    const cap = (s) => s.replace(/\b\w/g, (x) => x.toUpperCase());
    ROOT.innerHTML = `<div class="wrap th th-lobby">
      <div class="kick">The Collection · Exhibits</div>
      <h1>${esc(DATA.title || "Highlight Theater")}</h1>
      <p class="th-lead">${esc(DATA.intro || "")}</p>
      <div class="th-tools">
        ${sports.length > 1 ? `<div class="th-filter" role="group" aria-label="Sport">${["", ...sports].map((s) => `<button type="button" class="chip" data-sport="${esc(s)}" aria-pressed="${LOBBY.sport === s}">${s ? esc(cap(s)) : "All Sports"}</button>`).join("")}</div>` : ""}
        <label class="th-sort">Sort <select id="th-sort"><option value="curated">Curated Order</option><option value="az">A–Z</option><option value="moments">Most Moments</option><option value="cards">Most Cards</option></select></label>
      </div>
      <div class="th-wings" id="th-wings"></div>
    </div>`;
    const sel = $("#th-sort", ROOT); sel.value = LOBBY.sort;
    PAGE_OFF.push(on(sel, "change", () => { LOBBY.sort = sel.value; drawWings(); }));
    drawWings();
  }
  function drawWings() {
    const box = ROOT && $("#th-wings", ROOT); if (!box) return;
    ROOT.querySelectorAll("[data-sport]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.sport === LOBBY.sport));
    let list = DATA.players.filter((p) => !LOBBY.sport || p.sport === LOBBY.sport);
    const by = { az: (a, b) => a.name.localeCompare(b.name), moments: (a, b) => (b.moments || []).length - (a.moments || []).length, cards: (a, b) => cardCount(b) - cardCount(a) }[LOBBY.sort];
    if (by) list = [...list].sort(by);
    box.innerHTML = list.map((P, k) => { const h = heroOf(P), n = (P.moments || []).length;
      return `<article class="th-wing th-${esc(P.bg || "red")}">
        <a class="th-wing-pic" href="#/theater/${esc(P.slug)}" aria-label="${esc(P.name)} exhibit">${thumb(h, k < 3)}</a>
        <div class="th-wing-body">
          <div class="th-k">${esc(P.sport)}${P.years ? " · " + esc(P.years) : ""}</div>
          <h2><a href="#/theater/${esc(P.slug)}">${esc(P.name)}</a></h2>
          ${(P.teams || []).length ? `<p class="th-teams">${P.teams.map(esc).join(" · ")}</p>` : ""}
          <ul class="th-facts">${(P.milestones || []).slice(0, 3).map((m) => `<li>${m.year ? `<b>${esc(m.year)}</b> ` : ""}${esc(m.text)}</li>`).join("")}</ul>
          <div class="th-stats">${stat(n, "Moment")}${stat(cardCount(P), "Card")}${stat(P.eras.length, "Era")}</div>
          <div class="th-act">${n ? `<button type="button" class="btn th-go" data-launch="${esc(P.slug)}">▶ Launch Highlights</button>` : ""}<a class="btn" href="#/theater/${esc(P.slug)}">Visit Exhibit</a></div>
        </div></article>`; }).join("") || `<p class="empty">No exhibits for this sport yet.</p>`;
  }

  function exhibit(P) {
    API.setTitle(P.name + " · Highlight Theater"); document.body.dataset.bg = P.bg || "red";
    const h = heroOf(P), notes = notesFor(P), n = (P.moments || []).length;
    let bio = "", credit = "";
    if (P.bio === "wikipedia" && BUILT.bios[P.slug]) {
      const b = BUILT.bios[P.slug];
      bio = b.text.split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join("");
      credit = `From <a href="${esc(b.url)}" target="_blank" rel="noopener">Wikipedia</a> (CC BY-SA).`;
    } else if (P.bio === "dyeStory") {
      bio = ((API.site().dyeStory || {}).intro || []).map((p) => `<p>${esc(p)}</p>`).join("");
      credit = "In Ian's words.";
    }
    const momentsOf = (e) => (P.moments || []).filter((m) => m.era === e.id);
    const eras = P.eras.map((e, k) => {
      const ms = momentsOf(e), ids = (e.cards || []).map((c) => c.id);
      // The era's own cards, then any card a moment of this era names that the era list doesn't.
      ms.forEach((m) => (m.cards || []).forEach((id) => { if (!ids.includes(id)) ids.push(id); }));
      const cards = ids.map((id) => cardOf(notes.get(id) || id)), scans = JSON.stringify(cards.filter((c) => !c.missing).map((c) => c.id));
      return `<section class="th-era" id="era-${esc(e.id)}">
        <div class="th-era-h">
          <span class="th-era-n">${String(k + 1).padStart(2, "0")}</span>
          <div class="th-era-t"><span class="th-era-y">${esc(e.years || "")}</span><h3>${esc(e.title)}</h3>${e.context ? `<p>${esc(e.context)}</p>` : ""}
            ${ms.length ? `<div class="th-era-act"><button type="button" class="btn th-go" data-launch="${esc(P.slug)}" data-era="${esc(e.id)}">▶ Play This Era</button></div>`
              : `<p class="th-nomo">No highlight clips for this era yet: the cards tell it.</p>`}
          </div>
        </div>
        <div class="th-era-cards">${cards.map((c) => `<figure class="th-tile">
          <button type="button" class="th-tile-hit" data-launch="${esc(P.slug)}" data-card="${esc(c.id)}" aria-label="Play highlights with ${esc(c.name || c.title)}">${thumb(c)}</button>
          <figcaption><b>${esc(c.title)}</b>${c.sub ? `<span class="th-sub">${esc(c.sub)}${c.par ? " · " + esc(c.par) : ""}</span>` : ""}
            <div class="th-chips">${chips(c)}</div>
            ${c.note ? `<p class="th-note">${esc(c.note)}</p>` : ""}${c.provenance ? `<p class="th-prov"><b>Provenance</b> ${esc(c.provenance)}</p>` : ""}
            ${c.missing ? "" : `<button type="button" class="th-scan" data-scan="${esc(c.id)}" data-scans='${esc(scans)}'>Open Full Scan</button>`}
          </figcaption></figure>`).join("")}</div>
      </section>`;
    }).join("");
    ROOT.innerHTML = `<div class="wrap th th-ex th-${esc(P.bg || "red")}">
      <a class="back" href="#/theater">← Highlight Theater</a>
      <header class="th-ex-head">
        <div class="th-ex-hero">${thumb(h, true)}</div>
        <div class="th-ex-intro">
          <div class="kick">Exhibit · ${esc(P.sport)}</div>
          <h1>${esc(P.name)}</h1>
          <p class="th-ex-meta">${[P.position, (P.teams || []).join(" · "), P.years].filter(Boolean).map(esc).join(" · ")}</p>
          ${n ? `<button type="button" class="th-play" data-launch="${esc(P.slug)}"><span aria-hidden="true">▶</span> Play Career Highlights + Cards</button>
          <p class="th-ex-sub">${n} moment${n === 1 ? "" : "s"} · ${cardCount(P)} cards · opens a full-screen theater</p>` : ""}
          <div class="th-ex-links">${P.playerPage ? `<a href="#/player/${esc(P.playerPage)}">Player Bio Page →</a>` : ""}${P.collection ? `<a href="#/c/${esc(P.collection)}">Full Collection →</a>` : ""}</div>
        </div>
      </header>
      <div class="th-ex-cols">
        ${bio ? `<section class="th-bio"><h2 class="sub-h">Biography</h2>${bio}<p class="th-credit">${credit}</p></section>` : ""}
        ${(P.milestones || []).length ? `<section class="th-miles"><h2 class="sub-h">Career Milestones</h2><ol>${P.milestones.map((m) => `<li>${m.year ? `<b>${esc(m.year)}</b>` : ""}<span>${esc(m.text)}</span></li>`).join("")}</ol></section>` : ""}
      </div>
      <h2 class="sub-h th-tl-h">Career Timeline</h2>
      <nav class="th-tl" aria-label="Eras">${P.eras.map((e) => `<a href="#era-${esc(e.id)}"><b>${esc(e.years || "")}</b>${esc(e.title)}</a>`).join("")}</nav>
      ${eras}
    </div>`;
    // In-page era links scroll instead of routing.
    ROOT.querySelectorAll(".th-tl a").forEach((a) => PAGE_OFF.push(on(a, "click", (e) => { e.preventDefault(); e.stopPropagation(); const s = ROOT.querySelector(a.getAttribute("href")); if (s) s.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth" }); }, true)));
  }

  /* ---------- YouTube: the IFrame API, loaded once, on first use ---------- */
  let YT_LOAD = null, WARMED = false;
  function preconnect() {
    if (WARMED) return; WARMED = true;
    ["https://www.youtube-nocookie.com", "https://www.youtube.com", "https://i.ytimg.com"].forEach((h) => { const l = document.createElement("link"); l.rel = "preconnect"; l.href = h; document.head.appendChild(l); });
  }
  function youtubeAPI() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    return YT_LOAD || (YT_LOAD = new Promise((ok, no) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (typeof prev === "function") prev(); ok(window.YT); };
      const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.async = true;
      s.onerror = () => { YT_LOAD = null; s.remove(); no(new Error("youtube")); };
      document.head.appendChild(s);
    }));
  }

  /* ---------- The theater (full-screen modal) ---------- */
  let T = null;   // state while open
  const fmtT = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const ytThumb = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
  function openTheater(slug, o = {}) {
    const P = DATA.players.find((p) => p.slug === slug); if (!P || !(P.moments || []).length) return;
    closeTheater(true);
    preconnect();
    const notes = notesFor(P);
    const M = P.moments.map((m) => ({ ...m, era: P.eras.find((e) => e.id === m.era) || { title: "" }, cards: (m.cards || []).map((id) => cardOf(notes.get(id) || id)) }));
    // Where to start: a moment, an era's first moment, or the first moment with a given card (a card in no moment opens locked on it).
    let mi = 0, lockCard = null;
    if (o.moment) mi = Math.max(0, M.findIndex((m) => m.id === o.moment));
    else if (o.era) mi = Math.max(0, M.findIndex((m) => m.era.id === o.era));
    else if (o.card) { const k = M.findIndex((m) => m.cards.some((c) => c.id === o.card)); if (k >= 0) mi = k; else lockCard = cardOf(notes.get(o.card) || o.card); }
    const el = document.createElement("div");
    el.className = `th-modal th-${P.bg || "red"}`; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", `Highlight Theater: ${P.name}`);
    el.innerHTML = `<div class="th-m-top">
        <div class="th-m-who"><span>Highlight Theater</span><b>${esc(P.name)}</b></div>
        <div class="th-m-now" aria-live="polite"><span class="th-m-era"></span><b class="th-m-title"></b></div>
        <button type="button" class="th-ic th-x" data-act="close" aria-label="Close the theater (Esc)">✕</button>
      </div>
      <div class="th-m-main">
        <section class="th-video" aria-label="Highlight video">
          <div class="th-frame"><div class="th-yt"></div><div class="th-vmsg" hidden></div></div>
          <div class="th-vbar" role="slider" tabindex="0" aria-label="Seek within this clip" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
          <div class="th-ctrl">
            <button type="button" class="th-ic" data-act="prev" aria-label="Previous moment (←)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h2.6v14H5zM19.5 5 9 12l10.5 7z"/></svg></button>
            <button type="button" class="th-ic th-pp" data-act="play" aria-label="Play (Space)"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M7 4.5v15l13-7.5z"/><path class="i-pause" d="M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z"/></svg></button>
            <button type="button" class="th-ic" data-act="next" aria-label="Next moment (→)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.4 5H19v14h-2.6zM4.5 5 15 12 4.5 19z"/></svg></button>
            <span class="th-time">0:00</span>
            <span class="th-sp"></span>
            <span class="th-vol"><button type="button" class="th-ic" data-act="mute" aria-label="Mute" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="i-wave" d="M15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path class="i-x" d="M15 9.5l5 5M20 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><input type="range" class="th-vsl" min="0" max="100" step="1" value="100" aria-label="Volume"></span>
            <button type="button" class="th-tg" data-act="auto" aria-pressed="true">Auto-Advance</button>
            <button type="button" class="th-tg" data-act="loop" aria-pressed="false">Loop Moment</button>
          </div>
          <div class="th-story"><span class="th-date"></span><p></p></div>
        </section>
        <div class="th-gal" aria-label="Cards for this moment" hidden></div>
        <section class="th-stage" aria-label="Cards for this moment">
          <div class="th-sync"><span class="th-sync-s"></span><button type="button" class="th-tg th-lock" data-act="lock"></button></div>
          <div class="th-card3d"><div class="th-zoom"><div class="th-tilt"><div class="th-flip">
            <div class="th-face th-front"></div><div class="th-face th-back"></div>
          </div><i class="th-glare" aria-hidden="true"></i></div></div><div class="th-zview" hidden aria-hidden="true"><img alt=""></div></div>
          <div class="th-cardnav">
            <button type="button" class="th-ic" data-act="cprev" aria-label="Previous card (↑)">‹</button>
            <span class="th-cpos"></span>
            <button type="button" class="th-ic" data-act="cnext" aria-label="Next card (↓)">›</button>
            <button type="button" class="th-tg" data-act="flip" aria-pressed="false">Flip Card</button>
            <button type="button" class="th-tg" data-act="notes" aria-pressed="false" aria-controls="th-notes">Card Notes</button>
          </div>
          <div class="th-zoomctl">
            <button type="button" class="th-ic th-zb" data-act="zout" aria-label="Zoom out (−)">−</button>
            <input type="range" class="th-zr" min="1" max="${ZMAX}" step="0.05" value="1" aria-label="Zoom">
            <button type="button" class="th-ic th-zb" data-act="zin" aria-label="Zoom in (+)">+</button>
            <span class="th-zpct" aria-hidden="true">100%</span>
            <button type="button" class="th-tg" data-act="zfit" disabled>Fit</button>
          </div>
          <p class="th-zhint">Pinch to Zoom · Tap to Flip</p>
          <div class="th-cinfo"><b class="th-ct"></b><span class="th-cs"></span><div class="th-chips"></div>
            <div class="th-notes" id="th-notes" hidden></div></div>
        </section>
      </div>
      <nav class="th-strip" aria-label="Moments">${M.map((m, k) => `<button type="button" class="th-mo" data-mo="${k}" aria-label="Moment ${k + 1}: ${esc(m.title)}">
          <span class="th-mo-pic">${m.thumb ? (() => { const c = cardOf(m.thumb); return `<img src="${esc(API.img(c.id, c.rk, 400))}" alt="" width="160" height="90" loading="lazy" decoding="async" style="object-fit:contain;background:#111">`; })() : m.youtubeId ? `<img src="${esc(ytThumb(m.youtubeId))}" alt="" width="160" height="90" loading="lazy" decoding="async">` : `<b class="th-nov">Cards Only</b>`}<i class="th-mo-bar"></i></span>
          <span class="th-mo-t">${esc(m.title)}</span></button>`).join("")}</nav>`;
    document.body.appendChild(el);
    T = { P, M, el, mi: -1, ci: 0, locked: false, lockList: null, lockK: 0, flipped: false, auto: true, loop: false, playing: false,
      player: null, ready: false, poll: 0, timers: new Set(), off: [], from: o.from || document.activeElement, token: 0, ended: -1, raf: 0, shown: "", overflow: document.body.style.overflow,
      z: { s: 1, x: 0, y: 0 } };
    document.body.style.overflow = "hidden";
    T.off.push(on(el, "click", onTheaterClick));
    T.off.push(on(window, "keydown", onKey, true));
    T.off.push(on(window, "popstate", () => { if (T && !(history.state && history.state.th)) closeTheater(true); }));
    T.off.push(on(el, "load", (e) => { if (e.target.tagName === "IMG") e.target.classList.add("ok"); }, true));
    stageSetup();
    // Back button / swipe-back closes the theater instead of leaving the page.
    // Each stop has its own address (#/theater/<player>/<moment>); the page underneath keeps the plain exhibit address.
    history.replaceState(history.state, "", exhibitURL(P));
    history.pushState({ ...(history.state || {}), th: 1 }, "", location.href);
    requestAnimationFrame(() => { if (T) { el.classList.add("in"); $(".th-x", el).focus({ preventScroll: true }); } });
    goMoment(mi, true);
    if (lockCard) lockOn([lockCard], 0);
    startVideo();
  }
  const exhibitURL = (P) => `#/theater/${P.slug}`;
  function closeTheater(silent) {
    if (!T) return;
    const t = T; T = null;
    clearInterval(t.poll); t.timers.forEach(clearTimeout); cancelAnimationFrame(t.raf);
    t.off.forEach((f) => f());
    try { if (t.player && t.player.destroy) t.player.destroy(); } catch (e) {}
    t.el.remove();
    document.body.style.overflow = t.overflow;
    if (!silent && history.state && history.state.th) history.back();
    else if (history.state && history.state.th) history.replaceState({ ...history.state, th: 0 }, "", exhibitURL(t.P));
    if (t.from && t.from.isConnected && t.from.focus) t.from.focus({ preventScroll: true });
  }
  const later = (fn, ms) => { const id = setTimeout(() => { if (T) T.timers.delete(id); fn(); }, ms); T.timers.add(id); return id; };

  function startVideo() {
    const box = $(".th-yt", T.el), m = T.M.slice(T.mi).find((x) => x.youtubeId) || T.M.find((x) => x.youtubeId);
    if (!m) return;
    // Our own iframe (youtube-nocookie, a referrer the embed accepts even though the site sends none), then the API attaches to it.
    const q = new URLSearchParams({ enablejsapi: "1", playsinline: "1", rel: "0", controls: "0", disablekb: "1", iv_load_policy: "3", cc_load_policy: "0", disablepictureinpicture: "1", modestbranding: "1", autoplay: "1", start: String(Math.floor(m.startSeconds || 0)), origin: location.origin });
    if (m.endSeconds) q.set("end", String(Math.ceil(m.endSeconds)));
    box.innerHTML = `<iframe title="${esc(m.title)}" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(m.youtubeId)}?${q}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    T.loaded = m.youtubeId;
    youtubeAPI().then((YT) => {
      if (!T || !T.el.contains(box)) return;
      T.player = new YT.Player(box.firstChild, { events: {
        onReady: () => { if (!T) return; T.ready = true; T.applyVol && T.applyVol(); const cur = T.M[T.mi]; if (T.M[T.mi].youtubeId && (cur.youtubeId !== T.loaded || T.pendingSeek)) cueMoment(true); },
        onStateChange: (e) => onState(e.data),
        onError: (e) => onVideoError(e.data),
      } });
    }, () => { if (T) videoMsg("The video player couldn't load (check the connection or an ad blocker).", true); });
  }
  function cueMoment(play) {
    if (!T || !T.M[T.mi].youtubeId) return;
    if (!T.ready || !T.player) { T.pendingSeek = true; return; }
    T.pendingSeek = false;
    const m = T.M[T.mi], arg = { videoId: m.youtubeId, startSeconds: m.startSeconds || 0 };
    if (m.endSeconds) arg.endSeconds = m.endSeconds;
    T.loaded = m.youtubeId;
    try { play ? T.player.loadVideoById(arg) : T.player.cueVideoById(arg); } catch (e) {}
    T.applyVol && T.applyVol();
  }
  function onState(s) {
    if (!T || !T.M[T.mi].youtubeId) return;
    const YS = window.YT.PlayerState;
    T.playing = s === YS.PLAYING || s === YS.BUFFERING;
    T.el.classList.toggle("playing", T.playing);
    $(".th-pp", T.el).setAttribute("aria-label", T.playing ? "Pause (Space)" : "Play (Space)");
    if (s === YS.PLAYING) { videoMsg(""); startPoll(); try { T.player.unloadModule("captions"); T.player.unloadModule("cc"); } catch (e) {} }
    else if (s !== YS.BUFFERING) clearInterval(T.poll);
    if (s === YS.ENDED) momentEnd();
  }
  // While playing: progress, time, the card schedule within a moment, and the end of a clip (endSeconds).
  function startPoll() {
    clearInterval(T.poll);
    T.poll = setInterval(tick, 250);
    tick();
  }
  function span(m) {
    const st = m.startSeconds || 0, d = T.player && T.player.getDuration ? T.player.getDuration() : 0;
    return { st, en: m.endSeconds || d || st + 60 };
  }
  // A moment with no video ("cards only"): a clock stands in for the player and each card gets 8 seconds (or durationSeconds / cards).
  function nvSpan(m) { return m.durationSeconds || 30; }
  function nvStart() {
    clearInterval(T.poll);
    T.nvT0 = performance.now() - (T.nvAt || 0) * 1000; T.playing = true;
    T.el.classList.add("playing"); $(".th-pp", T.el).setAttribute("aria-label", "Pause (Space)");
    T.poll = setInterval(tick, 250); tick();
  }
  function nvStop() {
    clearInterval(T.poll); T.playing = false;
    T.el.classList.remove("playing"); $(".th-pp", T.el).setAttribute("aria-label", "Play (Space)");
  }
  function tick() {
    if (!T) return;
    const m = T.M[T.mi];
    if (!m.youtubeId) {
      const en = nvSpan(m), t = Math.min(en, (performance.now() - T.nvT0) / 1000), f = t / en;
      T.nvAt = t;
      T.bar.style.transform = `scaleX(${f})`;
      if (T.stripBar) T.stripBar.style.transform = `scaleX(${f})`;
      T.time.textContent = `${fmtT(t)} / ${fmtT(en)}`;
      if (t >= en) momentEnd();
      return;
    }
    if (!T.player || !T.player.getCurrentTime) return;
    const t = T.player.getCurrentTime(), { st, en } = span(m), f = Math.min(1, Math.max(0, (t - st) / Math.max(1, en - st)));
    T.bar.style.transform = `scaleX(${f})`;
    if (T.stripBar) T.stripBar.style.transform = `scaleX(${f})`;
    T.time.textContent = `${fmtT(t - st)} / ${fmtT(en - st)}`;
    // Several cards for one moment: each gets an equal share of the clip (at least 5 seconds).
    if (!T.locked && m.cards.length > 1) {
      const per = Math.max(5, (en - st) / m.cards.length), k = Math.min(m.cards.length - 1, Math.floor((t - st) / per));
      if (k !== T.ci && k >= 0) { T.ci = k; drawCard(); }
    }
    if (m.endSeconds && t >= m.endSeconds - 0.2) momentEnd();
  }
  function momentEnd() {
    if (!T || T.ended === T.token) return;
    T.ended = T.token;
    clearInterval(T.poll);
    const m = T.M[T.mi];
    if (!m.youtubeId) {
      if (T.loop) { T.ended = -1; T.nvAt = 0; nvStart(); return; }
      if (T.auto && T.mi < T.M.length - 1) goMoment(T.mi + 1, true); else nvStop();
      return;
    }
    if (T.loop) { T.ended = -1; try { T.player.seekTo(m.startSeconds || 0, true); T.player.playVideo(); } catch (e) {} return; }
    if (T.auto && T.mi < T.M.length - 1) goMoment(T.mi + 1, true);
    else { try { T.player.pauseVideo(); } catch (e) {} }
  }
  function onVideoError(code) {
    if (!T) return;
    const m = T.M[T.mi];
    videoMsg(`This clip can't play here${code === 101 || code === 150 ? " (its owner allows it only on YouTube)" : ""}. <a href="https://www.youtube.com/watch?v=${encodeURIComponent(m.youtubeId)}&t=${Math.floor(m.startSeconds || 0)}" target="_blank" rel="noopener">Watch on YouTube ↗</a>${T.auto && T.mi < T.M.length - 1 ? " Moving on in a few seconds…" : ""}`, true);
    if (T.auto && T.mi < T.M.length - 1) { const tok = T.token; later(() => { if (T && T.token === tok) goMoment(T.mi + 1, true); }, 5000); }
  }
  function videoMsg(html, isHTML) { const b = $(".th-vmsg", T.el); b.hidden = !html; b.innerHTML = isHTML ? html : esc(html); }

  // Go to a moment: labels, filmstrip, video and (unless the cards are locked) the stage.
  function goMoment(i, play) {
    if (!T || i < 0 || i >= T.M.length) return;
    const first = T.mi < 0;
    T.mi = i; T.ci = 0; T.token++; T.ended = -1;
    const m = T.M[i], el = T.el;
    if (history.state && history.state.th) history.replaceState(history.state, "", `#/theater/${T.P.slug}/${m.id}`);
    clearInterval(T.poll);
    $(".th-m-era", el).textContent = [m.era.title === m.title ? "" : m.era.title, m.era.years].filter(Boolean).join(" · ");
    $(".th-m-title", el).textContent = m.title;
    $(".th-date", el).textContent = m.date ? fmtDate(m.date) : "";
    $(".th-story p", el).textContent = m.story || "";
    // Volume slider and mute button (remembered per device); applied to the YouTube player on ready and on every cue.
    {
      const sl = $(".th-vsl", el), mb = $(".th-vol [data-act=mute]", el);
      const paint = () => { sl.value = String(T.muted ? 0 : T.vol); sl.style.setProperty("--p", sl.value + "%"); mb.setAttribute("aria-pressed", String(!!T.muted || T.vol === 0)); mb.setAttribute("aria-label", T.muted || T.vol === 0 ? "Unmute" : "Mute"); mb.classList.toggle("off", !!T.muted || T.vol === 0); };
      T.applyVol = () => { try { const p = T.player; if (p && T.ready && p.setVolume) { p.setVolume(T.vol); T.muted ? p.mute() : p.unMute(); } } catch (e) {} paint(); };
      if (T.vol == null) { let v = 100, mu = false; try { v = parseInt(localStorage.getItem("thVol"), 10); mu = localStorage.getItem("thMute") === "1"; } catch (e) {} T.vol = isNaN(v) ? 100 : Math.min(100, Math.max(0, v)); T.muted = mu; }
      const save = () => { try { localStorage.setItem("thVol", String(T.vol)); localStorage.setItem("thMute", T.muted ? "1" : "0"); } catch (e) {} };
      sl.addEventListener("input", () => { T.vol = +sl.value; T.muted = T.vol === 0; save(); T.applyVol(); });
      mb.addEventListener("click", (e) => { e.stopPropagation(); if (T.muted || T.vol === 0) { T.muted = false; if (T.vol === 0) T.vol = 60; } else T.muted = true; save(); T.applyVol(); });
      sl.addEventListener("keydown", (e) => e.stopPropagation());
      paint(); T.applyVol();
    }
    // Scrub bar: click or drag to seek within this moment's clip (or the cards-only timer); arrow keys step 5 seconds.
    {
      const vb = $(".th-vbar", el);
      const seekF = (f) => {
        if (!T) return; f = Math.min(1, Math.max(0, f));
        const m = T.M[T.mi]; T.ended = -1;
        if (!m.youtubeId) { const en = nvSpan(m); T.nvAt = f * en; T.nvT0 = performance.now() - T.nvAt * 1000; }
        else if (T.player && T.player.seekTo && T.ready) { const { st, en } = span(m); try { T.player.seekTo(st + f * (en - st), true); } catch (e) {} }
        T.bar.style.transform = `scaleX(${f})`; vb.setAttribute("aria-valuenow", String(Math.round(f * 100)));
        tick();
      };
      const fromEv = (e) => { const r = vb.getBoundingClientRect(); return (e.clientX - r.left) / Math.max(1, r.width); };
      vb.addEventListener("pointerdown", (e) => { vb.setPointerCapture(e.pointerId); vb.classList.add("drag"); seekF(fromEv(e)); });
      vb.addEventListener("pointermove", (e) => { if (vb.classList.contains("drag")) seekF(fromEv(e)); });
      const up = () => vb.classList.remove("drag");
      vb.addEventListener("pointerup", up); vb.addEventListener("pointercancel", up);
      vb.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault(); e.stopPropagation();
        const m = T.M[T.mi], st = m.youtubeId ? span(m).st : 0, en = m.youtubeId ? span(m).en : nvSpan(m);
        const cur = m.youtubeId ? ((T.player && T.player.getCurrentTime && T.player.getCurrentTime()) || st) - st : (T.nvAt || 0);
        seekF((cur + (e.key === "ArrowRight" ? 5 : -5)) / Math.max(1, en - st));
      });
    }
    T.bar = $(".th-vbar i", el); T.time = $(".th-time", el); T.bar.style.transform = "scaleX(0)";
    T.nvAt = 0;
    $(".th-frame", el).classList.toggle("nv", !m.youtubeId);
    $(".th-m-main", el).classList.toggle("gal", !m.youtubeId);
    drawGallery(m);
    if (!m.youtubeId) { try { T.player && T.player.pauseVideo(); } catch (e) {} }
    T.time.textContent = !m.youtubeId ? `0:00 / ${fmtT(nvSpan(m))}` : m.endSeconds ? `0:00 / ${fmtT(m.endSeconds - (m.startSeconds || 0))}` : "0:00";
    el.querySelectorAll(".th-mo").forEach((b, k) => { b.classList.toggle("on", k === i); b.classList.toggle("done", k < i); if (k === i) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    const cur = el.querySelector(`.th-mo[data-mo="${i}"]`);
    T.stripBar = cur && cur.querySelector(".th-mo-bar");
    el.querySelectorAll(".th-mo-bar").forEach((b) => b !== T.stripBar && (b.style.transform = ""));
    if (cur) { const s = $(".th-strip", el), x = cur.offsetLeft - (s.clientWidth - cur.offsetWidth) / 2; s.scrollTo({ left: x, behavior: reduced.matches || first ? "auto" : "smooth" }); }
    if (m.youtubeId) { if (T.playing && !play) { T.playing = false; el.classList.remove("playing"); } videoMsg(""); }
    else { videoMsg("No video for this moment: the cards tell it."); if (first && !T.auto) nvStop(); else if (play || first) nvStart(); else nvStop(); }
    $("[data-act=prev]", el).disabled = i === 0; $("[data-act=next]", el).disabled = i === T.M.length - 1;
    if (!first) cueMoment(play);
    if (!T.locked) drawCard();
    prefetchNext();
  }
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const fmtDate = (d) => { const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : String(d); };

  /* ---------- The card stage ---------- */
  function stageList() { return T.locked ? { list: T.lockList, k: T.lockK } : { list: T.M[T.mi].cards, k: T.ci }; }
  // A face: the watermarked copy (app.js marked(), the same one the card viewer shows) appears in one step when ready.
  function face(box, id, rk, alt, c) {
    const key = id || "none:" + (c ? c.title : "");
    if (box.dataset.key === key) return;
    box.dataset.key = key; box.dataset.id = id || ""; box.dataset.rk = rk || "";
    if (!id) { box.innerHTML = `<div class="th-ph"><b>${esc(c ? c.title : "")}</b><span>${c && c.missing ? "Scan Coming Soon" : "No Back Scan"}</span></div>`; return; }
    box.innerHTML = `<div class="th-ph th-wait" aria-hidden="true"></div>`;
    API.marked(id, rk, 1000).then((u) => {
      if (!T || box.dataset.key !== key) return;
      const im = new Image(); im.alt = alt; im.src = u.marked;
      (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => {
        if (!T || box.dataset.key !== key) return;
        box.replaceChildren(im);
        if (box.classList.contains("th-front")) $(".th-card3d", T.el).classList.toggle("land", im.naturalWidth > im.naturalHeight * 1.1);
      });
    }, () => { if (T && box.dataset.key === key) box.innerHTML = `<div class="th-ph"><b>${esc(alt)}</b><span>The picture didn't load</span></div>`; });
  }
  // Cards-only moment: every card of the moment side by side across the whole section (no video, no single-card stage).
  function drawGallery(m) {
    const g = $(".th-gal", T.el); g.hidden = !!m.youtubeId;
    if (m.youtubeId) { g.replaceChildren(); return; }
    const tok = T.token;
    g.innerHTML = m.cards.map((c, k) => `<figure class="th-gc"><div class="th-gp" data-k="${k}"><div class="th-ph th-wait" aria-hidden="true"></div></div>
      <figcaption><b>${esc(c.name || c.title || "")}</b><div class="th-chips">${chips(c)}</div></figcaption></figure>`).join("");
    m.cards.forEach((c, k) => {
      const box = g.querySelector(`.th-gp[data-k="${k}"]`);
      if (c.missing || !c.id) { box.innerHTML = `<div class="th-ph"><b>${esc(c.title || "")}</b><span>Scan Coming Soon</span></div>`; return; }
      API.marked(c.id, c.rk, 1000).then((u) => {
        const im = new Image(); im.alt = c.name || c.title || ""; im.src = u.marked;
        (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => { if (T && T.token === tok) box.replaceChildren(im); });
      }, () => { if (T && T.token === tok) box.innerHTML = `<div class="th-ph"><span>The picture didn't load</span></div>`; });
    });
  }
  function drawCard() {
    if (!T) return;
    const { list, k } = stageList(), c = list[k], el = T.el;
    const key = (c ? c.id : "") + "|" + k;   // the same card stays put when sync locks or resumes
    $(".th-cpos", el).textContent = list.length ? `Card ${k + 1} of ${list.length}` : "No Cards Yet";
    $("[data-act=cprev]", el).disabled = k <= 0; $("[data-act=cnext]", el).disabled = k >= list.length - 1;
    const sync = $(".th-sync", el);
    sync.classList.toggle("locked", T.locked);
    $(".th-sync-s", el).textContent = T.locked ? "Auto-Sync Paused" : "Auto-Sync On";
    $(".th-lock", el).textContent = T.locked ? "Resume Sync" : "Pause Auto-Sync";
    $(".th-lock", el).setAttribute("aria-pressed", T.locked);
    if (!c) { face($(".th-front", el), "", "", "", { title: "No cards for this moment", missing: true }); return; }
    if (T.shown !== key) {
      T.shown = key;
      zoomTo(1, 0, 0, true);
      if (T.flipped) setFlip(false, true);   // a new card always starts on its front, without spinning
      const cd = $(".th-card3d", el);
      if (!reduced.matches) { cd.classList.remove("swap"); void cd.offsetWidth; cd.classList.add("swap"); }
    }
    face($(".th-front", el), c.missing ? "" : c.id, c.rk, c.name || c.title, c);
    face($(".th-back", el), c.missing ? "" : c.backId, c.backRk, (c.name || c.title) + " (back)", c);
    $("[data-act=flip]", el).disabled = !c.backId;
    $(".th-ct", el).textContent = c.title;
    $(".th-cs", el).textContent = [c.sub, c.par].filter(Boolean).join(" · ");
    $(".th-cinfo .th-chips", el).innerHTML = chips(c);
    const n = $("#th-notes", el);
    n.innerHTML = [c.note && `<p>${esc(c.note)}</p>`, c.provenance && `<p><b>Provenance</b> ${esc(c.provenance)}</p>`, c.name && `<p class="th-fn"><b>File</b> ${esc(c.name)}</p>`].filter(Boolean).join("")
      || `<p>No notes for this card yet.</p>`;
  }
  // Flip: the hidden side is also set to visibility:hidden at the half-way point (CSS), so it can never show through the other
  // side (Safari draws a face's own layers, e.g. a picture, even with backface-visibility:hidden on the face).
  function setFlip(b, instant) {
    T.flipped = b;
    const f = $(".th-flip", T.el);
    if (instant) { f.classList.add("instant"); void f.offsetWidth; }
    f.classList.toggle("flipped", b);
    if (instant) { void f.offsetWidth; f.classList.remove("instant"); }
    if (T.z.s > 1) zoomTo(1, 0, 0);
    $("[data-act=flip]", T.el).setAttribute("aria-pressed", b);
  }
  // Inspecting a card (flip, step, notes, grab) pauses the automatic swaps; Resume Sync (or picking a moment) returns to the video.
  function lockOn(list, k) { T.locked = true; T.lockList = list; T.lockK = k; drawCard(); }
  function lock() { if (!T.locked) { const { list, k } = stageList(); lockOn(list, k); } }
  function resume() { T.locked = false; T.lockList = null; T.shown = ""; tick(); drawCard(); }
  // Get the next card's picture ready while this one is watched.
  function prefetchNext() {
    const m = T.M[T.mi], nx = m.cards[1] || (T.M[T.mi + 1] && T.M[T.mi + 1].cards[0]);
    if (nx && !nx.missing) later(() => API.marked(nx.id, nx.rk, 1000).catch(() => {}), 1500);
  }

  /* ---------- Card stage: tilt, tap to flip, zoom (pinch, slider, trackpad / ctrl+wheel) and pan ----------
     Tilt turns one layer (.th-tilt), transform only, once per frame. Zoom draws the card flat in its own layer (.th-zview): the
     picture is laid out at its zoomed size and moved with translate only, so the browser draws it from the full file. (A
     transform:scale() on the card stretched a bitmap drawn at normal size: blurry.) The watermarked copy it shows grows with the zoom
     and the screen: 1600px, 2400px, 3200px (2400px on phones and tablets), asked for once the zoom settles. Zoomed in, a drag pans. */
  const ZMAX = 4, coarse = matchMedia("(pointer: coarse)");
  // Where the picture sits in the card box at 100% (layout values: tilt doesn't change them).
  function zoomBase() {
    const face = $(T.flipped ? ".th-back" : ".th-front", T.el), im = face.querySelector("img");
    return im && im.offsetWidth ? { face, l: im.offsetLeft, t: im.offsetTop, w: im.offsetWidth, h: im.offsetHeight, src: im.src } : null;
  }
  // One axis: the picture covers the box where it's bigger than the box, and is centered where it's smaller.
  const keepIn = (x, l0, size, box) => size <= box ? (box - size) / 2 - l0 : Math.min(-l0, Math.max(box - size - l0, x));
  function zoomTo(s, x, y, quiet) {
    if (!T) return;
    const z = T.z, box = $(".th-card3d", T.el), zv = $(".th-zview", T.el), zi = zv.firstChild;
    s = Math.min(ZMAX, Math.max(1, s));
    if (s < 1.02) { s = 1; x = 0; y = 0; }
    if (s > 1 && !z.b) { z.b = zoomBase(); z.q = 1000; if (z.b) zi.src = z.b.src; else s = 1; }   // entering zoom (no picture yet: stay at 100%)
    if (s === 1) { z.b = null; x = y = 0; }
    z.s = s;
    if (z.b) {
      const b = z.b, W = box.clientWidth, H = box.clientHeight, w = b.w * s, h = b.h * s;
      const l0 = W / 2 + (b.l - W / 2) * s, t0 = H / 2 + (b.t - H / 2) * s;   // zoomed around the box's center, before panning
      z.x = keepIn(x, l0, w, W); z.y = keepIn(y, t0, h, H);
      zi.style.width = w.toFixed(1) + "px"; zi.style.height = h.toFixed(1) + "px";
      zi.style.transform = `translate3d(${(l0 + z.x).toFixed(1)}px, ${(t0 + z.y).toFixed(1)}px, 0)`;
    } else { z.x = z.y = 0; zi.removeAttribute("src"); }
    zv.hidden = s === 1;
    box.classList.toggle("zoomed", s > 1);
    const r = $(".th-zr", T.el); r.value = String(s);
    $(".th-zpct", T.el).textContent = Math.round(s * 100) + "%";
    $("[data-act=zfit]", T.el).disabled = s === 1;
    $("[data-act=zout]", T.el).disabled = s === 1; $("[data-act=zin]", T.el).disabled = s >= ZMAX;
    if (s > 1 && !quiet) { lock(); sharpen(); }
  }
  // Zoom to s keeping the point (cx, cy), measured from the box's center, still under the finger / cursor.
  const zoomAround = (s, cx, cy) => { const z = T.z, k = Math.min(ZMAX, Math.max(1, s)) / z.s; zoomTo(z.s * k, cx - (cx - z.x) * k, cy - (cy - z.y) * k); };
  // A sharper watermarked copy once the zoom has settled for a moment, sized for what the screen shows; asked for once per size.
  function sharpen() {
    const z = T.z;
    if (z.st) { clearTimeout(z.st); T.timers.delete(z.st); }
    z.st = later(() => {
      const b = z.b; if (!T || !b) return;
      const face = b.face, id = face.dataset.id, key = face.dataset.key, need = b.w * z.s * (window.devicePixelRatio || 1);
      const w = need <= 1000 ? 1000 : need <= 1600 ? 1600 : need <= 2400 || coarse.matches ? 2400 : 3200;
      if (!id || w <= z.q) return;
      const had = z.q; z.q = w;
      API.marked(id, face.dataset.rk, w).then((u) => {
        const nx = new Image(); nx.src = u.marked;
        return (nx.decode ? nx.decode() : Promise.resolve()).catch(() => {}).then(() => { if (T && T.z.b === b && face.dataset.key === key) $(".th-zview img", T.el).src = u.marked; });
      }, () => { if (T && T.z.b === b) z.q = had; });
    }, 250);
  }
  function stageSetup() {
    const box = $(".th-card3d", T.el), tilt = $(".th-tilt", T.el), glare = $(".th-glare", T.el);
    const pts = new Map();   // pointers down on the card
    let px = 0, py = 0, pend = false, start = null, moved = false, pinch = null, pan = null;
    const center = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
    const frame = (fn) => { if (!pend) { pend = true; T.raf = requestAnimationFrame(() => { pend = false; if (T) fn(); }); } };
    const applyTilt = () => {
      tilt.style.transform = `rotateX(${(-py * 14).toFixed(2)}deg) rotateY(${(px * 18).toFixed(2)}deg)`;
      glare.style.transform = `translate3d(${(px * 40).toFixed(1)}%, ${(py * 40).toFixed(1)}%, 1px)`; glare.style.opacity = String(0.25 + Math.min(0.35, Math.hypot(px, py) * 0.5)); };
    const untilt = () => { box.classList.remove("live"); px = py = 0; tilt.style.transform = ""; glare.style.opacity = "0"; glare.style.transform = ""; };
    let zx = 0, zy = 0, zs = 1, wt = 0;   // the zoom to apply on the next frame; the wheel's end timer
    const applyZoom = () => zoomTo(zs, zx, zy);
    T.off.push(on(box, "pointerdown", (e) => {
      if (e.button) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      try { box.setPointerCapture(e.pointerId); } catch (err) {}
      if (pts.size === 1) { start = [e.clientX, e.clientY]; moved = false; pan = T.z.s > 1 ? [T.z.x, T.z.y] : null; if (pan) box.classList.add("grabbing"); }
      if (pts.size === 2) {   // two fingers: pinch, anchored on the card point under their middle
        const [a, b] = [...pts.values()], r = box.getBoundingClientRect(), mid = [(a[0] + b[0]) / 2 - r.left - r.width / 2, (a[1] + b[1]) / 2 - r.top - r.height / 2];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s: T.z.s, u: [(mid[0] - T.z.x) / T.z.s, (mid[1] - T.z.y) / T.z.s] };
        moved = true; untilt(); box.classList.add("zlive");
      }
    }));
    T.off.push(on(box, "pointermove", (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()], r = box.getBoundingClientRect(), mid = [(a[0] + b[0]) / 2 - r.left - r.width / 2, (a[1] + b[1]) / 2 - r.top - r.height / 2];
        zs = Math.min(ZMAX, Math.max(1, pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
        zx = mid[0] - pinch.u[0] * zs; zy = mid[1] - pinch.u[1] * zs;
        return frame(applyZoom);
      }
      if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 8) moved = true;
      if (pan && pts.size === 1) {   // zoomed in: drag to look around
        box.classList.add("zlive");
        zs = T.z.s; zx = pan[0] + e.clientX - start[0]; zy = pan[1] + e.clientY - start[1];
        return frame(applyZoom);
      }
      if (reduced.matches || T.z.s > 1 || (e.pointerType === "touch" && !pts.size)) return;
      const r = box.getBoundingClientRect(); px = (e.clientX - r.left) / r.width - 0.5; py = (e.clientY - r.top) / r.height - 0.5;
      box.classList.add("live"); frame(applyTilt);
    }));
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2 && pinch) { pinch = null; const [rest] = [...pts.values()]; if (rest) { start = rest; pan = T.z.s > 1 ? [T.z.x, T.z.y] : null; } }
      if (pts.size) return;
      box.classList.remove("zlive", "grabbing"); pan = null;
      if (e.pointerType === "touch") untilt();
      const tap = e.type === "pointerup" && !moved && start; start = null;
      // A tap / click on the card (not zoomed in) flips it. Either way it's inspecting, so auto-sync pauses.
      if (!tap || T.z.s > 1 || !stageList().list.length) return;
      lock(); const c = T.lockList[T.lockK]; if (c && c.backId) setFlip(!T.flipped);
    };
    T.off.push(on(box, "pointerup", up), on(box, "pointercancel", up));
    T.off.push(on(box, "pointerleave", (e) => { if (e.pointerType !== "touch" && !pts.size) untilt(); }));
    // Two fingers on the card zoom the card, not the page (Safari's own pinch events too).
    T.off.push(on(box, "touchstart", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false }));
    T.off.push(on(box, "gesturestart", (e) => e.preventDefault()));
    // Trackpad pinch (arrives as ctrl+wheel) or ctrl+scroll: zoom around the cursor.
    T.off.push(on(box, "wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); untilt();
      const [cx, cy] = center(e); box.classList.add("zlive");
      zoomAround(T.z.s * Math.exp(-e.deltaY * 0.01), cx, cy);
      clearTimeout(wt); wt = setTimeout(() => box.classList.remove("zlive"), 150);
    }, { passive: false }));
    const range = $(".th-zr", T.el);
    T.off.push(on(range, "input", () => { untilt(); box.classList.add("zlive"); zoomAround(+range.value, 0, 0); }));
    T.off.push(on(range, "change", () => box.classList.remove("zlive")));
    T.off.push(() => clearTimeout(wt));
  }

  function onTheaterClick(e) {
    const b = e.target.closest("[data-act],[data-mo]"); if (!b || !T) return;
    if (b.dataset.mo) { goMoment(+b.dataset.mo, true); if (T.locked) resume(); return; }
    const a = b.dataset.act;
    if (a === "close") closeTheater();
    else if (a === "prev") { goMoment(T.mi - 1, true); if (T.locked) resume(); }
    else if (a === "next") { goMoment(T.mi + 1, true); if (T.locked) resume(); }
    else if (a === "play") togglePlay();
    else if (a === "auto") { T.auto = !T.auto; b.setAttribute("aria-pressed", T.auto); if (T.auto && T.loop) { T.loop = false; $("[data-act=loop]", T.el).setAttribute("aria-pressed", false); } }
    else if (a === "loop") { T.loop = !T.loop; b.setAttribute("aria-pressed", T.loop); if (T.loop && T.auto) { T.auto = false; $("[data-act=auto]", T.el).setAttribute("aria-pressed", false); } }
    else if (a === "lock") T.locked ? resume() : lock();
    else if (a === "flip") { lock(); setFlip(!T.flipped); }
    else if (a === "cprev" || a === "cnext") stepCard(a === "cnext" ? 1 : -1);
    else if (a === "zin" || a === "zout") zoomAround(T.z.s * (a === "zin" ? 1.25 : 0.8), 0, 0);
    else if (a === "zfit") zoomTo(1, 0, 0);
    else if (a === "notes") { const n = $("#th-notes", T.el), open = n.hidden; n.hidden = !open; b.setAttribute("aria-pressed", open); if (open) lock(); }
  }
  function stepCard(d) {
    lock();
    const k = T.lockK + d; if (k < 0 || k >= T.lockList.length) return;
    T.lockK = k; setFlip(false); drawCard();
  }
  function togglePlay() {
    if (!T.M[T.mi].youtubeId) { T.playing ? nvStop() : nvStart(); return; }
    if (!T.player || !T.ready) return;
    try { T.playing ? T.player.pauseVideo() : T.player.playVideo(); } catch (e) {}
  }
  function onKey(e) {
    if (!T) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return closeTheater(); }
    if (e.key === "Tab") return trap(e);
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const onBtn = e.target && /^(BUTTON|A|SELECT|INPUT)$/.test(e.target.tagName);
    const k = e.key;
    let used = true;
    if (e.target && e.target.classList && e.target.classList.contains("th-zr") && /^Arrow|^Home$|^End$|^Page/.test(k)) return;   // the zoom slider's own keys
    if (k === "+" || k === "=") zoomAround(T.z.s * 1.25, 0, 0);
    else if (k === "-" || k === "_") zoomAround(T.z.s * 0.8, 0, 0);
    else if (k === "0") zoomTo(1, 0, 0);
    else if (k === "ArrowLeft") $("[data-act=prev]", T.el).click();
    else if (k === "ArrowRight") $("[data-act=next]", T.el).click();
    else if (k === "ArrowUp") stepCard(-1);
    else if (k === "ArrowDown") stepCard(1);
    else if ((k === " " || k === "k") && !onBtn) togglePlay();
    else if (k === "f" || k === "F") $("[data-act=flip]", T.el).click();
    else if (k === "/") {}   // the site's search shortcut stays off while the theater is open
    else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  // Keep Tab inside the theater.
  function trap(e) {
    const f = [...T.el.querySelectorAll("button:not([disabled]),a[href],iframe")].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const a = f[0], z = f[f.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    else if (!T.el.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
  }

  window.IBTheater = { mount, unmount };
})();
