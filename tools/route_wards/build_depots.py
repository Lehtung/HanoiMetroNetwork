"""Depots from the 5 route-comparison HTML files -> GeoJSON features (WGS84) added to the base map file.
r: 'b' = in both plans, 'o' = QH 1/2000 đã duyệt only, 'n' = PA điều chỉnh only (L14 has no flag: 'n')."""
import json, math, sys
sys.path.insert(0, '/home/claude/hanoimetronetwork/tools')
from vn2000 import vn2000_to_wgs84
H = json.load(open('/home/claude/gis/html_data.json', encoding='utf-8'))
T = json.load(open('/home/claude/gis/transforms_icp.json'))
def tf(lid, x, y):
    M, t = T[lid]['M'], T[lid]['t']; return (M[0][0]*x + M[0][1]*y + t[0], M[1][0]*x + M[1][1]*y + t[1])
def ll(lid, p):
    lat, lon = vn2000_to_wgs84(*tf(lid, p[0], p[1])); return [round(lon, 7), round(lat, 7)]
def area_m2(lid, ring):
    pts = [tf(lid, *p) for p in ring]
    return 0.5 * abs(sum(a[0]*b[1] - b[0]*a[1] for a, b in zip(pts, pts[1:] + pts[:1])))
STATUS = {'b': 'Có trong QH 1/2000 đã duyệt và PA điều chỉnh', 'o': 'Chỉ có trong QH 1/2000 đã duyệt', 'n': 'Theo PA điều chỉnh / đề xuất'}
feats = []
for lid, D in H.items():
    for d in D.get('depots', []):
        r = d.get('r', 'n'); name = d.get('name', '').strip()
        base = {'line': lid, 'plan': r, 'plan_text': STATUS[r]}
        ring = d.get('poly') or d.get('ring')
        if ring:
            ring = [p for p in ring]
            coords = [ll(lid, p) for p in ring]
            if coords[0] != coords[-1]: coords.append(coords[0])
            a = area_m2(lid, ring)
            feats.append({'type': 'Feature', 'properties': dict(base, kind='depot', name=name or 'Depot', area_ha=round(a / 1e4, 1),
                          label=ll(lid, d['at']) if d.get('at') else None),
                          'geometry': {'type': 'Polygon', 'coordinates': [coords]}})
        elif name and d.get('at'):
            feats.append({'type': 'Feature', 'properties': dict(base, kind='depot_point', name=name),
                          'geometry': {'type': 'Point', 'coordinates': ll(lid, d['at'])}})
        if d.get('link'):
            feats.append({'type': 'Feature', 'properties': dict(base, kind='depot_link', name=name or 'Đường vào depot'),
                          'geometry': {'type': 'LineString', 'coordinates': [ll(lid, p) for p in d['link']]}})
for f in feats:
    p = f['properties']; print(p['line'], p['kind'], p['plan'], p['name'], p.get('area_ha', ''), f['geometry']['coordinates'][0] if f['geometry']['type'] != 'Polygon' else f['geometry']['coordinates'][0][0])
B = json.load(open('/home/claude/out/Ban_do_5_tuyen_goc.geojson', encoding='utf-8'))
B['features'] = [f for f in B['features'] if f['properties']['kind'] not in ('depot', 'depot_point', 'depot_link')] + feats
B['metadata']['depotSource'] = 'Depot theo 5 file HTML so sánh hướng tuyến (QH 1/2000 đã duyệt và PA điều chỉnh)'
json.dump(B, open('/home/claude/out/Ban_do_5_tuyen_goc.geojson', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(feats), 'depot features; file', round(len(json.dumps(B, ensure_ascii=False)) / 1e6, 2), 'MB')
