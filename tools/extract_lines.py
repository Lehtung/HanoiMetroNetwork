"""Extract the 5 metro line alignments + stations from the parsed DXF and write GeoJSON (WGS84).

Alignment geometry: layer C-ROAD-CNTR-N (Civil 3D alignments, several parallel copies per line).
Stations: TEXT labels S1.xx, S2.xx, S8.xx, S10.xx, S14.xx.
Each line is routed along the alignment graph between consecutive stations (Viterbi over
candidate snap points so the route stays on one consistent alignment copy).
"""
import pickle, math, re, json, sys, heapq
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, __import__('os').path.dirname(__file__))
from vn2000 import vn2000_to_wgs84

ents, blocks, layers = pickle.load(open(sys.argv[2] if len(sys.argv) > 2 else 'work.pkl', 'rb'))

# ---------- 1. alignment polylines (with bulge arcs) ----------
def bulge_points(p1, p2, b, step=5.0):
    """Points along an arc segment defined by a DXF bulge (excluding p1)."""
    if abs(b) < 1e-9:
        return [p2]
    theta = 4 * math.atan(b)
    chord = math.dist(p1, p2)
    r = chord / (2 * math.sin(theta / 2))
    mx, my = (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2
    dx, dy = (p2[0] - p1[0]) / chord, (p2[1] - p1[1]) / chord
    h = r * math.cos(theta / 2)
    cx, cy = mx - dy * h, my + dx * h
    a1 = math.atan2(p1[1] - cy, p1[0] - cx)
    n = max(2, int(abs(theta * r) / step))
    return [(cx + abs(r) * math.cos(a1 + theta * i / n) * (1 if r > 0 else 1),
             cy + abs(r) * math.sin(a1 + theta * i / n)) for i in range(1, n + 1)]

def lwpoly(p):
    verts, cur = [], None
    for c, v in p:
        if c == '10':
            cur = [float(v), 0.0, 0.0]; verts.append(cur)
        elif c == '20' and cur is not None:
            cur[1] = float(v)
        elif c == '42' and cur is not None:
            cur[2] = float(v)
    closed = int(dict(p).get('70', 0)) & 1
    pts = [(verts[0][0], verts[0][1])]
    seq = verts + ([verts[0]] if closed else [])
    for a, b in zip(seq, seq[1:]):
        pts += bulge_points((a[0], a[1]), (b[0], b[1]), a[2])
    return pts

polys = []
for t, p in ents:
    d = dict(p)
    if d.get('8') not in ('C-ROAD-CNTR-N', 'RG toankhu'):  # RG toankhu = Line 14 alignment
        continue
    if t == 'LWPOLYLINE':
        polys.append(lwpoly(p))
    elif t == 'ARC':
        cx, cy, r = float(d['10']), float(d['20']), float(d['40'])
        a0, a1 = math.radians(float(d['50'])), math.radians(float(d['51']))
        if a1 < a0: a1 += 2 * math.pi
        n = max(2, int((a1 - a0) * r / 5))
        polys.append([(cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)])

# ---------- 2. densified graph ----------
STEP = 10.0
nodes, edges, node_poly = [], [], []
for pid, pts in enumerate(polys):
    prev = None
    for a, b in zip(pts, pts[1:]):
        L = math.dist(a, b)
        n = max(1, int(L / STEP))
        for i in range(n + (1 if prev is None else 0)):
            k = i if prev is None else i + 1
            q = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            nodes.append(q); node_poly.append(pid)
            idx = len(nodes) - 1
            if prev is not None:
                edges.append((prev, idx, math.dist(nodes[prev], q)))
            prev = idx
nodes_arr = np.array(nodes)
tree = cKDTree(nodes_arr)
adj = [[] for _ in nodes]
for a, b, w in edges:
    adj[a].append((b, w)); adj[b].append((a, w))
# bridge small gaps: connect each polyline END to nearby nodes of other polylines.
# (only ends, so grade-separated crossings of different lines are not joined)
GAP = 8.0
ends = []
for pid in range(len(polys)):
    idx = [i for i in range(len(nodes))] if False else None
first_of, last_of = {}, {}
for i, pid in enumerate(node_poly):
    first_of.setdefault(pid, i); last_of[pid] = i
for pid in first_of:
    for e in (first_of[pid], last_of[pid]):
        near = {}
        for j in tree.query_ball_point(nodes[e], GAP):
            if node_poly[j] == pid: continue
            d = math.dist(nodes[e], nodes[j])
            if node_poly[j] not in near or d < near[node_poly[j]][0]:
                near[node_poly[j]] = (d, j)
        for d, j in near.values():
            adj[e].append((j, d + 0.01)); adj[j].append((e, d + 0.01))

# larger drafting gaps between alignment pieces: END-to-END only, up to 150 m, with a cost penalty
END_GAP = 150.0
end_nodes = sorted(set(first_of.values()) | set(last_of.values()))
end_tree = cKDTree(np.array([nodes[i] for i in end_nodes]))
for a, b in end_tree.query_pairs(r=END_GAP):
    i, j = end_nodes[a], end_nodes[b]
    if node_poly[i] == node_poly[j]: continue
    d = math.dist(nodes[i], nodes[j])
    if d <= GAP: continue
    adj[i].append((j, d * 3)); adj[j].append((i, d * 3))

# connected components
comp = [-1] * len(nodes)
c = 0
for s in range(len(nodes)):
    if comp[s] >= 0: continue
    stack = [s]; comp[s] = c
    while stack:
        u = stack.pop()
        for v, _ in adj[u]:
            if comp[v] < 0:
                comp[v] = c; stack.append(v)
    c += 1
print('nodes', len(nodes), 'components', c, file=sys.stderr)

def dijkstra(src, targets, limit):
    dist = {src: 0.0}; prev = {}
    pq = [(0.0, src)]; found = {}
    targets = set(targets)
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18): continue
        if u in targets:
            found[u] = d
            if len(found) == len(targets): break
        if d > limit: break
        for v, w in adj[u]:
            nd = d + w
            if nd < dist.get(v, 1e18):
                dist[v] = nd; prev[v] = u; heapq.heappush(pq, (nd, v))
    return found, prev

def path_nodes(prev, src, dst):
    out = [dst]
    while out[-1] != src: out.append(prev[out[-1]])
    return out[::-1]

# ---------- 3. stations ----------
labels = {}
for t, p in ents:
    d = dict(p)
    if t not in ('TEXT', 'MTEXT'): continue
    txt = re.sub(r'\{\\[^;]*;', '', d.get('1', '')).replace('}', '').strip()
    m = re.match(r'^(?:Ga\s+)?(S(1|2|8|8B|10|14)\.[0-9A-Za-z]+)', txt)
    if not m: continue
    name = m.group(1)
    if name in labels and d.get('8') == '1_Tenga_L1' and not name.startswith('S1.'):
        continue  # duplicate label of another line drawn on the L1 layer
    labels.setdefault(name, (float(d['10']), float(d['20'])))
    if d.get('8') == 'Defpoints':
        labels[name] = (float(d['10']), float(d['20']))

def seq(prefix, items):
    return [f'{prefix}.{s}' for s in items]

LINES = [
    {'id': 'L1', 'name': 'Tuyến số 1', 'color': '#e11d2e', 'branches': [
        seq('S1', ['01', '02', '03', '04', '05', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19',
                   '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36']),
        seq('S1', ['15', '16A', '17A', '18A', '19A', '20A', '21A', '22A', '23A', '24A', '25A', '26A', '26B', '27A', '27B', '28A'])]},
    {'id': 'L2', 'name': 'Tuyến số 2', 'color': '#1d4ed8', 'branches': [
        seq('S2', ['01A', '01B', '01C', '01', '02', '03', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17',
                   '18', '19', '20', '21', '22', '23', '24', '24A', '25', '25A', '26', '27', '28', '29', '30', '31', '32', '33', '34',
                   '35', '36', '37', '38'])]},
    {'id': 'L8', 'name': 'Tuyến số 8', 'color': '#f59e0b', 'branches': [
        seq('S8', ['09', '10', '11', '12', '12a', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26',
                   '27', '27b', '28']) + seq('S8B', [f'{i:02d}' for i in range(1, 17)])]},
    {'id': 'L10', 'name': 'Tuyến số 10', 'color': '#16a34a', 'branches': [
        seq('S10', ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '13', '14', '15', '16', '17', '19', '20',
                    '22', '23', '24', '25', '26', '27', '28', '30', '31', '33', '34'])]},
    {'id': 'L14', 'name': 'Tuyến số 14', 'color': '#9333ea', 'branches': [
        seq('S14', ['1B', '1A', '01', '02', '04', '05', '06', '07', '08', '09', '10', '11', '12', '14', '15', '16', '17', '19', '20',
                    '21', '22', '23', '24', '25', '26'])]},
]

SNAP_R = 450.0

def candidates(pt):
    """Nearest graph node of each distinct alignment polyline within SNAP_R (closest 12)."""
    best = {}
    for i in tree.query_ball_point(pt, SNAP_R):
        d = math.dist(nodes[i], pt)
        pid = node_poly[i]
        if pid not in best or d < best[pid][0]:
            best[pid] = (d, i)
    return sorted(best.values())[:40]

def viterbi_block(stas, cands):
    """Best consistent snap chain for a run of stations that are all mutually routable."""
    INF = 1e18
    score = [{i: d * 2 for d, i in cands[0]}]
    back = [{}]
    paths = {}
    k = 1
    while k < len(stas):
        sc, bk = {}, {}
        e = math.dist(labels[stas[k - 1]], labels[stas[k]])
        tgt = [i for _, i in cands[k]]
        for u, su in score[-1].items():
            found, prev = dijkstra(u, tgt, limit=3 * e + 2000)
            for d, v in cands[k]:
                if v in found:
                    s = su + found[v] + d * 2
                    if s < sc.get(v, INF):
                        sc[v] = s; bk[v] = u; paths[(k, u, v)] = path_nodes(prev, u, v)
        if not sc:
            break          # no route to station k: block ends at k-1
        score.append(sc); back.append(bk)
        k += 1
    v = min(score[-1], key=score[-1].get)
    chain = [v]
    for j in range(len(score) - 1, 0, -1):
        v = back[j][v]; chain.append(v)
    chain = chain[::-1]
    pts = []
    for j in range(1, len(chain)):
        seg = [nodes[i] for i in paths[(j, chain[j - 1], chain[j])]]
        pts += seg if not pts else seg[1:]
    return chain, pts, len(chain)

def route(names):
    """Route a station sequence. Returns stations, snapped points, routed segments, gap connectors."""
    stas = [n for n in names if n in labels]
    missing = [n for n in names if n not in labels]
    if missing: print('  missing labels', missing, file=sys.stderr)
    cands = [candidates(labels[n]) for n in stas]
    snapped, segs, gaps = [], [], []
    k = 0
    while k < len(stas):
        if not cands[k]:
            print('  no alignment near', stas[k], file=sys.stderr)
            snapped.append(labels[stas[k]]); k += 1; continue
        chain, pts, n = viterbi_block(stas[k:], cands[k:])
        snapped += [nodes[i] for i in chain]
        if len(pts) > 1: segs.append(pts)
        k += n
        if k < len(stas):
            print('  gap', stas[k - 1], '->', stas[k], file=sys.stderr)
            gaps.append([snapped[-1], None])
    # gap connectors: from last snapped of a block to first snapped of next block
    gi = 0; out_gaps = []
    for g in gaps:
        i = snapped.index(g[0]) if g[0] in snapped else None
        if i is not None and i + 1 < len(snapped):
            out_gaps.append([snapped[i], snapped[i + 1]])
    return stas, snapped, segs, out_gaps

def simplify(pts, tol=1.0):
    """Douglas-Peucker in projected metres."""
    if len(pts) < 3: return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a; L = np.hypot(*ab)
    P = np.array(pts)
    if L == 0: d = np.hypot(*(P - a).T)
    else: d = np.abs(ab[0] * (P[:, 1] - a[1]) - ab[1] * (P[:, 0] - a[0])) / L
    i = int(np.argmax(d))
    if d[i] > tol:
        return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)
    return [pts[0], pts[-1]]

def to_ll(pts):
    out = []
    for x, y in pts:
        lat, lon = vn2000_to_wgs84(x, y)
        out.append([round(lon, 7), round(lat, 7)])
    return out

features = []
for ln in LINES:
    seen = set()
    for bi, br in enumerate(ln['branches']):
        stas, snapped, segs, gaps = route(br)
        total = sum(sum(math.dist(a, b) for a, b in zip(s, s[1:])) for s in segs)
        print(ln['id'], 'branch', bi, 'stations', len(stas), 'segments', len(segs), f'length {total/1000:.2f} km', file=sys.stderr)
        features.append({'type': 'Feature', 'properties': {'kind': 'line', 'line': ln['id'], 'name': ln['name'],
                         'color': ln['color'], 'branch': bi, 'length_km': round(total / 1000, 2)},
                         'geometry': {'type': 'MultiLineString', 'coordinates': [to_ll(simplify(s)) for s in segs]}})
        if gaps:
            features.append({'type': 'Feature', 'properties': {'kind': 'gap', 'line': ln['id'], 'color': ln['color']},
                             'geometry': {'type': 'MultiLineString', 'coordinates': [to_ll(g) for g in gaps]}})
        for n, pt in zip(stas, snapped):
            if n in seen: continue
            seen.add(n)
            lat, lon = vn2000_to_wgs84(*pt)
            features.append({'type': 'Feature', 'properties': {'kind': 'station', 'line': ln['id'], 'code': n,
                             'x_vn2000': round(pt[0], 2), 'y_vn2000': round(pt[1], 2)},
                             'geometry': {'type': 'Point', 'coordinates': [round(lon, 7), round(lat, 7)]}})

meta = {'lines': [{'id': l['id'], 'name': l['name'], 'color': l['color']} for l in LINES]}
json.dump({'type': 'FeatureCollection', 'metadata': meta, 'features': features},
          open(sys.argv[1], 'w', encoding='utf-8'), ensure_ascii=False)

# Also write data/metro.js (same data as a script) so index.html works when opened by double-click
import os
js_path = os.path.join(os.path.dirname(os.path.abspath(sys.argv[1])), 'metro.js')
with open(js_path, 'w', encoding='utf-8') as fh:
    fh.write('// Du lieu 5 tuyen DSDT (WGS84) - tao tu ban ve DXF bang tools/extract_lines.py\n')
    fh.write('window.METRO_DATA = ' + json.dumps({'type': 'FeatureCollection', 'metadata': meta, 'features': features}, ensure_ascii=False) + ';\n')
