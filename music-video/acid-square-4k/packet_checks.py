import hashlib
from ebml_alpha import children,segment,vint,CLUSTER,GROUP,BLOCK,ADDS

def packet_hashes(d):
 s=segment(d);out=[]
 for eid,_,st,en in children(d,s[2],s[3]):
  if eid!=CLUSTER:continue
  for k,_,a,b in children(d,st,en):
   if k!=GROUP:continue
   fields=list(children(d,a,b));block=next((e for e in fields if e[0]==BLOCK),None);ads=next((e for e in fields if e[0]==ADDS),None)
   if block is None:continue
   track,n=vint(d,block[2])
   if track!=1:continue
   assert ads is not None,'Video alpha payload missing'
   color=d[block[2]+n+3:block[3]];alpha=None
   for p in children(d,ads[2],ads[3]):
    if p[0]!=0xA6:continue
    for q in children(d,p[2],p[3]):
     if q[0]==0xA5:alpha=d[q[2]:q[3]]
   assert alpha is not None
   out.append(hashlib.sha256(len(color).to_bytes(8,'big')+color+alpha).hexdigest())
 return out
