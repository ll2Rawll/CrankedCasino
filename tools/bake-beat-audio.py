"""Render the original Beat Bloom arrangements and game cues. See assets/beat/audio.md.

Uses NumPy, SciPy, FFmpeg, libfluidsynth 3, and the standard TimGM6mb soundfont.
The instrument performances, drum programming, synthesis, and mix are deterministic.
"""
import argparse
import ctypes as ct
import ctypes.util
import json
import math
import os
import subprocess
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import signal

RATE = 48000
OUT = Path(__file__).resolve().parents[1] / 'assets' / 'beat'
OUT.mkdir(parents=True, exist_ok=True)
FONT = os.getenv('BEAT_SOUNDFONT', '/usr/share/sounds/sf2/TimGM6mb.sf2')
rng = np.random.default_rng(8640)

@dataclass(frozen=True)
class Song:
    id: str
    title: str
    bpm: int
    bars: int
    tonic: int
    key: str
    swing: float
    sections: tuple

SONGS = [
    Song('bloom-current','Bloom Current',128,48,54,'F-sharp minor',.5,(
        (0,'Intro'),(4,'Groove'),(16,'Build'),(24,'Drop'),(32,'Contrast'),(40,'Finale'))),
    Song('chrome-bounce','Chrome Bounce',96,32,48,'C minor',.58,(
        (0,'Pickup'),(4,'Pocket'),(12,'Hook'),(16,'Bridge'),(20,'Flip'),(24,'Final'),(30,'Tag'))),
    Song('sugar-circuit','Sugar Circuit',120,40,50,'D major',.5,(
        (0,'Intro'),(4,'Verse'),(12,'Rise'),(16,'Chorus'),(24,'Bridge'),(28,'Final'),(36,'Tag'))),
]

def hz(note):
    return 440*2**((note-69)/12)

def timebase(seconds):
    return np.arange(round(seconds*RATE))/RATE

def envelope(t,attack,release):
    return np.minimum(1,t/attack)*np.minimum(1,t[::-1]/release)

def peak(x):
    return x/max(float(np.abs(x).max()),.00001)

def filterwave(x, cutoff, kind, order=2):
    return signal.sosfilt(signal.butter(order,cutoff,btype=kind,fs=RATE,output='sos'),x,axis=0)

def installlib():
    lib=ct.CDLL(ctypes.util.find_library('fluidsynth'))
    pointer=ct.c_void_p
    integer=ct.c_int
    string=ct.c_char_p
    number=ct.c_double
    defs={
        'new_fluid_settings':(pointer,[]), 'delete_fluid_settings':(None,[pointer]),
        'fluid_settings_setnum':(integer,[pointer,string,number]),
        'fluid_settings_setint':(integer,[pointer,string,integer]),
        'new_fluid_synth':(pointer,[pointer]),'delete_fluid_synth':(None,[pointer]),
        'fluid_synth_sfload':(integer,[pointer,string,integer]),'fluid_synth_sfunload':(integer,[pointer,integer,integer]),
        'fluid_synth_program_select':(integer,[pointer,integer,integer,integer,integer]),
        'fluid_synth_noteon':(integer,[pointer,integer,integer,integer]),
        'fluid_synth_noteoff':(integer,[pointer,integer,integer]),'fluid_synth_cc':(integer,[pointer,integer,integer,integer]),
        'fluid_synth_write_float':(integer,[pointer,integer,pointer,integer,integer,pointer,integer,integer]),
    }
    for name,(rtype,args) in defs.items():
        fn=getattr(lib,name)
        fn.restype=rtype
        fn.argtypes=args
    return lib

LIB=installlib()

class Ensemble:
    """A single stereo performance, using independent MIDI channels for each part."""
    def __init__(self):
        self.settings=LIB.new_fluid_settings()
        LIB.fluid_settings_setnum(self.settings,b'synth.sample-rate',RATE)
        LIB.fluid_settings_setnum(self.settings,b'synth.gain',.85)
        LIB.fluid_settings_setint(self.settings,b'synth.chorus.active',0)
        LIB.fluid_settings_setint(self.settings,b'synth.reverb.active',0)
        self.synth=LIB.new_fluid_synth(self.settings)
        self.font=LIB.fluid_synth_sfload(self.synth,FONT.encode(),1)
        if self.font<0:
            raise FileNotFoundError(FONT)
        self.events=[]
    def patch(self,channel,program,pan=64,level=100,bank=0):
        if LIB.fluid_synth_program_select(self.synth,channel,self.font,bank,program)<0:
            raise ValueError(f'Unavailable SoundFont program {bank}:{program}')
        LIB.fluid_synth_cc(self.synth,channel,10,pan)
        LIB.fluid_synth_cc(self.synth,channel,7,level)
    def note(self,sample,duration,channel,pitch,velocity):
        self.events.append((sample,1,channel,pitch,velocity))
        self.events.append((sample+duration,0,channel,pitch,0))
    def render(self,samples):
        out=np.zeros((samples,2),np.float32)
        pos=0
        for loc,on,ch,n,v in sorted(self.events)+[(samples,0,0,0,0)]:
            loc=min(samples,loc)
            if loc>pos:
                ptr=out.ctypes.data+pos*8
                LIB.fluid_synth_write_float(self.synth,loc-pos,ptr,0,2,ptr,1,2)
            if loc==samples:
                break
            if on:
                LIB.fluid_synth_noteon(self.synth,ch,n,v)
            else:
                LIB.fluid_synth_noteoff(self.synth,ch,n)
            pos=loc
        LIB.delete_fluid_synth(self.synth)
        LIB.delete_fluid_settings(self.settings)
        return out

@lru_cache(maxsize=192)
def bass(note,length_ms,style,slide=0):
    t=timebase(length_ms/1000)
    f=hz(note)
    # Glide into selected beat endings, while upper harmonics keep the bass
    # line audible on a phone whose speaker cannot reproduce the fundamental.
    bend=np.clip((t-(t[-1]-.13))/.13,0,1)
    phase=2*np.pi*np.cumsum(f*2**(slide*bend*bend/12))/RATE
    drive=[1.2,1.65,1.25][style]
    body=np.sin(phase)+.32*np.sin(2*phase)+.2*np.sin(3*phase)+.085*np.sin(5*phase)
    air=.14*np.exp(-t/.065)*np.sin(phase*4+.7*np.sin(phase*2))
    env=envelope(t,.005,.065)*(.59+.41*np.exp(-t/.25))
    return (env*np.tanh(drive*(body+air))).astype(np.float32)

@lru_cache(maxsize=80)
def poly(note,length_ms,style):
    t=timebase(length_ms/1000)
    phase=2*np.pi*hz(note)*t
    channels=[]
    for spread in [-1,1]:
        if style=='saw':
            sig=np.zeros_like(t)
            for detune,volume in [(1,.55),(1+spread*.002,.23),(1-spread*.0036,.22)]:
                for k in range(1,min(14,int(15000/hz(note)))+1):
                    sig+=volume*np.sin(k*phase*detune+detune*k*.6)/k**1.24
            env=(1-np.exp(-t/.017))*envelope(t,.002,.065)
        elif style=='keys':
            sig=np.sin(phase+.7*np.exp(-t/.18)*np.sin(phase*2.01))+ .19*np.sin(2*phase*(1+spread*.0018))
            env=np.exp(-t/.48)*envelope(t,.007,.08)
        else:
            sig=np.sin(phase*(1+spread*.0017))+.34*np.sin(phase*2+.4*np.sin(phase*.5))+.12*np.sin(3*phase)
            env=(1-np.exp(-t/.037))*envelope(t,.002,.11)
        channels.append(sig*env)
    return np.column_stack(channels).astype(np.float32)

@lru_cache(maxsize=60)
def percussion(kind,style,variant=0):
    random=np.random.default_rng(5511+style*99+variant)
    if kind=='kick':
        t=timebase([.36,.48,.27][style]); pitch=[53,45,61][style]
        phase=2*np.pi*(pitch*t+4.3*(1-np.exp(-t/.035)))
        attack=filterwave(random.normal(size=t.size),[2200,6300],'bandpass')*np.exp(-t/.005)
        sound=(np.sin(phase)+.19*np.sin(phase*2))*np.exp(-t/[.098,.144,.075][style])+.25*attack
    elif kind=='snare':
        t=timebase([.24,.21,.19][style]); noise=random.normal(size=t.size)
        body=np.sin(2*np.pi*(174*t+1.3*(1-np.exp(-t/.02))))*np.exp(-t/.044)
        slap=np.exp(-t/.07)+.52*np.exp(-np.maximum(t-.014,0)/.043)*(t>.014)+.4*np.exp(-np.maximum(t-.026,0)/.04)*(t>.026)
        sound=.7*body+filterwave(noise,[950,8500],'bandpass')*.47*slap
    elif kind=='reverse':
        t=timebase(1.65)
        sound=filterwave(random.normal(size=t.size),[1200,10200],'bandpass')*(t/t[-1])**2
    else:
        duration={'hat':.069,'open':.19,'shaker':.11,'clap':.18,'wash':.96}[kind]
        t=timebase(duration)
        noise=filterwave(random.normal(size=t.size),[3800,15500],'bandpass')
        metal=sum(.13*np.sin(2*np.pi*freq*t+.7*np.sin(2*np.pi*(freq*.713)*t)) for freq in [364,1199,3202,5752])
        decay={'hat':.016,'open':.064,'shaker':.039,'clap':.053,'wash':.29}[kind]
        sound=(noise+metal)*np.exp(-t/decay)
    return peak(sound*envelope(t,.001,.016)).astype(np.float32)

def add_signal(track,index,wave,gain,pan=0):
    if index>=len(track): return
    n=min(len(wave),len(track)-index)
    if wave.ndim==1:
        track[index:index+n,0]+=wave[:n]*gain*math.sqrt(1-pan)
        track[index:index+n,1]+=wave[:n]*gain*math.sqrt(1+pan)
    else:
        track[index:index+n]+=wave[:n]*gain

def render(song,style):
    beat_s=60/song.bpm
    samples=round(beat_s*4*song.bars*RATE)
    mus=np.zeros((samples,2),np.float32)
    drums=np.zeros_like(mus)
    bottom=np.zeros_like(mus)
    lead=Ensemble()
    # Original parts performed with a different ensemble in each world:
    # glistening mallets into a layered synth lead; suitcase keys, muted
    # guitar and horn stabs; then electric guitar, picked bass and bells.
    options=[
        [(11,81,110),(81,57,88),(89,66,69),(8,39,87)],
        [(4,47,115),(59,61,90),(27,82,91),(11,73,70)],
        [(27,47,114),(80,70,90),(33,60,98),(9,85,96)],
    ]
    for ch,(pr,pan,level) in enumerate(options[style]):
        lead.patch(ch,pr,pan,level)
    lead.patch(9,0,64,112,128)
    accents=[]
    def sample(beat):
        return round(beat*beat_s*RATE)
    def timing(pos,swing=True):
        # Place the offbeat eighth 8% of a quarter later in the MPC-style groove.
        shift=.08 if style==1 and swing and abs(pos%1-.5)<1e-5 else 0
        return bar*4+pos+shift
    def instrument(ch,pitch,pos,beats,vel,offset=0):
        at=timing(pos)
        lead.note(sample(at)+offset, max(1,sample(beats)),ch,pitch,min(127,max(1,vel)))
    def accent(pos,role,pitch=None):
        value=[round(timing(pos),4),role]
        if pitch is not None: value.append(int(pitch))
        accents.append(value)
    def drum(kind,pos,gain=1,pan=0,swing=True):
        at=timing(pos,swing)
        add_signal(drums,sample(at),percussion(kind,style,(bar+round(pos*8))%3),gain,pan)
        if kind in ('kick','snare') and gain>.2: accent(pos,kind)
        if kind=='kick': kicks.append(sample(at))
    def low(note,pos,dur,gain,slide=0):
        add_signal(bottom,sample(timing(pos)),bass(note,round(dur*beat_s*1000),style,slide),gain)
    def voice(note,pos,dur,gain,kind):
        add_signal(mus,sample(timing(pos)),poly(note,round(dur*beat_s*1000),kind),gain)
    def hook(ch,notes,values,times,lengths,velocity,dub=False):
        for i,(index,pos,duration) in enumerate(zip(values,times,lengths)):
            if index<0: continue
            n=notes[index]
            instrument(ch,n,pos,duration,velocity+int(rng.integers(-4,5)))
            if dub: voice(n,pos,duration,.09,'keys')
            accent(pos,'hook',n)
    def recorded_drum(note,pos,velocity):
        instrument(9,note,pos,.17,velocity)
    kicks=[]
    for bar in range(song.bars):
        phrase=bar%4
        phase=next(name for b,name in reversed(song.sections) if bar>=b)
        last=bar==song.bars-1
        loud=phase in ['Drop','Hook','Chorus','Final','Finale']
        quiet=phase in ['Contrast','Bridge']
        rise=phase in ['Climb','Build','Rise']
        # Final cadence is an authored resolution, leaving time for the tail.
        if last:
            root=song.tonic
            major=style==2
            cadence=[root,root+(4 if major else 3),root+7,root+12]
            drum('kick',0,.75)
            drum('wash',0,.24)
            low(root-12,0,1.9,.48)
            for i,n in enumerate(cadence):
                instrument(0,n+12,i*.038,2.1,82-i*3)
                voice(n,0,2.5,.078,'pad')
            instrument(3,root+24,1,1.16,88)
            accent(0,'hook',root+12)
            continue
        if style==0:
            root=[42,38,45,40][phrase]
            third=[3,4,4,4][phrase]
            notes=[root+12,root+third+12,root+19,root+23 if phrase==1 else root+24]
            leadnotes=[66,69,71,73,76,78,81]
            mot=[[0,1,3,2,1],[0,1,3,5,4],[1,3,5,4,3],[2,1,0,3,2]][phrase]
            if phase=='Finale' and bar%8>=4: mot=[1,2,3,5,6] if phrase==2 else [mot[0],mot[2],mot[1],mot[3],mot[4]]
            hookpos=[0,.75,1.5,2.75,3.5]
            if quiet: hookpos=[0,1.5,3]; mot=[mot[0],mot[2],mot[-1]]
            hook(1 if loud else 0,leadnotes,mot,hookpos,[.56,.44,.66,.48,.46],98 if loud else 80,loud)
            for n in notes:
                if loud:
                    for p in [.5,1.5,2.5,3.5]:voice(n,p,.45,.095,'saw')
                else: voice(n,0,3.85,.065 if quiet else .075,'pad')
            if phase not in ('Intro','Contrast') or bar in [2,3]:
                for p in [.5,1.5,2.5,3.5]:
                    low(root if p!=3.5 or phrase%2==0 else root+7,p,.48,.48)
            for p in ([0,2] if phase=='Intro' and bar<2 else range(4)):
                if not quiet and not (rise and phrase==3 and p>=3): drum('kick',p,.85)
            if not quiet and bar>=2:
                for p in [1,3]:
                    drum('snare',p,.44);recorded_drum(39,p,78)
                for p in [.5,1.5,2.5,3.5]: drum('open',p,.19 if loud else .13, .14)
            if loud or rise:
                for j in range(8):
                    p=j*.5+.25
                    drum('shaker',p,.085*(1+.12*(j%2)),(-1)**j*.33)
                    if loud and j%2==0: instrument(0,notes[(j//2+bar)%4]+12,p,.22,64)
            if rise and phrase>=2:
                for j in range(4 if phrase==2 else 8):
                    drum('snare',2+j*(.5 if phrase==2 else .25),.17+j*.037,-.2+j*.047)
            if quiet: instrument(3,notes[2]+12,3,1,67)
        elif style==1:
            root=[36,32,41,43][phrase]
            chord=[[60,63,67,70,74],[56,60,63,67,70],[53,56,60,63,67],[55,59,62,65,68]][phrase]
            leadnotes=[60,63,65,67,70,72,75,74]
            motif=[[3,1,0,1,3],[4,5,3,1,0],[1,2,3,4,3],[3,1,0,7,4]][phrase]
            if phase=='Flip': motif=motif[::-1]
            if loud:
                hook(1,leadnotes,motif,[0,.75,1.5,2.5,3.5],[.37,.34,.42,.54,.37],88)
                if phrase in (1,3): instrument(3,leadnotes[motif[-1]]+12,3.75,.3,70)
            else:
                hook(2 if not quiet else 3,leadnotes,motif[::2],[.5,2,3.5],[.37,.7,.4],83)
            for i,n in enumerate(chord):
                for p,length,vel in [(0,.84,78),(1.75,.31,64),(2.5,.8,74)]:
                    if quiet and p==1.75: continue
                    instrument(0,n,p,length,vel+3*(i==3),i*round(RATE*.0025))
                if loud or quiet: voice(n,0,2.7,.04,'keys')
            bp=[0,1.5,2.75,3.5] if phrase%2==0 else [0,1.75,2.5,3.25]
            for i,p in enumerate(bp):
                if quiet and i not in [0,2]: continue
                low(root+[0,0,7,12 if phrase==3 else 0][i],p,[.96,.48,.42,.52][i],.62,-3 if i==3 and phrase==3 else 0)
            kp=[[0,1.5,2.75],[0,1.75,2.5,3.5],[0,.75,2.25,2.75],[0,1.5,2.5,3.25]][phrase]
            for p in kp:
                if not quiet or p in [0,2.5]: drum('kick',p,.86 if p==0 else .70)
            if bar>0:
                for p in [1,3]:
                    drum('snare',p,.52); recorded_drum(38,p,83 if loud else 70)
                if phrase in [1,3]: drum('snare',2.75,.12,-.2)
            for j in range(8):
                if quiet and j%2: continue
                p=j*.5;drum('hat',p,.15 if j%2==0 else .091,(-1)**j*.22)
            if (loud or phase=='Flip') and phrase%2==1:
                for k in range(3): drum('hat',3.5+k/6,.09+.03*k,.32,False)
            if phase=='Flip' and phrase==2:
                for p in [.75,1.5,2.25]: instrument(1,67,p,.14,74)
        else:
            root=[38,45,47,43][phrase]
            chord=[[62,66,69,73],[57,61,64,71],[59,62,66,69],[55,59,62,69]][phrase]
            notes=[62,64,66,69,71,73,74,78]
            motif=[[2,3,4,3,2,1],[1,3,5,4,3,1],[2,4,6,5,4,3],[3,2,1,0,1,2]][phrase]
            if phase=='Final' and bar%8>=4: motif=[motif[0],motif[1],motif[2],6 if phrase%2==0 else 5,motif[3],motif[5]]
            pos=[0,.5,1.5,2.25,2.75,3.5]
            if loud:
                hook(1,notes,motif,pos,[.4,.65,.66,.3,.5,.44],92,True)
                for i in [1,2,4]: instrument(3,notes[motif[i]]+12,pos[i],.2,69)
            else:
                hook(0,notes,motif[::2],pos[::2],[.74, .54,.64],92)
            for i,n in enumerate(chord):
                for p in [0,.75,1.5,2.5,3.5]:
                    if quiet and p not in [0,2.5]:continue
                    instrument(0,n,p,.24 if not quiet else .65,68+i*2,i*round(RATE*.004))
                if loud or rise: voice(n,0,3.6,.05,'pad')
            for j,p in enumerate([0,.75,1.5,2,2.75,3.5]):
                if quiet and j not in (0,3):continue
                bassnote=root+[0,12,7,0,12,7][j]
                low(bassnote,p,.46,.35)
                instrument(2,bassnote,p,.4,95)
            for p in ([0,2] if quiet or bar<2 else [0,1.5,2,3.5]):
                drum('kick',p,.73)
            for p in [1,3]:
                if not quiet:
                    drum('snare',p,.38); recorded_drum(39,p,92); recorded_drum(54,p,70)
            if not quiet:
                for j in range(8):
                    drum('shaker',j*.5,.135 if j%2 else .077,(-1)**j*.36)
                if loud:
                    for j in [1,5,7]: recorded_drum(42,j*.5-.25,67)
            if rise and phrase==3:
                for i,p in enumerate([2.5,2.75,3,3.25,3.5,3.75]):recorded_drum(48-i,p,77+i*4)
        starts=[v[0] for v in song.sections]
        if bar in starts and bar>0:
            drum('wash',0,.26 if loud else .14,.1)
        if bar+1 in starts and bar>0:
            add_signal(drums,sample(bar*4+1),percussion('reverse',style),.2 if loud or rise else .1,.13)
        if phase=='Tag' and phrase in (0,2):instrument(3,song.tonic+24,2.5,1,74)
    perf=lead.render(samples)
    # Seat sampled transients and stereo instruments in a short room.
    # Keep the bass and the kick center-focused. Duck chords on kick attacks.
    perf=filterwave(perf,85,'highpass').astype(np.float32)
    perf/=max(.2,np.percentile(np.abs(perf[::20]),99.9))
    mus+=perf*[.4,.49,.44][style]
    direct=mus.copy()
    for ms,gain in [(27,.07),(53,.054),(79,.043),(117,.028),(181,.022)]:
        delay=round(RATE*ms/1000)
        mus[delay:]+=direct[:-delay,::-1]*gain
    delay=round(RATE*beat_s*.75)
    mus[delay:]+=direct[:-delay,::-1]*(.11 if style==0 else .054)
    curve=np.ones(samples,np.float32)
    t=timebase(.28)
    duck=1-[.42,.19,.24][style]*np.exp(-t/.088)
    for start in kicks:
        n=min(len(duck),samples-start)
        curve[start:start+n]=np.minimum(curve[start:start+n],duck[:n])
    mus*=curve[:,None]
    # The final written cadence sustains, then decays before the song endpoint.
    dry=(mus+bottom*.83+drums*.85).astype(np.float32)
    dry=filterwave(dry,32,'highpass').astype(np.float32)
    fade=round(RATE*beat_s*1.2)
    dry[-fade:]*=np.linspace(1,0,fade)[:,None]
    return dry,sorted(accents,key=lambda e:e[0])

def encode_song(song,wave):
    fmt=['ffmpeg','-hide_banner','-y','-f','f32le','-ar',str(RATE),'-ac','2','-i','pipe:0']
    source=wave.astype('<f4').tobytes()
    settings='loudnorm=I=-14.5:TP=-1.65:LRA=8'
    result=subprocess.run(fmt+['-af',settings+':print_format=json','-f','null','-'],input=source,capture_output=True,check=True)
    info=json.JSONDecoder().raw_decode(result.stderr[result.stderr.rfind(b'{'):].decode())[0]
    params=''.join(':'+k+'='+info[v] for k,v in
        [('measured_I','input_i'),('measured_TP','input_tp'),('measured_LRA','input_lra'),('measured_thresh','input_thresh'),('offset','target_offset')])
    # Encode both deliverables from exactly the same sample grid and master.
    # The lossless fallback also provides the canonical timing fixture.
    fallback=OUT/(song.id+'.flac')
    subprocess.run(fmt+['-af',settings+params+':linear=true','-ar',str(RATE),'-sample_fmt','s16','-c:a','flac',
                        '-compression_level','8',str(fallback)],input=source,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    opus=OUT/(song.id+'.opus')
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(fallback),'-c:a','libopus',
                    '-vbr','constrained','-b:a','176k',str(opus)],check=True)
    print(song.title,'LUFS before mastering',info['input_i'],'Opus bytes',opus.stat().st_size,
          'FLAC bytes',fallback.stat().st_size,flush=True)

def add_notes(notes):
    length=max(round(p*RATE)+len(w) for p,w,g in notes)
    wave=np.zeros(length)
    for pos,w,gain in notes:
        i=round(pos*RATE)
        wave[i:i+len(w)]+=w*gain
    return wave

def cues():
    bank=[];indices={}
    total=0
    def add(name,wave,volume,loop=False):
        nonlocal total
        data=peak(wave)*volume
        n=len(data)
        indices.setdefault(name,[]).append([round(total/RATE,8),round(n/RATE,8)])
        pad=round(.018*RATE)
        bank.append(np.pad(data,(0,pad)))
        total+=n+pad
    def bell(note,duration):
        t=timebase(duration)
        p=2*np.pi*hz(note)*t
        return (np.sin(p+.26*np.sin(2*p))+ .17*np.sin(3.99*p))*np.exp(-t/.1)*envelope(t,.002,.023)
    for i,song in enumerate(SONGS):
        for variant in range(3):
            n=song.tonic+[12,19,24][variant]
            snap=percussion('snare',i,variant)[:round(.1*RATE)].copy()
            snap*=np.exp(-timebase(len(snap)/RATE)/.017)
            if i==0:
                hit=add_notes([(0,snap,.45),(.003,bell(n+12,.17),.7)])
            elif i==1:
                hit=add_notes([(0,snap,.9),(.002,bass(n,.115*1000,i),.39),(.019,bell(n+12,.088),.34)])
            else:
                hit=add_notes([(0,snap,.22),(.001,poly(n+12,145,'keys')[:,0],.87),(.019,bell(n+19,.112),.32)])
            add(song.id+'-hit',hit,.67)
        # A periodic one-second texture. Round each oscillator to integer cycles,
        # so looping can begin/end at the sample boundary without a discontinuity.
        t=timebase(1)
        f=round(hz(song.tonic+12))
        sustain=(.64+.11*np.sin(2*np.pi*2*t))*(np.sin(2*np.pi*f*t)+.26*np.sin(4*np.pi*f*t)
                 +.2*np.sin(2*np.pi*round(f*1.5)*t)+.06*np.sin(2*np.pi*(f*3+1)*t))
        add(song.id+'-hold',sustain,.47,True)
    for pitch in [74,77]:
        add('count',add_notes([(0,bell(pitch,.09),.82),(0,percussion('shaker',0,0)[:round(.055*RATE)],.3)]),.58)
    for name,melody,space,length in [('go',[74,81,86],.056,.19),('combo',[74,78,81,86],.057,.28),
            ('result',[81,78,74],.11,.39),('record',[74,78,81,86,90],.093,.4)]:
        add(name,add_notes([(j*space,bell(n,length),1-.045*j) for j,n in enumerate(melody)]),.65)
    add('miss',add_notes([(0,bell(55,.12),.62),(.037,bell(51,.14),.37)]),.48)
    wav=np.concatenate(bank)
    subprocess.run(['ffmpeg','-loglevel','error','-y','-f','s16le','-ar',str(RATE),'-ac','1','-i','pipe:0',
                    '-c:a','flac',str(OUT/'sfx.flac')],input=np.rint(wav*32767).astype('<i2').tobytes(),check=True)
    (OUT/'cue-map.json').write_text(json.dumps(indices,indent=2)+'\n')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--song',choices=[s.id for s in SONGS])
    args=parser.parse_args()
    manifest=OUT/'tracks.json'
    current={x['id']:x for x in json.loads(manifest.read_text())} if manifest.exists() else {}
    for style,song in enumerate(SONGS):
        if args.song and song.id!=args.song: continue
        global rng
        rng=np.random.default_rng(8640+style)
        dry,grid=render(song,style)
        encode_song(song,dry)
        len_frames=len(dry)
        del dry
        current[song.id]=dict(id=song.id,title=song.title,bpm=song.bpm,bars=song.bars,beatsPerBar=4,
            duration=song.bars*4*60/song.bpm,key=song.key,swing=song.swing,
            file=song.id+'.opus?v=0',fallback=song.id+'.flac?v=0',sampleRate=RATE,sampleFrames=len_frames,
            sections=[dict(bar=bar,name=name) for bar,name in song.sections],accents=grid)
        manifest.write_text(json.dumps([current[s.id] for s in SONGS if s.id in current],separators=(',',':'))+'\n')
    cues()

if __name__=='__main__':
    main()
