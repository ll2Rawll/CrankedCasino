"""Pack original Blender renders; retains detailed surfaces at game scale."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os,json,tempfile
src=Path(os.environ.get('CHAOS_BAKE_DIR',str(Path(tempfile.gettempdir())/'chaos-bakes')))
dst=Path(__file__).resolve().parents[1]/'assets'/'chaos';dst.mkdir(parents=True,exist_ok=True)
def trimmed(name):
    im=Image.open(src/(name+'.png')).convert('RGBA');return im.crop(im.getbbox())
def clean_terrace(im):
    """Optional offline path-tracing cleanup; no denoiser ships to the browser."""
    binary=os.environ.get('CHAOS_OIDN_BIN')
    if not binary:return im
    import numpy as np
    import subprocess
    with tempfile.TemporaryDirectory(prefix='chaos-denoise-') as work:
        source=Path(work)/'source.pfm';result=Path(work)/'clean.pfm'
        pixels=np.asarray(im,dtype=np.float32)/255
        with source.open('wb') as f:
            f.write(f'PF\n{im.width} {im.height}\n-1.0\n'.encode())
            np.flipud(pixels).astype('<f4').tofile(f)
        subprocess.run([binary,'-d','cpu','--ldr',str(source),'--srgb','-q','high','--threads','3','-o',str(result)],check=True)
        with result.open('rb') as f:
            if f.readline().strip()!=b'PF':raise ValueError('Expected RGB PFM from denoiser')
            w,h=map(int,f.readline().split());scale=float(f.readline())
            cleaned=np.flipud(np.fromfile(f,dtype='<f4' if scale<0 else '>f4').reshape(h,w,3))
        if (w,h)!=im.size:raise ValueError('Denoiser changed image dimensions')
        # Retain a little source microtexture while removing Monte Carlo speckle.
        mixed=np.clip(cleaned*.88+pixels*.12,0,1)
        return Image.fromarray(np.rint(mixed*255).astype('uint8'),'RGB')
full=Image.open(src/'cannon.png').convert('RGBA');bounds=full.getbbox()
im=full.crop(bounds);im.thumbnail((512,720),Image.Resampling.LANCZOS);im.save(dst/'cannon.webp',quality=96)
parts=Image.new('RGBA',(im.width,im.height*2))
for i,name in enumerate(['cannon-base','cannon-barrel']):
    layer=Image.open(src/(name+'.png')).convert('RGBA').crop(bounds).resize(im.size,Image.Resampling.LANCZOS)
    parts.alpha_composite(layer,(0,i*im.height))
parts.save(dst/'cannon-parts.webp',quality=96)
atlas=Image.new('RGBA',(1536,384))
for i in range(4):
    im=trimmed('target-'+str(i));im.thumbnail((352,364),Image.Resampling.LANCZOS)
    atlas.alpha_composite(im,(i*384+(384-im.width)//2,(384-im.height)//2))
atlas.save(dst/'targets.webp',quality=95)
bg=clean_terrace(Image.open(src/'terrace.png').convert('RGB'));bg.save(dst/'terrace.webp',quality=91)
# Original composite hero and casino card, no separate large runtime illustration.
hero=bg.resize((720,1560),Image.Resampling.LANCZOS).crop((0,250,720,1150)).resize((960,1200))
shade=Image.new('RGBA',hero.size,(8,18,29,55));hero=Image.alpha_composite(hero.convert('RGBA'),shade)
c=trimmed('cannon');c.thumbnail((490,680),Image.Resampling.LANCZOS)
shadow=Image.new('RGBA',hero.size);d=ImageDraw.Draw(shadow);d.ellipse((190,890,790,1050),fill=(0,0,0,160));hero=Image.alpha_composite(hero,shadow.filter(ImageFilter.GaussianBlur(35)))
for i,(x,y,sz,angle) in enumerate([(40,110,210,-22),(635,240,260,19),(480,30,170,12)]):
    t=trimmed('target-'+str(i));t.thumbnail((sz,sz),Image.Resampling.LANCZOS);t=t.rotate(angle,resample=Image.Resampling.BICUBIC,expand=True)
    hero.alpha_composite(t,(x,y))
hero.alpha_composite(c,((960-c.width)//2,970-c.height));hero.save(dst/'hero.webp',quality=94)
card=hero.crop((0,160,960,960)).resize((720,600),Image.Resampling.LANCZOS)
card.save(dst.parent/'img'/'card-chaos.webp',quality=91)
print(json.dumps({p.name:p.stat().st_size for p in dst.glob('*.webp')}))
