"""Tender / a kinetic engraving. Layout coordinates are in 600 x 1066 2/3 units."""
import argparse,bisect,functools,json,math,os,random,subprocess,time
from pathlib import Path
import numpy as np
import skia as sk
from PIL import Image
from math import sin,cos,pi,exp
P=Path(__file__).resolve().parent;os.chdir(P)
H=3200/3;TAU=2*pi; BPM=99; BAR=240/BPM
args=argparse.ArgumentParser()
args.add_argument('--width',type=int,default=2160);args.add_argument('--fps',type=int,default=60)
args.add_argument('--silent',action='store_true');args.add_argument('--stills',action='store_true');args.add_argument('--start',type=float,default=0);args.add_argument('--seconds',type=float,default=60);args.add_argument('--out',default='Tender.mp4')
a=args.parse_args(); W=a.width; HH=round(W*16/9);S=W/600
cues=json.load(open('cues_r3.json'));starts=[q['start'] for q in cues]; bands=np.load('bands.npy')
fonts={'display':'BarlowCondensed-BlackItalic.ttf','cond':'BarlowCondensed-SemiBold.ttf','serif':'/usr/share/fonts/opentype/urw-base35/NimbusRoman-BoldItalic.otf','roman':'/usr/share/fonts/opentype/urw-base35/NimbusRoman-Regular.otf','mono':'/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'}
types={k:sk.Typeface.MakeFromFile(f) for k,f in fonts.items()}
@functools.lru_cache(maxsize=1800)
def font(face,size):
 f=sk.Font(types[face],size);f.setEdging(sk.Font.Edging.kAntiAlias);f.setSubpixel(True);return f
def co(h):return int('ff'+h,16) if len(h)==6 else int(h,16)
@functools.lru_cache(maxsize=4000)
def paint(h,w=0):
 p=sk.Paint(Color=co(h),AntiAlias=True)
 if w:p.setStyle(sk.Paint.kStroke_Style);p.setStrokeWidth(w);p.setStrokeJoin(sk.Paint.kRound_Join)
 return p
def rect(x,y,w,h,col,stroke=0):c.drawRect(sk.Rect.MakeXYWH(x,y,w,h),paint(col,stroke))
def oval(x,y,rx,ry,col,stroke=0):c.drawOval(sk.Rect.MakeLTRB(x-rx,y-ry,x+rx,y+ry),paint(col,stroke))
def line(x,y,u,v,col,w=1):c.drawLine(x,y,u,v,paint(col,w))
def path(pts,col,sw=0,close=True):
 p=sk.Path();p.addPoly(pts,close);c.drawPath(p,paint(col,sw))
def bez(segments,col,sw=0,close=True):
 p=sk.Path();p.moveTo(*segments[0])
 for seg in segments[1:]:
  if len(seg)==6:p.cubicTo(*seg)
  else:p.lineTo(*seg)
 if close:p.close()
 c.drawPath(p,paint(col,sw))
def txt(x,y,string,sz,face,col,align='center',maxw=None,stroke=0):
 f=font(face,round(sz,2));w=f.measureText(string);scale=min(1,maxw/max(w,.01)) if maxw else 1
 c.save();c.translate(x,y);c.scale(scale,1);c.drawString(string,0 if align=='left' else -w if align=='right' else -w/2,0,f,paint(col,stroke));c.restore()
def star(x,y,r,col,n=4,inner=.23,ang=-pi/2):
 path([(x+r*(1 if i%2==0 else inner)*cos(ang+pi*i/n),y+r*(1 if i%2==0 else inner)*sin(ang+pi*i/n)) for i in range(n*2)],col)
def arcwords(x,y,r,s,sz,col,angle,extent):
 for i,ch in enumerate(s):
  h=angle+extent*i/max(1,len(s)-1);c.save();c.translate(x+r*sin(h),y-r*cos(h));c.rotate(h*180/pi);txt(0,0,ch,sz,'mono',col);c.restore()
def seal(x,y,r,ink,ground,num='1'):
 oval(x,y,r,r,ink);oval(x,y,r*.91,r*.91,ground);oval(x,y,r*.81,r*.81,ink,1);txt(x,y+r*.48,num,r*1.5,'serif',ink)
# Paper, dark ink, security ink, fluorescent plate, foil, overprint.
palettes=[('E7E1BD','112D27','3D775B','DEFB4A','FFF7DB','B7BA8E'),('F9AB41','281B2B','A6492B','E9FF68','FFF1CA','E48B3B'),('C2EF8C','162F31','3E7964','FE6D4D','F4FFE1','A2D478'),('14172F','EEE3BC','676AA5','B7A8F4','FFF3C6','282B4C'),('211D42','F9DCB5','8277B2','FFA982','F4E2FA','393353'),('FF7550','391831','AE4042','E5FD6C','FFF1D1','E95B42')]
titles=['THE LIVING MINT','OVERDRIVE','THE PRESS','NIGHT SHIFT','AFTERIMAGE','REISSUE']
def scene(bar):
 if bar<2:return 0
 if bar<4:return 1
 if bar<6:return 0
 if bar<8:return 1
 if bar<12:return 2
 if bar<16:return 3
 if bar<20:return 4
 return 5
# Raster cache for intricate static engraved plates, at the actual delivery resolution.
def layer(w,h,fn):
 global c
 hold=c;surf=sk.Surface(round(w*S),round(h*S));c=surf.getCanvas();c.clear(sk.ColorTRANSPARENT);c.scale(S,S);fn();img=surf.makeImageSnapshot();c=hold;return img
sample=sk.SamplingOptions(sk.FilterMode.kLinear)
def sprite(img,x,y,w,h):
 c.drawImageRect(img,sk.Rect.MakeXYWH(x,y,w,h),sample)
def background(k):
 paper,ink,sec,pop,white,dim=palettes[k];c.clear(co(paper));night=k in (3,4)
 rng=random.Random(127+k)
 # Curved field lines are individually engraved; spacing breathes around the center.
 for j in range(105):
  yy=66+j*9.0;pts=[]
  for x in range(17,589,5):
   bend=sin(x*.011+j*.039+k)*(.6+.4*sin(j*.09))*23+sin(x*.024-j*.118)*5
   pts.append((x,yy+bend))
  path(pts,dim,.55,False)
 # Interference corner fans, star atlas, and positional cross hairs.
 for side in (0,1):
  c.save();c.translate(600*side,0);c.scale(1-2*side,1)
  for i in range(16):
   bez([(19,185+i*5),(20+i*4,88,75+i*3,94,178+i*4,85)],sec,.55,False)
   bez([(20,891-i*4),(28+i*2,963,124,966-i*2,188+i*4,971)],sec,.55,False)
  c.restore()
 for i in range(235):
  x,y=rng.uniform(22,578),rng.uniform(94,966)
  if night:
   if i%12==0:star(x,y,rng.uniform(1.8,4),white)
   else:oval(x,y,.63,.63,white)
  else:line(x,y,x+rng.uniform(.5,2.5),y+.3,dim,.55)
 for mm in (12,16,21):
  rect(mm,mm,600-2*mm,H-2*mm,ink,1.3 if mm==12 else .55)
 for y in (78,985):
  line(24,y,576,y,ink,1.2);line(24,y+3,576,y+3,sec,.5)
 for x in (35,565):
  for y in (35,1030):
   oval(x,y,5,5,sec,.7);line(x-8,y,x+8,y,sec,.8);line(x,y-8,x,y+8,sec,.8)
 txt(38,60,'100 GECS',19,'cond',ink,'left')
 txt(300,58,'M O N E Y   M A C H I N E',12,'mono',ink)
 txt(562,60,'MM / 01',15,'cond',ink,'right')
 # Colophon is designed as the denomination line on the banknote.
 txt(38,1021,'100',28,'serif',ink,'left');txt(300,1020,'BUREAU OF IMPOSSIBLE TENDER',10,'mono',ink);txt(562,1021,'100',28,'serif',ink,'right')
 for x in (48,552):
  for i in range(17):
   y=200+i*39
   line(x-5,y,x+5,y,sec,.55);line(x,y-3,x,y+3,sec,.55)
def rotor(k): # Engraved cycloidal security seal with denominational microtype.
 paper,ink,sec,pop,white,dim=palettes[k]; c.translate(250,250)
 oval(0,0,226,226,ink);oval(0,0,222,222,paper);oval(0,0,217,217,ink,2)
 for j in range(32):
  pts=[]
  for i in range(961):
   q=TAU*i/960;rr=173+24*sin(q*18+j*.15)+15*cos(q*7-j*.22)+j*.24
   pts.append((rr*cos(q),rr*sin(q)))
  path(pts,sec if j%4 else ink,.65,False)
 for i in range(120):
  q=i*TAU/120;rr=207 if i%5 else 201
  line(rr*cos(q),rr*sin(q),213*cos(q),213*sin(q),ink,1.1)
 for rr in (119,124,128,131):oval(0,0,rr,rr,ink,.9)
 arcwords(0,0,135,'M O N E Y   M A C H I N E   /   O N E   H U N D R E D   /   '*2,7,ink,0,TAU-.06)
 oval(0,0,117,117,sec);oval(0,0,112,112,paper)
 for j in range(22):oval(0,0,108-j*3,108-j*3,sec,.5)
def eye(x,y,size,gaze,blink,k):
 p,ink,sec,pop,wh,dim=palettes[k];c.save();c.translate(x,y);c.scale(size,size)
 for side in [-1,1]:
  for i in range(13):
   v=(i-6)/6; xx=v*83; yy=side*(30+22*(1-v*v));line(xx,yy,xx+v*9,yy+side*(7+10*(1-v*v)),ink,1.5)
 c.scale(1,max(.08,blink)); shape=[(-100,0),(-48,-74,49,-74,100,0),(50,65,-49,66,-100,0)]
 bez(shape,wh);bez(shape,ink,3);oval(gaze,0,31,32,ink);oval(gaze,0,25,26,pop)
 for i in range(31):
  a=i*TAU/31;line(gaze+15*cos(a),16*sin(a),gaze+25*cos(a+.06),25*sin(a+.06),sec,1)
 oval(gaze,0,13,18,ink);oval(gaze-7,-8,4,5,wh);c.restore()
def truck(k):
 p,ink,sec,pop,wh,dim=palettes[k]
 # Long-nose custom tow rig, with flared fairings, chrome tank and exhaust stacks.
 def shell(verts,col):path(verts,col);path(verts,ink,2)
 shell([(26,142),(49,122),(100,111),(142,108),(173,54),(245,47),(269,62),(286,104),(414,103),(444,114),(473,145),(464,179),(24,178)],sec)
 shell([(37,138),(148,123),(177,69),(244,62),(264,76),(278,115),(415,114),(449,132),(437,155),(60,167)],pop)
 shell([(166,112),(186,73),(242,68),(257,79),(271,111)],ink)
 for j in range(6):line(191+j*9,78,173+j*9,104,wh,1.4)
 shell([(214,38),(224,35),(228,98),(218,100)],wh)
 shell([(237,31),(245,29),(249,89),(241,90)],wh)
 shell([(37,140),(155,126),(167,139),(72,153),(38,153)],wh)
 for j in range(10):line(311+j*11,119,294+j*12,138,sec,1.4)
 for j in range(7):line(42,157+j*2.3,122,150+j*2.3,ink,.8)
 shell([(130,157),(280,145),(288,156),(138,172)],sec)
 txt(220,139,'100',31,'display',ink)
 for x in [96,369,425]:
  oval(x,168,34,34,ink);oval(x,168,25,25,p);oval(x,168,21,21,sec);oval(x,168,12,12,wh);oval(x,168,5,5,ink)
 for x in range(290,445,9):rect(x,162,6,3,pop)
def wing(k):
 p,ink,sec,pop,wh,dim=palettes[k];c.translate(8,136)
 shape=[(0,8),(34,-43,110,-139,196,-128),(225,-124,222,-95,202,-57),(185,-25,158,-8,122,6),(158,12,186,49,168,79),(148,117,90,120,53,82),(26,61,10,37,0,8)]
 bez(shape,pop);bez(shape,ink,2.8)
 for i in range(29):
  q=i/28;bez([(4,8),(35+22*q,-29*q,70+59*q,-98*q,122+78*q,-4-116*q)],sec,.8,False)
 for i in range(18):
  q=i/17;bez([(6,16),(35,55*q,63+13*q,94*q,141+23*sin(q*pi),29+65*q)],sec,.64,False)
 for i in range(6):
  x=78+i*18;y=-28-i*13
  oval(x,y,13+i*1.4,10+i,ink);oval(x,y-1,9+i*.7,6+i*.64,wh);oval(x+1,y-2,3+i*.45,4,sec)
 eye(102,57,.32,0,1,k)
 for i in range(26):
  q=i/25;star(32+147*q,-9-102*q+6*sin(q*17),1.1+(i%4)*.4,wh)
def press(k):
 p,ink,sec,pop,wh,dim=palettes[k];c.translate(0,0)
 # Side planes and a curved plinth give the minting press a heavy cast silhouette.
 body=[(43,93),(56,67),(100,58),(108,39),(287,24),(322,53),(328,187),(307,199),(305,224),(56,236),(33,214)]
 path(body,ink); path([(44,93),(67,72),(284,51),(306,65),(301,181),(54,201)],sec)
 path([(64,87),(282,66),(286,144),(60,166)],ink)
 for i in range(19):
  x=70+i*11;line(x,96-(x-70)*.092,x+1,141-(x-70)*.092,dim,1)
 for xx,yy in [(89,119),(251,105)]:
  oval(xx,yy,21,21,wh);oval(xx,yy,16,16,ink);oval(xx,yy,9,9,pop)
 path([(81,159),(273,140),(272,162),(80,182)],wh);txt(179,169,'M O N E Y   M A C H I N E',10,'mono',ink,maxw=160)
 for x,y in [(53,82),(289,61),(61,191),(294,172)]:
  oval(x,y,3,3,wh);line(x-2,y+1,x+2,y-1,ink,.8)
 for i in range(21):line(75+i*10,215-i*.8,80+i*10,228-i*.8,sec,1.8)
def arch(k):
 p,ink,sec,pop,wh,dim=palettes[k]
 # A flight of nested vaulted doorways built in one-point perspective.
 for i in range(13):
  u=.83**i;ww=222*u;hh=253*u;x=235+(1-u)*44;y=270-(1-u)*53
  sh=[(x-ww,y+hh),(x-ww,y-hh*.23),(x-ww,y-hh*1.04,x+ww,y-hh*1.04,x+ww,y-hh*.23),(x+ww,y+hh)]
  bez(sh,sec if i%2==0 else p);bez(sh,ink,1)
  if i in (0,2,4):
   for j in range(9):
    xx=x-ww+j*ww*.25
    line(xx,y+hh,274+(xx-274)*.69,y+hh*.4,pop,.8)
 oval(278,217,12,12,pop);star(277,217,8,wh)
from contextlib import contextmanager
@contextmanager
def transform(x=0,y=0,deg=0,sx=1,sy=None):
 c.save();c.translate(x,y);c.rotate(deg);c.scale(sx,sx if sy is None else sy)
 try:yield
 finally:c.restore()
@functools.lru_cache(maxsize=24)
def asset(key,k):
 fn,w,h={'back':(background,600,H),'seal':(rotor,500,500),'rig':(truck,500,220),'wing':(wing,236,264),'press':(press,360,250),'arch':(arch,480,530)}[key]
 return layer(w,h,lambda:fn(k))
def rosette(x,y,r,t,k):
 with transform(x,y,t):sprite(asset('seal',k),-r,-r,r*2,r*2)
def rails(k,t,beat):
 p,ink,sec,pop,wh,dim=palettes[k]
 for j in range(9):
  y=400+j*22
  line(30,y+24,570,y-16,sec,1.2 if j%3==0 else .6)
  x=20+(1000-t*150+j*79)%550
  line(x,y+24-(x-30)*.074,x+43,y+21-(x-30)*.074,ink,2)
def wordhalo(x,y,r,word,t,k):
 p,ink,sec,pop,wh,dim=palettes[k]
 serial=('  '+word.upper()+'   ·')*6
 arcwords(x,y,r,serial[:72],8.3,ink,t*.17,tau_gap)
tau_gap=2*pi-.055
def showrig(t,b,k):
 p,ink,sec,pop,wh,dim=palettes[k];rails(k,t,b)
 # Foreshortened asphalt pulls the words out from under the chassis.
 q=cues[max(0,bisect.bisect_right(starts,t)-1)]
 vanx=320+40*sin(t*.45);vany=336
 for j in range(-7,8):
  line(vanx+j*7,vany,vanx+j*104,599,sec,.8)
 for j in range(9):
  u=((t*.6+j/9)%1)**2;y=vany+u*260
  line(47,y,553,y-12*u,sec,.65+u*.4)
 for j in range(3):
  u=(t*.45+j/3)%1
  with transform(300+55*sin(u*pi),vany+240*u*u,-2,1,.34+.30*u):
   txt(0,0,q['text'].split(' / ')[-1].upper(),11+23*u,'display',sec,maxw=330)

 with transform(300+15*sin(t*2.8),435+5*b,-5+2*sin(t*2.1),1.13):
  sprite(asset('rig',k),-250,-110,500,220)
  for x in [96,369,425]:
   with transform(x-250,58,t*-430):
    for j in range(7):
     a=TAU*j/7;line(9*cos(a),9*sin(a),20*cos(a+.32),20*sin(a+.32),ink,1.2)
def showeye(t,b,k,bar):
 p,ink,sec,pop,wh,dim=palettes[k]
 rr=216+9*b+14*sin(t*1.7);y=420+12*sin(t*.9)
 for s in [-1,1]:
  with transform(300+s*202,y+32,s*22):
   for j in range(8):oval(0,0,51+j*3,98+j*2,sec,.7)
 rosette(300,y,rr,t*(12 if bar%4<2 else -12),k)
 with transform(300,y,4*sin(t*.83)):
  phase=(t+.18)%2.424;eye(0,0,1+.025*b,10*sin(t*1.7),1-.93*exp(-((phase-1.74)/.085)**2),k)
 wordhalo(300,y,rr*.565,cues[max(0,bisect.bisect_right(starts,t)-1)]['text'].split(' / ')[-1],t,k)
 for i in range(4):
  q=t*.78+i*pi*.5;x=300+rr*.98*cos(q);yy=y+rr*.64*sin(q);star(x,yy,8+i%2*3,pop,4,.19,q)
def showpress(t,b,k,bar):
 p,ink,sec,pop,wh,dim=palettes[k]
 # Sheets rise behind the press on a continuous belt and curve into the camera.
 for i in range(4):
  u=(t*.48+i*.25)%1; y=415-232*u;x=300+sin(u*pi*1.35)*78
  with transform(x,y,-8-16*u,.65+.35*u):
   rect(-96,-36,192,72,ink);rect(-92,-32,184,64,wh);rect(-86,-27,172,54,sec,1)
   for j in range(8):oval(0,0,24+j*3,18-j*.6,sec,.65)
   txt(0,10,'100',32,'serif',ink);txt(-62,4,'MM',10,'mono',ink);txt(63,4,'MM',10,'mono',ink)
   txt(0,24,cues[max(0,bisect.bisect_right(starts,t)-1)]['text'].split(' / ')[-1].upper(),6.8,'mono',ink)
 with transform(300,437+3*b,-3+2*sin(t),1.40):
  sprite(asset('press',k),-180,-125,360,250)
  with transform(-16,-51,-5):
   line(-54,0,54,0,pop,2)
   for i in range(13):
    h=3+9*(.5+.5*sin(t*10+i*1.6));line(i*6-35,-h,i*6-35,0,wh,1.5)
def showmoth(t,b,k,bar):
 p,ink,sec,pop,wh,dim=palettes[k]
 y=413+14*sin(t*1.12);rot=5*sin(t*.73)
 alone=bar in (15,19)
 retreat=ease((t-(bar*BAR-.33+.55))/1.15) if alone else 0
 if k==4:
  with transform(300,398-33*retreat,-5+2*sin(t*.4),.85-.14*retreat):sprite(asset('arch',k),-240,-265,480,530)
 else:
  for j in range(12):oval(300,y,120+j*8,120+j*8,sec,.55)
  oval(300,y,104,104,wh);oval(318+20*sin(t*.37),y-17,98,98,p)
  for i in range(24):
   q=i*TAU/24+t*.12;line(300+211*cos(q),y+211*sin(q),300+219*cos(q),y+219*sin(q),sec,.8)
 cut=12*BAR-.33
 if k==3 and t<cut+.64:return
 fade=ease((t-cut-.64)/.24) if k==3 else 1.
 c.saveLayerAlpha(None,round(255*fade))
 with transform(300+19*sin(t*.72)*retreat,y-73*retreat,rot,(.72 if k==4 else 1.07)*(1-.41*retreat)):
  for sign in [-1,1]:
   q=(.71+.28*sin(t*3.1)+.035*b)
   with transform(0,0,sign*(-5+6*sin(t*3.1)),sign*q,1):sprite(asset('wing',k),-8,-136,236,264)
  wword=cues[max(0,bisect.bisect_right(starts,t)-1)]['text'].split(' / ')[-1].upper()
  for side in (-1,1):
   with transform(side*85*(.71+.28*sin(t*3.1)), -23,side*-29):
    txt(0,0,wword,11,'display',p,maxw=77)
  for j in range(12):oval(0,-26+j*6.5,7.5-j*.32,5.5,ink);line(-4,-26+j*6.5,4,-26+j*6.5,pop,1)
  for side in (-1,1):bez([(0,-24),(side*4,-49,side*23,-48,side*27,-68)],wh,1.35,False)
 c.restore()

def saturate(value):
 return max(0., min(1., value))

def ease(value):
 value = saturate(value)
 return value * value * (3 - 2 * value)

def mix_color(a, b, fraction):
 a, b = int(a, 16), int(b, 16)
 return ''.join(f'{round(((a >> bit) & 255)*(1-fraction) + ((b >> bit) & 255)*fraction):02X}' for bit in [16, 8, 0])

def tint_foil(t, k):
 paper, ink, sec, pop, white, dim = palettes[k]
 return mix_color(pop, white, .5+.47*sin(t*2.8))

def curved_field(t, k, bar, bass):
 """Second moving engraving runs underneath the figures like a moiré screen."""
 paper, ink, sec, pop, white, dim = palettes[k]
 for side in (-1, 1):
  for j in range(15):
   bend=sin(t*1.04+j*.15+side)*32
   anchor=300+side*(201+j*4)
   bez([(anchor+side*15,143),
        (anchor+side*(80+bend),245,anchor-side*(72+j*1.4),340,anchor+side*bend,411),
        (anchor+side*(54+bend),496,anchor-side*(50-bend*.3),550,anchor+side*18,630)],
       dim if j%4 else sec,.57 if j%4 else .82,False)
 # Small points attached to the plate sweep round a projected ellipse.
 for j in range(10):
  ang=t*.31+j*TAU/10
  x=300+233*cos(ang);y=403+213*sin(ang)
  star(x,y,2.4+(j%3)*1.05+bass*.5,sec,4,.21,ang)

def bar_is_final(q):
 return q['bar']==24 and q['phrase']==1

def mounted_strip(q,t,k,b):
 paper, ink, sec, pop, white, dim = palettes[k]
 top,word=q['text'].split(' / ');word=word.upper()
 age=max(0,t-q['start'])
 attack = exp(-age*15)
 sway = sin(t*.86)
 if word=='ALONE':
  alone_effect(t,k,q)
  return
 if bar_is_final(q):
  last_impression(t,q)
  return
 if k in (3,4):
  # Words follow a celestial chart; the held ALONE gains breathing room.
  alone=(word=='ALONE')
  with transform(300,708+5*sway,-2.4+1.4*sway):
   for sign in (-1,1):
    bez([(sign*234,12),(sign*184,27,sign*122,42,sign*79,22)],sec,.85,False)
    for j in range(4):star(sign*(126+j*34),23-4*j+2*sin(t+j),2+j*.6,pop,4)
   txt(0,-42,top,33,'serif',ink,maxw=480)
   font_size=120 if alone else 86
   txt(-2,49,word,font_size,'display',sec,maxw=500)
   sung_word(0,45,q,t,font_size,white,sec,500)
   line(-56,72,56,72,sec,.85);star(0,72,4.5,pop)
 elif k==2:
  # The lyric is printed on the same long, accordion-folded receipt coming out of the die.
  with transform(300,700,1.8+sway*.8):
   sh=[(-168,-141),(171,-141),(244,-61),(259,69),(245,79)]
   sh += [(x,74 if j%2 else 82) for j,x in enumerate(range(230,-240,-12))]
   sh += [(-255,70),(-240,-62)]
   path(sh,white);path(sh,ink,1.9)
   path([(-168,-140),(171,-140),(229,-80),(-219,-65)],dim);line(-218,-65,228,-79,sec,1.4)
   for j in range(6):
    y=-139+((t*34+j*13)%73);w=170+(y+139)*.8
    for s in (-1,1):rect(s*w-2,y,4,2,sec)
   for x in (-238,238):
    for y in (-39,-17,5,27,49):oval(x,y,2.1,2.1,paper)
   txt(0,-25+4*attack,top,31,'serif',sec,maxw=420)
   sung_word(0,51+3*attack,q,t,93,ink,dim,445)
 elif k==1 or (k==5 and q['bar']%4>=2):
  # Foreshortened print lies between two banked road edges.
  with transform(300,698,-4+1.8*sway):
   sh=[(-183,-89),(178,-89),(266,83),(-266,83)]
   path(sh,ink);path([(-177,-81),(172,-81),(245,67),(-247,67)],sec)
   for side in (-1,1):
    for j in range(7):
     v=(t*.85+j/7)%1
     x=side*(182+76*v);y=-83+161*v
     line(x,y,x+side*(3+5*v),y+7+9*v,pop,2+v)
   if word=='COMING':
    txt(0,10,top,81,'display',white,maxw=364)
    txt(0,51+3*attack,'coming',39,'serif',pop,maxw=360)
   else:
    txt(0,-30,top,29,'serif',white,maxw=330)
    sung_word(0,49+6*attack,q,t,91,white,ink,389)
   line(-245,69,243,69,pop,1.5)
 else:
  # Two dovetail folds connect the word to the embossed seal.
  with transform(300,697+3*sway,-2.4+.8*sway):
   for side in (-1,1):
    path([(side*185,-62),(side*258,-76),(side*243,-40),(side*273,-18),(side*199,7)],sec)
    path([(side*200,-56),(side*233,-50),(side*201,-24)],ink)
   sh=[(-233,-65),(-112,-77),(112,-77),(233,-65),(222,66),(0,82),(-223,66)]
   path(sh,white);path(sh,ink,2)
   for off in (0,5):bez([(-225,54-off),(-113,69-off,110,69-off,223,54-off)],sec,.75,False)
   txt(0,-23,top,33,'serif',ink,maxw=413)
   txt(2,50,word,92,'display',sec,maxw=437);sung_word(0,47,q,t,92,ink,sec,437)

def aperture(t,cut,prior,nextbar):
 """A radial iris expands through the outgoing paper to the incoming paper."""
 centre_time=cut*BAR-.33
 u=ease((t-centre_time+.44)/.92)
 k=scene(nextbar)
 x=300-72*sin(u*pi);y=409+43*sin(u*pi)
 rad=1100*u
 contour=[]
 for i in range(145):
  th=TAU*i/144
  rr=rad*(1+.047*sin(th*10-4*t)*(1-u))
  contour.append((x+rr*cos(th),y+rr*sin(th)))
 clip=sk.Path();clip.addPoly(contour,True)
 return clip,contour,u

def common_seal(t,cut,u):
 if not 0.001<u<.999:return
 night=cut in (12,16,20)
 if night:return
 k=scene(cut);p,ink,sec,pop,wh,dim=palettes[k]
 # The raised rosette passes from the iris into a hub/roller, then seats into the next image.
 if cut in (2,6,22): x0,y0,x1,y1=300,420,130,512
 elif cut in (4,24): x0,y0,x1,y1=130,512,300,420
 else: x0,y0,x1,y1=130,512,189,430
 x=x0+(x1-x0)*u;y=y0+(y1-y0)*u-44*sin(pi*u)
 r=(31+69*sin(pi*u))*sin(pi*u)**.42
 oval(x+4,y+5,r,r,ink);rosette(x,y,r*1.12,t*95,k)
 for j in range(8):
  th=j*TAU/8+t*4;line(x+r*.29*cos(th),y+r*.29*sin(th),x+r*.6*cos(th+.32),y+r*.6*sin(th+.32),pop,1.8)

def corridor_rings(t,k):
 p,ink,sec,pop,wh,dim=palettes[k]
 for j in range(5):
  u=(t*.22+j/5)%1
  x=326-12*u;y=377+5*u;w=30+u**2*207;h=31+u*u*201
  bez([(x-w,y+h),(x-w,y-h*.14),(x-w,y-h*1.18,x+w,y-h*1.18,x+w,y-h*.14),(x+w,y+h)],sec,.65+u*.6,False)
  star(x-w,y+h,2+u*2,pop,4)

def picture_frame(t,k):
 p,ink,sec,pop,wh,dim=palettes[k]
 # Contact strip travels across the lens on “picture”.
 with transform(300,257,7+2*sin(t)):
  rect(-260,-52,520,104,ink)
  for x in range(-253,253,14):
   for y in (-48,40):rect(x,y,7,5,wh)
  c.save();c.clipRect(sk.Rect.MakeLTRB(-247,-36,247,36))
  for j in range(6):
   x=-315+j*127+(t*55)%127
   rect(x,-34,119,68,wh)
   with transform(x+60,0,0,.32):eye(0,0,1,12*sin(t+j),.45+.50*abs(sin(t*1.3+j)),k)
  c.restore()

def plate(t,bar,k,b,high):
 p,ink,sec,pop,wh,dim=palettes[k]
 sprite(asset('back',k),0,0,600,H)
 txt(300,121,titles[k],24,'serif',ink);line(179,115,226,115,sec,.8);line(374,115,421,115,sec,.8)
 for x in (165,435):star(x,115,4.5,sec)
 for j in range(2):
  with transform((34,566)[j],540,(-90,90)[j]):txt(0,0,'FEDERAL RESERVE OF NOWHERE   •   SERIES 01',8,'mono',sec)
 c.save();c.clipRect(sk.Rect.MakeLTRB(23,140,577,653));curved_field(t,k,bar,b)
 local=(t+.33)/BAR
 zoom=1+.065*b+(.28 if k in (0,5) else .12)*(.5-.5*cos(TAU*local))**3
 c.translate(300,420);c.rotate(2.4*sin(t*1.14));c.scale(zoom,zoom);c.translate(-300,-420)
 if k==0 or k==5 and bar%4<2:
  optical_belt(t,k,b)
  showeye(t,b,k,bar)
 elif k==1 or k==5:
  if bar!=6:exhaust(t,k)
  showrig(t,b,k)
 elif k==2:
  showpress(t,b,k,bar);press_wheels(t,b,k)
 else:
  showmoth(t,b,k,bar)
  if k==4:corridor_rings(t,k)
 if bar==6 and t>15.15:
  entry=ease((t-15.15)/.28)
  with transform(-600*(1-entry),-38*(1-entry),0):picture_frame(t,k)
 c.restore()
 # Printed timing wheel and serial are shared anchor points across changes of stock.
 seal(93,877,22,ink,p,'1');seal(507,877,22,ink,p,'1')
 for y in (864,891):line(127,y,202,y,sec,.8);line(398,y,473,y,sec,.8)
 txt(300,883,f'MM  {bar+1:02d}  {int(t*99/60*8):04d}',19,'mono',ink)
 for j in range(44):
  x=128+j*8;y=938;h=2+high*5*(1+sin(4*t+j*.53));line(x,y,x,y-h,sec,1)
 for j in range(64):
  if (j*37+17)%11<6:line(241+j*1.9,900,241+j*1.9,910,ink,1.2)

def sung_word(x,y,q,t,size,main,edge,maxw):
 """Slight individual overshoot as each word is sung; the entire line stays legible."""
 words=q['text'].split(' / ')[1].upper().split()
 f=font('display',size)
 widths=[f.measureText(word) for word in words];space=f.measureText(' ')
 total=sum(widths)+(len(words)-1)*space
 with transform(x,y,0,min(1.,maxw/max(total,1.)),1):
  left=-total*.5
  for j,(word,width) in enumerate(zip(words,widths)):
   age=t-q['accents'][j]
   hit=0 if age<0 else sin(pi*min(1,age/.24))*exp(-age*5)
   with transform(left+width*.5,-5.0*hit,hit*(2 if j%2 else -2),1+.035*hit):
    txt(1.3,2.2,word,size,'display',edge)
    txt(0,0,word,size,'display',main)
   left+=width+space

def alone_effect(t,k,q):
 paper,ink,sec,pop,white,dim=palettes[k]
 start=q['accents'][-1];spread=ease((t-start+.12)/.64)
 # Five letters pull away from one another as the moth recedes.
 txt(300,678,q['text'].split(' / ')[0],30,'serif',ink)
 word='ALONE';f=font('display',125);widths=[f.measureText(ch) for ch in word]
 gap=2+12*spread;left=300-(sum(widths)+gap*4)/2
 for j,(ch,width) in enumerate(zip(word,widths)):
  x=left+width/2;y=795-8*spread*cos(pi*(j-2)/4)
  with transform(x,y,(j-2)*1.15*spread):
   txt(0,3,ch,125,'display',sec);txt(0,0,ch,125,'display',white)
  left+=width+gap
 for s in (-1,1):
  bez([(300+s*(26+25*spread),820),(300+s*89,840,300+s*169,817,300+s*197,800)],sec,.8,False)
  star(300+s*201,799,5,pop)

def optical_belt(t,k,b):
 p,ink,sec,pop,wh,dim=palettes[k]
 # Counter-rotating engraved ribbons trace a torus around the eye in the wide negative space.
 for side in (-1,1):
  pts=[]
  for i in range(85):
   a0=(-1.19+2.38*i/84);x=300+side*(202+12*cos(3*a0+t))*cos(a0)
   yy=425+199*sin(a0)+18*sin(4*a0+t*.8)
   pts.append((x,yy))
  path(pts,sec,1.0,False)
  for j in range(8):
   v=(j/8+t*.055)%1;n=int(v*83)
   x,y=pts[n];star(x,y,2+(j%3)*1.2+b,wh if j%2 else pop,4,.22,v*2)

def exhaust(t,k):
 p,ink,sec,pop,wh,dim=palettes[k]
 for j in range(9):
  pts=[]
  for i in range(31):
   u=i/30
   pts.append((256+263*u+15*sin(8*u-2*t)*u,
               359-100*u-39*sin(7*u-t*2.3)*u+(j-4)*(1.3+2*u)*cos(5*u+t*.5)))
  path(pts,sec if j%3 else ink,.65 if j%3 else 1.1,False)
 for j in range(7):
  u=(t*.36+j/7)%1;x=256+263*u+15*sin(8*u-2*t)*u
  y=359-100*u-39*sin(7*u-t*2.3)*u
  star(x,y,(2+3*u)*sin(pi*u),pop,4,.18,u*3)

def press_wheels(t,b,k):
 p,ink,sec,pop,wh,dim=palettes[k]
 # Match the physical positions of the two roller bearings on the tilted face.
 with transform(300,437+3*b,-3+2*sin(t),1.40):
  for x,y,side in [(89-180,119-125,1),(251-180,105-125,-1)]:
   with transform(x,y,t*210*side):
    for j in range(10):
     th=TAU*j/10;line(11*cos(th),11*sin(th),15*cos(th+.16),15*sin(th+.16),wh,.94)
    line(-6,0,6,0,ink,1.4)
  for j in range(18):
   if j%3:
    xx=-71+j*8
    line(xx,56,xx+2.5,69,pop,.85)

def crease(t):
 """The final bill leaves its roller. At the same pivot its two halves become wings."""
 cut=12*BAR-.33;u=ease((t-cut+.79)/1.58)
 if u<=0 or u>=1:return
 k=3;p,ink,sec,pop,wh,dim=palettes[k]
 in_flight=ease(u/.65)
 cx=300+55*sin(pi*u*2)*(1-u)
 cy=407-118*sin(pi*u)+9*sin(t*1.12)*in_flight
 tilt=-12*(1-u)+4*sin(t*.73)*u
 size=.68+.4*in_flight
 with transform(cx,cy,tilt,size):
  opening=ease((u-.26)/.71)
  for side in (-1,1):
   # Both textures pivot about the central crease, so the paper and wing always share a spine.
   flap=.30+.53*opening+.14*sin(t*3.1)*opening
   with transform(0,0,side*(-3+4*sin(t*3.1)*opening),side*flap,1):
    if opening>.005:
     c.saveLayerAlpha(None,round(255*opening))
     sprite(asset('wing',3),-8,-136,236,264)
     c.restore()
    if opening<.998:
     c.saveLayerAlpha(None,round(255*(1-opening)))
     polygon=[(0,-38),(100,-48-40*opening),(196,-49-74*opening),
              (192,52+27*opening),(91,54+49*opening),(0,48)]
     face=mix_color('E7EDCA','B2A6E2',opening)
     path(polygon,face);path(polygon,'243C3D',2)
     for j in range(12):
      v=j/11
      bez([(3,-32+69*v),(61,-40+83*v,132,-45+87*v,189,-44-72*opening+(93+94*opening)*v)],'64846C',.82,False)
     with transform(92,4,0,side,1):txt(0,8,'100',30,'serif','23383B')
     c.restore()
  line(0,-31,0,43,ink,2.3)
  for s in (-1,1):bez([(0,-29),(s*3,-37,s*17,-39-9*opening,s*22*opening,-35-23*opening)],ink,1,False)

def last_impression(t,q):
 if t<q['start']:return
 p,ink,sec,pop,wh,dim=palettes[5]
 u=ease((t-q['start'])/.22)
 # Last die prints one uncompleted word across the entire lower banknote.
 with transform(300,763+30*(1-u),-4+2*u,.78+.22*u):
  rect(-285,-110,570,205,ink)
  for x in range(-279,277,10):
   line(x,-104,x+15,-88,sec,1.4);line(x,66,x+14,82,sec,1.4)
  txt(0,-69,'with the',26,'serif',wh)
  for dx in range(7,0,-1):
   txt(dx,76+dx,'BIG',163,'display',sec,maxw=455)
  txt(0,76,'BIG',163,'display',pop,maxw=455)


def render(t):
 q=cues[max(0,bisect.bisect_right(starts,t)-1)]
 bar=q['bar'];k=scene(bar);bass,mid,high=bands[:,min(3599,round(t*60))]
 b=exp(-(((t+.33)*BPM/60)%1)*4.6)*(.4+.6*bass)
 cut=next((i for i in (2,4,6,8,12,16,20,22,24) if -.44<t-(i*BAR-.33)<.48),None)
 if cut:
  plate(t,cut-1,scene(cut-1),b,high)
  clip,contour,u=aperture(t,cut,cut-1,cut)
  c.save();c.clipPath(clip,doAntiAlias=True);plate(t,cut,scene(cut),b,high);c.restore()
  path(contour,tint_foil(t,scene(cut)),2)
  common_seal(t,cut,u)
 else:plate(t,bar,k,b,high)
 crease(t)
 mounted_strip(q,t,k,b)

info=sk.ImageInfo.Make(W,HH,sk.ColorType.kBGRA_8888_ColorType,sk.AlphaType.kOpaque_AlphaType)
buf=np.zeros((HH,W,4),'uint8');surface=sk.Surface.MakeRasterDirect(info,buf);c=surface.getCanvas();c.scale(S,S)
if a.stills:
 for t in [0.5,3.15,6.25,13.2,17.7,23.8,26.8,31.85,36.9,39.0,46.7,51.2,56.8,59.4]:
  render(t);Image.frombytes('RGB',(W,HH),buf,'raw','BGRX').save(f'proof-{t:04.1f}.jpg',quality=93)
else:
 # Write native frames. The original stereo stream is muxed directly into the final master.
 cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pixel_format','bgra','-video_size',f'{W}x{HH}','-framerate',str(a.fps),'-i','pipe:0','-ss',str(a.start),'-i','song.mp3','-map','0:v','-map','1:a','-vf','scale=out_color_matrix=bt709:out_range=tv','-filter_threads','2','-c:v','libx264','-preset',os.getenv('MINT_PRESET','veryfast'),'-crf',os.getenv('MINT_CRF','15'),'-maxrate','160M','-bufsize','220M','-threads','4','-pix_fmt','yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-c:a','copy','-movflags','+faststart','-t',str(a.seconds),a.out]
 if a.silent:
  source=cmd.index('-ss');filters=cmd.index('-vf')
  cmd[source:filters]=['-map','0:v']
 enc=subprocess.Popen(cmd,stdin=subprocess.PIPE); st=time.monotonic();n=round(a.seconds*a.fps)
 for i in range(n):
  render(a.start+i/a.fps);enc.stdin.write(buf.data)
  if i%120==0:print(i,n,round(i/max(.01,time.monotonic()-st),2),flush=True)
 enc.stdin.close()
 if enc.wait():raise RuntimeError('ffmpeg failed')
