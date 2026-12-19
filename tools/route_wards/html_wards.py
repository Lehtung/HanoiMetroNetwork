"""Build ward boundaries + station ward names from the 5 route comparison HTML files.
Output: html_wards.json {wards:{NAME:{rings_vn:[...], label_vn:[x,y], lines:[...]}}, stations:{code:{...}}}"""
import json, bisect, math, sys
import numpy as np

# --- minimal geometry helpers (shapely is not installed) ---
def ring_area(r):
    a = np.asarray(r); return 0.5 * abs(np.dot(a[:-1, 0], a[1:, 1]) - np.dot(a[1:, 0], a[:-1, 1]) + a[-1, 0]*a[0, 1] - a[0, 0]*a[-1, 1])
def contains(rings, x, y):  # even-odd rule across all rings
    c = False
    for r in rings:
        a = np.asarray(r); xi, yi = a[:, 0], a[:, 1]; xj, yj = np.roll(xi, 1), np.roll(yi, 1)
        m = ((yi > y) != (yj > y)) & (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi)
        c ^= bool(np.count_nonzero(m) % 2)
    return c
def boundary_dist(rings, x, y):
    best = 1e18
    for r in rings:
        a = np.asarray(r); b = np.roll(a, -1, axis=0); d = b - a
        t = np.clip(((x - a[:, 0]) * d[:, 0] + (y - a[:, 1]) * d[:, 1]) / ((d ** 2).sum(1) + 1e-12), 0, 1)
        best = min(best, float(np.min(np.hypot(a[:, 0] + t * d[:, 0] - x, a[:, 1] + t * d[:, 1] - y))))
    return best
H = json.load(open('html_data.json', encoding='utf-8')); T = json.load(open('transforms_icp.json'))
G = json.load(open('/home/claude/hanoimetronetwork/data/metro.geojson', encoding='utf-8'))
ST = [f['properties'] for f in G['features'] if f['properties']['kind'] == 'station']

def tf(lid, x, y):
    M, t = T[lid]['M'], T[lid]['t']
    return (M[0][0]*x + M[0][1]*y + t[0], M[1][0]*x + M[1][1]*y + t[1])

def routes(D):
    if 'routes' in D: return {r['key']: r for r in D['routes']}
    return {k: v for k, v in D.items() if isinstance(v, dict) and 'pts' in v and 'st' in v}

def wseq(r):
    if 'wseq' in r and r['wseq']: return [(a, b, n) for a, b, n in r['wseq']]
    if 'seq' in r: return [(a, b, n) for n, a, b in r['seq']]
    return []

def ward_at(seq, s):
    for a, b, n in seq:
        if a - 1e-6 <= s <= b + 1e-6: return n
    return None

def alias(code):
    if code.startswith('S1A.'): return 'S1.' + code[4:] + ('' if code[-1].isalpha() else 'A')
    return code

def title(n):  # 'PHƯỜNG BA ĐÌNH' -> 'Phường Ba Đình'
    w = n.lower().split(' '); return ' '.join(x[:1].upper() + x[1:] if x != '-' else x for x in w)

# ---- ward polygons (merge same ward appearing in several files: keep the largest polygon version)
wards = {}
for lid, D in H.items():
    P = D['polys'] if 'polys' in D else D['wards']['polys']
    NP = D.get('npos', {})
    for name, polys in P.items():
        rings = [[tf(lid, x, y) for x, y in ring] for ring in polys]
        geom = [r for r in rings if len(r) >= 3]
        lab = tf(lid, *NP[name]) if name in NP else None
        prev = wards.get(name)
        entry = {'geom': geom, 'label': lab, 'lines': {lid}, 'nv': sum(len(r) for r in rings)}
        if prev:
            entry['lines'] |= prev['lines']
            if sum(map(ring_area, prev['geom'])) >= sum(map(ring_area, geom)): entry['geom'], entry['label'], entry['nv'] = prev['geom'], prev['label'] or lab, prev['nv']
        wards[name] = entry
print('wards:', len(wards))

# ---- per-line route data in VN2000 (for chainage)
R = {}
for lid, D in H.items():
    for key, r in routes(D).items():
        if not wseq(r): continue
        st = {}
        for s in r['st']:
            if isinstance(s, dict): st[alias(s['n'])] = s['s']
            else: st[alias(s[0])] = s[1]
        R[(lid, key)] = {'seq': wseq(r), 'st': st, 'label': r.get('label') or ('PA điều chỉnh' if key == 'new' else 'QH 1/2000 đã duyệt')}

stations = {}; diff = []
for p in ST:
    code, lid = p['code'], p['line']; X, Y = p['x_vn2000'], p['y_vn2000']
    # 1) point-in-polygon against the HTML ward boundaries
    inside = [n for n, w in wards.items() if contains(w['geom'], X, Y)]
    near = sorted((boundary_dist(w['geom'], X, Y), n) for n, w in wards.items())
    ward = inside[0] if inside else near[0][1]
    border = [(round(d), n) for d, n in near if n != ward and d < 150]
    # 2) ward along the alignment by chainage (as the route dossier lists it)
    byseq = {}
    for key in ('new', 'old'):
        if (lid, key) in R and code in R[(lid, key)]['st']:
            byseq[key] = ward_at(R[(lid, key)]['seq'], R[(lid, key)]['st'][code])
    stations[code] = {'ward': title(ward) if ward else None, 'inside': bool(inside),
                      'border': [f'{title(n)} ({d} m)' for d, n in border],
                      'seq_new': title(byseq['new']) if byseq.get('new') else None,
                      'seq_old': title(byseq['old']) if byseq.get('old') else None,
                      'prev': p.get('ward')}
    if p.get('ward') and ward and p['ward'].upper() != ward: diff.append((code, p['ward'], title(ward), border[:1]))
print('stations:', len(stations), 'outside all html polygons:', sum(1 for s in stations.values() if not s['inside']))
print('differs from previous assignment:', len(diff))
for d in diff: print('  ', d)
dseq = [(c, s['ward'], s['seq_new'] or s['seq_old']) for c, s in stations.items() if (s['seq_new'] or s['seq_old']) and (s['seq_new'] or s['seq_old']) != s['ward']]
print('polygon vs chainage-table disagreement:', len(dseq))
for d in dseq: print('  ', d, stations[d[0]]['border'][:1])
json.dump({'wards': {n: {'rings': [[[round(x, 1), round(y, 1)] for x, y in r] for r in w['geom']], 'label': w['label'], 'lines': sorted(w['lines'])} for n, w in wards.items()},
           'stations': stations}, open('html_wards.json', 'w'), ensure_ascii=False)
