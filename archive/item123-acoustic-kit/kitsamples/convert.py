# Item 123: turns the Big Rusty Drums samples (Karoryfer Samples, CC0 1.0) into the game's own
# acoustic kit sounds: one small mono FLAC per drum per velocity layer, in data/samples/big-rusty-drums/.
# Not part of the game. Run it again to redo the files:
#
#   python tools/kitsamples/convert.py <folder of the downloaded Samples> [ffmpeg.exe]
#
# The downloaded samples are not in git (reference/samples/big-rusty-drums/, see SOURCE.txt there).
# What it does per drum:
#   - picks a few of the library's velocity layers (DRUMS below), spread from soft to hard;
#   - blends the close mic (kick, top, cl) with the overhead pair (oh, both sides averaged) into
#     one mono sound, in the mic balance below (the overhead stays as late as it was recorded, as
#     in a real mix);
#   - for a drum in LIMIT, a gentle peak limiter (1 ms look-ahead, smooth release) takes that many
#     dB off every layer's own peak, so the layers stay as far apart as recorded: a raw kick's
#     beater spike stands far above its body, and any mixed kick is tamed like this;
#   - one gain for all layers of a drum, so its hardest layer peaks at PEAK and the softer layers
#     keep their real loudness below it;
#   - cuts the silent start (keeps 0.5 ms before the hit) and the tail where it stays under
#     TAIL_DB for good, or at the drum's longest length, with a smooth fade over the end;
#   - writes 16-bit mono FLAC at 44.1 kHz (lossless: every browser's decodeAudioData gives the
#     same samples, and FLAC is read by Chrome, Edge, Firefox and Safari).
# It prints each file's length and peak, and the velocity each layer plays up to (data/sounds.json).
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'data', 'samples', 'big-rusty-drums'))
RATE = 44100
PEAK = 0.89          # the hardest layer's loudest sample (as data/tuning.json engine.sounds.peak)
TAIL_DB = -66.0      # the tail is cut where it stays below this (dBFS, after the drum's gain)
FADE_MS = 8.0        # fade at a tail that fell silent by itself
LEAD_MS = 0.5        # kept before the first sample over the start level
START_DB = -50.0
LIMIT = {'kick': 6.0}   # dB taken off each layer's peak by the limiter

# id: (close mic folder, overhead folder or None, file stem, close gain, overhead gain,
#      library layers to take (soft to hard), longest seconds, fade seconds at a long cut)
DRUMS = {
    'kick':      ('kick_24/kick/kick',   'kick_24/kick/oh',       'k',          1.0, 0.55, [1, 4, 7, 10, 14], 1.2, 0.25),
    'snare':     ('snare_14/center/top', 'snare_14/center/oh',    'sn_center',  1.0, 0.70, [1, 3, 5, 7, 8, 10], 1.3, 0.35),
    'rimshot':   ('snare_14/rimshot/top', 'snare_14/rimshot/oh',  'sn_rims',    1.0, 0.70, [2, 4, 6],         1.2, 0.35),
    'sidestick': ('snare_14/sidestick/top', None,                 'sn_ss',      1.0, 0.0,  [1, 2, 4],         0.8, 0.25),
    'hat':       ('hihat_14/tc/cl',      'hihat_14/tc/oh',        'ht_tc',      1.0, 0.50, [2, 4, 6, 8],      0.6, 0.15),
    'hat-open':  ('hihat_14/open/cl',    'hihat_14/open/oh',      'ht_open',    1.0, 0.50, [1, 3, 6],         2.6, 1.0),
    'hat-pedal': ('hihat_14/chik/cl',    None,                    'ht_chik',    1.0, 0.0,  [1, 3, 5],         0.6, 0.15),
    'tom-14':    ('tom_14/center/cl',    'tom_14/center/oh',      't14',        1.0, 0.55, [1, 3, 6],         1.6, 0.4),
    'tom-15':    ('tom_15/center/cl',    'tom_15/center/oh',      't15',        1.0, 0.55, [1, 4, 7],         1.6, 0.4),
    'tom-18':    ('tom_18/center/cl',    'tom_18/center/oh',      't18',        1.0, 0.55, [2, 5, 8],         1.7, 0.45),
    'tom-22':    ('tom_22/center/cl',    'tom_22/center/oh',      't22',        1.0, 0.55, [1, 4, 7],         2.0, 0.5),
    'crash':     ('crash_17/cr/cl',      'crash_17/cr/oh',        'cr',         0.7, 1.0,  [1, 3, 5],         3.6, 1.6),
    'ride':      ('ride_22/rd/cl',       'ride_22/rd/oh',         'rd',         0.8, 0.8,  [2, 5, 7, 10],     3.2, 1.4),
    'ride-bell': ('ride_22/bl/cl',       None,                    'rd_bl',      1.0, 0.0,  [1, 2, 4],         2.8, 1.2),
    'china':     ('china_18/cn/cl',      None,                    'cn',         1.0, 0.0,  [1, 3, 5],         3.0, 1.3),
}


def read(ffmpeg, path):
    """The file's samples, both sides averaged into one, as float64."""
    raw = subprocess.run([ffmpeg, '-v', 'error', '-i', path, '-f', 'f32le', '-acodec', 'pcm_f32le', '-ac', '1', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype='<f4').astype(np.float64)


def tame(x, ceiling):
    """Peaks over `ceiling` brought down to it: a 1 ms look-ahead gain (min then average, so the gain
    is already down when the peak comes) with a 60 ms release; under the ceiling nothing changes."""
    look = int(0.001 * RATE)
    a = np.abs(x)
    need = np.minimum(1.0, ceiling / np.maximum(a, 1e-12))
    pad = np.concatenate([need, np.ones(2 * look)])
    # the smallest gain needed within the next 2 * look samples
    mins = np.array([pad[i:i + 2 * look].min() for i in range(len(x))])
    padm = np.concatenate([np.ones(look), mins])
    smooth = np.convolve(padm, np.ones(look) / look, mode='valid')[:len(x)]
    g = np.empty(len(x))
    rel = 1.0 - np.exp(-1.0 / (0.060 * RATE))
    cur = 1.0
    for i in range(len(x)):
        t = smooth[i]
        cur = t if t < cur else cur + (t - cur) * rel
        g[i] = cur
    return x * np.minimum(g, need)


def write_flac(ffmpeg, path, x):
    """16-bit mono FLAC (the samples are rounded once, here)."""
    pcm = np.clip(np.round(x * 32768.0), -32768, 32767).astype('<i2')
    subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                    '-c:a', 'flac', '-compression_level', '12', '-map_metadata', '-1', path],
                   input=pcm.tobytes(), check=True)


def main():
    if len(sys.argv) < 2:
        print(__doc__ or 'usage: convert.py <Samples folder> [ffmpeg]')
        sys.exit(1)
    src = sys.argv[1]
    ffmpeg = sys.argv[2] if len(sys.argv) > 2 else 'ffmpeg'
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for drum, (cl, oh, stem, gc, go, layers, longest, long_fade) in DRUMS.items():
        mixes = []
        for vl in layers:
            name = '%s_vl%d_rr1.flac' % (stem, vl)
            x = read(ffmpeg, os.path.join(src, cl, name)) * gc
            if oh:
                y = read(ffmpeg, os.path.join(src, oh, name)) * go
                n = max(len(x), len(y))
                x = np.pad(x, (0, n - len(x))) + np.pad(y, (0, n - len(y)))
            mixes.append(x)
        if drum in LIMIT:
            mixes = [tame(m, np.max(np.abs(m)) * 10 ** (-LIMIT[drum] / 20)) for m in mixes]
        gain = PEAK / max(np.max(np.abs(m)) for m in mixes)
        tail = 10 ** (TAIL_DB / 20)
        start_level = 10 ** (START_DB / 20)
        for k, m in enumerate(mixes):
            x = m * gain
            loud = np.nonzero(np.abs(x) > start_level)[0]
            first = max(0, int(loud[0]) - int(LEAD_MS * RATE / 1000)) if len(loud) else 0
            x = x[first:]
            above = np.nonzero(np.abs(x) > tail)[0]
            end = int(above[-1]) + 1 if len(above) else len(x)
            limit = int(longest * RATE)
            if end > limit:
                # A long ring cut short: a gentle fade (a raised cosine) over its last part.
                end = limit
                fade = int(long_fade * RATE)
            else:
                fade = int(FADE_MS * RATE / 1000)
            end = min(len(x), end + (0 if end == limit else fade))
            x = x[:end].copy()
            f = min(fade, len(x))
            x[len(x) - f:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f))
            path = os.path.join(OUT, '%s-%d.flac' % (drum, k + 1))
            write_flac(ffmpeg, path, x)
            size = os.path.getsize(path)
            total += size
            print('%-18s %5.2f s  peak %6.1f dB  %4d KB' % (os.path.basename(path), len(x) / RATE,
                  20 * np.log10(max(1e-9, np.max(np.abs(x)))), size // 1024))
    print('total %.2f MB' % (total / 1e6))


if __name__ == '__main__':
    main()
