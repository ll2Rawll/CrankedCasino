import os
os.environ.setdefault('LP_NUM_THREADS','3')
import argparse,bisect,json,math,subprocess,time
from pathlib import Path
import moderngl,numpy as np
from PIL import Image
P=Path(__file__).resolve().parent;os.chdir(P)
ap=argparse.ArgumentParser()
for k,v,typ in [('width',2160,int),('fps',60,int),('start',0.,float),('duration',60.,float)]:ap.add_argument('--'+k,type=typ,default=v)
ap.add_argument('--silent',action='store_true');ap.add_argument('--stills',action='store_true');ap.add_argument('--times',default='1.4,3.1,6.3,10.7,16.3,20.9,23.4,26.0,30.6,34.3,37.4,41.8,46.8,50.9,55.8,59.7');ap.add_argument('--output',default='MONEY_MACHINE_THE_MACHINE_DREAMS_4K60.mp4')
a=ap.parse_args();W=a.width;H=W*16//9
cues=json.load(open('cues_r3.json'));starts=[q['start'] for q in cues];bands=np.load('bands.npy');type_meta=json.load(open('type-meshes.json'));typemap={v['text']:v['key'] for v in type_meta};assets=np.load('type-meshes.npz')
ctx=moderngl.create_standalone_context(backend='egl');print(ctx.info['GL_RENDERER'],flush=True)
pr=ctx.program(vertex_shader=Path('scene.vert').read_text(),fragment_shader=Path('scene.frag').read_text())
post=ctx.program(vertex_shader='''#version 330
in vec2 p;out vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0,1);}
''',fragment_shader=Path('post.frag').read_text())
quad=ctx.simple_vertex_array(post,ctx.buffer(np.array([-1,-1,1,-1,-1,1,1,1],dtype='f4').tobytes()),'p')
color=ctx.texture((W,H),4,dtype='f2');color.filter=(moderngl.LINEAR,moderngl.LINEAR);color.repeat_x=False;color.repeat_y=False
fbo=ctx.framebuffer([color],ctx.depth_renderbuffer((W,H)));out=ctx.simple_framebuffer((W,H),components=3);post['scene']=0;post['resolution']=(W,H)
I=np.eye(4,dtype='f4')
def rx(v):
 c,s=math.cos(v),math.sin(v);return np.array([[1,0,0,0],[0,c,-s,0],[0,s,c,0],[0,0,0,1]],'f4')
def ry(v):
 c,s=math.cos(v),math.sin(v);return np.array([[c,0,s,0],[0,1,0,0],[-s,0,c,0],[0,0,0,1]],'f4')
def rz(v):
 c,s=math.cos(v),math.sin(v);return np.array([[c,-s,0,0],[s,c,0,0],[0,0,1,0],[0,0,0,1]],'f4')
def matrix(p=(0,0,0),s=1,r=(0,0,0)):
 m=rz(r[2])@ry(r[1])@rx(r[0]);m[:3,:3]*=np.array(s if hasattr(s,'__len__') else [s]*3);m[:3,3]=p;return m

def surface(fn,nu,nv,wrapu=True,wrapv=True):
 vertices=[]
 for i in range(nu):
  for j in range(nv):
   for di,dj in [(0,0),(1,0),(1,1),(0,0),(1,1),(0,1)]:
    u=(i+di)/nu;v=(j+dj)/nv;p=np.array(fn(u,v));eps=.0001
    du=np.array(fn(u+eps,v))-np.array(fn(u-eps,v));dv=np.array(fn(u,v+eps))-np.array(fn(u,v-eps));n=np.cross(du,dv);n/=max(np.linalg.norm(n),1e-9)
    vertices.append([*p,*n,0,0,0,0,0,0])
 return np.array(vertices,'f4')
TAU=math.tau
geoms={
 'ring':surface(lambda u,v:((1+.055*math.cos(TAU*v))*math.cos(TAU*u),(1+.055*math.cos(TAU*v))*math.sin(TAU*u),.055*math.sin(TAU*v)),72,8),
 'orb':surface(lambda u,v:(math.sin(math.pi*v)*math.cos(TAU*u),math.sin(math.pi*v)*math.sin(TAU*u),math.cos(math.pi*v)),24,14),
 'rod':surface(lambda u,v:(math.cos(TAU*u),math.sin(TAU*u),v-.5),12,1),
 'petal':surface(lambda u,v:((v-.5)*.85*math.sin(math.pi*u),u*2.,.55*math.sin(math.pi*u)+.15*math.cos((v-.5)*math.pi)),24,8),
 'ribbon':surface(lambda u,v:((1+.23*math.cos(TAU*u*3.))*math.cos(TAU*u),(1+.23*math.cos(TAU*u*3.))*math.sin(TAU*u),.33*math.sin(TAU*u*3.)+(v-.5)*.28),96,4),
}
verts=[]
for axis in range(3):
 for sign in [-1,1]:
  others=[j for j in range(3) if j!=axis];n=np.zeros(3);n[axis]=sign
  for u,v in [(-1,-1),(1,-1),(1,1),(-1,-1),(1,1),(-1,1)]:
   p=np.zeros(3);p[axis]=sign*.5;p[others[0]]=u*.5;p[others[1]]=v*.5;verts.append([*p,*n,0,0,0,0,0,0])
geoms['box']=np.array(verts,'f4')
geoms.update({k:assets[k] for k in assets.files});gpu={}
for key,v in geoms.items():
 vb=ctx.buffer(v.tobytes());ib=ctx.buffer(reserve=80*2400)
 va=ctx.vertex_array(pr,[(vb,'3f 3f 3f 3f','position','normal','center','meta'),(ib,'4f 4f 4f 4f 4f /i','m0','m1','m2','m3','material')]);gpu[key]=(va,ib)
rng=np.random.default_rng(1903);dust=rng.uniform(-1,1,(260,3));speeds=rng.uniform(.1,1,260)
objects={}
def put(key,p=(0,0,0),s=1,r=(0,0,0),mat=0,bright=1,seed=0,M=None):
 m=matrix(p,s,r) if M is None else M
 objects.setdefault(key,[]).append(np.r_[m.T.flatten(),[mat,bright,int(key=="ribbon"),seed]].astype('f4'))
def rod(a,b,width=.025,mat=0,seed=0,bright=1):
 a,b=np.array(a),np.array(b);v=b-a;le=np.linalg.norm(v)
 if le<1e-4:return
 z=v/le;x=np.cross([0,1,0],z)
 if np.linalg.norm(x)<1e-4:x=np.cross([1,0,0],z)
 x/=np.linalg.norm(x);y=np.cross(z,x);m=I.copy();m[:3,0]=x*width;m[:3,1]=y*width;m[:3,2]=z*le;m[:3,3]=(a+b)/2;put('rod',M=m,mat=mat,seed=seed,bright=bright)
def portal(z,size,angle=0,mat=0,seed=0,center=(0,0)):
 parent=matrix((center[0],center[1],z),1,(0,0,angle))
 for x,y,sx,sy in [(0,size*.9,size*1.2,.06),(0,-size*.9,size*1.2,.06),(size*.6,0,.06,size*1.8),(-size*.6,0,.06,size*1.8)]:
  put('box',M=parent@matrix((x,y,0),(sx,sy,.13)),mat=mat,seed=seed)
def smooth(lo,hi,x):
 t=max(0,min(1,(x-lo)/(hi-lo)));return t*t*(3-2*t)
def lookat(eye,target,roll):
 eye=np.array(eye);z=eye-np.array(target);z/=np.linalg.norm(z);up=np.array([math.sin(roll),math.cos(roll),0]);x=np.cross(up,z);x/=np.linalg.norm(x);y=np.cross(z,x);v=I.copy();v[0,:3]=x;v[1,:3]=y;v[2,:3]=z;v[:3,3]=-v[:3,:3]@eye;return v
f=1/math.tan(math.radians(53)/2);projection=np.zeros((4,4),'f4');projection[0,0]=f/(W/H);projection[1,1]=f;projection[2,2]=-1.002;projection[2,3]=-.1001;projection[3,2]=-1
limits=[0,4.518,9.367,14.215,19.064,28.761,38.458,48.155,60]
def frame(t):
 objects.clear();i=max(0,bisect.bisect_right(starts,t)-1);q=cues[i];progress=(t-q['start'])/(q['end']-q['start']);ch=min(7,bisect.bisect_right(limits,t)-1);ct=t-limits[ch]
 e=bands[:,min(3599,int(t*60))];bass,mid,high=map(float,e);phase=((t+.33)*99/60)%1;hit=math.exp(-phase*7)*(.35+.65*bass);focus=math.exp(-min(abs(t-h) for h in q['accents'])*13);accent=max([math.exp(-(t-h)*13) if t>=h else 0 for h in q['accents']]+[0]);alone='ALONE' in q['text'];vanish=(1-smooth(.08,.65,progress)*.98) if alone else 1
 # Camera is physically inside the structures; even distant layers use real depth.
 camz=10.5+.3*math.sin(t*1.1)-.15*hit;cx=1.0*math.sin(t*.65);cy=.55*math.cos(t*.54);roll=.06*math.sin(t*.8)
 if ch==1:roll=.15*math.sin(ct*.8);cx=.5*math.sin(ct*.5)
 if ch==2:cx=1.25*math.sin(ct*.7);cy=.7*math.cos(ct*.9)
 if ch==3:roll=.18*math.sin(ct*.6)
 if ch==4:roll=.13*math.sin(ct*1.1);camz-=.3*math.sin(ct*.7)
 if ch in (5,6):cx=.65*math.sin(ct*.4);cy=.25*math.sin(ct*.7);camz+=smooth(.1,.7,progress)*1.2 if alone else 0
 if ch==7:roll=.12*math.sin(ct*1.4);camz-=.3*hit
 dive=max(math.exp(-abs(t-cut)*12) for cut in limits[1:-1]);camz-=dive*6.8
 eye=(cx*(1-dive*.8),cy*(1-dive*.8),camz);vp=projection@lookat(eye,(0,0,-.5),roll)
 for k,v in {'vp':vp.T.astype('f4').tobytes(),'eye':eye,'time':t,'progress':progress,'focus':focus,'bass':bass,'mid':mid,'high':high,'hit':hit,'accent':accent,'chapter':ch}.items():
  if k in pr:
   if k=='vp':pr[k].write(v)
   else:pr[k].value=v
 # Deep, independently moving motes and approaching fragments.
 for n,(x,y,z) in enumerate(dust):
  zz=-17+((z+1)*12+t*speeds[n]*.8)%24;scale=(.012+.025*speeds[n])*vanish
  put('orb',(x*7,y*11,zz),scale,mat=4 if n%5==0 else 0,bright=.55,seed=n*.31)
 # Rings, filaments, fine gears. Different speeds at different scales.
 for j in range(4 if ch in (3,5,6) else 14):
  rr=2.5+j*.14+.12*math.sin(t*.7+j);z=-3.5-j*.42
  put('ring',(0,0,z),(rr*vanish,rr*1.28*vanish,rr*.35*vanish),(.15*math.sin(t*.31+j*.4),.17*math.cos(t*.4+j),t*.1*(-1)**j),mat=4 if j%5==0 else 0,bright=.36 if j%5==0 else .65,seed=j*.4)
 # Fine chains, bearing housings and moving teeth create independent close detail.
 if not alone:
  for j in range(100):
   ang=j*TAU/50+t*.13*(-1)**(j//50);rr=2.85+(j//50)*.32
   xx=rr*math.cos(ang);yy=rr*1.35*math.sin(ang);zz=-2.8-(j//50)*.6+.13*math.sin(t*2+j)
   put('box',(xx,yy,zz),(.07,.20,.08),(t*.6+j,j*.13,ang),mat=1 if j%7==0 else 0,seed=j*.17)
   if j%3==0:put('ring',(xx,yy,zz+.10),.13,(.2*math.sin(t+j),.2*math.cos(t+j),ang),mat=2 if j%9==0 else 0,seed=j*.17)
 # Each chapter has a separate large-scale construction.
 if ch==0:
  for side in [-1,1]:
   jaw=side*(1.6+.28*math.sin(ct*2.)+.10*hit)
   for j in range(15):
    u=(j-7)/7;x=u*2.5;y=jaw+side*(.5*u*u+.05*math.sin(t*4+j));z=-.7-.8*abs(u)
    put('box',(x,y,z),(.20,.55+.28*(1-abs(u)),.24),(side*.35,0,u*.15),mat=1 if j%3==0 else 0,seed=j)
    put('orb',(x,y+side*.28,z-.35),(.13,.13,.13),mat=2 if j%4==0 else 0,seed=j*.6)
    rod((x,y,z-.25),(u*3.2,side*4.5,-3),.025,mat=0,seed=j)
   for j in range(5):
    put('ring',(0,jaw+side*.15,-1.8-j*.3),(2.55+j*.1,.65+j*.11,.22),(side*.35,0,side*.03*math.sin(t+j)),seed=j)
  for j in range(24):
   ang=j*TAU/24+t*.20;rr=3.3+.12*math.sin(j+t*3)
   put('petal',(rr*math.cos(ang),rr*math.sin(ang)*1.25,-3),(.34,.70,.5),(0,.2*math.sin(t+j),ang-math.pi/2),mat=0,seed=j*.2)
 elif ch==1:
  for side in [-1,1]:
   for j in range(28):
    ang=j*TAU/28+t*1.2;xx=side*2.25+math.cos(ang)*.5;yy=math.sin(ang)*3.3
    put('box',(xx,yy,-.9),(.54,.24,.38),(.1,side*.2,-ang),mat=0 if j%4 else 1,seed=j*.2)
    put('orb',(xx,yy,-.62),(.07,.07,.07),mat=4 if j%5==0 else 0,bright=.6,seed=j*.2)
   for z in [-1.4,-2.2,-4,-6]:put('ring',(side*2.3,0,z),(.7,3.5,.7),(0,.2*side,0),mat=0,seed=z)
  for j in range(9):put('ribbon',(0,0,-2-j*.7),(2.1,2.8,.8),(t*.15+j*.12,j*.1,t*.2+j*.6),mat=0 if j%3 else 2,bright=.75,seed=j)
 elif ch==2:
  for layer in range(3):
   for j in range(16):
    ang=j*TAU/16+t*.13*(-1)**layer;rad=1.15+layer*.52;opening=.3+.3*math.sin(ct*.9+layer)+.15*hit
    put('petal',(rad*math.cos(ang),rad*math.sin(ang),-1.5-layer*.65),(1.0,1.1+layer*.35,1),(opening,.15,ang-math.pi/2),mat=1 if layer==0 else 0,seed=j*.21+layer)
    p=(math.cos(ang)*(3+layer*.3),math.sin(ang)*(4+layer*.3),-3-layer)
    put('orb',p,.13+high*.03,mat=2,seed=j*.21);rod(p,(p[0]*.6,p[1]*.6,-2),.025,mat=0)
  for j in range(7):put('ring',(0,0,-3-j*.8),(1.4+j*.4,2+j*.4,.4),(t*.12,j*.15,t*.16*(-1)**j),seed=j*.2)
 elif ch==3:
  for j in range(17):
   z=2-((j*1.6+ct*1.4)%27);ang=.13*math.sin(t*.6+j*.6)+j*.09
   portal(z,3.1,ang,mat=0 if j%3 else 2,seed=j*.3)
   for k in range(4):
    aa=k*math.pi/2+math.pi/4+ang;put('orb',(math.cos(aa)*3,math.sin(aa)*4.3,z),.12,mat=1,seed=k)
  for j in range(32):
   ang=j*2.399+t*.2;rr=2.5+.4*math.sin(j*4+t)
   put('box',(rr*math.cos(ang),rr*1.5*math.sin(ang),-2-(j%5)),(.16,.45,.045),(t*.4+j,t*.6+j,ang),mat=0,seed=j)
 elif ch==4:
  stage=min(3,int(ct/2.424));level=(ct/2.424)%1
  for j in range(12+stage*4):
   ang=j*TAU/(12+stage*4)+t*.25;rr=1.8+stage*.12
   base=np.array([math.cos(ang)*rr,math.sin(ang)*rr*1.3,-2.5]);tip=base+np.array([math.cos(ang)*1.0,math.sin(ang)*1.5,.6*math.sin(t*1.5+j)])
   rod(base,tip,.045,mat=0,seed=j);put('orb',tip,.12,mat=1,seed=j)
   for k in range(3):
    b=tip+np.array([math.cos(ang+k*1.4+t*.3)*.55,math.sin(ang+k*1.4+t*.3)*.55,-.3]);rod(tip,b,.018,mat=2,seed=j*.3)
    put('petal',b,(.35,.5,.4),(t*.3,j,ang+k),mat=0,seed=k)
  for j in range(9+stage*3):
   rr=1.5+j*.2;put('ribbon',(0,0,-2.8-j*.25),(rr,rr*1.2,1.1),(math.sin(t*.4+j)*.4,t*.22+j*.12,t*.3*(-1)**j),mat=1 if j%4==0 else 0,seed=j*.31)
 elif ch in [5,6]:
  # Impossible room: real bed, receding doorframes, clocks and load-bearing type.
  room=vanish;rev=-1 if ch==6 else 1
  for j in range(10):portal(-2-j*2,3.7*room,.10*math.sin(ct*.4+j)*rev,mat=0,seed=j)
  for j in range(17):
   z=-1-j*.95
   put('box',(0,-3.2*room,z),(7*room,.07,.06),mat=1,bright=.5)
   for side in [-1,1]:put('box',(side*3.45*room,0,z),(.04,6.4*room,.05),mat=0)
  bed=matrix((0,-2.3,-2.7),room,(.15,.35*math.sin(ct*.3),0))
  put('box',M=bed@matrix((0,0,0),(2.8,.18,3.3)),mat=0)
  for x in [-1.3,1.3]:
   for z in [-1.5,1.5]:put('rod',M=bed@matrix((x,.1,z),(.065,.065,1.5),(math.pi/2,0,0)),mat=1)
  for j in range(8):put('box',M=bed@matrix((0,.15,(j-3.5)*.4),(2.6,.06,.08)),mat=1)
  for j in range(8):
   ang=j*TAU/8+t*.035*rev;pos=(math.cos(ang)*2.6,math.sin(ang)*3.7,-1-j*.18);r=.48*room
   put('ring',pos,r,(.1,.1,ang),mat=1,seed=j*.2)
   for k in range(12):
    aa=k*TAU/12;put('box',(pos[0]+r*.85*math.cos(aa),pos[1]+r*.85*math.sin(aa),pos[2]),(.015*room,.07*room,.02),(0,0,aa-math.pi/2),mat=2,seed=j)
   rod(pos,(pos[0]+r*.7*math.cos(t*(j+1)*.7),pos[1]+r*.7*math.sin(t*(j+1)*.7),pos[2]),.018*room,mat=1)
 elif ch==7:
  for j in range(12):
   z=-2-j*.85;rr=2.5+.4*math.sin(j*.7+ct*.6)
   portal(z,rr,.35*math.sin(ct*.5+j*.4),mat=0 if j%3 else 2,seed=j*.2)
   put('ring',(0,0,z),(rr*1.05,rr*1.3,.5),(.3*math.sin(t*.7+j),t*.15+j*.3,t*.25*(-1)**j),mat=1 if j%4==0 else 0,seed=j)
  for j in range(36):
   ang=j*TAU/36+t*.2;rr=2.4+.4*math.sin(t*1.4+j*.4);p=(rr*math.cos(ang),rr*1.5*math.sin(ang),-.8-math.sin(j+t)*.7)
   put('petal',p,(.65,.8,.5),(.6*math.sin(t*2+j),t*.3+j,ang-math.pi/2),mat=1 if j%4==0 else 0,seed=j*.3)
   rod(p,(p[0]*1.3,p[1]*1.3,-3),.025,mat=2 if j%5==0 else 0,seed=j*.2)
 # Every lyric is an extruded physical mesh. Copies make ribs, tunnels, swarms.
 key=typemap[q['text']];tilt=.08*math.sin(t*1.4)
 hero=matrix((0,.10*math.sin(t*1.1),.55),.91+hit*.02,(.06*math.sin(t),.10*math.sin(t*.7),tilt))
 put(key,M=hero,mat=1,bright=1.1,seed=i*.41)
 # Black-chrome shell physically behind the readable ceramic face.
 put(key,M=matrix((0,0,.32),.94,(0,.08*math.sin(t*.7),tilt)),mat=0,bright=.85,seed=i*.41)
 if not alone:
  # Smaller echoes live behind and around the hero; never a separate caption plane.
  for j in range(4):
   z=-3.5-j*2.8;sc=1.0+j*.08;angle=.15*math.sin(t*.5+j)*(-1)**j
   put(key,(.1*math.sin(t+j),.1*math.cos(t+j),z),sc,(.04,.06,angle),mat=0,bright=.55,seed=j*.3)
  for j in range(10 if ch in (2,4,7) else 6):
   ang=j*TAU/(10 if ch in (2,4,7) else 6)+t*.19;rad=3.0
   put(key,(rad*math.cos(ang),rad*1.45*math.sin(ang),-1.7-(j%2)*1.7),.30,(.3*math.sin(t*.6+j),.28*math.sin(t+j),ang+math.pi/2),mat=0 if j%2 else 2,bright=.7,seed=j*.2)
 else:
  # The empty ALONE moments make the surrounding overload feel immense.
  for j in range(12):
   ang=j*TAU/12;rad=2.3+smooth(.2,1,progress)*2
   put('box',(math.cos(ang)*rad,math.sin(ang)*rad,-1),(.04,.18,.025),(t+j,t*.7+j,ang),mat=1,seed=j)
 # Cables connect the word structure to its surroundings.
 if not alone:
  for side in [-1,1]:
   for j in range(10):
    x=side*(1.7+j*.07);y=(j-4.5)*.23
    a1=(x,y,-.05);b1=(side*(2.7+.15*math.sin(t+j)),y*2.7,-1.2-(j%3)*.3)
    rod(a1,b1,.010 if j%2 else .016,mat=0 if j%3 else 2,seed=j*.2,bright=.75)
 # Render all depth layers together, then restrained optical finishing.
 fbo.use();fbo.clear(.002,.002,.005,1,depth=1);ctx.enable(moderngl.DEPTH_TEST);ctx.disable(moderngl.CULL_FACE)
 for key,instances in objects.items():
  va,ib=gpu[key];data=np.array(instances,'f4');ib.write(data.tobytes());pr['istext'].value=int(key.startswith('t'));va.render(moderngl.TRIANGLES,instances=len(instances))
 ctx.disable(moderngl.DEPTH_TEST);out.use();color.use(0)
 for k,v in {'time':t,'hit':hit,'accent':accent,'energy':bass,'chapter':ch}.items():
  if k in post:post[k].value=v
 quad.render(moderngl.TRIANGLE_STRIP);return out.read(components=3,alignment=1)
if a.stills:
 for t in map(float,a.times.split(',')):
  st=time.monotonic();Image.frombytes('RGB',(W,H),frame(t)).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(f'frame-{t:05.2f}.jpg',quality=95);print(t,round(time.monotonic()-st,2),flush=True)
else:
 cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(a.fps),'-i','-']
 if not a.silent:cmd+=['-ss',str(a.start),'-i','soundtrack.m4a','-map','0:v','-map','1:a','-c:a','copy']
 cmd+=['-vf','vflip,scale=iw:ih:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709','-filter_threads','1','-c:v','libx264','-preset','veryfast','-crf','16','-maxrate','110M','-bufsize','160M','-threads','2','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-t',str(a.duration),'-movflags','+faststart',a.output]
 enc=subprocess.Popen(cmd,stdin=subprocess.PIPE);begin=time.monotonic();count=round(a.duration*a.fps)
 for i in range(count):
  enc.stdin.write(frame(a.start+i/a.fps))
  if i%60==0:print(f'{i}/{count} | {i/max(.01,time.monotonic()-begin):.2f} fps',flush=True)
 enc.stdin.close()
 if enc.wait()!=0:raise RuntimeError('Encoding failed')
