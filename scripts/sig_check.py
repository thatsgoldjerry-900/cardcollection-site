#!/usr/bin/env python3
"""Neon signature gate (see CLAUDE.md, "Neon signature workflow"): measures a cleaned signature image
(black ink on white, assets/signatures/*.webp) before it ships. Prints, per file:
  width  p10 / p50 / p90 of the stroke width along the skeleton (px) and spread = p90/p10 (even pen width => low)
  parts  connected pieces; specks = pieces under 0.5% of the ink (stray marks to remove or justify)
  panel  stroke width as drawn in the 130px-tall, ~330px-wide panel (tall or thin-lined signatures turn hairline and look broken)
  rough  edge roughness (perimeter vs a smoothed copy); high = ragged or nibbled edges
Flags: THIN (<3.5 px in the panel), SPREAD (>2.6: strokes jump between thick and thin), SPECKS, ROUGH (>1.35).
Usage: python3 scripts/sig_check.py assets/signatures/sam-koch.webp [...]   (no args = every file in assets/signatures)
Passing is necessary, not sufficient: still overlay the result on the scan and tick off every stroke."""
import sys, glob
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
from skimage.measure import perimeter

def check(path):
    im = Image.open(path).convert("L"); ow, oh = im.size
    s = 1000 / max(im.size)
    if s < 1: im = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    m = np.array(im) < 128
    area = m.sum()
    dist = ndi.distance_transform_edt(m)
    sk = skeletonize(m)
    w = 2 * dist[sk]
    # ignore stroke ends and crossings: keep the middle 80% of samples
    p10, p50, p90 = np.percentile(w, [10, 50, 90])
    lab, n = ndi.label(m, structure=np.ones((3, 3)))
    sz = ndi.sum(m, lab, range(1, n + 1))
    specks = int((sz < 0.005 * area).sum())
    sm = np.array(Image.fromarray((m * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(3)).point(lambda v: 255 if v > 128 else 0)) > 0
    rough = perimeter(m) / max(perimeter(sm), 1)
    spread = p90 / max(p10, 0.5)
    panel = (w.mean() / max(s if s < 1 else 1, 1e-9)) * min(130 / oh, 330 / ow)
    flags = [f for f, bad in (("THIN", panel < 3.5), ("SPREAD", spread > 2.6), ("SPECKS", specks > 0), ("ROUGH", rough > 1.35)) if bad]
    print(f"{path.split('/')[-1]:28s} width {p10:4.1f}/{p50:4.1f}/{p90:4.1f} spread {spread:4.2f}  panel {panel:3.1f}px  parts {n:2d} specks {specks}  rough {rough:4.2f}  {' '.join(flags) or 'ok'}")

if __name__ == "__main__":
    for p in (sys.argv[1:] or sorted(glob.glob("assets/signatures/*.webp"))): check(p)
