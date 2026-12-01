"""Bake the court's original physical sound effects into fixed half-second WAV slots."""
from pathlib import Path
import wave

import numpy as np
from scipy.signal import butter, sosfilt

RATE = 24000
t = np.arange(RATE // 2) / RATE
rng = np.random.default_rng(31411)


def noise(low, high):
    sos = butter(2, [low, high], fs=RATE, btype='bandpass', output='sos')
    data = sosfilt(sos, rng.normal(size=t.size))
    return data / np.sqrt(np.mean(data**2))


def shell(pitch, decay, bend=.18):
    # A tight attack drops in pitch as the compressed ball regains its shape.
    phase = 2*np.pi*pitch*(t + .013*bend*(1-np.exp(-t/.013)))
    return np.sin(phase)*np.exp(-t/decay)


def impact(pitch, decay, attack):
    thump = shell(pitch, decay) + .37*shell(pitch*2.14, decay*.68) + .19*shell(pitch*3.61, decay*.32)
    skin = noise(800, 3400)*np.exp(-t/.008)*attack
    return thump + skin


def modal(modes):
    return sum(gain*shell(pitch, decay, 0) for pitch, gain, decay in modes)


def swish(clean):
    # Cord friction travels down the net, then the last loops snap back in succession.
    body = noise(1350, 7100)*(1-np.exp(-t/.019))*np.exp(-t/.071)
    brush = .65*noise(640, 2800)*np.exp(-((t-.08)/.046)**2)
    snaps = np.zeros_like(t)
    for delay, amp in [(.035,.45), (.103,.38), (.154,.22)]:
        dt = np.maximum(0, t-delay)
        snaps += amp*noise(1900,6900)*(1-np.exp(-dt/.001))*np.exp(-dt/.012)
    return body + brush + snaps + (.25*shell(1320,.085,0) if clean else 0)


def horn(duration, pitch):
    envelope = np.clip(t/.014,0,1)*np.exp(-np.maximum(t-duration,0)/.028)
    return envelope*(np.sin(2*np.pi*pitch*t)+.47*np.sin(2*np.pi*(pitch*2+3)*t)+.18*np.sin(2*np.pi*pitch*5*t))


def render(signal):
    # Short outdoor slapback with no long wash obscuring successive taps.
    dry = signal * (1-np.exp(-t/.0007))
    wet = dry.copy()
    for delay, amp in [(.038,.094),(.063,.047)]:
        n = round(delay*RATE)
        wet[n:] += dry[:-n]*amp
    wet *= np.minimum(1, (t[-1]-t)/.014)
    return np.round(wet / np.max(np.abs(wet)) * 28600).astype('<i2')


release = impact(163,.023,.35) + .38*noise(2200,5600)*np.exp(-((t-.016)/.009)**2)
floor = impact(105,.072,.75) + .14*shell(396,.035)
board = impact(149,.057,.65) + modal([(314,.62,.068),(573,.29,.047),(1002,.17,.039)])
rim = .65*impact(174,.034,.52) + modal([(526,1,.13),(843,.75,.085),(1307,.51,.064),(2176,.25,.039)])
samples = [release, floor, board, rim, swish(False), swish(True), horn(.07,438), horn(.237,151)]
out = Path(__file__).resolve().parents[1] / 'assets/hoop/court-sounds.wav'
with wave.open(str(out), 'wb') as wav:
    wav.setparams((1, 2, RATE, 0, 'NONE', ''))
    wav.writeframes(b''.join(render(s).tobytes() for s in samples))
