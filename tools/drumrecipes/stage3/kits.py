"""Item 149 stage 3: the 7 fresh 16-pad kits of the audition sheet become game kits.

Run once from the project folder (python tools/drumrecipes/stage3/kits.py). It was run on
2026-12-13; kept so the step can be read and repeated. It:

  1. wires the 2 new crashes of data/drumCandidates/recipes-s3.json as layered drum types,
     APPENDED at the end of data/drumRecipes/index.json (night-shift.json, cold-engine.json,
     gainDb 0: the sheet plays them as written), so no drum type number moves;
  2. renames the families (the Drum list captions) of the 7 wired kit files to the fresh kits'
     names (the "2" kits leave the list);
  3. writes the 7 fresh kits into data/presets.json (appended after the old ones), each pad on its
     option A with the level and settings the sheet plays it with (tools/drumaudition/player.js
     optionParams), the 19 old kits get "shelf": "old" (names that clash get " (classic)"), and
     the seven "2" kits move to archive/item145-layered-kits/kits.json.

Level rule (why the game's numbers differ from the sheet's for layered sounds): the sheet plays a
wired layered sound as written and puts its kit file's level match (gainDb) on the pad's Level;
the game's drum type already has that gainDb in its recipe (dataLoader.js addDrumKits). So in the
game a layered option's Level is 0.8 x its trim, and the sound is the same.

Renamed after the run (Jon, 2026-12-13): the fresh kits are named by style, with ids allround-16,
trap-16, house-16, techno-16, lofi-16, dnb-16, cinematic-16; the crash files are house-crash.json and
techno-crash.json; no old kit gets " (classic)". The tables below are as the script ran; the data
files hold the final names.
"""
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
P = lambda *a: os.path.join(ROOT, *a)

PAD_LEVEL = 0.8
KIT_VOLUME = 0.75
NOT_COPIED = ['type', 'pan', 'group', 'cuts', 'selfCut']

# sheet kit file, game id, game name, style, the "2" kit it replaces, its wired recipe file
FRESH = [
    ('kit16-init.json', 'init-16', 'Init Kit', 'All-round', 'init-2', 'init.json'),
    ('kit16-trap.json', 'long-boom-16', 'Long Boom', 'Trap', 'long-boom-2', 'long-boom.json'),
    ('kit16-house.json', 'night-shift', 'Night Shift', 'House', 'warehouse-four-2', 'warehouse-four.json'),
    ('kit16-techno.json', 'cold-engine', 'Cold Engine', 'Techno', 'steel-night-2', 'steel-night.json'),
    ('kit16-lofi.json', 'soft-static', 'Soft Static', 'Lo-fi', 'tape-haze-2', 'tape-haze.json'),
    ('kit16-dnb.json', 'rapid-break-16', 'Rapid Break', 'Drum and bass', 'rapid-break-2', 'rapid-break.json'),
    ('kit16-cinematic.json', 'stone-hall-16', 'Stone Hall', 'Cinematic', 'stone-hall', 'stone-hall.json'),
]
# the new crashes: sound id -> (recipe file, kit id, kit name, style)
CRASHES = [
    ('hs-crash-d', 'night-shift.json', 'night-shift', 'Night Shift', 'House'),
    ('sn-crash-d', 'cold-engine.json', 'cold-engine', 'Cold Engine', 'Techno'),
]
TWO_KITS = [f[4] for f in FRESH]


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def dump_line(obj):
    return json.dumps(obj, ensure_ascii=False)


def main():
    rec_index_path = P('data', 'drumRecipes', 'index.json')
    rec_index = load(rec_index_path)
    if 'night-shift.json' in rec_index['files']:
        sys.exit('already run: data/drumRecipes/index.json names night-shift.json')

    # ---- 1. the new crashes, appended
    s3 = {s['id']: s for s in load(P('data', 'drumCandidates', 'recipes-s3.json'))['sounds']}
    for sid, fname, kid, kname, style in CRASHES:
        s = s3[sid]
        out = {
            'about': kname + ' (' + style + '), item 149 stage 3: the new crash of data/drumCandidates/recipes-s3.json that the fresh kit ' + kname
                     + ' starts on (Jon OK\'d it on the audition sheet, round 6). Its own file, appended at the end of index.json so no drum type number moves. '
                     + 'gainDb 0: the sheet plays it as written, and so does the game. Its family caption is the kit\'s name (dataLoader.js puts it with the other ' + kname + ' sounds).',
            'kit': {'id': kid, 'name': kname, 'style': style},
            'gainDb': 0,
            'sounds': [{'id': s['id'], 'name': s['name'], 'for': s['for'], 'rev': s['rev'], 'recipe': s['recipe']}],
        }
        with open(P('data', 'drumRecipes', fname), 'w', encoding='utf-8', newline='\n') as f:
            f.write('{\n  "about": ' + dump_line(out['about']) + ',\n  "kit": ' + dump_line(out['kit']) + ',\n  "gainDb": 0,\n  "sounds": [\n    '
                    + dump_line(out['sounds'][0]) + '\n  ]\n}\n')
        rec_index['files'].append(fname)
    rec_index['about'].append('Item 149 stage 3: night-shift.json and cold-engine.json hold the 2 new crashes of the fresh kits (types 278 and 279). '
                              'The families of the first 7 files are named after the fresh kits that start on their sounds (the "2" kits of item 145 left the list; archive/item145-layered-kits/).')
    with open(rec_index_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(json.dumps(rec_index, indent=2, ensure_ascii=False) + '\n')

    # ---- 2. family captions of the wired files (text edit of their "kit" line only)
    for sheet, gid, gname, style, two, wired in FRESH:
        path = P('data', 'drumRecipes', wired)
        text = open(path, encoding='utf-8').read()
        old = load(path)['kit']
        old_line = '"kit": ' + dump_line(old)
        if old_line not in text:
            sys.exit('kit line not found in ' + wired)
        text = text.replace(old_line, '"kit": ' + dump_line({'id': gid, 'name': gname, 'style': style}), 1)
        open(path, 'w', encoding='utf-8', newline='\n').write(text)

    # ---- 3. the kits
    dp = load(P('data', 'drumParams.json'))
    types = [t['id'] for t in dp['padTypes']] + [t['id'] for t in dp['types']]
    for f in rec_index['files']:
        types += [s['id'] for s in load(P('data', 'drumRecipes', f))['sounds']]
    pad_ids = [p['id'] for p in dp['pads']]
    plays = {p['id']: p.get('plays', p['id']) for p in dp['pads']}

    pr_path = P('data', 'presets.json')
    lines = open(pr_path, encoding='utf-8').read().split('\n')
    start = lines.index('  "drums": [') + 1
    end = start
    while lines[end].startswith('    {'):
        end += 1
    kits = [json.loads(l.rstrip(',')) for l in lines[start:end]]
    by_id = {k['id']: k for k in kits}

    fresh_kits = []
    for sheet, gid, gname, style, two, wired in FRESH:
        f = load(P('data', 'drumCandidates', sheet))
        params = dict(f.get('params', {}))
        for pad in pad_ids:
            opt = f['pads'][pad][0]
            out = {}
            level = PAD_LEVEL
            if 'type' in opt:
                tid = opt['type']
                frm = by_id.get(opt.get('from', '')) if opt.get('from') else None
                if opt.get('from') and not frm:
                    sys.exit('no old kit ' + opt['from'])
                fp = frm['params'] if frm else {}
                src = opt.get('fromPad') or pad
                if frm:
                    t = fp.get(src + '.type', types.index(plays.get(src, src)) if plays.get(src, src) in types else -1)
                    if t != types.index(tid):
                        sys.exit(gname + '/' + pad + ': ' + opt['from'] + ' does not play ' + tid + ' on ' + src)
                for k, v in fp.items():
                    if k.startswith(src + '.') and k[len(src) + 1:] not in NOT_COPIED:
                        out[k[len(src) + 1:]] = v
                if isinstance(out.get('level'), (int, float)):
                    level = out['level']
                level *= fp.get('kit.volume', KIT_VOLUME) / KIT_VOLUME
                if fp.get('kit.tune', 0) != 0:
                    out['tune'] = out.get('tune', 0) + fp['kit.tune']
                if fp.get('kit.decay', 1) != 1:
                    out['decay'] = round(out.get('decay', 1) * fp['kit.decay'] * 1000) / 1000
                type_index = types.index(tid)
            else:
                type_index = types.index(opt['sound'])
            level *= 10 ** (opt.get('trimDb', 0) / 20)
            if level > 1:
                sys.exit(gname + '/' + pad + ': level over 1')
            out['level'] = round(min(1, level) * 1000) / 1000
            for k, v in out.items():
                params[pad + '.' + k] = v
            params[pad + '.type'] = type_index
        fresh_kits.append({'id': gid, 'name': gname, 'kind': 'drums', 'tag': 'drums', 'style': style, 'was': [two], 'params': params})

    archived = [k for k in kits if k['id'] in TWO_KITS]
    if len(archived) != 7:
        sys.exit('expected 7 "2" kits, found ' + str(len(archived)))
    fresh_names = {k['name'] for k in fresh_kits}
    old = []
    for k in kits:
        if k['id'] in TWO_KITS:
            continue
        k = dict(k)
        if k['name'] in fresh_names:
            k['name'] = k['name'] + ' (classic)'
        # "shelf" right after "tag", the rest as it was
        nk = {}
        for key, v in k.items():
            nk[key] = v
            if key == 'tag':
                nk['shelf'] = 'old'
        old.append(nk)
    new_lines = [('    ' + dump_line(k)) for k in old + fresh_kits]
    new_lines = [l + ',' for l in new_lines[:-1]] + [new_lines[-1]]
    if lines[end - 1].endswith(','):
        new_lines[-1] += ','
    lines[start:end] = new_lines
    open(pr_path, 'w', encoding='utf-8', newline='\n').write('\n'.join(lines))

    os.makedirs(P('archive', 'item145-layered-kits'), exist_ok=True)
    arch = {
        'about': 'Item 149 stage 3 (2026-12-13): the seven kits of item 145 (Init Kit 2 ... Stone Hall), never published, moved out of data/presets.json when the fresh 16-pad kits came in. '
                 'Their drum types stay in the game (data/drumRecipes/). A song saved on one still opens and plays (its pads hold type numbers); '
                 'its kit id falls back to the fresh kit that names it in "was" (data/presets.json).',
        'drums': archived,
    }
    with open(P('archive', 'item145-layered-kits', 'kits.json'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('{\n  "about": ' + dump_line(arch['about']) + ',\n  "drums": [\n' + ',\n'.join('    ' + dump_line(k) for k in archived) + '\n  ]\n}\n')
    for k in fresh_kits:
        print(k['id'], k['name'], json.dumps(k['params']))


if __name__ == '__main__':
    main()
