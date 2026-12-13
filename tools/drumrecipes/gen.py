# Builds data/drumRecipes/ from data/drumCandidates/ (item 145 wiring). usage: python gen.py <repo> [gains.json]
import json, os, sys
R = sys.argv[1]
gains = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
C = os.path.join(R, 'data', 'drumCandidates')
OUT = os.path.join(R, 'data', 'drumRecipes')
os.makedirs(OUT, exist_ok=True)
idx = json.load(open(os.path.join(C, 'index.json'), encoding='utf-8'))
rec = {}
for f in idx['recipes']:
    for s in json.load(open(os.path.join(C, f), encoding='utf-8'))['sounds']:
        rec[s['id']] = s
dp = json.load(open(os.path.join(R, 'data', 'drumParams.json'), encoding='utf-8'))
# Item 149: the 12 pads the kit files were made for (padTypes, in their old order); the game's pads grew to 16.
pads = [p['id'] for p in dp.get('padTypes', dp['pads'])]
NAMES = {'init': 'Init Kit 2', 'long-boom': 'Long Boom 2', 'warehouse-four': 'Warehouse Four 2', 'steel-night': 'Steel Night 2',
         'tape-haze': 'Tape Haze 2', 'rapid-break': 'Rapid Break 2', 'stone-hall': 'Stone Hall'}
IDS = {'init': 'init-2', 'long-boom': 'long-boom-2', 'warehouse-four': 'warehouse-four-2', 'steel-night': 'steel-night-2',
       'tape-haze': 'tape-haze-2', 'rapid-break': 'rapid-break-2', 'stone-hall': 'stone-hall'}
base = len(pads) + len(dp['types'])
files = []
presets = []
at = base
for k in idx['kits']:
    kf = json.load(open(os.path.join(C, k['file']), encoding='utf-8'))
    fname = k['id'] + '.json'
    files.append(fname)
    sounds = []
    params = dict(kf.get('params') or {})
    for p in pads:
        opts = kf['pads'][p]
        for i, o in enumerate(opts):
            s = rec[o['sound']]
            sounds.append({'id': s['id'], 'name': o.get('name') or s['name'], 'for': p, 'rev': s.get('rev', 1), 'recipe': s['recipe']})
            if i == 0:
                params[p + '.type'] = at
            at += 1
    g = round(float(gains.get(k['id'], 0)), 1)
    doc = {'about': NAMES[k['id']] + ' (' + k['style'] + '): the kept sounds of item 145 (Jon marked them on the audition page, round ' + str(idx['round']) + '), copied from data/drumCandidates/' + k['file'] + ' and its recipe files. Three options per pad, in pad order; the first is the one the kit starts on.',
           'kit': {'id': IDS[k['id']], 'name': NAMES[k['id']], 'style': k['style']},
           'gainDb': g, 'sounds': sounds}
    with open(os.path.join(OUT, fname), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('{\n  "about": ' + json.dumps(doc['about']) + ',\n  "kit": ' + json.dumps(doc['kit']) + ',\n  "gainDb": ' + json.dumps(g) + ',\n  "sounds": [\n')
        fh.write(',\n'.join('    ' + json.dumps(s, ensure_ascii=False) for s in sounds))
        fh.write('\n  ]\n}\n')
    presets.append({'id': IDS[k['id']], 'name': NAMES[k['id']], 'kind': 'drums', 'tag': 'drums', 'params': params})
index = {'about': [
    'Item 145: the game\'s layered drum sounds (the new kits), one file per kit. dataLoader.js reads the files in this order and adds every sound as one more drum type after the types of data/drumParams.json, in file order then sound order: a pad\'s Drum value is a number in that list, so files and sounds may only be ADDED at the end, never moved or taken out (old songs store the number).',
    'A file: { about, kit: {id, name, style}, gainDb, sounds: [ {id, name, for, rev, recipe} ] }. kit names the kit in data/presets.json that starts on these sounds, and its family caption in the Drum list. gainDb is added to every recipe\'s own gainDb (the level match against the old kits). recipe: the layered recipe (ARCHITECTURE.md, Added for item 145).',
    'Made from data/drumCandidates/ (the audition page\'s folder) by the wiring step; the audition page still reads its own folder.'],
    'files': files}
with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8', newline='\n') as fh:
    json.dump(index, fh, indent=2)
    fh.write('\n')
json.dump(presets, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'presets-new.json'), 'w'), indent=1)
print('types', base, '..', at - 1)
