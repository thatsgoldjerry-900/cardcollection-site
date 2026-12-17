#!/usr/bin/env python3
"""Pick one Husker card and post it to Instagram (Ian, 2026-12-17).

  python3 scripts/instagram_post.py stage OUTDIR     pick a card, write OUTDIR/post.jpg (watermarked, 4:5), caption.txt, pick.json
  python3 scripts/instagram_post.py publish OUTDIR URL   post OUTDIR's card to Instagram from the public image URL; needs IG_USER_ID, IG_ACCESS_TOKEN
  python3 scripts/instagram_post.py record OUTDIR    add the card to the account's log (config "log", default data/instagram-log.json)

The card list is data/catalog.json, which already leaves out sold/gifted cards and extra copies. The scan is never altered: it is
shown whole on the site's dark Husker-page canvas (#0b0b0c) (Instagram only takes 4:5 to 1.91:1) with the IANBADEER.COM mark drawn as on the site.
Never prints the token. Prints card names only (public data).
"""
import json, os, random, re, sys, time, io
from pathlib import Path
import requests
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CFG_PATH = ROOT / os.environ.get("IG_CONFIG", "config/instagram.json")   # one config per Instagram account
CFG = json.load(open(CFG_PATH))
LOG = ROOT / CFG.get("log", "data/instagram-log.json")   # each account keeps its own no-repeat log
GRAPH = os.environ.get("IG_GRAPH", "https://graph.facebook.com/v21.0")   # EAA tokens from the Unified login setup (no Facebook Page needed)
W, H, PAD = 1080, 1350, 60

def load_log():
    return json.load(open(LOG)) if LOG.exists() else {"posted": []}

def pool(cat):
    p = CFG["pool"]
    cards = cat["cards"]
    if p.get("cardIds"):
        keep = set(p["cardIds"]); out = [c for c in cards if c[0] in keep]
    elif p.get("players"):
        names = [n.lower() for n in p["players"]]
        secs = {i for i, s in enumerate(cat["sections"]) if s["slug"] in p.get("sections", [])}
        out = [c for c in cards if (not secs or c[3] in secs) and any(n in c[2].lower() for n in names)]
    else:
        secs = {i for i, s in enumerate(cat["sections"]) if s["slug"] in p["sections"]}
        out = [c for c in cards if c[3] in secs]
    bad = [w.lower() for w in CFG.get("excludeWords", [])]
    out = [c for c in out if not any(re.search(r"\b" + re.escape(w) + r"\b", c[2], re.I) for w in bad)]
    out = [c for c in out if not re.search(r"\bsold\b|\bgifted to\b", c[2], re.I)]
    if CFG.get("onlyAutos"):
        out = [c for c in out if re.search(r"\bAU\b|Autograph|Signature|Hand Signed", c[2])]
    return out

def pick(cat):
    want = os.environ.get("IG_CARD_ID", "").strip()   # a hand-picked card (workflow input card_id), for tests
    if want:
        for c in cat["cards"]:
            if c[0] == want: return c, 1, 1
        sys.exit("card_id not found in the catalog")
    cards = pool(cat)
    if not cards: sys.exit("The pool is empty: check config/instagram.json")
    done = {p["id"] for p in load_log()["posted"]}
    fresh = [c for c in cards if c[0] not in done]
    if not fresh:   # whole pool posted: start another cycle
        print("pool exhausted: starting a new cycle"); fresh = cards
    return random.choice(fresh), len(cards), len(fresh)

def font(size):
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return ImageFont.load_default()

def watermark(card):
    """Same placement as assets/app.js wmDraw: centered, 69% down, about 56% of the width, see-through gray with a light edge."""
    w, h = card.size
    lay = Image.new("RGBA", card.size, (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    word = "IANBADEER.COM"; size = max(14, int(min(w * 0.565 / (d.textlength(word, font=font(100)) / 100), h * 0.08)))
    f = font(size); x, y = w / 2, h * 0.69; sw = max(2, round(size * 0.05))
    d.text((x, y), word, font=f, anchor="mm", fill=(60, 60, 60, 102), stroke_width=sw, stroke_fill=(255, 255, 255, 107))
    return Image.alpha_composite(card.convert("RGBA"), lay).convert("RGB")

def hexrgb(s): s = s.lstrip("#"); return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))

def caption_name(name):
    # Ian, 2026-12-17: keep the tag codes (AU, MEM, SN25...) in the caption
    # card numbers like #164 or #RBM-HP would become Instagram hashtags: write "No. 164" instead
    name = re.sub(r"(?<!\w)#(?=[A-Za-z0-9])", "No. ", name)
    return re.sub(r"\s{2,}", " ", name).strip(" ,")

def stage(out):
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    cat = json.load(open(ROOT / "data/catalog.json"))
    c, total, left = pick(cat)
    rk = f"?resourcekey={c[1]}" if c[1] else ""
    r = requests.get(f"https://lh3.googleusercontent.com/d/{c[0]}=w1600{rk}", timeout=60); r.raise_for_status()
    card = watermark(Image.open(io.BytesIO(r.content)).convert("RGB"))
    box = (W - 2 * PAD, H - 2 * PAD); k = min(box[0] / card.width, box[1] / card.height)
    on_canvas = card.resize((round(card.width * k), round(card.height * k)), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), hexrgb(CFG.get("background", "#0b0b0c")))
    canvas.paste(on_canvas, ((W - on_canvas.width) // 2, (H - on_canvas.height) // 2))
    canvas.save(out / "post-canvas.jpg", "JPEG", quality=90, optimize=True)
    if CFG.get("canvas", True):
        canvas.save(out / "post.jpg", "JPEG", quality=90, optimize=True)
    else:   # Ian, 2026-12-17: the whole card at its own shape, no canvas (the fallback is the canvas version)
        k2 = min(1, 1350 / card.height); full = card.resize((round(card.width * k2), round(card.height * k2)), Image.LANCZOS) if k2 < 1 else card
        full.save(out / "post.jpg", "JPEG", quality=92, optimize=True)
    cap = CFG["caption"]
    text = "\n\n".join(x for x in [cap.get("intro", ""), caption_name(c[2]), cap.get("footer", ""), " ".join(cap.get("hashtags", []))] if x)
    (out / "caption.txt").write_text(text)
    json.dump({"id": c[0], "name": c[2], "poolSize": total, "unposted": left}, open(out / "pick.json", "w"))
    print(f"picked: {c[2]} ({left} of {total} not yet posted); image {Image.open(out / 'post.jpg').size}")

def publish(out, url, fallback=None):
    tag = CFG.get("account", "")
    sfx = f"_{tag}" if tag else ""
    uid, tok = os.environ.get("IG_USER_ID" + sfx), os.environ.get("IG_ACCESS_TOKEN" + sfx)
    if not (uid and tok): sys.exit(f"IG_USER_ID{sfx} / IG_ACCESS_TOKEN{sfx} missing")
    cap = (Path(out) / "caption.txt").read_text()
    def call(method, path, **data):
        data["access_token"] = tok
        r = (requests.post if method == "post" else requests.get)(f"{GRAPH}/{path}", **({"data": data} if method == "post" else {"params": data}), timeout=60)
        j = r.json()
        if r.status_code >= 400 or "error" in j:
            e = j.get("error", {}); sys.exit(f"Instagram error {e.get('code')}/{e.get('error_subcode')}: {e.get('message')}")
        return j
    def make(u):
        try: cid = call("post", f"{uid}/media", image_url=u, caption=cap)["id"]
        except SystemExit as e: return None, str(e)
        for _ in range(20):   # wait until Instagram has fetched the image
            st = call("get", cid, fields="status_code").get("status_code")
            if st == "FINISHED": return cid, ""
            if st in ("ERROR", "EXPIRED"): return None, f"Instagram could not use the image (status {st})"
            time.sleep(3)
        return None, "Instagram took too long to process the image"
    cid, err = make(url)
    if not cid and fallback:
        print(f"Original-shape image refused ({err}); using the canvas version instead.")
        cid, err = make(fallback)
    if not cid: sys.exit(err)
    if os.environ.get("IG_PROBE") == "1":
        print("probe: Instagram accepted the image; nothing published"); return
    mid = call("post", f"{uid}/media_publish", creation_id=cid)["id"]
    (Path(out) / "media.txt").write_text(mid)
    print("published, media id", mid)

def record(out):
    p = json.load(open(Path(out) / "pick.json"))
    log = load_log(); log["posted"].append({"id": p["id"], "name": p["name"], "date": time.strftime("%Y-%m-%d %H:%M", time.gmtime()) + " UTC"})
    json.dump(log, open(LOG, "w"), indent=1); open(LOG, "a").write("\n")

if __name__ == "__main__":
    a = sys.argv[1:]
    if not CFG.get("enabled", True): sys.exit("Instagram posting is turned off in config/instagram.json")
    if a[:1] == ["stage"]: stage(a[1])
    elif a[:1] == ["publish"]: publish(a[1], a[2], a[3] if len(a) > 3 else None)
    elif a[:1] == ["record"]: record(a[1])
    else: sys.exit(__doc__)
