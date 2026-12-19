"""Georeference the local coordinates of the 5 HTML comparison maps by fitting an affine transform
from station positions (local, interpolated along the route by chainage) to the map's VN-2000 stations."""
import json, math, bisect
import numpy as np
H = json.load(open('html_data.json', encoding='utf-8'))
G = json.load(open('/home/claude/hanoimetronetwork/data/metro.geojson', encoding='utf-8'))
VN = {f['properties']['code']: (f['properties']['x_vn2000'], f['properties']['y_vn2000']) for f in G['features'] if f['properties']['kind'] == 'station'}

def routes(D):
    if 'routes' in D: return {r['key']: r for r in D['routes']}
    return {k: v for k, v in D.items() if isinstance(v, dict) and 'pts' in v and 'st' in v}

def at_chain(pts, s):
    ch = [p[2] for p in pts]; i = max(1, min(len(pts) - 1, bisect.bisect_left(ch, s)))
    a, b = pts[i - 1], pts[i]; t = 0 if b[2] == a[2] else (s - a[2]) / (b[2] - a[2])
    return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))

def local_stations(r):
    out = {}
    for s in r['st']:
        if isinstance(s, dict): out[s['n']] = (s['x'], s['y'], s['s'])
        else:
            x, y = at_chain(r['pts'], s[1]); out[s[0]] = (x, y, s[1])
    return out

def alias(code):
    # S1A.17 (html, old QH) <-> S1.17A (DXF)
    if code.startswith('S1A.'): return 'S1.' + code[4:] + ('' if code[-1].isalpha() else 'A')
    return code

def fit(pairs):
    A = []; bx = []; by = []
    for (lx, ly), (X, Y) in pairs: A.append([lx, ly, 1]); bx.append(X); by.append(Y)
    A = np.array(A); px = np.linalg.lstsq(A, np.array(bx), rcond=None)[0]; py = np.linalg.lstsq(A, np.array(by), rcond=None)[0]
    return px, py
def apply(T, x, y): px, py = T; return (px[0]*x + px[1]*y + px[2], py[0]*x + py[1]*y + py[2])

result = {}
for lid, D in H.items():
    R = routes(D); pairs = []
    for key in ('new', 'old'):
        if key not in R: continue
        for code, (x, y, s) in local_stations(R[key]).items():
            c = alias(code)
            if c in VN: pairs.append(((x, y), VN[c], key, code))
    # robust: fit, drop pairs with residual > 3x median, refit
    T = fit([(p[0], p[1]) for p in pairs])
    for it in range(3):
        res = [math.dist(apply(T, *p[0]), p[1]) for p in pairs]
        med = sorted(res)[len(res)//2]
        keep = [p for p, r in zip(pairs, res) if r <= max(3 * med, 60)]
        T = fit([(p[0], p[1]) for p in keep])
    res = [math.dist(apply(T, *p[0]), p[1]) for p in keep]
    sx = math.hypot(T[0][0], T[1][0]); sy = math.hypot(T[0][1], T[1][1]); rot = math.degrees(math.atan2(T[1][0], T[0][0]))
    print(f'{lid}: {len(keep)}/{len(pairs)} pairs  scale {sx:.4f},{sy:.4f} rot {rot:.2f}°  residual median {sorted(res)[len(res)//2]:.0f} m  max {max(res):.0f} m')
    dropped = [p[3] for p in pairs if p not in keep]
    if dropped: print('   dropped:', dropped)
    result[lid] = {'px': list(T[0]), 'py': list(T[1])}
json.dump(result, open('transforms.json', 'w'))
