#!/usr/bin/env python3
"""Preview sheet for a cleaned neon signature, to show Ian in the chat right after pushing (CLAUDE.md, gate (g)).
Usage: python3 scripts/sig_preview.py assets/signatures/<slug>.webp OUT.png [scan_crop.png]
Draws: [scan crop (optional)] | red neon on black at the blown-up size, and the neon panel at its real 130px height underneath.
Approximation of the site's sign (the page draws it live); it shows shape, completeness and pen weight, not the exact glow."""
import sys
import numpy as np
from PIL import Image, ImageFilter

def neon(path, h):
    im = Image.open(path).convert("L")
    im = im.resize((max(1, round(im.width * h / im.height)), h), Image.LANCZOS)
    ink = 1 - np.array(im).astype(float) / 255
    a = Image.fromarray((ink * 255).astype("uint8"))
    glow = a.filter(ImageFilter.GaussianBlur(max(2, h // 40)))
    g = np.array(glow).astype(float) / 255
    out = np.zeros((h, im.width, 3))
    out[..., 0] = np.clip(0.9 * g * 1.6 + ink, 0, 1)
    out[..., 1] = np.clip(ink * 0.35 + g * 0.1, 0, 1)
    out[..., 2] = np.clip(ink * 0.35 + g * 0.1, 0, 1)
    out = out * 255
    out[..., 1:] += 0  # red core, white-hot center
    return Image.fromarray(out.astype("uint8"))

if __name__ == "__main__":
    sig, out = sys.argv[1], sys.argv[2]
    scan = Image.open(sys.argv[3]).convert("RGB") if len(sys.argv) > 3 else None
    big = neon(sig, 420)
    small = neon(sig, 130)
    parts = [big]
    if scan:
        scan = scan.resize((round(scan.width * 420 / scan.height), 420), Image.LANCZOS)
        parts = [scan, big]
    W = sum(p.width for p in parts) + 10 * (len(parts) - 1)
    sheet = Image.new("RGB", (max(W, small.width + 20), 420 + 130 + 30), (12, 12, 12))
    x = 0
    for p in parts:
        sheet.paste(p, (x, 0)); x += p.width + 10
    sheet.paste(small, (10, 440))
    sheet.save(out)
    print(out, sheet.size)
