from pathlib import Path
import argparse,subprocess,json,hashlib
from ebml_alpha import children,segment,vint,CLUSTER,GROUP,BLOCK,ADDS
ap=argparse.ArgumentParser();ap.add_argument('--width',type=int,required=True);ap.add_argument('--index',type=int,required=True);a=ap.parse_args();w=a.width;idx=a.index

def run(c):
 print(' '.join(c[:5]),'...',flush=True);subprocess.run(c,check=True)
base=['ffmpeg','-y','-v','error','-threads','1','-i','render.mkv','-an','-filter_threads','1']
common=['-c:v','libvpx-vp9','-deadline','good','-row-mt','1','-tile-columns',('2' if w>=2048 else '1'),'-threads','2','-g','150','-keyint_min','150','-lag-in-frames','0','-auto-alt-ref','0']
rate=['-crf','26','-b:v','40M','-maxrate','48M','-bufsize','96M','-cpu-used','6'] if w>=2048 else ['-crf','20','-b:v','0','-cpu-used','4']
color=base+['-vf','format=yuv420p']+common+rate+['color.webm']
alpha=base+['-vf','alphaextract,scale=in_range=pc:out_range=pc,format=yuv420p']+common+['-lossless','1','-b:v','0','-cpu-used',('6' if w>=2048 else '4'),'-color_range','pc','alpha.webm']
p1=subprocess.Popen(color);p2=subprocess.Popen(alpha)
assert p1.wait()==0,'Colour encoder failed';assert p2.wait()==0,'Alpha encoder failed'
run(['python','mux_alpha.py','color.webm','alpha.webm','unindexed.webm'])
out=f'part-{w}-{idx:02}.webm';run(['ffmpeg','-y','-v','error','-i','unindexed.webm','-map','0:v:0','-c','copy',out])
# Decode every alpha frame and compare against the native RGBA render.
ref=json.load(open('reference.json'));size=w*w
p=subprocess.Popen(['ffmpeg','-v','error','-xerror','-threads','2','-c:v','libvpx-vp9','-i',out,'-map','0:v:0','-vf','alphaextract,format=gray','-f','rawvideo','-pix_fmt','gray','-'],stdout=subprocess.PIPE)
for i,expected in enumerate(ref['alpha_md5']):
 b=bytearray()
 while len(b)<size:
  v=p.stdout.read(size-len(b))
  if not v:break
  b.extend(v)
 assert len(b)==size,(i,len(b));assert hashlib.md5(b).hexdigest()==expected,('alpha mismatch',i)
assert not p.stdout.read(1),'Extra frames';assert p.wait()==0,'Decode failed'
# Retain exact compressed packets to verify the final concatenation without re-encoding.
from packet_checks import packet_hashes
packets=packet_hashes(Path(out).read_bytes());assert len(packets)==ref['frames']
ref['encoded_packet_sha256']=packets;ref['decoded_alpha_matches_rgba']=True;ref['output']=out
Path(f'reference-{w}-{idx:02}.json').write_text(json.dumps(ref))
print('VERIFIED',out,ref['frames'],'frames',Path(out).stat().st_size,'bytes',flush=True)
