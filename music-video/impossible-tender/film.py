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
cues=json.load(open('cues.json'));starts=[q['start'] for q in cues]; bands=np.load('bands.npy')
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
 if k==4:
  with transform(300,416,-5+2*sin(t*.4),.89):sprite(asset('arch',k),-240,-265,480,530)
 else:
  for j in range(12):oval(300,y,120+j*8,120+j*8,sec,.55)
  oval(300,y,104,104,wh);oval(318+20*sin(t*.37),y-17,98,98,p)
  for i in range(24):
   q=i*TAU/24+t*.12;line(300+211*cos(q),y+211*sin(q),300+219*cos(q),y+219*sin(q),sec,.8)
 with transform(300,y,rot,.72 if k==4 else 1.07):
  for sign in [-1,1]:
   q=(.71+.28*sin(t*3.1)+.035*b)
   with transform(0,0,sign*(-5+6*sin(t*3.1)),sign*q,1):sprite(asset('wing',k),-8,-136,236,264)
  wword=cues[max(0,bisect.bisect_right(starts,t)-1)]['text'].split(' / ')[-1].upper()
  for side in (-1,1):
   with transform(side*85*(.71+.28*sin(t*3.1)), -23,side*-29):
    txt(0,0,wword,11,'display',p,maxw=77)
  for j in range(12):oval(0,-26+j*6.5,7.5-j*.32,5.5,ink);line(-4,-26+j*6.5,4,-26+j*6.5,pop,1)
  for side in (-1,1):bez([(0,-24),(side*4,-49,side*23,-48,side*27,-68)],wh,1.35,False)
def lyric_surface(q,t,k,b):
 p,ink,sec,pop,wh,dim=palettes[k];bar=q['bar'];age=t-q['start']; span=q['end']-q['start']; f=min(1,age/.19)
 incoming=(1-f)**3
 night=k in (3,4); pressmode=k==2; truckmode=k==1 or (k==5 and bar%4>=2)
 base=704 if not night else 718
 angle=(-5.5 if truckmode else 3.1 if pressmode else -2.6 if night else -4)+1.1*sin(t*1.2)
 with transform(300+incoming*(24 if bar%2 else -24),base+incoming*24+4*sin(t*2),angle+incoming*8,1+.022*b):
  w=525;h=184
  # The lyric is inked onto a die-cut security strip, folded at both ends.
  shape=[(-w/2,-h/2),(-w/2+23,-h/2+3),(w/2,-h/2),(w/2-6,-41),(w/2,0),(w/2-7,37),(w/2,h/2),(-w/2,h/2),(-w/2+5,54),(-w/2,18),(-w/2+5,-28)]
  c.save();c.translate(4,7);path(shape,sec);c.restore()
  face=(wh if not night else p); fg=ink; accent=(sec if not night else pop)
  if truckmode:
   shape=[(-264,-87),(223,-98),(267,-64),(239,87),(-248,98),(-267,62)]
  elif night:
   shape=[(-267,-77),(-233,-91),(14,-81),(227,-93),(266,-74),(251,0),(269,74),(225,95),(-2,85),(-236,93),(-265,75),(-249,0)]
  path(shape,face);path(shape,ink,2.0)
  for yy in (-80,77):
   line(-248,yy,248,yy,fg,1);line(-247,yy+3,247,yy+3,accent,.55)
  for xx in (-239,239):
   for j in range(10):line(xx-3,-57+j*13,xx+3,-59+j*13,accent,.7)
  top,bottom=q['text'].split(' / ')
  txt(-219,-56,f'{bar+1:02d}.{q["phrase"]+1}',8,'mono',accent,'left')
  txt(219,-56,'INTAGLIO',8,'mono',accent,'right')
  txt(0,-27,top,36 if len(top)<14 else 32,'serif',fg,maxw=407)
  word=bottom.upper()
  size=103 if len(word)<10 else 84 if len(word)<14 else 73
  if night:size=min(size,95)
  # Individual lines hit in depth and settle; the overprint registration closes on impact.
  dx=(3.5*exp(-max(age,0)*13)+.7)*sin(bar+1)
  with transform(0,0,0,1,1-.12*incoming):
   txt(dx+1,56,word,size,'display',accent,maxw=452)
   txt(0,53,word,size,'display',fg,maxw=452)
  star(-219,0,4,accent);star(219,0,4,accent)
def render(t):
 idx=max(0,bisect.bisect_right(starts,t)-1);q=cues[idx];bar=q['bar'];k=scene(bar)
 p,ink,sec,pop,wh,dim=palettes[k];bass,mid,high=bands[:,min(3599,int(t*60))]
 sprite(asset('back',k),0,0,600,H)
 local=(t+.33)/BAR; bphase=(local*4)%1;b=exp(-bphase*5)*(.35+.65*bass);stage=int(local)
 # Section header reads as a miniature foundry imprint; the wide view is a whole banknote.
 txt(300,121,titles[k],24,'serif',ink);line(179,115,226,115,sec,.8);line(374,115,421,115,sec,.8)
 for x in (165,435):star(x,115,4.5,sec)
 # Dynamic registration marks, denominations, and ink-density ticks.
 for j in range(2):
  x=(34,566)[j]
  with transform(x,550,(-90,90)[j]):
   txt(0,0,'FEDERAL RESERVE OF NOWHERE   •   SERIES 01',8,'mono',sec)
 for j in range(20):
  x=66+j*24.6; h=3+high*5*(1+sin(4*t+j*.73));line(x,939,x,939-h,sec,1.1)
 c.save()
 # Punch through the engraving at phrase endings. The outer paper stays stationary.
 c.clipRect(sk.Rect.MakeLTRB(24,140,576,650))
 macro=(.5-.5*cos(TAU*local))**3
 zoom=1+.085*b+(.33 if k in (0,5) else .20)*macro
 c.translate(300,420);c.rotate((1.8 if k not in (3,4) else 3.2)*sin(t*1.25));c.scale(zoom,zoom);c.translate(-300,-420)
 if k==0 or k==5 and bar%4<2:showeye(t,b,k,bar)
 elif k==1 or k==5:showrig(t,b,k)
 elif k==2:showpress(t,b,k,bar)
 else:showmoth(t,b,k,bar)
 c.restore()
 if k==2:
  # Paper feeds from the slot into the lyric; traveling perforations tie both surfaces together.
  path([(200,548),(396,532),(467,628),(143,628)],wh)
  for j in range(3):
   u=(j/3+t*.8)%1;y=549+75*u
   for i in range(18):
    x=201-56*u+i*(11+6*u);line(x,y,x+3,y-.4,sec,.6)
 lyric_surface(q,t,k,b)
 # Denomination seals and a rolling print serial occupy the bottom margin.
 seal(93,877,22,ink,p,'1');seal(507,877,22,ink,p,'1')
 for yy in (864,891):
  line(127,yy,202,yy,sec,.8);line(398,yy,473,yy,sec,.8)
 serial=f'MM  {bar+1:02d}  {int(t*99/60*8):04d}'
 txt(300,883,serial,19,'mono',ink)
 for i in range(64):
  if (i*37+17)%11<6:
   x=241+i*1.9;line(x,900,x,909 if i%3 else 912,ink,1.4)
 # Wide diagonal plate-change wipe with fine speed lines.
 for cut in (2,4,6,8,12,16,20):
  dt=t-(cut*BAR-.33)
  if -.10<dt<.15:
   pos=(dt+.10)/.25*1040-220
   path([(pos-45,-5),(pos+26,-5),(pos-135,H+5),(pos-229,H+5)],pop)
   for z in (36,43,51):line(pos+z,0,pos-160+z,H,ink,1.4)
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
