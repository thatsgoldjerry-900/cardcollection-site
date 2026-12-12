import sys,numpy as np
from PIL import Image
from scipy import ndimage as ndi
import fx3
def run(slug,m,chmin=40):
    e=fx3.FD[slug][0]; im=fx3.sheet(e['id']); W,H=im.size; x,y,w,h=e['box']
    a=np.array(im.crop((int(x*W),int(y*H),int((x+w)*W),int((y+h)*H)))).astype(float)
    # reuse extract for geometry, then rebuild with chroma rule in the band
    r=fx3.extract(slug,0,m=m)
    return r
for slug,m in [('corey-collier',0),('dante-dowdell',1),('decoldest-crawford',1)]:
    r=run(slug,m); r[0].save(f'n_{slug}.png'); r[1].save(f'ns_{slug}.png'); print(slug,r[2])
