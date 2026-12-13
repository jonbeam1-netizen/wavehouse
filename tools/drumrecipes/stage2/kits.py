# Writes data/drumCandidates/kit16-*.json (item 149 stage 2). usage: python kits.py <repo>
import json, os, re, sys
R = sys.argv[1]
C = os.path.join(R, 'data', 'drumCandidates')
names = {}
for f in ['kit-init.json', 'kit-trap.json', 'kit-house.json', 'kit-techno.json', 'kit-lofi.json', 'kit-dnb.json', 'kit-cinematic.json']:
    for opts in json.load(open(os.path.join(C, f), encoding='utf-8'))['pads'].values():
        for o in opts:
            names[o['sound']] = o['name']
s3 = os.path.join(C, 'recipes-s3.json')
if os.path.exists(s3):
    for s in json.load(open(s3, encoding='utf-8'))['sounds']:
        names[s['id']] = s['name']
TYPE = {'kick': 'Kick', 'snare': 'Snare', 'clap': 'Clap', 'rim': 'Rim', 'hatClosed': 'Closed hat', 'hatOpen': 'Open hat', 'tomLow': 'Low tom',
        'tomMid': 'Mid tom', 'tomHigh': 'High tom', 'cymbal': 'Cymbal', 'bell': 'Bell', 'shaker': 'Shaker', 'boom': 'Long boom', 'punch': 'Punch kick',
        'snap': 'Finger snap', 'roomClap': 'Room clap', 'crack': 'Crack', 'dustyHat': 'Dusty hat', 'ride': 'Ride', 'crash': 'Crash', 'conga': 'Conga',
        'bongo': 'Bongo', 'cowbell': 'Cowbell', 'clave': 'Clave', 'tambourine': 'Tambourine'}
OLDKIT = {'kit-init': 'Init Kit', 'long-boom': 'Long Boom', 'warehouse-four': 'Warehouse Four', 'steel-night': 'Steel Night', 'tape-haze': 'Tape Haze',
          'rapid-break': 'Rapid Break'}
HOME = {'in': 'Init', 'tr': 'Long Boom', 'hs': 'Warehouse Four', 'sn': 'Steel Night', 'th': 'Tape Haze', 'db': 'Rapid Break', 'sh': 'Stone Hall'}
PADS = ['kick', 'kick2', 'snare', 'snare2', 'clap', 'rim', 'hatClosed', 'shaker', 'hatOpen', 'tomLow', 'tomMid', 'tomHigh', 'cymbal', 'cymbal2', 'bell', 'perc2']


def opt(spec, home):
    """'in-kick-a' = a layered sound; 'old:boom@long-boom.kick' = an old drum type with that old kit pad's settings; '+n' / '-n' after = trimDb."""
    trim = 0.0
    m = re.match(r'^(.*?)([+-]\d+(\.\d+)?)?$', spec)
    spec, t = m.group(1), m.group(2)
    if t:
        trim = float(t)
    if spec.startswith('old:'):
        body = spec[4:]
        typ, _, src = body.partition('@')
        o = {'type': typ}
        if src:
            kit, _, pad = src.partition('.')
            o['from'] = kit
            o['fromPad'] = pad
            o['name'] = TYPE[typ] + ' (old ' + OLDKIT[kit] + ')'
        else:
            o['name'] = TYPE[typ] + ' (old sound)'
    else:
        n = re.sub(r' [ABCD](?= \(|$)', '', names[spec])
        pre = spec.split('-')[0]
        if HOME.get(pre) and HOME[pre] != home:
            n += ', from ' + HOME[pre]
        o = {'sound': spec, 'name': n}
    if trim:
        o['trimDb'] = trim
    return o


KITS = {
    'init': ('Init Kit 16', 'Init', {}, {
        'kick': ['in-kick-a', 'in-kick-b'],
        'kick2': ['old:kick@kit-init.kick', 'in-kick-c'],
        'snare': ['in-snare-a', 'in-snare-b'],
        'snare2': ['old:snare@kit-init.snare', 'in-snare-c'],
        'clap': ['in-clap-a', 'in-clap-b', 'in-clap-c'],
        'rim': ['in-rim-a', 'in-rim-b', 'in-rim-c'],
        'hatClosed': ['in-hatc-a', 'in-hatc-b', 'in-hatc-c'],
        'shaker': ['in-shaker-a', 'in-shaker-b', 'in-shaker-c'],
        'hatOpen': ['in-hato-a', 'in-hato-b', 'in-hato-c'],
        'tomLow': ['in-toml-a', 'in-toml-b', 'in-toml-c'],
        'tomMid': ['in-tomm-a', 'in-tomm-b', 'in-tomm-c'],
        'tomHigh': ['in-tomh-a', 'in-tomh-b', 'in-tomh-c'],
        'cymbal': ['in-crash-a', 'in-crash-b', 'old:cymbal@kit-init.cymbal'],
        'cymbal2': ['in-crash-c', 'old:ride'],
        'bell': ['in-bell-a', 'in-bell-b', 'in-bell-c'],
        'perc2': ['old:cowbell', 'old:clave', 'old:tambourine'],
    }),
    'trap': ('Long Boom 16', 'Long Boom', {'kick.selfCut': 1, 'kick.group': 2, 'kick.cuts': 2, 'kick2.selfCut': 1, 'kick2.group': 2, 'kick2.cuts': 2,
                                           'hatClosed.selfCut': 1, 'shaker.cuts': 1}, {
        'kick': ['tr-kick-a', 'tr-kick-b', 'tr-kick-c'],
        'kick2': ['tr-boom-a', 'old:boom@long-boom.kick', 'tr-boom-c'],
        'snare': ['tr-snare-a', 'tr-snare-b', 'tr-snare-c'],
        'snare2': ['old:snare@long-boom.snare', 'old:crack'],
        'clap': ['tr-clap-a', 'tr-clap-b', 'tr-clap-c'],
        'rim': ['tr-rim-a', 'tr-rim-b', 'old:snap@long-boom.rim'],
        'hatClosed': ['tr-hatc-a', 'tr-hatc-b', 'tr-hatc-c'],
        'shaker': ['tr-hat2-a', 'tr-hat2-b', 'tr-hat2-c'],
        'hatOpen': ['tr-hato-a', 'tr-hato-b', 'tr-hato-c'],
        'tomLow': ['tr-knock-a', 'tr-knock-b', 'tr-boom-b'],
        'tomMid': ['tr-knock-c', 'tr-perc-c', 'old:tomMid'],
        'tomHigh': ['tr-perc-a', 'tr-perc-b', 'old:tomHigh'],
        'cymbal': ['tr-crash-a', 'tr-crash-b', 'old:crash@long-boom.cymbal'],
        'cymbal2': ['tr-crash-c', 'old:ride'],
        'bell': ['tr-bell-a', 'tr-bell-b', 'tr-bell-c'],
        'perc2': ['old:cowbell@long-boom.bell', 'tr-rim-c', 'old:clave'],
    }),
    'house': ('Warehouse Four 16', 'Warehouse Four', {}, {
        'kick': ['hs-kick-a', 'hs-kick-b'],
        'kick2': ['old:punch@warehouse-four.kick', 'hs-kick-c'],
        'snare': ['hs-snare-a', 'hs-snare-b', 'hs-snare-c'],
        'snare2': ['old:snare@warehouse-four.snare', 'old:crack'],
        'clap': ['hs-clap-a', 'hs-clap-b', 'hs-clap-c'],
        'rim': ['hs-rim-a', 'hs-rim-b', 'old:rim@warehouse-four.rim'],
        'hatClosed': ['hs-hatc-a', 'hs-hatc-b', 'hs-hatc-c'],
        'shaker': ['hs-shaker-a', 'hs-shaker-b', 'hs-shaker-c'],
        'hatOpen': ['hs-hato-a', 'hs-hato-b', 'hs-hato-c'],
        'tomLow': ['hs-conga-lo-a', 'hs-conga-lo-b', 'hs-conga-lo-c'],
        'tomMid': ['hs-conga-hi-a', 'hs-conga-hi-b', 'hs-conga-hi-c'],
        'tomHigh': ['hs-tamb-a', 'hs-tamb-b', 'hs-tamb-c'],
        'cymbal': ['hs-crash-d', 'hs-ride-c', 'in-crash-a'],
        'cymbal2': ['hs-ride-a', 'hs-ride-b', 'old:ride@warehouse-four.cymbal'],
        'bell': ['hs-bell-a', 'hs-bell-b', 'hs-bell-c'],
        'perc2': ['old:clave@warehouse-four.tomHigh', 'hs-rim-c', 'old:bongo@warehouse-four.tomMid'],
    }),
    'techno': ('Steel Night 16', 'Steel Night', {}, {
        'kick': ['sn-kick-thud', 'sn-kick-rumble'],
        'kick2': ['old:punch@steel-night.kick', 'sn-kick-hard'],
        'snare': ['sn-snare-noise', 'sn-snare-crack'],
        'snare2': ['old:roomClap@steel-night.snare', 'sn-snare-drive'],
        'clap': ['sn-clap-dark', 'sn-clap-tight', 'sn-clap-wide'],
        'rim': ['sn-tick-noise', 'sn-tick-metal', 'old:rim@steel-night.rim'],
        'hatClosed': ['sn-hat-steel', 'sn-hat-tight', 'sn-hat-noise'],
        'shaker': ['sn-shat-noise', 'sn-shaker', 'old:hatClosed@steel-night.hatClosed'],
        'hatOpen': ['sn-ohat-steel', 'sn-ohat-short', 'sn-ohat-wash'],
        'tomLow': ['sn-tom-deep', 'sn-tom-sub', 'sn-tom-fm'],
        'tomMid': ['sn-blip-low', 'sn-blip-zap', 'sn-blip-fm'],
        'tomHigh': ['sn-ping-fm', 'sn-ping-glass', 'sn-ping-metal'],
        'cymbal': ['sn-crash-d', 'in-crash-b', 'old:crash'],
        'cymbal2': ['sn-ride-bell', 'sn-ride-dry', 'sn-ride-noise'],
        'bell': ['sn-clave-dark', 'sn-clave-high', 'sn-block'],
        'perc2': ['sn-shat-metal', 'sn-tick-wood', 'old:clave@steel-night.bell'],
    }),
    'lofi': ('Tape Haze 16', 'Tape Haze', {}, {
        'kick': ['th-kick-dusty', 'th-kick-bap'],
        'kick2': ['old:kick@tape-haze.kick', 'th-kick-round'],
        'snare': ['th-snare-dusty', 'th-snare-warm'],
        'snare2': ['old:snare@tape-haze.snare', 'th-snare-brush'],
        'clap': ['th-snap-finger', 'th-snap-clap', 'old:snap@tape-haze.clap'],
        'rim': ['th-rim-dark', 'th-rim-wood', 'th-rim-click'],
        'hatClosed': ['th-hat-dusty', 'th-hat-soft', 'th-hat-metal'],
        'shaker': ['th-shaker-dark', 'th-shaker-two', 'th-shaker-tamb'],
        'hatOpen': ['th-ohat-dusty', 'th-ohat-soft', 'th-ohat-metal'],
        'tomLow': ['th-conga-dark', 'th-conga-mute', 'th-conga-tumba'],
        'tomMid': ['th-bongo-dark', 'th-bongo-mute', 'th-bongo-high'],
        'tomHigh': ['th-tom-dark', 'th-tom-round', 'th-tom-drop'],
        'cymbal': ['th-ride-crash', 'old:crash'],
        'cymbal2': ['th-ride-dark', 'th-ride-bell', 'old:ride@tape-haze.cymbal'],
        'bell': ['th-bell-tine', 'th-bell-glass', 'th-bell-mallet'],
        'perc2': ['th-snap-tape', 'old:bongo@tape-haze.tomMid', 'old:tambourine'],
    }),
    'dnb': ('Rapid Break 16', 'Rapid Break', {'hatClosed.selfCut': 1}, {
        'kick': ['db-kick-a', 'db-kick-b'],
        'kick2': ['old:punch@rapid-break.kick', 'db-kick-c'],
        'snare': ['db-snare-a', 'db-snare-b'],
        'snare2': ['db-ghost-a', 'db-snare-c', 'old:snare@rapid-break.snare'],
        'clap': ['db-clap-a', 'db-clap-b', 'db-clap-c'],
        'rim': ['db-rim-a', 'db-rim-b', 'old:crack@rapid-break.rim'],
        'hatClosed': ['db-hatc-a', 'db-hatc-b', 'db-hatc-c'],
        'shaker': ['db-shaker-a', 'db-shaker-b', 'db-shaker-c'],
        'hatOpen': ['db-hato-a', 'db-hato-b', 'db-hato-c'],
        'tomLow': ['db-tom-a', 'db-tom-b', 'db-tom-c'],
        'tomMid': ['db-bongo-a', 'db-bongo-b', 'old:bongo'],
        'tomHigh': ['db-bongo-c', 'old:tomHigh'],
        'cymbal': ['db-crash-a', 'db-crash-b', 'old:crash@rapid-break.bell'],
        'cymbal2': ['db-ride-a', 'db-ride-b', 'db-ride-c'],
        'bell': ['db-rim-c', 'old:cowbell', 'old:clave'],
        'perc2': ['db-crash-c', 'db-ghost-b', 'db-ghost-c'],
    }),
    'cinematic': ('Stone Hall 16', 'Stone Hall', {'hatClosed.cuts': 0, 'hatOpen.group': 0}, {
        'kick': ['sh-boom-deep', 'sh-boom-sub'],
        'kick2': ['sh-boom-taiko', 'sh-subhit', 'old:boom'],
        'snare': ['sh-snare-huge', 'sh-snare-low'],
        'snare2': ['sh-snare-war', 'old:crack'],
        'clap': ['sh-clap-stack', 'sh-clap-stomp', 'sh-clap-wide'],
        'rim': ['sh-stick-wood', 'sh-stick-click', 'sh-stick-knock'],
        'hatClosed': ['sh-tick-soft', 'sh-tick-clock'],
        'shaker': ['sh-tick-shake', 'old:shaker'],
        'hatOpen': ['sh-drop-long', 'sh-drop-short', 'sh-drop-grit'],
        'tomLow': ['sh-drum-low', 'sh-drum-low-taiko', 'sh-drum-low-dark'],
        'tomMid': ['sh-drum-mid', 'sh-drum-mid-taiko', 'sh-drum-mid-dark'],
        'tomHigh': ['sh-drum-high', 'sh-drum-high-taiko', 'sh-drum-high-dark'],
        'cymbal': ['sh-crash-long', 'sh-crash-bright', 'old:crash'],
        'cymbal2': ['sh-crash-gong', 'old:ride'],
        'bell': ['sh-impact', 'sh-impact-thud', 'sh-frame'],
        'perc2': ['sh-impact-metal', 'sh-stomp'],
    }),
}

TRIMS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trims.json'))) if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trims.json')) else {}

for key, (name, home, params, pads) in KITS.items():
    assert list(pads.keys()) == PADS, key
    lines = []
    for p in PADS:
        seen = set()
        os_ = []
        for spec in pads[p]:
            t = TRIMS.get(key + '/' + p + '/' + spec)
            o = opt(spec + (('%+g' % t) if t else ''), home)
            ident = o.get('sound') or o.get('type')
            assert ident not in seen, (key, p, spec)
            assert o.get('type') != 'swell'
            seen.add(ident)
            os_.append(o)
        lines.append('    ' + json.dumps(p) + ': ' + json.dumps(os_, ensure_ascii=False))
    about = (name + ' (working name; names are settled at stage 3), item 149 stage 2: a fresh 16-pad kit for the audition sheet, made from sounds that exist '
             '(the layered sounds of the 7 kits below it, the old drum types, and new crashes of recipes-s3.json). Options A, B, C per pad; the first is the one the demo beat plays. '
             'An option is {sound, name} (a layered sound) or {type, from, fromPad, name} (an old drum type with the old kit pad\'s settings); trimDb is a level change in dB on the sheet.')
    out = '{\n  "about": ' + json.dumps(about) + ',\n  "params": ' + json.dumps(params) + ',\n  "pads": {\n' + ',\n'.join(lines) + '\n  }\n}\n'
    open(os.path.join(C, 'kit16-' + key + '.json'), 'w', encoding='utf-8', newline='\n').write(out)
    print('wrote', key)
