"""Pack baked Pulse Cut models and compose the menu and lobby art."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
import math, os, random, tempfile
import numpy as np

root = Path(__file__).resolve().parents[1]
directory = Path(os.environ.get('PULSE_BAKE_DIR', str(Path(tempfile.gettempdir()) / 'pulse-bakes')))
asset = root/'assets/pulse'
# A reusable, static surface texture keeps all per-frame grain work off the GPU.
grain = np.random.default_rng(119).integers(0, 255, (96, 96), dtype=np.uint8)
texture = np.empty((96, 96, 4), dtype=np.uint8)
texture[:, :, :3] = grain[:, :, None]
texture[:, :, 3] = np.where(grain > 210, 5, 2)
Image.fromarray(texture).save(asset/'grain.webp', lossless=True, method=6)
models = []
atlas = Image.new('RGBA',(2560,320))
for i in range(10):
    im = Image.open(directory/f'target-{i}.png').convert('RGBA')
    im = im.crop(im.getbbox())
    if i == 9:
        # Align to the sphere's body center; the slim fuse protrudes above it.
        scale = 224 / im.width
        local_center_y = im.height - im.width/2
    else:
        scale = 224 / im.height
        local_center_y = im.height/2
    scaled = im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS)
    atlas.alpha_composite(scaled,(i*256+128-scaled.width//2,160-round(local_center_y*scale)))
    models.append(im)
atlas.save(asset/'targets.webp',quality=95,method=6,alpha_quality=100)

rng=random.Random(71)
W,H=960,580
arena=Image.open(asset/'arena.webp').convert('RGBA')
bg=ImageEnhance.Brightness(arena.crop((60,335,660,700)).resize((W,H))).enhance(.77)
def layer():return Image.new('RGBA',(W,H))
def glow(base,overlay,r):
    return Image.alpha_composite(base,overlay.filter(ImageFilter.GaussianBlur(r)))

# Soft, directional atmospheric accents lie behind the silhouettes.
halo=layer(); hd=ImageDraw.Draw(halo)
hd.ellipse((150,105,470,350),fill=(146,21,104,102));hd.ellipse((510,270,785,459),fill=(1,106,135,95))
bg=glow(bg,halo,70)
def rotate_fit(im,height,angle):
    obj=im.resize((round(im.width*height/im.height),height),Image.Resampling.LANCZOS)
    return obj.rotate(angle,Image.Resampling.BICUBIC,expand=True)

def place(im,x,y):
    bg.alpha_composite(im,(int(x-im.width/2),int(y-im.height/2)))

def sliced(im,cx,cy,height,angle,spread):
    obj=rotate_fit(im,height,angle); w,h=obj.size
    yy,xx=np.mgrid[:h,:w]
    cut=yy-(h*.46-(xx-w/2)*.40)
    front=np.asarray(obj).copy()
    for side in (1,-1):
        arr=front.copy()
        arr[:,:,3]*=(side*cut>=0)
        # A narrow material seam follows the shell's local thickness.
        seam=(side*cut>=0)&(side*cut<3)&(arr[:,:,3]>0)
        arr[seam,:3]=(255,248,218)
        dx,dy=side*spread*.40,side*spread
        place(Image.fromarray(arr),cx+dx,cy+dy)
    # Open cross-section: a bright faceted inner ribbon.
    gl=layer(); d=ImageDraw.Draw(gl)
    for j in range(14):
        t=(j-7)/7; x=cx+t*w*.30; y=cy-h*.04-(x-cx)*.40
        sx=rng.uniform(2,8); sy=rng.uniform(2,7)
        d.polygon([(x-sx,y),(x,y-sy),(x+sx,y-2),(x+1,y+sy)],fill=(255,180+rng.randrange(60),224,220))
    return gl
place(rotate_fit(models[8],102,-24),733,156)
place(rotate_fit(models[4],187,-18),671,350)
gl=sliced(models[0],409,265,259,16,12)
bg=glow(bg,gl,8);bg.alpha_composite(gl)
# The launch and cut path arc from the foreground into the arena.
trail=layer(); td=ImageDraw.Draw(trail)
for i in range(175):
    a=i/175; b=(i+1)/175
    def point(t):return (172+592*t,414-423*t+58*t*t)
    alpha=int(20+200*math.sin(math.pi*a)**.75)
    td.line([point(a),point(b)],fill=(78,224,255,alpha),width=1+round(math.sin(math.pi*a)*3))
bloom=layer(); bd=ImageDraw.Draw(bloom)
for i in range(175):
    a=i/175;b=(i+1)/175
    bd.line([point(a),point(b)],fill=(40,198,255,round(180*math.sin(math.pi*a)**2)),width=10)
bg=glow(bg,bloom,9);bg=glow(bg,trail,3);bg.alpha_composite(trail)
spark=layer(); sd=ImageDraw.Draw(spark)
for n in range(115):
    t=rng.uniform(-1,1);x=418+t*158;y=257-t*65+rng.gauss(0,24)*(1-abs(t)*.45)
    l=rng.uniform(1,7)*(1-abs(t)*.45)
    color=(255,165+rng.randrange(80),220,rng.randrange(70,230)) if n%3 else (137,247,255,210)
    sd.polygon([(x-l,y+l*.29),(x,y-l*.65),(x+l*.9,y-l*.3),(x+.3*l,y+l*.42)],fill=color)
bg=glow(bg,spark,5);bg.alpha_composite(spark)
bg.convert('RGB').save(asset/'hero.webp',quality=91,method=6)
card=bg.crop((207,0,787,580))
card.resize((600,600),Image.Resampling.LANCZOS).convert('RGB').save(root/'assets/img/card-pulse.webp',quality=90,method=6)
