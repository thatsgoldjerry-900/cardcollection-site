import sys,json,os,subprocess,numpy as np
from PIL import Image
from scipy import ndimage as ndi
CAT=json.load(open('/home/user/cardcollection-site/data/catalog.json'))['site']
FD=CAT['fanDay']
def sheet(id):
    os.makedirs(os.environ.get('FD_CACHE','.'),exist_ok=True); p=os.path.join(os.environ.get('FD_CACHE','.'),f'sheet_{id}.jpg')
    if not os.path.exists(p): subprocess.run(['curl','-s','-o',p,f'https://lh3.googleusercontent.com/d/{id}=w3000'])
    return Image.open(p).convert('RGB')
def extract(slug,i,thr=0.30,up=3,m=6,te=0,tx=None,rx=0):
    e=FD[slug][i]; im=sheet(e['id']); W,H=im.size; x,y,w,h=e['box']
    a=np.array(im.crop((int(x*W),int(y*H)-te,int((x+w)*W)+rx,int((y+h)*H)))).astype(float)
    L=a.mean(2); chroma=a.max(2)-a.min(2)
    gray=(chroma<28)&(L>85)&(L<190)
    # frame = long thin gray components -> take bbox of largest gray component
    lab,k=ndi.label(ndi.binary_closing(gray,iterations=1),structure=np.ones((3,3)))
    if k==0: return None
    s=ndi.sum(gray,lab,range(1,k+1)); j=int(np.argmax(s))+1
    ys,xs=np.where(lab==j); fy0,fx0,fy1,fx1=ys.min(),xs.min(),ys.max(),xs.max()
    if (fy1-fy0)<0.4*a.shape[0] or (fx1-fx0)<0.4*a.shape[1]: return None
    inter=np.zeros(L.shape,bool); inter[fy0+m:fy1-m,fx0+m:fx1-m]=True
    if te:
        x0_,x1_=tx; inter[max(fy0-te,0):fy0+m+1,x0_:x1_]=True
    if rx: inter[:fy1-25,fx1-m:fx1+rx]=True
    bg=ndi.maximum_filter(L,size=41); bg=ndi.gaussian_filter(bg,10)
    d=np.clip((bg-L)/np.maximum(bg,1),0,1)
    ink=((d>thr)&~(gray&(chroma<28)&(L>110)))&inter
    # drop frame leftovers: thin long straight things touching interior border handled by size
    lab,k=ndi.label(ink,structure=np.ones((3,3)))
    if k==0: return None
    ar=ndi.sum(ink,lab,range(1,k+1)); keep=np.isin(lab,[q+1 for q,v in enumerate(ar) if v>=12])
    if keep.sum()<80: return None
    ys,xs=np.where(keep)
    y0,x0,y1,x1=max(ys.min()-6,0),max(xs.min()-6,0),ys.max()+7,xs.max()+7
    reg=ndi.binary_dilation(keep,iterations=2)
    g=np.clip((d-0.10)/0.40,0,1)*reg*inter
    g=g[y0:y1,x0:x1]
    out=Image.fromarray((255*(1-g)).astype(np.uint8)).resize((g.shape[1]*up,g.shape[0]*up),Image.LANCZOS)
    scan=Image.fromarray(a.astype(np.uint8)).crop((x0,y0,x1,y1)).resize(out.size,Image.LANCZOS)
    touch=(keep[fy0+m:fy0+m+3,:].any() or keep[fy1-m-3:fy1-m,:].any() or keep[:,fx0+m:fx0+m+3].any() or keep[:,fx1-m-3:fx1-m].any())
    return out,scan,dict(area=int(keep.sum()),touch=bool(touch),size=out.size)
if __name__=='__main__':
    for slug in sys.argv[1:]:
        for i in range(len(FD[slug])):
            r=extract(slug,i)
            if r: r[0].save(f'o_{slug}_{i}.png'); r[1].save(f's_{slug}_{i}.png'); print(slug,i,r[2])
            else: print(slug,i,'none')
