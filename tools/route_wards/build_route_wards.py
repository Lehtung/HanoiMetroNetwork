"""Build data/wards_tuyen.js (ward boundaries + labels + Hanoi city boundary taken from the 5 route
comparison HTML files) and re-assign each station's commune/ward using those boundaries.
Run from the repo root:  python3 /home/claude/gis/build_route_wards.py"""
import json, math, sys, glob
import numpy as np
sys.path.insert(0, 'tools'); sys.path.insert(0, '/home/claude/gis')
from vn2000 import vn2000_to_wgs84
HW = json.load(open('/home/claude/gis/html_wards.json', encoding='utf-8'))
H = json.load(open('/home/claude/gis/html_data.json', encoding='utf-8'))
T = json.load(open('/home/claude/gis/transforms_icp.json'))

def tf(lid, x, y):
    M, t = T[lid]['M'], T[lid]['t']; return (M[0][0]*x + M[0][1]*y + t[0], M[1][0]*x + M[1][1]*y + t[1])
def ll(x, y):
    lat, lon = vn2000_to_wgs84(x, y); return [round(lon, 6), round(lat, 6)]
import unicodedata
def key(n):  # name key ignoring diacritics / tone placement (Hoà = Hòa)
    return ''.join(c for c in unicodedata.normalize('NFD', n.upper()) if not unicodedata.combining(c)).replace('Đ', 'D')
def title(n):
    return ' '.join(w[:1].upper() + w[1:] for w in n.lower().split(' '))

# ---------- geometry helpers (VN-2000 metres) ----------
def contains(rings, x, y):
    c = False
    for r in rings:
        for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
def seg(px, py, a, b):
    dx, dy = b[0]-a[0], b[1]-a[1]; L = dx*dx + dy*dy
    t = 0 if L == 0 else max(0, min(1, ((px-a[0])*dx + (py-a[1])*dy) / L))
    return math.hypot(a[0] + t*dx - px, a[1] + t*dy - py)
def bdist(rings, x, y):
    return min(seg(x, y, a, b) for r in rings for a, b in zip(r, r[1:] + r[:1]))
def area(r):
    return 0.5 * abs(sum(a[0]*b[1] - b[0]*a[1] for a, b in zip(r, r[1:] + r[:1])))
def simplify(pts, tol):  # Douglas-Peucker on a closed ring
    if len(pts) < 5: return pts
    keep = [False]*len(pts); keep[0] = keep[-1] = True; st = [(0, len(pts)-1)]
    while st:
        i0, i1 = st.pop(); best, bi = -1, -1
        for i in range(i0+1, i1):
            d = seg(pts[i][0], pts[i][1], pts[i0], pts[i1])
            if d > best: best, bi = d, i
        if best > tol: keep[bi] = True; st += [(i0, bi), (bi, i1)]
    return [p for p, k in zip(pts, keep) if k]

# ---------- reference: the 126 official wards (WGS84) for codes and outside-Hanoi test ----------
REF = json.loads(open('data/wards.js', encoding='utf-8').read().split('=', 1)[1].rstrip().rstrip(';'))
REFN = {key(f['properties']['name']): f['properties'] for f in REF['features']}
def ref_contains(lon, lat):
    for f in REF['features']:
        for poly in f['geometry']['coordinates']:
            if contains([poly[0]], lon, lat) and not any(contains([h], lon, lat) for h in poly[1:]): return f['properties']
    return None

# ---------- ward layer ----------
W = {n: w['rings'] for n, w in HW['wards'].items()}
feats = []
for n, w in sorted(HW['wards'].items()):
    rings = [simplify([tuple(p) for p in r], 3) for r in w['rings']]
    ref = REFN.get(key(n), {})
    feats.append({'type': 'Feature',
                  'properties': {'kind': 'ward', 'name': title(n), 'code': ref.get('code', ''),
                                 'area_km2': round(sum(area(r) for r in w['rings']) / 1e6, 2),
                                 'lines': w['lines'], 'label': ll(*w['label']) if w['label'] else None},
                  'geometry': {'type': 'MultiPolygon', 'coordinates': [[[ll(*p) for p in r + r[:1]]] for r in rings]}})
# Hanoi city boundary drawn in the Line 1 and Line 8 dossiers
# L1: administrative boundary of Hanoi city; L8: 'khu vực TP Hà Nội' boundary (RGHN.dwg) - a different line
for lid, pts, lab in (('L1', H['L1']['bnd']['pts'], 'Ranh giới hành chính TP Hà Nội'), ('L8', H['L8']['hn'], 'Ranh giới khu vực TP Hà Nội (RGHN.dwg)')):
    feats.append({'type': 'Feature', 'properties': {'kind': 'city_boundary', 'name': lab, 'from': lid},
                  'geometry': {'type': 'LineString', 'coordinates': [ll(*tf(lid, x, y)) for x, y in pts]}})
src = ('Hồ sơ so sánh hướng tuyến (QH 1/2000 đã duyệt và PA điều chỉnh) Tuyến 1, 2, 8, 10, 14 — '
       'ranh giới xã, phường từ 01/7/2025 dọc tuyến, nắn về VN-2000 theo vị trí ga và ranh giới chuẩn (sai lệch trung vị ~10 m)')
WG = {'type': 'FeatureCollection', 'metadata': {'source': src}, 'features': feats}
txt = json.dumps(WG, ensure_ascii=False, separators=(',', ':'))
open('data/wards_tuyen.js', 'w', encoding='utf-8').write(
    '// Ranh gioi xa, phuong doc 5 tuyen - lay tu 5 file HTML so sanh huong tuyen (QH 1/2000 & PA dieu chinh)\n'
    'window.HANOI_WARDS_ROUTES = ' + txt + ';\n')
print('wards_tuyen.js', len(feats), 'features', round(len(txt) / 1e6, 2), 'MB')

# ---------- station wards ----------
G = json.load(open('data/metro.geojson', encoding='utf-8'))
rows = []
for f in G['features']:
    p = f['properties']
    if p['kind'] != 'station': continue
    x, y = p['x_vn2000'], p['y_vn2000']; lon, lat = f['geometry']['coordinates']
    for k in ('ward', 'ward_code', 'ward_border', 'ward_note', 'ward_src', 'ward_alt'): p.pop(k, None)
    inside = [n for n, r in W.items() if contains(r, x, y)]
    ref = ref_contains(lon, lat)
    if inside:
        n = inside[0]; p['ward'] = title(n); p['ward_code'] = REFN.get(key(n), {}).get('code', ''); p['ward_src'] = 'hs'
        near = sorted((bdist(r, x, y), m) for m, r in W.items() if m != n)
        if near and near[0][0] < 150: p['ward_border'] = f'{title(near[0][1])} ({near[0][0]:.0f} m)'
        if ref and key(ref['name']) != key(n): p['ward_alt'] = ref['name']
    elif ref:   # inside Hanoi but not covered by the dossier boundaries -> official dataset
        p['ward'] = ref['name']; p['ward_code'] = ref['code']; p['ward_src'] = 'ref'
    else:       # outside Hanoi city
        p['ward'] = 'Tỉnh Bắc Ninh' if p['line'] == 'L1' else 'Ngoài TP Hà Nội'
        p['ward_src'] = 'hs'; p['ward_note'] = 'ngoài ranh giới TP Hà Nội' + (' (theo hồ sơ Tuyến 1)' if p['line'] == 'L1' else '')
    rows.append((p['code'], p['ward'], p.get('ward_border', ''), p.get('ward_alt', ''), p['ward_src']))
G['metadata']['wardSource'] = src
json.dump(G, open('data/metro.geojson', 'w', encoding='utf-8'), ensure_ascii=False)
open('data/metro.js', 'w', encoding='utf-8').write('// Du lieu 5 tuyen DSDT (WGS84) - tao tu ban ve 03122026_TH_5_tuyen.dxf\nwindow.METRO_DATA = ' + json.dumps(G, ensure_ascii=False) + ';\n')
json.dump(rows, open('/home/claude/gis/station_wards_hs.json', 'w'), ensure_ascii=False)
from collections import Counter
print(Counter(r[4] for r in rows), 'outside Hanoi:', sum(1 for r in rows if r[1] in ('Tỉnh Bắc Ninh', 'Ngoài TP Hà Nội')),
      'near boundary:', sum(1 for r in rows if r[2]), 'differs from official set:', sum(1 for r in rows if r[3]))
for r in rows:
    if r[3] or r[4] == 'ref': print('  ', r)
