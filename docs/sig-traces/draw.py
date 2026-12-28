import json,math,sys
import numpy as np
from PIL import Image,ImageDraw
from grid import W
R='/home/user/cardcollection-site/assets/signatures/'
F=json.load(open('/tmp/claude-0/s/267329601244/scratchpad/lvl/final.json'))
def cr(p,n=40):
    if len(p)<2: return p*2
    q=[p[0]]+p+[p[-1]];out=[]
    for i in range(1,len(q)-2):
        a,b,c,d=map(np.array,q[i-1:i+3])
        # centripetal Catmull-Rom
        t0=0;t1=t0+max(np.linalg.norm(b-a),1e-3)**.5;t2=t1+max(np.linalg.norm(c-b),1e-3)**.5;t3=t2+max(np.linalg.norm(d-c),1e-3)**.5
        for t in np.linspace(t1,t2,n):
            A1=(t1-t)/(t1-t0)*a+(t-t0)/(t1-t0)*b;A2=(t2-t)/(t2-t1)*b+(t-t1)/(t2-t1)*c;A3=(t3-t)/(t3-t2)*c+(t-t2)/(t3-t2)*d
            B1=(t2-t)/(t2-t0)*A1+(t-t0)/(t2-t0)*A2;B2=(t3-t)/(t3-t1)*A2+(t-t1)/(t3-t1)*A3
            out.append(tuple((t2-t)/(t2-t1)*B1+(t-t1)/(t2-t1)*B2))
    return out
def parse(txt):
    # each line: one pen stroke "x,y x,y ..."; "|" splits a sharp corner; "dot x,y" for dots
    S=[]
    for l in txt.strip().split('\n'):
        l=l.strip()
        if not l or l[0]=='#': continue
        if l.startswith('dot'):
            x,y=map(float,l.split()[1].split(','));S.append([(x,y),(x+1,y+1)]);continue
        path=[]
        for seg in l.split('|'):
            pts=[tuple(map(float,v.split(','))) for v in seg.split()]
            if path: pts=[path[-1]]+pts
            path+=cr(pts)
        S.append(path)
    return S
def poly(d,pts,w,f):
    r=w*f/2;last=None
    for x,y in pts:
        x*=f;y*=f
        if last is None or math.hypot(x-last[0],y-last[1])>.6:
            if last:
                k=int(math.hypot(x-last[0],y-last[1])/.8)+1
                for j in range(1,k+1):
                    u=last[0]+(x-last[0])*j/k;v=last[1]+(y-last[1])*j/k;d.ellipse([u-r,v-r,u+r,v+r],fill=0)
            else: d.ellipse([x-r,y-r,x+r,y+r],fill=0)
            last=(x,y)
def make(s,txt,w,save=False,ang=None,H=600):
    S=parse(txt)
    a=Image.open(W+s+'_scan.png').convert('RGB')
    # overlay: centerline on scan
    o=a.copy();d=ImageDraw.Draw(o)
    for st in S: d.line(st,fill=(0,255,0),width=max(2,a.width//400))
    ang=F.get(s,0) if ang is None else ang
    if abs(ang)<=3: ang=0
    t=math.radians(ang);c,sn=math.cos(t),math.sin(t)
    T=[[(x*c-y*sn,x*sn+y*c) for x,y in st] for st in S]
    xs=[p[0] for st in T for p in st];ys=[p[1] for st in T for p in st]
    x0,y0=min(xs)-w/2,min(ys)-w/2;bw,bh=max(xs)-x0+w/2,max(ys)-y0+w/2
    f=min((H-29)/bh,1400/bw)*4
    im=Image.new('L',(int(bw*f)+1,int(bh*f)+1),255);d=ImageDraw.Draw(im)
    for st in T: poly(d,[(x-x0,y-y0) for x,y in st],w,f)
    im=im.resize((im.width//4,im.height//4),Image.LANCZOS)
    out=Image.new('L',(im.width+29,im.height+29),255);out.paste(im,(14,14))
    out=out.convert('RGB')
    out.save(s+'.webp',lossless=True)
    if save: out.save(R+s+'.webp',lossless=True)
    Hs=700
    A=o.resize((int(o.width*Hs/o.height),Hs),3);B=out.resize((int(out.width*Hs/out.height),Hs),3)
    C=Image.new('RGB',(A.width+B.width+20,Hs),'red');C.paste(A,(0,0));C.paste(B,(A.width+20,0));C.save(s+'-c.png')
