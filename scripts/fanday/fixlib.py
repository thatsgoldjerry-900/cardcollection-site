import numpy as np
from PIL import Image
from scipy import ndimage as nd
from skimage.morphology import disk, binary_closing, binary_opening
F='/tmp/claude-0/s/450255503986/scratchpad/fs/'
def load(n): return np.array(Image.open(F+f'o5_{n}.png').convert('L')).astype(float)
def save(n,a,tag='o6'): Image.fromarray(np.clip(a,0,255).astype(np.uint8)).save(F+f'{tag}_{n}.png')
def soft(m,sig=1.0): return 255-nd.gaussian_filter(m.astype(float),sig)*255
def view(n,a,box=None,name=None,scale=3):
    s=Image.open(F+f's5_{n}.png').convert('RGB');o=Image.fromarray(np.clip(a,0,255).astype(np.uint8)).convert('RGB')
    if box: s=s.crop(box);o=o.crop(box)
    w,h=s.size;s=s.resize((w*scale,h*scale),Image.LANCZOS);o=o.resize((w*scale,h*scale),Image.LANCZOS)
    c=Image.new('RGB',(w*scale*2+6,h*scale),'red');c.paste(s,(0,0));c.paste(o,(w*scale+6,0))
    c.save(f'/tmp/claude-0/s/450255503986/scratchpad/{name or "v_"+n}.png')
