from pathlib import Path
SEG=0x18538067;CLUSTER=0x1F43B675;GROUP=0xA0;BLOCK=0xA1;ADDS=0x75A1

def vint(data,p,ident=False):
 first=data[p];n=1
 while n<=8 and not first & (1<<(8-n)): n+=1
 if n>8:raise ValueError('Invalid EBML vint')
 raw=data[p:p+n];v=int.from_bytes(raw,'big')
 return (v if ident else v&((1<<(7*n))-1)),n

def children(data,lo,hi):
 p=lo
 while p<hi:
  eid,n=vint(data,p,True);size,k=vint(data,p+n);start=p+n+k
  end=hi if size==(1<<(7*k))-1 else start+size
  if end>hi:raise ValueError(f'Element extends past parent {eid:x}')
  yield eid,p,start,end
  p=end

def segment(data):
 return next(e for e in children(data,0,len(data)) if e[0]==SEG)

def blocks(data):
 seg=segment(data)
 for eid,lo,st,en in children(data,seg[2],seg[3]):
  if eid!=CLUSTER:continue
  entries=list(children(data,st,en));base=next(int.from_bytes(data[a:b],'big') for k,_,a,b in entries if k==0xE7)
  for k,glo,gst,gen in entries:
   if k!=GROUP:continue
   parts=list(children(data,gst,gen));bl=next((x for x in parts if x[0]==BLOCK),None);ad=next((x for x in parts if x[0]==ADDS),None)
   if bl is None:continue
   track,n=vint(data,bl[2]);rel=int.from_bytes(data[bl[2]+n:bl[2]+n+2],'big',signed=True)
   yield base+rel,track,bl,ad

if __name__=='__main__':
 import sys
 d=Path(sys.argv[1]).read_bytes();pairs=list(blocks(d));alph=[x for x in pairs if x[3]]
 print({'block_groups':len(pairs),'alpha_packets':len(alph),'alpha_bytes':sum(x[3][3]-x[3][1] for x in alph),'color_bytes':sum(x[2][3]-x[2][1] for x in alph),'first':alph[0][0],'last':alph[-1][0]})
