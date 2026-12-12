"""Replace an existing neon signature: python3 scripts/fanday/replace_sig.py <slug> <mask.png>
Run from the repo root. Writes the lossless webp, updates "ar" in config/site.json and data/catalog.json,
then run `python3 scripts/split_catalog.py`."""
import sys,re
from PIL import Image
slug,png=sys.argv[1],sys.argv[2]
im=Image.open(png); w,h=im.size
im.convert('RGB').save(f'assets/signatures/{slug}.webp',lossless=True)
ar=f'{w/h:.4f}'
for p in ['config/site.json','data/catalog.json']:
    t=open(p).read()
    t2,n=re.compile(r'("'+re.escape(slug)+r'"[^\n]*?"ar":\s*)[0-9.]+').subn(r'\g<1>'+ar,t,count=1)
    assert n==1,(p,'no entry')
    open(p,'w').write(t2)
print(slug,ar)
