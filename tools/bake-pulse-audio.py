"""Render the Pulse Cut foley sprite and two phase-aligned music stems at 48 kHz."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import subprocess
import urllib.request
import numpy as np
from scipy import signal

RATE = 48000
OUT = Path(__file__).resolve().parents[1] / 'assets' / 'pulse'
OUT.mkdir(parents=True, exist_ok=True)
PACKS = {
    'impact': ('kenney-impact-sounds-for-godot', '999dd1684873f8b020a3aa5b26e713da21688924', 'kenney%20impact%20sounds'),
    'rpg': ('kenney-rpg-audio-for-godot', '22eb79bb843bbcadcaa6ed119353a33265ffad11', 'kenney%20rpg%20audio'),
}
sources = {
    'impact': [f'impact_{family}_{i:03}' for family in ('wood_light','glass_light','tin_medium','punch_heavy','bell_heavy') for i in range(3)],
    'rpg': ['cloth_1','cloth_2','cloth_3','knife_slice','knife_slice_2','metal_click','metal_latch','handle_coins'],
}

def read_source(pair):
    group, name = pair
    repo, rev, folder = PACKS[group]
    url = f'https://raw.githubusercontent.com/Boyquotes/{repo}/{rev}/addons/{folder}/{name}.ogg'
    data = urllib.request.urlopen(url, timeout=25).read()
    cmd = ['ffmpeg','-v','error','-i','pipe:0','-ar',str(RATE),'-ac','1','-f','f32le','pipe:1']
    wave = np.frombuffer(subprocess.run(cmd,input=data,check=True,capture_output=True).stdout,dtype='<f4')
    return name, wave

def normalize(wave):
    return wave / max(1e-7, np.max(np.abs(wave)))

def clip(name, length, low, high, speed=1, decay=None, reverse=False):
    wave = recordings[name]
    wave = signal.sosfilt(signal.butter(2,[low,high],btype='band',fs=RATE,output='sos'),wave)
    threshold = np.max(np.abs(wave)) * .055
    onset = max(0, np.flatnonzero(np.abs(wave)>threshold)[0]-60)
    wave = wave[onset:][:round(length*RATE*speed)]
    wave = np.interp(np.arange(0,len(wave),speed),np.arange(len(wave)),wave)
    if reverse:
        wave = wave[::-1].copy()
    t = np.arange(len(wave))/RATE
    wave *= np.minimum(1,t/.0015)*np.minimum(1,t[::-1]/.025)
    if decay:
        wave *= np.exp(-t/decay)
    return normalize(wave)

def combine(*parts):
    length = max(round(start*RATE)+len(wave) for start,weight,wave in parts)
    out = np.zeros(length)
    for start,weight,wave in parts:
        n = round(start*RATE)
        out[n:n+len(wave)] += weight*wave
    return out

def tine(note, duration=.48, soft=False):
    t=np.arange(round(duration*RATE))/RATE
    freq=440*2**((note-69)/12)
    phase=2*np.pi*freq*t
    env=(1-np.exp(-t/(.015 if soft else .003)))*np.exp(-t/(.26 if soft else .13))
    out=env*(np.sin(phase+.42*np.exp(-t/.09)*np.sin(phase*2)) + .22*np.exp(-t/.12)*np.sin(phase*3.01))
    return normalize(out*np.minimum(1,t[::-1]/.035))

def melody(notes, spacing, duration=.48):
    return combine(*[(i*spacing,1-.075*i,tine(note,duration)) for i,note in enumerate(notes)])

def encode(path, wave):
    channels=1 if wave.ndim==1 else wave.shape[1]
    pcm=np.rint(np.clip(wave,-1,1)*32767).astype('<i2')
    subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(RATE),'-ac',str(channels),
                    '-i','pipe:0','-c:a','flac','-compression_level','8',str(path)],input=pcm.tobytes(),check=True)

with ThreadPoolExecutor(max_workers=4) as pool:
    recordings=dict(pool.map(read_source,[(group,name) for group,names in sources.items() for name in names]))

sprite=[]
cues={}
sample_count=0
def add(name, wave, peak=.72):
    global sample_count
    # Moderate crest factor keeps delicate sounds audible on small speakers.
    wave = normalize(np.tanh(1.4*normalize(wave))) * peak
    cues.setdefault(name,[]).append([round(sample_count/RATE,6),round(len(wave)/RATE,6)])
    wave=np.pad(wave,(0,round(.012*RATE)))
    sample_count+=len(wave)
    sprite.append(wave)

for i in range(3):
    chop=clip('knife_slice' if i%2==0 else 'knife_slice_2',.15,600,12500,1.2+i*.07,.07)
    cloth=clip(f'cloth_{i+1}',.18,500,8600,1.1+i*.12)
    snap=clip(f'impact_wood_light_{i:03}',.12,150,6800,1.4,.06)
    glass=clip(f'impact_glass_light_{i:03}',.23,240,11000,1.14,.1)
    add('swipe',cloth,.53)
    add('pulse',combine((0,.94,snap),(.004,.55,chop),(.012,.18,cloth)))
    add('x',combine((0,.65,chop),(.005,.81,glass),(.018,.19,tine([82,83,85][i],.21))))
    add('gold',combine((0,.7,clip('metal_click',.16,200,7800)),(.015,.6,tine([74,78,81][i],.3))))
for i in range(2):
    add('perfect',combine((0,.4,clip(f'impact_glass_light_{i:03}',.3,1800,10000,1.35,.07)),(.008,.8,melody([81+i*2,88+i*2],.055,.31))),.59)
    add('combo',melody([74,78,81,86+i*2],.046,.4),.68)
    add('treasure',combine((0,.49,clip('handle_coins',.4,450,11000,1.1,.14)),(.035,.62,melody([78,81,88],.08,.4))),.7)
bell=clip('impact_bell_heavy_000',.45,350,7200,1.7,.18)
add('rush',combine((0,.55,clip('cloth_3',.16,260,9400,1.6,reverse=True)),(.10,.7,bell),(.11,.7,melody([62,69,74,81,86],.043,.46))),.8)
bang=clip('impact_punch_heavy_002',.65,60,5200,.67)
debris=clip('impact_tin_medium_002',.44,270,6900,.72,.18)
t=np.arange(round(.45*RATE))/RATE
sub=(1-np.exp(-t/.007))*np.exp(-t/.12)*np.sin(2*np.pi*(52*t+1.5*(1-np.exp(-t/.04))))
add('bomb',combine((0,.95,bang),(.004,.72,sub),(.045,.51,debris),(.12,.2,bell)),.86)
add('result',melody([81,78,74],.095,.44),.65)
add('record',melody([74,78,81,86,90],.079,.62),.74)

encode(OUT/'cuts.flac',np.concatenate(sprite))
(OUT/'cue-map.json').write_text(json.dumps(cues,indent=2)+'\n')

# Eight seconds at 120 BPM. Wrap every tail onto the start of its stem, so the
# downbeat can be looped at the sample boundary without a click. Channel 1 is
# the base bed and channel 2 is the extra Rush arrangement.
bars=np.zeros((RATE*8,2))
def place(stem,time,wave,weight):
    index=(np.arange(len(wave))+round(time*RATE)) % len(bars)
    bars[index,stem]+=wave*weight

for b,(bass,chord) in enumerate([(50,[62,66,69,76]),(47,[59,62,66,73]),(43,[59,62,66,69]),(45,[61,64,69,74])]):
    origin=b*2
    for note in chord:
        place(0,origin,tine(note,1.3,True),.17)
    for j in [0,2,4,6]:
        place(0,origin+j*.25,tine(bass,.38,True),.3 if j==0 else .14)
        place(1,origin+j*.25,clip('impact_punch_heavy_001',.16,60,610,.85,.08),.23)
    for j in [1,3,4,7]:
        ping=tine(chord[j%4]+12,.43,True)
        place(0,origin+j*.25,ping,.11)
        place(0,origin+j*.25+.1875,ping,.035)
    for j in range(8):
        note=chord[[0,2,1,3,2,0,1,3][j]]
        place(1,origin+j*.25,tine(note+12,.24),.23)
        place(1,origin+j*.25+.125,clip('cloth_2',.054,3000,10500,2.1,.03),.11)
bars[:,0]=normalize(bars[:,0])*.68
bars[:,1]=normalize(bars[:,1])*.63
encode(OUT/'music.flac',bars)
print(f'{sum(map(len,cues.values()))} cues, {sample_count/RATE:.2f} s, two 8 s stems')
