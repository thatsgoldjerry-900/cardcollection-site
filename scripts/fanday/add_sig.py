import sys,re,json
from PIL import Image
slug,src=sys.argv[1],sys.argv[2]
p='assets/signatures/%s.webp'%slug
Image.open(src).save(p,lossless=True)
w,h=Image.open(p).size;ar=round(w/h,4)
e={"src":p,"box":[0,0,1,1],"ar":ar,"ink":"black","t":120,"grow":0,"minArea":0.0002}
t=open('config/site.json').read()
assert '"%s": {"src"'%slug not in t
a=[l for l in t.split('\n') if l.startswith('    "calvin-jones": {')][0]+'\n'
t=t.replace(a,a+'    "%s": {"src": "%s", "box": [0, 0, 1, 1], "ar": %s, "ink": "black", "t": 120, "grow": 0, "minArea": 0.0002},\n'%(slug,p,ar));open('config/site.json','w').write(t)
c=open('data/catalog.json').read()
m=re.search(r'"calvin-jones":\{[^}]*\}',c)
c=c[:m.end()]+',"%s":%s'%(slug,json.dumps(e,separators=(',',':')))+c[m.end():];open('data/catalog.json','w').write(c)
json.load(open('data/catalog.json'));json.load(open('config/site.json'))
