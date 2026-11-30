from pathlib import Path
import argparse,subprocess,json,hashlib
from packet_checks import packet_hashes
ap=argparse.ArgumentParser();ap.add_argument('--width',type=int,required=True);ap.add_argument('--parts',type=int,required=True);a=ap.parse_args();w=a.width
P=Path('.');refs=[json.load(open(f'parts/reference-{w}-{i:02}.json')) for i in range(a.parts)];expected=sum((r['encoded_packet_sha256'] for r in refs),[])
assert len(expected)==3600
seq=[]
for i,r in enumerate(refs):
 assert r['decoded_alpha_matches_rgba'] and r['width']==r['height']==w and r['fps']==60
 seq += [f"file 'parts/part-{w}-{i:02}.webm'",f"duration {r['frames']/60:.9f}"]
Path(f'sequence-{w}.txt').write_text('\n'.join(seq)+'\n')
out=f'MONEY_MACHINE_SQUARE_WORDS_{w}x{w}_60fps_ALPHA.webm'
subprocess.run(['ffmpeg','-y','-v','error','-f','concat','-safe','0','-i',f'sequence-{w}.txt','-i','soundtrack.m4a','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','libopus','-b:a','192k','-metadata','title',f'Money Machine — Square words — {w}×{w} — Transparent',out],check=True)
observed=packet_hashes(Path(out).read_bytes());assert observed==expected,'Final colour/alpha packets changed'
info=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_packets','-show_streams','-of','json',out]));v=next(s for s in info['streams'] if s['codec_type']=='video')
assert (v['width'],v['height'],v['avg_frame_rate'],int(v['nb_read_packets']))==(w,w,'60/1',3600)
assert {k.lower():val for k,val in v.get('tags',{}).items()}.get('alpha_mode')=='1'
bbox=[min(r['union_bbox'][0] for r in refs),min(r['union_bbox'][1] for r in refs),max(r['union_bbox'][2] for r in refs),max(r['union_bbox'][3] for r in refs)]
assert bbox[2]-bbox[0]>.95*w and bbox[3]-bbox[1]>.95*w,'Unexpected persistent padding'
report={'file':out,'width':w,'height':w,'fps':60,'frames':3600,'duration_seconds':60,'square_layout':True,'portrait_padding':False,'full_animation_alpha_bbox':bbox,'all_sections_decoded_and_alpha_matched_to_native_rgba':True,'final_color_and_alpha_packets_identical_to_verified_sections':True,'alpha_mode':1,'bytes':Path(out).stat().st_size,'sha256':hashlib.sha256(Path(out).read_bytes()).hexdigest()}
Path(f'VERIFICATION_{w}.json').write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2),flush=True)
