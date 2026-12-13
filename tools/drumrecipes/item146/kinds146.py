"""Item 146: derive a kind for every drum type once (from its name, then its pad role), print them,
and with --write add the "kind" field to data/drumParams.json (padTypes, types) and to every sound of
data/drumRecipes/*.json by text insertion (the files' layout stays as it is). HAND holds the hand fixes."""
import json, re, sys, os

ROOT = sys.argv[1]
WRITE = '--write' in sys.argv
KINDS = [k['id'] for k in json.load(open(os.path.join(ROOT, 'data/sounds.json'), encoding='utf-8'))['kinds']]

# Name rules: the first word(s) of the name, before the option letter.
NAME_RULES = [
    (r'^(kick|boom|high boom|knock|long boom|punch kick)\b', 'kicks'),
    (r'^(snare|ghost)\b', 'snares'),
    (r'^(clap|snap|room clap|finger snap)\b', 'claps'),
    (r'^(rim|stick|tick|clave)\b', 'rims'),
    (r'^(closed hat|hat 2|shaker hat|dusty hat)\b', 'hats-closed'),
    (r'^open hat\b', 'hats-open'),
    (r'^(low|mid|high) (tom|drum)\b', 'toms'),
    (r'^crash\b', 'crashes'),
    (r'^cymbal\b', 'crashes'),
    (r'^ride\b', 'rides'),
    (r'^(bell|cowbell|triangle|ping)\b', 'bells'),
    (r'^(conga|bongo|timbale|tambourine|shaker|perc|blip|frame drum)\b', 'perc'),
    (r'^(impact|sub drop|stomp|sub hit|swell)\b', 'fx'),
]
# The pad role ("for", or an old type's id) when no name rule fits.
ROLE = {'kick': 'kicks', 'snare': 'snares', 'clap': 'claps', 'rim': 'rims', 'hatClosed': 'hats-closed',
        'hatOpen': 'hats-open', 'tomLow': 'toms', 'tomMid': 'toms', 'tomHigh': 'toms', 'cymbal': 'crashes',
        'bell': 'bells', 'shaker': 'perc'}
# Hand fixes after reading the derived list (id -> kind).
HAND = {
    'crack': 'snares',          # the old "Crack" (Snare 2 of the default kit): a snare, not a rim
    'sh-tick-shake': 'perc',    # Cinematic "Tick C (shaker)": a shaker, not a click
    'sn-shaker': 'perc',        # Techno "Shaker hat B (shaker)": a shaker
}


def derive(tid, name, role):
    if tid in HAND:
        return HAND[tid], 'hand'
    low = name.lower()
    for pat, kind in NAME_RULES:
        if re.match(pat, low):
            return kind, 'name'
    if role in ROLE:
        return ROLE[role], 'role'
    return None, 'none'


dp_path = os.path.join(ROOT, 'data/drumParams.json')
dp = json.load(open(dp_path, encoding='utf-8'))
rows = []
for t in dp['padTypes']:
    rows.append(('drumParams', t['id'], t['name'], t['id']) + derive(t['id'], t['name'], t['id']))
for t in dp['types']:
    rows.append(('drumParams', t['id'], t['name'], t.get('icon', '')) + derive(t['id'], t['name'], t.get('icon', '')))
idx = json.load(open(os.path.join(ROOT, 'data/drumRecipes/index.json'), encoding='utf-8'))
files = {}
for f in idx['files']:
    d = json.load(open(os.path.join(ROOT, 'data/drumRecipes', f), encoding='utf-8'))
    files[f] = d
    for s in d['sounds']:
        rows.append((f, s['id'], s['name'], s.get('for', '')) + derive(s['id'], s['name'], s.get('for', '')))

how = {}
for r in rows:
    how[r[5]] = how.get(r[5], 0) + 1
    print('%-22s %-20s %-32s %-10s %-12s %s' % r)
print('total', len(rows), how)
missing = [r for r in rows if r[4] not in KINDS]
print('missing kind:', missing)
per = {}
for r in rows:
    per[r[4]] = per.get(r[4], 0) + 1
print('per kind:', per)

if WRITE and not missing:
    kind_of = {r[1]: r[4] for r in rows}
    # drumParams.json: one entry per line, add , "kind": "..." before the closing brace.
    text = open(dp_path, encoding='utf-8').read()
    out = []
    section = None
    for line in text.split('\n'):
        m = re.match(r'\s*"(\w+)": \[', line)
        if m: section = m.group(1)
        if section in ('padTypes', 'types'):
            mm = re.match(r'^(\s*\{"id": "([^"]+)".*?)\}(,?)$', line)
            if mm and '"kind"' not in line:
                line = mm.group(1) + ', "kind": "' + kind_of[mm.group(2)] + '"}' + mm.group(3)
        if line.strip() in ('],', ']'): section = None
        out.append(line)
    open(dp_path, 'w', encoding='utf-8', newline='\n').write('\n'.join(out))
    for f in files:
        p = os.path.join(ROOT, 'data/drumRecipes', f)
        text = open(p, encoding='utf-8').read()
        lines = []
        for line in text.split('\n'):
            mm = re.match(r'^(\s*\{"id": "([^"]+)", "name": "[^"]*", "for": "[^"]*", )(.*)$', line)
            if mm and not mm.group(3).startswith('"kind"'):
                line = mm.group(1) + '"kind": "' + kind_of[mm.group(2)] + '", ' + mm.group(3)
            lines.append(line)
        open(p, 'w', encoding='utf-8', newline='\n').write('\n'.join(lines))
    print('written')
