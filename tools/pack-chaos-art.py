"""Pack original Blender renders; retains detailed surfaces at game scale."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os,json,tempfile
src=Path(os.environ.get('CHAOS_BAKE_DIR',str(Path(tempfile.gettempdir())/'chaos-bakes')))
dst=Path(__file__).resolve().parents[1]/'assets'/'chaos';dst.mkdir(parents=True,exist_ok=True)
def trimmed(name):
    im=Image.open(src/(name+'.png')).convert('RGBA');return im.crop(im.getbbox())
im=trimmed('cannon');im.thumbnail((384,540),Image.Resampling.LANCZOS);im.save(dst/'cannon.webp',quality=96)
atlas=Image.new('RGBA',(1536,384))
for i in range(4):
    im=trimmed('target-'+str(i));im.thumbnail((352,364),Image.Resampling.LANCZOS)
    atlas.paste(im,(i*384+(384-im.width)//2,(384-im.height)//2),im)
atlas.save(dst/'targets.webp',quality=95)
bg=Image.open(src/'terrace.png').convert('RGB');bg.save(dst/'terrace.webp',quality=91)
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
