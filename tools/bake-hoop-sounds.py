"""Master recorded court foley into a 48 kHz game sprite.
Requires ffmpeg, NumPy and SciPy. Sources and licenses are in assets/hoop/audio-credits.md.
"""
from pathlib import Path
import tempfile
import urllib.request
import subprocess

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfiltfilt

RATE = 48000
SLOT = .6
ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    'bounce': 'https://cdn.freesound.org/previews/453/453757_612689-hq.mp3',
    'rim': 'https://cdn.freesound.org/previews/244/244348_4468535-hq.mp3',
    'board': 'https://cdn.freesound.org/previews/324/324247_4157407-hq.mp3',
    'net': 'https://cdn.freesound.org/previews/847/847042_6951162-hq.mp3',
}
tracks = {}
with tempfile.TemporaryDirectory() as work:
    for name, url in SOURCES.items():
        source = Path(work) / (name + '.mp3')
        output = source.with_suffix('.wav')
        urllib.request.urlretrieve(url, source)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(source),
                        '-ar', str(RATE), '-ac', '1', str(output)], check=True)
        rate, pcm = wavfile.read(output)
        tracks[name] = pcm.astype(np.float64) / 32768


def cut(name, start, end, highpass, lowpass, decay=None):
    signal = tracks[name][round(start*RATE):round(end*RATE)].copy()
    signal -= np.mean(signal)
    signal = sosfiltfilt(butter(2, [highpass, lowpass], fs=RATE, btype='bandpass', output='sos'), signal)
    # Remove leading field ambience, leaving 1 ms before the first audible transient.
    energy = np.convolve(signal*signal, np.ones(48)/48, mode='same')
    onset = max(0, np.flatnonzero(energy > energy.max() * .012)[0] - 48)
    signal = signal[onset:]
    if decay:
        signal *= np.exp(-np.arange(len(signal)) / RATE / decay)
    return signal


def master(signal, peak=.72, attack=.001, release=.035):
    signal = signal[:round((SLOT-.035)*RATE)].copy()
    signal *= np.minimum(1, np.arange(len(signal)) / (RATE*attack))
    signal *= np.minimum(1, np.arange(len(signal))[::-1] / (RATE*release))
    signal *= peak / max(np.max(np.abs(signal)), 1e-9)
    slot = np.zeros(round(SLOT*RATE))
    slot[:len(signal)] = signal
    assert np.isfinite(slot).all() and np.max(np.abs(slot)) < .9
    return slot


def bell(notes):
    # A rounded two-tone scoreboard cue with a soft attack and natural decay.
    time = np.arange(round(.52*RATE))/RATE
    signal = np.zeros_like(time)
    for delay, pitch, gain in notes:
        local = np.maximum(0, time-delay)
        envelope = (1-np.exp(-local/.006))*np.exp(-local/.105)
        signal += gain*envelope*(np.sin(2*np.pi*pitch*local) + .12*np.sin(2*np.pi*pitch*2*local))
    return signal


# Tap is a short, softly played leather contact. Floor bounces keep their full body.
tap = [master(cut('bounce', start, start+.17, 190, 6500, .045), .49)
       for start in [.24, 1.70, 3.24]]
floor = [master(cut('bounce', start, start+.46, 65, 11000), .78)
         for start in [.24, 1.70, 3.24]]
board = [
    master(cut('board', 0, .53, 95, 9500), .73),
    master(cut('board', 0, .44, 120, 8200, .22), .68),
]
rim = [master(cut('rim', start, start+.55, 120, 10000), .70)
       for start in [.13, 1.64, 3.16]]
swish = cut('net', 0, .304, 210, 14500)
net = [master(swish, .76), master(swish, .84)]
last = master(bell([(0, 659.25, 1)]), .42)
over = master(bell([(0, 523.25, .8), (.12, 392, 1)]), .55)
slots = tap + floor + board + rim + net + [last, over]
assert len(slots) == 15
pcm = np.rint(np.concatenate(slots)*32767).astype(np.int16)
wavfile.write(ROOT/'assets/hoop/court-sounds.wav', RATE, pcm)
print(f'{len(slots)} cues, {RATE} Hz, {len(pcm)/RATE:g} s, {pcm.nbytes:,} PCM bytes')
