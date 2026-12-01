"""Build quiet, procedural song backgrounds and compose the original 3D props.
No generated scenery is used: every background is a restrained mathematical
color wash. Original Blender renders in --work supply the five prop poses.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import argparse
import tempfile
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument('--work', type=Path, default=Path(tempfile.gettempdir())/'beat-art')
parser.add_argument('--stages-only',action='store_true')
args=parser.parse_args()
repo=Path(__file__).resolve().parents[1]
out=repo/'assets/beat'
out.mkdir(parents=True,exist_ok=True)
worlds=['garden','chrome','sugar']
# Muted ink, amber and lilac fields leave the bright interactive objects legible.
settings=[((16,22,46),(44,72,83)),((24,23,35),(79,54,56)),((35,26,57),(88,67,103))]
y,x=np.mgrid[0:1440,0:720].astype(float)
x=x/720;y=y/1440
for world,(base,accent) in zip(worlds,settings):
    wash=np.exp(-((x-.5)**2/.35+(y-.37)**2/.25))*.74
    floor=np.maximum(0,(y-.62)/.38)*.10
    grain=np.sin(x*4711+y*3571)*.45
    rgb=np.stack([base[i]+(accent[i]-base[i])*wash+floor*accent[i]+grain for i in range(3)],axis=-1)
    Image.fromarray(np.uint8(np.clip(rgb,0,255))).save(out/f'{world}-stage.webp',quality=90,method=6)
if args.stages_only: raise SystemExit

atlas=Image.new('RGBA',(2560,1536))
covers=[]
for row,world in enumerate(worlds):
    for frame in range(5):
        im=Image.open(args.work/f'{world}-{frame}.png').convert('RGBA')
        atlas.alpha_composite(im.resize((512,512),Image.Resampling.LANCZOS),(frame*512,row*512))
    bg=Image.open(out/f'{world}-stage.webp').convert('RGBA')
    # A simple color field and one tactile object keep thumbnails readable.
    top=[25,0,18][row]
    cover=bg.crop((0,top,720,720+top)).resize((600,600),Image.Resampling.LANCZOS)
    centerpiece=Image.open(args.work/f'{world}-4.png').convert('RGBA').resize((400,400),Image.Resampling.LANCZOS)
    center_y=300
    x,y=(600-centerpiece.width)//2,center_y-centerpiece.height//2
    # Local stage illumination binds the inserted model to the scene rather
    # than surrounding its silhouette with a uniform sticker outline.
    light=Image.new('RGBA',cover.size);d=ImageDraw.Draw(light)
    tint=[(240,64,180,80),(255,167,86,70),(249,131,169,60)][row]
    d.ellipse((142,center_y-70,454,center_y+40),fill=tint)
    cover=Image.alpha_composite(cover,light.filter(ImageFilter.GaussianBlur(32)))
    cover.alpha_composite(centerpiece,(x,y))
    covers.append(cover)
    cover.resize((480,480),Image.Resampling.LANCZOS).convert('RGB').save(out/f'{world}-cover.webp',quality=88,method=6)
atlas.save(out/'bloom-atlas.webp',quality=91,alpha_quality=100,method=6)
covers[0].convert('RGB').save(repo/'assets/img/card-beat.webp',quality=90,method=6)
