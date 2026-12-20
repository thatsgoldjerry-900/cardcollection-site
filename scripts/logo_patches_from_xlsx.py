#!/usr/bin/env python3
"""Logo Patches chase page (config/site.json chase "logo-patches"): reads Ian's Logo Patches workbook
(columns: College Logo | Have | Notes | Pro Logo | Logo | Have | Notes | Optional Cards | Have | Notes, header on row 7)
and writes data/logo-patches.json, a hand-fed list the site matches against the scans (never touched by build_chases.py).
Usage: python3 scripts/logo_patches_from_xlsx.py logo_patches.xlsx"""
import json, os, re, sys, warnings
import openpyxl
warnings.filterwarnings("ignore")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def sport(n):
    if re.search(r"Elite Extra Edition", n): return "baseball"
    if re.search(r"Isaiah Roby", n): return "basketball"
    return "football"

def main(path):
    ws = openpyxl.load_workbook(path).active
    out = {"_help": "Ian's Logo Patches list (scripts/logo_patches_from_xlsx.py). group: college | pro | optional. 'have' is his Have column.", "cards": []}
    for r in ws.iter_rows(min_row=8, values_only=True):
        for group, (ni, hi, ti, li) in {"college": (0, 1, 2, None), "pro": (3, 5, 6, 4), "optional": (7, 8, 9, None)}.items():
            n = r[ni]
            if not n or not str(n).strip(): continue
            lines = [x.strip() for x in str(n).replace("\t", " ").split("\n") if x.strip()]
            c = {"name": lines[0], "group": group, "have": str(r[hi] or "").strip().lower() == "yes", "sport": sport(lines[0])}
            logo = " · ".join(x for x in ([str(r[li]).strip()] if li is not None and r[li] else []) + lines[1:])
            if logo: c["logo"] = logo
            if r[ti]: c["note"] = str(r[ti]).strip()
            out["cards"].append(c)
    with open(os.path.join(ROOT, "data", "logo-patches.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    print(len(out["cards"]), "cards,", sum(c["have"] for c in out["cards"]), "owned")

main(sys.argv[1])
