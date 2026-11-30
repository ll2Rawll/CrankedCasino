import os
os.environ.setdefault('LP_NUM_THREADS','3')
import argparse,bisect,json,subprocess,time
from pathlib import Path
import numpy as np
import moderngl
from PIL import Image,ImageDraw,ImageFont
P=Path(__file__).resolve().parent
os.chdir(P)
ap=argparse.ArgumentParser()
ap.add_argument('--width',type=int,default=2160)
ap.add_argument('--fps',type=int,default=60)
ap.add_argument('--start',type=float,default=0)
ap.add_argument('--duration',type=float,default=60)
ap.add_argument('--silent',action='store_true')
ap.add_argument('--stills',action='store_true')
ap.add_argument('--times',default='.65,3.1,5.4,8.3,10.4,13.1,15.2,18.0,20.7,23.1,25.7,27.9,29.4,32.7,35.3,37.4,40.1,42.4,44.8,47.0,49.6,51.8,54.1,56.5,58.5')
ap.add_argument('--output',default='MONEY_MACHINE_FEVER_DREAM_4K60.mp4')
a=ap.parse_args();W=a.width;H=W*16//9
cues=json.load(open('cues_r3.json'));starts=[q['start'] for q in cues]
bands=np.load('bands.npy')
ctx=moderngl.create_standalone_context(backend='egl')
pr=ctx.program(vertex_shader='''#version 330
in vec2 pos;out vec2 uv;
void main(){uv=vec2(pos.x*.5+.5,.5-pos.y*.5);gl_Position=vec4(pos,0.,1.);}
''',fragment_shader=Path('fever.frag').read_text())
vao=ctx.simple_vertex_array(pr,ctx.buffer(np.array([-1,-1,1,-1,-1,1,1,1],dtype='f4').tobytes()),'pos')
fbo=ctx.simple_framebuffer((W,H),components=3);fbo.use()
def fit(d,text,maxw,sz,font='Anton.ttf'):
    f=ImageFont.truetype(font,sz)
    while d.textlength(text,font=f)>maxw:
        sz-=2;f=ImageFont.truetype(font,sz)
    return f
def center(d,text,y,f):
    b=d.textbbox((0,0),text,font=f)
    d.text(((2160-d.textlength(text,font=f))/2,y-b[1]),text,font=f,fill=255)
def masks(q):
    prefix,main=q['text'].upper().split(' / ')
    trailing=''
    if main=='COMING':trailing='COMING';main=prefix;prefix='' 
    lines=[main]
    splits={'MONEY MACHINE':['MONEY','MACHINE'],'WHAT’S THE DEAL':['WHAT’S','THE DEAL'],'TO GO TO BED':['TO GO','TO BED'],'UP FOR DAYS':['UP FOR','DAYS'],'ONCE AGAIN':['ONCE','AGAIN'],'BIG TRUCKS':['BIG','TRUCKS'],'BIG STUFF':['BIG','STUFF']}
    lines=splits.get(main,lines)
    im=Image.new('L',(2160,1600));d=ImageDraw.Draw(im)
    f=fit(d,max(lines,key=len),1970,520 if len(lines)==1 else 440)
    heights=[d.textbbox((0,0),ln,font=f)[3]-d.textbbox((0,0),ln,font=f)[1] for ln in lines]
    total=sum(heights)+38*(len(lines)-1)
    y=(1600-total)/2+65
    pf=fit(d,prefix,1740,145,'BarlowCondensed-BlackItalic.ttf')
    center(d,prefix,y-185,pf)
    for ln,h in zip(lines,heights):center(d,ln,y,f);y+=h+38
    if trailing:center(d,trailing,y+25,pf)
    # A single-line texture lets the same words become rings, ribbons and walls.
    line=Image.new('L',(2160,400));d=ImageDraw.Draw(line)
    f=fit(d,main,2040,310);center(d,main,(400-f.size*.76)/2,f)
    return im,line
def texture(name,unit,image):
    tex=ctx.texture(image.size,1,image.convert('L').tobytes())
    tex.filter=(moderngl.LINEAR,moderngl.LINEAR);tex.repeat_x=False;tex.repeat_y=False
    tex.use(unit);pr[name].value=unit
    return tex
ty=texture('lyric',0,Image.new('L',(2160,1600)))
strip=texture('striptype',1,Image.new('L',(2160,400)))
atlas=texture('atlas',2,Image.open('atlas.png'))
pr['resolution'].value=(W,H)
shots=[0,1,2,3,4,5,6,7,1,8,3,9,10,11,12,13,10,11,12,13,6,9,4,8,0]
current=-1
def frame(t):
    global current
    i=max(0,bisect.bisect_right(starts,t)-1);q=cues[i]
    if i!=current:
        l,s=masks(q);ty.write(l.tobytes());strip.write(s.tobytes());current=i
    e=bands[:,min(3599,int(t*60))]
    phase=((t+.33)*99/60)%1
    accents=q['accents']
    pulse=max([np.exp(-(t-h)*16) if t>=h else 0 for h in accents]+[0])
    mode=shots[q['bar']]
    composition=[0,1,2,3,4,5,6,7,2,4,1,6,3,7,5,0,4,2,6,1,7,5,2,4,0][q['bar']]
    if q['phrase']==2:composition=6
    vals={'time':t,'bass':float(e[0]),'mid':float(e[1]),'high':float(e[2]),'hit':float(np.exp(-phase*6)*(.35+.65*e[0])),
          'accent':float(pulse),'age':max(0,t-q['start']),'progress':min(1,(t-q['start'])/(q['end']-q['start'])),
          'number':float(i),'mode':mode,'composition':composition,'phrase':q['phrase'],'section':q['bar']}
    for k,v in vals.items():
        if k in pr:pr[k].value=v
    vao.render(moderngl.TRIANGLE_STRIP)
    return fbo.read(components=3,alignment=1)
if a.stills:
    for t in map(float,a.times.split(',')):
        Image.frombytes('RGB',(W,H),frame(t)).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(f'proof-{t:05.2f}.jpg',quality=94)
else:
    cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(a.fps),'-i','-']
    if not a.silent:cmd+=['-ss',str(a.start),'-i','soundtrack.m4a','-map','0:v','-map','1:a','-c:a','copy']
    cmd+=['-vf','vflip','-filter_threads','1','-c:v','libx264','-preset','veryfast','-crf','16','-maxrate','110M','-bufsize','160M','-threads','2','-pix_fmt','yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-t',str(a.duration),'-movflags','+faststart',a.output]
    enc=subprocess.Popen(cmd,stdin=subprocess.PIPE);begin=time.monotonic();count=round(a.duration*a.fps)
    for i in range(count):
        enc.stdin.write(frame(a.start+i/a.fps))
        if i%60==0:print(f'{i}/{count} | {i/max(.01,time.monotonic()-begin):.2f} fps',flush=True)
    enc.stdin.close()
    if enc.wait()!=0:raise RuntimeError('Encoding failed')
