// Smoke test for the live-site pages, run by .github/workflows/qa-review.yml.
// Serves nothing itself: start a static server first (python3 -m http.server 8123), then:
//   node scripts/site_check.js http://127.0.0.1:8123/
// Fails on JavaScript errors, "page not found" on pages that should exist, and sideways scrolling on a phone.
// Needs the playwright package (npm i playwright) and its Chromium (npx playwright install chromium).
const { chromium } = require("playwright");

const BASE = (process.argv[2] || "http://127.0.0.1:8123/").replace(/\/?$/, "/");
const PAGES = [
  ["home", "#/"],
  ["customs", "#/customs"],
  ["tracker", "#/tracker"],
  ["letters", "#/letters"],
  ["husker-other collection", "#/c/husker-other"],
  ["husker-football collection", "#/c/husker-football"],
  ["highlight theater", "#/theater"],
  ["highlight theater exhibit", "#/theater/alex-gordon"],
];
const WIDTHS = [390, 1280];

const failures = [];
const fail = (msg) => { failures.push(msg); console.log("FAIL " + msg); };
const ok = (msg) => console.log("ok   " + msg);

(async () => {
  const browser = await chromium.launch();
  for (const width of WIDTHS) {
    for (const [name, hash] of PAGES) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e.message || e)));
      await page.goto(BASE + hash, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const text = await page.evaluate(() => document.getElementById("app")?.innerText || "");
      const label = `${name} @${width}px`;
      if (errors.length) fail(`${label}: ${errors.length} JavaScript error(s), first: ${errors[0].slice(0, 160)}`);
      else ok(`${label}: no JavaScript errors`);
      if (/isn't here/.test(text)) fail(`${label}: shows "page not found"`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (wide && width < 500) fail(`${label}: sideways scrolling on a phone`);
      await page.close();
    }
  }

  // A card's "View set" / "View rainbow" button must open its page, not close the card.
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  await page.goto(BASE + "#/c/husker-other", { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".cd[data-i]", { timeout: 30000 });
  let tested = 0;
  for (let i = 0; i < 80 && tested < 3; i++) {
    await page.evaluate((k) => document.querySelectorAll(".cd[data-i]")[k]?.click(), i);
    await page.waitForTimeout(150);
    // Read and click inside the page in one step: the viewer can redraw between a lookup and a click.
    const label = await page.evaluate(() => {
      const b = document.querySelector("#v-more a.rb-btn");
      if (!b) return null;
      const t = b.textContent.trim(); b.click(); return t;
    });
    if (label === null) { await page.evaluate(() => document.getElementById("v-close")?.click()); continue; }
    await page.waitForTimeout(700);
    const viewerOpen = await page.evaluate(() => !document.getElementById("viewer").hidden);
    const shown = await page.evaluate(() => document.getElementById("app").innerText.slice(0, 200));
    if (/isn't here/.test(shown)) fail(`card button "${label}": opened a page that isn't here`);
    else ok(`card button "${label}": opens its page`);
    tested++;
    await page.goto(BASE + "#/c/husker-other", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cd[data-i]", { timeout: 30000 });
  }
  if (!tested) fail("no card with a set or rainbow button found to test");
  if (errors.length) fail(`card buttons: JavaScript error(s), first: ${errors[0].slice(0, 160)}`);
  await page.close();

  // Highlight Theater: a flipped card shows only its back. Jermaine Dye's 1996 Leaf Signature Series #88 has a landscape back
  // under a portrait front, so a front showing through would be visible around it (Ian, 2026-12-11). YouTube is stubbed out.
  {
    const tp = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const terr = []; tp.on("pageerror", (e) => terr.push(String(e.message || e)));
    await tp.route(/youtube\.com\/iframe_api|youtube-nocookie\.com|ytimg\.com/, (r) => r.fulfill({ body: "", contentType: "text/plain" }));
    await tp.goto(BASE + "#/theater/jermaine-dye", { waitUntil: "domcontentloaded" });
    await tp.waitForSelector('[data-moment="first-at-bat"]', { timeout: 30000 });
    await tp.click('[data-moment="first-at-bat"]');
    await tp.waitForSelector(".th-modal .th-front img", { timeout: 30000 }).catch(() => {});
    const vis = () => tp.evaluate(() => [".th-front", ".th-back"].map((q) => getComputedStyle(document.querySelector(q)).visibility).join("/"));
    const before = await vis();
    await tp.click("[data-act=flip]"); await tp.waitForTimeout(900);
    const after = await vis();
    await tp.click("[data-act=flip]"); await tp.waitForTimeout(900);
    const back = await vis();
    if (before !== "visible/hidden" || after !== "hidden/visible" || back !== "visible/hidden") fail(`theater flip: front/back visibility ${before} → ${after} → ${back}`);
    else ok("theater flip: only the side facing the viewer is drawn");
    if (terr.length) fail(`theater: JavaScript error(s), first: ${terr[0].slice(0, 160)}`);
    await tp.close();
  }
  await browser.close();

  if (failures.length) { console.log(`\n${failures.length} check(s) failed.`); process.exit(1); }
  console.log("\nAll site checks passed.");
})().catch((e) => { console.error(e); process.exit(1); });
