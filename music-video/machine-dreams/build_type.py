import bpy,json,numpy as np
from pathlib import Path
P=Path(__file__).resolve().parent
font=bpy.data.fonts.load(str(P/'Anton.ttf'))
texts=list(dict.fromkeys(q['text'] for q in json.load(open(P/'cues_r3.json'))))
cache={}
def glyph(ch):
 if ch in cache:return cache[ch]
 c=bpy.data.curves.new('glyph','FONT');c.body=ch;c.font=font;c.size=1;c.resolution_u=7;c.extrude=.075;c.bevel_depth=.014;c.bevel_resolution=2
 o=bpy.data.objects.new('glyph',c);bpy.context.collection.objects.link(o);bpy.context.view_layer.update()
 w=o.dimensions.x
 bpy.context.view_layer.objects.active=o;o.select_set(True);bpy.ops.object.convert(target='MESH');me=o.data;me.calc_loop_triangles()
 v=[]
 for tri in me.loop_triangles:
  for vi in tri.vertices:
   p=me.vertices[vi].co;n=me.vertices[vi].normal
   v.append([*p,*n])
 v=np.array(v,dtype='f4');bpy.data.objects.remove(o,do_unlink=True);cache[ch]=(v,w)
 return v,w
out={};meta=[]
for idx,text in enumerate(texts):
 a,b=text.upper().replace('’',"'").split(' / ')
 if b in ['MONEY MACHINE','BIG BOYS','BIG TRUCKS','BIG STUFF']:lines=[a]+b.split()
 elif b=="WHAT'S THE DEAL":lines=[a,"WHAT'S",'THE DEAL']
 elif b=='TO GO TO BED':lines=[a,'TO GO','TO BED']
 elif b=='UP FOR DAYS':lines=[a,'UP FOR','DAYS']
 else:lines=[a,b]
 verts=[];layouts=[];y=0;top=0
 for li,line in enumerate(lines):
  size=.58 if li==0 else 3.2
  widths=[.23 if ch==' ' else glyph(ch)[1]+.055 for ch in line]
  size=min(size,(4.5 if li==0 else 4.8)/sum(widths));width=sum(widths)*size;x=-width/2
  y=0;lineverts=[]
  for ci,ch in enumerate(line):
   if ch!=' ':
    ar,w=glyph(ch);ar=ar.copy();ar[:,:3]*=size;ar[:,0]+=x;ar[:,1]+=y
    center=np.array([x+w*size*.5,y+.40*size,0],dtype='f4');N=len(ar)
    centers=np.tile(center,(N,1));m=np.tile([ci,li,len(line)],(N,1))
    lineverts.append(np.concatenate([ar,centers,m],axis=1))
    layouts.append(center)
   x+=widths[ci]*size
  lv=np.concatenate(lineverts);shift=top-lv[:,1].max();lv[:,1]+=shift;lv[:,7]+=shift;top=lv[:,1].min()-.18;verts.append(lv)
 V=np.concatenate(verts).astype('f4');cy=(V[:,1].min()+V[:,1].max())*.5;V[:,1]-=cy;V[:,7]-=cy
 if V[:,1].max()-V[:,1].min()>4.7:
  sc=4.7/(V[:,1].max()-V[:,1].min());V[:,:3]*=sc;V[:,6:9]*=sc
 out['t'+str(idx)]=V;meta.append({'text':text,'key':'t'+str(idx),'vertices':len(V),'bounds':[float(V[:,0].min()),float(V[:,0].max()),float(V[:,1].min()),float(V[:,1].max())]})
np.savez_compressed(P/'type-meshes.npz',**out)
(P/'type-meshes.json').write_text(json.dumps(meta,indent=2))
print('Built',len(meta),'phrase meshes',sum(q['vertices'] for q in meta),'vertices')
