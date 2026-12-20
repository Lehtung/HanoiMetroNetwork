"""Remove 'jogs' from routed alignments: places where the route steps sideways (< MAX_STEP m) from one
parallel copy of the alignment to another (track/centre copies ~4-8 m apart) and continues parallel.
The step is replaced by a gentle transition spread over SPAN m on each side."""
import json, math, sys
import numpy as np
sys.path.insert(0, '/home/claude/hanoimetronetwork/tools')

MAX_STEP, SPAN, PAR_TOL = 15.0, 60.0, 12.0   # m, m, degrees

def resample(pts, step=5.0):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        L = math.dist(a, b); n = max(1, int(L // step))
        for k in range(1, n + 1): out.append((a[0] + (b[0]-a[0])*k/n, a[1] + (b[1]-a[1])*k/n))
    return out

def heading(pts, i, j):
    return math.degrees(math.atan2(pts[j][1]-pts[i][1], pts[j][0]-pts[i][0]))
def adiff(a, b):
    return abs((a - b + 180) % 360 - 180)

def find_jogs(pts):
    """[(i, j)]: the stretch i->j (1-3 segments, 2-20 m) is a sideways step between two parallel runs."""
    cum = [0.0]
    for a, b in zip(pts, pts[1:]): cum.append(cum[-1] + math.dist(a, b))
    jogs = []
    for i in range(len(pts) - 1):
        for m in range(1, 1000):
            j = i + m
            if j >= len(pts) or cum[j] - cum[i] > 30: break
            seg = math.dist(pts[i], pts[j])
            if seg < 2.0 or seg > (MAX_STEP if m == 1 else 20.0): continue
            b0 = i
            while b0 > 0 and cum[i] - cum[b0] < 40: b0 -= 1
            a1 = j
            while a1 < len(pts) - 1 and cum[a1] - cum[j] < 40: a1 += 1
            if cum[i] - cum[b0] < 25 or cum[a1] - cum[j] < 25: continue
            hin, hout, hseg = heading(pts, b0, i), heading(pts, j, a1), heading(pts, i, j)
            if adiff(hin, hout) < PAR_TOL and adiff(hseg, hin) > 35:
                jogs.append((i, j)); break
    return jogs, cum

def despike(pts):
    """Drop tiny back-steps: a vertex where the line turns back (> 100 deg) next to a segment shorter than 3 m."""
    changed = True
    while changed and len(pts) > 2:
        changed = False
        for i in range(1, len(pts) - 1):
            a, b, c = pts[i-1], pts[i], pts[i+1]
            if min(math.dist(a, b), math.dist(b, c)) < 3 and adiff(heading(pts, i-1, i), heading(pts, i, i+1)) > 100:
                del pts[i]; changed = True; break
    return pts

def dejog(pts):
    pts = resample(despike(list(pts)))
    n_fixed = 0
    while True:
        jogs, cum = find_jogs(pts)
        if not jogs: break
        i, j = jogs[0]
        lo = i
        while lo > 0 and cum[i] - cum[lo] < SPAN: lo -= 1
        hi = j
        while hi < len(pts) - 1 and cum[hi] - cum[j] < SPAN: hi += 1
        pts = pts[:lo+1] + pts[hi:]   # straight transition from lo to hi
        n_fixed += 1
    return pts, n_fixed

if __name__ == '__main__':
    from vn2000 import vn2000_to_wgs84
    path = sys.argv[1]
    G = json.load(open(path, encoding='utf-8'))
    # local metric frame from lon/lat (equirectangular around Hanoi); good to cm over the network
    lat0 = 21.0; kx = math.cos(math.radians(lat0)) * 6371000 * math.pi / 180; ky = 6371000 * math.pi / 180
    tot = 0
    for f in G['features']:
        p = f['properties']
        if p['kind'] != 'line': continue
        new = []
        for ls in f['geometry']['coordinates']:
            m = [((c[0]-105)*kx, (c[1]-lat0)*ky) for c in ls]
            m2, nf = dejog(m); tot += nf
            if nf: print(p['line'], 'branch', p.get('branch'), 'jogs fixed:', nf)
            # simplify back (Douglas-Peucker 1 m)
            keep = [False]*len(m2); keep[0] = keep[-1] = True; st = [(0, len(m2)-1)]
            while st:
                a, b = st.pop(); best, bi = 0, -1
                ax, ay = m2[a]; bx, by = m2[b]; L = math.hypot(bx-ax, by-ay) or 1e-9
                for k in range(a+1, b):
                    d = abs((bx-ax)*(ay-m2[k][1]) - (ax-m2[k][0])*(by-ay)) / L
                    if d > best: best, bi = d, k
                if best > 1.0: keep[bi] = True; st += [(a, bi), (bi, b)]
            new.append([[round(x/kx+105, 7), round(y/ky+lat0, 7)] for (x, y), k in zip(m2, keep) if k])
        f['geometry']['coordinates'] = new
    print('total jogs fixed:', tot)
    if len(sys.argv) > 2: json.dump(G, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
