# Fan Day neon signature helpers

Run from the repo root; set `FD_CACHE=<dir>` for the downloaded sheet JPGs (default: current dir).
Needs python3 with numpy, scipy, scikit-image, pillow.

- `fx3.py <slug...>`: `extract(slug, i, thr=0.30, up=3, m=6, te=0, tx=None, rx=0)` crops the slug's box from
  `data/catalog.json` `site.fanDay[slug][i]` (sheet downloaded from `lh3.googleusercontent.com/d/<id>=w3000`),
  removes the gray sheet frame by color, and returns (mask 3x upscaled, 255=white/0=ink; scan crop; info).
  Use `m=0` or `1` so strokes touching the frame stay whole (the default 6 clips them). `te` extends up, `rx` right.
  CLI writes `o_<slug>_<i>.png` (mask) and `s_<slug>_<i>.png` (scan crop).
- `fx4.py`: example of re-extracting with a tighter frame margin.
- `add_sig.py <slug> <mask.png>`: adds a NEW sig entry (after calvin-jones) to config/site.json and data/catalog.json.
- `replace_sig.py <slug> <mask.png>`: overwrites an existing sig and updates `ar`.
- After either: `python3 scripts/split_catalog.py`, then `scripts/sig_check.py`, `sig_missed.py`, `sig_preview.py`.

Cleanup recipes that worked:
- Specks: drop components under ~150px.
- Bumps/spurs: skeletonize, smooth the radius along the skeleton (gaussian sigma ~9), redraw `edt(~skel) <= R`, inside a box only.
- Pale red strokes: gain on pixels near high-saturation ink (`sat=max-min > 45`), ink*2.6.
- Never open with big disks near thin strokes (cuts them); never use deletion rectangles near ink.
