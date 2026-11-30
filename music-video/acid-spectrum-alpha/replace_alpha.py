"""Keep compressed VP9 colour packets and replace only their WebM alpha payloads.
Both input videos must have exactly matching presentation timestamps. The alpha
input is a lossless, full-range grayscale-as-Y VP9 video. FFmpeg remuxes the
result afterward to rebuild seek indexes; there is no image recompression here.
"""
from pathlib import Path
from ebml_alpha import children,segment,vint,SEG,CLUSTER,GROUP,BLOCK,ADDS
import sys

def sizeint(n):
 for k in range(1,9):
  if n<(1<<(7*k))-1:return ((1<<(7*k))|n).to_bytes(k,'big')
 raise ValueError('Too large')
def element(eid,payload):return eid.to_bytes((eid.bit_length()+7)//8,'big')+sizeint(len(payload))+payload

def blockinfo(d,b,base):
 _,_,st,en=b;track,n=vint(d,st);rel=int.from_bytes(d[st+n:st+n+2],'big',signed=True);flags=d[st+n+2]
 assert flags&6==0,'Laced video packets are not supported'
 return track,base+rel,d[st+n+3:en]

def extract(d):
 out={};seg=segment(d)
 for eid,lo,st,en in children(d,seg[2],seg[3]):
  if eid!=CLUSTER:continue
  parts=list(children(d,st,en));base=next(int.from_bytes(d[a:b],'big') for k,_,a,b in parts if k==0xE7)
  for p in parts:
   if p[0]==0xA3:b=p
   elif p[0]==GROUP:b=next(x for x in children(d,p[2],p[3]) if x[0]==BLOCK)
   else:continue
   track,pts,packet=blockinfo(d,b,base)
   assert track==1 and pts not in out
   out[pts]=packet
 return out

color=Path(sys.argv[1]).read_bytes();alpha=extract(Path(sys.argv[2]).read_bytes());seg=segment(color);used=set();out=Path(sys.argv[3]).open('wb');out.write(color[:seg[1]]);out.write(SEG.to_bytes(4,'big')+bytes.fromhex('01ffffffffffffff'))
for eid,lo,st,en in children(color,seg[2],seg[3]):
 if eid in (0x114D9B74,0x1C53BB6B,0xBF):continue
 if eid!=CLUSTER:out.write(color[lo:en]);continue
 parts=list(children(color,st,en));base=next(int.from_bytes(color[a:b],'big') for k,_,a,b in parts if k==0xE7);new=[]
 for p in parts:
  if p[0]==0xBF:continue
  if p[0]!=GROUP:new.append(color[p[1]:p[3]]);continue
  fields=list(children(color,p[2],p[3]));b=next((x for x in fields if x[0]==BLOCK),None)
  if b is None:new.append(color[p[1]:p[3]]);continue
  track,pts,packet=blockinfo(color,b,base)
  if track!=1:new.append(color[p[1]:p[3]]);continue
  assert pts in alpha and pts not in used,(pts,len(used));used.add(pts)
  payload=b''.join(color[x[1]:x[3]] for x in fields if x[0] not in (ADDS,0xBF))
  more=element(0xEE,b'\x01')+element(0xA5,alpha[pts]);payload+=element(ADDS,element(0xA6,more));new.append(element(GROUP,payload))
 out.write(element(CLUSTER,b''.join(new)))
out.close();assert len(used)==len(alpha)==3600,(len(used),len(alpha));print('Replaced 3600 exact alpha packets; retained colour, audio and presentation timestamps.')
