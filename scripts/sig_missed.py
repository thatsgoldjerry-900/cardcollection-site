#!/usr/bin/env python3
"""Neon signature "chopped ink" gate (see CLAUDE.md, neon signature workflow, gate (h)).
sig_check.py measures a mask that is already cut, so it cannot see a stroke that was chopped. This compares the
cleaned image with the scan crop it came from (same crop, same size: the <slug>_scan.png that is saved beside the
extraction, or any crop of the scan resized to the signature's bounding box plus margin) and reports:
  MISSED   ink-colored scan pixels outside the mask that touch or sit next to it (a chopped stroke end, a dropped
           tittle, a lost loop). Needs: a blob of >= 40 px within 12 px of the mask. Painted magenta in the overlay.
  EDGE     the mask comes within 6 px of an edge where the scan crop is black padding, i.e. the extraction box ended
           there and the ink may continue past it. Widen the box.
Ink = clearly darker than the paper (median color) by luminance, or clearly different in color (red / blue ink).
Usage: python3 scripts/sig_missed.py assets/signatures/<slug>.webp <scan-crop>.png [overlay.png]
Exit status 1 on any flag. Look at the overlay: magenta is ink that the signature is missing. Legit drops (specks,
printed text, card frame, a neighbor's signature) must be named to Ian, not ignored."""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

def check(sig_path, scan_path, out=None):
    sig = Image.open(sig_path).convert("L")
    scan = Image.open(scan_path).convert("RGB").resize(sig.size, Image.LANCZOS)
    m = np.array(sig) < 128
    a = np.array(scan).astype(float)
    pad = a.max(-1) < 12                                  # black padding outside the extraction box
    pad = ndi.binary_opening(pad, structure=np.ones((3, 3)))
    ok = ~pad
    med = np.array([np.median(a[..., c][ok & ~ndi.binary_dilation(m, iterations=12)]) for c in range(3)])
    lum = a.mean(-1); lum_med = med.mean()
    dist = np.sqrt(((a - med) ** 2).sum(-1))
    ink = ok & ((lum < lum_med - 60) | (dist > 110))
    ink = ndi.binary_opening(ink, structure=np.ones((2, 2)))
    near = ndi.binary_dilation(m, iterations=12)
    miss = ink & ~ndi.binary_dilation(m, iterations=5)
    lab, n = ndi.label(miss, structure=np.ones((3, 3)))
    flags, bad = [], np.zeros_like(m)
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        blob = lab == i
        if blob.sum() >= 40 and (blob & near).any():
            bad |= blob
            flags.append((int(blob.sum()), (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)))
    edge = []
    h, w = m.shape
    for name, side_pad, d in (("top", pad[:3].mean(0), lambda: m[:8].any(0)), ("bottom", pad[-3:].mean(0), lambda: m[-8:].any(0)),
                              ("left", pad[:, :3].mean(1), lambda: m[:, :8].any(1)), ("right", pad[:, -3:].mean(1), lambda: m[:, -8:].any(1))):
        if ((side_pad > .5) & d()).any(): edge.append(name)
    if out:
        o = np.array(scan).copy(); o[ndi.binary_dilation(m & ~ndi.binary_erosion(m))] = [0, 160, 255]; o[bad] = [255, 0, 255]
        Image.fromarray(np.concatenate([np.array(scan), o], 1)).save(out)
    return flags, edge

if __name__ == "__main__":
    if len(sys.argv) < 3: sys.exit(__doc__)
    flags, edge = check(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    name = sys.argv[1].split("/")[-1]
    out = []
    if flags: out.append("MISSED " + "; ".join(f"{n}px at {b}" for n, b in flags[:6]))
    if edge: out.append("EDGE " + "/".join(edge))
    print(f"{name:28s} " + (" ".join(out) if out else "ok: no ink missed, no box edge touched"))
    sys.exit(1 if out else 0)
