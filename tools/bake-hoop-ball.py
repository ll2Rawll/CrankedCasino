"""Render Hoop Shoot's original lit basketball atlas; no runtime texture generation.
Requires Pillow and numpy. 64 orientations, 128 px each, 4 MiB decoded.
"""
from pathlib import Path
import numpy as np
from PIL import Image

size = 128
y, x = np.mgrid[0:size, 0:size].astype(float)
x = (x + .5 - size/2) / (size/2-2)
y = (y + .5 - size/2) / (size/2-2)
r2 = x*x+y*y
z = np.sqrt(np.maximum(0, 1-r2))
mask = np.clip((1-np.sqrt(r2))*size/2, 0, 1)
atlas = Image.new('RGBA', (size*8, size*8))
for frame in range(64):
    a = frame/64*np.pi*2
    xx = x*np.cos(a)-y*np.sin(a)
    yy = x*np.sin(a)+y*np.cos(a)
    yy, zz = yy*.91-z*.414, yy*.414+z*.91
    u = np.arctan2(zz, xx)
    v = np.arcsin(np.clip(yy, -1, 1))
    # Stable material coordinates: the leather grain rotates with the seams.
    grain = np.sin(u*145+np.sin(v*180)*.3)*np.sin(v*180)
    grooves = np.minimum(np.minimum(np.abs(xx),np.abs(yy)),np.abs(zz))
    seam = np.clip((grooves-.022)/.014,0,1)
    light = np.clip(-x*.35-y*.58+z*.73,0,1)
    shade = .25+.75*light
    spec = np.clip(-x*.23-y*.38+z*.895,0,1)**30*.18
    rgb = np.stack([235*shade+spec*250, 83*shade+spec*175, 18*shade+spec*110],axis=2)
    rgb *= (.94+grain*.065)[:,:,None]
    rgb = rgb*seam[:,:,None]+np.array([20,12,9])*(1-seam[:,:,None])
    rgb += (np.clip((grooves-.035)/.006,0,1)*(1-np.clip((grooves-.042)/.006,0,1))*light*17)[:,:,None]
    arr=np.dstack([np.clip(rgb,0,255),mask*255]).astype('uint8')
    atlas.paste(Image.fromarray(arr),(frame%8*size,frame//8*size))
root=Path(__file__).resolve().parents[1]
atlas.save(root/'assets/hoop/ball.webp',lossless=True,method=6)
print('ball.webp: 64 lit orientations, 1024 × 1024')
