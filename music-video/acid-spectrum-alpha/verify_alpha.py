from pathlib import Path
import json,subprocess,numpy as np
P=Path(__file__).resolve().parent
SIZE=512*512

def decode(path,webm=False):
 cmd=['ffmpeg','-v','error','-xerror','-threads','2']
 if webm:cmd+=['-c:v','libvpx-vp9']
 cmd+=['-i',str(path),'-map','0:v:0','-vf','alphaextract,format=gray','-f','rawvideo','-pix_fmt','gray','-']
 return subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.PIPE)

def readframe(proc):
 b=bytearray()
 while len(b)<SIZE:
  c=proc.stdout.read(SIZE-len(b))
  if not c:break
  b.extend(c)
 return np.frombuffer(b,dtype=np.uint8)

paths=[P/'MONEY_MACHINE_WORDS_512_RGBA.mkv',P/'MONEY_MACHINE_WORDS_ONLY_512.webm',P/'MONEY_MACHINE_WORDS_ONLY_512_ALPHA.mov']
procs=[decode(paths[0]),decode(paths[1],True),decode(paths[2])];count=0;max_mov_difference=0;range_fraction=[1.,0.]
while True:
 a,b,c=[readframe(p) for p in procs]
 if len(a)==0:
  assert len(b)==len(c)==0,'Unequal video frame counts';break
 assert len(a)==len(b)==len(c)==SIZE
 assert np.array_equal(a,b),f'WebM alpha changed at frame {count}'
 assert not np.any(c[a==0]),f'MOV background opacity at frame {count}'
 assert a.min()==0 and a.max()>0,f'Invalid matte at frame {count}'
 aa=a.reshape(512,512);assert not aa[:,:112].any() and not aa[:,400:].any()
 max_mov_difference=max(max_mov_difference,int(np.abs(a.astype(np.int16)-c.astype(np.int16)).max()))
 f=float(np.mean(a==0));range_fraction=[min(range_fraction[0],f),max(range_fraction[1],f)];count+=1
for p in procs:
 assert p.wait()==0,p.stderr.read().decode()
assert count==3600,count
streams={}
for path in paths[1:]:
 info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(path)]))
 v=next(s for s in info['streams'] if s['codec_type']=='video');assert (v['width'],v['height'],v['avg_frame_rate'])==(512,512,'60/1')
 streams[path.name]={'codec':v['codec_name'],'width':v['width'],'height':v['height'],'fps':v['avg_frame_rate'],'alpha_mode':{k.lower():val for k,val in v.get('tags',{}).items()}.get('alpha_mode'),'pix_fmt':v['pix_fmt']}
report={'frames':count,'duration_seconds':count/60,'webm_alpha_exact_match':True,'all_background_pixels_transparent_in_both_deliverables':True,'portrait_fit_width':288,'transparent_side_margin_each':112,'transparent_fraction_range':range_fraction,'mov_alpha_max_edge_rounding_difference_8bit':max_mov_difference,'streams':streams}
(P/'alpha-verification.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
