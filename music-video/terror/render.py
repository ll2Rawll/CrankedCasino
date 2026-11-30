import os
os.environ.setdefault('LP_NUM_THREADS','3')
import argparse,bisect,json,subprocess,time
from pathlib import Path
import numpy as np
import moderngl
from PIL import Image,ImageDraw,ImageFont,ImageFilter
P=Path(__file__).resolve().parent
os.chdir(P)
args=argparse.ArgumentParser()
args.add_argument('--width',type=int,default=2160)
args.add_argument('--fps',type=int,default=60)
args.add_argument('--start',type=float,default=0)
args.add_argument('--duration',type=float,default=60)
args.add_argument('--silent',action='store_true')
args.add_argument('--stills',action='store_true')
args.add_argument('--output',default='MONEY_MACHINE_TERROR_4K60.mp4')
a=args.parse_args()
W=a.width;H=W*16//9
cues=json.load(open('cues_r3.json'));starts=[q['start'] for q in cues]
bands=np.load('bands.npy')
ctx=moderngl.create_standalone_context(backend='egl')
pr=ctx.program(vertex_shader="""#version 330
in vec2 pos;
out vec2 uv;
void main(){uv=vec2(pos.x*.5+.5,.5-pos.y*.5);gl_Position=vec4(pos,0.,1.);}
""",fragment_shader=Path('nightmare.frag').read_text())
vao=ctx.simple_vertex_array(pr,ctx.buffer(np.array([-1,-1,1,-1,-1,1,1,1],dtype='f4').tobytes()),'pos')
fbo=ctx.simple_framebuffer((W,H),components=3);fbo.use()
def text_mask(q):
    im=Image.new('L',(2160,1360));d=ImageDraw.Draw(im)
    top,bottom=q['text'].split(' / ')
    trailing=''
    if bottom.lower()=='coming':
        trailing='COMING'
        top,bottom='',top
    top=top.upper()
    main=bottom.upper()
    lines=[main]
    if main=='MONEY MACHINE':lines=['MONEY','MACHINE']
    if main in ['WHAT’S THE DEAL','TO GO TO BED']:lines=main.split(' THE ') if ' THE ' in main else ['TO GO','TO BED']
    if main=='WHAT’S THE DEAL':lines=['WHAT’S','THE DEAL']
    # Keep all supplied wording in the foreground. Compact qualifiers float above the larger line.
    size=420 if len(lines)==2 else 520
    font=ImageFont.truetype('Anton.ttf',size)
    while max(d.textlength(x,font=font) for x in lines)>2010:
        size-=4;font=ImageFont.truetype('Anton.ttf',size)
    total=size*1.08*len(lines)
    y=(1360-total)*.5+90
    small=ImageFont.truetype('BarlowCondensed-BlackItalic.ttf',124)
    tw=d.textlength(top,font=small)
    d.text(((2160-tw)/2,y-160),top,font=small,fill=248)
    for line in lines:
        b=d.textbbox((0,0),line,font=font)
        tw=d.textlength(line,font=font)
        d.text(((2160-tw)/2,y-b[1]),line,font=font,fill=255)
        y+=size*1.08
    if trailing:
        tw=d.textlength(trailing,font=small)
        d.text(((2160-tw)/2,y-35),trailing,font=small,fill=248)
    return im
ty=ctx.texture((2160,1360),1);ty.filter=(moderngl.LINEAR,moderngl.LINEAR);ty.repeat_x=False;ty.repeat_y=False;ty.use(0)
pr['lyric'].value=0
face_image=Image.open('face.png').convert('L')
ft=ctx.texture(face_image.size,1,face_image.tobytes());ft.filter=(moderngl.LINEAR,moderngl.LINEAR);ft.repeat_x=False;ft.repeat_y=False;ft.use(1);pr['face'].value=1
pr['resolution'].value=(W,H)
# Every sung line gets its own shot; emphasis words change the optical field.
shots=[0,1,3,2,4,6,2,1,0,3,4,2,7,5,3,1,6,5,7,3,0,4,6,2,7]
current=-1
def frame(t):
    global current
    i=max(0,bisect.bisect_right(starts,t)-1);q=cues[i]
    if i!=current:ty.write(text_mask(q).tobytes());current=i
    mode=shots[q['bar']]
    # Refrain accelerates through different optical geometries. The verse allows the faces to emerge.
    if q['phrase']>0 and q['bar']<12:mode=[mode,2,4,0,3,6,1,5][(mode+q['phrase']*2)%8]
    if 'YEAH' in q['text']:mode=7
    energy=bands[:,min(3599,int(t*60))]
    phase=((t+.33)*99/60)%1
    vals={'time':t,'bass':float(energy[0]),'mid':float(energy[1]),'high':float(energy[2]),'hit':float(np.exp(-phase*6)*(.35+.65*energy[0])),'age':max(0,t-q['start']),'number':float(i),'mode':mode,'treatment':(q['bar']+q['phrase'])%4}
    for k,v in vals.items():
        if k in pr:pr[k].value=v
    vao.render(moderngl.TRIANGLE_STRIP)
    return fbo.read(components=3,alignment=1)
if a.stills:
    for t in [.45,3.3,5.8,10.6,15.9,21.2,27.7,29.3,34.2,37.8,41.5,46.6,50.8,55.5,59.6]:
        im=Image.frombytes('RGB',(W,H),frame(t)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        im.save(f'proof-{t:04.1f}.jpg',quality=93)
else:
    cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(a.fps),'-i','-']
    if not a.silent:cmd+=['-ss',str(a.start),'-i','soundtrack.m4a','-map','0:v','-map','1:a','-c:a','copy']
    cmd+=['-vf','vflip','-filter_threads','1','-c:v','libx264','-preset','veryfast','-crf','16','-maxrate','180M','-bufsize','240M','-threads','2','-pix_fmt','yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-t',str(a.duration),'-movflags','+faststart',a.output]
    encoder=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    begin=time.monotonic()
    count=round(a.duration*a.fps)
    for i in range(count):
        encoder.stdin.write(frame(a.start+i/a.fps))
        if i%90==0:print(f'{i}/{count} | {i/max(.01,time.monotonic()-begin):.1f}fps',flush=True)
    encoder.stdin.close()
    if encoder.wait()!=0:raise RuntimeError('Encoding failed')
