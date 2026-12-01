"""Perform the v2 shared score. Keep the v1 masters intact for existing battles.
Each playable attack is rendered directly from score-v2.js, on the same sample grid.
"""
from pathlib import Path
from functools import lru_cache
from dataclasses import replace
import argparse,json,math,subprocess,importlib.util,sys,hashlib
import numpy as np
from scipy import signal
spec=importlib.util.spec_from_file_location('beat_studio',Path(__file__).with_name('bake-beat-audio.py'))
studio=importlib.util.module_from_spec(spec);sys.modules[spec.name]=studio;spec.loader.exec_module(studio)
RATE,OUT,timebase,peak,filterwave,percussion,bass,poly,Ensemble,add_signal = [getattr(studio,k) for k in ['RATE','OUT','timebase','peak','filterwave','percussion','bass','poly','Ensemble','add_signal']]
ROOT=Path(__file__).resolve().parents[1]

@lru_cache(maxsize=512)
def lead_note(pitch,length_ms,style,bright):
    length=length_ms/1000; release=.10
    t=timebase(length+release)
    p=2*np.pi*studio.hz(pitch)*t
    gate=np.minimum(1,t/.003)*np.where(t<length,1,np.exp(-(t-length)/.022))
    result=[]
    for side in [-1,1]:
        phase=p*(1+side*.0014)
        if style==0:
            saw=np.zeros_like(t)
            for detune,weight in [(1,.58),(1+side*.0021,.27),(1-side*.0034,.15)]:
                for k in range(1,min(15,int(15000/studio.hz(pitch)))+1):
                    saw+=weight*np.sin(phase*k*detune+.19*k)/k**1.35
            body=.65*saw+.24*np.sin(phase)+.11*np.sin(phase*.5)
            body=filterwave(body,7200 if bright else 5200,'lowpass')
            shape=.74+.26*np.exp(-t/.07)
        elif style==1:
            # Expressive suitcase-key tine, with a warm fundamental and no GM horn lead.
            body=np.sin(phase+1.05*np.exp(-t/.16)*np.sin(2*phase))
            body+=.2*np.sin(3*phase)*np.exp(-t/.13)+.09*np.sin(4*phase)*np.exp(-t/.045)
            shape=.32+.68*np.exp(-t/.6)
        else:
            tri=sum(np.sin(k*phase)*((-1)**((k-1)//2))/k**2 for k in [1,3,5,7,9])
            body=.61*tri+.28*np.sin(phase+.7*np.exp(-t/.12)*np.sin(2*phase))+.11*np.sin(2*phase)
            shape=.46+.54*np.exp(-t/.24)
        result.append(np.tanh(body*1.15)*gate*shape)
    return np.column_stack(result).astype(np.float32)

@lru_cache(maxsize=30)
def clap(style,variant):
    t=timebase(.19);rng=np.random.default_rng(2241+style*19+variant)
    noise=filterwave(rng.normal(size=len(t)),[850,9200],'bandpass')
    bursts=sum(np.exp(-np.maximum(t-d,0)/.027)*(t>=d) for d in [0,.012,.024])
    body=.17*np.sin(2*np.pi*(170+style*15)*t)*np.exp(-t/.03)
    return peak((noise*bursts+body)*np.minimum(1,t/.0007)*np.minimum(1,t[::-1]/.02)).astype(np.float32)

def render(performance,style):
    track=performance['track']; beat_s=60/track['bpm']; samples=round(track['bars']*4*beat_s*RATE)
    lead=np.zeros((samples,2),np.float32);back=np.zeros_like(lead);bottom=np.zeros_like(lead);drums=np.zeros_like(lead)
    acoustic=Ensemble();acoustic.patch(0,27,64,90)
    starts=[];onsets=[]
    for e in performance['events']:
        at=round(e['beat']*beat_s*RATE);dur=e['length']*beat_s;v=e['voice'];g=e['gain'];ps=e['pitches'];pan=e.get('pan',0)
        if v=='lead':
            wave=lead_note(ps[0],round(dur*1000),style,e.get('bright',False)).copy()
            direction=(e.get('lane',0)*2-1)*.10
            wave*=np.sqrt([1-direction,1+direction])
            add_signal(lead,at,wave,.43*g)
        elif v=='bass': add_signal(bottom,at,bass(ps[0],round((dur+.07)*1000),style),.31*g)
        elif v in ['chord','pad','keys','pluck']:
            kind={'chord':'saw','pad':'pad','keys':'keys','pluck':'keys'}[v]
            for pitch in ps:
                add_signal(back,at,poly(pitch,round((dur+.1)*1000),kind),g*{'chord':.10,'pad':.085,'keys':.11,'pluck':.20}[v],pan)
        elif v=='guitar':
            for j,pitch in enumerate(ps):acoustic.note(at+j*round(.003*RATE),round(dur*RATE),0,pitch,round(80*g))
        elif v=='kick':
            add_signal(drums,at,percussion('kick',style,e['bar']%3),.8*g);starts.append(at)
        elif v in ['snare','fill']:
            add_signal(drums,at,percussion('snare',style,e['bar']%3),.46*g,pan)
            add_signal(drums,at,clap(style,e['bar']%3),.20*g,pan)
        elif v in ['hat','openhat','crash']:
            name={'hat':'hat','openhat':'open','crash':'wash'}[v]
            add_signal(drums,at,percussion(name,style,e['bar']%3),g*.44,pan)
        elif v=='riser':
            n=round(dur*RATE);source=signal.resample(percussion('reverse',style),n)
            add_signal(back,at,source,g*.2)
        if e.get('lane') is not None:
            onsets.append({'source':e['id'],'sample':at,'beat':e['beat'],'voice':v,'offSample':round((e['beat']+e['length'])*beat_s*RATE)})
    back+=acoustic.render(samples)*.20
    back=filterwave(back,140,'highpass').astype(np.float32)
    # A dry, forward hook; only the accompaniment ducks under the kick.
    duck=np.ones(samples,np.float32);t=timebase(.24);curve=1-[.35,.12,.20][style]*np.exp(-t/.07)
    for at in starts:
        n=min(len(curve),samples-at);duck[at:at+n]=np.minimum(duck[at:at+n],curve[:n])
    back*=duck[:,None]
    returns=np.zeros_like(back)
    for delay,gain in [(round(beat_s*RATE*.5),.075 if style==0 else .045),(round(.027*RATE),.045),(round(.071*RATE),.035)]:
        returns[delay:]+=lead[:-delay,::-1]*gain
    returns=filterwave(returns,4800,'lowpass').astype(np.float32)
    mixed=filterwave(lead+back+bottom+drums+returns,32,'highpass').astype(np.float32)
    mixed=filterwave(mixed,17800,'lowpass').astype(np.float32)
    fade=round(beat_s*1.15*RATE);mixed[-fade:]*=np.linspace(1,0,fade)[:,None]
    # Retain independent stems for onset/mix QA without shipping extra audio downloads.
    qa=Path('/workspace/scratch/beat-v2-audio');qa.mkdir(parents=True,exist_ok=True)
    np.savez_compressed(qa/(track['id']+'-stems.npz'),lead=lead,drums=drums)
    (qa/(track['id']+'-onsets.json')).write_text(json.dumps(onsets))
    return mixed

def cues():
    chunks=[];mapping={};total=0
    def add(name,wave,volume):
        nonlocal total
        wave=(peak(wave)*volume).astype(np.float32);duration=len(wave)
        mapping.setdefault(name,[]).append([round(total/RATE,8),round(duration/RATE,8)])
        data=np.pad(wave,(0,round(.018*RATE)));chunks.append(data);total+=len(data)
    def tick(style,variant):
        t=timebase(.065);rng=np.random.default_rng(771+style*17+variant)
        noise=filterwave(rng.normal(size=len(t)),[1300+style*200,6500+variant*400],'bandpass')
        return noise*np.exp(-t/.009)*np.minimum(1,t/.0008)*np.minimum(1,t[::-1]/.006)
    def bell(note,duration):
        t=timebase(duration);p=2*np.pi*studio.hz(note)*t
        return (np.sin(p+.18*np.sin(2*p))+.12*np.sin(4*p))*np.exp(-t/.11)*studio.envelope(t,.002,.03)
    for style,song in enumerate(studio.SONGS):
        for variant in range(3):add(song.id+'-hit',tick(style,variant),.38)
        t=timebase(1);rng=np.random.default_rng(187+style);sustain=np.zeros(len(t))
        for freq in rng.choice(np.arange(480,2400),90,replace=False):sustain+=np.sin(2*np.pi*freq*t+rng.random()*2*np.pi)
        add(song.id+'-hold',sustain*(.6+.05*np.cos(2*np.pi*2*t)),.12)
        for name,notes,gap,length in [('result',[12,7,0],.105,.3),('record',[0,4 if style==2 else 3,7,12],.075,.36)]:
            wave=studio.add_notes([(i*gap,bell(song.tonic+n+12,length),1-i*.07) for i,n in enumerate(notes)])
            add(song.id+'-'+name,wave,.54)
    add('count',tick(1,0),.66);add('go',studio.add_notes([(0,tick(0,0),1),(.026,tick(0,1),.45)]),.66)
    add('combo',studio.add_notes([(0,tick(2,0),1),(.045,tick(2,1),.6),(.09,tick(2,2),.35)]),.5)
    add('miss',filterwave(tick(1,1),1800,'lowpass'),.23)
    bank=np.concatenate(chunks)
    subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(RATE),'-ac','1','-i','pipe:0','-c:a','flac',str(OUT/'sfx-v2.flac')],input=np.rint(bank*32767).astype('<i2').tobytes(),check=True)
    (OUT/'cue-map-v2.json').write_text(json.dumps(mapping,indent=2)+'\n')

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--song',choices=['garden','chrome','sugar']);args=parser.parse_args()
    scores=json.loads(subprocess.check_output(['node',str(ROOT/'tools/export-beat-score.mjs')]))
    path=OUT/'tracks-v2.json';manifest={s['id']:s for s in json.loads(path.read_text())} if path.exists() else {}
    for style,(id,performance) in enumerate(scores.items()):
        if args.song and args.song!=id:continue
        t=performance['track'];song=replace(studio.SONGS[style],id=t['slug']+'-v2')
        print('Performing',id,flush=True);wave=render(performance,style);studio.encode_song(song,wave)
        accents=[[e['beat'],e['voice'],e['pitches'][0]] for e in performance['events'] if e['voice'] in ['lead','kick','snare','fill']]
        manifest[t['slug']]=dict(id=t['slug'],version=2,title=t['title'],bpm=t['bpm'],bars=t['bars'],beatsPerBar=4,
          duration=t['bars']*240/t['bpm'],key=t['key'],swing=.5+t['swing'],file=song.id+'.opus?v=0',fallback=song.id+'.flac?v=0',
          sampleRate=RATE,sampleFrames=len(wave),scoreSha256=hashlib.sha256(json.dumps(performance,separators=(',',':'),ensure_ascii=False).encode()).hexdigest(),masterSha256=hashlib.sha256((OUT/(song.id+'.flac')).read_bytes()).hexdigest(),sections=[dict(bar=b,name=n) for b,n,_ in t['sections']],accents=accents)
        path.write_text(json.dumps(list(manifest.values()),separators=(',',':'))+'\n');del wave
    cues()
if __name__=='__main__':main()
