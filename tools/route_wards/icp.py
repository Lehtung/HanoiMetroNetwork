"""Refine HTML local->VN2000 transform with ICP on ward boundary vertices against the reference ward dataset."""
import json, glob, math, sys
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, '/home/claude/hanoimetronetwork/tools')
from vn2000 import vn2000_to_wgs84
H = json.load(open('html_data.json', encoding='utf-8')); T0 = json.load(open('transforms.json'))
# WGS84 -> VN2000 via a quadratic fit on a grid of exact forward transforms (Hanoi area)
gx, gy = np.meshgrid(np.linspace(540000, 640000, 41), np.linspace(2290000, 2370000, 33))
gx, gy = gx.ravel(), gy.ravel()
ll = np.array([vn2000_to_wgs84(x, y) for x, y in zip(gx, gy)])   # lat, lon
lat, lon = ll[:, 0], ll[:, 1]
def feats(a, b): return np.column_stack([np.ones_like(a), a, b, a*a, a*b, b*b, a**3, a*a*b, a*b*b, b**3])
la0, lo0 = lat.mean(), lon.mean()
F = feats(lon - lo0, lat - la0)
cx = np.linalg.lstsq(F, gx, rcond=None)[0]; cy = np.linalg.lstsq(F, gy, rcond=None)[0]
def to_vn(lon_, lat_):
    f = feats(np.asarray(lon_) - lo0, np.asarray(lat_) - la0); return f @ cx, f @ cy
ex, ey = to_vn(lon, lat); print('inverse fit max error (m):', round(float(np.max(np.hypot(ex - gx, ey - gy))), 3))
# reference ward boundary vertices (VN2000), by name
REF = {}
for f in glob.glob('/home/claude/gis/vpd/json/geojson/01_ha_noi/wards/*.geojson'):
    ft = json.load(open(f))['features'][0]; g = ft['geometry']
    polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
    pts = np.array([c for p in polys for r in p for c in r])
    x, y = to_vn(pts[:, 0], pts[:, 1]); REF[ft['properties']['fullName'].upper()] = np.column_stack([x, y])
allref = np.vstack(list(REF.values())); tree = cKDTree(allref)

def html_polys(D):
    if 'polys' in D: return D['polys']
    if 'wards' in D: return D['wards']['polys']
    return {}
out = {}
for lid, D in H.items():
    P = html_polys(D)
    loc = np.array([c for name, polys in P.items() for poly in polys for ring in (poly if isinstance(poly[0][0], list) else [poly]) for c in ring])
    px, py = np.array(T0[lid]['px']), np.array(T0[lid]['py'])
    A = np.array([[px[0], px[1]], [py[0], py[1]]]); t = np.array([px[2], py[2]])
    # Start from translation-only model: rotation/scale from station fit are noisy -> use identity + station translation
    M = np.eye(2); tt = np.array([np.median((A @ loc.T).T[:, 0] + t[0] - loc[:, 0]), np.median((A @ loc.T).T[:, 1] + t[1] - loc[:, 1])])
    for it in range(40):
        cur = loc @ M.T + tt
        d, idx = tree.query(cur); thr = max(np.percentile(d, 60), 2.0)
        m = d <= thr
        # least-squares similarity (Umeyama) on matched pairs
        src, dst = loc[m], allref[idx[m]]
        mu_s, mu_d = src.mean(0), dst.mean(0); S = (dst - mu_d).T @ (src - mu_s) / len(src)
        U, Sg, Vt = np.linalg.svd(S); Dm = np.eye(2); Dm[1, 1] = np.sign(np.linalg.det(U @ Vt))
        R = U @ Dm @ Vt; var = ((src - mu_s) ** 2).sum() / len(src); s = (Sg * np.diag(Dm)).sum() / var
        M = s * R; tt = mu_d - mu_s @ M.T
    d, _ = tree.query(loc @ M.T + tt)
    rot = math.degrees(math.atan2(M[1, 0], M[0, 0])); sc = math.hypot(M[0, 0], M[1, 0])
    print(f'{lid}: scale {sc:.5f} rot {rot:.3f}° shift ({tt[0]:.1f}, {tt[1]:.1f})  boundary distance median {np.median(d):.1f} m, 90% {np.percentile(d,90):.1f} m')
    out[lid] = {'M': M.tolist(), 't': tt.tolist()}
json.dump(out, open('transforms_icp.json', 'w'))
