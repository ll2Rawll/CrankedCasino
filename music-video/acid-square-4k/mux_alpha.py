"""Mux independent VP9 colour and exact full-range alpha packets into WebM.
Converts colour SimpleBlocks to BlockGroups and sets the native AlphaMode flag.
Input presentation timestamps and dimensions must match. No pixels are re-encoded.
Run FFmpeg -c copy afterward to rebuild Cues/SeekHead.
"""
from pathlib import Path
from ebml_alpha import children,segment,vint,SEG,CLUSTER,GROUP,BLOCK,ADDS
import argparse
ap=argparse.ArgumentParser();ap.add_argument('color');ap.add_argument('alpha');ap.add_argument('output');args=ap.parse_args()

def vint_size(n):
 for k in range(1,9):
  if n<(1<<(7*k))-1:return ((1<<(7*k))|n).to_bytes(k,'big')
 raise ValueError('oversized element')
def el(eid,b):return eid.to_bytes((eid.bit_length()+7)//8,'big')+vint_size(len(b))+b

def block(d,b,base,simple=False):
 _,_,st,en=b;track,n=vint(d,st);rel=int.from_bytes(d[st+n:st+n+2],'big',signed=True);flags=d[st+n+2]
 assert flags&6==0,'laced video unsupported'
 payload=bytearray(d[st:en]);payload[n+2]=flags&~0x80 if simple else flags
 return track,base+rel,d[st+n+3:en],bytes(payload),bool(flags&0x80)

def get_packets(d):
 out={};keys=set();s=segment(d)
 for eid,_,st,en in children(d,s[2],s[3]):
  if eid!=CLUSTER:continue
  parts=list(children(d,st,en));base=next(int.from_bytes(d[a:b],'big') for k,_,a,b in parts if k==0xE7)
  for p in parts:
   if p[0]==0xA3:b=p;simple=True;key=None
   elif p[0]==GROUP:
    fields=list(children(d,p[2],p[3]));b=next(x for x in fields if x[0]==BLOCK);simple=False;key=not any(x[0]==0xFB for x in fields)
   else:continue
   track,pts,packet,_,k=block(d,b,base,simple);assert track==1 and pts not in out
   out[pts]=packet
   if k if key is None else key:keys.add(pts)
 return out,keys

def tracks(d,p):
 # Rebuild only changed master elements; discard their now-stale CRC elements.
 out=[]
 for eid,lo,st,en in children(d,p[2],p[3]):
  if eid==0xBF:continue
  if eid in (0xAE,0xE0):out.append(el(eid,tracks(d,(eid,lo,st,en))))
  elif eid!=0x53C0:out.append(d[lo:en])
 if p[0]==0xE0:out.append(el(0x53C0,b'\x01'))
 return b''.join(out)

color=Path(args.color).read_bytes();alpha,alpha_keys=get_packets(Path(args.alpha).read_bytes());s=segment(color);used=set();last=None;keycount=0
with Path(args.output).open('wb') as out:
 out.write(color[:s[1]]);out.write(SEG.to_bytes(4,'big')+bytes.fromhex('01ffffffffffffff'))
 for eid,lo,st,en in children(color,s[2],s[3]):
  if eid in (0x114D9B74,0x1C53BB6B,0xBF):continue
  if eid==0x1654AE6B:out.write(el(eid,tracks(color,(eid,lo,st,en))));continue
  if eid!=CLUSTER:out.write(color[lo:en]);continue
  parts=list(children(color,st,en));base=next(int.from_bytes(color[a:b],'big') for k,_,a,b in parts if k==0xE7);new=[]
  for p in parts:
   if p[0]==0xBF:continue
   if p[0]==0xA3:
    track,pts,packet,payload,key=block(color,p,base,True)
    if track!=1:new.append(color[p[1]:p[3]]);continue
    content=el(BLOCK,payload)
    if not key:
     assert last is not None
     delta=last-pts;nb=max(1,(delta.bit_length()+8)//8);content+=el(0xFB,delta.to_bytes(nb,'big',signed=True))
   elif p[0]==GROUP:
    fields=list(children(color,p[2],p[3]));b=next((x for x in fields if x[0]==BLOCK),None)
    if b is None:new.append(color[p[1]:p[3]]);continue
    track,pts,packet,payload,_=block(color,b,base)
    if track!=1:new.append(color[p[1]:p[3]]);continue
    key=not any(x[0]==0xFB for x in fields);content=b''.join(color[x[1]:x[3]] for x in fields if x[0] not in (ADDS,0xBF))
   else:new.append(color[p[1]:p[3]]);continue
   assert pts in alpha and pts not in used,(pts,len(used))
   if key:assert pts in alpha_keys,('alpha keyframe mismatch',pts);keycount+=1
   used.add(pts);last=pts;content+=el(ADDS,el(0xA6,el(0xEE,b'\x01')+el(0xA5,alpha[pts])));new.append(el(GROUP,content))
  out.write(el(CLUSTER,b''.join(new)))
assert len(used)==len(alpha)>0
print(f'Muxed {len(used)} matching colour/alpha packets with {keycount} verified seek points.')
