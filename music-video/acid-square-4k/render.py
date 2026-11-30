import os
os.environ.setdefault('LP_NUM_THREADS','3')
import argparse,bisect,json,subprocess,time,hashlib
from pathlib import Path
import numpy as np
from scipy.ndimage import distance_transform_edt
import moderngl
from PIL import Image,ImageDraw,ImageFont
P=Path(__file__).resolve().parent;os.chdir(P)
ap=argparse.ArgumentParser()
for k,v,typ in [('width',4096,int),('fps',60,int),('start',0.,float),('duration',60.,float)]:ap.add_argument('--'+k,type=typ,default=v)
ap.add_argument('--hashes',default='');ap.add_argument('--silent',action='store_true');ap.add_argument('--stills',action='store_true')
ap.add_argument('--times',default='.65,1.9,2.4,3.1,4.9,6.5,8.3,10.4,13.1,15.2,18.0,20.7,23.1,25.7,27.9,29.4,32.7,35.3,37.4,40.1,42.4,44.8,47.0,49.6,51.8,54.1,56.5,58.5')
ap.add_argument('--output',default='SQUARE_WORDS_RGBA.mkv')
a=ap.parse_args();W=a.width;H=W;N=3072; FONT_SCALE=2; LINE_W=4096; LINE_H=512
cues=json.load(open('cues_r3.json'));starts=[q['start'] for q in cues];bands=np.load('bands.npy')
ctx=moderngl.create_standalone_context(backend='egl')
pr=ctx.program(vertex_shader='''#version 330
in vec2 pos;out vec2 uv;void main(){uv=vec2(pos.x*.5+.5,.5-pos.y*.5);gl_Position=vec4(pos,0.,1.);}
''',fragment_shader=Path('acid.frag').read_text())
vao=ctx.simple_vertex_array(pr,ctx.buffer(np.array([-1,-1,1,-1,-1,1,1,1],dtype='f4').tobytes()),'pos')
fbo=ctx.simple_framebuffer((W,H),components=4);fbo.use()
def typeface(sz):return ImageFont.truetype('Shrikhand.ttf',int(sz))
def make_sdf(im,norm):
    b=np.array(im)>128
    d=distance_transform_edt(~b)-distance_transform_edt(b)
    return (d/norm).astype('f4')
cache={}
def shapes(q):
    text=q['text'].replace(' / ',' ').upper()
    if text in cache:return cache[text]
    prefix,main=q['text'].upper().split(' / ')
    # All words occupy the same optical surface, in their sung order.
    if main=='COMING':lines=prefix.split()+['COMING']
    elif main=='MONEY MACHINE':lines=[prefix,'MONEY','MACHINE']
    elif main=='WHAT’S THE DEAL':lines=[prefix,'WHAT’S','THE DEAL']
    elif main=='TO GO TO BED':lines=[prefix,'TO GO','TO BED']
    elif main=='UP FOR DAYS':lines=[prefix,'UP FOR','DAYS']
    elif main in ('BIG BOYS','BIG STUFF','BIG TRUCKS'):lines=[prefix]+main.split()
    else:lines=[prefix,main]
    im=Image.new('L',(N,N));d=ImageDraw.Draw(im)
    fonts=[];heights=[]
    for ln in lines:
        size=(440 if len(lines)==3 else 560)*FONT_SCALE
        font=typeface(size)
        while d.textlength(ln,font=font)>N*.91:size-=3;font=typeface(size)
        fonts.append(font);b=d.textbbox((0,0),ln,font=font);heights.append(b[3]-b[1])
    total=sum(heights)+35*FONT_SCALE*(len(lines)-1);y=(N-total)/2
    for ln,f,h in zip(lines,fonts,heights):
        b=d.textbbox((0,0),ln,font=f)
        d.text(((N-d.textlength(ln,font=f))/2,y-b[1]),ln,font=f,fill=255);y+=h+35*FONT_SCALE
    line=Image.new('L',(LINE_W,LINE_H));d=ImageDraw.Draw(line);sz=240*FONT_SCALE;f=typeface(sz)
    while d.textlength(text,font=f)>2000*FONT_SCALE:sz-=2;f=typeface(sz)
    b=d.textbbox((0,0),text,font=f);h=b[3]-b[1]
    # Fill vertical line texture without changing the word order.
    d.text(((LINE_W-d.textlength(text,font=f))/2,(LINE_H-h)/2-b[1]),text,font=f,fill=255)
    b=line.getbbox()
    line=line.crop((0,max(0,b[1]-10*FONT_SCALE),LINE_W,min(LINE_H,b[3]+10*FONT_SCALE))).resize((LINE_W,LINE_H),Image.Resampling.LANCZOS)
    val=(make_sdf(im,N),make_sdf(line,LINE_H));cache[text]=val;return val
def tex(name,unit,size):
    t=ctx.texture(size,1,dtype='f4');t.filter=(moderngl.LINEAR,moderngl.LINEAR);t.repeat_x=False;t.repeat_y=False;t.use(unit);pr[name].value=unit;return t
now=tex('glyph',0,(N,N));old=tex('oldglyph',1,(N,N));line=tex('lineglyph',2,(LINE_W,LINE_H));oldline=tex('oldlineglyph',3,(LINE_W,LINE_H))
if 'resolution' in pr:pr['resolution'].value=(W,H)
scenes=[0,1,10,3,11,5,12,7,13,1,4,9,3,6,11,5,8,2,12,9,13,1,10,11,0]
current=-1
def frame(t):
    global current
    i=max(0,bisect.bisect_right(starts,t)-1);q=cues[i]
    if i!=current:
        n,l=shapes(q);o,ol=shapes(cues[max(0,i-1)])
        now.write(n.tobytes());line.write(l.tobytes());old.write(o.tobytes());oldline.write(ol.tobytes());current=i
    e=bands[:,min(3599,int(t*60))];phase=((t+.33)*99/60)%1
    pulse=max([np.exp(-(t-h)*11) if t>=h else 0 for h in q['accents']]+[0])
    ag=max(0,t-q['start']);dur=q['end']-q['start'];b=q['bar'];mode=scenes[b]
    prevmode=scenes[cues[max(0,i-1)]['bar']]
    vals={'time':t,'bass':float(e[0]),'mid':float(e[1]),'high':float(e[2]),'hit':float(np.exp(-phase*6)*(.35+.65*e[0])),
      'accent':float(pulse),'age':ag,'progress':min(1,ag/dur),'number':float(i),'scene':mode,'previous':prevmode,'section':b,'morph':min(1,ag/min(.19,dur*.30)) if i else 1.}
    for k,v in vals.items():
        if k in pr:pr[k].value=v
    vao.render(moderngl.TRIANGLE_STRIP)
    return fbo.read(components=4,alignment=1)
if a.stills:
    for t in map(float,a.times.split(',')):
        Image.frombytes('RGBA',(W,H),frame(t)).transpose(Image.Transpose.FLIP_TOP_BOTTOM).save(f'proof-{t:05.2f}.png')
else:
    cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgba','-s',f'{W}x{H}','-r',str(a.fps),'-i','-']
    if not a.silent:cmd+=['-ss',str(a.start),'-i','soundtrack.m4a','-map','0:v','-map','1:a','-c:a','copy']
    cmd+=['-vf','vflip','-filter_threads','1','-c:v','ffv1','-level','3','-coder',('0' if W>=2048 else '1'),'-context',('0' if W>=2048 else '1'),'-g','1','-slices','16','-threads','3','-pix_fmt','bgra','-t',str(a.duration),a.output]
    enc=subprocess.Popen(cmd,stdin=subprocess.PIPE);begin=time.monotonic();count=round(a.duration*a.fps)
    checks=[];bounds=[W,H,0,0];transparent=[1.,0.]
    for i in range(count):
        raw=frame(a.start+i/a.fps)
        if a.hashes:
            alpha=np.frombuffer(raw,dtype='u1').reshape(H,W,4)[::-1,:,3].copy()
            checks.append(hashlib.md5(alpha.tobytes()).hexdigest())
            occupied=alpha>0;ys=np.flatnonzero(occupied.any(axis=1));xs=np.flatnonzero(occupied.any(axis=0))
            if len(xs):bounds=[min(bounds[0],int(xs[0])),min(bounds[1],int(ys[0])),max(bounds[2],int(xs[-1])+1),max(bounds[3],int(ys[-1])+1)]
            empty=float(np.mean(alpha==0));transparent=[min(transparent[0],empty),max(transparent[1],empty)]
        enc.stdin.write(raw)
        if i%30==0:print(f'{i}/{count} | {i/max(.01,time.monotonic()-begin):.2f} fps',flush=True)
    enc.stdin.close()
    if enc.wait()!=0:raise RuntimeError('Encoding failed')
    if a.hashes:Path(a.hashes).write_text(json.dumps({'width':W,'height':H,'fps':a.fps,'start':a.start,'frames':count,'alpha_md5':checks,'union_bbox':bounds,'transparent_fraction_range':transparent}))
