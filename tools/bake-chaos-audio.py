"""Original 48 kHz membrane/percussion effects and an eight-bar poolside score."""
from pathlib import Path
import numpy as np
from scipy import signal
import json, subprocess
SR=48000
OUT=Path(__file__).resolve().parents[1]/'assets'/'chaos';OUT.mkdir(parents=True,exist_ok=True)
rng=np.random.default_rng(714)
def normalize(a,peak=.70):return a/max(1e-9,np.max(np.abs(a)))*peak
def envelope(n,attack=.002,decay=.1):
    t=np.arange(n)/SR
    return (1-np.exp(-t/attack))*np.exp(-t/decay)*np.minimum(1,(n-np.arange(n))/SR/.018)
def noise(length,low,high,decay):
    n=round(length*SR);a=rng.normal(size=n)
    a=signal.sosfilt(signal.butter(2,[low,high],fs=SR,btype='band',output='sos'),a)
    return normalize(a)*envelope(n,.001,decay)
def membrane(freq,length=.25,body=.06):
    t=np.arange(round(length*SR))/SR
    phase=2*np.pi*(freq*t+freq*.055*(1-np.exp(-t/.018)))
    a=np.sin(phase)*np.exp(-t/body)+.32*np.sin(phase*1.593)*np.exp(-t/(body*.55))+.14*np.sin(phase*2.135)*np.exp(-t/(body*.3))
    return a*np.minimum(1,t/.001)*np.minimum(1,t[::-1]/.02)
def combine(*parts):
    n=max(int(start*SR)+len(wave) for start,gain,wave in parts);a=np.zeros(n)
    for start,gain,wave in parts:
        at=int(start*SR);a[at:at+len(wave)]+=gain*wave
    return a
def bell(note,length=.6):
    t=np.arange(round(length*SR))/SR;f=440*2**((note-69)/12)
    a=np.sin(2*np.pi*f*t+1.4*np.sin(2*np.pi*f*2*t)*np.exp(-t/.09))
    return a*envelope(len(t),.004,.17)
def chord(notes,spacing=.05):return combine(*[(i*spacing,.6,bell(n,.7)) for i,n in enumerate(notes)])
def encode(name,wave):
    wave=np.clip(wave,-.89,.89);ch=1 if wave.ndim==1 else wave.shape[1]
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac',str(ch),'-i','pipe:0','-c:a','flac',str(OUT/name)],input=wave.astype('<f4').tobytes(),check=True)
bank=[];cues={};offset=0
def add(name,wave,peak=.65):
    global offset
    wave=normalize(wave,peak);cues.setdefault(name,[]).append([offset/SR,len(wave)/SR])
    bank.append(np.pad(wave,(0,round(.02*SR))));offset+=len(bank[-1])
for i in range(4):
    add('shot',combine((0,.5,membrane(900+i*23,.085,.014)),(.002,.35,noise(.07,1600,7000,.013))),.36)
    add('hit',combine((0,.65,membrane(280+i*17,.13,.025)),(.002,.22,noise(.10,900,6000,.022))),.50)
    for tier,name,f in [(0,'small',570),(1,'medium',330),(2,'large',165)]:
        add(name,combine((0,.8,membrane(f+i*11,.32,.055)),(.005,.45,noise(.27,230,6500,.05)),(.018,.16,bell(83-tier*8,.24))),.71)
    add('bounce',membrane(135+i*6,.16,.035),.33)
for name,notes in [('shield',[74,81,86]),('triple',[69,74,78]),('laser',[76,83,88]),('freeze',[88,86,81]),('milestone',[74,78,81,86]),('result',[69,74,78,81]),('record',[74,78,81,86,90])]:
    add(name,chord(notes),.65)
add('block',combine((0,.7,bell(81,.35)),(0,.25,noise(.12,1700,9000,.03))),.5)
add('expire',chord([81,78,74],.18),.42)
add('death',combine((0,.8,membrane(105,.5,.15)),(.05,.6,membrane(160,.4,.07)),(.13,.3,noise(.45,400,5200,.13)),(.12,.2,chord([62,57],.11))),.76)
add('ui',combine((0,.6,membrane(620,.07,.014)),(.004,.2,bell(86,.11))),.35)
t=np.arange(SR//2)/SR
add('laserLoop',(np.sin(2*np.pi*110*t)+.25*np.sin(2*np.pi*220*t)+.08*np.sin(2*np.pi*440*t))*(.8+.2*np.cos(2*np.pi*2*t)),.38)
encode('effects.flac',np.concatenate(bank));(OUT/'cue-map.json').write_text(json.dumps(cues,separators=(',',':')))

beat=60/82;length=32*beat;n=round(length*SR);music=np.zeros((n,2))
def place(a,t,g=.1,pan=0):
    at=round(t*SR);gains=np.array([np.sqrt((1-pan)/2),np.sqrt((1+pan)/2)])*g
    for ch in range(2):
        for delay,level in [(0,1),(.24,.13),(.49,.06)]:
            ix=(at+round(delay*SR)+np.arange(len(a)))%n
            np.add.at(music[:,ch],ix,a*gains[ch]*level)
def rhodes(note,duration=2.1):
    t=np.arange(round(duration*SR))/SR;f=440*2**((note-69)/12)
    a=np.sin(2*np.pi*f*t+.9*np.sin(2*np.pi*f*2*t)*np.exp(-t/.18))+.14*np.sin(2*np.pi*f*3.001*t)*np.exp(-t/.25)
    return a*envelope(len(t),.012,.85)
progression=[[50,57,60,64,69],[46,53,57,60,65],[48,55,58,62,67],[45,52,55,59,64]]
for bar in range(8):
    notes=progression[bar//2]
    for b in [0,1.75,3]:
        for j,note in enumerate(notes[1:]):place(rhodes(note),((bar*4)+b)*beat+j*.012,.05,(-.4+j*.24))
    for b in [0,2.5]:place(rhodes(notes[0]-12,1.6),(bar*4+b)*beat,.15,0)
    for b in range(4):
        if b in [0,2]:place(membrane(58,.3,.08),(bar*4+b)*beat,.055,0)
        else:place(noise(.15,800,7000,.027),(bar*4+b)*beat,.028,.15)
        for half in [0,.5]:place(noise(.06,4500,11000,.014),(bar*4+b+half)*beat,.014,-.3 if half else .3)
melody=[(2,74),(3.5,76),(6,77),(7,81),(10.5,79),(14,77),(18,74),(19.5,72),(23,74),(26,71),(27.5,69),(30.5,76)]
for at,note in melody:place(bell(note,1.4),at*beat,.045,.25)
music=normalize(music,.48);encode('music.flac',music)
(OUT/'audio-manifest.json').write_text(json.dumps({'sampleRate':SR,'musicBpm':82,'musicSeconds':n/SR,'original':True,'effects':len(cues),'effectsPeak':float(max(np.max(np.abs(a)) for a in bank))},indent=2))
print('Baked',len(cues),'original cues and',round(length,2),'seconds of music')
