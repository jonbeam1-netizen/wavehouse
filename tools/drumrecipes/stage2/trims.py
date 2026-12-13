# Balance trims for the fresh kits (item 149 stage 2) from a measurement (meas1.txt: medium hits, loudest 50 ms).
# Rule: Jon-kept layered sounds of the kit's own style (and the new s3 crashes) keep their level. Every other option
# (an old drum type, a sound borrowed from another style) is set to the loudness of its pad's reference:
# Kick 2 / Snare 2 -> the kit's Kick A / Snare A; other pads -> their option A when it is own-style (or new),
# else Perc 2 / Ride / Shaker -> the middle loudness of Perc 1's / Crash's / Closed hat's own-style options, else the first own-style option. Rounded to 0.5 dB; capped so the pad level stays <= 1.
import json, re, sys
raw = open('meas1.txt', encoding='utf-8').read()
m = re.search(r'^js:\s+(".*")$', raw, re.M)
rows = [l.split(' | ') for l in json.loads(m.group(1)).split('\n')]
PRE = {'init-16': 'in', 'long-boom-16': 'tr', 'warehouse-four-16': 'hs', 'steel-night-16': 'sn', 'tape-haze-16': 'th', 'rapid-break-16': 'db', 'stone-hall-16': 'sh'}
KEY = {'init-16': 'init', 'long-boom-16': 'trap', 'warehouse-four-16': 'house', 'steel-night-16': 'techno', 'tape-haze-16': 'lofi', 'rapid-break-16': 'dnb', 'stone-hall-16': 'cinematic'}
NEW = {'hs-crash-d', 'sn-crash-d'}
FALL = {'perc2': 'bell', 'cymbal2': 'cymbal', 'shaker': 'hatClosed'}
kits = {}
for key, letter, name, loud, peak in rows:
    kit, pad, sound = key.split('/')
    kits.setdefault(kit, {}).setdefault(pad, []).append((sound, float(loud)))
levels = json.load(open('levels.json')) if len(sys.argv) > 1 else {}
out = {}
for kit, pads in kits.items():
    def own(s): return (s.split('-')[0] == PRE[kit] and not s.startswith('old:')) or s in NEW
    def ref(pad):
        if pad in ('kick2', 'snare2'):
            return pads[pad.rstrip('2')][0][1]
        if own(pads[pad][0][0]):
            return pads[pad][0][1]
        if pad in FALL:
            ls = sorted(l for s, l in pads[FALL[pad]] if own(s))
            return ls[len(ls) // 2]
        for s, l in pads[pad]:
            if own(s): return l
    for pad, opts in pads.items():
        r = ref(pad)
        for s, l in opts:
            if own(s): continue
            t = round((r - l) * 2) / 2
            # The pad level may not pass 1: an option on the drum's defaults starts at 0.8 (+1.9 dB at most),
            # Rapid Break's old pads at 0.931 (old kit Volume 0.873): +0.5 at most.
            t = min(t, 0.5 if (kit == 'rapid-break-16' and s == 'old:crash') else 1.5)
            if abs(t) < 0.5: continue
            out[KEY[kit] + '/' + pad + '/' + s] = t
            print(kit, pad, s, 'loud', l, 'ref', r, 'trim', t)
json.dump(out, open('trims.json', 'w'), indent=1)
