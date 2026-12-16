#!/usr/bin/env python3
"""Make the site-wide link preview (assets/preview.jpg, 2400x1260): "Pro Huskers", four hand-picked cards, shown when
someone shares ianbadeer.com (Ian's design, 2026-12-16; the cards carry no watermark here, his call for this image).
Scans come from Drive at 1600px and are shown unchanged. Run by hand to change the cards or wording:
    python3 scripts/make_site_preview.py
Then re-scrape the link in Facebook's Sharing Debugger (bump ?v= on og:image in index.html and scripts/build_static_pages.py)."""
import os, tempfile
import io, urllib.request

from PIL import Image, ImageDraw, ImageFont, ImageFilter
W,H=2400,1260
F=lambda n,s: ImageFont.truetype(f"/usr/share/fonts/opentype/inter/{n}.otf", s)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp()
IDS={"gordon":"1pWwbBsyXvk94RykGa6A7llCgNXlF9-MV","frazier":"1EoA3Nh1bV6KM8O0AcwE65oY4kCPKrC5r","dye":"1evJF67JYT5w4RzI4DhWHlVP5Ov5lCwlL","rodroz":"1um9GjDVBsb4QQcvaPiIjeC1p5AoyhnFg","burk":"132GoTH-e7kKHMUhhzD13g7kTyBgV8mA_","fraz1f":"18OoO1pFWuAnDOnW2IJdNKT5ikHJXsV95","gord06":"1MQJHFo2kt9KfFZ-9OZhKCb1PXD8gJNVi","schw":"1VmaBTKNtHOGSGP-NfU80-VOo6VAfbCEK"}
def card(k):
    p=os.path.join(TMP,f"{k}.png")
    if not os.path.exists(p):
        u=f"https://lh3.googleusercontent.com/d/{IDS[k]}=w1600"
        Image.open(io.BytesIO(urllib.request.urlopen(u,timeout=60).read())).convert("RGB").save(p)
    return Image.open(p).convert("RGB")
def bg(kind):
    im=Image.new("RGB",(W,H),(6,8,16)); px=im.load()
    import numpy as np
    y,x=np.mgrid[0:H,0:W]
    r=np.clip(1-((x/W)*0.9+(1-y/H)*0.3),0,1)**1.6   # red glow bottom-left
    b=np.clip(((x/W)*0.9+(1-y/H)*0.5)-0.55,0,1)**1.2  # blue glow top-right
    a=np.zeros((H,W,3),float)+[6,8,16]
    a+=r[...,None]*np.array([95,14,26]); a+=b[...,None]*np.array([14,50,120])
    return Image.fromarray(np.clip(a,0,255).astype("uint8"))
def wm(c):
    """discreet IANBADEER.COM watermark across the lower card area (display only)"""
    o=Image.new("RGBA",c.size,(0,0,0,0)); d=ImageDraw.Draw(o); f=F("Inter-Bold",max(14,c.width//11))
    t="IANBADEER.COM"; w=d.textlength(t,font=f)
    d.text(((c.width-w)/2,c.height*0.80),t,font=f,fill=(255,255,255,70))
    return Image.alpha_composite(c.convert("RGBA"),o).convert("RGB")
def place(im,c,h,x,y,rot=0,shadow=True):
    c=c.resize((round(c.width*h/c.height),h),Image.LANCZOS).convert("RGBA")
    m=Image.new("L",c.size,255)
    if rot: c=c.rotate(rot,expand=True,resample=Image.BICUBIC); m=Image.new("L",c.size,0); m.paste(c.split()[3],(0,0))
    if shadow:
        s=Image.new("RGBA",(c.width+160,c.height+160),(0,0,0,0)); s.paste((0,0,0,200),(80,80),m)
        s=s.filter(ImageFilter.GaussianBlur(28)); im.paste(s,(x-80+10,y-80+26),s)
    im.paste(c,(x,y),c if rot else None)
def wordmark(d,x,y,size):
    f=F("Inter-ExtraBold",size); d.text((x,y),"IAN",font=f,fill=(255,255,255))
    d.text((x+d.textlength("IAN",font=f),y),"BADEER",font=f,fill=(102,160,255))
def A():
    im=bg("a"); d=ImageDraw.Draw(im); wordmark(d,150,310,190)
    d.text((150,560),"Card collection",font=F("Inter-Bold",84),fill=(255,255,255))
    for i,t in enumerate(["Alex Gordon & Jermaine Dye","Super Collections","Nebraska Cornhuskers &","Kansas City Royals"]): d.text((150,720+i*84),t,font=F("Inter-Medium",64),fill=(205,208,222))
    d.text((150,1110),"IANBADEER.COM",font=F("Inter-Bold",58),fill=(255,90,90))
    place(im,card("gordon"),600,1450,200); place(im,card("frazier"),800,1830,430); return im
def B():
    im=bg("b"); d=ImageDraw.Draw(im)
    f=F("Inter-ExtraBold",190); w=d.textlength("IANBADEER",font=f); x=(W-w)/2; wordmark(d,x,80,190)
    t="Card Collection  ·  Huskers  ·  Royals  ·  Super Collections"; f2=F("Inter-Medium",62); d.text(((W-d.textlength(t,font=f2))/2,330),t,font=f2,fill=(205,208,222))
    ch=720; place(im,card("dye"),ch,560,470,-6); place(im,card("frazier"),ch+60,1000,450,0); place(im,card("gordon"),460,1500,560,5)
    f3=F("Inter-Bold",56); t="IANBADEER.COM"; d.text((W-d.textlength(t,font=f3)-90,H-100),t,font=f3,fill=(255,90,90)); return im
def shadowtext(im,xy,t,f,fill,r=10,a=190):
    o=Image.new("RGBA",im.size,(0,0,0,0)); ImageDraw.Draw(o).text((xy[0]+4,xy[1]+8),t,font=f,fill=(0,0,0,a)); o=o.filter(ImageFilter.GaussianBlur(r)); im.paste(o,(0,0),o)
    ImageDraw.Draw(im).text(xy,t,font=f,fill=fill)
def C():
    im=bg("c"); d=ImageDraw.Draw(im)
    f=F("Inter-ExtraBold",250); x=150
    shadowtext(im,(x,40),"Pro ",f,(255,255,255)); shadowtext(im,(x+d.textlength("Pro ",font=f),40),"Huskers",f,(255,105,105))
    shadowtext(im,(156,330),"AUTOS  ·  BIOS  ·  CARDS",F("Inter-ExtraBold",104),(255,255,255))
    ks=["fraz1f","burk","schw","gord06"]; gap=56
    asp=sum(card(k).width/card(k).height for k in ks); h=min(640,int((W-2*110-gap*3)/asp))
    ws=[round(card(k).width*h/card(k).height) for k in ks]; x=(W-(sum(ws)+gap*3))//2; y=482
    print("card height",h,"widths",ws)
    for k,w in zip(ks,ws):
        place(im,card(k),h,x,y); x+=w+gap
    d=ImageDraw.Draw(im); f3=F("Inter-ExtraBold",64); t="IANBADEER.COM"
    shadowtext(im,(W-d.textlength(t,font=f3)-110,H-105),t,f3,(150,195,255)); return im
im = C()
out = os.path.join(ROOT, "assets", "preview.jpg")
im.save(out, quality=86, optimize=True, progressive=True)
print(f"{out}: {im.size}, {os.path.getsize(out) // 1024} KB")
